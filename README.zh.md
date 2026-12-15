# dsh-opendesign-plus

> [!NOTE]
> **已迁移至 [`yumusb/dsh-plugins`](https://github.com/yumusb/dsh-plugins/tree/main/packages/opendesign-plus)** —— 后续开发与版本发布均在 Monorepo 的 `packages/opendesign-plus` 目录进行，npm 包名（`dsh-opendesign-plus`）保持不变。

[English](README.md) | 中文 · [![npm](https://img.shields.io/npm/v/dsh-opendesign-plus)](https://www.npmjs.com/package/dsh-opendesign-plus)

将 OpenDesign（Go 订阅）接入 DSH 作为独立 LLM 提供商：支持账号一键登录、实时读取网关模型目录、按模型选择调用协议，并在侧边栏查看额度和使用重置卡。

> 非官方社区插件，与 OpenDesign 官方无关。

<a href="https://404.do/opendesign">
  <img src="assets/banner-zh.svg" alt="OpenDesign 每月 $10 最高可用 $220 额度，通过我的链接订阅还额外送一张重置卡" width="100%" />
</a>

## 功能特性

- **独立路由**：注册为 `opendesign-plus`（显示名 **OpenDesign Plus**），不修改 `llm-pi-ai`。
- **账号一键登录**：通过浏览器完成设备授权登录，无需手工粘贴 API Key 或配置环境变量。
- **实时模型目录与多协议支持**：自动拉取网关模型列表与上下文/输出/模态能力；同一基址支持 Chat Completions（默认）、Responses 与 Anthropic Messages，可按模型分别指定协议。
- **用量、额度与重置卡**：在左下角侧边栏与插件卡片中实时展示订阅额度窗口，并支持一键消耗重置卡清空当前限额窗口。

## 安装方式

支持 DSH `0.1.0-rc.8` – `0.3.x`。

### 通过 npm 安装（推荐）

- **DSH 桌面端 / Web UI**：打开 **设置 → 插件 → 添加插件**，输入 npm 包名 `dsh-opendesign-plus` 安装。
- **DSH 命令行（CLI）**：

```bash
# 桌面端
dsh plugin --profile desktop add dsh-opendesign-plus

# Web 端
dsh plugin --profile web add dsh-opendesign-plus
```

- **npm CLI（自定义 DSH 项目）**：

```bash
npm install dsh-opendesign-plus
```

### 从 GitHub 安装

```bash
dsh plugin --profile desktop add github:yumusb/dsh-opendesign-plus
```

> 安装完成后请重启 DSH 使插件生效。

## 快速使用

1. 打开插件卡片，点击 **登录 OpenDesign 账号**，在浏览器授权页点击批准。
2. 等待卡片显示已登录后，点击 **读取/刷新模型列表**。
3. 勾选需要使用的模型，点击 **应用所选模型**。
4. 在模型选择器中选择 **OpenDesign Plus** 下的模型即可开始对话；左下角侧边栏会显示当前账号额度与重置卡。

## 常用配置

日常使用只需在插件卡片中登录并勾选模型即可，无需手动修改配置。如需微调，可在 **设置 → 插件 → OpenDesign Plus** 或 `~/.dsh/settings.yaml` 的 `dsh-opendesign-plus` 命名空间下调整：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `providerRoute` | `opendesign-plus` | 模型选择器中的路由键 |
| `defaultApi` | `openai-completions` | 未单独指定协议的模型默认使用的接口 |
| `modelSource` | `catalog` | `catalog` 提供全部候选模型；`selected` 仅保留已勾选模型 |
| `showUsage` | `true` | 控制插件设置卡片内是否显示用量区块（不影响侧边栏） |

## 注意事项

- 仅作为对话模型路由使用；目录中的生图、视频、音频模型不会出现在对话模型选择器中。
- 图片输入仅转发给声明支持 `image` 模态的模型，单张自动缩放至长边 2048px / 2 MiB，单次请求编码后上限 20 MiB。
- 订阅额度在同一工作空间内共享。

## 许可

MIT，见 [LICENSE](LICENSE)。
