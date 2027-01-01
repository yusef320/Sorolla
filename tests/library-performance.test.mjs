import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { freeze, produce } from 'immer'

const result = await build({
  stdin: {
    contents: "export * from './src/undo'; export * from './src/media-storage'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})
const { serializeState, mediaReplacer, nextStep, overlaps, applyStep, forget } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
)

test('Large library saves reuse unchanged frames and preserve every field and media reference', () => {
  const generated = '3ea5faaa-8c43-4af4-8de0-123456789abc'
  const html = '<main title="あ">🪴 / photos\n</main>'.repeat(48)
  const frame = { id: 'one', pins: [], html }
  const asset = { id: 'media-' + generated, generated, data: 'data:image/png;base64,abc' }
  const design = { id: 'first', frames: [frame], name: 'One', dropped: undefined }
  const folder = {
    id: 'f',
    data: { designs: [design], assets: [asset, { ...asset, id: 'manual' }], styles: [] },
    chats: [{ draft: '', messages: [{ text: html }] }],
    versions: { items: [frame], media: { file: html } },
    future: { more: true },
    'key"\\': '\ud800',
    toString: 'value',
  }
  const raw = {
    version: 1,
    projects: [{ id: 'p', workspaces: [folder] }],
    current: 'f',
    welcome: undefined,
  }
  const check = (state) => assert.equal(serializeState(state), JSON.stringify(state, mediaReplacer))
  check(raw)
  frame.html += ' still mutable'
  check(raw)
  let state = freeze(raw, true)
  check(state)
  for (const change of [
    (f) => {
      f.chats[0].draft = 'new prompt'
    },
    (f) => {
      f.data.designs[0].frames[0].html = '<main>Changed</main>'
    },
    (f) => {
      f.versions.items.unshift(f.data.designs[0].frames[0])
    },
    (f) => {
      delete f.versions
      f.data.assets.reverse()
    },
    (f) => {
      f.data.assets.length = 0
      f.chats = []
    },
  ]) {
    state = produce(state, (draft) => change(draft.projects[0].workspaces[0]))
    check(state)
  }
  assert.equal(serializeState(raw), JSON.stringify(raw, mediaReplacer))
  // Check work counts independently of CPU speed.
  let reads = 0
  const frames = Array.from({ length: 500 }, (_, i) =>
    Object.freeze({
      id: String(i),
      get html() {
        reads++
        return html
      },
    }),
  )
  const w = { ...folder, data: { ...folder.data, designs: [{ ...design, frames }] } }
  const library = { ...raw, projects: [{ workspaces: [w] }] }
  serializeState(library)
  assert.equal(reads, 500)
  frames[8] = { id: '8', html: 'new' }
  const saved = serializeState(library)
  assert.equal(reads, 500)
  assert.equal(saved, JSON.stringify(library, mediaReplacer))
})

test('Saving a shallow-frozen frame preserves later edits and unreadable media IDs keep their bytes', () => {
  const pin = { body: 'Before' }
  const frame = Object.freeze({ html: 'a'.repeat(600), pins: Object.freeze([pin]) })
  const generated = 'a'.repeat(36)
  const asset = { id: 'media-' + generated, generated, data: 'data:image/png;base64,AAAA' }
  const data = { designs: [{ frames: [frame] }], assets: [asset] }
  const state = { projects: [{ workspaces: [{ data, chats: [] }] }] }
  serializeState(state)
  pin.body = 'After'
  const saved = JSON.parse(serializeState(state)).projects[0].workspaces[0].data
  assert.equal(saved.designs[0].frames[0].pins[0].body, 'After')
  assert.equal(saved.assets[0].data, asset.data)
})

test('Undo skips unrelated edits and moving a design invalidates only its own cached steps', () => {
  let reads = 0
  const designs = Array.from({ length: 500 }, (_, i) => ({
    get id() {
      reads++
      return String(i)
    },
    frames: [],
  }))
  let live = { designs, assets: [], styles: [] }
  const steps = []
  for (let n = 0; n < 50; n++) {
    const before = live
    const next = live.designs.slice()
    next[n] = { id: String(n), name: 'New name', frames: [] }
    live = { ...live, designs: next }
    steps.push({ before, after: live, from: String(n), to: String(n) })
  }
  assert.equal(nextStep(steps, live, '0', false), 0)
  assert.ok(reads < 150000, 'a lookup should take linear work per step')
  assert.equal(overlaps(steps[0], steps[1]), false)
  assert.equal(overlaps(steps[0], steps[0]), true)
  assert.equal(forget(steps[0], '0'), undefined)
  const moved = forget(steps[1], '0')
  assert.equal(moved.before.designs.length, 499)
  assert.equal(nextStep([moved], live, '1', false), 0)
  const undone = applyStep(steps[0], live, '0', false)
  assert.equal(undone.designs[0], designs[0])
  assert.equal(undone.designs[1], live.designs[1])
  assert.equal(applyStep(steps[0], undone, '0', true).designs[0], live.designs[0])
})
