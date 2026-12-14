// @ts-check
/**
 * OpenDesign account sign-in.
 *
 * The same device authorization the OpenDesign desktop CLI (`vela login`)
 * runs, and that magpie's MIT plugin `@magpie-community/opencode-opendesign-auth`
 * (packages/opendesign) implements:
 *
 *   1. `POST {CONTROL}/api/v1/cli/device-authorizations`
 *        { cliVersion, host, profile: "prod" }
 *      → { deviceId, deviceSecret, userCode, activationUrl, expiresAt,
 *          pollIntervalSeconds }
 *   2. the user opens `activationUrl` and approves — that page says the CLI
 *      is signing in;
 *   3. `POST {CONTROL}/api/v1/cli/device-authorizations/{deviceId}/token`
 *        { deviceSecret }
 *      answers `pending` until approved, then returns the account's two keys:
 *        controlKey  `vela_ctrl_…`  → the control plane (plan, wallet, windows)
 *        runtimeKey                  → the model gateway (same role as `sk-amr-…`)
 *      plus `user: { id, email }`.
 *
 * The keys do not expire and there is no refresh step. This module only talks
 * to the control plane; storing keys and polling cadence belong to the host.
 *
 * @module dsh-opendesign-plus/auth
 */

/** The Vela control plane (plan, wallet, windows, workspace, sign-in). */
export const CONTROL_API_ORIGIN = "https://amr-api.open-design.ai";

/** What the sign-in says it is, as `vela login` does. */
export const CLI_VERSION = "0.1.4";

const USER_AGENT = "dsh-opendesign-plus/0.1.0";

/** @param {unknown} value */
const text = (value) => (typeof value === "string" && value.trim().length > 0 ? value.trim() : "");

/**
 * @param {unknown} value
 * @returns {Record<string, any>}
 */
async function readJson(response) {
	try {
		const body = await response.json();
		return body !== null && typeof body === "object" ? /** @type {Record<string, any>} */ (body) : {};
	} catch {
		return {};
	}
}

/**
 * Validate the control plane's start answer into the device descriptor the
 * poller needs. Absent required fields make the start fail rather than poll a
 * half-valid authorization.
 * @param {Record<string, any>} body
 * @returns {{ deviceId: string, deviceSecret: string, userCode: string, activationUrl: string, interval: number, expiresAt: number }}
 */
export function normalizeDeviceStart(body) {
	const deviceId = text(body?.deviceId);
	const deviceSecret = text(body?.deviceSecret);
	if (!deviceId || !deviceSecret) throw new Error("the control plane answered without a device authorization");
	const interval = Number(body?.pollIntervalSeconds);
	const expiresAt = Date.parse(String(body?.expiresAt ?? ""));
	return {
		deviceId,
		deviceSecret,
		userCode: text(body?.userCode),
		activationUrl: text(body?.activationUrl),
		interval: Number.isFinite(interval) && interval > 0 ? interval : 2,
		expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + 10 * 60_000
	};
}

/**
 * Open a device authorization. `host` is this computer's name, exactly as
 * `vela login` sends it (the OS hostname); the control plane records it on
 * the approval page so the user can recognise the machine.
 * @param {{ fetchImpl?: typeof fetch, hostname?: string, timeoutMs?: number }} [options]
 * @returns {Promise<{ deviceId: string, deviceSecret: string, userCode: string, activationUrl: string, interval: number, expiresAt: number }>}
 */
