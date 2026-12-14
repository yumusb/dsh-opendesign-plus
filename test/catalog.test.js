import assert from "node:assert/strict";
import test from "node:test";

import {
	mergeCatalog,
	normalizeLiveModel,
	prettifyId,
	resolveEntry,
	servedEntries,
	squashId
} from "../lib/catalog.js";

/** One row shape observed from `GET https://amr-link.open-design.ai/v1/models`. */
const liveRow = (overrides = {}) => ({
	id: "deepseek-v4.1-flash",
	object: "model",
	created: 1791441624,
	owned_by: "vela",
	context_length: 1000000,
	max_completion_tokens: 384000,
	architecture: { input_modalities: ["text", "image", "file"], output_modalities: ["text"] },
	metadata: { cost: "low", capability: "standard", context_limit: 1000000, output_budget: 128000, reasoning_effort: "high" },
	supports_reasoning: true,
	supported_parameters: ["reasoning", "include_reasoning"],
	default: false,
	enabled: true,
	...overrides
});

test("normalizeLiveModel reads the gateway's own capability fields", () => {
	const normalized = normalizeLiveModel(liveRow());
	assert.ok(normalized);
	assert.equal(normalized.id, "deepseek-v4.1-flash");
	assert.equal(normalized.entry.contextWindow, 1000000);
	assert.equal(normalized.entry.maxTokens, 384000);
	assert.deepEqual(normalized.entry.input, ["text", "image"]);
	assert.equal(normalized.entry.reasoning, true);
	assert.equal(normalized.entry.defaultEffort, "high");
	// unknown fields stay absent rather than becoming guesses
	assert.equal(normalized.entry.api, undefined);
	assert.equal(normalized.entry.efforts, undefined);
});

test("normalizeLiveModel leaves undescribed facts absent", () => {
	const normalized = normalizeLiveModel({ id: "mystery" });
	assert.deepEqual(normalized.entry, {});
	assert.equal(normalizeLiveModel({ object: "model" }), undefined);
});

test("mergeCatalog contributes names, kinds and thinking levels", () => {
	const plans = new Map([[
		squashId("deepseek-v4-1-flash"),
		{
			id: "deepseek-v4-1-flash",
			name: "DeepSeek V4.1 Flash",
			kind: "text",
			creditMultiplier: 0.5,
			apiOnly: false,
			tierAvailability: { go: { available: true }, plus: { available: true } }
		}
	], [
		squashId("seedream-5.5"),
		{ id: "seedream-5-5", name: "Seedream 5.5", kind: "image", apiOnly: true }
	]]);
	const merged = mergeCatalog([
		liveRow(),
		liveRow({ id: "seedream-5.5", architecture: { input_modalities: ["text"] }, supports_reasoning: false })
	], plans);
	assert.deepEqual(merged.liveIds, ["deepseek-v4.1-flash"]);
	assert.deepEqual(merged.mediaIds, ["seedream-5.5"]);
	assert.deepEqual(merged.unpriced, []);
	const entry = merged.catalog.get("deepseek-v4.1-flash");
	assert.equal(entry.name, "DeepSeek V4.1 Flash");
	assert.equal(entry.kind, "text");
	assert.equal(entry.creditMultiplier, 0.5);
	assert.deepEqual(entry.efforts, ["minimal", "low", "medium", "high", "max"]);
	assert.equal(entry.offWire, "none");
	assert.equal(entry.defaultEffort, "high");
	assert.equal(merged.catalog.get("seedream-5.5").kind, "image");
});

test("a model the pricing catalog does not describe still serves and is marked unpriced", () => {
	const merged = mergeCatalog([liveRow({ id: "brand-new-model" })], new Map());
	assert.deepEqual(merged.liveIds, ["brand-new-model"]);
	assert.deepEqual(merged.unpriced, ["brand-new-model"]);
	assert.equal(merged.catalog.get("brand-new-model").name, "Brand New Model");
});

test("prettifyId keeps vendor spellings and version tokens", () => {
	assert.equal(prettifyId("deepseek-v4.1-flash"), "DeepSeek V4.1 Flash");
	assert.equal(prettifyId("glm-5.3-flash"), "GLM-5.3 Flash");
	assert.equal(prettifyId("claude-haiku-5.5"), "Claude Haiku 5.5");
	assert.equal(prettifyId("minimax-m3.1-flash"), "MiniMax M3.1 Flash");
});

test("resolveEntry prefers the configured entry field by field", () => {
	const catalog = new Map([["m1", {
		name: "Catalog Name",
		contextWindow: 1000000,
		maxTokens: 128000,
		input: ["text"],
		reasoning: true,
		efforts: ["low", "high"],
		offWire: "none",
		kind: "text"
	}]]);
	const resolved = resolveEntry("m1", { id: "m1", maxTokens: 4096, input: ["text", "image"] }, catalog, "en");
	assert.equal(resolved.contextWindow, 1000000);
	assert.equal(resolved.maxTokens, 4096);
	assert.deepEqual(resolved.input, ["text", "image"]);
	assert.deepEqual(resolved.efforts, ["low", "high"]);
	assert.equal(resolved.api, undefined);
	// the catalog name is rendered with capability tags in the active language
	assert.equal(resolved.name, "Catalog Name · Reasoning");
	// a name the user customized is shown verbatim
	assert.equal(resolveEntry("m1", { id: "m1", name: "Mine" }, catalog, "en").name, "Mine");
	// an empty `input` means "says nothing", so the catalog falls through
	assert.deepEqual(resolveEntry("m1", { id: "m1", input: [] }, catalog, "en").input, ["text"]);
});

test("servedEntries distinguishes an unset catalog from an empty explicit pick", () => {
	assert.deepEqual(servedEntries([], "catalog", ["a", "b"]).map((entry) => entry.id), ["a", "b"]);
	assert.deepEqual(servedEntries([], "selected", ["a", "b"]), []);
	assert.deepEqual(servedEntries([{ id: "b" }], "catalog", ["a", "b"]).map((entry) => entry.id), ["b"]);
});
