import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  MODEL_ALIASES,
  buildImageRequest,
  describeApiError,
  generateImage,
  imageDimensions,
  listImageModels,
  modelLabel,
  resolveAspectRatio,
  resolveImageSize,
  resolveModel,
  resolveThinkingLevel,
} from '../gemini.js'

const BASE = 'https://gemini.test'
const KEY = 'test-key'
const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/** Install a fake fetch that records calls and answers from a queue of replies. */
function mockFetch(...replies) {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    const reply = replies.length > 1 ? replies.shift() : replies[0]
    if (reply instanceof Error) throw reply
    const { status = 200, body = {} } = reply
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    return new Response(text, { status, headers: { 'content-type': 'application/json' } })
  }
  return calls
}

const imageReply = (parts, extra = {}) => ({
  body: { candidates: [{ content: { parts }, finishReason: 'STOP', ...extra }] },
})

let realFetch
beforeEach(() => { realFetch = globalThis.fetch })
afterEach(() => { globalThis.fetch = realFetch })

describe('resolveModel', () => {
  it('maps every alias to its canonical id', () => {
    assert.equal(resolveModel('flash', 'x'), 'gemini-3.1-flash-image')
    assert.equal(resolveModel('nano-banana-2', 'x'), 'gemini-3.1-flash-image')
    assert.equal(resolveModel('2', 'x'), 'gemini-3.1-flash-image')
    assert.equal(resolveModel('2.1', 'x'), 'gemini-nano-banana-2.1')
    assert.equal(resolveModel('banana', 'x'), 'gemini-nano-banana-2.1')
    assert.equal(resolveModel('workhorse', 'x'), 'gemini-nano-banana-2.1')
    assert.equal(resolveModel('lite', 'x'), 'gemini-3.1-flash-lite-image')
    assert.equal(resolveModel('pro', 'x'), 'gemini-3-pro-image')
    assert.equal(resolveModel('nano-banana-pro', 'x'), 'gemini-3-pro-image')
    assert.equal(resolveModel('legacy', 'x'), 'gemini-2.5-flash-image')
    assert.equal(resolveModel('nano-banana', 'x'), 'gemini-2.5-flash-image')
    for (const [alias, id] of Object.entries(MODEL_ALIASES)) {
      assert.equal(resolveModel(alias, 'x'), id)
    }
  })

  it('is case-insensitive and trims whitespace', () => {
    assert.equal(resolveModel('  PRO ', 'x'), 'gemini-3-pro-image')
    assert.equal(resolveModel('Flash', 'x'), 'gemini-3.1-flash-image')
  })

  it('returns the fallback for empty or non-string input', () => {
    assert.equal(resolveModel(undefined, 'fb'), 'fb')
    assert.equal(resolveModel('', 'fb'), 'fb')
    assert.equal(resolveModel('   ', 'fb'), 'fb')
    assert.equal(resolveModel(42, 'fb'), 'fb')
  })

  it('passes through raw gemini ids', () => {
    assert.equal(resolveModel('gemini-9.9-ultra-image', 'x'), 'gemini-9.9-ultra-image')
  })

  it('rejects unknown names and ids with illegal characters', () => {
    assert.throws(() => resolveModel('dall-e', 'x'), /unknown model "dall-e"; use an alias \(.*flash.*\) or a full Gemini model id/)
    assert.throws(() => resolveModel('gemini/../evil', 'x'), /unknown model/)
    assert.throws(() => resolveModel('gemini 3', 'x'), /unknown model/)
  })
})

describe('modelLabel', () => {
  it('labels known ids and echoes unknown ones', () => {
    assert.equal(modelLabel('gemini-3-pro-image'), 'Nano Banana Pro (Gemini 3 Pro Image)')
    assert.equal(modelLabel('gemini-x'), 'gemini-x')
  })
})