export async function startDeviceAuthorization({ fetchImpl = fetch, hostname, timeoutMs = 20000 } = {}) {
	let name = "";
	try {
		const { hostname: osHostname } = await import("node:os");
		name = String((hostname ?? osHostname()) ?? "").trim();
	} catch {
		name = "";
	}
	if (!name) throw new Error("the computer's hostname could not be read for the sign-in");
	const res = await fetchImpl(`${CONTROL_API_ORIGIN}/api/v1/cli/device-authorizations`, {
		method: "POST",
		headers: {
			accept: "application/json",
			"content-type": "application/json",
			"user-agent": USER_AGENT
		},
		body: JSON.stringify({ cliVersion: CLI_VERSION, host: name, profile: "prod" }),
		signal: AbortSignal.timeout(timeoutMs)
	});
	const body = await readJson(res);
	if (!res.ok) {
		const message = text(body?.error?.message) || text(body?.message) || text(body?.error) || `HTTP ${res.status}`;
		throw new Error(`sign-in could not start: the control plane answered ${res.status} (${message})`);
	}
	return normalizeDeviceStart(body);
}

/**
 * Poll one device authorization once.
 *
 * The caller waits `interval` seconds between polls. A pending answer (or an
 * unrecognized 2xx/429/5xx answer) is reported as `pending`; network failures
 * reject and the caller may simply poll again. Expiry, refusal and denial are
 * terminal and say why.
 * @param {{ deviceId: string, deviceSecret: string }} device
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ state: "pending" } | { state: "approved", runtimeKey: string, controlKey: string, email: string, uid: string, accountId: string } | { state: "expired"|"denied"|"error", error: string }>}
 */
export async function pollDeviceAuthorization(device, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
	const res = await fetchImpl(
		`${CONTROL_API_ORIGIN}/api/v1/cli/device-authorizations/${encodeURIComponent(device.deviceId)}/token`,
		{
			method: "POST",
			headers: { accept: "application/json", "content-type": "application/json", "user-agent": USER_AGENT },
			body: JSON.stringify({ deviceSecret: device.deviceSecret }),
			signal: AbortSignal.timeout(timeoutMs)
		}
	);
	const body = await readJson(res);
	const user = body?.user ?? {};
	const runtimeKey = text(body?.runtimeKey) || text(user?.runtimeKey);
	const controlKey = text(body?.controlKey) || text(user?.controlKey);
	if (runtimeKey && controlKey) {
		const email = text(user?.email);
		const uid = text(user?.id) || text(user?.appUserId);
		return { state: "approved", runtimeKey, controlKey, email, uid, accountId: email || uid };
	}
	const status = String(body?.status ?? "").toLowerCase();
	if (res.status === 404 || ["expired", "canceled", "cancelled", "denied", "rejected"].includes(status)) {
		return { state: status === "denied" || status === "rejected" ? "denied" : "expired", error: `the sign-in request was ${status || "not found"} — start again` };
	}
	if (res.status === 401) {
		const why = text(body?.error) || text(body?.error?.message);
		return { state: "error", error: why === "invalid_device_secret" ? "the code is no longer valid — start again" : "the approval is no longer valid — start again" };
	}
	return { state: "pending" };
}

/**
 * Read the account's active workspace from the control plane with a control
 * key. `activeWorkspaceId` is the one billing/allowance reads use (magpie's
 * plugin reads it the same way); `workspaceId` is what the console currently
 * has selected and serves as a fallback.
 * @param {{ controlKey: string, fetchImpl?: typeof fetch, timeoutMs?: number }} input
 * @returns {Promise<{ id: string, activeId: string, selectedId: string, tier: string }>}
 */
export async function fetchCurrentWorkspace({ controlKey, fetchImpl = fetch, timeoutMs = 20000 }) {
	const res = await fetchImpl(`${CONTROL_API_ORIGIN}/api/v1/workspaces/current`, {
		headers: { accept: "application/json", authorization: `Bearer ${controlKey}`, "user-agent": USER_AGENT },
		signal: AbortSignal.timeout(timeoutMs)
	});
	if (!res.ok) throw new Error(`the workspace read answered ${res.status}`);
	const body = await readJson(res);
	const active = text(body?.activeWorkspaceId);
	const selected = text(body?.workspaceId);
	const id = active || selected;
	if (!id) throw new Error("the account has no active workspace");
	return { id, activeId: active || selected, selectedId: selected || active, tier: text(body?.personalMembershipTier) };
}
