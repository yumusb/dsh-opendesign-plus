# dsh-opendesign-plus

> [!NOTE]
> **Moved to [`yumusb/dsh-plugins`](https://github.com/yumusb/dsh-plugins/tree/main/packages/opendesign-plus)** — active development and releases now happen in the monorepo (`packages/opendesign-plus`). The npm package name (`dsh-opendesign-plus`) is unchanged.

English | [中文](README.zh.md) · [![npm](https://img.shields.io/npm/v/dsh-opendesign-plus)](https://www.npmjs.com/package/dsh-opendesign-plus)

A standalone OpenDesign (Go subscription) LLM provider for DSH with one-click browser sign-in, a live gateway model catalog, per-model wire protocols, and sidebar quota & reset-card tracking.

> Unofficial community plugin. Not affiliated with or endorsed by OpenDesign.

<a href="https://404.do/opendesign">
  <img src="assets/banner-en.svg" alt="OpenDesign: up to $220 in credits for $10/month, plus 1 bonus reset card via my referral link" width="100%" />
</a>

## Features

- **Standalone route**: Registers `opendesign-plus` (**OpenDesign Plus**) without modifying `llm-pi-ai`.
- **One-click account sign-in**: Authenticates via OpenDesign browser authorization — no manual API keys or env vars required.
- **Live catalog & three wire protocols**: Fetches models, context limits, and modalities directly from the gateway; supports Chat Completions (default), Responses, and Anthropic Messages per model.
- **Quota & reset cards**: Displays subscription quota windows in the bottom-left sidebar and plugin card, with one-click reset card redemption.

## Installation

Requires DSH `0.1.0-rc.8` – `0.3.x`.

### Install from npm (recommended)

- **DSH Desktop / Web UI**: Open **Settings → Plugins → Add plugin** and enter the npm package name `dsh-opendesign-plus`.
- **DSH CLI**:

```bash
# Desktop
dsh plugin --profile desktop add dsh-opendesign-plus

# Web
dsh plugin --profile web add dsh-opendesign-plus
```

- **npm CLI (custom DSH setups)**:

```bash
npm install dsh-opendesign-plus
```

### Install from GitHub

```bash
dsh plugin --profile desktop add github:yumusb/dsh-opendesign-plus
```

> Restart DSH after installation for the plugin to take effect.

## Quick Start

1. Open the plugin card, click **Sign in to OpenDesign**, and approve the request in your browser.
2. Once signed in, click **Fetch / refresh models**.
3. Tick the models you want and click **Apply selected**.
4. Pick models under **OpenDesign Plus** in the model selector; your account quota windows and reset cards appear in the bottom-left sidebar.

## Configuration

Day-to-day usage only requires signing in and selecting models. If needed, you can adjust options in **Settings → Plugins → OpenDesign Plus** or under the `dsh-opendesign-plus` namespace in `~/.dsh/settings.yaml`:

| Field | Default | Purpose |
|---|---|---|
| `providerRoute` | `opendesign-plus` | Route key in the model picker |
| `defaultApi` | `openai-completions` | Default wire protocol for models without an explicit override |
| `modelSource` | `catalog` | `catalog` exposes all supported models; `selected` exposes only ticked models |
| `showUsage` | `true` | Show or hide the usage section inside the plugin settings card (sidebar stays active) |

## Notes

- Chat route only: image, video, and audio models in the catalog are excluded from the chat picker.
- Images are forwarded only to models declaring `image` input support, scaled to 2048px long edge / 2 MiB per image and capped at 20 MiB encoded per request.
- Quota credits are shared across your workspace.

## License

MIT. See [LICENSE](LICENSE).
