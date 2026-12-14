// @ts-check
/**
 * Shared shape docs for the adapter's settings generation.
 * @module dsh-opendesign-plus/types
 */

/**
 * One configured model entry (settings `models[]`).
 * @typedef {object} ModelEntry
 * @property {string} id - exact gateway model id (`deepseek-v4.1-flash`).
 * @property {string} [name] - plain display name (no localized tags).
 * @property {number} [contextWindow] - max combined request+response tokens.
 * @property {number} [maxTokens] - output capability and per-request default cap.
 * @property {readonly string[]} [input] - accepted modalities ("text"/"image").
 * @property {boolean} [reasoning] - whether the model reasons.
 * @property {readonly string[]} [efforts] - selectable thinking levels.
 * @property {string} [offWire] - wire spelling of "off" when it is not absent.
 * @property {"openai-completions"|"anthropic-messages"|"openai-responses"} [api] - per-model wire protocol.
 */

/**
 * The resolved settings generation the adapter reads.
 * @typedef {object} ResolvedSettings
 * @property {string} providerRoute
 * @property {string} baseURL
 * @property {string} apiKeyEnv
 * @property {"openai-completions"|"openai-responses"|"anthropic-messages"} defaultApi -
 *   wire protocol for a model whose entry does not record one.
 * @property {boolean} showUsage - render the usage section on the plugin card.
 * @property {"local"|"vela"|"console"} usageSource - where quota numbers come from.
 * @property {string} sessionRef - credential ref holding a console session cookie.
 * @property {string} workspaceId - console workspace id ("" = discover via vela).
 * @property {string} velaPath - explicit path to the OpenDesign desktop `vela` CLI.
 * @property {"catalog"|"selected"} modelSource
 * @property {number} retries
 * @property {number} timeoutMs - per-attempt timeout for metadata/listing calls.
 * @property {number} streamTimeoutMs - per-request timeout for a CHAT call.
 * @property {number} defaultContextWindow
 * @property {number} defaultMaxTokens
 * @property {ModelEntry[]} models
 */

export {};