describe('resolveImageSize', () => {
  it('defaults to the first supported size of the model', () => {
    assert.equal(resolveImageSize('gemini-3.1-flash-image', undefined), '512')
    assert.equal(resolveImageSize('gemini-3-pro-image', null), '1K')
    assert.equal(resolveImageSize('gemini-nano-banana-2.1', ''), '1K')
  })

  it('normalizes case and whitespace', () => {
    assert.equal(resolveImageSize('gemini-3-pro-image', ' 4k '), '4K')
    assert.equal(resolveImageSize('gemini-3.1-flash-image', 512), '512')
  })

  it('rejects sizes the model does not support', () => {
    assert.throws(
      () => resolveImageSize('gemini-3-pro-image', '512'),
      /model "gemini-3-pro-image" does not support size "512"; supported sizes: 1K, 2K, 4K/,
    )
    assert.throws(() => resolveImageSize('gemini-2.5-flash-image', '2K'), /supported sizes: 1K/)
  })

  it('omits imageSize for the legacy model', () => {
    assert.equal(resolveImageSize('gemini-2.5-flash-image', undefined), undefined)
    assert.equal(resolveImageSize('gemini-2.5-flash-image', '1k'), undefined)
  })

  it('passes unknown models through unchecked', () => {
    assert.equal(resolveImageSize('gemini-future', '8k'), '8K')
    assert.equal(resolveImageSize('gemini-future', undefined), '1K')
  })
})

describe('resolveAspectRatio', () => {
  it('omits an absent ratio', () => {
    assert.equal(resolveAspectRatio(undefined), undefined)
    assert.equal(resolveAspectRatio(null), undefined)
    assert.equal(resolveAspectRatio(''), undefined)
  })

  it('accepts supported ratios, trimmed', () => {
    assert.equal(resolveAspectRatio('16:9'), '16:9')
    assert.equal(resolveAspectRatio(' 4:5 '), '4:5')
    assert.equal(resolveAspectRatio('8:1'), '8:1')
  })

  it('rejects unsupported ratios', () => {
    assert.throws(() => resolveAspectRatio('7:3'), /aspect_ratio "7:3" is not supported; use one of 1:1, /)
    assert.throws(() => resolveAspectRatio('16x9'), /not supported/)
  })
})

describe('resolveThinkingLevel', () => {
  it('omits an absent level', () => {
    assert.equal(resolveThinkingLevel('gemini-nano-banana-2.1', undefined), undefined)
    assert.equal(resolveThinkingLevel('gemini-nano-banana-2.1', ''), undefined)
  })

  it('uppercases levels the model supports', () => {
    assert.equal(resolveThinkingLevel('gemini-nano-banana-2.1', 'Medium'), 'MEDIUM')
    assert.equal(resolveThinkingLevel('gemini-3.1-flash-image', ' high '), 'HIGH')
    assert.equal(resolveThinkingLevel('gemini-3.1-flash-lite-image', 'minimal'), 'MINIMAL')
  })

  it('rejects levels the model does not support', () => {
    assert.throws(
      () => resolveThinkingLevel('gemini-3.1-flash-image', 'medium'),
      /model "gemini-3.1-flash-image" does not support thinking "medium"; use minimal, high/,
    )
  })

  it('silently drops the level for models without thinking', () => {
    assert.equal(resolveThinkingLevel('gemini-3-pro-image', 'high'), undefined)
    assert.equal(resolveThinkingLevel('gemini-2.5-flash-image', 'bogus'), undefined)
  })
})

describe('buildImageRequest', () => {
  it('builds a text-only request with no optional config', () => {
    const body = buildImageRequest({ prompt: 'a cat', images: [], model: 'gemini-3-pro-image' })
    assert.deepEqual(body, {
      contents: [{ role: 'user', parts: [{ text: 'a cat' }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    })
  })

  it('adds reference images, image config and thinking config', () => {
    const body = buildImageRequest({
      prompt: 'edit',
      images: [{ data: 'AAA', mimeType: 'image/png' }],
      model: 'gemini-nano-banana-2.1',
      aspectRatio: '4:5',
      imageSize: '2K',
      thinkingLevel: 'HIGH',
    })
    assert.deepEqual(body.contents[0].parts[1], { inline_data: { mime_type: 'image/png', data: 'AAA' } })
    assert.deepEqual(body.generationConfig.imageConfig, { aspectRatio: '4:5', imageSize: '2K' })
    assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: 'HIGH' })
  })

  it('sends only the image config fields that are set', () => {
    const body = buildImageRequest({ prompt: 'p', images: [], model: 'm', aspectRatio: '1:1' })
    assert.deepEqual(body.generationConfig.imageConfig, { aspectRatio: '1:1' })
  })
})

describe('describeApiError', () => {
  it('explains 403 as a key/API permission problem', () => {
    const message = describeApiError(403, { error: { message: 'Permission denied', status: 'PERMISSION_DENIED' } })
    assert.equal(
      message,
      'Permission denied — the key is not allowed to use this model or API (enable the Generative Language API / check key restrictions)',
    )
  })

  it('explains 404 as an unavailable model and points to nano_banana_models', () => {
    const message = describeApiError(404, { error: { message: 'models/gemini-x is not found', status: 'NOT_FOUND' } })
    assert.equal(
      message,
      'models/gemini-x is not found — the model may not be available for this key; run nano_banana_models to list what is available',
    )
  })

  it('explains an invalid key on 400', () => {
    assert.match(
      describeApiError(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }),
      /the Gemini API key is invalid; set the correct GEMINI_API_KEY/,
    )
  })

  it('explains 429 and 5xx', () => {
    assert.match(describeApiError(429, { error: { message: 'Quota' } }), /rate limit or quota exhausted/)
    assert.equal(
      describeApiError(503, { error: { message: 'Overloaded', status: 'UNAVAILABLE' } }),
      'Overloaded — Gemini API side failure (503 UNAVAILABLE); retry shortly',
    )
  })

  it('falls back to HTTP status and appends the status text for other codes', () => {
    assert.equal(describeApiError(403, {}), 'HTTP 403 — the key is not allowed to use this model or API (enable the Generative Language API / check key restrictions)')
    assert.equal(describeApiError(400, { error: { message: 'Bad', status: 'INVALID_ARGUMENT' } }), 'Bad (INVALID_ARGUMENT)')
    assert.equal(describeApiError(418, undefined), 'HTTP 418')
  })

  it('truncates very long messages', () => {
    const message = describeApiError(400, { error: { message: 'x'.repeat(1000) } })
    assert.equal(message, `${'x'.repeat(600)}…`)
  })
})

