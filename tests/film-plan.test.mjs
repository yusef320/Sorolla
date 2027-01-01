import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { build } from 'esbuild'

const output = await build({
  stdin: {
    contents: `export * from './src/film-plan'
    export {buildPrompt, parseAnswer} from './src/assistant'`,
    resolveDir: process.cwd(),
  },
  loader: { '.jpg': 'empty', '.png': 'empty', '.svg': 'empty' },
  platform: 'node',
  bundle: true,
  write: false,
  format: 'esm',
})
const { cutPlan, keptDuration, parseFilmEdit, buildPrompt, parseAnswer } = await import(
  'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64')
)

const id = randomUUID()
const clip = { id, duration: 5, design: 'reel', kind: 'video', stage: 'ready' }
const action = { clip: id, recolor: [{ from: '#247dda', to: '#ba4523' }] }
const piece = (start, end) => ({ start, end })

test('Single-track edits preserve the timeline and target complementary ranges', () => {
  for (const track of ['audio', 'video']) {
    const cut = cutPlan(clip, [1, 3], false, track)
    const keep = cutPlan(clip, [1, 3], true, track)
    assert.deepEqual(cut, { id, track, keep: [piece(0, 1), piece(3, 5)] })
    assert.deepEqual(keep, { id, track, keep: [piece(1, 3)] })
    for (const plan of [cut, keep]) assert.equal(keptDuration(plan, 5), 5)
  }
})

test('Removing a selection and keeping a selection produce complementary non-destructive edits', () => {
  const cut = cutPlan(clip, [1, 3], false)
  const trim = cutPlan(clip, [1, 3], true)
  assert.deepEqual(cut.keep, [piece(0, 1), piece(3, 5)])
  assert.deepEqual(trim.keep, [piece(1, 3)])
  assert.equal(keptDuration(cut, 5) + keptDuration(trim, 5), 5)
  assert.deepEqual(cutPlan(clip, [0, 3], false), { id, keep: [piece(3, 5)] })
  assert.deepEqual(cutPlan(clip, [3, 5], false), { id, keep: [piece(0, 3)] })
  assert.throws(() => cutPlan(clip, [0, 5], false))
  assert.throws(() => cutPlan(clip, [0, 5], true))
  assert.throws(() => cutPlan(clip, [2, 2.01], true))
})

test('A provider can restrict color by time and region and cut the clip in one render', () => {
  const recolor = [
    { ...action.recolor[0], start: 1, end: 3, region: { x: 0.1, y: 0.7, w: 0.5, h: 0.2 }, tolerance: 17 },
  ]
  const keep = [piece(1, 4)]
  assert.deepEqual(parseFilmEdit({ clip: id, keep, recolor }, id, 5), { id, keep, recolor })
})

test('Malformed intervals, wrong clips, unexpected fields and unsafe color inputs cannot be rendered', () => {
  for (const payload of [
    { ...action, clip: randomUUID() },
    { ...action, id },
    { ...action, file: 'movie.mp4' },
    { clip: id, keep: [piece(0, 5)] },
    { clip: id, keep: [piece(1, 3), piece(2, 5)] },
    { clip: id, keep: [piece(0, 6)] },
    { clip: id, keep: [piece(0, Infinity)] },
    { clip: id, recolor: [{ ...action.recolor[0], to: 'red' }] },
    { clip: id, recolor: [{ ...action.recolor[0], tolerance: 90 }] },
    { clip: id, recolor: [{ ...action.recolor[0], region: { x: 0.2, y: 0.8, w: 1, h: 1 } }] },
  ])
    assert.throws(() => parseFilmEdit(payload, id, 5))
})

test('Only a current video request can return a film edit, and it cannot include a second action', () => {
  const c = {
    id: 'chat',
    designId: 'reel',
    provider: 'Codex',
    messages: [{ role: 'user', text: 'Turn the blue area red.' }],
  }
  const w = {
    id: 'work',
    name: 'Studio',
    thread: c.id,
    chats: [c],
    active: 'reel',
    activeVideo: { reel: id },
    media: [clip],
    data: { designs: [{ id: 'reel', name: 'Reel', kind: 'video', frames: [] }], assets: [] },
  }
  const raw = (extra = {}) => JSON.stringify({ answer: 'Changed the color.', filmEdit: action, ...extra })
  const prompt = buildPrompt(w, c, undefined, [])
  assert.match(prompt, /"filmInstructions"/)
  assert.deepEqual(parseAnswer(w, raw(), prompt).filmEdit, { id, recolor: action.recolor })
  assert.equal(parseAnswer(w, raw()).role, 'error')
  for (const key of ['timeline', 'motion', 'media', 'revision', 'create'])
    assert.equal(parseAnswer(w, raw({ [key]: {} }), prompt).role, 'error')
  w.activeVideo.reel = randomUUID()
  assert.equal(parseAnswer(w, raw(), prompt).role, 'error')
})
