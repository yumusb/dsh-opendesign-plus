// dsh-opendesign-plus — browser half.
//
// Hand-authored client bundle in the DSH module-loader factory format:
// `window.__ModuleLoader__.load({ id, factory })`. The factory receives the
// module-table `require`, so only shell-externalized modules may be imported
// (react / react/jsx-runtime are in the static table).
//
// One card in Settings → Plugins → Plugin configuration owns the integration:
//   - connection: gateway baseURL, the route-wide default wire protocol, the
//     API key (written to the credentials seam host-side, never kept in the
//     browser) plus a live credential test;
//   - models: read the gateway list, pick which to enable, apply. Applying an
//     empty pick is legal and disables every model;
//   - usage: this plugin's own token ledger, and optionally the subscription's
//     rolling credit windows read with the signed-in account's control key.
// The stored key value never returns to the browser: the card only learns
// whether one is configured.
window.__ModuleLoader__.load({
	id: "dsh-opendesign-plus",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		var react = require("react");
		var h = react.createElement;

		// ── locale dictionaries ──
		// Registered with DSH's own locale service, so the card follows the same
		// language as the rest of the harness. `bind(ns)` returns a live
		// translate function that reads the active locale at call time.
		const NS = "dsh-opendesign-plus";
		const zh = {
			"title": "OpenDesign Plus",
			"desc": "把 OpenDesign 网关接成独立 LLM 路由：实时读取模型目录、选择启用的模型、查看本插件的 token 用量。",
			"loading": "读取中…",
			"section.connection": "连接",
			"section.models": "模型",
			"section.usage": "用量与额度",
			"field.baseUrl": "网关地址",
			"field.defaultApi": "默认接口协议",
			"field.apiKey": "API Key",
			"field.apiKeyHint": "留空表示保持已保存的密钥；密钥保存在 DSH 凭据里，本页不回显。",
			"api.chat": "Chat Completions",
			"api.responses": "Responses",
			"api.messages": "Anthropic Messages",
			"api.chatHint": "默认。流里带模型自己的完整思维链（reasoning_content）。",
			"api.responsesHint": "只有被改写的思考摘要，不是原始思维链。",
			"api.messagesHint": "Anthropic 兼容面，thinking_delta 是完整思维链；max_tokens 必填。",
			"key.configured": "密钥已配置",
			"key.missing": "尚未配置密钥",
			"btn.save": "保存",
			"btn.test": "测试连接",
			"btn.refreshModels": "读取/刷新模型列表",
			"btn.apply": "应用所选模型",
			"btn.refreshUsage": "刷新用量",
			"btn.clear": "清空选择",
			"btn.all": "全选",
			"status.saved": "已保存。",
			"status.saveFailed": "保存失败：{msg}",
			"status.testing": "测试中…",
			"status.testOk": "连接正常：{n} 个对话模型 · {media} 个媒体模型 · {ms} ms",
			"status.testFailed": "连接失败：{msg}",
			"status.fetchFailed": "读取失败：{msg}",
			"status.applied": "已启用 {n} 个模型。",
			"status.applyNone": "已停用全部模型，模型选择器中将不再显示。",
			"status.applyFailed": "应用失败：{msg}",
			"status.refreshed": "已同步 {n} 个模型（新增 {added}，移除 {removed}）。",
			"models.none": "还没有模型：填好密钥后点「读取/刷新模型列表」。",
			"models.count": "{picked} / {total} 个已选",
			"models.search": "搜索模型…",
			"models.served": "当前启用（{n}）",
			"models.media": "媒体模型（不在对话选择器中）：{n}",
			"cap.context": "{value} 上下文",
			"cap.output": "{value} 输出",
			"cap.image": "图文",
			"cap.reasoning": "推理",
			"cap.multiplier": "{x}× 额度倍率",
			"cap.tiers": "可用套餐：{tiers}",
			"usage.show": "在设置页显示用量区块",
			"usage.source": "额度来源",
			"usage.local": "仅本插件账本（不读额度）",
			"usage.vela": "OpenDesign 桌面端 vela CLI",
			"usage.console": "控制台会话（cookie）",
			"usage.account": "OpenDesign 账号登录（control key）",
			"usage.accountSignInFirst": "尚未登录：请在上方「OpenDesign 账号登录」里完成登录。",
			"login.title": "OpenDesign 账号登录",
			"login.desc": "用浏览器完成设备授权（与 vela login、magpie 的 opencode-opendesign-auth 插件相同）。批准后插件自动保存 control key，并把额度来源切到账号登录。",
			"login.start": "登录 OpenDesign 账号",
			"login.restart": "重新登录",
			"login.cancel": "取消登录",
			"login.pending": "请在浏览器打开下面的授权页并批准（设备代码 {code}）：",
			"login.waiting": "等待浏览器批准…",
			"login.open": "打开授权页面",
			"login.approved": "已登录 OpenDesign 账号{email}。",
			"login.configured": "已登录 OpenDesign 账号{email}。",
			"login.expired": "登录已过期：{msg}",
			"login.failed": "登录失败：{msg}",
			"login.email": "（{email}）",
			"usage.workspace": "工作空间 ID（console 模式必填）",
			"usage.sessionRef": "控制台会话凭据名",
			"usage.session": "控制台会话 cookie（可留空保持已保存）",
			"usage.velaPath": "vela 路径（可留空自动查找）",
			"usage.tokens": "近 30 天：{calls} 次调用 · 输入 {input} · 输出 {output} · 缓存读 {cacheRead} · 缓存写 {cacheWrite}",
			"usage.none": "还没有经本插件的调用记录。",
			"usage.ledger": "账本：{path}",
			"usage.localTitle": "本地账本（本插件发出的请求）",
			"usage.quotaTitle": "订阅额度窗口",
			"usage.quotaNone": "未读取额度（额度来源为「仅本插件账本」）。",
			"usage.quotaFailed": "额度读取失败：{msg}",
			"usage.remaining": "剩余 {pct}% · {remaining} / {limit} credits",
			"usage.resetAt": "{date} 重置",
			"usage.plan": "套餐：{name}",
			"usage.planDays": "套餐：{name} · {days} 天后续费",
			"usage.asOf": "读取于 {date}",
			"usage.modelRow": "{model}：{calls} 次 · 输入 {input} · 输出 {output}",
			"usage.sourceVela": "vela",
			"usage.sourceConsole": "控制台",
			"err.noBase": "请先填写网关地址。",
			"sw.title": "OpenDesign",
			"sw.refresh": "刷新",
			"sw.loading": "读取中…",
			"sw.calls": "近 30 天 {calls} 次调用",
			"sw.tokens": "{tokens} tokens",
			"sw.tokensDetail": "输入 {input} · 输出 {output} · 缓存读 {cacheRead} · 缓存写 {cacheWrite}",
			"sw.none": "暂无用量",
			"sw.failed": "读取失败：{msg}",
			"sw.quotaFailed": "额度：{msg}",
			"sw.resets": "{time} 后重置",
			"sw.remaining": "剩余 {pct}%",
			"sw.rail": "OpenDesign 用量",
			"sw.resetLabel": "重置卡",
			"sw.resetCount": "{count} 张",
			"sw.resetExpiry": "最近一张 {date} 到期",
			"sw.resetNone": "没有可用的重置卡",
			"sw.resetUse": "使用",
			"sw.resetConfirm": "用 1 张重置卡清空当前用量窗口？还剩 {count} 张，最近一张 {date} 到期。不可撤销。",
			"sw.resetConfirmUse": "确认使用",
			"sw.resetCancel": "取消",
			"sw.resetWorking": "使用中…",
			"sw.resetUsed": "重置卡已使用{cleared}。",
			"sw.resetCleared": "：{names} 已清空",
			"sw.resetFailed": "重置卡使用失败：{msg}",
			"sw.resetCardsFailed": "重置卡读取失败：{msg}",
			"sw.resetHelp": "获取重置卡"
		};
		const en = {
			"title": "OpenDesign Plus",
			"desc": "Wire the OpenDesign gateway as a standalone LLM route: live model catalog, model selection, and this plugin's own token ledger.",
			"loading": "Loading…",
			"section.connection": "Connection",
			"section.models": "Models",
			"section.usage": "Usage and quota",
			"field.baseUrl": "Gateway base URL",
			"field.defaultApi": "Default wire protocol",
			"field.apiKey": "API key",
			"field.apiKeyHint": "Leave blank to keep the stored key; keys live in DSH credentials and are never echoed here.",
			"api.chat": "Chat Completions",
			"api.responses": "Responses",
			"api.messages": "Anthropic Messages",
			"api.chatHint": "Default. Streams the model's own complete chain of thought (reasoning_content).",
			"api.responsesHint": "Only a rewritten reasoning summary, not the original chain of thought.",
			"api.messagesHint": "Anthropic-compatible surface; thinking_delta is the whole chain of thought, max_tokens is required.",
			"key.configured": "Key configured",
			"key.missing": "No key configured",
			"btn.save": "Save",
			"btn.test": "Test connection",
			"btn.refreshModels": "Fetch / refresh models",
			"btn.apply": "Apply selected",
			"btn.refreshUsage": "Refresh usage",
			"btn.clear": "Clear",
			"btn.all": "Select all",
			"status.saved": "Saved.",
			"status.saveFailed": "Save failed: {msg}",
			"status.testing": "Testing…",
			"status.testOk": "Connected: {n} chat models · {media} media models · {ms} ms",
			"status.testFailed": "Connection failed: {msg}",
			"status.fetchFailed": "Fetch failed: {msg}",
			"status.applied": "Enabled {n} model(s).",
			"status.applyNone": "Every model is disabled; none will appear in the picker.",
			"status.applyFailed": "Apply failed: {msg}",
			"status.refreshed": "Synced {n} model(s) (added {added}, removed {removed}).",
			"models.none": "No models yet — save a key, then press “Fetch / refresh models”.",
			"models.count": "{picked} / {total} selected",
			"models.search": "Search models…",
			"models.served": "Enabled now ({n})",
			"models.media": "Media models (not chat-selectable): {n}",
			"cap.context": "{value} context",
			"cap.output": "{value} output",
			"cap.image": "Image",
			"cap.reasoning": "Reasoning",
			"cap.multiplier": "{x}× credit multiplier",
			"cap.tiers": "Plans: {tiers}",
			"usage.show": "Show the usage section on this card",
			"usage.source": "Quota source",
			"usage.local": "Local ledger only (no quota read)",
			"usage.vela": "OpenDesign desktop vela CLI",
			"usage.console": "Console session (cookie)",
			"usage.account": "OpenDesign account sign-in (control key)",
			"usage.accountSignInFirst": "Not signed in yet — complete the OpenDesign account sign-in above.",
			"login.title": "OpenDesign account sign-in",
			"login.desc": "Device authorization in the browser — the same flow as vela login and magpie's opencode-opendesign-auth plugin. Once approved, the control key is stored and the quota source switches to the account sign-in.",
			"login.start": "Sign in to OpenDesign",
			"login.restart": "Sign in again",
			"login.cancel": "Cancel sign-in",
			"login.pending": "Open the authorization page below in a browser and approve it (device code {code}):",
			"login.waiting": "Waiting for approval in the browser…",
			"login.open": "Open authorization page",
			"login.approved": "Signed in to OpenDesign{email}.",
			"login.configured": "Signed in to OpenDesign{email}.",
			"login.expired": "Sign-in expired: {msg}",
			"login.failed": "Sign-in failed: {msg}",
			"login.email": " ({email})",
			"usage.workspace": "Workspace id (required for console mode)",
			"usage.sessionRef": "Console session credential name",
			"usage.session": "Console session cookie (blank keeps the stored one)",
			"usage.velaPath": "vela path (blank = auto-detect)",
			"usage.tokens": "Last 30 days: {calls} calls · input {input} · output {output} · cache read {cacheRead} · cache write {cacheWrite}",
			"usage.none": "No calls through this plugin yet.",
			"usage.ledger": "Ledger: {path}",
			"usage.localTitle": "Local ledger (requests this plugin sent)",
			"usage.quotaTitle": "Subscription quota windows",
			"usage.quotaNone": "Quota is not read (usage source is “Local ledger only”).",
			"usage.quotaFailed": "Quota read failed: {msg}",
			"usage.remaining": "{pct}% left · {remaining} / {limit} credits",
			"usage.resetAt": "resets {date}",
			"usage.plan": "Plan: {name}",
			"usage.planDays": "Plan: {name} · renews in {days} days",
			"usage.asOf": "read at {date}",
			"usage.modelRow": "{model}: {calls} calls · input {input} · output {output}",
			"usage.sourceVela": "vela",
			"usage.sourceConsole": "console",
			"err.noBase": "Enter the gateway base URL first.",
			"sw.title": "OpenDesign",
			"sw.refresh": "Refresh",
			"sw.loading": "Loading…",
			"sw.calls": "{calls} calls in 30 days",
			"sw.tokens": "{tokens} tokens",
			"sw.tokensDetail": "input {input} · output {output} · cache read {cacheRead} · cache write {cacheWrite}",
			"sw.none": "No usage yet",
			"sw.failed": "Read failed: {msg}",
			"sw.quotaFailed": "Quota: {msg}",
			"sw.resets": "resets in {time}",
			"sw.remaining": "{pct}% left",
			"sw.rail": "OpenDesign usage",
			"sw.resetLabel": "Reset cards",
			"sw.resetCount": "{count}",
			"sw.resetExpiry": "nearest expires {date}",
			"sw.resetNone": "No reset cards available",
			"sw.resetUse": "Use",
			"sw.resetConfirm": "Use 1 reset card to clear the current usage windows? {count} card(s) remain, the nearest expires {date}. This cannot be undone.",
			"sw.resetConfirmUse": "Use it",
			"sw.resetCancel": "Cancel",
			"sw.resetWorking": "Using…",
			"sw.resetUsed": "Reset card used{cleared}.",
			"sw.resetCleared": ": {names} cleared",
			"sw.resetFailed": "Reset card failed: {msg}",
			"sw.resetCardsFailed": "Reset cards read failed: {msg}",
			"sw.resetHelp": "Get reset cards"
		};

		const API = {
			info: "/dsh-opendesign-plus/models-info",
			apply: "/dsh-opendesign-plus/models-apply",
			config: "/dsh-opendesign-plus/config",
			test: "/dsh-opendesign-plus/test",
			usage: "/dsh-opendesign-plus/usage",
			loginStart: "/dsh-opendesign-plus/login/start",
			loginStatus: "/dsh-opendesign-plus/login/status",
			loginCancel: "/dsh-opendesign-plus/login/cancel",
			resetCards: "/dsh-opendesign-plus/reset-cards",
			resetUse: "/dsh-opendesign-plus/reset-cards/use",
			refresh: "/dsh-opendesign-plus/models-refresh"
		};

		/** JSON request helper that never throws on a non-2xx or unparsable body. */
		function requestJson(url, init) {
			return fetch(url, { cache: "no-store", ...init })
				.then((res) => res.json().catch(() => null).then((json) => ({ res, json })))
				.catch((error) => ({ res: { ok: false, status: 0 }, json: { ok: false, error: String((error && error.message) || error) } }));
		}

		function fmtNumber(value) {
			if (typeof value !== "number" || !Number.isFinite(value)) return "0";
			return value.toLocaleString();
		}

		function fmtDate(ms) {
			if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "";
			try {
				return new Date(ms).toLocaleString();
			} catch {
				return String(ms);
			}
		}

		/** Human text for a context/output size: 1,048,576 → "1,048,576". */
		function fmtTokens(value) {
			return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : "—";
		}

		function interpolate(template, values) {
			return String(template).replace(/\{(\w+)\}/g, (_, key) => values[key] === undefined ? "" : String(values[key]));
		}

		function protocolLabel(t, api) {
			if (api === "anthropic-messages") return t("api.messages");
			if (api === "openai-responses") return t("api.responses");
			return t("api.chat");
		}

		function protocolHint(t, api) {
			if (api === "anthropic-messages") return t("api.messagesHint");
			if (api === "openai-responses") return t("api.responsesHint");
			return t("api.chatHint");
		}

		// ── styles ──
		// Rendered inside the card so unmounting removes them; colors come from
		// the host theme variables with neutral fallbacks.
		function styles() {
			// Aligned with the OpenCode GO / Command Code plugin cards: the same DSH
			// theme aliases, the same 12px/15px type scale, 32px pill controls and a
			// 12px-radius surface, so the three plugins read as one settings page.
			return h("style", { key: "odp-style" }, [
				".odp-card{border:1px solid var(--dsw-alias-border-l2);border-radius:12px;list-style:none;background:var(--dsw-alias-bg-layer-3);padding:14px 16px;display:flex;flex-direction:column;gap:12px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;box-sizing:border-box}",
				".odp-head{display:flex;flex-direction:column;gap:3px;min-width:0}",
				".odp-title{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600;line-height:1.4}",
				".odp-desc{margin:0;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}",
				".odp-section{display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l2);min-width:0}",
				".odp-section h3{margin:0;font-size:12px;line-height:18px;font-weight:500;letter-spacing:0;color:var(--dsw-alias-label-secondary)}",
				".odp-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;row-gap:8px}",
				".odp-field{flex:1 1 220px;min-width:180px;display:flex;flex-direction:column;gap:4px;box-sizing:border-box}",
				".odp-field label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}",
				".odp input[type=text],.odp input[type=password],.odp select,.odp input[type=search]{box-sizing:border-box;width:100%;height:32px;padding:0 10px;font:inherit;font-size:13px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);min-width:0}",
				".odp input:disabled,.odp select:disabled{opacity:.5}",
				".odp button{box-sizing:border-box;height:32px;font:inherit;cursor:pointer;border-radius:16px;padding:0 14px;font-size:13px;line-height:20px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);background:none}",
				".odp button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}",
				".odp button:disabled{opacity:.5;cursor:default}",
				".odp button.primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);border:none}",
				".odp button.primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}",
				".odp-note,.odp-hint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}",
				".odp-err{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}",
				".odp-ok{font-size:12px;line-height:18px;color:var(--dsw-alias-state-success-primary)}",
				".odp-models{display:flex;flex-direction:column;gap:1px;margin:0;padding:4px;list-style:none;max-height:min(340px,42vh);overflow-y:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:8px}",
				".odp-model{display:grid;grid-template-columns:auto 1fr auto;align-items:flex-start;gap:8px;border-radius:6px;padding:5px 8px}",
				".odp-model:hover{background:var(--dsw-alias-interactive-bg-hover)}",
				".odp-model input{margin-top:2px}",
				".odp-model-name{font-size:13px;line-height:17px;font-weight:500;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}",
				".odp-model-id{font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}",
				".odp-tags{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}",
				".odp-tag{display:inline-block;padding:0 5px;border-radius:4px;font-size:10px;line-height:15px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary)}",
				".odp-bar{height:5px;border-radius:3px;background:var(--dsw-alias-border-l2);overflow:hidden;min-width:120px}",
				".odp-bar>span{display:block;height:100%;border-radius:3px;background:var(--dsw-alias-state-success-primary)}",
				".odp-window{display:flex;flex-direction:column;gap:3px;margin:4px 0}",
				".odp-window-head{display:flex;justify-content:space-between;gap:8px;font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary)}",
				".odp-served{display:flex;flex-direction:column;gap:3px}",
				".odp-login{display:flex;flex-direction:column;gap:6px;margin-top:2px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l2)}",
				".odp-login-title{font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary)}"
			].join("\n"));
		}

		/**
		 * The one card. `props.t` is the harness-bound translate function when
		 * the slot supplies one.
		 */
		function Card(props) {
			const t = (props && props.t) || ((key) => key);
			const [config, setConfig] = react.useState(null);
			const [info, setInfo] = react.useState(null);
			const [usage, setUsage] = react.useState(null);
			const [baseURL, setBaseURL] = react.useState("");
			const [defaultApi, setDefaultApi] = react.useState("openai-completions");
			const [showUsage, setShowUsage] = react.useState(true);
			const [picked, setPicked] = react.useState(null);
			const [query, setQuery] = react.useState("");
			const [busy, setBusy] = react.useState("");
			const [error, setError] = react.useState(null);
			const [note, setNote] = react.useState(null);
			const [loginState, setLoginState] = react.useState(null);

			const applyConfig = (value) => {
				if (value === null || typeof value !== "object") return;
				setConfig(value);
				setBaseURL(value.baseURL ?? "");
				setDefaultApi(value.defaultApi ?? "openai-completions");
				setShowUsage(value.showUsage !== false);
			};

			const applyInfo = (value, resetPicks) => {
				if (value === null || typeof value !== "object") return;
				setInfo(value);
				if (resetPicks || picked === null) {
					const servedIds = Array.isArray(value.served) ? value.served.map((row) => row.id) : [];
					setPicked(new Set(servedIds));
				}
			};

			const fail = (message) => setError(message === undefined || message === null ? "unknown error" : String(message));

			const loadAll = react.useCallback(async (options) => {
				const opts = options || {};
				setBusy(opts.busy || "load");
				setError(null);
				const [configResult, infoResult, usageResult, loginResult] = await Promise.all([
					requestJson(API.config),
					requestJson(API.info),
					opts.withUsage === false ? Promise.resolve({ json: null }) : requestJson(API.usage),
					requestJson(API.loginStatus)
				]);
				if (loginResult.json && loginResult.json.ok === true) setLoginState(loginResult.json);
				if (configResult.json && configResult.json.ok === false) fail(configResult.json.error);
				else applyConfig(configResult.json);
				if (infoResult.json && infoResult.json.ok === false) fail(infoResult.json.error);
				else applyInfo(infoResult.json, opts.resetPicks === true);
				if (usageResult.json !== null) setUsage(usageResult.json);
				setBusy("");
				// eslint-disable-next-line react-hooks/exhaustive-deps
			}, []);

			react.useEffect(() => {
				void loadAll({ resetPicks: true });
				// eslint-disable-next-line react-hooks/exhaustive-deps
			}, []);

			const save = async () => {
				setBusy("save");
				setError(null);
				setNote(null);
				const body = {
					baseURL: baseURL.trim(),
					defaultApi,
					showUsage
				};
				const { json } = await requestJson(API.config, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(body)
				});
				setBusy("");
				if (!json || json.ok === false) {
					fail(json && json.error);
					setNote({ kind: "err", text: t("status.saveFailed").replace("{msg}", String(json && json.error)) });
					return;
				}
				setNote({ kind: "ok", text: t("status.saved") });
				await loadAll({ resetPicks: false });
			};

			// ── OpenDesign account sign-in (device authorization) ──
			const startLogin = async () => {
				setBusy("login");
				setError(null);
				setNote(null);
				const { json } = await requestJson(API.loginStart, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}"
				});
				setBusy("");
				if (!json || json.ok !== true) {
					setNote({ kind: "err", text: interpolate(t("login.failed"), { msg: String((json && json.error) || "unknown error") }) });
					return;
				}
				setLoginState(json);
				if (json.url) {
					try {
						window.open(json.url, "_blank", "noopener,noreferrer");
					} catch {
						// popup blocked: the card still shows the link
					}
				}
			};

			const cancelLogin = async () => {
				await requestJson(API.loginCancel, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
				const { json } = await requestJson(API.loginStatus);
				if (json && json.ok === true) setLoginState(json);
			};

			// While a device authorization is pending, poll the host (which owns the
			// actual control-plane polling) so the card can flip to "signed in" and
			// refresh the usage panel as soon as the browser approval lands.
			const loginPhase = loginState !== null ? loginState.state : "idle";
			const loginCode = loginState !== null ? loginState.userCode : "";
			react.useEffect(() => {
				if (loginPhase !== "pending") return undefined;
				let alive = true;
				const timer = setInterval(async () => {
					const { json } = await requestJson(API.loginStatus);
					if (!alive || !json || json.ok !== true) return;
					setLoginState(json);
					if (json.state === "approved") {
						clearInterval(timer);
						await loadAll({ resetPicks: false });
					} else if (json.state !== "pending") {
						clearInterval(timer);
					}
				}, 1500);
				return () => {
					alive = false;
					clearInterval(timer);
				};
				// eslint-disable-next-line react-hooks/exhaustive-deps
			}, [loginPhase, loginCode]);

			const test = async () => {
				setBusy("test");
				setError(null);
				const { json } = await requestJson(API.test, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ baseURL: baseURL.trim() })
				});
				setBusy("");
				if (!json || json.ok === false) {
					setNote({ kind: "err", text: t("status.testFailed").replace("{msg}", String(json && json.error)) });
					return;
				}
				setNote({ kind: "ok", text: interpolate(t("status.testOk"), { n: json.models, media: json.media, ms: json.ms }) });
			};

			const readModels = async () => {
				setBusy("fetch");
				setError(null);
				const { json } = await requestJson(API.refresh, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}"
				});
				if (!json || json.ok === false) {
					const fallback = await requestJson(API.info);
					if (fallback.json && fallback.json.ok === true) applyInfo(fallback.json, true);
					setBusy("");
					setNote({ kind: "err", text: t("status.fetchFailed").replace("{msg}", String((json && json.error) ?? (fallback.json && fallback.json.error))) });
					return;
				}
				setNote({ kind: "ok", text: interpolate(t("status.refreshed"), { n: json.total, added: (json.added || []).length, removed: (json.removed || []).length }) });
				await loadAll({ withUsage: false });
			};

			const applyPicked = async () => {
				if (picked === null) return;
				setBusy("apply");
				setError(null);
				const { json } = await requestJson(API.apply, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ ids: [...picked] })
				});
				setBusy("");
				if (!json || json.ok === false) {
					setNote({ kind: "err", text: t("status.applyFailed").replace("{msg}", String(json && json.error)) });
					return;
				}
				setNote({ kind: "ok", text: json.total === 0 ? t("status.applyNone") : t("status.applied").replace("{n}", String(json.total)) });
				await loadAll({ withUsage: false });
			};

			const refreshUsage = async () => {
				setBusy("usage");
				const { json } = await requestJson(API.usage + "?force=1");
				setBusy("");
				if (json) setUsage(json);
			};

			const toggle = (id) => {
				setPicked((previous) => {
					const next = new Set(previous ?? []);
					if (next.has(id)) next.delete(id);
					else next.add(id);
					return next;
				});
			};

			const candidates = info !== null && Array.isArray(info.candidates) ? info.candidates : [];
			const filtered = candidates.filter((row) => {
				if (query.trim().length === 0) return true;
				const needle = query.trim().toLowerCase();
				return String(row.id).toLowerCase().includes(needle) || String(row.name ?? "").toLowerCase().includes(needle);
			});

			const keyConfigured = config !== null && config.keyConfigured === true;
			const tagsOf = (row) => {
				const tags = [];
				if (typeof row.contextWindow === "number") tags.push(interpolate(t("cap.context"), { value: fmtTokens(row.contextWindow) }));
				if (typeof row.maxTokens === "number") tags.push(interpolate(t("cap.output"), { value: fmtTokens(row.maxTokens) }));
				if (Array.isArray(row.input) && row.input.includes("image")) tags.push(t("cap.image"));
				if (row.reasoning === true) tags.push(t("cap.reasoning"));
				if (typeof row.creditMultiplier === "number") tags.push(interpolate(t("cap.multiplier"), { x: row.creditMultiplier }));
				const tiers = row.tierAvailability !== null && typeof row.tierAvailability === "object"
					? Object.keys(row.tierAvailability).filter((tier) => row.tierAvailability[tier] && row.tierAvailability[tier].available === true)
					: [];
				if (tiers.length > 0) tags.push(interpolate(t("cap.tiers"), { tiers: tiers.join(" / ") }));
				return tags;
			};

			const usageBlock = () => {
				// This switch is labelled "show the usage block on the settings page"
				// and controls exactly that — the bottom-left sidebar widget keeps its
				// own quota reading either way.
				if (!showUsage || usage === null) return null;
				const quota = usage.quota ?? null;
				// Only the account's quota windows belong here. The old local-ledger
				// headings/path/"no calls yet" lines and the "quota not read" placeholder
				// were noise from the removed local/vela/console mechanisms.
				if (quota === null) return null;
				if (quota.ok !== true) {
					return h("div", { className: "odp-usage" }, [
						h("div", { key: "quota-err", className: "odp-err" }, interpolate(t("usage.quotaFailed"), { msg: quota.error ?? "unknown error" }))
					]);
				}
				return h("div", { className: "odp-usage" }, [
					quota.plan !== null && quota.plan !== undefined
						? h("div", { key: "plan", className: "odp-note" }, quota.plan.daysLeft === null
							? interpolate(t("usage.plan"), { name: quota.plan.name })
							: interpolate(t("usage.planDays"), { name: quota.plan.name, days: quota.plan.daysLeft }))
						: null,
					...quota.windows.map((window) => h("div", { key: "w-" + window.id, className: "odp-window" }, [
						h("div", { key: "head", className: "odp-window-head" }, [
							h("span", { key: "label" }, window.label),
							h("span", { key: "pct" }, Math.round(window.percent) + "%")
						]),
						h("div", { key: "bar", className: "odp-bar", role: "progressbar", "aria-valuenow": Math.round(window.percent), "aria-valuemin": 0, "aria-valuemax": 100 }, h("span", { style: { width: Math.max(0, Math.min(100, window.percent)) + "%" } })),
						h("div", { key: "detail", className: "odp-note" }, [
							interpolate(t("usage.remaining"), { pct: Math.round(window.percent), remaining: fmtNumber(window.remaining), limit: fmtNumber(window.limit) }),
							window.resetAt !== null && window.resetAt !== undefined ? " · " + interpolate(t("usage.resetAt"), { date: fmtDate(window.resetAt) }) : ""
						].join(""))
					])),
					h("div", { key: "asof", className: "odp-note" }, interpolate(t("usage.asOf"), { date: fmtDate(quota.asOf) }))
				]);
			};

			const accountEmail = (loginState !== null && loginState.state === "approved" && loginState.account && loginState.account.email)
				|| (config !== null && typeof config.accountEmail === "string" ? config.accountEmail : "")
				|| "";
			const signedIn = (loginState !== null && loginState.state === "approved") || (config !== null && config.accountConfigured === true);
			const loginEmailText = accountEmail.length > 0 ? interpolate(t("login.email"), { email: accountEmail }) : "";

			return h("li", { className: "odp odp-card" }, [
				styles(),
				h("div", { key: "head", className: "odp-head" }, [
					h("div", { key: "title", className: "odp-title" }, t("title")),
					h("div", { key: "desc", className: "odp-desc" }, t("desc")),
					config !== null
						? h("div", { key: "key", className: "odp-note" }, keyConfigured ? t("key.configured") : t("key.missing"))
						: h("div", { key: "key", className: "odp-note" }, t("loading"))
				]),
				error === null ? null : h("div", { key: "error", className: "odp-err" }, interpolate(t("status.fetchFailed"), { msg: error })),
				note === null ? null : h("div", { key: "note", className: note.kind === "ok" ? "odp-ok" : "odp-err" }, note.text),

				// ── connection ──
				h("div", { key: "connection", className: "odp-section" }, [
					h("h3", { key: "h" }, t("section.connection")),
					h("div", { key: "row", className: "odp-row" }, [
						h("div", { key: "base", className: "odp-field" }, [
							h("label", { key: "l", htmlFor: "odp-base" }, t("field.baseUrl")),
							h("input", {
								key: "i",
								id: "odp-base",
								type: "text",
								value: baseURL,
								placeholder: "https://amr-link.open-design.ai/v1",
								onChange: (event) => setBaseURL(event.target.value)
							})
						]),
						h("div", { key: "api", className: "odp-field" }, [
							h("label", { key: "l", htmlFor: "odp-api" }, t("field.defaultApi")),
							h("select", { key: "s", id: "odp-api", value: defaultApi, onChange: (event) => setDefaultApi(event.target.value) }, [
								h("option", { key: "chat", value: "openai-completions" }, t("api.chat")),
								h("option", { key: "responses", value: "openai-responses" }, t("api.responses")),
								h("option", { key: "messages", value: "anthropic-messages" }, t("api.messages"))
							])
						]),
					]),
					h("div", { key: "hint", className: "odp-note" }, protocolHint(t, defaultApi)),
					h("div", { key: "actions", className: "odp-row" }, [
						h("button", { key: "save", type: "button", className: "primary", disabled: busy !== "", onClick: save }, t("btn.save")),
						h("button", { key: "test", type: "button", disabled: busy !== "", onClick: test }, busy === "test" ? t("status.testing") : t("btn.test")),
						h("button", { key: "fetch", type: "button", disabled: busy !== "", onClick: readModels }, t("btn.refreshModels"))
					])
				]),
				h("div", { key: "login", className: "odp-login" }, [
					h("div", { key: "title", className: "odp-login-title" }, t("login.title")),
					h("div", { key: "desc", className: "odp-note" }, t("login.desc")),
					loginState !== null && loginState.state === "pending"
						? h("div", { key: "pending" }, [
							h("div", { key: "text" }, interpolate(t("login.pending"), { code: loginState.userCode || "—" })),
							loginState.url ? h("div", { key: "link" }, h("a", { href: loginState.url, target: "_blank", rel: "noopener noreferrer", style: { wordBreak: "break-all" } }, loginState.url)) : null,
							h("div", { key: "wait", className: "odp-note" }, t("login.waiting")),
							h("div", { key: "buttons", className: "odp-row" }, [
								loginState.url ? h("button", {
									key: "open",
									type: "button",
									onClick: () => {
										try {
											window.open(loginState.url, "_blank", "noopener,noreferrer");
										} catch {
											// popup blocked: the link above stays available
										}
									}
								}, t("login.open")) : null,
								h("button", { key: "cancel", type: "button", onClick: cancelLogin }, t("login.cancel"))
							])
						])
						: null,
					loginState !== null && loginState.state === "error"
						? h("div", { key: "error", className: "odp-err" }, interpolate(t("login.failed"), { msg: String(loginState.error || "unknown error") }))
						: null,
					loginState !== null && (loginState.state === "expired" || loginState.state === "denied")
						? h("div", { key: "expired", className: "odp-err" }, interpolate(t("login.expired"), { msg: String(loginState.error || loginState.state) }))
						: null,
					loginState === null || loginState.state !== "pending"
						? h("div", { key: "buttons2", className: "odp-row" }, [
							h("button", { key: "start", type: "button", className: "primary", disabled: busy !== "", onClick: startLogin }, busy === "login" ? t("login.waiting") : signedIn ? t("login.restart") : t("login.start")),
							signedIn ? h("span", { key: "who", className: "odp-ok", style: { alignSelf: "center" } }, interpolate(t("login.configured"), { email: loginEmailText })) : null
						])
						: null,
					loginState !== null && loginState.state === "approved"
						? h("div", { key: "ok", className: "odp-ok" }, interpolate(t("login.approved"), { email: loginEmailText }))
						: null
				]),

				// ── models ──
				h("div", { key: "models", className: "odp-section" }, [
					h("h3", { key: "h" }, t("section.models")),
					h("div", { key: "count", className: "odp-note" }, interpolate(t("models.count"), {
						picked: picked === null ? "—" : picked.size,
						total: candidates.length
					})),
					candidates.length === 0
						? h("div", { key: "none", className: "odp-note" }, t("models.none"))
						: h("div", { key: "picker" }, [
							h("div", { key: "toolbar", className: "odp-row" }, [
								h("div", { key: "search", className: "odp-field" }, h("input", {
									type: "search",
									value: query,
									placeholder: t("models.search"),
									onChange: (event) => setQuery(event.target.value)
								})),
								h("button", { key: "all", type: "button", onClick: () => setPicked(new Set(candidates.map((row) => row.id))) }, t("btn.all")),
								h("button", { key: "clear", type: "button", onClick: () => setPicked(new Set()) }, t("btn.clear")),
								h("button", { key: "apply", type: "button", className: "primary", disabled: busy !== "" || picked === null, onClick: applyPicked }, t("btn.apply"))
							]),
							h("div", { key: "list", className: "odp-models" }, filtered.map((row) => h("div", { key: row.id, className: "odp-model" }, [
								h("input", {
									key: "check",
									type: "checkbox",
									checked: picked !== null && picked.has(row.id),
									onChange: () => toggle(row.id)
								}),
								h("div", { key: "text" }, [
									h("div", { key: "name", className: "odp-model-name" }, row.name ?? row.id),
									h("div", { key: "id", className: "odp-model-id" }, [
										row.id,
										row.api !== undefined ? " · " + protocolLabel(t, row.api) : ""
									].join(""))
								]),
								h("div", { key: "tags", className: "odp-tags" }, tagsOf(row).map((tag) => h("span", { key: tag, className: "odp-tag" }, tag)))
							]))),
							info !== null && Array.isArray(info.media) && info.media.length > 0
								? h("div", { key: "media", className: "odp-note" }, interpolate(t("models.media"), { n: info.media.length }))
								: null
						])
				]),

				// ── usage ──
				h("div", { key: "usage", className: "odp-section" }, [
					h("h3", { key: "h" }, t("section.usage")),
					h("div", { key: "row", className: "odp-row" }, [
						h("label", { key: "show", style: { display: "flex", gap: "6px", alignItems: "center" } }, [
							h("input", { key: "c", type: "checkbox", checked: showUsage, onChange: (event) => setShowUsage(event.target.checked) }),
							h("span", { key: "s" }, t("usage.show"))
						]),
						!signedIn ? h("span", { key: "who", className: "odp-note" }, t("usage.accountSignInFirst")) : null
					]),
					h("div", { key: "usage-actions", className: "odp-row" }, [
						h("button", { key: "save", type: "button", disabled: busy !== "", onClick: save }, t("btn.save")),
						h("button", { key: "refresh", type: "button", disabled: busy !== "", onClick: refreshUsage }, t("btn.refreshUsage"))
					]),
					usageBlock()
				])
			]);
		}

		// ── sidebar footer usage widget ───────────────────────────────────
		// Registered in `sidebar.footer.action` (the same slot the Command Code
		// and OpenCode GO plugins use): a compact usage block at the bottom of
		// the left sidebar. Wide mode shows one bar per quota window when a
		// quota source answered, plus the plugin's own 30-day ledger line; the
		// collapsed rail shows a single badge. Data comes from the host's
		// same-origin `/dsh-opendesign-plus/usage` proxy, so no API key or
		// console session ever reaches the browser.
		function fmtCompact(value) {
			if (typeof value !== "number" || !Number.isFinite(value)) return "0";
			if (value >= 1e9) return (value / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
			if (value >= 1e6) return (value / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
			if (value >= 1e3) return (value / 1e3).toFixed(1).replace(/\.0$/, "") + "k";
			return String(Math.round(value));
		}

		/** Compact countdown: "12h 5m", "3d 2h", "8m". */
		function fmtDuration(ms) {
			const minutes = Math.max(1, Math.ceil(ms / 60000));
			const days = Math.floor(minutes / 1440);
			const hours = Math.floor((minutes % 1440) / 60);
			const mins = minutes % 60;
			if (days > 0) return hours > 0 ? days + "d " + hours + "h" : days + "d";
			if (hours > 0) return mins > 0 ? hours + "h " + mins + "m" : hours + "h";
			return mins + "m";
		}

		function sidebarCss() {
			// Mirrors the OpenCode GO / Command Code sidebar widgets: same padding,
			// 12px head, 11px label line, 5px track, 10px countdown, host theme tokens.
			return [
				".odsw-widget{box-sizing:border-box;width:100%;min-width:0;padding:6px 6px 4px;display:flex;flex-direction:column;gap:4px;border-top:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}",
				".odsw-widget:hover{background:var(--dsw-alias-interactive-bg-hover)}",
				".odsw-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:600;line-height:18px;min-width:0}",
				".odsw-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-weight:600}",
				".odsw-refresh{flex:none;cursor:pointer;border:none;background:none;padding:0;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:18px}",
				".odsw-refresh:hover:not(:disabled){color:var(--dsw-alias-label-primary)}",
				".odsw-refresh:disabled{opacity:.45;cursor:default}",
				".odsw-row{display:flex;flex-direction:column;gap:3px;min-width:0}",
				".odsw-row-label{display:flex;justify-content:space-between;gap:8px;font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary);min-width:0}",
				".odsw-row-label span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
				".odsw-row-label b{flex:none;font-weight:500;color:var(--dsw-alias-label-primary)}",
				".odsw-barline{display:flex;align-items:center;gap:6px;min-width:0}",
				".odsw-track{flex:1 1 auto;min-width:0;box-sizing:border-box;height:5px;border-radius:3px;background:var(--dsw-alias-border-l2);overflow:hidden}",
				".odsw-fill{display:block;height:100%;border-radius:3px;background:var(--dsw-alias-state-success-primary);transition:width .4s ease}",
				".odsw-fill.warn{background:var(--dsw-alias-state-warning-primary,#c98a00)}",
				".odsw-fill.crit{background:var(--dsw-alias-state-error-primary)}",
				".odsw-when{flex:none;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:10px;line-height:14px}",
				".odsw-err{color:var(--dsw-alias-state-error-primary);font-size:11px;line-height:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
				".odsw-note{color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
				".odsw-ok{color:var(--dsw-alias-state-success-primary);font-size:10px;line-height:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
				".odsw-rail{box-sizing:border-box;width:36px;height:36px;display:flex;align-items:center;justify-content:center;border-radius:8px;font-size:10px;font-weight:700;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover);font-variant-numeric:tabular-nums;cursor:default}",
				".odsw-rail.warn{color:var(--dsw-alias-state-warning-primary,#c98a00)}",
				".odsw-rail.crit{color:var(--dsw-alias-state-error-primary)}",
				".odsw-resets{display:flex;flex-direction:column;gap:3px;margin-top:2px;padding-top:5px;border-top:1px solid var(--dsw-alias-border-l2);min-width:0}",
				".odsw-resets-line{display:flex;justify-content:space-between;gap:8px;font-size:11px;line-height:15px;min-width:0}",
				".odsw-resets-label{color:var(--dsw-alias-label-secondary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
				".odsw-resets-count{flex:none;font-weight:500;color:var(--dsw-alias-label-primary)}",
				".odsw-resets-meta{display:flex;align-items:center;gap:6px;min-width:0}",
				".odsw-resets-expiry{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:10px;line-height:14px}",
				".odsw-resets-use{flex:none;cursor:pointer;border:none;background:none;padding:0;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:18px}",
				".odsw-resets-use:hover:not(:disabled){color:var(--dsw-alias-label-primary)}",
				".odsw-resets-use:disabled{opacity:.45;cursor:default}",
				".odsw-resets-confirm-btn{flex:none;box-sizing:border-box;height:24px;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:none;padding:0 10px;color:var(--dsw-alias-label-primary);font:inherit;font-size:11px;line-height:20px}",
				".odsw-resets-confirm-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}",
				".odsw-resets-confirm-btn:disabled{opacity:.45;cursor:default}",
				".odsw-resets-cancel{cursor:pointer;border:none;background:none;padding:0;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:18px}",
				".odsw-resets-cancel:hover:not(:disabled){color:var(--dsw-alias-label-primary)}",
				".odsw-resets-confirm{display:flex;flex-direction:column;gap:4px;color:var(--dsw-alias-label-secondary);font-size:10px;line-height:14px}",
				".odsw-resets-buttons{display:flex;align-items:center;gap:8px}"
			].join("\n");
		}

		/** Compact calendar label for a card expiry: "12/20". */
		function fmtShortDate(ms) {
			if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
			const date = new Date(ms);
			return (date.getMonth() + 1) + "/" + date.getDate();
		}

		function SidebarUsage(props) {
			const t = (props && props.t) || ((key) => key);
			const [data, setData] = react.useState(null);
			const [error, setError] = react.useState(null);
			const [loading, setLoading] = react.useState(false);
			const [stamp, setStamp] = react.useState(0);
			// A manual refresh must skip the host's 60-second quota cache, otherwise
			// the button looks like a no-op right after a poll. Consumed by the next
			// fetch.
			const forceRef = react.useRef(false);
			const seqRef = react.useRef(0);
			// reset cards: list (count + nearest expiry), inline confirm, busy/result
			const [cards, setCards] = react.useState(null);
			const [confirmReset, setConfirmReset] = react.useState(false);
			const [resetting, setResetting] = react.useState(false);
			const [resetNote, setResetNote] = react.useState(null);

			react.useEffect(() => {
				let alive = true;
				const load = async (force) => {
					const seq = ++seqRef.current;
					setLoading(true);
					try {
						const [res, cardsRes] = await Promise.all([
							fetch(API.usage + (force ? "?force=1" : ""), { cache: "no-store" }),
							fetch(API.resetCards, { cache: "no-store" })
						]);
						const json = await res.json().catch(() => null);
						const cardsJson = await cardsRes.json().catch(() => null);
						// A slower earlier response must not overwrite a newer one.
						if (!alive || seq !== seqRef.current) return;
						if (cardsJson !== null) setCards(cardsJson);
						if (!res.ok || json === null || json.ok !== true) {
							// Keep the last good numbers on screen: a failed refresh should
							// not blank a widget that still shows real usage, so the error
							// is reported above the stale rows.
							setError(String((json && json.error) || "HTTP " + res.status));
						} else {
							setData(json);
							setError(null);
						}
					} catch (e) {
						if (!alive || seq !== seqRef.current) return;
						setError(String((e && e.message) || e));
					} finally {
						if (alive && seq === seqRef.current) setLoading(false);
					}
				};
				const force = forceRef.current;
				forceRef.current = false;
				void load(force);
				const timer = setInterval(() => { void load(false); }, 60000);
				return () => {
					alive = false;
					clearInterval(timer);
				};
			}, [stamp]);

			const local = data !== null && data.local !== null && typeof data.local === "object" ? data.local : null;
			const quota = data !== null && data.quota !== null && typeof data.quota === "object" ? data.quota : null;
			const windows = quota !== null && quota.ok === true && Array.isArray(quota.windows) ? [...quota.windows] : [];
			windows.sort((left, right) => (left.durationSeconds ?? 0) - (right.durationSeconds ?? 0));
			const tokens = local !== null && local.tokens !== null && typeof local.tokens === "object"
				? local.tokens
				: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
			const calls = local !== null && typeof local.calls === "number" ? local.calls : 0;
			const totalTokens = typeof tokens.total === "number" ? tokens.total : 0;
			const errorText = error === null ? null : interpolate(t("sw.failed"), { msg: error });

			// Collapsed rail: one badge instead of a block of text.
			if (!props || props.wide !== true) {
				let badge = "OD";
				let tip = t("sw.rail");
				let cls = "odsw-rail";
				if (windows.length > 0) {
					const worst = windows.reduce((min, window) => Math.min(min, Number(window.percent) || 0), 100);
					badge = Math.round(worst) + "%";
					tip += " · " + windows.map((window) => (window.label || window.id) + " " + interpolate(t("sw.remaining"), { pct: Math.round(Number(window.percent) || 0) })).join(" · ");
					if (worst <= 5) cls += " crit";
					else if (worst <= 25) cls += " warn";
				}
				return h("div", { className: cls, title: tip, "aria-label": tip }, badge);
			}

			const rows = [];
			for (const window of windows) {
				const pct = Math.max(0, Math.min(100, Number(window.percent) || 0));
				const fill = pct <= 5 ? "odsw-fill crit" : pct <= 25 ? "odsw-fill warn" : "odsw-fill";
				rows.push(h("div", { key: "w-" + window.id, className: "odsw-row" }, [
					h("div", { key: "label", className: "odsw-row-label" }, [
						h("span", { key: "name" }, window.label || window.id),
						h("b", { key: "pct", title: interpolate(t("sw.remaining"), { pct: Math.round(pct) }) }, Math.round(pct) + "%")
					]),
					h("div", { key: "barline", className: "odsw-barline" }, [
						h("div", { key: "track", className: "odsw-track" }, h("span", { className: fill, style: { width: pct + "%" } })),
						typeof window.resetAt === "number" && window.resetAt > 0
							? h("span", { key: "when", className: "odsw-when" }, interpolate(t("sw.resets"), { time: fmtDuration(window.resetAt - Date.now()) }))
							: null
					])
				]));
			}

			// Spend the earliest-expiring card. The host owns idempotency (a pending
			// operation id is persisted before the request); this only asks once per
			// click and shows what the control plane confirmed.
			const useResetCard = async () => {
				setResetting(true);
				setResetNote(null);
				const { json } = await requestJson(API.resetUse, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}"
				});
				setResetting(false);
				if (!json || json.ok !== true) {
					setResetNote({ kind: "err", text: interpolate(t("sw.resetFailed"), { msg: String((json && json.error) || "unknown error") }) });
					return;
				}
				setConfirmReset(false);
				const cleared = Array.isArray(json.cleared) && json.cleared.length > 0
					? interpolate(t("sw.resetCleared"), { names: json.cleared.join(" / ") })
					: "";
				setResetNote({ kind: "ok", text: interpolate(t("sw.resetUsed"), { cleared }) });
				// refresh both the windows (they should now be full) and the card list
				forceRef.current = true;
				setStamp((value) => value + 1);
			};

			const localTitle = local !== null && local.tokens !== undefined
				? interpolate(t("sw.tokensDetail"), {
					input: fmtNumber(tokens.input),
					output: fmtNumber(tokens.output),
					cacheRead: fmtNumber(tokens.cacheRead),
					cacheWrite: fmtNumber(tokens.cacheWrite)
				})
				: undefined;

			return h("div", { className: "odsw-widget" }, [
				h("style", { key: "css" }, sidebarCss()),
				h("div", { key: "head", className: "odsw-head" }, [
					h("b", { key: "title", className: "odsw-title" }, t("sw.title")),
					h("button", {
						key: "refresh",
						type: "button",
						className: "odsw-refresh",
						title: t("sw.refresh"),
						"aria-label": t("sw.refresh"),
						"aria-busy": loading,
						disabled: loading,
						onClick: () => {
							forceRef.current = true;
							setStamp((value) => value + 1);
						}
					}, t("sw.refresh"))
				]),
				errorText === null ? null : h("div", { key: "error", className: "odsw-err", title: errorText }, errorText),
				rows,
				quota !== null && quota.ok !== true && quota.error
					? h("div", { key: "quota-err", className: "odsw-err", title: String(quota.error) }, interpolate(t("sw.quotaFailed"), { msg: String(quota.error) }))
					: null,
				data === null && error === null ? h("div", { key: "loading", className: "odsw-note" }, t("sw.loading")) : null,
				// ── reset cards ──
				(() => {
					if (cards === null) return null;
					if (cards.ok !== true) {
						return h("div", { key: "resets", className: "odsw-resets" }, [
							h("div", { key: "line", className: "odsw-resets-line" }, [
								h("span", { key: "label", className: "odsw-resets-label" }, t("sw.resetLabel")),
								h("span", { key: "err", className: "odsw-err", title: String(cards.error || "") }, interpolate(t("sw.resetCardsFailed"), { msg: String(cards.error || "unknown error") }))
							])
						]);
					}
					const count = typeof cards.count === "number" ? cards.count : 0;
					const first = cards.firstExpiring;
					const expiry = first && typeof first.expiresAt === "number" ? fmtShortDate(first.expiresAt) : "";
					const children = [
						h("div", { key: "line", className: "odsw-resets-line" }, [
							h("span", { key: "label", className: "odsw-resets-label" }, t("sw.resetLabel")),
							h("b", { key: "count", className: "odsw-resets-count" }, interpolate(t("sw.resetCount"), { count }))
						]),
						h("div", { key: "meta", className: "odsw-resets-meta" }, [
							h("span", { key: "expiry", className: "odsw-resets-expiry" }, count > 0
								? interpolate(t("sw.resetExpiry"), { date: expiry || "—" })
								: t("sw.resetNone")),
							count > 0
								? h("button", {
									key: "use",
									type: "button",
									className: "odsw-resets-use",
									disabled: resetting,
									onClick: () => setConfirmReset(true)
								}, resetting ? t("sw.resetWorking") : t("sw.resetUse"))
								: null
						])
					];
					if (confirmReset && count > 0) {
						children.push(h("div", { key: "confirm", className: "odsw-resets-confirm" }, [
							h("div", { key: "text" }, interpolate(t("sw.resetConfirm"), { count, date: expiry || "—" })),
							h("div", { key: "buttons", className: "odsw-resets-buttons" }, [
								h("button", { key: "ok", type: "button", className: "odsw-resets-confirm-btn", disabled: resetting, onClick: useResetCard }, resetting ? t("sw.resetWorking") : t("sw.resetConfirmUse")),
								h("button", { key: "cancel", type: "button", className: "odsw-resets-cancel", disabled: resetting, onClick: () => setConfirmReset(false) }, t("sw.resetCancel"))
							])
						]));
					}
					if (resetNote !== null) {
						children.push(h("div", { key: "note", className: resetNote.kind === "ok" ? "odsw-ok" : "odsw-err", title: resetNote.text }, resetNote.text));
					}
					return h("div", { key: "resets", className: "odsw-resets" }, children);
				})()
			]);
		}

		// ── cordis plugin entry ──
		// `locale` is injected so the card follows the harness language.
		//
		// DSH <= 0.1.6 renders plugin-owned configuration through
		// `settings.plugin.item`. DSH >= 0.1.7 moved bundle configuration to
		// `plugins.bundle.config`: the old slot remains harmlessly pending on a
		// current client, while the new slot is absent on an older client. Keep
		// both registrations so upgrading DSH never turns the card into a
		// read-only provider list again.
		const inject = ["slots", "locale"];

		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-opendesign-plus: dictionaries");
			const t = ctx.locale.bind(NS);
			const render = (props) => Card({ ...(props || {}), t: typeof props?.t === "function" ? props.t : t });
			ctx.effect(() => {
				ctx.slots.inject("settings.plugin.item", () => ctx.slots.register({
					name: "settings.plugin.item",
					key: "dsh-opendesign-plus"
				}, render));
			}, "dsh-opendesign-plus: legacy plugin card registration");
			ctx.effect(() => {
				ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
					name: "plugins.bundle.config",
					key: "dsh-opendesign-plus",
					locale: NS
				}, render));
			}, "dsh-opendesign-plus: bundle configuration registration");
			ctx.effect(() => {
				ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
					name: "sidebar.footer.action",
					id: "dsh-opendesign-plus",
					order: 1,
					label: "OpenDesign",
					locale: NS
				}, SidebarUsage));
			}, "dsh-opendesign-plus: sidebar usage widget");
		}

		exports.apply = apply;
		exports.inject = inject;
		// exposed so tests can resolve the same strings the card renders
		exports.dictionaries = { zh, en };
		return module.exports;
	}
});