describe('generateImage', () => {
  const call = (overrides = {}) => generateImage({
    apiKey: KEY,
    baseUrl: BASE,
    model: 'gemini-3-pro-image',
    body: { hello: 'world' },
    signal: undefined,
    ...overrides,
  })

  it('posts to generateContent with the key header and returns the image', async () => {
    const calls = mockFetch(imageReply([
      { text: 'thinking...', thought: true },
      { text: ' Here you go ' },
      { inlineData: { mimeType: 'image/png', data: PNG_1X1 } },
    ]))
    const result = await call()
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, `${BASE}/v1/models/gemini-3-pro-image:generateContent`)
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.headers['x-goog-api-key'], KEY)
    assert.deepEqual(JSON.parse(calls[0].init.body), { hello: 'world' })
    assert.equal(result.mimeType, 'image/png')
    assert.equal(result.text, 'Here you go')
    assert.equal(result.finishReason, 'STOP')
    assert.deepEqual(imageDimensions(result.bytes), { width: 1, height: 1 })
  })

  it('accepts snake_case inline_data and defaults the mime type', async () => {
    mockFetch(imageReply([{ inline_data: { data: PNG_1X1 } }]))
    const result = await call()
    assert.equal(result.mimeType, 'image/png')
    assert.equal(result.text, undefined)
  })

  it('URL-encodes the model id', async () => {
    const calls = mockFetch(imageReply([{ inlineData: { data: PNG_1X1 } }]))
    await call({ model: 'gemini a/b' })
    assert.equal(calls[0].url, `${BASE}/v1/models/gemini%20a%2Fb:generateContent`)
  })

  it('turns 403 into an actionable error', async () => {
    mockFetch({ status: 403, body: { error: { code: 403, message: 'Method doesn\'t allow unregistered callers', status: 'PERMISSION_DENIED' } } })
    await assert.rejects(call(), {
      message: 'Method doesn\'t allow unregistered callers — the key is not allowed to use this model or API (enable the Generative Language API / check key restrictions)',
    })
  })

  it('turns 404 into an actionable error', async () => {
    mockFetch({ status: 404, body: { error: { code: 404, message: 'models/gemini-3-pro-image is not found', status: 'NOT_FOUND' } } })
    await assert.rejects(call(), /is not found — the model may not be available for this key; run nano_banana_models/)
  })

  it('reports a non-JSON error body', async () => {
    mockFetch({ status: 502, body: '<html>Bad Gateway</html>' })
    await assert.rejects(call(), /unexpected non-JSON response \(<html>Bad Gateway<\/html>\) — Gemini API side failure \(502 \)/)
  })

  it('wraps network failures but rethrows aborts', async () => {
    mockFetch(new TypeError('fetch failed'))
    await assert.rejects(call(), { message: `cannot reach the Gemini API at ${BASE}: fetch failed` })

    const abort = new DOMException('aborted', 'AbortError')
    mockFetch(abort)
    await assert.rejects(call(), error => error === abort)
  })

  it('reports a blocked prompt', async () => {
    mockFetch({ body: { promptFeedback: { blockReason: 'SAFETY' } } })
    await assert.rejects(call(), /blocked by the API \(SAFETY\); rephrase the prompt/)
  })

  it('reports a response without an image, with safety hint and model text', async () => {
    mockFetch(imageReply([{ text: 'I cannot draw that.' }], { finishReason: 'IMAGE_SAFETY' }))
    await assert.rejects(
      call(),
      { message: 'no image in the response (finishReason: IMAGE_SAFETY); the prompt or a reference image was refused by safety filters; model said: I cannot draw that.' },
    )
  })

  it('reports an empty response', async () => {
    mockFetch({ body: '' })
    await assert.rejects(call(), { message: 'no image in the response' })
  })
})

