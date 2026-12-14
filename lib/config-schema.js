// @ts-check

// A checkout-installed plugin may have no resolvable node_modules, so keep the
// settings schema self-contained (no schemastery import; a hand-rolled
// validator plus the standard descriptor).
//
// The namespace IS the provider profile: one route, one gateway base, one
// models list. Nothing here touches `llm-pi-ai`.

export const DEFAULTS = Object.freeze({
	providerRoute: "opendesign-plus",
	baseURL: "https://amr-link.open-design.ai/v1",
	/**
	 * Credential holding the runtime key the OpenDesign account sign-in returns
	 * (same role as a model-gateway API key). There is no manual API-key input:
	 * the account sign-in is the only credential mechanism.
	 */
	apiKeyEnv: "OPENDESIGN_RUNTIME_KEY",
	/**
	 * The wire protocol used for a model whose stored entry records none.
	 *
	 * OpenDesign's gateway answers all three wires on one base URL (verified:
	 * `/chat/completions`, `/responses` and `/messages` all stream for
	 * `deepseek-v4.1-flash`). Chat Completions is the default because it streams
	 * the model's own complete chain of thought (`reasoning_content`), while
	 * `/responses` only returns a rewritten summary of it.
	 */
	defaultApi: "openai-completions",
	/**
	 * Whether the plugin card renders the usage section. Quota always comes from
	 * the account sign-in's control key; this only hides the panel.
	 */
	showUsage: true,
	/** The signed-in account's e-mail (display only; never a credential). */
	accountEmail: "",
	/** Active workspace of the signed-in account (written on sign-in). */
	workspaceId: "",
	/**
	 * `catalog` serves everything the live gateway lists while `models` is
	 * empty; `selected` serves EXACTLY `models` (an empty list means nothing
	 * enabled). The card writes `selected` whenever a user commits a pick.
	 */
	modelSource: "catalog",
	retries: 3,
	timeoutMs: 15000,
	/**
	 * Per-request timeout for a CHAT call, distinct from `timeoutMs` (metadata
	 * and listing calls). Without it the Anthropic SDK falls back to its own
	 * 10-minute default, so a stalled relay hangs the turn for ten minutes.
	 */
	streamTimeoutMs: 300000,
	defaultContextWindow: 1048576,
	defaultMaxTokens: 32768,
	models: Object.freeze([])
});

/** The allowed `modelSource` values. */
export const MODEL_SOURCES = Object.freeze(["catalog", "selected"]);

/**
 * The wire protocols a stored entry may name.
 *
 * Kept here because this schema is deliberately dependency-free; `pi-wire` is
 * the runtime authority and a test asserts the two agree, so a protocol added
 * there cannot be silently unwritable here.
 */
export const WIRE_PROTOCOLS = Object.freeze(["openai-completions", "anthropic-messages", "openai-responses"]);

const SCALARS = Object.freeze({
	providerRoute: "string",
	baseURL: "string",
	apiKeyEnv: "string",
	defaultApi: "string",
	showUsage: "boolean",
	accountEmail: "string",
	workspaceId: "string",
	modelSource: "string",
	retries: "number",
	timeoutMs: "number",
	streamTimeoutMs: "number",
	defaultContextWindow: "number",
	defaultMaxTokens: "number"
});

/** Optional string fields a model entry may carry (non-empty when present). */
const MODEL_STRINGS = Object.freeze(["name", "offWire"]);

/** Optional positive-integer fields a model entry may carry. */
const MODEL_INTS = Object.freeze(["contextWindow", "maxTokens"]);

/** Optional string-array fields a model entry may carry. */
const MODEL_STRING_ARRAYS = Object.freeze(["input", "efforts"]);

/**
 * Validate one configured model entry. Returns `{ issues }` or `{ entry }`.
 * @param {unknown} entry
 */
function validateModelEntry(entry) {
	if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
		return { issues: [{ message: "expected object", path: [] }] };
	}
	const source = /** @type {Record<string, unknown>} */ (entry);
	if (typeof source.id !== "string" || source.id.length === 0) {
		return { issues: [{ message: "id must be a non-empty string", path: ["id"] }] };
	}
	/** @type {Record<string, unknown>} */
	const value = { id: source.id };
	/** @type {Array<{ message: string, path: string[] }>} */
	const issues = [];
	for (const key of MODEL_STRINGS) {
		const candidate = source[key];
		if (candidate === undefined || candidate === null) continue;
		if (typeof candidate !== "string" || candidate.length === 0) {
			issues.push({ message: "expected non-empty string", path: [key] });
		} else value[key] = candidate;
	}
	for (const key of MODEL_INTS) {
		const candidate = source[key];
		if (candidate === undefined || candidate === null) continue;
		if (typeof candidate !== "number" || !Number.isInteger(candidate) || candidate <= 0) {
			issues.push({ message: "expected positive integer", path: [key] });
		} else value[key] = candidate;
	}
	if (source.reasoning !== undefined && source.reasoning !== null) {
		if (typeof source.reasoning !== "boolean") issues.push({ message: "expected boolean", path: ["reasoning"] });
		else value.reasoning = source.reasoning;
	}
	for (const key of MODEL_STRING_ARRAYS) {
		const candidate = source[key];
		if (candidate === undefined || candidate === null) continue;
		if (!Array.isArray(candidate) || candidate.some((item) => typeof item !== "string")) {
			issues.push({ message: "expected array of strings", path: [key] });
		} else value[key] = candidate;
	}
	if (source.api !== undefined && source.api !== null) {
		if (!WIRE_PROTOCOLS.includes(/** @type {string} */ (source.api))) {
			issues.push({ message: `api must be one of ${WIRE_PROTOCOLS.join(", ")}`, path: ["api"] });
		} else value.api = source.api;
	}
	return issues.length > 0 ? { issues } : { entry: value };
}

