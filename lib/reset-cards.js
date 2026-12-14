// @ts-check
/**
 * OpenDesign reset cards ("重置卡"): list the account's spendable cards and
 * spend the one that expires first.
 *
 * The control plane endpoint shapes are the ones magpie's
 * `@magpie-community/opencode-opendesign-auth` plugin uses:
 *
 *   GET  /api/v1/reset-cards?limit=100&tab=available   → { items: [card] }
 *   POST /api/v1/reset-cards/<cardId>/use              body { operationId, workspaceId }
 *   GET  /api/v1/reset-operations/<operationId>        → what became of a spend
 *
 * A card is spent at a client-chosen `operationId`; repeating the same id is
 * the same spend. A lost answer therefore must not lead to a new id for a new
 * card. `pending` on disk records the one in-flight spend so the next attempt
 * settles it (reads the operation, re-asks only the same id when the control
 * plane says it never heard of it).
 *
 * @module dsh-opendesign-plus/reset-cards
 */

import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { CONTROL_API_ORIGIN } from "./auth.js";
import { dshHome } from "./usage.js";

const USER_AGENT = "dsh-opendesign-plus/0.2.0";
const CARDS_PATH = "/api/v1/reset-cards";

/** Where the console says what reset cards are and how one is earned. */
export const RESET_CARDS_HELP_URL = "https://open-design.ai/cloud/reset";

/** States that mean a card is over; it must not be offered again. */
const CARD_OVER = new Set(["used", "expired", "revoked", "canceled", "cancelled", "rejected", "failed"]);

/** Refusals the control plane means as final. */
export const FINAL_STATUSES = Object.freeze([400, 401, 402, 403, 404, 409, 422]);

/** Terminal failure states of a reset operation. */
const FAILED_STATES = new Set(["failed", "error", "canceled", "cancelled", "expired", "rejected"]);

/** @param {unknown} value */
const text = (value) => (typeof value === "string" && value.trim().length > 0 ? value.trim() : "");

/**
 * @param {unknown} value
 * @returns {number|null}
 */
