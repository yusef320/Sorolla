import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const output = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export { phoneViewport } from './src/device-metrics'
      export { setDevice } from './src/device-layout'
      export { migrate } from './src/model'
      export { namedVersion, previewVersion } from './src/versions'
    `,
  },
  bundle: true,
  write: false,
  format: 'esm',
  loader: { '.jpg': 'empty', '.svg': 'empty', '.png': 'empty' },
  define: { localStorage: 'undefined' },
})
const { phoneViewport, setDevice, migrate, namedVersion, previewVersion } = await import(
  'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64')
)

const phone = { w: 390, h: 844 }
const laptop = { w: 1440, h: 900 }
const tablet = { w: 1180, h: 820 }
const board = () => ({
  ...phone,
  device: 'none',
  id: 'one',
  name: 'Cover',
  x: -40,
  y: 58,
  html: '<b>Original</b>',
  pins: [],
})
function fixture(kind, frame, history = []) {
  const versions = { items: history.map((v) => ({ design: 'd', frame: frame.id, ...v })), media: {} }
  const data = { designs: [{ kind, frames: [frame], id: 'd' }] }
  return { welcome: 2, projects: [{ workspaces: [{ versions, data }] }] }
}

test('Switching devices and reopening preserves content and restores size and automatic placement', () => {
  const original = board()
  const neighbor = Object.freeze({ ...board(), id: 'two', x: 440 })
  const frame = structuredClone(original)
  setDevice(frame, 'macbook', [neighbor], laptop)
  assert.notEqual(frame.x, original.x)
  assert.equal(frame.html, original.html)
  setDevice(frame, 'ipad', [neighbor], tablet)
  setDevice(frame, 'notch', [neighbor], { w: 377, h: 715 })
  setDevice(frame, 'iphone')
  frame.html = '<b>Edited</b>'
  frame.pins.push({ id: 'new', body: 'Review' })
  const reopened = JSON.parse(JSON.stringify(frame))
  assert.equal(migrate(fixture('prototype', reopened)), false)
  setDevice(reopened, 'none')
  assert.deepEqual(reopened, { ...original, html: frame.html, pins: frame.pins })
})

test('Removing all frames restores their own geometry, including a rotated preset', () => {
  const screens = [board(), { ...board(), id: 'two', x: 500, ...laptop }]
  const before = structuredClone(screens)
  setDevice(screens[0], 'ipad', [screens[1]], tablet)
  setDevice(screens[1], 'iphone', [screens[0]], phone)
  for (const screen of screens) setDevice(screen, 'none')
  assert.deepEqual(screens, before)
})

test('Keep size and explicit changes to position or dimensions survive removal', () => {
  const a = board()
  setDevice(a, 'macbook', [], laptop)
  setDevice(a, 'none', [], 'keep')
  assert.deepEqual(a, { ...board(), ...laptop })
  const b = board()
  setDevice(b, 'ipad', [], tablet)
  b.x = 123
  b.y = -432
  setDevice(b, 'none')
  assert.deepEqual(b, { ...board(), x: 123, y: -432 })
  const c = board()
  setDevice(c, 'macbook', [], laptop)
  c.w = 1337
  setDevice(c, 'ipad', [], tablet)
  setDevice(c, 'none')
  assert.deepEqual(c, { ...board(), ...laptop, w: 1337 })
})

test('Named version metadata retains the original geometry after serialization', () => {
  const frame = board()
  setDevice(frame, 'ipad', [], tablet)
  const versions = JSON.parse(JSON.stringify(namedVersion({}, 'd', frame, 'Tablet review')))
  const saved = previewVersion({ versions }, versions.items[0])
  setDevice(saved, 'none')
  assert.deepEqual(saved, board())
})

test('Legacy slide cleanup restores only its own recorded size, including after removal', () => {
  for (const device of ['iphone', 'none', undefined]) {
    const frame = { ...board(), device }
    const state = fixture('slides', frame, [
      { ...phone, device: 'iphone' },
      { frame: 'two', ...tablet },
      { design: 'other', ...phone },
      { w: 1472, h: 828 },
    ])
    assert.equal(migrate(state), true)
    assert.equal(frame.device, undefined)
    assert.deepEqual([frame.w, frame.h, frame.html], [1472, 828, board().html])
    assert.equal(migrate(state), false)
  }
})

test('Legacy cleanup never guesses after manual resizing or without matching history', () => {
  for (const history of [
    [],
    [{ ...laptop }],
    [{ ...tablet }, { ...phone, device: 'iphone' }, { ...laptop }],
    [{ ...phone, device: 'ipad' }, { ...laptop }],
  ]) {
    const frame = board()
    migrate(fixture('slides', frame, history))
    assert.equal(frame.device, undefined)
    assert.deepEqual([frame.w, frame.h], [phone.w, phone.h])
  }
})

test('Long phone pages scroll within the preset without resizing the saved design', () => {
  const page = { device: 'iphone', w: 390, h: 1420 }
  assert.equal(phoneViewport(page).h, 844)
  assert.equal(page.h, 1420)
  assert.equal(phoneViewport({ ...page, device: 'notch', w: 375 }).h, 812)
  for (const other of [
    { ...page, device: 'none' },
    { ...page, h: 790 },
    { ...page, w: 844, h: 390 },
  ])
    assert.equal(phoneViewport(other), other)
})

test('Imported pitch artboards become slides once, respecting explicit choices and preserving frames', () => {
  const state = fixture('website', { ...board(), w: 1600, h: 900, name: 'Studio cover' })
  const design = state.projects[0].workspaces[0].data.designs[0]
  design.name = 'Studio — VC pitch, pre-seed-project'
  design.frames.push({ ...design.frames[0], name: 'Product', x: 1680, id: 'two' })
  assert.equal(migrate(state), false)
  design.claude = { files: [] }
  const before = structuredClone(design.frames)
  assert.equal(migrate(state), true)
  assert.equal(design.kind, 'slides')
  assert.deepEqual(
    design.frames,
    before.map(({ device, ...rest }) => rest),
  )
  assert.equal(migrate(state), false)
  design.kind = 'website'
  design.manualFormat = true
  assert.equal(migrate(state), false)
  delete design.manualFormat
  design.name = 'Studio website'
  assert.equal(migrate(state), false)
})
