import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

/**
 * Load the hand-authored browser bundle in a minimal module-loader sandbox and
 * register it against stub Cordis slots. No DOM and no real React: the tests
 * only need the factory contract, the slot registrations, and a pure render of
 * the sidebar widget through a tiny hook harness.
 */
const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

function loadDescriptor() {
	let descriptor = null;
	const sandbox = {
		window: { __ModuleLoader__: { load(value) { descriptor = value; } } },
		console,
		setInterval,
		clearInterval,
		setTimeout,
		clearTimeout
	};
	runInContext(source, createContext(sandbox));
	assert.ok(descriptor, "client bundle never called window.__ModuleLoader__.load");
	return descriptor;
}

const descriptor = loadDescriptor();

/** Create a fresh client module with a supplied React stand-in. */
function createClient(reactImpl) {
	return descriptor.factory((name) => {
		if (name === "react") return reactImpl;
		if (name === "react/jsx-runtime") return {};
		throw new Error(`unexpected host module ${name}`);
	});
}

/** Minimal hook harness: enough for a pure render, effects are not run. */
function makeReact(initialStates = []) {
	const hooks = [];
	let cursor = 0;
	return {
		hooks,
		createElement(type, props, ...children) {
			return { type, props: props ?? {}, children };
		},
		useState(initial) {
			const index = cursor++;
			if (!(index in hooks)) hooks[index] = Object.prototype.hasOwnProperty.call(initialStates, index) ? initialStates[index] : initial;
			const set = (value) => {
				hooks[index] = typeof value === "function" ? value(hooks[index]) : value;
			};
			return [hooks[index], set];
		},
		useEffect() {
			cursor += 1;
		},
		useRef(initial) {
			const index = cursor++;
			if (!(index in hooks)) hooks[index] = { current: initial };
			return hooks[index];
		},
		useCallback(fn) {
			return fn;
		},
		render(component, props) {
			cursor = 0;
			return component(props);
		}
	};
}

/** Every visible string in a rendered node tree, depth-first. */
function textOf(node) {
	if (node === null || node === undefined || node === false) return "";
	if (typeof node === "string" || typeof node === "number") return String(node);
	if (Array.isArray(node)) return node.map(textOf).join(" ");
	if (typeof node === "object" && Array.isArray(node.children)) return node.children.map(textOf).join(" ");
	return "";
}

/** All elements of one type in a rendered tree. */
function findAll(node, type, found = []) {
	if (node === null || node === undefined || typeof node !== "object") return found;
	if (Array.isArray(node)) {
		for (const child of node) findAll(child, type, found);
		return found;
	}
	if (node.type === type) found.push(node);
	for (const child of node.children ?? []) findAll(child, type, found);
	return found;
}

function mount(reactImpl) {
	const client = createClient(reactImpl);
	const registrations = [];
	const dictionaries = {};
	const ctx = {
		locale: {
			register(ns, dict) {
				dictionaries[ns] = dict;
				return () => {};
			},
			bind() {
				return (key) => dictionaries["dsh-opendesign-plus"][key];
			}
		},
		effect(fn) {
			fn();
		},
		slots: {
			inject(_name, register) {
				return register();
			},
			register(options, component) {
				registrations.push({ options, component });
				return () => {};
			}
		}
	};
	client.apply(ctx);
	return { client, registrations, dictionaries };
}

const SAMPLE_USAGE = {
	ok: true,
	source: "vela",
	local: {
		ok: true,
		calls: 3,
		tokens: { input: 1500, output: 300, cacheRead: 0, cacheWrite: 0, total: 1800 },
		models: [],
		path: "/tmp/usage.jsonl",
		error: null
	},
	quota: {
		ok: true,
		source: "vela",
		windows: [
			{ id: "604800", label: "7 天", used: 15000, limit: 150000, remaining: 135000, percent: 90, resetAt: null, durationSeconds: 604800 },
			{ id: "18000", label: "5 小时", used: 20000, limit: 50000, remaining: 30000, percent: 60, resetAt: Date.now() + 3600000, durationSeconds: 18000 }
		],
		plan: { id: "go", name: "Go", status: "active", currentPeriodEnd: null, daysLeft: null },
		asOf: Date.now(),
		error: null
	}
};

test("the client registers the card slots and the bottom-left sidebar widget", () => {
	const { registrations, dictionaries } = mount(makeReact());
	const names = registrations.map((entry) => entry.options.name);
	assert.deepEqual(names, ["settings.plugin.item", "plugins.bundle.config", "sidebar.footer.action"]);
	const sidebar = registrations.find((entry) => entry.options.name === "sidebar.footer.action");
	assert.equal(sidebar.options.id, "dsh-opendesign-plus");
	assert.equal(sidebar.options.label, "OpenDesign");
	assert.equal(sidebar.options.locale, "dsh-opendesign-plus");
	assert.equal(typeof sidebar.component, "function");
	// The dictionaries are complete in both languages.
	const { zh, en } = dictionaries["dsh-opendesign-plus"];
	assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
	for (const key of ["sw.title", "sw.refresh", "sw.calls", "sw.tokens", "sw.none"]) {
		assert.equal(typeof zh[key], "string", `zh is missing ${key}`);
		assert.equal(typeof en[key], "string", `en is missing ${key}`);
	}
});

/** The translate function the slot would hand a component (zh dictionary). */
function translator(dictionaries) {
	const zh = dictionaries["dsh-opendesign-plus"].zh;
	return (key) => zh[key];
}

