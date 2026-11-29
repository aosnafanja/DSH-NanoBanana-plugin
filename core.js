/**
 * Host-neutral Nano Banana logic shared by the DeepSeek Harness plugin
 * (`index.js`) and the stdio MCP server (`mcp/server.js`): configuration
 * defaults, tool schemas, reference loading, file naming, collision-free
 * writes, and the text of tool results. Each host supplies only its own file
 * resolution, key lookup, and image preview, so both behave the same.
 *
 * Node builtins only.
 * @module @local/nano-banana/core
 */

import { mkdir, readFile, stat as statFile, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve as resolvePath } from 'node:path'
import {
  ASPECT_RATIOS,
  MODEL_ALIASES,
  buildImageRequest,
  generateImage,
  imageDimensions,
  listImageModels,
  modelLabel,
  resolveAspectRatio,
  resolveImageSize,
  resolveModel,
  resolveThinkingLevel,
} from './gemini.js'

/** Per-reference-image byte cap, and the cap on all reference bytes in one call. */
export const MAX_REFERENCE_BYTES = 10 * 1024 * 1024
// Gemini caps the whole inline request near 20 MB, and inline data travels as
// base64 (+33%), so the raw budget stays below that after encoding.
export const MAX_REFERENCES_BYTES = 13 * 1024 * 1024
/** Upper bound on reference images per call; the API rejects model-specific excess. */
export const MAX_REFERENCES = 14

/** Latin stand-ins for Cyrillic letters, so Russian prompts keep a readable file name. */
const CYRILLIC = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh',
  'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o',
  'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'ts',
  'ч': 'ch', 'ш': 'sh', 'щ': 'sch', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu',
  'я': 'ya',
}

/** Image media type per file extension. */
export const MEDIA_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}

/** Extension per generated media type. */
export const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** Configuration defaults shared by every host. */
export const DEFAULTS = {
  apiKey: '',
  apiKeyEnv: 'GEMINI_API_KEY',
  baseUrl: 'https://generativelanguage.googleapis.com',
  // Drafts start at 1K: on the cheapest model (lite) for plain text-to-image,
  // and on the current main model (2.1) when reference images are sent, since
  // lite keeps products and faces from references poorly. The agent offers a
  // pro, higher-resolution final only once the user settles on a draft.
  defaultModel: 'lite',
  defaultEditModel: '2.1',
  defaultSize: '1K',
  defaultAspectRatio: '',
  defaultThinking: '',
  outputDir: 'outputs/nano-banana',
  requestTimeoutMs: 240000,
}

/**
 * Merge a host's config over the defaults.
 * @param {unknown} config - partial configuration; unknown keys are ignored.
 * @returns {typeof DEFAULTS} effective configuration.
 */
export function effectiveConfig(config) {
  const source = config !== null && typeof config === 'object' ? config : {}
  const merged = { ...DEFAULTS }
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = source[key]
    if (value === undefined || value === null) continue
    merged[key] = typeof fallback === 'number' ? Number(value) : String(value)
  }
  if (!Number.isFinite(merged.requestTimeoutMs) || merged.requestTimeoutMs <= 0) {
    merged.requestTimeoutMs = DEFAULTS.requestTimeoutMs
  }
  merged.baseUrl = merged.baseUrl.replace(/\/+$/u, '')
  return merged
}

/**
 * The configured default model, falling back to the built-in default when the setting is unusable.
 * @param {typeof DEFAULTS} config - effective configuration.
 * @param {boolean} [withReferences] - whether the call sends reference images.
 * @returns {string} canonical model id.
 */
export function defaultModelOf(config, withReferences = false) {
  const [setting, fallback] = withReferences
    ? [config.defaultEditModel, MODEL_ALIASES[DEFAULTS.defaultEditModel]]
    : [config.defaultModel, MODEL_ALIASES[DEFAULTS.defaultModel]]
  try {
    return resolveModel(setting, fallback)
  } catch {
    return fallback
  }
}

/**
 * The draft-then-final workflow every host asks the agent to follow. Shared by
 * the tool description and the MCP server instructions so they never drift.
 */
