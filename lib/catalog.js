// @ts-check
/**
 * Model facts: OpenDesign's own live gateway list, its public pricing catalog,
 * and whatever the user overrides.
 *
 * There is deliberately NO built-in model table. A hand-maintained snapshot of
 * a gateway's models goes stale silently — it mislabels modalities and
 * predates models the gateway now serves — so instead:
 *
 *   1. `GET /v1/models` (AUTHENTICATED, unlike Command Code's) is authoritative
 *      for which models exist, their context length, output cap, input
 *      modalities and whether they reason;
 *   2. `https://open-design.ai/pricing/plans.json` (public) contributes the
 *      human names, the model kind (text/image/video/audio) and the plan tier
 *      each one needs;
 *   3. a configured entry overrides both field by field;
 *   4. what the card writes back to settings is a COMPLETE entry, so a
 *      deployment that is offline still serves exactly what it enabled.
 *
 * The gateway's list is authenticated, so it doubles as the credential check:
 * a bad key is refused there before any token is generated.
 *
 * @module dsh-opendesign-plus/catalog
 */

/** The public pricing document (no auth, ~40 KB). */
export const PLANS_URL = "https://open-design.ai/pricing/plans.json";

/**
 * The UI language for capability tags. DSH stores its own preference in the
 * `locale` settings namespace; an unknown or absent value falls back to `zh`,
 * matching the rest of the harness.
 * @param {unknown} preference
 * @returns {"zh"|"en"}
 */
export function normalizeLocale(preference) {
	return preference === "en" ? "en" : "zh";
}

/**
 * Capability tag labels per language. The tags describe the MODEL, so they are
 * rendered in the active UI language rather than stored — a stored tag would go
 * stale the moment the user switches language.
 */
const CAPABILITY_TAGS = Object.freeze({
	zh: { reasoning: "推理", image: "图文" },
	en: { reasoning: "Reasoning", image: "Image" }
});

/**
 * The capability tags for one model, in the active language.
 * @param {{ reasoning?: boolean, input?: readonly string[] } | undefined} cap
 * @param {"zh"|"en"} [locale]
 * @returns {string[]}
 */
export function capabilityTags(cap, locale = "zh") {
	const labels = CAPABILITY_TAGS[locale] ?? CAPABILITY_TAGS.zh;
	const tags = [];
	if (cap?.reasoning === true) tags.push(labels.reasoning);
	if (Array.isArray(cap?.input) && cap.input.includes("image")) tags.push(labels.image);
	return tags;
}

/**
 * The user-facing display name for one entry: the vendor name plus the
 * capability tags, in the active language. The picker renders this — image
 * support in particular has no other indicator there.
 * @param {{ name?: string, reasoning?: boolean, input?: readonly string[] } | undefined} cap
 * @param {"zh"|"en"} [locale]
 * @returns {string|undefined}
 */
export function displayName(cap, locale = "zh") {
	if (cap?.name === undefined) return undefined;
	const tags = capabilityTags(cap, locale);
	return tags.length > 0 ? `${cap.name} · ${tags.join(" · ")}` : cap.name;
}

/** Vendor spellings a naive title-case would mangle. */
const VENDOR_WORDS = Object.freeze({
	deepseek: "DeepSeek",
	glm: "GLM",
	gpt: "GPT",
	kimi: "Kimi",
	mimo: "MiMo",
	minimax: "MiniMax",
	hunyuan: "Hunyuan",
	qwen: "Qwen",
	gemini: "Gemini",
	grok: "Grok",
	claude: "Claude",
	muse: "Muse",
	seedream: "Seedream",
	nano: "Nano",
	banana: "Banana",
	wan: "Wan",
	image: "Image",
	speech: "Speech",
	music: "Music",
	sfx: "SFX",
	atlas: "Atlas",
	tripo: "Tripo",
	happywan: "HappyWan",
	preview: "Preview",
	flash: "Flash",
	vision: "Vision",
	code: "Code",
	pro: "Pro",
	eco: "Eco",
	exp: "Exp",
	hy4: "Hy4"
});

/**
 * A readable name for a model id when the public catalog does not name it.
 *
 * `deepseek-v4.1-flash` → `DeepSeek V4.1 Flash`, `glm-5.3-flash` →
 * `GLM-5.3 Flash`, `claude-haiku-5.5` → `Claude Haiku 5.5`.
 * @param {string} id
 * @returns {string}
 */
