import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, readdir, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { fakeGemini, tinyPng } from './helpers.js'

const SERVER = fileURLToPath(new URL('../mcp/server.js', import.meta.url))

let gemini
let workspace
let child
let nextId = 1
const waiting = new Map()

function request(method, params) {
  const id = nextId++
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  return new Promise(resolve => waiting.set(id, resolve))
}

before(async () => {
  gemini = await fakeGemini()
  // realpath: on macOS tmpdir() is under /var, a symlink to /private/var, and the server reports resolved paths.
  workspace = await realpath(await mkdtemp(join(tmpdir(), 'nb-mcp-')))
  child = spawn(process.execPath, [SERVER], {
    cwd: workspace,
    env: { PATH: process.env.PATH, GEMINI_API_KEY: 'test-key', GEMINI_BASE_URL: gemini.baseUrl },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  createInterface({ input: child.stdout }).on('line', line => {
    const message = JSON.parse(line)
    waiting.get(message.id)?.(message)
    waiting.delete(message.id)
  })
})

after(async () => {
  child.stdin.end()
  await new Promise(resolve => child.on('exit', resolve))
  await gemini.close()
})

test('initialize negotiates a protocol and advertises tools', async () => {
  const reply = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } })
  assert.equal(reply.result.protocolVersion, '2025-06-18')
  assert.deepEqual(reply.result.capabilities.tools, { listChanged: false })
  assert.equal(reply.result.serverInfo.name, 'nano-banana')
  const { instructions } = reply.result
  assert.match(instructions, /Defaults: model lite \(2\.1 with references\), size 1K\./)
  assert.match(instructions, /which aspect ratio/)
  assert.match(instructions, /Do not guess and do not generate before the answer/)
  assert.match(instructions, /final version with the pro model/)
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
  const unknown = await request('initialize', { protocolVersion: '1999-01-01' })
  assert.equal(unknown.result.protocolVersion, '2025-11-25')
})

test('tools/list exposes the same two tools as the DSH plugin', async () => {
  const reply = await request('tools/list', {})
  const names = reply.result.tools.map(tool => tool.name)
  assert.deepEqual(names, ['nano_banana', 'nano_banana_models'])
  const generation = reply.result.tools[0].inputSchema
  assert.deepEqual(generation.required, ['prompt'])
  assert.ok(generation.properties.references)
  assert.match(reply.result.tools[0].description, /never switch to pro or above 1K on your own/)
  assert.match(generation.properties.model.description, /Default: lite/)
  assert.match(generation.properties.size.description, /Default 1K/)
})

test('nano_banana generates, saves into the workspace, and returns the image inline', async () => {
  const reply = await request('tools/call', { name: 'nano_banana', arguments: { prompt: 'Кот на пляже', size: '1K' } })
  const { content, structuredContent, isError } = reply.result
  assert.equal(isError, undefined)
  assert.match(structuredContent.relativePath, /^outputs\/nano-banana\/kot-na-plyazhe-\d{6}-\d{6}\.png$/)
  assert.equal(structuredContent.width, 2)
  assert.equal(structuredContent.height, 3)
  assert.equal(structuredContent.text, 'here you go')
  assert.equal(content[0].type, 'text')
  assert.match(content[0].text, /<path>.*kot-na-plyazhe/)
  assert.equal(content[1].type, 'image')
  assert.equal(content[1].mimeType, 'image/png')
  assert.deepEqual(Buffer.from(content[1].data, 'base64'), tinyPng())
  assert.deepEqual(await readFile(structuredContent.path), tinyPng())
  const body = gemini.requests.at(-1).body
  assert.equal(body.generationConfig.imageConfig.imageSize, '1K')
})

test('references are sent inline and named files never clobber each other', async () => {
  await writeFile(join(workspace, 'ref.png'), tinyPng(5, 5))
  const first = await request('tools/call', { name: 'nano_banana', arguments: { prompt: 'edit', references: ['ref.png'], path: 'out/same.png' } })
  const second = await request('tools/call', { name: 'nano_banana', arguments: { prompt: 'edit', path: 'out/same.png' } })
  assert.equal(first.result.structuredContent.relativePath, 'out/same.png')
  assert.equal(second.result.structuredContent.relativePath, 'out/same-2.png')
  assert.deepEqual(first.result.structuredContent.references, [join(workspace, 'ref.png')])
  // Drafts with references use the main model, not lite.
  assert.equal(first.result.structuredContent.model, 'gemini-nano-banana-2.1')
  const sent = gemini.requests.at(-2).body.contents[0].parts
  assert.equal(sent[1].inline_data.mime_type, 'image/png')
  assert.deepEqual((await readdir(join(workspace, 'out'))).sort(), ['same-2.png', 'same.png'])
})

test('a model-chosen path outside the workspace is refused as a tool error', async () => {
  const reply = await request('tools/call', { name: 'nano_banana', arguments: { prompt: 'x', path: '../escape.png' } })
  assert.equal(reply.result.isError, true)
  assert.match(reply.result.content[0].text, /must stay inside/)
})

test('bad arguments surface as tool errors, unknown tools as protocol errors', async () => {
  const missing = await request('tools/call', { name: 'nano_banana', arguments: { prompt: 'x', references: ['nope.png'] } })
  assert.equal(missing.result.isError, true)
  assert.match(missing.result.content[0].text, /file not found/)
  const size = await request('tools/call', { name: 'nano_banana', arguments: { prompt: 'x', model: 'pro', size: '512' } })
  assert.match(size.result.content[0].text, /does not support size/)
  const unknown = await request('tools/call', { name: 'nope', arguments: {} })
  assert.equal(unknown.error.code, -32602)
  const method = await request('resources/list', {})
  assert.equal(method.error.code, -32601)
})

test('nano_banana_models lists advertised and catalogue models', async () => {
  const reply = await request('tools/call', { name: 'nano_banana_models', arguments: {} })
  assert.match(reply.result.content[0].text, /gemini-3\.1-flash-image/)
  assert.match(reply.result.content[0].text, /not advertised/)
  assert.ok(reply.result.structuredContent.count >= 5)
})

test('a missing key is reported with setup guidance', async () => {
  const { callTool, settingsFromEnv } = await import('../mcp/server.js')
  const result = await callTool(settingsFromEnv({}), 'nano_banana', { prompt: 'x' }, new AbortController().signal)
  assert.equal(result.isError, true)
  assert.match(result.content[0].text, /GEMINI_API_KEY environment variable/)
})

test('the Claude Code plugin option wins over the environment, unset options fall back', async () => {
  const { settingsFromEnv } = await import('../mcp/server.js')
  assert.equal(settingsFromEnv({ NANO_BANANA_PLUGIN_API_KEY: 'plugin', GEMINI_API_KEY: 'env' }).apiKey(), 'plugin')
  assert.equal(settingsFromEnv({ NANO_BANANA_PLUGIN_API_KEY: '', GEMINI_API_KEY: 'env' }).apiKey(), 'env')
  assert.equal(settingsFromEnv({ NANO_BANANA_PLUGIN_API_KEY: '${user_config.gemini_api_key}', GEMINI_API_KEY: 'env' }).apiKey(), 'env')
  assert.equal(settingsFromEnv({ NANO_BANANA_PLUGIN_API_KEY: '${user_config.gemini_api_key}' }).apiKey(), undefined)
})
