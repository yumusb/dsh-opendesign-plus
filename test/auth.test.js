import assert from "node:assert/strict";
import test from "node:test";

import {
	CONTROL_API_ORIGIN,
	CLI_VERSION,
	fetchCurrentWorkspace,
	normalizeDeviceStart,
	pollDeviceAuthorization,
	startDeviceAuthorization
} from "../lib/auth.js";
import { readAccountQuota } from "../lib/usage.js";

const jsonResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("the control plane's start answer is validated into a device descriptor", () => {
	const device = normalizeDeviceStart({
		deviceId: "dev_1",
		deviceSecret: "sec_1",
		userCode: "E7B2NS",
		activationUrl: "https://open-design.ai/cloud/cli/activate?deviceId=dev_1&userCode=E7B2NS",
		pollIntervalSeconds: 2,
		expiresAt: "2026-12-14T15:19:58.662Z"
	});
	assert.equal(device.deviceId, "dev_1");
	assert.equal(device.deviceSecret, "sec_1");
	assert.equal(device.userCode, "E7B2NS");
	assert.equal(device.interval, 2);
	assert.equal(device.expiresAt, Date.parse("2026-12-14T15:19:58.662Z"));
	// a half-valid answer fails rather than polling nothing
	assert.throws(() => normalizeDeviceStart({ deviceId: "dev_1" }), /device authorization/);
	// absent expiry falls back to a bounded ten-minute window
	const fallback = normalizeDeviceStart({ deviceId: "d", deviceSecret: "s" });
	assert.ok(fallback.expiresAt > Date.now() + 9 * 60000);
	assert.equal(fallback.interval, 2);
});

test("starting a sign-in posts the CLI version, hostname and profile as vela login does", async () => {
	let seen = null;
	const device = await startDeviceAuthorization({
		hostname: "my-host",
		fetchImpl: async (url, init) => {
			seen = { url, init };
			return jsonResponse({
				deviceId: "dev_1",
				deviceSecret: "sec_1",
				userCode: "E7B2NS",
				activationUrl: "https://open-design.ai/cloud/cli/activate?userCode=E7B2NS",
				pollIntervalSeconds: 2,
				expiresAt: "2026-12-14T15:19:58.662Z"
			}, 201);
		}
	});
	assert.equal(seen.url, `${CONTROL_API_ORIGIN}/api/v1/cli/device-authorizations`);
	assert.equal(seen.init.method, "POST");
	assert.deepEqual(JSON.parse(seen.init.body), { cliVersion: CLI_VERSION, host: "my-host", profile: "prod" });
	assert.equal(device.userCode, "E7B2NS");
});

test("polling: pending, then approved with both keys and the account identity", async () => {
	const pending = await pollDeviceAuthorization({ deviceId: "dev_1", deviceSecret: "sec_1" }, {
		fetchImpl: async () => jsonResponse({ status: "pending" }, 400)
	});
	assert.deepEqual(pending, { state: "pending" });
	const approved = await pollDeviceAuthorization({ deviceId: "dev/1", deviceSecret: "sec_1" }, {
		fetchImpl: async (url, init) => {
			assert.equal(url, `${CONTROL_API_ORIGIN}/api/v1/cli/device-authorizations/dev%2F1/token`);
			assert.equal(init.method, "POST");
			assert.deepEqual(JSON.parse(init.body), { deviceSecret: "sec_1" });
			return jsonResponse({
				controlKey: "vela_ctrl_example",
				runtimeKey: "vela_rt_example",
				user: { id: "usr_1", email: "someone@example.com" }
			});
		}
	});
	assert.deepEqual(approved, {
		state: "approved",
		controlKey: "vela_ctrl_example",
		runtimeKey: "vela_rt_example",
		email: "someone@example.com",
		uid: "usr_1",
		accountId: "someone@example.com"
	});
});

test("polling: an expired code, a denial and a stale secret are terminal and say why", async () => {
	const expired = await pollDeviceAuthorization({ deviceId: "d", deviceSecret: "s" }, {
		fetchImpl: async () => jsonResponse({ status: "expired" }, 404)
	});
	assert.equal(expired.state, "expired");
	assert.match(expired.error, /expired/);
	const denied = await pollDeviceAuthorization({ deviceId: "d", deviceSecret: "s" }, {
		fetchImpl: async () => jsonResponse({ status: "denied" })
	});
	assert.equal(denied.state, "denied");
	const stale = await pollDeviceAuthorization({ deviceId: "d", deviceSecret: "s" }, {
		fetchImpl: async () => jsonResponse({ error: "invalid_device_secret" }, 401)
	});
	assert.equal(stale.state, "error");
	assert.match(stale.error, /code is no longer valid/);
});