export const WORKFLOW_GUIDANCE = 'Guide the user through these steps. '
  + '(1) Brief: before the first image of a task, ask what the image is for and which aspect ratio '
  + '(1:1, 4:5, 9:16, 16:9, ...) it needs, unless the user already said so, plus any reference images '
  + '(the product, a face, a style) and any text that must appear. Do not guess and do not generate before the answer. '
  + '(2) Prompt: write one coherent scene description (subject, setting, lighting, camera angle and lens, style), '
  + 'state the aspect ratio in the prompt and in aspect_ratio, put exact text in quotes, '
  + 'and when editing say what must stay unchanged. '
  + '(3) Draft: leave model and size unset; the server drafts at 1K on the cheapest model, '
  + 'or on the main model 2.1 when references are passed. '
  + '(4) Iterate: apply the user\'s changes as small edits, passing the previous result as a reference, '
  + 'rather than rewriting the prompt from scratch. '
  + '(5) Final: only once the user approves a draft, ask whether to make a final version with the pro model '
  + 'at 2K or 4K (it costs several times more); then call with model "pro", the chosen size, the approved prompt, '
  + 'and the approved draft plus the original references. '
  + 'Every call is a paid request, so never switch to pro or above 1K on your own.'

/** Model-facing description of the generation tool. */
export const GENERATION_DESCRIPTION = 'Generate or edit an image with Google Nano Banana (Gemini image models). '
  + 'Describe the scene in a prompt; pass reference images to edit, compose, or restyle them. '
  + 'The image is written into the workspace and returned in this result, so no follow-up read is needed. '
  + 'One image per call; call again for more variants. '
  + WORKFLOW_GUIDANCE

/** Model-facing description of the model-listing tool. */
export const MODELS_DESCRIPTION = 'List the Google image-generation models the Gemini API advertises for the configured key, '
  + 'with the resolutions each accepts. The list is advisory: some image models work when called by id '
  + 'even though the API does not advertise them.'

/**
 * JSON Schema of the generation tool's arguments.
 * @param {typeof DEFAULTS} config - effective configuration, for the stated defaults.
 * @returns {object} JSON Schema.
 */
export function generationParameters(config) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['prompt'],
    properties: {
      prompt: {
        type: 'string',
        description: 'What to draw, or how to change the reference images. Describe the scene rather than listing keywords.',
      },
      references: {
        type: 'array',
        items: { type: 'string' },
        description: `Workspace-relative or absolute paths of PNG/JPEG/WebP images to edit, compose, or restyle (up to ${MAX_REFERENCES}).`,
      },
      model: {
        type: 'string',
        description: 'Alias (lite, 2.1, pro, flash, legacy) or a full Gemini image model id. '
          + `Default: ${config.defaultModel} without references, ${config.defaultEditModel} with references (leave unset for drafts). `
          + 'Set "pro" only for a final version the user agreed to.',
      },
      size: {
        type: 'string',
        enum: ['512', '1K', '2K', '4K'],
        description: `Output resolution. Default ${config.defaultSize} (use it for drafts); 2K or 4K only for a final version `
          + 'the user agreed to. 512 works only on gemini-3.1-flash-image; the legacy model is fixed at 1K.',
      },
      aspect_ratio: {
        type: 'string',
        enum: ASPECT_RATIOS,
        description: 'Output aspect ratio. Ask the user for it before the first image unless they gave one. '
          + 'Unset: the model decides from the prompt.',
      },
      thinking: {
        type: 'string',
        enum: ['minimal', 'medium', 'high'],
        description: 'Reasoning effort for models that support it; ignored elsewhere. Lower is faster and cheaper.',
      },
      name: {
        type: 'string',
        description: 'File-name stem for the saved image. Default: derived from the prompt.',
      },
      path: {
        type: 'string',
        description: 'Workspace-relative output path including the file name; overrides name and the output directory. Default: the output directory plus name and timestamp.',
      },
    },
  }
}

/** JSON Schema of the model-listing tool's (empty) arguments. */
export const MODELS_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {},
}

/**
 * Whether `candidate` stays inside `root`.
 * @param {string} root - absolute directory.
 * @param {string} candidate - absolute path.
 * @returns {boolean} true when contained.
 */
