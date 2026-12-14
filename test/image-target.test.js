import assert from "node:assert/strict";
import test from "node:test";

import { imageRequestTarget } from "../lib/adapter.js";

test("the image request target uses the 0.2.2-rc.5 maxImageBytes/imageTargetBytes shape", () => {
	const target = imageRequestTarget(null, 4096, 2048);
	assert.equal(target.width, 2048);
	assert.equal(target.height, 1024);
	// the new hard cap and soft target are both positive integers, target ≤ hard cap
	assert.ok(Number.isInteger(target.maxImageBytes) && target.maxImageBytes > 0);
	assert.ok(Number.isInteger(target.imageTargetBytes) && target.imageTargetBytes > 0);
	assert.ok(target.imageTargetBytes <= target.maxImageBytes);
	assert.equal(target.maxImageBytes, 2 * 1024 * 1024);
	// the pre-0.2.2-rc.5 single field is retained for old hosts
	assert.equal(target.maxBytes, target.maxImageBytes);
});

test("a small image keeps its dimensions; a missing size is clamped to at least 1", () => {
	const small = imageRequestTarget(null, 32, 64);
	assert.equal(small.width, 32);
	assert.equal(small.height, 64);
	const unknown = imageRequestTarget(null, undefined, undefined);
	assert.equal(unknown.width, 1);
	assert.equal(unknown.height, 1);
});
