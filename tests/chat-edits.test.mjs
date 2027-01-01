import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

// No Electron, provider credentials, home directory or native window.
const result = await build({
  entryPoints: ['src/chat-edits.ts'],
  loader: { '.jpg': 'empty' },
  platform: 'node',
  bundle: true,
  write: false,
  format: 'esm',
})
const { acceptChanges, patchScreens } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
)

function fixture() {
  const frames = ['first', 'second'].map((id) => ({
    id,
    html: '<p data-s="leaf">Original</p>',
    w: 600,
    h: 800,
    pins: [],
  }))
  const thread = { id: 'author', designId: 'original', messages: [] }
  const folder = {
    active: 'original',
    thread: thread.id,
    chats: [thread],
    data: { designs: [{ id: 'original', frames }] },
  }
  const message = {
    role: 'assistant',
    text: 'Updated',
    proposals: frames.map((f) => ({
      frame: f.id,
      before: f.html,
      after: '<p>Edited</p>',
      w: f.w,
      h: f.h,
    })),
  }
  const allowed = new Set(frames.map((f) => f.id))
  return { folder, thread, frames, message, allowed }
}

test('a valid batch applies once, then supports undo and redo', () => {
  const { folder, thread, frames, message, allowed } = fixture()
  acceptChanges(folder, thread, message, allowed)
  assert.equal(message.applied, true)
  assert.ok(frames.every((f) => f.html === '<p>Edited</p>'))
  assert.equal(patchScreens(folder, message), false)
  assert.equal(patchScreens(folder, message, true), true)
  assert.ok(frames.every((f) => f.html.includes('Original')))
  assert.equal(patchScreens(folder, message), true)
})

test('one resized, edited or newly commented frame invalidates the entire batch permanently', () => {
  for (const change of [{ w: 440 }, { html: 'newer' }, { pins: [{ target: 'leaf' }] }]) {
    const { folder, thread, frames, message, allowed } = fixture()
    const original = structuredClone(frames[1])
    Object.assign(frames[1], change)
    const snapshot = structuredClone(frames)
    acceptChanges(folder, thread, message, allowed)
    assert.deepEqual(frames, snapshot)
    assert.equal(message.skipped, true)
    frames[1] = original
    assert.equal(patchScreens(folder, message), false)
  }
})

test('a missing target authorization rejects even the in-scope frame', () => {
  const { folder, thread, frames, message } = fixture()
  acceptChanges(folder, thread, message, new Set(['first']))
  assert.equal(message.role, 'error')
  assert.ok(frames.every((f) => f.html.includes('Original')))
})

test('a background creation attaches only to the requesting conversation', () => {
  const { folder, thread } = fixture()
  folder.thread = 'another'
  thread.creating = 'slides'
  const message = { role: 'assistant', creation: { id: 'deck', frames: [] } }
  acceptChanges(folder, thread, message, new Set())
  assert.equal(folder.active, 'original')
  assert.equal(folder.thread, 'another')
  assert.equal(thread.designId, 'deck')
  assert.equal(folder.designThreads.deck, thread.id)
  assert.equal(thread.creating, undefined)
  assert.equal(folder.data.designs.length, 2)
})