function timestamp(value) {
	if (typeof value === "number" && Number.isFinite(value) && value > 0) {
		return value < 1e11 ? value * 1000 : value;
	}
	if (typeof value === "string" && value.length > 0) {
		const parsed = Date.parse(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return null;
}

/**
 * Normalize one card row; drop a card without an id, one the vendor says is
 * over, or one already expired. Anything else the vendor lists under the
 * "available" tab is offered — an unknown state is the vendor's to define.
 * @param {Record<string, any>} row
 * @param {number} [now]
 * @returns {{ id: string, state: string, label: string, issuedAt: number|null, expiresAt: number|null }|undefined}
 */
export function normalizeCard(row, now = Date.now()) {
	if (row === null || typeof row !== "object") return undefined;
	const id = text(row?.id);
	if (id.length === 0) return undefined;
	const state = text(row?.state);
	if (CARD_OVER.has(state.toLowerCase())) return undefined;
	const expiresAt = timestamp(row?.expiresAt);
	if (expiresAt !== null && expiresAt <= now) return undefined;
	return { id, state, label: text(row?.sourceLabel), issuedAt: timestamp(row?.issuedAt), expiresAt };
}

/**
 * The card a click spends: the one that expires first. A card whose expiry is
 * unreadable goes last, never first.
 * @param {ReadonlyArray<{ id: string, expiresAt: number|null }>} cards
 */
export function cardToSpend(cards) {
	return [...(cards ?? [])].sort((left, right) => (left.expiresAt ?? Infinity) - (right.expiresAt ?? Infinity))[0] ?? null;
}

/**
 * Read the account's available reset cards.
 * @param {string} controlKey
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, now?: number }} [options]
 * @returns {Promise<{ ok: boolean, cards: Array<{ id: string, state: string, label: string, issuedAt: number|null, expiresAt: number|null }>, count: number, firstExpiring: any, error: string|null }>}
 */
export async function fetchResetCards(controlKey, { fetchImpl = fetch, timeoutMs = 20000, now = Date.now() } = {}) {
	if (typeof controlKey !== "string" || controlKey.length === 0) {
		return { ok: false, cards: [], count: 0, firstExpiring: null, error: "not signed in to an OpenDesign account" };
	}
	try {
		const res = await fetchImpl(`${CONTROL_API_ORIGIN}${CARDS_PATH}?limit=100&tab=available`, {
			headers: { accept: "application/json", authorization: `Bearer ${controlKey}`, "user-agent": USER_AGENT },
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (res.status === 401 || res.status === 403) {
			return { ok: false, cards: [], count: 0, firstExpiring: null, error: "OpenDesign refused the account sign-in — sign in again" };
		}
		if (!res.ok) throw new Error(`the reset-card read answered ${res.status}`);
		const body = /** @type {any} */ (await res.json());
		if (!Array.isArray(body?.items)) throw new Error("the reset-card list answered a shape this plugin does not know");
		const cards = body.items
			.map((row) => normalizeCard(row, now))
			.filter((card) => card !== undefined)
			.sort((left, right) => (left.expiresAt ?? Infinity) - (right.expiresAt ?? Infinity));
		return { ok: true, cards, count: cards.length, firstExpiring: cards[0] ?? null, error: null };
	} catch (error) {
		return { ok: false, cards: [], count: 0, firstExpiring: null, error: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * Ask the control plane to spend one card at one workspace with one operation
 * id. Returns the raw HTTP answer; the caller decides what it means.
 * @param {string} controlKey
 * @param {{ cardId: string, workspaceId: string, operationId: string }} input
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ reachable: boolean, status: number, ok: boolean, body: any, error: string|null }>}
 */
export async function postResetCard(controlKey, { cardId, workspaceId, operationId }, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
	try {
		const res = await fetchImpl(`${CONTROL_API_ORIGIN}${CARDS_PATH}/${encodeURIComponent(cardId)}/use`, {
			method: "POST",
			headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${controlKey}`, "user-agent": USER_AGENT },
			body: JSON.stringify({ operationId, workspaceId }),
			signal: AbortSignal.timeout(timeoutMs)
		});
		let body = null;
		try {
			body = await res.json();
		} catch {
			body = null;
		}
		return { reachable: true, status: res.status, ok: res.ok, body, error: res.ok ? null : `the reset was refused (HTTP ${res.status})` };
	} catch (error) {
		// no answer arrived: the spend may or may not have landed — never a "did not spend"
		return { reachable: false, status: 0, ok: false, body: null, error: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * Classify a reset-operation body against the pending spend it should describe.
 * @param {any} body
 * @param {{ cardId: string, operationId: string, workspaceId: string }} pending
 * @returns {"landed"|"failed"|"unknown"}
 */
export function operationOutcome(body, pending) {
	const state = String(body?.state ?? "").toLowerCase();
	const sameOperation = text(body?.operationId) === pending.operationId;
	if (state === "used" && sameOperation && text(body?.cardId) === pending.cardId && text(body?.workspaceId) === pending.workspaceId) {
		return "landed";
	}
	if (FAILED_STATES.has(state) && sameOperation) return "failed";
	return "unknown";
}

/**
 * Read what happened to one pending spend. The body must name this operation,
 * card and workspace to count as "landed", and this operation to count as a
 * terminal failure.
 * @param {string} controlKey
 * @param {{ cardId: string, operationId: string, workspaceId: string }} pending
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ kind: "landed"|"no-record"|"failed"|"unknown", body?: any, state?: string, error?: string }>}
 */
export async function readResetOperation(controlKey, pending, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
	try {
		const res = await fetchImpl(`${CONTROL_API_ORIGIN}/api/v1/reset-operations/${encodeURIComponent(pending.operationId)}`, {
			headers: { accept: "application/json", authorization: `Bearer ${controlKey}`, "user-agent": USER_AGENT },
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (res.status === 404) return { kind: "no-record" };
		if (!res.ok) return { kind: "unknown" };
		const body = await res.json().catch(() => null);
		const outcome = operationOutcome(body, pending);
		if (outcome === "landed") return { kind: "landed", body };
		if (outcome === "failed") return { kind: "failed", body, state: text(body?.state) };
		return { kind: "unknown", body };
	} catch {
		return { kind: "unknown" };
	}
}

/**
 * Read the pending spend record; `null` when none matches.
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 * @returns {Promise<{ cardId: string, workspaceId: string, operationId: string, startedAt: number }|null>}
 */
export async function readPendingReset({ env = process.env } = {}) {
	try {
		const raw = await readFile(pendingResetPath(env), "utf8");
		const value = JSON.parse(raw);
		if (value !== null && typeof value === "object"
			&& typeof value.cardId === "string" && value.cardId.length > 0
			&& typeof value.workspaceId === "string" && value.workspaceId.length > 0
			&& typeof value.operationId === "string" && value.operationId.length > 0) {
			return { cardId: value.cardId, workspaceId: value.workspaceId, operationId: value.operationId, startedAt: typeof value.startedAt === "number" ? value.startedAt : 0 };
		}
	} catch {
		// no record (or a torn one): treat as no pending spend
	}
	return null;
}

/** @param {NodeJS.ProcessEnv} [env] */
export function pendingResetPath(env = process.env) {
	return join(dshHome(env), "dsh-opendesign-plus", "reset-pending.json");
}

/**
 * @param {{ cardId: string, workspaceId: string, operationId: string, startedAt?: number }} pending
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 */
export async function savePendingReset(pending, { env = process.env } = {}) {
	const path = pendingResetPath(env);
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, JSON.stringify({ ...pending, startedAt: pending.startedAt ?? Date.now() }), { encoding: "utf8", mode: 0o600 });
}

/** @param {{ env?: NodeJS.ProcessEnv }} [options] */
export async function clearPendingReset({ env = process.env } = {}) {
	try {
		await unlink(pendingResetPath(env));
	} catch {
		// already gone
	}
}

/** A fresh operation id for a new spend. @returns {string} */
export function newOperationId() {
	return randomUUID();
}
