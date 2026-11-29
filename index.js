/**
 * Nano Banana image generation for DeepSeek Harness.
 *
 * Registers two model-facing tools:
 * - `nano_banana` — generate or edit an image through the Gemini image models,
 *   saving the raster in the Session workspace and returning it inline.
 * - `nano_banana_models` — list the image models the configured key can reach.
 *
 * Naming, saving, reference loading, and result text live in `core.js`, shared
 * with the MCP server; this module adds the Harness services (credential store,
 * Session filesystem, attachment previews).
 *
 * Deliberately free of Harness package imports so a locally installed bundle
 * resolves nothing outside Node's builtins.
 * @module @local/nano-banana
 */

import { basename } from 'node:path'
import {
  DEFAULTS,
  GENERATION_DESCRIPTION,
  MODELS_DESCRIPTION,
  MODELS_PARAMETERS,
  effectiveConfig,
  generationParameters,
  nodeFileIo,
  renderGenerationText,
  renderModelsText,
  runGeneration,
  runListModels,
} from './core.js'

export const name = 'nano-banana'
export const inject = ['tools']

/** Message shown when no key is configured anywhere. */
const MISSING_KEY_MESSAGE = 'no Gemini API key is configured for Nano Banana. '
  + 'Add "GEMINI_API_KEY: <key>" under refs: in ~/.dsh/.credentials.yaml (mode 600), '
  + 'then call the tool again. Create a key at https://aistudio.google.com/apikey'

/**
 * Resolve the Gemini API key: explicit config first, then the credential store,
 * then the launching environment.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {typeof DEFAULTS} config - effective configuration.
 * @returns {Promise<string | undefined>} the key, when one is configured.
 */
async function resolveApiKey(ctx, config) {
  if (config.apiKey.trim() !== '') return config.apiKey.trim()
  const keyName = config.apiKeyEnv.trim() === '' ? DEFAULTS.apiKeyEnv : config.apiKeyEnv.trim()
  const credentials = ctx.get('credentials')
  if (credentials !== undefined) {
    try {
      const hit = await credentials.resolve(keyName)
      const value = typeof hit === 'string' ? hit : hit?.value
      if (typeof value === 'string' && value.trim() !== '') return value.trim()
    } catch {
      // A key name this store does not know falls through to the environment.
    }
  }
  const fromEnv = process.env[keyName]
  return typeof fromEnv === 'string' && fromEnv.trim() !== '' ? fromEnv.trim() : undefined
}

/**
 * Read the Session's current working directory.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {{agent?: unknown, signal: AbortSignal}} exec - tool execution.
 * @returns {Promise<string | undefined>} absolute directory, when known.
 */
async function sessionCwd(ctx, exec) {
  const workingDirectory = ctx.get('workingDirectory')
  if (workingDirectory === undefined || exec.agent === undefined || exec.agent === null) return undefined
  try {
    return await workingDirectory.ensure(exec.agent, exec.signal)
  } catch {
    return undefined
  }
}

/**
 * File access through the Harness filesystem service, falling back to plain
 * Node resolution when no backend is mounted.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {{agent?: unknown, signal: AbortSignal}} exec - tool execution.
 * @returns {Promise<import('./core.js').FileIo>} file access for one call.
 */
async function harnessFileIo(ctx, exec) {
  const cwd = await sessionCwd(ctx, exec)
  const fsService = ctx.get('fs')
  if (fsService === undefined) return nodeFileIo(cwd, exec.signal)
  const resolveOptions = { ...cwd === undefined ? {} : { cwd }, signal: exec.signal }
  return {
    cwd,
    async resolveFile(requested) {
      const target = await fsService.resolve(requested, resolveOptions)
      const info = await fsService.stat(target, exec.signal)
      if (info === undefined) throw new Error(`cannot read "${requested}": file not found`)
      if (info.type !== 'file') throw new Error(`cannot read "${requested}": not a regular file`)
      return { abs: fsService.processPath(target), size: typeof info.size === 'number' ? info.size : 0, target }
    },
    readBytes: (file, maxBytes) => fsService.readBytes(file.target, exec.signal, maxBytes),
    resolveTarget: async targetPath => fsService.processPath(await fsService.resolve(targetPath, resolveOptions)),
  }
}

/** Attachment object schema stored beside the image path. */
const IMAGE_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['attachmentId', 'mediaType', 'bytes', 'width', 'height'],
  properties: {
    attachmentId: { type: 'string' },
    mediaType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp'] },
    bytes: { type: 'integer' },
    width: { type: 'integer' },
    height: { type: 'integer' },
    name: { type: 'string' },
  },
}

