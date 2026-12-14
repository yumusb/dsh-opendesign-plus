import assert from "node:assert/strict";
import test from "node:test";

import { endpointFor, toPiModel, classifyPiAiError, mapStopReason } from "../lib/pi-wire.js";

const resolved = (overrides = {}) => ({
	name: "DeepSeek V4.1 Flash",
	contextWindow: 1000000,
	maxTokens: 384000,
	input: ["text", "image"],
	reasoning: true,
	efforts: ["low", "medium", "high"],
	offWire: "none",
	defaultEffort: "high",
	api: "openai-completions",
	...overrides
});

test("the Anthropic wire drops /v1; the OpenAI wires keep it", () => {
	assert.equal(endpointFor("https://amr-link.open-design.ai/v1", "anthropic-messages"), "https://amr-link.open-design.ai");
	assert.equal(endpointFor("https://amr-link.open-design.ai/v1", "openai-completions"), "https://amr-link.open-design.ai/v1");
	assert.equal(endpointFor("https://amr-link.open-design.ai/v1/", "openai-responses"), "https://amr-link.open-design.ai/v1");
	// a base without a version segment gets one for the OpenAI wires
	assert.equal(endpointFor("https://relay.example.com", "openai-completions"), "https://relay.example.com/v1");
});

test("toPiModel carries the per-model wire and the gateway's capabilities", () => {
	const model = toPiModel({
		id: "deepseek-v4.1-flash",
		resolved: resolved(),
		baseURL: "https://amr-link.open-design.ai/v1",
		provider: "opendesign-plus"
	});
	assert.equal(model.api, "openai-completions");
	assert.equal(model.baseUrl, "https://amr-link.open-design.ai/v1");
	assert.equal(model.contextWindow, 1000000);
	assert.equal(model.maxTokens, 384000);
	assert.deepEqual(model.input, ["text", "image"]);
	assert.equal(model.reasoning, true);
	assert.equal(model.thinkingLevelMap.off, "none");
	assert.equal(model.thinkingLevelMap.high, "high");
	// the gateway takes the system role, not the OpenAI developer role
	assert.equal(model.compat.supportsDeveloperRole, false);
	// DeepSeek-family completions models need the reasoning passback
	assert.equal(model.compat.requiresReasoningContentOnAssistantMessages, true);
});

test("toPiModel adds no DeepSeek passback flag to non-DeepSeek or Anthropic models", () => {
	const other = toPiModel({
		id: "glm-5.3-flash",
		resolved: resolved({ api: "openai-responses" }),
		baseURL: "https://amr-link.open-design.ai/v1",
		provider: "opendesign-plus"
	});
	assert.equal(other.compat.supportsDeveloperRole, false);
	assert.equal(other.compat.requiresReasoningContentOnAssistantMessages, undefined);
	const anthropic = toPiModel({
		id: "claude-haiku-5.5",
		resolved: resolved({ api: "anthropic-messages", reasoning: false, efforts: undefined, offWire: null }),
		baseURL: "https://amr-link.open-design.ai/v1",
		provider: "opendesign-plus"
	});
	assert.equal(anthropic.baseUrl, "https://amr-link.open-design.ai");
	assert.equal(anthropic.compat, undefined);
	assert.equal(anthropic.thinkingLevelMap, undefined);
});

test("credentials, plans and transient transport failures get distinct codes", () => {
	assert.equal(classifyPiAiError("401 missing_api_key: missing or invalid authorization header"), "AUTH");
	assert.equal(classifyPiAiError("invalid api key provided"), "AUTH");
	assert.equal(classifyPiAiError("403 permission_error: model not in plan"), "FORBIDDEN");
	assert.equal(classifyPiAiError("429 rate limit exceeded"), "RATE_LIMIT");
	assert.equal(classifyPiAiError("400 invalid_request_error: messages must not be empty"), "INVALID_REQUEST");
	assert.equal(classifyPiAiError("502 Bad Gateway"), "SERVER");
	assert.equal(classifyPiAiError("Connection error."), "TRANSPORT");
	assert.equal(classifyPiAiError("stream ended before completion"), "TRANSPORT");
	assert.equal(classifyPiAiError("socket hang up"), "TRANSPORT");
	assert.equal(classifyPiAiError("unexpected provider failure"), "PI_AI_ERROR");
});

test("finish reasons surface context overflow and empty completions", () => {
	const stop = mapStopReason({ stopReason: "stop", content: [{ type: "text", text: "ok" }] }, 1000000);
	assert.deepEqual(stop, { kind: "stop" });
	const empty = mapStopReason({ stopReason: "stop", content: [], model: "m" }, 1000000);
	assert.equal(empty.kind, "error");
	assert.equal(empty.failure.code, "EMPTY_RESPONSE");
	const length = mapStopReason({ stopReason: "length" }, 1000000);
	assert.deepEqual(length, { kind: "max-tokens" });
	const aborted = mapStopReason({ stopReason: "aborted" }, 1000000);
	assert.equal(aborted.kind, "aborted");
});
