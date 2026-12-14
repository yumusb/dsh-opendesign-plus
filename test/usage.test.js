import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	FALLBACK_CREDITS_PER_USD,
	ledgerPath,
	normalizeQuota,
	normalizeWindow,
	recordUsage,
	summarizeUsage,
	windowLabel
} from "../lib/usage.js";

test("rolling windows are labelled from their duration, not a guessed name", () => {
	assert.equal(windowLabel(18000, "zh"), "5 小时");
	assert.equal(windowLabel(18000, "en"), "5 hours");
	assert.equal(windowLabel(604800, "zh"), "7 天");
	assert.equal(windowLabel(3600, "en"), "1 h");
	assert.equal(windowLabel(undefined, "zh"), "窗口");
});

test("one vela window normalizes to remaining percentage", () => {
	const window = normalizeWindow({
		durationSeconds: 18000,
		usedCredits: 20000,
		limitCredits: 50000,
		remainingCredits: 30000,
		resetsAt: "2026-12-14T20:00:00+08:00"
	});
	assert.ok(window);
	assert.equal(window.label, "5 小时");
	assert.equal(window.percent, 60);
	assert.equal(window.remaining, 30000);
	assert.equal(typeof window.resetAt, "number");
	// a window with no denominator cannot be drawn
	assert.equal(normalizeWindow({ usedCredits: 10, remainingCredits: 5 }), undefined);
});

test("normalizeQuota keeps credits untouched and falls back to the measured rate", () => {
	const quota = normalizeQuota({
		source: "vela",
		windows: [
			{ durationSeconds: 604800, usedCredits: 15000, limitCredits: 150000, remainingCredits: 135000 },
			{ durationSeconds: 18000, usedCredits: 48000, limitCredits: 50000, remainingCredits: 2000 }
		],
		plan: { id: "go", name: "Go", status: "active", currentPeriodEnd: Date.now() + 86400000 * 3 },
		wallet: null
	});
	assert.equal(quota.ok, true);
	// shortest window first: it is the one that runs out first
	assert.deepEqual(quota.windows.map((window) => window.label), ["5 小时", "7 天"]);
	assert.equal(quota.creditsPerUsd, FALLBACK_CREDITS_PER_USD);
	assert.equal(quota.plan.name, "Go");
	assert.equal(quota.plan.daysLeft, 3);
});

test("a failed quota read reports its reason instead of a zero", () => {
	const quota = normalizeQuota({ source: "console", error: "coding-plan-usage HTTP 401" });
	assert.equal(quota.ok, false);
	assert.deepEqual(quota.windows, []);
	assert.match(quota.error, /401/);
});

test("the local ledger records and aggregates per model", async () => {
	const home = await mkdtemp(join(tmpdir(), "odp-usage-"));
	const env = { ...process.env, DSH_HOME: home };
	assert.equal(ledgerPath(env), join(home, "dsh-opendesign-plus", "usage.jsonl"));
	await recordUsage({ model: "deepseek-v4.1-flash", usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 5, cacheWriteTokens: 0 } }, { env });
	await recordUsage({ model: "deepseek-v4.1-flash", usage: { inputTokens: 10, outputTokens: 2 } }, { env });
	await recordUsage({ model: "glm-5.3-flash", usage: { inputTokens: 7, outputTokens: 3 } }, { env });
	const summary = await summarizeUsage({ env });
	assert.equal(summary.ok, true);
	assert.equal(summary.calls, 3);
	assert.equal(summary.tokens.input, 117);
	assert.equal(summary.tokens.output, 25);
	assert.equal(summary.tokens.total, 117 + 25 + 5);
	const byModel = new Map(summary.models.map((row) => [row.id, row]));
	assert.equal(byModel.get("deepseek-v4.1-flash").calls, 2);
	assert.equal(byModel.get("glm-5.3-flash").input, 7);
	// one JSON object per line, so a crash costs at most the last record
	const text = await readFile(ledgerPath(env), "utf8");
	assert.equal(text.trim().split("\n").length, 3);
});

test("a missing ledger is an empty history, not a read error", async () => {
	const home = await mkdtemp(join(tmpdir(), "odp-empty-"));
	const summary = await summarizeUsage({ env: { ...process.env, DSH_HOME: home } });
	assert.equal(summary.ok, true);
	assert.equal(summary.calls, 0);
	assert.equal(summary.error, null);
});
