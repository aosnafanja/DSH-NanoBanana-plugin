#!/usr/bin/env node
/**
 * Nano Banana as a stdio MCP server, for Claude Code, Codex, and any other
 * MCP client. Exposes the same two tools as the DeepSeek Harness plugin:
 * `nano_banana` (generate or edit an image, up to 14 references) and
 * `nano_banana_models` (list the image models the key reaches).
 *
 * Zero dependencies: newline-delimited JSON-RPC 2.0 over stdin/stdout, as the
 * MCP stdio transport specifies. Diagnostics go to stderr only.
 *
 * Configuration comes from the environment:
 * - GEMINI_API_KEY (required) — Google AI Studio key; the name can be changed
 *   with NANO_BANANA_API_KEY_ENV.
 * - NANO_BANANA_WORKSPACE — directory images are written into and relative
 *   paths resolve against (default: the server's working directory).
 * - NANO_BANANA_OUTPUT_DIR, NANO_BANANA_MODEL, NANO_BANANA_EDIT_MODEL, NANO_BANANA_SIZE,
 *   NANO_BANANA_ASPECT_RATIO, NANO_BANANA_THINKING, NANO_BANANA_TIMEOUT_MS,
 *   GEMINI_BASE_URL — same meaning as the DSH plugin settings.
 * - NANO_BANANA_INLINE_MAX_BYTES — largest image returned inline as a preview
 *   (default 3.5 MB; 0 turns previews off). Larger images are only saved.
 * @module @local/nano-banana/mcp
 */

import { readFileSync, realpathSync } from 'node:fs'
import { resolve as resolvePath } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import {
  DEFAULTS,
  GENERATION_DESCRIPTION,
  MODELS_DESCRIPTION,
  MODELS_PARAMETERS,
  WORKFLOW_GUIDANCE,
  effectiveConfig,
  formatBytes,
  generationParameters,
  nodeFileIo,
  renderGenerationText,
  renderModelsText,
  runGeneration,
  runListModels,
} from '../core.js'

const SERVER_NAME = 'nano-banana'
const PACKAGE = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'))

/** Protocol revisions this server speaks, newest first. */
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

const DEFAULT_INLINE_MAX_BYTES = 3.5 * 1024 * 1024

/**
 * Read one trimmed environment variable.
 * @param {NodeJS.ProcessEnv} env - environment.
 * @param {string} key - variable name.
 * @returns {string | undefined} value, when set and non-blank.
 */