/**
 * Render one completed generation as model-facing content plus its image.
 * @param {object} value - canonical tool value.
 * @returns {object[]} content blocks.
 */
function renderGeneration(value) {
  const previewNote = value.image === undefined || value.width === undefined
    || (value.image.width === value.width && value.image.height === value.height)
    ? undefined
    : `preview downscaled to ${value.image.width}x${value.image.height}`
  const content = [{ type: 'text', text: renderGenerationText(value, previewNote) }]
  if (value.image !== undefined) {
    content.push({
      type: 'image',
      attachment: {
        attachmentId: value.image.attachmentId,
        mediaType: value.image.mediaType,
        bytes: value.image.bytes,
        width: value.image.width,
        height: value.image.height,
        ...value.image.name === undefined ? {} : { name: value.image.name },
      },
    })
  }
  return content
}

/**
 * Build the generation tool for one plugin instance.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {typeof DEFAULTS} config - effective configuration.
 * @returns {object} tool definition.
 */
function createGenerationTool(ctx, config) {
  return {
    name: 'nano_banana',
    description: GENERATION_DESCRIPTION,
    parameters: generationParameters(config),
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'relativePath', 'model', 'bytes', 'durationMs', 'references'],
        properties: {
          path: { type: 'string', description: 'Absolute path in the filesystem execution world.' },
          relativePath: { type: 'string', description: 'Path relative to the Session working directory.' },
          model: { type: 'string' },
          aspectRatio: { type: 'string' },
          size: { type: 'string' },
          width: { type: 'integer' },
          height: { type: 'integer' },
          bytes: { type: 'integer' },
          durationMs: { type: 'integer' },
          text: { type: 'string' },
          references: { type: 'array', items: { type: 'string' } },
          image: IMAGE_VALUE_SCHEMA,
        },
      },
      render: (_args, value) => renderGeneration(value),
      presentationMeta: (_args, value) => ({ path: value.path, relativePath: value.relativePath }),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const apiKey = await resolveApiKey(ctx, config)
      if (apiKey === undefined) throw new Error(MISSING_KEY_MESSAGE)
      const io = await harnessFileIo(ctx, exec)
      const { value, bytes, mimeType } = await runGeneration({
        args,
        config,
        apiKey,
        signal: exec.signal,
        io,
        timeoutHint: 'raise requestTimeoutMs in the plugin config',
      })

      let image
      const attachments = ctx.get('attachments')
      if (attachments !== undefined) {
        try {
          const ref = await attachments.saveImage({ data: bytes, mediaType: mimeType, name: basename(value.path) })
          image = {
            attachmentId: ref.attachmentId,
            mediaType: ref.mediaType,
            bytes: ref.bytes,
            width: ref.width,
            height: ref.height,
            ...ref.name === undefined ? {} : { name: ref.name },
          }
        } catch {
          // A preview the attachment store refuses (for example a 4K image over
          // its byte budget) must not fail a generation already written to disk.
        }
      }
      return image === undefined ? value : { ...value, image }
    },
  }
}

/**
 * Build the model-listing tool for one plugin instance.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {typeof DEFAULTS} config - effective configuration.
 * @returns {object} tool definition.
 */
function createModelsTool(ctx, config) {
  return {
    name: 'nano_banana_models',
    description: MODELS_DESCRIPTION,
    parameters: MODELS_PARAMETERS,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['count', 'models'],
        properties: {
          count: { type: 'integer' },
          defaultModel: { type: 'string' },
          defaultEditModel: { type: 'string' },
          models: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'label'],
              properties: {
                id: { type: 'string' },
                label: { type: 'string' },
                description: { type: 'string' },
                listed: { type: 'boolean' },
                sizes: { type: 'array', items: { type: 'string' } },
              },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: renderModelsText(value) }],
    },
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const apiKey = await resolveApiKey(ctx, config)
      if (apiKey === undefined) throw new Error(MISSING_KEY_MESSAGE)
      return runListModels({ config, apiKey, signal: exec.signal })
    },
  }
}

/**
 * Register the Nano Banana tools.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {unknown} config - row config from the bundle patch.
 * @returns {() => void} disposer for both registrations.
 */
export function apply(ctx, config) {
  const effective = effectiveConfig(config)
  const disposers = [
    ctx.tools.register(createGenerationTool(ctx, effective)),
    ctx.tools.register(createModelsTool(ctx, effective)),
  ]
  return () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // Already disposed with the plugin fiber.
      }
    }
  }
}