export function prettifyId(id) {
	const pieces = String(id)
		.split(/[-_/]+/)
		.filter((part) => part.length > 0)
		.map((part) => {
			const lower = part.toLowerCase();
			if (VENDOR_WORDS[lower] !== undefined) return VENDOR_WORDS[lower];
			// a version token keeps its digits verbatim (`v4.1` → `V4.1`)
			if (/^v\d/.test(lower)) return "V" + part.slice(1);
			if (/^\d/.test(part)) return part;
			return part.charAt(0).toUpperCase() + part.slice(1);
		});
	// Vendor acronyms bind to their version with a hyphen (`GLM-5.3`, `GPT-6`),
	// while mixed-case names keep a space (`MiniMax M3.1`, `DeepSeek V4.1`) —
	// the vendor's own spelling in both cases.
	let out = "";
	pieces.forEach((piece, index) => {
		if (index === 0) {
			out = piece;
			return;
		}
		const previous = pieces[index - 1];
		const previousIsAcronym = /^[A-Z]{2,}$/.test(previous);
		const pieceIsVersion = /^\d/.test(piece);
		out += (previousIsAcronym && pieceIsVersion ? "-" : " ") + piece;
	});
	return out;
}

/**
 * A model id with punctuation removed, so the gateway's `deepseek-v4.1-flash`
 * and the pricing catalog's `deepseek-v4-1-flash` compare equal.
 * @param {unknown} id
 * @returns {string}
 */
export function squashId(id) {
	return typeof id === "string" ? id.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
}

/**
 * Normalize one gateway `/v1/models` row into the plugin's catalog shape.
 * Only facts the row actually carries become fields, so the merge never
 * overwrites a catalog value with `undefined`.
 * @param {Record<string, unknown>} row
 * @returns {{ id: string, entry: Record<string, any> } | undefined}
 */
export function normalizeLiveModel(row) {
	if (row === null || typeof row !== "object") return undefined;
	const id = typeof row.id === "string" && row.id.length > 0 ? row.id : undefined;
	if (id === undefined) return undefined;
	/** @type {Record<string, unknown>} */
	const entry = {};
	const name = typeof row.name === "string" && row.name.length > 0 ? row.name : undefined;
	if (name !== undefined) entry.name = name;
	// `context_length` is the real window; `metadata.context_limit` repeats it
	const context = row.context_length ?? /** @type {any} */ (row.metadata)?.context_limit;
	if (typeof context === "number" && Number.isInteger(context) && context > 0) entry.contextWindow = context;
	const output = row.max_completion_tokens ?? /** @type {any} */ (row.metadata)?.output_budget;
	if (typeof output === "number" && Number.isInteger(output) && output > 0) entry.maxTokens = output;
	// THE multimodal fact: the gateway's own accepted input modalities
	const architecture = row.architecture !== null && typeof row.architecture === "object" ? /** @type {any} */ (row.architecture) : {};
	if (Array.isArray(architecture.input_modalities)) {
		const input = architecture.input_modalities.filter((modality) => modality === "text" || modality === "image");
		if (input.length > 0) entry.input = input;
	}
	if (row.supports_reasoning === true) entry.reasoning = true;
	// A model's own default effort, when the gateway states one
	const defaultEffort = /** @type {any} */ (row.metadata)?.reasoning_effort;
	if (typeof defaultEffort === "string" && defaultEffort.length > 0) entry.defaultEffort = defaultEffort;
	for (const key of ["default", "enabled"]) {
		if (row[key] === false) entry[key] = false;
	}
	return { id, entry };
}

/**
 * The gateway's rows out of its `/v1/models` envelope.
 * @param {unknown} payload
 * @returns {Array<Record<string, unknown>>}
 */
export function extractRows(payload) {
	const data = /** @type {any} */ (payload)?.data;
	return Array.isArray(data) ? data.filter((row) => row !== null && typeof row === "object") : [];
}

/**
 * Fetch the gateway's live model list.
 *
 * Authenticated: a blank or wrong key answers `401 missing_api_key`, which is
 * exactly what makes this a credential check as well as a listing.
 * @param {string} baseURL
 * @param {string} apiKey
 * @param {{ timeoutMs?: number, retries?: number, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<Array<Record<string, unknown>>>}
 */