/** @param {unknown} input */
function validate(input) {
	if (input !== undefined && input !== null && (typeof input !== "object" || Array.isArray(input))) {
		return { issues: [{ message: "expected object", path: [] }] };
	}
	const source = input == null ? {} : /** @type {Record<string, unknown>} */ (input);
	const value = { ...source };
	/** @type {Array<{ message: string, path: string[] }>} */
	const issues = [];
	for (const [key, type] of Object.entries(SCALARS)) {
		const candidate = source[key];
		if (candidate === undefined || candidate === null) value[key] = DEFAULTS[key];
		else if (typeof candidate !== type || (type === "number" && !Number.isFinite(candidate))) {
			issues.push({ message: `expected ${type}`, path: [key] });
		} else value[key] = candidate;
	}
	if (typeof value.providerRoute !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(value.providerRoute)) {
		issues.push({ message: "providerRoute must be a lowercase hyphenated route key", path: ["providerRoute"] });
	}
	if (typeof value.baseURL !== "string" || !/^https?:\/\/[^/]/.test(value.baseURL)) {
		issues.push({ message: "baseURL must start with http:// or https://", path: ["baseURL"] });
	}
	if (typeof value.apiKeyEnv !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value.apiKeyEnv)) {
		issues.push({ message: "apiKeyEnv must be an environment-variable style name", path: ["apiKeyEnv"] });
	}
	if (!WIRE_PROTOCOLS.includes(/** @type {string} */ (value.defaultApi))) {
		issues.push({ message: `defaultApi must be one of ${WIRE_PROTOCOLS.join(", ")}`, path: ["defaultApi"] });
	}
	if (!MODEL_SOURCES.includes(/** @type {string} */ (value.modelSource))) {
		issues.push({ message: `modelSource must be one of ${MODEL_SOURCES.join(", ")}`, path: ["modelSource"] });
	}
	const models = source.models;
	if (models === undefined || models === null) value.models = [];
	else if (!Array.isArray(models)) issues.push({ message: "expected array", path: ["models"] });
	else {
		/** @type {Array<Record<string, unknown>>} */
		const entries = [];
		models.forEach((entry, index) => {
			const result = validateModelEntry(entry);
			if (result.issues !== undefined) {
				for (const issue of result.issues) {
					issues.push({ message: issue.message, path: [`models.${index}${issue.path.length > 0 ? `.${issue.path.join(".")}` : ""}`] });
				}
			} else entries.push(result.entry);
		});
		value.models = entries;
	}
	return issues.length > 0 ? { issues } : { value };
}

/** @param {unknown} input */
export function Config(input) {
	const result = validate(input);
	if (result.issues !== undefined) {
		const issue = result.issues[0];
		throw new TypeError(`${issue.path.length > 0 ? `$.${issue.path.join(".")} ` : ""}${issue.message}`);
	}
	return result.value;
}

Object.defineProperty(Config, "~standard", {
	value: { version: 1, vendor: "dsh-opendesign-plus", validate }
});

// DSH 0.1.7's Settings form scanner accepts any Config with toJSON(), then
// reads the Schemastery-facing `meta` and `type` properties before deciding
// whether it has volatile fields. This dependency-free Standard Schema is not
// a Schemastery instance, so expose the inert shape the scanner needs. The
// custom plugin card remains the editor; no field is declared volatile, which
// also preserves the plain values expected by DSH 0.1.6.
Config.meta = Object.freeze({});
Config.type = "custom";

Config.toJSON = () => ({
	uid: 12,
	refs: {
		1: { type: "string", meta: { default: DEFAULTS.providerRoute } },
		2: { type: "string", meta: { default: DEFAULTS.baseURL } },
		3: { type: "string", meta: { default: DEFAULTS.apiKeyEnv } },
		4: { type: "number", meta: { default: DEFAULTS.retries } },
		5: { type: "number", meta: { default: DEFAULTS.timeoutMs } },
		6: { type: "number", meta: { default: DEFAULTS.defaultContextWindow } },
		7: { type: "number", meta: { default: DEFAULTS.defaultMaxTokens } },
		8: { type: "array" },
		9: { type: "string", meta: { default: DEFAULTS.modelSource } },
		10: { type: "boolean", meta: { default: DEFAULTS.showUsage } },
		11: { type: "number", meta: { default: DEFAULTS.streamTimeoutMs } },
		12: { type: "string", meta: { default: DEFAULTS.defaultApi } },
		15: { type: "string", meta: { default: DEFAULTS.workspaceId } },
		19: { type: "string", meta: { default: DEFAULTS.accountEmail } },
		17: {
			type: "object",
			meta: { default: {} },
			dict: {
				providerRoute: 1,
				baseURL: 2,
				apiKeyEnv: 3,
				retries: 4,
				timeoutMs: 5,
				defaultContextWindow: 6,
				defaultMaxTokens: 7,
				models: 8,
				modelSource: 9,
				showUsage: 10,
				streamTimeoutMs: 11,
				defaultApi: 12,
				workspaceId: 15,
				accountEmail: 19
			}
		}
	}
});
