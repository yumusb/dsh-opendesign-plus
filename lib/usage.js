// @ts-check
/**
 * Subscription quota: OpenDesign's remaining 5-hour / 7-day coding-plan
 * credits read from the control plane with the control key (`vela_ctrl_…`)
 * that the account sign-in returns — see `readAccountQuota`. This is the ONLY
 * quota channel the plugin offers: no desktop `vela` CLI, no console cookie.
 *
 * @module dsh-opendesign-plus/usage
 */

import { homedir } from "node:os";
import { join } from "node:path";

import { CONTROL_API_ORIGIN, fetchCurrentWorkspace } from "./auth.js";

/** Where plugin runtime state lives (DSH home, overridable like the CLI). */
export function dshHome(env = process.env) {
	return env.DSH_HOME !== undefined && env.DSH_HOME.length > 0 ? env.DSH_HOME : join(homedir(), ".dsh");
}

/**
 * Fallback credits-per-USD rate. The console used to report `creditsPerUsd:
 * 10000` directly; that route now refuses, so the measured rate stands in.
 */
export const FALLBACK_CREDITS_PER_USD = 10000;

/** Rolling-window durations the gateway publishes, in seconds. */
const WINDOW_LABELS = Object.freeze({
	18000: { zh: "5 小时", en: "5 hours" },
	604800: { zh: "7 天", en: "7 days" }
});

/**
 * A human label for one rolling window from its duration. Unknown durations
 * are labelled with the duration rather than a guessed name.
 * @param {unknown} durationSeconds
 * @param {"zh"|"en"} [locale]
 * @returns {string}
 */
export function windowLabel(durationSeconds, locale = "zh") {
	const seconds = typeof durationSeconds === "number" ? durationSeconds : Number(durationSeconds);
	if (Number.isFinite(seconds) && WINDOW_LABELS[seconds] !== undefined) return WINDOW_LABELS[seconds][locale] ?? WINDOW_LABELS[seconds].zh;
	if (Number.isFinite(seconds) && seconds > 0) return locale === "en" ? `${Math.round(seconds / 3600)} h` : `${Math.round(seconds / 3600)} 小时`;
	return locale === "en" ? "window" : "窗口";
}

/**
 * A reset instant as epoch milliseconds, tolerating seconds, milliseconds and
 * date strings. A non-positive value means "no reset scheduled".
 * @param {unknown} value
 * @returns {number|null}
 */
function timestamp(value) {
	if (typeof value === "number" && Number.isFinite(value)) {
		if (value <= 0) return null;
		return value < 1e11 ? value * 1000 : value;
	}
	if (typeof value === "string" && value.length > 0) {
		const parsed = Date.parse(value);
		return Number.isNaN(parsed) ? null : parsed;
	}
	return null;
}

/**
 * One numeric field, accepting numbers and numeric strings.
 * @param {unknown} value
 * @returns {number|undefined}
 */
