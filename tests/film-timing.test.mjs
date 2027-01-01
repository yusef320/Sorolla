import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const output = await build({
  entryPoints: ['src/film-timing.ts'],
  write: false,
  format: 'esm',
})
const { retimeLayers, retimePoint } = await import(
  'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64')
)

const cut = [
  { start: 1, end: 3 },
  { start: 5, end: 8 },
]
const track = {
  id: 'voice',
  source: 'narration',
  start: 2,
  trim: 0.5,
  duration: 5,
  volume: 0.7,
  muted: false,
}
const note = { id: 'ask', at: 5, x: 0.7, y: 0.3, body: 'Make this cobalt', sent: true }
const title = { id: 'intro', start: 2, end: 6, text: 'Intro', x: 0.3, y: 0.1, size: 5 }

test('A removed playhead position moves to its seam, clamped to the first and last retained frames', () => {
  const points = [0, 1, 1.25, 3, 4, 5, 6, 8, 10]
  assert.deepEqual(
    points.map((t) => retimePoint(t, cut)),
    [0, 0, 0.25, 2, 2, 2, 3, 5, 5],
  )
  assert.equal(retimePoint(2.876, undefined), 2.876)
})

test('Only surviving comments follow the new clip, preserving IDs for queued replies', () => {
  const comments = [0, 1, 2.5, 3, 4, 7.5, 8].map((at) => ({ ...note, at, id: String(at) }))
  comments.push(note)
  const result = retimeLayers({ duration: 9, comments }, cut, 5)
  assert.deepEqual(result.comments, [
    { ...note, at: 0, id: '1' },
    { ...note, at: 1.5, id: '2.5' },
    { ...note, at: 4.5, id: '7.5' },
    { ...note, at: 2 },
  ])
  result.comments.at(-1).sent = false
  assert.equal(note.sent, true)
})

test('One editable caption spans a join, and audio skips the removed samples with independent IDs', () => {
  const source = {
    duration: 9,
    overlays: [
      title,
      { ...title, id: 'drop', start: 3, end: 5 },
      { ...title, id: 'tail', start: 7, end: 9 },
    ],
    mix: [track, { ...track, id: 'drop', start: 3, duration: 2 }],
    sourceVolume: 0.35,
    sourceMuted: true,
  }
  const snapshot = structuredClone(source)
  const result = retimeLayers(source, cut, 5)
  assert.deepEqual(result.overlays, [
    { ...title, start: 1, end: 3 },
    { ...title, id: 'tail', start: 4, end: 5 },
  ])
  const [a, b] = result.mix.map((piece) => piece.id)
  assert.equal(new Set([a, b, track.id]).size, 3)
  assert.deepEqual(result.mix, [
    { ...track, id: a, start: 1, duration: 1 },
    { ...track, id: b, start: 2, trim: 3.5, duration: 2 },
  ])
  assert.equal(result.sourceMuted, true)
  assert.equal(result.sourceVolume, 0.35)
  assert.deepEqual(source, snapshot)
})

test('A color-only take preserves independent editable layers and adjacent selections leave sound intact', () => {
  const source = { duration: 9, comments: [note], overlays: [title], mix: [{ ...track, duration: 0.2 }] }
  const { duration, ...expected } = source
  for (const keep of [
    undefined,
    [
      { start: 0, end: 2.1 },
      { start: 2.1, end: 9 },
    ],
  ]) {
    const result = retimeLayers(source, keep, duration)
    for (const key of ['comments', 'overlays', 'mix']) {
      assert.deepEqual(result[key], expected[key])
      assert.notEqual(result[key][0], expected[key][0])
    }
  }
})

test('Trimming both ends and rounding the final encoded frame clips layers without stretching them', () => {
  const source = { duration: 9, comments: [note], overlays: [title], mix: [track] }
  const result = retimeLayers(source, [{ start: 4, end: 5.01 }], 1)
  assert.deepEqual(result.comments, [])
  assert.deepEqual(result.overlays, [{ ...title, start: 0, end: 1 }])
  assert.deepEqual(result.mix, [{ ...track, start: 0, trim: 2.5, duration: 1 }])
  assert.throws(() => retimeLayers(source, cut, NaN), /duration/)
})

test('A cut that exceeds eight audio layers fails without mutating the original', () => {
  const source = { duration: 9, mix: Array.from({ length: 5 }, (_, i) => ({ ...track, id: String(i) })) }
  const before = structuredClone(source)
  assert.throws(() => retimeLayers(source, cut, 5), /8 audio layers/)
  assert.deepEqual(source, before)
  source.mix.pop()
  assert.equal(retimeLayers(source, cut, 5).mix.length, 8)
})