export function isInside(root, candidate) {
  const rel = relative(resolvePath(root), resolvePath(candidate))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/**
 * Identify a supported image media type from extension, then signature.
 * @param {string} requestedPath - caller-supplied path.
 * @param {Uint8Array} bytes - file bytes.
 * @returns {string | undefined} supported media type, when the bytes are an image.
 */
export function mediaTypeOf(requestedPath, bytes) {
  const declared = MEDIA_TYPES[extname(requestedPath).toLowerCase()]
  if (declared !== undefined) return declared
  if (bytes.byteLength >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.byteLength >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  return undefined
}

/**
 * @typedef {object} FileIo
 * Host file access. Paths are caller-supplied and resolved by the host.
 * @property {(requested: string) => Promise<{abs: string, size: number}>} resolveFile -
 *   resolve an existing regular file, throwing a readable error when it is missing.
 * @property {(file: {abs: string}, maxBytes: number) => Promise<Uint8Array>} readBytes - read a resolved file.
 * @property {(targetPath: string) => Promise<string>} resolveTarget - absolute destination of a not-yet-written file.
 * @property {string | undefined} cwd - workspace root, when known; model-chosen output paths must stay inside it.
 */

/**
 * Plain Node file access rooted at `cwd`, for hosts without a filesystem service.
 * @param {string | undefined} cwd - workspace root; relative paths resolve against it, else the process cwd.
 * @param {AbortSignal} [signal] - cancellation for reads.
 * @returns {FileIo} file access.
 */
export function nodeFileIo(cwd, signal) {
  const root = cwd ?? process.cwd()
  const absolute = requested => (isAbsolute(requested) ? requested : resolvePath(root, requested))
  return {
    cwd,
    async resolveFile(requested) {
      const abs = absolute(requested)
      let info
      try {
        info = await statFile(abs)
      } catch {
        throw new Error(`cannot read "${requested}": file not found`)
      }
      if (!info.isFile()) throw new Error(`cannot read "${requested}": not a regular file`)
      return { abs, size: info.size }
    },
    readBytes: file => readFile(file.abs, signal === undefined ? {} : { signal }),
    resolveTarget: async targetPath => absolute(targetPath),
  }
}

/**
 * Load reference images for one request.
 * @param {unknown} references - `references` argument.
 * @param {FileIo} io - host file access.
 * @returns {Promise<{images: {data: string, mimeType: string}[], paths: string[]}>} inline images and display paths.
 */
export async function loadReferences(references, io) {
  if (references !== undefined && references !== null && !Array.isArray(references)) {
    throw new Error('references must be an array of file paths')
  }
  const requested = Array.isArray(references)
    ? references.filter(value => typeof value === 'string' && value.trim() !== '')
    : []
  if (requested.length === 0) return { images: [], paths: [] }
  if (requested.length > MAX_REFERENCES) {
    throw new Error(`at most ${MAX_REFERENCES} reference images are supported, got ${requested.length}`)
  }
  const images = []
  const paths = []
  let total = 0
  for (const reference of requested) {
    const file = await io.resolveFile(reference)
    if (file.size > MAX_REFERENCE_BYTES) {
      throw new Error(`reference image "${reference}" is ${file.size} bytes; the per-image limit is ${MAX_REFERENCE_BYTES}`)
    }
    const bytes = await io.readBytes(file, MAX_REFERENCE_BYTES)
    total += bytes.byteLength
    if (total > MAX_REFERENCES_BYTES) {
      throw new Error(`reference images exceed the ${MAX_REFERENCES_BYTES}-byte request budget; send fewer or smaller images`)
    }
    const mimeType = mediaTypeOf(reference, bytes)
    if (mimeType === undefined) {
      throw new Error(`reference image "${reference}" is not a PNG, JPEG, or WebP image`)
    }
    images.push({ data: Buffer.from(bytes).toString('base64'), mimeType })
    paths.push(file.abs)
  }
  return { images, paths }
}

/**
 * Turn a prompt into a short ASCII file-name fragment.
 * @param {{name?: unknown, prompt: string}} options - naming inputs.
 * @returns {string} slug safe for a file name.
 */
export function slugFor({ name, prompt }) {
  const source = typeof name === 'string' && name.trim() !== '' ? name : prompt
  const transliterated = source
    .toLowerCase()
    .replace(/[а-яё]/gu, letter => CYRILLIC[letter] ?? '')
  const slug = transliterated
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 48)
    .replace(/-+$/u, '')
  return slug === '' ? 'nano-banana' : slug
}

/**
 * Local timestamp used in generated file names.
 * @param {Date} [now] - moment to format.
 * @returns {string} `YYMMDD-HHmmss`.
 */
export function timestamp(now = new Date()) {
  const pad = value => String(value).padStart(2, '0')
  return `${String(now.getFullYear()).slice(2)}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
    + `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

/**
 * Write bytes to the first free file name, never clobbering an existing image.
 * The `wx` flag makes the existence check part of the write, so two parallel
 * generations cannot both pick the same path.
 * @param {string} abs - desired absolute path.
 * @param {Uint8Array} bytes - image bytes.
 * @returns {Promise<string>} the path actually written.
 */
export async function writeUnique(abs, bytes) {
  const extension = extname(abs)
  const stem = extension === '' ? abs : abs.slice(0, abs.length - extension.length)
  for (let index = 1; index <= 99; index += 1) {
    const candidate = index === 1 ? abs : `${stem}-${index}${extension}`
    try {
      await writeFile(candidate, bytes, { flag: 'wx' })
      return candidate
    } catch (error) {
      if (error?.code === 'EEXIST') continue
      throw error
    }
  }
  throw new Error(`cannot find a free file name beside "${abs}"; remove or rename the existing files first`)
}

/**
 * Resolve the destination of a generated image and write its bytes.
 * @param {FileIo} io - host file access.
 * @param {object} options - write options.
 * @param {string} options.targetPath - requested or configured destination.
 * @param {boolean} options.modelChosen - whether the model supplied the path.
 * @param {Uint8Array} options.bytes - image bytes.
 * @returns {Promise<{path: string, relativePath: string}>} written locations.
 */
export async function writeOutput(io, { targetPath, modelChosen, bytes }) {
  const { cwd } = io
  let abs
  try {
    abs = await io.resolveTarget(targetPath)
  } catch {
    // A backend that will not resolve a not-yet-created target must not cost
    // the caller an image that was already generated and paid for.
    abs = isAbsolute(targetPath) ? targetPath : resolvePath(cwd ?? process.cwd(), targetPath)
  }
  if (modelChosen && cwd !== undefined && !isInside(cwd, abs)) {
    throw new Error(`refusing to write "${abs}": the output must stay inside the Session workspace (${cwd})`)
  }
  await mkdir(dirname(abs), { recursive: true })
  abs = await writeUnique(abs, bytes)
  return {
    path: abs,
    relativePath: cwd !== undefined && isInside(cwd, abs) ? relative(cwd, abs) : abs,
  }
}

/**
 * Combine the caller's cancellation with a request deadline.
 * @param {AbortSignal} signal - caller cancellation.
 * @param {number} timeoutMs - deadline.
 * @returns {{signal: AbortSignal, dispose: () => void, timedOut: () => boolean}} combined signal.
 */
export function withDeadline(signal, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  const onAbort = () => controller.abort(signal.reason)
  if (signal.aborted) controller.abort(signal.reason)
  else signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new DOMException('request deadline exceeded', 'TimeoutError'))
  }, timeoutMs)
  if (typeof timer.unref === 'function') timer.unref()
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    },
  }
}

