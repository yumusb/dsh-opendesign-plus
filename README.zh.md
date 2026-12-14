# dsh-opendesign-plus

[English](README.md) | 中文

把 OpenDesign（Go 订阅）接成 DSH 的独立 LLM 路由：模型列表实时读网关，凭据**只有一种来源——OpenDesign 账号登录**（与 `vela login` 及 magpie 的 `@magpie-community/opencode-opendesign-auth` 相同的设备授权）。不再支持手工粘贴 API Key、控制台会话 cookie 或本机 `vela` CLI。

> 非官方社区插件，与 OpenDesign 官方无关。

## 实时模型目录与三条协议

- `GET https://amr-link.open-design.ai/v1/models`（需登录得到的 runtime key）决定有哪些模型、上下文、输出上限、输入模态、是否推理；`pricing/plans.json` 补充显示名与套餐可用性。
- 同一基址支持三条线：Chat Completions（默认，返回完整 `reasoning_content`）、Responses（只有改写后的思考摘要）、Anthropic Messages（`thinking_delta` 完整思维链）。每个启用模型在设置里记录自己的协议，条目没记时用 `defaultApi`。
- 路由键 `opendesign-plus`，显示名 **OpenDesign Plus**，不写 `llm-pi-ai`。

## 账号登录（唯一的凭据机制）

卡片「连接」区的 **登录 OpenDesign 账号**：

1. `POST https://amr-api.open-design.ai/api/v1/cli/device-authorizations`，body `{ cliVersion: "0.1.4", host: <系统主机名>, profile: "prod" }` → 返回 `deviceId`、`deviceSecret`、`userCode`、`activationUrl`、`expiresAt`、`pollIntervalSeconds`。
2. 浏览器打开授权页（`open-design.ai/cloud/cli/activate?...`）并批准。
3. 宿主轮询 `POST /api/v1/cli/device-authorizations/<deviceId>/token`（body `{ deviceSecret }`），批准后拿到 `controlKey`（`vela_ctrl_…`，控制面）和 `runtimeKey`（模型网关）及账号邮箱/id。两把 key 都不过期，没有 refresh。

批准后宿主把 control key 存为 `OPENDESIGN_CONTROL_KEY`，runtime key 存进 `apiKeyEnv`（默认 `OPENDESIGN_RUNTIME_KEY`，**推理只用这把登录得到的 key**），读 `GET /api/v1/workspaces/current` 取得活跃工作区存为 `workspaceId`，记录 `accountEmail`。两把 key 与 deviceSecret 只留在宿主，浏览器只看到用户代码、授权链接和状态；取消或过期清除待批准状态。

## 用量与额度

- **订阅额度**：只用登录得到的 control key（`Authorization: Bearer <controlKey>`）读控制面：`GET /api/v1/workspaces/<id>/billing/preflight` 的 `codingPlan.windows[]`（`usedCredits`/`remainingCredits`/`limitCredits` 为字符串、`resetsAt` 可空）以及 `GET /api/v1/billing/summary`（套餐名、续费期、钱包）。没有控制台 cookie、没有 vela 通道。
- **本地账本**：经本插件完成的调用按行记在 `<DSH_HOME>/dsh-opendesign-plus/usage.jsonl`（模型与 token 数），只统计本插件发出的请求。
- **侧边栏左下角**（`sidebar.footer.action` 槽位）：展开时每个额度窗口一行（剩余百分比、进度条、重置倒计时），下面跟本插件近 30 天账本汇总；折叠时显示单枚角标（最差窗口剩余百分比，未登录/无额度时显示 token 数或 `OD`）。每分钟自动刷新，手动「刷新」跳过宿主 60 秒缓存；读取失败保留上次有效数字并显示原因。
- 卡片「用量与额度」区展示同样数据；`showUsage=false` **只隐藏设置卡片里的用量区块**，左下角侧边栏用量组件仍然独立显示账号额度和重置卡。

## 配置

命名空间 `dsh-opendesign-plus`（设置 → 插件 → OpenDesign Plus，或 `~/.dsh/settings.yaml`）。日常只需点登录按钮：

| 字段 | 默认值 | 用途 |
|---|---|---|
| `providerRoute` | `opendesign-plus` | 选择器里的路由键 |
| `baseURL` | `https://amr-link.open-design.ai/v1` | 推理网关基址 |
| `apiKeyEnv` | `OPENDESIGN_RUNTIME_KEY` | 存放登录返回的 runtime key 的凭据名，不可手工填写 |
| `defaultApi` | `openai-completions` | 未记录协议的模型走哪条线 |
| `showUsage` | `true` | 显示用量与额度 |
| `accountEmail` / `workspaceId` | 登录写入 | 账号邮箱（仅显示）与活跃工作区 |
| `modelSource` | `catalog` | `catalog` 全部候选；`selected` 仅启用列表 |
| `retries` / `timeoutMs` / `streamTimeoutMs` | `3` / `15000` / `300000` | 重试、元数据超时、单次调用超时 |
| `defaultContextWindow` / `defaultMaxTokens` | `1048576` / `32768` | 兜底窗口与每次请求输出上限 |
| `models` | `[]` | 启用模型条目（卡片写入：id、名字、容量、模态、思考档、协议） |

控制面凭据固定存为 `OPENDESIGN_CONTROL_KEY`。

## 安装与使用

需要 DSH 桌面端 `0.1.0-rc.8` 到 `0.3.x`。在插件管理里添加本地目录或包名 `dsh-opendesign-plus`（非桌面 profile：`dsh plugin --profile web add /path/to/dsh-opendesign-plus`）。打开插件卡片 → **登录 OpenDesign 账号** → 在浏览器授权页批准 → 等卡片显示已登录 → 「读取/刷新模型列表」→ 勾选模型并「应用所选模型」。之后模型选择器里就会出现 OpenDesign Plus 的模型，左下角显示账号的额度窗口。

## 限制

- 只做对话路由：目录里的生图/视频/音频模型只做报告，不作为对话模型出现。
- 没有登录就没有推理 key 和额度读数；插件不再接受手工 key、cookie 或 vela。
- 本地账本不是账单：只数 token，不换算金额。
- 只给网关声明了 `image` 模态的模型转发图片；请求图片按 2048 长边 / 2 MiB 缩放，每请求编码后上限 20 MiB。
- 同一账号的额度在工作空间内共享，多把 key 不等于多份额度。

## 验证情况

- 38 个单元测试（`node --test`）：目录归一化与合并、配置 schema、协议选择与错误分类、账本聚合、工作区/设备登录/control key 额度解析、桩 Cordis 挂载冒烟测试，以及客户端槽位注册和侧边栏组件各状态渲染。
- 对真实控制面探测过 `startDeviceAuthorization()`（返回 userCode、授权链接、900 秒有效期、deviceSecret）和首次轮询 `pending`；对网关实测过模型列表、三条协议的流式/思考/工具调用与账本。
- 未实测：浏览器里完成一次真人批准后的完整闭环（在卡片点登录并在授权页批准即可验证）；挂载和浏览器端渲染用的是桩测试，卡片视觉未在真机截图确认。

## 许可

MIT，见 [LICENSE](LICENSE)。