function envValue(env, key) {
  const value = env[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/**
 * Key from the Claude Code plugin option (`userConfig.gemini_api_key`), if one was set.
 * An unset option can arrive empty or as the unexpanded `${user_config...}` reference; both mean "none".
 * @param {NodeJS.ProcessEnv} env - environment.
 * @returns {string | undefined} key.
 */
function pluginKey(env) {
  const value = envValue(env, 'NANO_BANANA_PLUGIN_API_KEY')
  return value === undefined || value.startsWith('${') ? undefined : value
}

/**
 * Build the server settings from the environment.
 * @param {NodeJS.ProcessEnv} env - environment.
 * @returns {{config: typeof DEFAULTS, workspace: string, inlineMaxBytes: number, apiKey: () => string | undefined}} settings.
 */
export function settingsFromEnv(env = process.env) {
  const config = effectiveConfig({
    apiKeyEnv: envValue(env, 'NANO_BANANA_API_KEY_ENV'),
    baseUrl: envValue(env, 'GEMINI_BASE_URL'),
    defaultModel: envValue(env, 'NANO_BANANA_MODEL'),
    defaultEditModel: envValue(env, 'NANO_BANANA_EDIT_MODEL'),
    defaultSize: envValue(env, 'NANO_BANANA_SIZE'),
    defaultAspectRatio: envValue(env, 'NANO_BANANA_ASPECT_RATIO'),
    defaultThinking: envValue(env, 'NANO_BANANA_THINKING'),
    outputDir: envValue(env, 'NANO_BANANA_OUTPUT_DIR'),
    requestTimeoutMs: envValue(env, 'NANO_BANANA_TIMEOUT_MS'),
  })
  const inline = Number(envValue(env, 'NANO_BANANA_INLINE_MAX_BYTES') ?? DEFAULT_INLINE_MAX_BYTES)
  return {
    config,
    workspace: resolvePath(envValue(env, 'NANO_BANANA_WORKSPACE') ?? process.cwd()),
    inlineMaxBytes: Number.isFinite(inline) && inline >= 0 ? inline : DEFAULT_INLINE_MAX_BYTES,
    // Read on every call, like the DSH plugin, so a changed key needs no restart where the client allows it.
    // The Claude Code plugin passes its keychain-stored option here; the environment variable is the fallback.
    apiKey: () => pluginKey(env) ?? envValue(env, config.apiKeyEnv),
  }
}

/**
 * Message shown when no key is set.
 * @param {string} keyName - environment variable name.
 * @returns {string} actionable hint.
 */
function missingKeyMessage(keyName) {
  return `no Gemini API key is configured for Nano Banana. In the Claude Code plugin, set it with `
    + '`claude plugin configure nano-banana@dsh-nanobanana` (or /plugin), then restart Claude Code. '
    + `Otherwise set the ${keyName} environment variable for this MCP server `
    + '(see the "MCP server" section of the README) and restart the server. '
    + 'Create a key at https://aistudio.google.com/apikey'
}

/**
 * MCP tool list, sharing schemas with the DSH plugin.
 * @param {typeof DEFAULTS} config - effective configuration.
 * @returns {object[]} tools.
 */
function toolList(config) {
  return [
    {
      name: 'nano_banana',
      title: 'Nano Banana: generate or edit an image',
      description: GENERATION_DESCRIPTION,
      inputSchema: generationParameters(config),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    {
      name: 'nano_banana_models',
      title: 'Nano Banana: list image models',
      description: MODELS_DESCRIPTION,
      inputSchema: MODELS_PARAMETERS,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
  ]
}

/**
 * Run one tool call.
 * @param {ReturnType<typeof settingsFromEnv>} settings - server settings.
 * @param {string} toolName - tool to run.
 * @param {Record<string, unknown>} args - tool arguments.
 * @param {AbortSignal} signal - cancellation.
 * @returns {Promise<object>} MCP `CallToolResult`.
 */
export async function callTool(settings, toolName, args, signal) {
  const { config } = settings
  if (toolName !== 'nano_banana' && toolName !== 'nano_banana_models') {
    throw Object.assign(new Error(`unknown tool "${toolName}"`), { code: -32602 })
  }
  try {
    const apiKey = settings.apiKey()
    if (apiKey === undefined) throw new Error(missingKeyMessage(config.apiKeyEnv))

    if (toolName === 'nano_banana_models') {
      const value = await runListModels({ config, apiKey, signal })
      return { content: [{ type: 'text', text: renderModelsText(value) }], structuredContent: value }
    }

    const { value, bytes, mimeType } = await runGeneration({
      args: args ?? {},
      config,
      apiKey,
      signal,
      io: nodeFileIo(settings.workspace, signal),
      timeoutHint: 'raise NANO_BANANA_TIMEOUT_MS for the MCP server',
    })
    const inline = settings.inlineMaxBytes > 0 && bytes.byteLength <= settings.inlineMaxBytes
    const previewNote = inline || settings.inlineMaxBytes === 0
      ? undefined
      : `no inline preview (over ${formatBytes(settings.inlineMaxBytes)}); open the saved file`
    const content = [{ type: 'text', text: renderGenerationText(value, previewNote) }]
    if (inline) content.push({ type: 'image', data: Buffer.from(bytes).toString('base64'), mimeType })
    return { content, structuredContent: value }
  } catch (error) {
    if (signal.aborted) throw error
    return { content: [{ type: 'text', text: `Error: ${error?.message ?? String(error)}` }], isError: true }
  }
}

/**
 * Serve MCP over a pair of streams.
 * @param {object} [options] - streams and settings, overridable for tests.
 * @param {NodeJS.ReadableStream} [options.input] - incoming messages.
 * @param {NodeJS.WritableStream} [options.output] - outgoing messages.
 * @param {ReturnType<typeof settingsFromEnv>} [options.settings] - server settings.
 * @returns {Promise<void>} resolves when the input ends.
 */
export function serve({ input = process.stdin, output = process.stdout, settings = settingsFromEnv() } = {}) {
  /** In-flight calls by request id, for `notifications/cancelled`. */
  const pending = new Map()
  const send = message => output.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  const fail = (id, code, message) => send({ id, error: { code, message } })

  const handle = async message => {
    const { id, method, params } = message
    const isRequest = id !== undefined && id !== null
    switch (method) {
      case 'initialize': {
        const asked = params?.protocolVersion
        send({
          id,
          result: {
            protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: SERVER_NAME, title: 'Nano Banana', version: PACKAGE.version },
            instructions: 'Generate or edit images with Google Gemini (Nano Banana). '
              + `Images are saved under ${settings.config.outputDir} in ${settings.workspace}. `
              + `Defaults: model ${settings.config.defaultModel} `
              + `(${settings.config.defaultEditModel} with references), size ${settings.config.defaultSize}. ${WORKFLOW_GUIDANCE}`,
          },
        })
        return
      }
      case 'ping':
        if (isRequest) send({ id, result: {} })
        return
      case 'tools/list':
        send({ id, result: { tools: toolList(settings.config) } })
        return
      case 'tools/call': {
        const controller = new AbortController()
        pending.set(id, controller)
        try {
          const result = await callTool(settings, params?.name, params?.arguments, controller.signal)
          if (!controller.signal.aborted) send({ id, result })
        } catch (error) {
          if (!controller.signal.aborted) fail(id, error?.code ?? -32603, error?.message ?? String(error))
        } finally {
          pending.delete(id)
        }
        return
      }
      case 'notifications/cancelled':
        pending.get(params?.requestId)?.abort(params?.reason ?? 'cancelled by the client')
        return
      default:
        // Notifications we do not act on (initialized, roots changes) need no answer.
        if (isRequest) fail(id, -32601, `method not found: ${method}`)
    }
  }

  return new Promise(resolve => {
    const lines = createInterface({ input, crlfDelay: Infinity })
    lines.on('line', line => {
      if (line.trim() === '') return
      let message
      try {
        message = JSON.parse(line)
      } catch {
        fail(null, -32700, 'parse error')
        return
      }
      if (message === null || typeof message !== 'object' || Array.isArray(message)) {
        fail(null, -32600, 'invalid request')
        return
      }
      handle(message).catch(error => {
        process.stderr.write(`[${SERVER_NAME}] ${error?.stack ?? error}\n`)
        if (message.id !== undefined && message.id !== null) fail(message.id, -32603, String(error?.message ?? error))
      })
    })
    lines.on('close', () => {
      for (const controller of pending.values()) controller.abort('input closed')
      resolve()
    })
  })
}

/**
 * Whether this module is the process entry point, also when launched through a symlink (npx bin).
 * @returns {boolean} true when run directly.
 */
function isEntryPoint() {
  if (process.argv[1] === undefined) return false
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isEntryPoint()) serve().then(() => process.exit(0))
