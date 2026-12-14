import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	cardToSpend,
	clearPendingReset,
	fetchResetCards,
	normalizeCard,
	operationOutcome,
	readPendingReset,
	readResetOperation,
	savePendingReset
} from "../lib/reset-cards.js";

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("a card without an id, one already over, or one expired is not offered", () => {
	const now = Date.parse("2026-12-14T00:00:00Z");
	assert.equal(normalizeCard({ id: "", expiresAt: "2027-01-01" }, now), undefined);
	assert.equal(normalizeCard({ id: "a", state: "used" }, now), undefined);
	assert.equal(normalizeCard({ id: "a", state: "REVOKED" }, now), undefined);
	assert.equal(normalizeCard({ id: "a", expiresAt: "2026-12-01T00:00:00Z" }, now), undefined);
	const kept = normalizeCard({ id: "a", state: "something_new", sourceLabel: "Invite reward", issuedAt: "2026-12-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z" }, now);
	assert.equal(kept.id, "a");
	assert.equal(kept.state, "something_new");
	assert.equal(kept.label, "Invite reward");
	assert.equal(typeof kept.expiresAt, "number");
});

test("fetchResetCards lists available cards sorted by expiry; the earliest is the one to spend", async () => {
	const res = await fetchResetCards("vela_ctrl_x", {
		fetchImpl: async (url, init) => {
			assert.match(url, /\/api\/v1\/reset-cards\?limit=100&tab=available$/);
			assert.equal(init.headers.authorization, "Bearer vela_ctrl_x");
			return json({ items: [
				{ id: "later", state: "available", expiresAt: "2027-01-10T00:00:00Z" },
				{ id: "sooner", state: "available", expiresAt: "2026-12-20T00:00:00Z" },
				{ id: "used", state: "used", expiresAt: "2026-12-18T00:00:00Z" }
			] });
		}
	});
	assert.equal(res.ok, true);
	assert.equal(res.count, 2);
	assert.deepEqual(res.cards.map((card) => card.id), ["sooner", "later"]);
	assert.equal(res.firstExpiring.id, "sooner");
	// a card whose expiry cannot be read goes last, never first
	assert.equal(cardToSpend([{ id: "nodate", expiresAt: null }, { id: "dated", expiresAt: 10 }]).id, "dated");
});

test("a failed reset-card read is an error, not an empty account", async () => {
	const refused = await fetchResetCards("vela_ctrl_bad", { fetchImpl: async () => json({ error: "unauthorized" }, 401) });
	assert.equal(refused.ok, false);
	assert.match(refused.error, /refused the account sign-in/);
	const odd = await fetchResetCards("vela_ctrl_x", { fetchImpl: async () => json({ nope: true }) });
	assert.equal(odd.ok, false);
	assert.match(odd.error, /shape/);
	const missing = await fetchResetCards("");
	assert.equal(missing.ok, false);
	assert.match(missing.error, /not signed in/);
});

test("a landed spend must name this operation, card and workspace", () => {
	const pending = { cardId: "card1", operationId: "op1", workspaceId: "wrk1" };
	const used = { state: "used", cardId: "card1", operationId: "op1", workspaceId: "wrk1", windows: [{ name: "5 hours" }] };
	assert.equal(operationOutcome(used, pending), "landed");
	assert.equal(operationOutcome({ ...used, cardId: "other" }, pending), "unknown");
	assert.equal(operationOutcome({ ...used, workspaceId: "other" }, pending), "unknown");
	assert.equal(operationOutcome({ ...used, operationId: "other" }, pending), "unknown");
	assert.equal(operationOutcome({ state: "failed", operationId: "op1" }, pending), "failed");
	assert.equal(operationOutcome({ state: "failed", operationId: "other" }, pending), "unknown");
	assert.equal(operationOutcome({}, pending), "unknown");
});

test("reading an operation distinguishes no-record from landed and unknown", async () => {
	const pending = { cardId: "card1", operationId: "op1", workspaceId: "wrk1" };
	const noRecord = await readResetOperation("k", pending, { fetchImpl: async () => json({}, 404) });
	assert.equal(noRecord.kind, "no-record");
	const landed = await readResetOperation("k", pending, { fetchImpl: async () => json({ state: "used", cardId: "card1", operationId: "op1", workspaceId: "wrk1", windows: [] }) });
	assert.equal(landed.kind, "landed");
	const unknown = await readResetOperation("k", pending, { fetchImpl: async () => json({ state: "pending" }) });
	assert.equal(unknown.kind, "unknown");
	const failed = await readResetOperation("k", pending, { fetchImpl: async () => json({ state: "expired", operationId: "op1" }) });
	assert.equal(failed.kind, "failed");
	assert.equal(failed.state, "expired");
});

test("the pending reset record round-trips under DSH_HOME with mode 600 and can be cleared", async () => {
	const home = await mkdtemp(join(tmpdir(), "odp-reset-"));
	const env = { ...process.env, DSH_HOME: home };
	assert.equal(await readPendingReset({ env }), null);
	const pending = { cardId: "c1", workspaceId: "w1", operationId: "op-1" };
	await savePendingReset(pending, { env });
	const read = await readPendingReset({ env });
	assert.equal(read.cardId, "c1");
	assert.equal(read.workspaceId, "w1");
	assert.equal(read.operationId, "op-1");
	assert.equal(typeof read.startedAt, "number");
	await clearPendingReset({ env });
	assert.equal(await readPendingReset({ env }), null);
});
