// @ts-check
/**
 * dsh-opendesign-plus — host half.
 *
 * A STANDALONE OpenDesign adapter: this plugin owns the model-picker route
 * outright (`ctx.llm.registerAdapter`) instead of writing into `llm-pi-ai`'s
 * configuration. Its settings namespace IS the provider profile — endpoint,
 * credential, model list, per-model wire protocol, context, modalities,
 * thinking levels and the usage channels all resolve here; nothing in
 * `llm-pi-ai`'s section is read or written.
 *
 * What this buys over a pi-ai route:
 * - the model list is the gateway's own live `/v1/models` (authenticated), so
 *   context windows, output caps, modalities and reasoning flags are current
 *   instead of a snapshot shipped inside a DSH package;
 * - three wire protocols (Chat Completions / Responses / Anthropic Messages)
 *   are selectable per model on one base URL;
 * - the plugin card reports the plugin's own token ledger, and optionally the
 *   subscription's 5-hour / 7-day quota through the desktop `vela` CLI or a
 *   console session — the gateway itself publishes no usage route.
 *
 * Surfaces:
 * - `GET  /dsh-opendesign-plus/config`       — redacted configuration.
 * - `POST /dsh-opendesign-plus/config`       — save fields (key via credentials).
 * - `GET  /dsh-opendesign-plus/models-info`  — served set + live candidates.
 * - `POST /dsh-opendesign-plus/models-apply` — write exactly the picked ids.
 * - `POST /dsh-opendesign-plus/models-refresh` — full-mirror of the live list.
 * - `POST /dsh-opendesign-plus/test`         — credential/connectivity probe.
 * - `GET  /dsh-opendesign-plus/usage`        — local ledger + quota snapshot.
 * - `GET  /dsh-opendesign-plus/reset-cards`   — available reset cards (count, nearest expiry).
 * - `POST /dsh-opendesign-plus/reset-cards/use` — spend the earliest-expiring card safely.
 * - `POST /dsh-opendesign-plus/login/start`   — begin OpenDesign account device sign-in.
 * - `GET  /dsh-opendesign-plus/login/status`  — sign-in state (code, URL, account).
 * - `POST /dsh-opendesign-plus/login/cancel`  — abandon a pending sign-in.
 * - Browser card in Settings → Plugins (self-hosted bundle, boot-graph row).
 *
 * Coexistence: while another adapter still owns the same route key, adapter
 * registration is refused (`DUPLICATE_ADAPTER`); the plugin logs the remedy and
 * retries, so flipping over is a config edit.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { LlmError, assertUsableApiKey, credentialRef, launchEnvironmentOf } from "./dsh-compat.js";
import { Config } from "./config-schema.js";
import {
	catalogEntryFields,
	fetchLiveModels,
	fetchPlans,
	mergeCatalog,
	normalizeLocale,
	resolveEntry,
	servedEntries
} from "./catalog.js";
import { OpenDesignAdapter } from "./adapter.js";
import { fetchCurrentWorkspace, pollDeviceAuthorization, startDeviceAuthorization } from "./auth.js";
import { readAccountQuota, recordUsage, summarizeUsage, windowLabel } from "./usage.js";
import {
	FINAL_STATUSES,
	clearPendingReset,
	fetchResetCards,
	newOperationId,
	operationOutcome,
	postResetCard,
	readPendingReset,
	readResetOperation,
	savePendingReset
} from "./reset-cards.js";

export { Config, WIRE_PROTOCOLS } from "./config-schema.js";

export const name = "dsh-opendesign-plus";

/**
 * Required services. `settings` is declared because the web routes and the
 * card read and write this plugin's namespace through `ctx.settings`; cordis
 * refuses that access unless the service is injected. `credentials`,
 * `attachments`, `configEditor` and `fs` stay optional and are reached through
 * `ctx.get`.
 */
export const inject = ["llm", "settings", "webServer"];

/** Settings namespace owned by this plugin. */
export const namespace = "dsh-opendesign-plus";

const NS = namespace;

/** Checked route-key spelling (also enforced by the config schema). */
const ROUTE_KEY_RE = /^[a-z0-9][a-z0-9-]*$/;

/** How long a fetched live catalog is served before a card open refetches it. */
const CATALOG_TTL_MS = 5 * 60 * 1000;

/**
 * Read an effective settings value on both DSH settings generations. DSH
 * <= 0.1.6 exposes `get()`; DSH >= 0.1.7 exposes Loader Config projections
 * through `describe()` and no longer has `get()`.
 *
 * @param {import("@deepseek-ai/cordis").Context} ctx
 * @param {string} ns
 * @returns {any}
 */
function settingsValue(ctx, ns) {
	if (typeof ctx.settings.get === "function") return ctx.settings.get(ns);
	if (typeof ctx.settings.describe !== "function") return undefined;
	return ctx.settings.describe().find((entry) => entry.ns === ns)?.value;
}

/**
 * The active UI language, read from DSH's own `locale` settings namespace.
 * Absent or unknown falls back to `zh`, matching the rest of the harness.
 * @param {import("@deepseek-ai/cordis").Context} ctx
 * @returns {"zh"|"en"}
 */
function uiLocale(ctx) {
	return normalizeLocale(settingsValue(ctx, "locale")?.preference);
}

/**
 * @param {import("@deepseek-ai/cordis").Context} ctx
 * @param {string} refName
 * @returns {Promise<string|undefined>}
 */
