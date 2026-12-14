import assert from "node:assert/strict";
import test from "node:test";

import {
	FALLBACK_CREDITS_PER_USD,
	normalizeQuota,
	normalizeWindow,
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