/**
 * Human byte size.
 * @param {number} bytes - byte count.
 * @returns {string} `12.3 MB` or `480 KB`.
 */
export function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/**
 * @typedef {object} GenerationValue
 * @property {string} path - absolute path of the written image.
 * @property {string} relativePath - path relative to the workspace, or `path` outside it.
 * @property {string} model - canonical model id.
 * @property {string} [aspectRatio]
 * @property {string} [size]
 * @property {number} [width]
 * @property {number} [height]
 * @property {number} bytes
 * @property {number} durationMs
 * @property {string} [text] - text the model returned beside the image.
 * @property {string[]} references - absolute paths of the references sent.
 */

/**
 * Generate one image and write it into the workspace.
 * @param {object} options - generation inputs.
 * @param {Record<string, unknown>} options.args - tool arguments.
 * @param {typeof DEFAULTS} options.config - effective configuration.
 * @param {string} options.apiKey - resolved Gemini API key.
 * @param {AbortSignal} options.signal - caller cancellation.
 * @param {FileIo} options.io - host file access.
 * @param {string} [options.timeoutHint] - how to raise the deadline on this host.
 * @returns {Promise<{value: GenerationValue, bytes: Uint8Array, mimeType: string}>} result and raw image.
 */
export async function runGeneration({ args, config, apiKey, signal, io, timeoutHint = 'raise requestTimeoutMs' }) {
  const started = Date.now()
  const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : ''
  if (prompt === '') throw new Error('prompt must be a non-empty string')

  const withReferences = Array.isArray(args.references)
    && args.references.some(value => typeof value === 'string' && value.trim() !== '')
  const model = resolveModel(args.model, defaultModelOf(config, withReferences))
  const imageSize = resolveImageSize(model, args.size ?? config.defaultSize)
  const aspectRatio = resolveAspectRatio(args.aspect_ratio ?? config.defaultAspectRatio)
  const thinkingLevel = resolveThinkingLevel(model, args.thinking ?? config.defaultThinking)
  const references = await loadReferences(args.references, io)
  const body = buildImageRequest({
    prompt,
    images: references.images,
    model,
    aspectRatio,
    imageSize,
    thinkingLevel,
  })

  const deadline = withDeadline(signal, config.requestTimeoutMs)
  let generated
  try {
    generated = await generateImage({ apiKey, baseUrl: config.baseUrl, model, body, signal: deadline.signal })
  } catch (error) {
    if (signal.aborted) throw error
    if (deadline.timedOut()) {
      throw new Error(`image generation exceeded ${config.requestTimeoutMs} ms; ${timeoutHint} or use a faster model`)
    }
    throw error
  } finally {
    deadline.dispose()
  }

  const extension = EXTENSIONS[generated.mimeType] ?? 'png'
  const outputDir = config.outputDir.trim() === '' ? DEFAULTS.outputDir : config.outputDir.trim()
  const modelPath = typeof args.path === 'string' && args.path.trim() !== '' ? args.path.trim() : undefined
  const targetPath = modelPath ?? join(outputDir, `${slugFor({ name: args.name, prompt })}-${timestamp()}.${extension}`)
  const written = await writeOutput(io, {
    targetPath,
    modelChosen: modelPath !== undefined,
    bytes: generated.bytes,
  })
  const dimensions = imageDimensions(generated.bytes)

  return {
    value: {
      path: written.path,
      relativePath: written.relativePath,
      model,
      ...aspectRatio === undefined ? {} : { aspectRatio },
      ...imageSize === undefined ? {} : { size: imageSize },
      ...dimensions === undefined ? {} : { width: dimensions.width, height: dimensions.height },
      bytes: generated.bytes.byteLength,
      durationMs: Date.now() - started,
      ...generated.text === undefined ? {} : { text: generated.text },
      references: references.paths,
    },
    bytes: generated.bytes,
    mimeType: generated.mimeType,
  }
}