describe('listImageModels', () => {
  const call = () => listImageModels({ apiKey: KEY, baseUrl: BASE, signal: undefined })

  it('filters image models, follows pagination and fills in unlisted known models', async () => {
    const calls = mockFetch(
      {
        body: {
          models: [
            { name: 'models/gemini-3-pro-image', displayName: 'Gemini 3 Pro Image', description: 'pro', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/imagen-4', displayName: 'Imagen 4', supportedGenerationMethods: ['predict'] },
          ],
          nextPageToken: 'p2',
        },
      },
      { body: { models: [{ name: 'models/gemini-new-image', displayName: 'New Image' }] } },
    )
    const models = await call()

    assert.equal(calls.length, 2)
    assert.equal(calls[0].init.headers['x-goog-api-key'], KEY)
    assert.equal(new URL(calls[0].url).searchParams.get('pageSize'), '200')
    assert.equal(new URL(calls[0].url).searchParams.get('pageToken'), null)
    assert.equal(new URL(calls[1].url).searchParams.get('pageToken'), 'p2')

    const ids = models.map(model => model.id)
    assert.deepEqual(ids, [...ids].sort())
    assert.ok(!ids.includes('gemini-2.5-flash'))
    assert.ok(!ids.includes('imagen-4'))

    const pro = models.find(model => model.id === 'gemini-3-pro-image')
    assert.deepEqual(pro, { id: 'gemini-3-pro-image', label: 'Nano Banana Pro (Gemini 3 Pro Image)', description: 'pro', sizes: ['1K', '2K', '4K'] })

    assert.deepEqual(models.find(model => model.id === 'gemini-new-image'), { id: 'gemini-new-image', label: 'New Image' })

    const unlisted = models.find(model => model.id === 'gemini-nano-banana-2.1')
    assert.equal(unlisted.listed, false)
    assert.deepEqual(unlisted.sizes, ['1K', '2K', '4K'])
  })

  it('stops after five pages', async () => {
    const calls = mockFetch({ body: { models: [], nextPageToken: 'again' } })
    await call()
    assert.equal(calls.length, 5)
  })

  it('turns 403 into an actionable error', async () => {
    mockFetch({ status: 403, body: { error: { message: 'Forbidden', status: 'PERMISSION_DENIED' } } })
    await assert.rejects(call(), /Forbidden — the key is not allowed to use this model or API/)
  })
})

describe('imageDimensions', () => {
  it('reads PNG, JPEG and WebP headers', () => {
    assert.deepEqual(imageDimensions(Buffer.from(PNG_1X1, 'base64')), { width: 1, height: 1 })

    const jpeg = Uint8Array.from([
      0xff, 0xd8,
      0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
      0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x02, 0x58, 0x03, 0, 0, 0,
    ])
    assert.deepEqual(imageDimensions(jpeg), { width: 600, height: 300 })

    const webp = new Uint8Array(30)
    webp.set(Buffer.from('RIFF'), 0)
    webp.set(Buffer.from('WEBPVP8X'), 8)
    webp.set([0x3f, 0x01, 0x00, 0xc7, 0x00, 0x00], 24)
    assert.deepEqual(imageDimensions(webp), { width: 320, height: 200 })
  })

  it('returns undefined for unknown bytes', () => {
    assert.equal(imageDimensions(new Uint8Array(40)), undefined)
  })
})

it('lite is fixed at 1K', () => {
  assert.equal(resolveImageSize('gemini-3.1-flash-lite-image', undefined), '1K')
  assert.throws(() => resolveImageSize('gemini-3.1-flash-lite-image', '2K'), /supported sizes: 1K$/)
})