function numeric(value) {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string" && value.trim().length > 0) {
		const parsed = Number(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return undefined;
}

/**
 * Normalize one raw window into the shape the card renders. A window without a
 * usable limit is dropped: a bar with no denominator cannot be drawn honestly.
 * @param {Record<string, unknown>} raw
 * @param {number} [index]
 * @param {"zh"|"en"} [locale]
 * @returns {Record<string, any>|undefined}
 */
export function normalizeWindow(raw, index = 0, locale = "zh") {
	if (raw === null || typeof raw !== "object") return undefined;
	const source = /** @type {Record<string, any>} */ (raw);
	const duration = numeric(source.durationSeconds) ?? numeric(source.windowSeconds);
	const limit = numeric(source.limitCredits) ?? numeric(source.limit) ?? numeric(source.cap);
	const used = numeric(source.usedCredits) ?? numeric(source.used) ?? 0;
	const remaining = numeric(source.remainingCredits) ?? numeric(source.remaining) ?? (limit !== undefined ? Math.max(0, limit - used) : undefined);
	if (limit === undefined || limit <= 0 || remaining === undefined) return undefined;
	const percent = Math.max(0, Math.min(100, (remaining / limit) * 100));
	return {
		id: typeof source.id === "string" && source.id.length > 0
			? source.id
			: `${duration !== undefined ? duration : index}`,
		label: windowLabel(duration, locale),
		used,
		limit,
		remaining,
		percent,
		resetAt: timestamp(source.resetsAt) ?? timestamp(source.resetAt),
		durationSeconds: duration ?? null
	};
}

/**
 * The whole quota snapshot from a list of raw windows plus optional plan and
 * wallet facts. Every number is passed through unmodified: the credits/`USD`
 * conversion is a display convenience, labelled as such on the card.
 * @param {{ windows?: unknown, plan?: unknown, wallet?: unknown, source: string, error?: string|null, locale?: "zh"|"en", now?: number }} input
 * @returns {Record<string, any>}
 */
export function normalizeQuota({ windows, plan, wallet, source, error = null, locale = "zh", now = Date.now() }) {
	const list = Array.isArray(windows) ? windows : [];
	const normalized = list
		.map((raw, index) => normalizeWindow(raw, index, locale))
		.filter((entry) => entry !== undefined)
		.sort((left, right) => (left.durationSeconds ?? 0) - (right.durationSeconds ?? 0));
	/** @type {Record<string, any>|null} */
	let normalizedPlan = null;
	if (plan !== null && typeof plan === "object") {
		const source = /** @type {Record<string, any>} */ (plan);
		if (typeof source.id === "string" && source.id.length > 0) {
			normalizedPlan = {
				id: source.id,
				name: typeof source.name === "string" && source.name.length > 0 ? source.name : source.id,
				status: typeof source.status === "string" ? source.status : null,
				currentPeriodEnd: timestamp(source.currentPeriodEnd),
				daysLeft: timestamp(source.currentPeriodEnd) === null
					? null
					: Math.max(0, Math.ceil((/** @type {number} */ (timestamp(source.currentPeriodEnd)) - now) / 86400000))
			};
		}
	}
	const creditsPerUsd = numeric(wallet?.creditsPerUsd) ?? FALLBACK_CREDITS_PER_USD;
	return {
		ok: normalized.length > 0,
		source,
		windows: normalized,
		plan: normalizedPlan,
		wallet: wallet === null || typeof wallet !== "object" ? null : {
			creditsPerUsd,
			/* eslint-disable-next-line no-undefined */
			balanceCredits: numeric(/** @type {any} */ (wallet).balanceCredits) ?? null,
			/* eslint-disable-next-line no-undefined */
			balanceUsd: numeric(/** @type {any} */ (wallet).balanceUsd) ?? null
		},
		creditsPerUsd,
		asOf: now,
		error
	};
}

/**
 * Read quota with an OpenDesign account's control key (the `vela_ctrl_…` key
 * a device sign-in returns). This is the control-plane channel the official
 * desktop code and magpie's plugin use, and it needs no session cookie:
 *
 *   `GET /api/v1/workspaces/current`                                 → active workspace
 *   `GET /api/v1/workspaces/<id>/billing/preflight`                  → codingPlan.windows
 *   `GET /api/v1/billing/summary`                                    → plan / wallet / renewal
 *
 * All three carry `Authorization: Bearer <controlKey>`; the first is skipped
 * when a workspace id is already configured. Credits arrive as strings of
 * digits and may be large; only display values are converted to numbers.
 * @param {{ controlKey: string, workspaceId?: string, timeoutMs?: number, fetchImpl?: typeof fetch, locale?: "zh"|"en", now?: number }} input
 * @returns {Promise<Record<string, any>>}
 */
export async function readAccountQuota({ controlKey, workspaceId = "", timeoutMs = 20000, fetchImpl = fetch, locale = "zh", now = Date.now() }) {
	if (typeof controlKey !== "string" || controlKey.length === 0) {
		return normalizeQuota({ source: "account", locale, error: "not signed in to an OpenDesign account" });
	}
	const headers = {
		accept: "application/json",
		authorization: `Bearer ${controlKey}`,
		"user-agent": "dsh-opendesign-plus/0.1.0"
	};
	try {
		let id = workspaceId;
		if (id.length === 0) id = (await fetchCurrentWorkspace({ controlKey, fetchImpl, timeoutMs })).id;
		const base = `${CONTROL_API_ORIGIN}/api/v1`;
		const preRes = await fetchImpl(`${base}/workspaces/${encodeURIComponent(id)}/billing/preflight`, {
			headers,
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (preRes.status === 401 || preRes.status === 403) {
			return normalizeQuota({ source: "account", locale, error: "OpenDesign refused the account sign-in — sign in again", now });
		}
		if (!preRes.ok) throw new Error(`the Design Plan read answered ${preRes.status}`);
		const pre = /** @type {Record<string, any>} */ (await preRes.json());
		// the summary is supplementary: its failure must not lose the windows
		let summary = /** @type {Record<string, any>|null} */ (null);
		try {
			const summaryRes = await fetchImpl(`${base}/billing/summary`, { headers, signal: AbortSignal.timeout(timeoutMs) });
			if (summaryRes.ok) summary = /** @type {Record<string, any>} */ (await summaryRes.json());
		} catch {
			summary = null;
		}
		const plan = pre?.codingPlan ?? null;
		const tier = typeof plan?.tier === "string" && plan.tier.length > 0 ? plan.tier : "";
		const membership = typeof summary?.membershipTier === "string" ? summary.membershipTier : "";
		const tierLabel = tier || membership;
		const planName = tierLabel.length > 0 ? `Design Plan ${tierLabel.charAt(0).toUpperCase()}${tierLabel.slice(1)}` : "OpenDesign";
		const quota = normalizeQuota({
			windows: plan?.windows ?? [],
			plan: {
				...(tierLabel.length > 0 ? { id: tierLabel } : { id: "account" }),
				name: planName,
				...(typeof summary?.subscriptionStatus === "string" ? { status: summary.subscriptionStatus } : {}),
				...(summary?.subscriptionCurrentPeriodEnd !== undefined ? { currentPeriodEnd: summary.subscriptionCurrentPeriodEnd } : {})
			},
			wallet: {
				...(pre?.balanceUsd !== undefined ? { balanceUsd: pre.balanceUsd } : summary?.balanceUsd !== undefined ? { balanceUsd: summary.balanceUsd } : {}),
				...(summary?.creditsPerUsd !== undefined ? { creditsPerUsd: summary.creditsPerUsd } : {})
			},
			source: "account",
			locale,
			now
		});
		if (tier.length > 0) quota.tier = tier;
		if (plan !== null && plan.eligible === false && quota.windows.length === 0) {
			quota.error = "This account has no Design Plan allowance; requests draw on the wallet balance.";
		}
		return quota;
	} catch (error) {
		return normalizeQuota({ source: "account", locale, error: error instanceof Error ? error.message : String(error), now });
	}
}
