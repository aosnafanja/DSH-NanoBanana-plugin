import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'
import { fakeGemini, tinyPng } from './helpers.js'

let gemini
let workspace
const tools = new Map()
const services = {}

before(async () => {
  gemini = await fakeGemini()
  workspace = await mkdtemp(join(tmpdir(), 'nb-dsh-'))
  services.credentials = { resolve: async keyName => (keyName === 'GEMINI_API_KEY' ? { value: 'test-key' } : undefined) }
  services.workingDirectory = { ensure: async () => workspace }
  services.attachments = {
    saveImage: async ({ data, mediaType, name }) => ({ attachmentId: 'att-1', mediaType, bytes: data.byteLength, width: 2, height: 3, name }),
  }
  const ctx = {
    get: key => services[key],
    tools: { register: tool => { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
  }
  apply(ctx, { baseUrl: gemini.baseUrl })
})

after(() => gemini.close())

const exec = () => ({ agent: {}, signal: new AbortController().signal })

test('registers both tools with the shared schema', () => {
  assert.deepEqual([...tools.keys()], ['nano_banana', 'nano_banana_models'])
  assert.deepEqual(tools.get('nano_banana').parameters.required, ['prompt'])
})

test('generates into the Session workspace and renders the attachment', async () => {
  const tool = tools.get('nano_banana')
  const value = await tool.execute({ prompt: 'Sunset over dunes' }, exec())
  assert.match(value.relativePath, /^outputs\/nano-banana\/sunset-over-dunes-\d{6}-\d{6}\.png$/)
  assert.deepEqual(await readFile(value.path), tinyPng())
  assert.equal(value.image.attachmentId, 'att-1')
  const rendered = tool.output.render({}, value)
  assert.match(rendered[0].text, /<relative>outputs\/nano-banana\/sunset/)
  assert.equal(rendered[1].attachment.attachmentId, 'att-1')
  // Drafts default to the cheapest model at 1K.
  assert.match(gemini.requests.at(-1).url, /gemini-3\.1-flash-lite-image:generateContent/)
  assert.equal(gemini.requests.at(-1).body.generationConfig.imageConfig.imageSize, '1K')
})

test('tool description asks for the aspect ratio first and offers pro only at the end', () => {
  const { description } = tools.get('nano_banana')
  assert.match(description, /which aspect ratio/)
  assert.match(description, /passing the previous result as a reference/)
  assert.match(description, /pro model at 2K or 4K/)
})

test('model listing renders the shared text', async () => {
  const tool = tools.get('nano_banana_models')
  const value = await tool.execute({}, exec())
  assert.match(tool.output.render({}, value)[0].text, /configured default: lite, with references: 2\.1/)
})