export async function fetchLiveModels(baseURL, apiKey, { timeoutMs = 15000, retries = 2, fetchImpl = fetch } = {}) {
	const url = `${String(baseURL).replace(/\/+$/, "")}/models`;
	/** @type {unknown} */
	let lastError;
	for (let attempt = 0; attempt <= retries; attempt += 1) {
		try {
			const res = await fetchImpl(url, {
				headers: { accept: "application/json", authorization: `Bearer ${apiKey}` },
				signal: AbortSignal.timeout(timeoutMs)
			});
			if (res.status === 401 || res.status === 403) {
				throw new Error(`gateway /models rejected the credential (HTTP ${res.status})`);
			}
			if (!res.ok) throw new Error(`gateway /models ${res.status}`);
			const payload = await res.json();
			const rows = extractRows(payload);
			if (rows.length === 0) throw new Error("gateway /models returned no models");
			return rows;
		} catch (error) {
			lastError = error;
			// a refused credential will not become valid on a retry
			if (/\b40[13]\b/.test(error instanceof Error ? error.message : String(error))) break;
			if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
		}
	}
	throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Fetch the public pricing catalog. Optional: a failure only costs the pretty
 * names and tier metadata, never the model list itself.
 * @param {{ timeoutMs?: number, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ models: Map<string, Record<string, any>>, plans: Array<Record<string, any>>, error: string|null }>}
 */
export async function fetchPlans({ timeoutMs = 15000, fetchImpl = fetch } = {}) {
	try {
		const res = await fetchImpl(PLANS_URL, {
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!res.ok) throw new Error(`pricing catalog HTTP ${res.status}`);
		const payload = /** @type {any} */ (await res.json());
		/** @type {Map<string, Record<string, any>>} */
		const models = new Map();
		if (Array.isArray(payload?.models)) {
			for (const row of payload.models) {
				if (row === null || typeof row !== "object") continue;
				const key = squashId(row.id);
				if (key.length === 0) continue;
				models.set(key, /** @type {Record<string, any>} */ (row));
			}
		}
		return { models, plans: Array.isArray(payload?.plans) ? payload.plans : [], error: null };
	} catch (error) {
		return { models: new Map(), plans: [], error: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * The default selectable thinking levels for a reasoning model.
 *
 * The gateway accepted every value in this set on `deepseek-v4.1-flash` (one
 * request per value, reasoning tokens present in each answer). Per-model
 * overrides exist because a different model may accept a narrower set.
 */
export const DEFAULT_EFFORTS = Object.freeze(["minimal", "low", "medium", "high", "max"]);

/** The wire value that turns thinking off (verified: accepted, no reasoning). */
export const OFF_WIRE = "none";

/**
 * Merge the gateway's live list with the public pricing catalog.
 *
 * The gateway decides WHO exists and what the model can take; the pricing
 * catalog contributes names, the model KIND (text/image/video/audio) and the
 * tier each needs. Media models are catalogued but never served as chat models:
 * the gateway answers them on `/images/generations`-style routes, not on the
 * three chat wires, so listing them in the picker would only produce a call
 * that cannot stream.
 *
 * @param {ReadonlyArray<Record<string, unknown>>} liveRows
 * @param {Map<string, Record<string, any>>} [plans]
 * @returns {{ catalog: Map<string, Record<string, any>>, liveIds: string[], mediaIds: string[], unpriced: string[] }}
 */
export function mergeCatalog(liveRows, plans) {
	/** @type {Map<string, Record<string, any>>} */
	const catalog = new Map();
	/** @type {string[]} */
	const liveIds = [];
	/** @type {string[]} */
	const mediaIds = [];
	/** @type {string[]} */
	const unpriced = [];
	for (const row of liveRows) {
		const normalized = normalizeLiveModel(row);
		if (normalized === undefined) continue;
		const { id, entry } = normalized;
		if (liveIds.includes(id)) continue;
		const priced = plans?.get(squashId(id));
		const kind = typeof priced?.kind === "string" ? priced.kind : "text";
		const merged = {
			...entry,
			name: entry.name ?? (typeof priced?.name === "string" && priced.name.length > 0 ? priced.name : prettifyId(id)),
			kind,
			...(typeof priced?.creditMultiplier === "number" ? { creditMultiplier: priced.creditMultiplier } : {}),
			...(priced?.tierAvailability !== undefined ? { tierAvailability: priced.tierAvailability } : {}),
			...(priced?.apiOnly === true ? { apiOnly: true } : {}),
			...(entry.reasoning === true
				? { efforts: [...DEFAULT_EFFORTS], offWire: OFF_WIRE, defaultEffort: entry.defaultEffort ?? "high" }
				: {})
		};
		catalog.set(id, merged);
		if (kind !== "text") {
			mediaIds.push(id);
			continue;
		}
		liveIds.push(id);
		if (priced === undefined) unpriced.push(id);
	}
	return { catalog, liveIds, mediaIds, unpriced };
}

/**
 * A configured modalities list, or `undefined` when it declares nothing.
 *
 * An EMPTY array means "states no answer" in this vocabulary, not "accepts no
 * input": such an entry falls through to the catalog exactly as an absent one
 * does.
 * @param {unknown} value
 * @returns {readonly string[]|undefined}
 */
function declaredInput(value) {
	return Array.isArray(value) && value.length > 0 ? value : undefined;
}

/**
 * The catalog entry for one id, or an empty object when the catalog does not
 * describe it (an unlisted model is still callable by id).
 * @param {string} id
 * @param {Map<string, Record<string, any>>} [catalog]
 * @returns {Record<string, any>}
 */
function entryOf(id, catalog) {
	return catalog?.get(id) ?? {};
}

/**
 * Merge one configured entry over the catalog facts. Precedence: the user's
 * explicit entry wins field by field, then the catalog, then the defaults.
 * @param {string} id
 * @param {Record<string, unknown> & { id?: string }} [entry] - user config entry.
 * @param {Map<string, Record<string, any>>} [catalog] - merged catalog, when loaded.
 * @param {"zh"|"en"} [locale] - language for the capability tags.
 * @returns {{ name: string|undefined, contextWindow: number|undefined, maxTokens: number|undefined, input: readonly string[]|undefined, reasoning: boolean|undefined, efforts: readonly string[]|undefined, offWire: string|null, defaultEffort: string|undefined, api: string|undefined, kind: string|undefined, creditMultiplier: number|undefined, tierAvailability: any }}
 */
export function resolveEntry(id, entry, catalog, locale = "zh") {
	const cap = entryOf(id, catalog);
	const efforts = entry?.efforts ?? cap.efforts;
	const base = entry?.name ?? cap.name;
	const isCatalogName = cap.name !== undefined && base === cap.name;
	return {
		name: base === undefined ? undefined : isCatalogName ? displayName(cap, locale) : base,
		contextWindow: /** @type {any} */ (entry?.contextWindow) ?? cap.contextWindow,
		maxTokens: /** @type {any} */ (entry?.maxTokens) ?? cap.maxTokens,
		input: declaredInput(entry?.input) ?? cap.input,
		reasoning: /** @type {any} */ (entry?.reasoning) ?? cap.reasoning,
		efforts: Array.isArray(efforts) ? efforts : undefined,
		offWire: /** @type {any} */ (entry?.offWire) ?? cap.offWire ?? null,
		defaultEffort: cap.defaultEffort,
		// no protocol default here: `pi-wire` refuses an unknown protocol loudly
		// rather than guessing a wire and failing obscurely at the gateway
		api: /** @type {any} */ (entry?.api) ?? cap.api,
		kind: cap.kind,
		creditMultiplier: cap.creditMultiplier,
		tierAvailability: cap.tierAvailability
	};
}

/**
 * The settings-entry fields for one model: the plain display name, the
 * capacities the catalog knows, the thinking levels, and the WIRE PROTOCOL.
 *
 * The name is deliberately WITHOUT capability tags: settings are persisted and
 * shared, so a localized tag baked in here would go stale the moment the UI
 * language changed. `resolveEntry` adds them at render time instead.
 * @param {string} id
 * @param {Map<string, Record<string, any>>} [catalog]
 * @param {string} [api] - the protocol to record on the entry.
 * @returns {Record<string, unknown> & { id: string }}
 */
export function catalogEntryFields(id, catalog, api) {
	const cap = entryOf(id, catalog);
	return {
		id,
		...(cap.name !== undefined ? { name: cap.name } : {}),
		...(cap.contextWindow !== undefined ? { contextWindow: cap.contextWindow } : {}),
		...(cap.maxTokens !== undefined ? { maxTokens: cap.maxTokens } : {}),
		...(Array.isArray(cap.input) && cap.input.length > 0 ? { input: [...cap.input] } : {}),
		...(cap.reasoning !== undefined ? { reasoning: cap.reasoning } : {}),
		...(Array.isArray(cap.efforts) && cap.efforts.length > 0 ? { efforts: [...cap.efforts] } : {}),
		...(cap.offWire !== undefined ? { offWire: cap.offWire } : {}),
		...(api !== undefined ? { api } : {})
	};
}

/**
 * The model entries a route actually serves.
 *
 * `modelSource` disambiguates an empty list, which would otherwise be
 * overloaded: under `catalog` it means "I have not chosen, serve everything the
 * gateway lists", while under `selected` it means "I chose nothing". Without the
 * distinction, disabling the last model would silently re-enable everything.
 * @param {ReadonlyArray<Record<string, unknown> & { id: string }>} configured
 * @param {string} [modelSource] - "catalog" (default) or "selected".
 * @param {ReadonlyArray<string>} [liveIds] - ids the gateway lists, in its order.
 * @returns {Array<Record<string, unknown> & { id: string }>}
 */
export function servedEntries(configured, modelSource, liveIds) {
	if (modelSource === "selected") return [...configured];
	if (configured.length > 0) return [...configured];
	return catalogIds(liveIds).map((id) => ({ id }));
}

/**
 * Every model id the gateway lists, in gateway order. Empty when the list has
 * not loaded — there is no offline model list by design, only the entries the
 * user has configured.
 * @param {ReadonlyArray<string>} [liveIds]
 * @returns {string[]}
 */
export function catalogIds(liveIds) {
	return liveIds === undefined ? [] : [...liveIds];
}