test("the active workspace is read with the control key and prefers activeWorkspaceId", async () => {
	const workspace = await fetchCurrentWorkspace({
		controlKey: "vela_ctrl_example",
		fetchImpl: async (url, init) => {
			assert.equal(url, `${CONTROL_API_ORIGIN}/api/v1/workspaces/current`);
			assert.equal(init.headers.authorization, "Bearer vela_ctrl_example");
			return jsonResponse({ activeWorkspaceId: "wrk_active", workspaceId: "wrk_selected", personalMembershipTier: "go" });
		}
	});
	assert.deepEqual(workspace, { id: "wrk_active", activeId: "wrk_active", selectedId: "wrk_selected", tier: "go" });
});

test("account quota reads workspaces/current, preflight and summary with the control key", async () => {
	const calls = [];
	const fetchImpl = async (url, init) => {
		calls.push(String(url));
		assert.equal(init.headers.authorization, "Bearer vela_ctrl_example");
		if (url.endsWith("/workspaces/current")) {
			return jsonResponse({ activeWorkspaceId: "wrk_active", workspaceId: "wrk_selected", personalMembershipTier: "go" });
		}
		if (url.endsWith("/workspaces/wrk_active/billing/preflight")) {
			return jsonResponse({
				balanceUsd: "12.50",
				codingPlan: {
					eligible: true,
					tier: "go",
					windows: [
						{ policyId: "p7", durationSeconds: 604800, resetMode: "anchored_recurring", usedCredits: "15000", limitCredits: "150000", remainingCredits: "135000", resetsAt: "2026-12-21T00:00:00Z" },
						{ policyId: "p5", durationSeconds: 18000, resetMode: "activity_triggered", usedCredits: "5000", limitCredits: "50000", remainingCredits: "45000", resetsAt: "2026-12-14T20:00:00Z" }
					]
				}
			});
		}
		if (url.endsWith("/billing/summary")) {
			return jsonResponse({ membershipTier: "go", subscriptionStatus: "active", subscriptionCurrentPeriodEnd: "2026-12-24T00:00:00Z", creditsPerUsd: 10000 });
		}
		return jsonResponse({ error: "not stubbed" }, 404);
	};
	const quota = await readAccountQuota({ controlKey: "vela_ctrl_example", workspaceId: "", fetchImpl, locale: "en" });
	assert.equal(quota.ok, true);
	assert.equal(quota.source, "account");
	assert.equal(quota.tier, "go");
	// shortest window first, remaining percentages from the string credits
	assert.deepEqual(quota.windows.map((window) => window.label), ["5 hours", "7 days"]);
	assert.equal(quota.windows[0].percent, 90);
	assert.equal(quota.windows[0].remaining, 45000);
	assert.equal(quota.windows[0].limit, 50000);
	assert.equal(quota.windows[1].percent, 90);
	// plan name, renewal and wallet come from the summary/preflight
	assert.equal(quota.plan.name, "Design Plan Go");
	assert.equal(quota.plan.status, "active");
	assert.equal(typeof quota.plan.daysLeft, "number");
	assert.equal(quota.wallet.balanceUsd, 12.5);
	assert.equal(quota.creditsPerUsd, 10000);
	assert.equal(calls.length, 3);
});

test("a configured workspace skips the workspace lookup, and a refused key is reported", async () => {
	const calls = [];
	const okFetch = async (url) => {
		calls.push(String(url));
		if (url.endsWith("/preflight")) {
			return jsonResponse({ codingPlan: { eligible: true, tier: "plus", windows: [{ durationSeconds: 18000, usedCredits: "1", limitCredits: "10", remainingCredits: "9", resetsAt: null }] } });
		}
		return jsonResponse({}, 500);
	};
	const quota = await readAccountQuota({ controlKey: "vela_ctrl_example", workspaceId: "wrk_pinned", fetchImpl: okFetch });
	assert.equal(quota.ok, true);
	assert.equal(quota.windows.length, 1);
	assert.equal(quota.windows[0].resetAt, null);
	assert.equal(calls.some((url) => url.endsWith("/workspaces/current")), false);
	assert.equal(calls[0], `${CONTROL_API_ORIGIN}/api/v1/workspaces/wrk_pinned/billing/preflight`);
	// the summary answered 500: the windows still survive
	assert.equal(quota.plan.name, "Design Plan Plus");
	const refused = await readAccountQuota({
		controlKey: "vela_ctrl_bad",
		workspaceId: "wrk_pinned",
		fetchImpl: async () => jsonResponse({ error: "unauthorized" }, 401)
	});
	assert.equal(refused.ok, false);
	assert.match(refused.error, /refused the account sign-in/);
	const missing = await readAccountQuota({ controlKey: "", workspaceId: "wrk_pinned" });
	assert.equal(missing.ok, false);
	assert.match(missing.error, /not signed in/);
});
