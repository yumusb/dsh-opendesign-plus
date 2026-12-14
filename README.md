# dsh-opendesign-plus

English | [中文](README.zh.md)

An OpenDesign (Go subscription) provider for DSH with a **live model catalog** and exactly **one credential mechanism: OpenDesign account sign-in** — the same device authorization as `vela login` and magpie's `@magpie-community/opencode-opendesign-auth` plugin. Manual API-key entry, console session cookies and the local `vela` CLI have been removed.

> Unofficial community plugin. Not affiliated with or supported by OpenDesign.

## Live catalog and three wires

- `GET https://amr-link.open-design.ai/v1/models` (with the runtime key from sign-in) is authoritative for which models exist, their context/output limits, input modalities and reasoning flag; `pricing/plans.json` adds display names and plan availability.
- One base URL answers Chat Completions (default, full `reasoning_content`), Responses (rewritten summary only) and Anthropic Messages (`thinking_delta` full chain of thought). Each enabled model records its wire; `defaultApi` covers entries that record none.
- Route key `opendesign-plus`, shown as **OpenDesign Plus**; never writes into `llm-pi-ai`.

## Account sign-in (the only credential mechanism)

**Sign in to OpenDesign** in the card's Connection section:

1. `POST https://amr-api.open-design.ai/api/v1/cli/device-authorizations` with `{ cliVersion: "0.1.4", host: <os hostname>, profile: "prod" }` → `deviceId`, `deviceSecret`, `userCode`, `activationUrl`, `expiresAt`, `pollIntervalSeconds`.
2. The browser opens the activation page (`open-design.ai/cloud/cli/activate?...`); approving approves this CLI sign-in.
3. The host polls `POST /api/v1/cli/device-authorizations/<deviceId>/token` with `{ deviceSecret }` until approved, then receives `controlKey` (`vela_ctrl_…`, control plane) and `runtimeKey` (model gateway), plus the account e-mail/id. Neither key expires; there is no refresh.

On approval the host stores the control key as `OPENDESIGN_CONTROL_KEY`, the runtime key under `apiKeyEnv` (default `OPENDESIGN_RUNTIME_KEY`, the only inference key the adapter reads), reads `GET /api/v1/workspaces/current` into `workspaceId` and records `accountEmail`. Keys and deviceSecret stay in the host; the browser only sees the user code, activation URL and state. Cancelling or expiry clears the pending authorization.

## Usage and quota

- **Subscription quota** comes only from the control plane with the signed-in account's control key (`Authorization: Bearer <controlKey>`): `GET /api/v1/workspaces/<id>/billing/preflight` (`codingPlan.windows[]`, credits as strings, nullable `resetsAt`) and `GET /api/v1/billing/summary` (plan name, renewal, wallet). No console cookie, no vela channel.
- **Local ledger**: every call through this plugin is one JSON Lines record in `<DSH_HOME>/dsh-opendesign-plus/usage.jsonl` (model and token counts), covering only what this plugin sent.
- **Bottom-left sidebar** (`sidebar.footer.action`): expanded shows one row per quota window (remaining percent, bar, reset countdown) plus the plugin's 30-day ledger line; the collapsed rail shows a single badge (worst remaining percent, or tokens / `OD` when there is no reading). Polls every minute; Refresh skips the host's 60-second cache; a failed read keeps the last good numbers and shows the reason.
- The card's Usage section shows the same data. `showUsage=false` hides **only the usage block on the settings card**; the bottom-left sidebar widget keeps showing the account quota and reset cards independently.

### Reset cards

Below the quota windows the sidebar block shows a **Reset cards** row: the number of spendable cards, the nearest expiry (MM/DD), and a **Use** button. Clicking Use opens an inline confirmation (spend 1 card to clear the current 5-hour / 7-day windows; irreversible). The host then calls the control plane:

- `GET /api/v1/reset-cards?limit=100&tab=available` — list spendable cards (used/expired/revoked ones are filtered out)
- `POST /api/v1/reset-cards/<earliest-expiring id>/use` with `{ operationId, workspaceId }`
- `GET /api/v1/reset-operations/<operationId>` to settle an answer that never arrived

Before a spend the host records `{ operationId, cardId, workspaceId }` in `<DSH_HOME>/dsh-opendesign-plus/reset-pending.json`. A retry only reads that same operation, and re-asks **the same operation id and same card** only when the control plane answers 404 (it never heard of it). Used → record cleared; unknown → the card reports "outcome not confirmed; click again checks the same operation", never a new card. A final refusal (400/401/402/403/404/409/422) or a terminal failure clears the record and shows why.

## Configuration

Namespace `dsh-opendesign-plus` (Settings → Plugins → OpenDesign Plus, or `~/.dsh/settings.yaml`). Day to day only the sign-in button is needed:

| field | default | purpose |
|---|---|---|
| `providerRoute` | `opendesign-plus` | picker route key |
| `baseURL` | `https://amr-link.open-design.ai/v1` | inference gateway base |
| `apiKeyEnv` | `OPENDESIGN_RUNTIME_KEY` | credential name holding the runtime key from sign-in; not a manual input |
| `defaultApi` | `openai-completions` | wire for entries that record none |
| `showUsage` | `true` | show usage and quota |
| `accountEmail` / `workspaceId` | written by sign-in | account e-mail (display only) and active workspace |
| `modelSource` | `catalog` | `catalog` serves every candidate; `selected` serves only `models` |
| `retries` / `timeoutMs` / `streamTimeoutMs` | `3` / `15000` / `300000` | retries, metadata timeout, per-call timeout |
| `defaultContextWindow` / `defaultMaxTokens` | `1048576` / `32768` | fallback window and per-request output cap |
| `models` | `[]` | enabled entries written by the card (id, name, capacities, modalities, efforts, protocol) |

The control key is always stored as `OPENDESIGN_CONTROL_KEY`.

## Install and use

DSH desktop `0.1.0-rc.8` through `0.3.x`. Add the local directory or package `dsh-opendesign-plus` in the plugin manager (non-desktop profile: `dsh plugin --profile web add /path/to/dsh-opendesign-plus`). Open the plugin card → **Sign in to OpenDesign** → approve in the browser → wait for "signed in" → **Fetch / refresh models** → tick models and **Apply selected**. OpenDesign Plus models then appear in the picker and the account's quota windows appear bottom-left.

## Limitations

- Chat route only: image/video/audio models in the catalog are reported but not served as chat models.
- No sign-in means no inference key and no quota reading; manual keys, cookies and vela are no longer accepted.
- The local ledger counts tokens, not money.
- Images are forwarded only to models declaring the `image` modality; request images are scaled to a 2048 long edge / 2 MiB target and capped at 20 MiB encoded per request.
- Credits are shared within a workspace: more keys are not more quota.

## Verification

- 45 unit tests (`node --test`): catalog normalization/merge, config schema, protocol selection and error classification, ledger aggregation, workspace/device-sign-in/control-key quota parsing, reset-card listing/spend/settle and the pending record, a stubbed Cordis mount, and client slot registration plus sidebar widget rendering states.
- Live: `startDeviceAuthorization()` against the real control plane returned a user code, activation URL, 900-second expiry and device secret; the first poll answered `pending`. Against the gateway: live model list, streaming/reasoning/tool calls on all three wires, and the ledger.
- Not verified here: a full human approval in the browser end to end; the card's visual rendering after the last reload (stubbed tests cover slots and widget states).

## License

MIT. See [LICENSE](LICENSE).