/**
 * Model-facing text of one completed generation.
 * @param {GenerationValue} value - generation result.
 * @param {string} [previewNote] - extra fact about the preview, such as a downscale.
 * @returns {string} text block.
 */
export function renderGenerationText(value, previewNote) {
  const label = modelLabel(value.model)
  const shortLabel = label.includes(' (') ? label.slice(0, label.indexOf(' (')) : label
  const facts = [
    shortLabel === value.model ? value.model : `${value.model} · ${shortLabel}`,
    value.width === undefined ? undefined : `${value.width}x${value.height} px`,
    formatBytes(value.bytes),
    value.aspectRatio,
    value.size,
    `${(value.durationMs / 1000).toFixed(1)} s`,
    previewNote,
  ].filter(part => part !== undefined && part !== '').join(' · ')
  return [
    `<path>${value.path}</path>`,
    value.relativePath === value.path ? undefined : `<relative>${value.relativePath}</relative>`,
    `<type>image</type>`,
    '<content>',
    facts,
    value.references.length === 0 ? undefined : `references: ${value.references.join(', ')}`,
    value.text,
    '</content>',
  ].filter(line => line !== undefined).join('\n')
}

/**
 * List the image models the key reaches, with the configured default.
 * @param {object} options - listing inputs.
 * @param {typeof DEFAULTS} options.config - effective configuration.
 * @param {string} options.apiKey - resolved Gemini API key.
 * @param {AbortSignal} options.signal - caller cancellation.
 * @returns {Promise<{count: number, models: object[], defaultModel: string}>} listing.
 */
export async function runListModels({ config, apiKey, signal }) {
  const deadline = withDeadline(signal, Math.min(config.requestTimeoutMs, 60000))
  try {
    const models = await listImageModels({ apiKey, baseUrl: config.baseUrl, signal: deadline.signal })
    return { count: models.length, models, defaultModel: config.defaultModel, defaultEditModel: config.defaultEditModel }
  } catch (error) {
    if (signal.aborted) throw error
    if (deadline.timedOut()) throw new Error('listing image models timed out')
    throw error
  } finally {
    deadline.dispose()
  }
}

/**
 * Model-facing text of a model listing.
 * @param {{count: number, models: object[], defaultModel?: string}} value - listing.
 * @returns {string} text block.
 */
export function renderModelsText(value) {
  if (value.count === 0) {
    return 'The API key reaches no image models. Check that the key is valid and that the Generative Language API is enabled.'
  }
  const lines = value.models.map(model => `- ${model.id} — ${model.label}`
    + `${model.sizes === undefined ? '' : ` (sizes: ${model.sizes.join(', ')})`}`
    + `${model.listed === false ? ' (not advertised, callable by id)' : ''}`)
  const header = value.defaultModel === undefined
    ? `${value.count} image models:`
    : `${value.count} image models (configured default: ${value.defaultModel}`
      + `${value.defaultEditModel === undefined ? '' : `, with references: ${value.defaultEditModel}`}):`
  return `${header}\n${lines.join('\n')}`
}