async function resolveCredential(ctx, refName) {
	const credentials = ctx.get("credentials");
	const hit = credentials !== undefined ? await credentials.resolve(refName) : launchEnvironmentOf(ctx).get(refName);
	const value = /** @type {any} */ (hit)?.value;
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * @param {import("@deepseek-ai/cordis").Context} ctx
 * @param {string} refName
 * @returns {Promise<string>}
 */
async function requireCredential(ctx, refName) {
	const value = await resolveCredential(ctx, refName);
	if (value === undefined) {
		throw new LlmError(
			`no API key — store credential ${refName} (Web Settings → Models, or ~/.dsh/.credentials.yaml)`,
			"MISSING_CREDENTIAL"
		);
	}
	return assertUsableApiKey(value, NS, refName);
}

/**
 * Read a JSON-shaped request body.
 * @param {import("http").IncomingMessage} req
 * @returns {Promise<Record<string, unknown>>}
 */
function readJsonBody(req) {
	return new Promise((resolve, reject) => {
		/** @type {Buffer[]} */
		const chunks = [];
		req.on("data", (chunk) => chunks.push(chunk));
		req.on("end", () => {
			try {
				const text = Buffer.concat(chunks).toString("utf8");
				resolve(text.length === 0 ? {} : JSON.parse(text));
			} catch {
				reject(new Error("invalid JSON body"));
			}
		});
		req.on("error", reject);
	});
}

/**
 * The wire base for gateway listing: settings `baseURL` with its version
 * segment (`.../v1`) normalized.
 * @param {string} baseURL
 */
function wireBase(baseURL) {
	const base = String(baseURL ?? "").replace(/\/+$/, "");
	return /\/v\d+$/.test(base) ? base : `${base}/v1`;
}

/**
 * Refuse a state-changing request a random web page could forge.
 * @param {import("http").IncomingMessage} req
 */
function assertMutationRequest(req) {
	const method = String(req.method ?? "GET").toUpperCase();
	if (method !== "POST") throw new Error(`${method} is not allowed here; use POST`);
	const headers = /** @type {any} */ (req.headers ?? {});
	const site = headers["sec-fetch-site"];
	if (typeof site === "string" && site.length > 0 && site !== "same-origin" && site !== "none") {
		throw new Error("cross-site requests are refused");
	}
	const contentType = headers["content-type"];
	if (typeof contentType === "string" && contentType.length > 0 && !contentType.toLowerCase().startsWith("application/json")) {
		throw new Error("content-type must be application/json");
	}
}

/**
 * A short content hash for the client bundle URL, so a changed file reaches an
 * open page on a hard refresh instead of a stale cached module.
 * @param {string} text
 * @returns {string}
 */
function shortHash(text) {
	return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

/**
 * Inject one graph row into the index.html boot manifest
 * (`window.__DSH_BOOT__ = [...]`), skipping when the id is already present.
 * @param {string} html
 * @param {{ id: string, url: string, rev: string, inject?: string[], immediately?: boolean }} row
 */
function injectGraphRow(html, row) {
	const marker = "window.__DSH_BOOT__ = ";
	const start = html.indexOf(marker);
	if (start === -1) return html;
	const bodyStart = start + marker.length;
	const end = html.indexOf("</script>", bodyStart);
	if (end === -1) return html;
	let graph;
	try {
		graph = JSON.parse(html.slice(bodyStart, end).trim());
	} catch {
		return html;
	}
	if (!Array.isArray(graph)) return html;
	if (graph.some((entry) => entry !== null && typeof entry === "object" && entry.id === row.id)) return html;
	graph.push(row);
	return html.slice(0, bodyStart) + JSON.stringify(graph).replaceAll("<", "\\u003c") + html.slice(end);
}

/**
 * @param {import("@deepseek-ai/cordis").Context} ctx
 * @param {Record<string, unknown>} rawConfig - loader entry config.
 */
export function apply(ctx, rawConfig = {}) {
	// ── settings section ──────────────────────────────────────────────────
	// DSH 0.1.0 / 0.1.1 exposes Settings scopes directly. 0.1.2 through 0.1.6
	// adds installSection(), while 0.1.7 switches to Loader Config.
	const legacySettings = typeof ctx.settings.register === "function"
		&& typeof ctx.settings.get === "function";
	const legacySectionInstaller = legacySettings
		&& typeof ctx.settings.installSection === "function";
	let directConfig = rawConfig;
	let current = () => directConfig;
	let lastRaw = /** @type {unknown} */ (undefined);
	let memoized = /** @type {ReturnType<typeof Config>|undefined} */ (undefined);
	/** Drop the memoized generation (called on every source attach/change). */
	const invalidate = () => {
		lastRaw = undefined;
		memoized = undefined;
	};
	const resolved = () => {
		const raw = current();
		if (raw === lastRaw && memoized !== undefined) return memoized;
		const next = /** @type {ReturnType<typeof Config>} */ (Config(raw));
		lastRaw = raw;
		memoized = next;
		return next;
	};
	resolved();

	// ── live metadata (authenticated gateway list + public pricing catalog) ──
	/** @type {Map<string, Record<string, any>>} */
	let plans = new Map();
	/** @type {string|null} */
	let plansError = null;
	let plansAt = 0;
	/** @type {Map<string, Record<string, any>>} */
	let catalog = new Map();
	/** @type {string[]} */
	let liveIds = [];
	/** @type {string[]} */
	let mediaIds = [];
	/** @type {string|null} */
	let liveError = null;
	let liveAt = 0;
	/** @type {string|null} */
	let catalogBase = null;
	/** @type {Promise<void>|null} */
	let catalogInflight = null;

	const refreshCatalog = ({ force = false } = {}) => {
		if (catalogInflight !== null) return catalogInflight;
		const config = resolved();
		const fresh = liveIds.length > 0 && catalogBase === config.baseURL && Date.now() - liveAt < CATALOG_TTL_MS;
		if (!force && fresh) return Promise.resolve();
		catalogInflight = (async () => {
			try {
				const key = await resolveCredential(ctx, config.apiKeyEnv);
				if (key === undefined) {
					liveError = `no credential ${config.apiKeyEnv} is stored yet — save an API key on this card`;
					liveIds = [];
					mediaIds = [];
					catalogBase = config.baseURL;
					return;
				}
				const wantPlans = plans.size === 0 || Date.now() - plansAt > 86400000;
				const [rowsResult, planResult] = await Promise.all([
					fetchLiveModels(config.baseURL, key, { timeoutMs: config.timeoutMs, retries: config.retries })
						.then((rows) => ({ rows, error: null }))
						.catch((error) => ({ rows: null, error: error instanceof Error ? error.message : String(error) })),
					wantPlans
						? fetchPlans({ timeoutMs: Math.max(config.timeoutMs, 20000) })
						: Promise.resolve({ models: plans, plans: [], error: plansError })
				]);
				if (rowsResult.rows === null) {
					liveError = rowsResult.error ?? "gateway /models failed";
					return;
				}
				if (wantPlans) {
					plans = planResult.models;
					plansError = planResult.error;
					plansAt = Date.now();
				}
				const merged = mergeCatalog(rowsResult.rows, plans);
				catalog = merged.catalog;
				liveIds = merged.liveIds;
				mediaIds = merged.mediaIds;
				catalogBase = config.baseURL;
				liveAt = Date.now();
				liveError = null;
			} catch (error) {
				// A credential service that throws, or any unexpected failure of the
				// metadata path, must leave the route serving the stored entries
				// instead of rejecting an unawaited promise.
				liveError = error instanceof Error ? error.message : String(error);
				ctx.logger.warn(`dsh-opendesign-plus: live catalog refresh failed (${liveError})`);
			}
		})().finally(() => {
			catalogInflight = null;
		});
		return catalogInflight;
	};
	void refreshCatalog();

	// ── the adapter ────────────────────────────────────────────────────────
	const adapter = new OpenDesignAdapter({
		options: resolved,
		// The key ref can be renamed in settings; resolve by the passed name.
		resolveApiKey: (ref) => requireCredential(ctx, typeof ref === "string" && ref.length > 0 ? ref : resolved().apiKeyEnv),
		resolveAttachments: () => ctx.get("attachments"),
		metadata: () => catalog,
		liveIds: () => liveIds,
		// lets the adapter await the catalog when a stored entry lacks a protocol
		loadMetadata: () => refreshCatalog(),
		// read per call, so a language change reaches the picker without a restart
		locale: () => uiLocale(ctx),
		recordUsage: (record) => {
			void recordUsage(record);
		}
	});

	// ── adapter registration (conflict-tolerant; retry on route collision) ─
	/** @type {import("@deepseek-ai/dsh-llm").AdapterRegistrationHandle|null} */
	let registration = null;
	/** @type {string|null} */
	let registeredRoute = /** @type {string|null} */ (null);
	/** The `retries` value the current registration captured, for change detection. */
	let registeredRetries = resolved().retries;
	/** @type {ReturnType<typeof setInterval>|undefined} */
	let retryTimer;
	const stopRetry = () => {
		if (retryTimer !== undefined) {
			clearInterval(retryTimer);
			retryTimer = undefined;
		}
	};
	function tryRegister() {
		const route = resolved().providerRoute;
		if (!ROUTE_KEY_RE.test(route)) return;
		if (route === registeredRoute) return;
		if (registration === null) {
			try {
				registration = ctx.llm.registerAdapter([route], adapter);
			} catch (error) {
				if (/** @type {any} */ (error)?.code !== "DUPLICATE_ADAPTER") throw error;
				if (retryTimer === undefined) {
					ctx.logger.warn(`dsh-opendesign-plus: route "${route}" is currently owned by another adapter (llm-pi-ai?) — clear that route's configuration and restart dsh web; both routes work in parallel meanwhile; retrying every 30 s`);
					retryTimer = setInterval(function retry() {
						try {
							tryRegister();
						} catch {
							// keep retrying; the warn above explains the state
						}
					}, 30000);
					retryTimer.unref?.();
				}
				return;
			}
		} else {
			try {
				registration.replace([route]);
			} catch (error) {
				ctx.logger.error(`dsh-opendesign-plus: keeping routes "${registeredRoute}" after a refused replace (${/** @type {any} */ (error)?.message ?? String(error)})`);
				return;
			}
		}
		registeredRoute = route;
		stopRetry();
	}
	tryRegister();

	// ── settings compatibility ─────────────────────────────────────────────
	// Old DSH owns a separate Settings section; new DSH owns Loader Config.
	const onConfigChange = () => {
		// re-judge every memoized resolution, as the old seam requires: a source
		// that mutates in place keeps its identity, so caching by reference alone
		// would serve stale configuration
		invalidate();
		try {
			// Switching gateways changes which models exist: reload the catalog
			// instead of serving the previous gateway's list until the user presses
			// "refresh" or restarts DSH.
			const nextBaseURL = resolved().baseURL;
			if (nextBaseURL !== catalogBase) {
				void refreshCatalog({ force: true });
			}
			tryRegister();
			// The runtime captures the retry policy at registration, so a live
			// change to `retries` only takes effect through a replace.
			if (registration !== null && registeredRetries !== resolved().retries) {
				registration.replace([resolved().providerRoute]);
				registeredRetries = resolved().retries;
			}
		} catch (error) {
			ctx.logger.error("dsh-opendesign-plus: adapter registration failed");
			ctx.logger.error(/** @type {Error} */ (error));
		}
	};
	const hooks = /** @type {any} */ ({
		setSource: (source) => {
			current = source;
			invalidate();
		},
		onChange: onConfigChange
	});
	if (legacySectionInstaller) {
		// DSH <= 0.1.6: Settings owns the user layer and pushes live snapshots
		// through installSection().
		ctx.settings.installSection(ctx, NS, Config, rawConfig, hooks);
	} else if (legacySettings) {
		// DSH 0.1.0 / 0.1.1: the same live settings contract predates the
		// installSection() convenience method. Keep the owner scope as our
		// source and observe it just as the later helper does.
		const scope = ctx.settings.register(NS, Config, { base: rawConfig });
		current = typeof scope?.get === "function"
			? () => scope.get()
			: () => ctx.settings.get(NS) ?? rawConfig;
		invalidate();
		onConfigChange();
		if (typeof scope?.watch === "function") {
			ctx.effect(() => scope.watch(onConfigChange), "dsh-opendesign-plus: legacy settings watcher");
		}
	} else {
		// DSH >= 0.1.7: Loader Config is authoritative. The plugin ships its own
		// card, so suppress any future schema-generated duplicate page.
		if (typeof ctx.settings.configure === "function") {
			ctx.effect(() => ctx.settings.configure({ auto: false }, ctx.fiber), "dsh-opendesign-plus: settings presentation");
		}
		onConfigChange();
	}

	/**
	 * Persist a patch to this plugin on either settings generation and return
	 * the configuration that the caller just committed.
	 *
	 * Old Settings applies the patch live. New DSH deliberately keeps these
	 * fields ordinary (so old DSH can still parse them), therefore writes go
	 * through ConfigEditor and the normal Loader/HMR lifecycle.
	 * @param {Record<string, unknown>} patch
	 */
	const updateOwnConfig = async (patch) => {
		if (legacySettings) {
			await ctx.settings.update(NS, patch);
			return resolved();
		}

		const entry = ctx.fiber?.entry;
		const editor = ctx.get("configEditor");
		if (entry !== undefined && typeof editor?.edit === "function") {
			/** @type {Record<string, unknown>|undefined} */
			let written;
			await editor.edit(entry, (raw) => {
				const base = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
				written = { ...base, ...structuredClone(patch) };
				// Match ConfigEditor's eventual validation here so the returned
				// snapshot can never claim a value the Loader would reject.
				Config(written);
				return written;
			});
			return Config(written ?? { ...resolved(), ...patch });
		}

		// Transitional host fallback: a settings implementation may have removed
		// installSection while still accepting direct namespace updates.
		if (typeof ctx.settings.update === "function") {
			const ns = ctx.fiber?.entry?.options?.id ?? NS;
			await ctx.settings.update(ns, patch);
			return Config(settingsValue(ctx, ns) ?? { ...resolved(), ...patch });
		}
		throw new Error("DSH has no writable configuration service for this plugin");
	};

	// ── web routes ─────────────────────────────────────────────────────────
	/** @param {import("http").ServerResponse} res */
	const jsonResponse = (res) => {
		res.setHeader("content-type", "application/json; charset=utf-8");
		res.setHeader("cache-control", "no-store");
	};

	/**
	 * The card's display fields for one model, from the catalog where possible.
	 * @param {string} id
	 * @param {Record<string, unknown>|undefined} stored - the configured entry.
	 * @param {"zh"|"en"} [locale]
	 * @returns {Record<string, unknown>}
	 */
	const modelRow = (id, stored, locale) => {
		const fields = catalogEntryFields(id, catalog, stored?.api ?? resolved().defaultApi);
		const resolvedEntry = resolveEntry(id, stored, catalog, locale);
		return {
			...fields,
			...(resolvedEntry.api !== undefined ? { api: resolvedEntry.api } : {}),
			...(resolvedEntry.kind !== undefined ? { kind: resolvedEntry.kind } : {}),
			...(resolvedEntry.creditMultiplier !== undefined ? { creditMultiplier: resolvedEntry.creditMultiplier } : {}),
			...(resolvedEntry.tierAvailability !== undefined ? { tierAvailability: resolvedEntry.tierAvailability } : {}),
			...(stored !== undefined ? { configured: true } : { configured: false })
		};
	};

	// Everything the card needs in one payload: the served set and the gateway's
	// full live list as editable candidates, plus staleness and the errors.
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/models-info",
		handler: async (_req, res) => {
			jsonResponse(res);
			try {
				const config = resolved();
				await refreshCatalog();
				const locale = uiLocale(ctx);
				const served = servedEntries(config.models, config.modelSource, liveIds);
				const configuredById = new Map(config.models.map((entry) => [entry.id, /** @type {Record<string, unknown>} */ (entry)]));
				res.end(JSON.stringify({
					ok: true,
					providerRoute: config.providerRoute,
					baseURL: config.baseURL,
					defaultApi: config.defaultApi,
					modelSource: config.modelSource,
					apiKeyEnv: config.apiKeyEnv,
					keyConfigured: (await resolveCredential(ctx, config.apiKeyEnv)) !== undefined,
					served: served.map((entry) => modelRow(entry.id, entry, locale)),
					candidates: liveIds.map((id) => modelRow(id, configuredById.get(id), locale)),
					media: mediaIds.map((id) => {
						const entry = catalog.get(id) ?? {};
						return { id, name: entry.name ?? id, kind: entry.kind ?? "media" };
					}),
					configured: config.models.map((entry) => modelRow(entry.id, entry, locale)),
					stale: liveIds.length > 0 && Date.now() - liveAt > CATALOG_TTL_MS,
					catalogAt: liveAt === 0 ? null : liveAt,
					error: liveError,
					plansError
				}));
			} catch (error) {
				res.statusCode = 502;
				res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: models info route");

	// Credential/connectivity probe. The gateway's `/v1/models` is
	// AUTHENTICATED (`401 missing_api_key` without a key), so this is an honest
	// credential check that costs no tokens — unlike an inference probe.
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/test",
		handler: async (req, res) => {
			jsonResponse(res);
			try {
				assertMutationRequest(req);
				const config = resolved();
				const body = await readJsonBody(req).catch(() => ({}));
				const draftBase = typeof body.baseURL === "string" ? body.baseURL.trim() : "";
				const baseURL = draftBase.length > 0 ? draftBase : config.baseURL;
				// the runtime key stored by the account sign-in; there is no manual key input
				const key = await requireCredential(ctx, config.apiKeyEnv);
				const started = Date.now();
				const rows = await fetchLiveModels(baseURL, key, { timeoutMs: Math.max(config.timeoutMs, 15000), retries: 0 });
				const merged = mergeCatalog(rows, plans);
				res.end(JSON.stringify({
					ok: true,
					baseURL,
					apiKeyEnv: config.apiKeyEnv,
					models: merged.liveIds.length,
					media: merged.mediaIds.length,
					ms: Date.now() - started,
					via: `${wireBase(baseURL)}/models`
				}));
			} catch (error) {
				res.statusCode = 502;
				res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: connection test route");

	// Write exactly the picked ids. An empty pick is legal: it disables every
	// model, which the `selected` source makes expressible.
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/models-apply",
		handler: async (req, res) => {
			jsonResponse(res);
			try {
				assertMutationRequest(req);
				const config = resolved();
				const body = await readJsonBody(req);
				const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === "string" && id.length > 0) : null;
				if (ids === null) throw new Error("ids must be an array of model ids");
				const unknown = ids.filter((id) => !liveIds.includes(id));
				if (unknown.length > 0) throw new Error(`the gateway does not list: ${unknown.join(", ")} — press "refresh" first`);
				const models = ids.map((id) => catalogEntryFields(id, catalog, config.defaultApi));
				await updateOwnConfig({ models, modelSource: "selected" });
				res.end(JSON.stringify({ ok: true, provider: config.providerRoute, total: models.length, models: ids }));
			} catch (error) {
				res.statusCode = 400;
				res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: models apply route");

	// Full-mirror sync of the live list into the plugin's own model list.
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/models-refresh",
		handler: async (req, res) => {
			jsonResponse(res);
			try {
				assertMutationRequest(req);
				const config = resolved();
				await refreshCatalog({ force: true });
				if (liveError !== null) throw new Error(liveError);
				const previous = new Set(config.models.map((model) => model.id));
				const models = liveIds.map((id) => catalogEntryFields(id, catalog, config.defaultApi));
				await updateOwnConfig({ models, modelSource: "selected" });
				res.end(JSON.stringify({
					ok: true,
					total: liveIds.length,
					added: liveIds.filter((id) => !previous.has(id)),
					removed: [...previous].filter((id) => !liveIds.includes(id)),
					media: mediaIds.length,
					at: new Date().toISOString(),
					via: `${wireBase(config.baseURL)}/models`
				}));
			} catch (error) {
				res.statusCode = 502;
				res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: models refresh route");

	// ── configuration route ────────────────────────────────────────────────
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/config",
		handler: async (req, res) => {
			jsonResponse(res);
			try {
				const config = resolved();
				if (req.method !== "POST") {
					res.end(JSON.stringify({
						ok: true,
						providerRoute: config.providerRoute,
						baseURL: config.baseURL,
						apiKeyEnv: config.apiKeyEnv,
						keyConfigured: (await resolveCredential(ctx, config.apiKeyEnv)) !== undefined,
						defaultApi: config.defaultApi,
						showUsage: config.showUsage,
						accountConfigured: (await resolveCredential(ctx, CONTROL_KEY_REF)) !== undefined,
						accountEmail: config.accountEmail,
						workspaceId: config.workspaceId,
						modelSource: config.modelSource,
						retries: config.retries,
						timeoutMs: config.timeoutMs,
						streamTimeoutMs: config.streamTimeoutMs,
						defaultContextWindow: config.defaultContextWindow,
						defaultMaxTokens: config.defaultMaxTokens,
						models: config.models
					}));
					return;
				}
				assertMutationRequest(req);
				const body = await readJsonBody(req);
				/** @type {Record<string, unknown>} */
				const patch = {};
				if (typeof body.baseURL === "string") {
					const next = body.baseURL.trim();
					if (!/^https?:\/\/[^/]/.test(next)) throw new Error("baseURL must start with http:// or https://");
					patch.baseURL = next;
				}
				if (typeof body.defaultApi === "string") patch.defaultApi = body.defaultApi;
				if (typeof body.showUsage === "boolean") patch.showUsage = body.showUsage;
				if (typeof body.workspaceId === "string") patch.workspaceId = body.workspaceId.trim();
				const next = Object.keys(patch).length > 0 ? await updateOwnConfig(patch) : config;
				res.end(JSON.stringify({
					ok: true,
					baseURL: next.baseURL,
					apiKeyEnv: next.apiKeyEnv,
					keyConfigured: (await resolveCredential(ctx, next.apiKeyEnv)) !== undefined,
					defaultApi: next.defaultApi,
					showUsage: next.showUsage,
					accountConfigured: (await resolveCredential(ctx, CONTROL_KEY_REF)) !== undefined,
					accountEmail: next.accountEmail,
					workspaceId: next.workspaceId,
					modelSource: next.modelSource
				}));
			} catch (error) {
				res.statusCode = 400;
				res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: config route");

	// ── usage route ────────────────────────────────────────────────────────
	// Two independent readings side by side: this plugin's own token ledger, and
	// the subscription's rolling credit windows read from the control plane with
	// the control key the account sign-in stored. The account sign-in is the
	// only credential mechanism: no console cookie, no vela CLI.
	/** @type {Map<string, { at: number, value: any }>} */
	const quotaCache = new Map();
	const QUOTA_CACHE_MS = 60000;
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/usage",
		handler: async (req, res) => {
			jsonResponse(res);
			try {
				const config = resolved();
				const url = new URL(String(req.url ?? "/"), "http://127.0.0.1");
				const force = url.searchParams.get("force") === "1";
				const locale = uiLocale(ctx);
				const local = await summarizeUsage();
				// `showUsage` only toggles the usage block on the settings card; the
				// sidebar footer widget is independent and always receives the quota.
				const cacheKey = `${config.workspaceId}`;
				const cached = quotaCache.get(cacheKey);
				if (!force && cached !== undefined && Date.now() - cached.at < QUOTA_CACHE_MS) {
					res.end(JSON.stringify({ ok: true, source: "account", local, quota: cached.value }));
					return;
				}
				const controlKey = await resolveCredential(ctx, CONTROL_KEY_REF);
				const quota = controlKey === undefined
					? { ok: false, source: "account", windows: [], error: "not signed in to an OpenDesign account — use the OpenDesign account sign-in on this card" }
					: await readAccountQuota({ controlKey, workspaceId: config.workspaceId, locale });
				// a successful read is cached; a failure is not, so the next open retries
				if (quota.ok === true) quotaCache.set(cacheKey, { at: Date.now(), value: quota });
				res.end(JSON.stringify({ ok: true, source: "account", local, quota }));
			} catch (error) {
				res.statusCode = 500;
				res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: usage route");

	// ── reset cards ───────────────────────────────────────────────────────
	// List the account's spendable reset cards and spend the one expiring
	// first. A spend is irreversible, so it is guarded: one pending operation
	// id is persisted before the request; a lost answer is settled by reading
	// that operation and re-asking the SAME id/card when (and only when) the
	// control plane says it never heard of it. A retry never picks a new card.
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/reset-cards",
		handler: async (_req, res) => {
			jsonResponse(res);
			try {
				const controlKey = await resolveCredential(ctx, CONTROL_KEY_REF);
				const result = controlKey === undefined
					? { ok: false, cards: [], count: 0, firstExpiring: null, error: "not signed in to an OpenDesign account — use the OpenDesign account sign-in on this card" }
					: await fetchResetCards(controlKey);
				res.end(JSON.stringify(result));
			} catch (error) {
				res.statusCode = 500;
				res.end(JSON.stringify({ ok: false, cards: [], count: 0, firstExpiring: null, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: reset-cards list route");

	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/reset-cards/use",
		handler: async (req, res) => {
			jsonResponse(res);
			try {
				assertMutationRequest(req);
				const config = resolved();
				const controlKey = await resolveCredential(ctx, CONTROL_KEY_REF);
				if (controlKey === undefined) throw new Error("not signed in to an OpenDesign account — use the OpenDesign account sign-in on this card");
				let workspaceId = config.workspaceId;
				if (workspaceId.length === 0) workspaceId = (await fetchCurrentWorkspace({ controlKey })).id;
				const pending = await readPendingReset();
				/** @type {Awaited<ReturnType<typeof postResetCard>>|undefined} */
				let posted;
				/** @type {{ cardId: string, workspaceId: string, operationId: string, startedAt?: number }} */
				let spend;
				if (pending !== null) {
					if (pending.workspaceId !== workspaceId) throw new Error("a pending reset belongs to another workspace; finish or clear it before switching workspaces");
					const op = await readResetOperation(controlKey, pending);
					if (op.kind === "landed") {
						await clearPendingReset();
						res.end(JSON.stringify({ ok: true, settled: true, used: true, cardId: pending.cardId, cleared: Array.isArray(op.body?.windows) ? op.body.windows.map((w) => /** @type {any} */ (w)?.name || windowLabel(/** @type {any} */ (w)?.durationSeconds)) : [] }));
						return;
					}
					if (op.kind === "failed") {
						await clearPendingReset();
						res.end(JSON.stringify({ ok: false, error: `the reset ${op.state ?? "failed"}: nothing was cleared, and that card is gone` }));
						return;
					}
					if (op.kind === "unknown") {
						res.end(JSON.stringify({ ok: false, unknown: true, error: "the previous reset's outcome is not confirmed — its card may already be spent. Click again to check that same operation (no new card is spent)." }));
						return;
					}
					// no-record: only now is it safe to re-ask the SAME operation, card and workspace
					spend = pending;
					posted = await postResetCard(controlKey, pending);
				} else {
					const cards = await fetchResetCards(controlKey);
					if (cards.ok !== true) throw new Error(cards.error ?? "could not read the reset cards");
					if (cards.count === 0) {
						res.end(JSON.stringify({ ok: false, error: "there are no reset cards available" }));
						return;
					}
					const first = cards.firstExpiring;
					spend = { cardId: first.id, workspaceId, operationId: newOperationId(), startedAt: Date.now() };
					await savePendingReset(spend);
					posted = await postResetCard(controlKey, spend);
				}
				if (posted.ok) {
					const outcome = operationOutcome(posted.body, spend);
					if (outcome === "landed") {
						await clearPendingReset();
						const cleared = Array.isArray(posted.body?.windows) ? posted.body.windows.map((w) => /** @type {any} */ (w)?.name || windowLabel(/** @type {any} */ (w)?.durationSeconds)) : [];
						res.end(JSON.stringify({ ok: true, used: true, cardId: spend.cardId, cleared }));
						return;
					}
					if (outcome === "failed") {
						await clearPendingReset();
						res.end(JSON.stringify({ ok: false, error: `the reset ${posted.body?.state ?? "failed"}: nothing was cleared, and that card is gone` }));
						return;
					}
					// 2xx but not a confirmed outcome: keep the pending record for a later settle
					res.end(JSON.stringify({ ok: false, unknown: true, error: "the reset answer did not confirm the spend — click again to check the same operation, not a new card" }));
					return;
				}
				if (FINAL_STATUSES.includes(posted.status)) {
					await clearPendingReset();
					const why = posted.body?.error?.message ?? posted.body?.message ?? posted.error ?? `HTTP ${posted.status}`;
					res.end(JSON.stringify({ ok: false, error: `the reset was refused: ${String(why).slice(0, 160)}` }));
					return;
				}
				// transport failure or non-final HTTP status: keep pending, say the result is unknown
				res.end(JSON.stringify({ ok: false, unknown: true, error: "the reset was not confirmed — the card may already be spent. Clicking again checks that same operation, not a new card." }));
			} catch (error) {
				res.statusCode = 400;
				res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: reset-cards use route");

	// ── account sign-in (device authorization) ────────────────────────────
	// Same flow as `vela login` and magpie's opencode-opendesign-auth plugin:
	// POST /api/v1/cli/device-authorizations, the user approves the activation
	// page, then the token endpoint hands back the account's control key
	// (`vela_ctrl_…`, reads the plan) and runtime key (model gateway). The host
	// owns the polling loop and stores both keys in DSH credentials; neither key
	// is ever returned to the browser. On approval the usage source switches to
	// `account`, which reads the plan with the control key and needs no cookie.
	/** Credential holding the control key (`vela_ctrl_…`) the sign-in returns. */
	const CONTROL_KEY_REF = "OPENDESIGN_CONTROL_KEY";
	/** @type {{ state: string, deviceId: string, deviceSecret: string, userCode: string, url: string, interval: number, expiresAt: number, error: string|null, account: { email: string, uid: string }|null, workspaceId: string|null, startedAt: number } } */
	let login = { state: "idle", deviceId: "", deviceSecret: "", userCode: "", url: "", interval: 2, expiresAt: 0, error: null, account: null, workspaceId: null, startedAt: 0 };
	/** @type {ReturnType<typeof setTimeout>|undefined} */
	let loginTimer;
	let loginGeneration = 0;
	const stopLoginTimer = () => {
		if (loginTimer !== undefined) {
			clearTimeout(loginTimer);
			loginTimer = undefined;
		}
	};
	const cancelLogin = () => {
		loginGeneration += 1;
		stopLoginTimer();
		if (login.state === "pending") login = { ...login, state: "idle", error: null };
	};
	// clear any pending timer when the plugin is disposed
	ctx.effect(() => () => {
		loginGeneration += 1;
		stopLoginTimer();
	}, "dsh-opendesign-plus: sign-in timer cleanup");

	/** Everything the card may see about the sign-in: never a key or deviceSecret. */
	const loginSnapshot = () => ({
		state: login.state,
		...(login.state === "pending" || login.state === "expired" || login.state === "error" || login.state === "denied"
			? { userCode: login.userCode, url: login.url, expiresAt: login.expiresAt }
			: {}),
		error: login.error,
		account: login.account,
		workspaceId: login.workspaceId
	});

	/**
	 * One poll tick of a pending sign-in. Approved → persist credentials and
	 * switch the quota source; expired/denied/error → terminal; network hiccup
	 * or pending → schedule the next tick.
	 */
	async function pollLogin(generation) {
		if (generation !== loginGeneration || login.state !== "pending") return;
		if (Date.now() > login.expiresAt) {
			login = { ...login, state: "expired", error: "the code ran out before it was approved — start again" };
			return;
		}
		/** @type {Awaited<ReturnType<typeof pollDeviceAuthorization>>|null} */
		let result = null;
		try {
			result = await pollDeviceAuthorization({ deviceId: login.deviceId, deviceSecret: login.deviceSecret });
		} catch {
			result = null; // a hiccup on the way to the approval is not the sign-in failing
		}
		if (generation !== loginGeneration) return;
		if (result !== null && result.state === "approved") {
			try {
				const credentials = ctx.get("credentials");
				if (credentials === undefined) throw new Error("the credentials service is not mounted, so the sign-in cannot be stored");
				const config = resolved();
				await credentials.set(credentialRef(CONTROL_KEY_REF), result.controlKey);
				// the runtime key is the inference credential; the sign-in is the only way it is written
				await credentials.set(credentialRef(config.apiKeyEnv), result.runtimeKey);
				let workspaceId = "";
				try {
					workspaceId = (await fetchCurrentWorkspace({ controlKey: result.controlKey })).id;
				} catch {
					workspaceId = ""; // the account reader discovers it on the first usage read
				}
				await updateOwnConfig({
					accountEmail: result.email,
					...(workspaceId.length > 0 ? { workspaceId } : {})
				});
				login = {
					...login,
					state: "approved",
					error: null,
					account: { email: result.email, uid: result.uid },
					workspaceId: workspaceId.length > 0 ? workspaceId : null
				};
			} catch (error) {
				login = { ...login, state: "error", error: error instanceof Error ? error.message : String(error) };
			}
			return;
		}
		if (result !== null && (result.state === "expired" || result.state === "denied" || result.state === "error")) {
			login = { ...login, state: result.state, error: result.error };
			return;
		}
		loginTimer = setTimeout(() => {
			void pollLogin(generation);
		}, Math.max(1, login.interval) * 1000);
		loginTimer.unref?.();
	}

	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/login/start",
		handler: async (req, res) => {
			jsonResponse(res);
			try {
				assertMutationRequest(req);
				cancelLogin();
				const generation = loginGeneration;
				const device = await startDeviceAuthorization();
				login = {
					state: "pending",
					deviceId: device.deviceId,
					deviceSecret: device.deviceSecret,
					userCode: device.userCode,
					url: device.activationUrl,
					interval: device.interval,
					expiresAt: device.expiresAt,
					error: null,
					account: null,
					workspaceId: null,
					startedAt: Date.now()
				};
				loginTimer = setTimeout(() => {
					void pollLogin(generation);
				}, Math.max(1, device.interval) * 1000);
				loginTimer.unref?.();
				res.end(JSON.stringify({ ok: true, ...loginSnapshot() }));
			} catch (error) {
				res.statusCode = 502;
				res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: sign-in start route");

	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/login/status",
		handler: async (_req, res) => {
			jsonResponse(res);
			const config = resolved();
			res.end(JSON.stringify({
				ok: true,
				...loginSnapshot(),
				controlKeyRef: CONTROL_KEY_REF,
				accountConfigured: (await resolveCredential(ctx, CONTROL_KEY_REF)) !== undefined,
				accountEmail: config.accountEmail
			}));
		}
	}), "dsh-opendesign-plus: sign-in status route");

	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: "/dsh-opendesign-plus/login/cancel",
		handler: async (req, res) => {
			jsonResponse(res);
			try {
				assertMutationRequest(req);
				cancelLogin();
				res.end(JSON.stringify({ ok: true, ...loginSnapshot() }));
			} catch (error) {
				res.statusCode = 400;
				res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
			}
		}
	}), "dsh-opendesign-plus: sign-in cancel route");

	// ── self-host the browser bundle ───────────────────────────────────────
	const bundlePath = new URL("./client.js", import.meta.url);
	/** @type {Buffer|null} */
	let bundleBytes = null;
	try {
		bundleBytes = readFileSync(bundlePath);
	} catch {
		// installed without lib/client.js — routes still work
	}
	if (bundleBytes !== null) {
		const bytes = /** @type {Buffer} */ (bundleBytes);
		const rev = shortHash(bytes.toString("utf8"));
		const serveBundle = async (_req, res) => {
			res.setHeader("content-type", "text/javascript; charset=utf-8");
			res.setHeader("cache-control", "no-cache");
			// re-read per request so client edits land on a hard refresh
			let latest = bytes;
			try {
				latest = readFileSync(bundlePath);
			} catch {
				// startup bytes are the fallback
			}
			res.end(latest);
		};
		ctx.effect(() => ctx.webServer.register({
			kind: "exact",
			path: "/dsh-opendesign-plus/client.js",
			handler: serveBundle
		}), "dsh-opendesign-plus: client bundle route");
		ctx.effect(() => ctx.webServer.tapIndex((html) => injectGraphRow(html, {
			id: "dsh-opendesign-plus",
			url: `/dsh-opendesign-plus/client.js?rev=${rev}`,
			rev,
			inject: ["@deepseek-ai/dsh-client-runtime"],
			immediately: true
		})), "dsh-opendesign-plus: boot graph injection");
	}
}