test("the sidebar widget renders a loading line before the first response", () => {
	const { registrations, dictionaries } = mount(makeReact());
	const SidebarUsage = registrations.find((entry) => entry.options.name === "sidebar.footer.action").component;
	const tree = makeReact().render(SidebarUsage, { wide: true, t: translator(dictionaries) });
	const text = textOf(tree);
	assert.match(text, /OpenDesign/);
	assert.match(text, /读取中…/);
	assert.doesNotMatch(text, /近 30 天/);
});

test("wide mode shows one row per quota window", () => {
	const react = makeReact({ 0: SAMPLE_USAGE });
	const { registrations, dictionaries } = mount(react);
	const SidebarUsage = registrations.find((entry) => entry.options.name === "sidebar.footer.action").component;
	const tree = react.render(SidebarUsage, { wide: true, t: translator(dictionaries) });
	const text = textOf(tree);
	// shortest window first: the 5-hour row comes before the 7-day row
	assert.ok(text.indexOf("5 小时") !== -1);
	assert.ok(text.indexOf("5 小时") < text.indexOf("7 天"));
	assert.match(text, /60%/);
	assert.match(text, /90%/);
	// the local ledger headings/path/“no calls yet” lines are gone
	assert.doesNotMatch(text, /近 30 天|账本|调用记录|tokens/);
	// the 5-hour row carries a reset countdown, the 7-day row has none
	const when = findAll(tree, "span").filter((node) => node.props && node.props.className === "odsw-when");
	assert.equal(when.length, 1);
	assert.match(textOf(when[0]), /后重置/);
});

test("no quota data shows no ledger noise", () => {
	const localOnly = { ok: true, source: "account", local: SAMPLE_USAGE.local, quota: null };
	const react = makeReact({ 0: localOnly });
	const { registrations, dictionaries } = mount(react);
	const SidebarUsage = registrations.find((entry) => entry.options.name === "sidebar.footer.action").component;
	const tree = react.render(SidebarUsage, { wide: true, t: translator(dictionaries) });
	const text = textOf(tree);
	assert.doesNotMatch(text, /近 30 天|账本|调用记录|暂无用量/);
	assert.equal(findAll(tree, "div").filter((node) => node.props && node.props.className === "odsw-row").length, 0);
});

test("a failed quota read is surfaced without a ledger line", () => {
	const failedQuota = {
		ok: true,
		source: "account",
		local: SAMPLE_USAGE.local,
		quota: { ok: false, source: "account", windows: [], error: "OpenDesign refused the account sign-in — sign in again" }
	};
	const react = makeReact({ 0: failedQuota });
	const { registrations, dictionaries } = mount(react);
	const SidebarUsage = registrations.find((entry) => entry.options.name === "sidebar.footer.action").component;
	const tree = react.render(SidebarUsage, { wide: true, t: translator(dictionaries) });
	const text = textOf(tree);
	assert.match(text, /额度：OpenDesign refused the account sign-in/);
	assert.doesNotMatch(text, /近 30 天|账本/);
});

test("the collapsed rail renders a single badge: worst remaining percent, or OD", () => {
	// quota available: the 5-hour window at 60% is worse than the 7-day at 90%
	let react = makeReact({ 0: SAMPLE_USAGE });
	let mounted = mount(react);
	let SidebarUsage = mounted.registrations.find((entry) => entry.options.name === "sidebar.footer.action").component;
	let tree = react.render(SidebarUsage, { wide: false, t: translator(mounted.dictionaries) });
	assert.equal(tree.props.className, "odsw-rail");
	assert.equal(textOf(tree), "60%");
	assert.match(String(tree.props.title), /5 小时/);
	// no quota: a neutral placeholder, not token counts or "0%"
	react = makeReact({ 0: { ok: true, source: "account", local: SAMPLE_USAGE.local, quota: null } });
	mounted = mount(react);
	SidebarUsage = mounted.registrations.find((entry) => entry.options.name === "sidebar.footer.action").component;
	tree = react.render(SidebarUsage, { wide: false, t: translator(mounted.dictionaries) });
	assert.equal(textOf(tree), "OD");
});

test("the sidebar shows reset cards: count, nearest expiry, and a Use button", () => {
	const cards = { ok: true, count: 2, firstExpiring: { id: "c1", expiresAt: Date.parse("2026-12-20T12:00:00Z") }, cards: [] };
	// hook order: data, error, loading, stamp, forceRef, seqRef, cards, confirmReset, resetting, resetNote
	const react = makeReact({ 0: SAMPLE_USAGE, 6: cards });
	const { registrations, dictionaries } = mount(react);
	const SidebarUsage = registrations.find((entry) => entry.options.name === "sidebar.footer.action").component;
	const tree = react.render(SidebarUsage, { wide: true, t: translator(dictionaries) });
	const text = textOf(tree);
	assert.match(text, /重置卡/);
	assert.match(text, /2 张/);
	assert.match(text, /最近一张 12\/20 到期/);
	const use = findAll(tree, "button").find((node) => textOf(node) === "使用");
	assert.ok(use, "Use button is missing");
	// zero cards: count is shown, no Use button
	const emptyReact = makeReact({ 0: SAMPLE_USAGE, 6: { ok: true, count: 0, firstExpiring: null, cards: [] } });
	const emptyMounted = mount(emptyReact);
	const Empty = emptyMounted.registrations.find((entry) => entry.options.name === "sidebar.footer.action").component;
	const emptyTree = emptyReact.render(Empty, { wide: true, t: translator(emptyMounted.dictionaries) });
	assert.match(textOf(emptyTree), /没有可用的重置卡/);
	assert.equal(findAll(emptyTree, "button").some((node) => textOf(node) === "使用"), false);
});
