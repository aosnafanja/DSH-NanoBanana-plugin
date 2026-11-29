/**
 * Test helpers: a local stand-in for the Gemini API.
 */
import { createServer } from 'node:http'

/** A 2x3 PNG (signature + IHDR is all the dimension reader needs). */
export function tinyPng(width = 2, height = 3) {
  const bytes = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0)
  bytes.writeUInt32BE(13, 8)
  bytes.write('IHDR', 12, 'ascii')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  return bytes
}

/**
 * Start a fake Gemini API that answers generateContent with a PNG and
 * models.list with one model. Records every request body.
 * @returns {Promise<{baseUrl: string, requests: object[], close: () => Promise<void>}>} server handle.
 */
export async function fakeGemini() {
  const requests = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', chunk => { raw += chunk })
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, key: req.headers['x-goog-api-key'], body: raw === '' ? undefined : JSON.parse(raw) })
      res.setHeader('content-type', 'application/json')
      if (req.headers['x-goog-api-key'] !== 'test-key') {
        res.statusCode = 400
        res.end(JSON.stringify({ error: { message: 'API key not valid', status: 'INVALID_ARGUMENT' } }))
        return
      }
      if (req.method === 'GET' && req.url.startsWith('/v1/models')) {
        res.end(JSON.stringify({ models: [{ name: 'models/gemini-3.1-flash-image', displayName: 'Flash Image', supportedGenerationMethods: ['generateContent'] }] }))
        return
      }
      res.end(JSON.stringify({
        candidates: [{
          finishReason: 'STOP',
          content: { parts: [{ text: 'here you go' }, { inlineData: { mimeType: 'image/png', data: tinyPng().toString('base64') } }] },
        }],
      }))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise(resolve => server.close(() => resolve())),
  }
}
