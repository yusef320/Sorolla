import test from 'node:test'
import { library } from './fixtures/library-worker.mjs'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Synthetic files in a temporary folder. No Electron, provider or real library.
async function load(entry) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    loader: { '.jpg': 'empty', '.png': 'empty' },
    platform: 'node',
    bundle: true,
    write: false,
    format: 'esm',
  })
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
}

test('Folder imports reject duplicate paths and keep matching names in separate folders', async () => {
  const { readFolder } = await load('src/claude-design/folder.ts')
  const file = (name, relative) => Object.assign(new File(['<h1>Page</h1>'], name), { relative })
  await assert.rejects(readFolder([file('Café.html'), file('Cafe\u0301.html')]), /same path/)
  const { files } = await readFolder([file('a.html', 'one/a.html'), file('a.html', 'two/a.html')])
  assert.deepEqual([...files.keys()], ['one/a.html', 'two/a.html'])
})

test('replies wrapped in prose, fences or raw line breaks still yield their object', async () => {
  const { readAnswer, partialAnswer } = await load('src/answer-json.ts')
  const value = { answer: 'Use {braces} and "quotes" and ``` here', edits: [{ id: 'a', text: '}' }] }
  const json = JSON.stringify(value)
  for (const text of [
    json,
    '```json\n' + json + '\n```',
    'Here you go:\n\n' + json,
    json + '\n\nAnything else?',
    'Sure.\n```json\n' + json,
    JSON.stringify(value, null, 2),
  ])
    assert.deepEqual(readAnswer(text).value, value)
  assert.deepEqual(readAnswer('{"answer":"one\ntwo\tthree"}').value, { answer: 'one\ntwo\tthree' })
  assert.equal(readAnswer('Use a 12px gap, like {gap: 12px}.'), undefined)
  assert.throws(() => readAnswer(json.slice(0, -4)), /cut off/)

  assert.equal(partialAnswer('Here you go'), 'Here you go')
  assert.equal(partialAnswer('```js'), '')
  assert.equal(partialAnswer('Here you go: {"answer":"Mov'), 'Mov')
  assert.equal(partialAnswer('{"edits":[{"id":"a"'), '')
})

test('A complete edit inside an incomplete or multi-part reply is never applied on its own', async () => {
  const { readAnswer } = await load('src/answer-json.ts')
  const edit = JSON.stringify({ answer: 'Updated', edits: [{ frame: 'home', id: 'hero', text: 'Tide' }] })
  for (const text of [
    '[' + edit,
    '{"result":' + edit,
    '[{"draft":true},' + edit,
    '[' + edit + ',{"answer":"More","edits":[',
    'Here you go.\n```json\n[\n  ' + edit + ',',
  ])
    assert.throws(() => readAnswer(text), /cut off/)
  assert.throws(() => readAnswer('[' + edit + ',' + edit + ']'), /single reply/)
  assert.throws(() => readAnswer(edit + '\n' + edit), /single reply/)
  assert.deepEqual(readAnswer('[Draft] ' + edit).value, JSON.parse(edit))
})

test('Draft progress uses structural frame names and send-time positions only', async () => {
  const { outputStage, stageReader } = await load('src/output-stage.ts')
  const active = { unit: 'slide', ids: ['a', 'b', 'c', 'd', 'e'] }
  const fake = JSON.stringify('Use "frames":[{"name":"Hidden"}]')
  const raw = '{"answer":' + fake + ',"revision":{"frames":[{"id":"c","name":"A \\"Title\\"","html":' + fake
  assert.equal(outputStage(raw, active).frameName, 'A "Title"')
  const incremental = stageReader()
  for (const message of [
    raw,
    raw.replace('Title', 'Changed'),
    'unstructured',
    '{"create":{"frames":[{"name":"Next"}]}}',
    '{'.repeat(100),
  ]) {
    for (let i = 1; i <= message.length; i++) {
      const partial = message.slice(0, i)
      assert.deepEqual(incremental(partial, active), outputStage(partial, active))
    }
  }
  assert.equal(outputStage(raw, active).amount, 'Slide 3 of 5')
  assert.equal(outputStage(raw + '},{"id":"a","name":"Unfinished', active).frameName, '')
  assert.equal(outputStage(raw + '},{"name":"New"}', active).amount, 'Frame 2')
  assert.equal(
    outputStage('{"edits":[{"frame":"e","style":{"frame":"c"}}', active).amount,
    'Slide 5 of 5 · Edit 1',
  )
  assert.equal(
    outputStage('{"create":{"frames":[{"name":"Cover","source":{"name":"Hidden"}}]}}').frameName,
    'Cover',
  )
  assert.equal(outputStage('{"create":{"frames":[{"name":"<body>hidden</body>"}]}}').frameName, '')
})

test('undo follows the open design and keeps work added outside its history', async () => {
  const { applyStep, nextStep, overlaps } = await load('src/undo.ts')
  const design = (id, html) => ({ id, frames: [{ id: id + '1', html }] })
  const data = (designs, assets = []) => ({ designs, assets, styles: [] })
  const a = design('a', '1'),
    a2 = design('a', '2'),
    b = design('b', '1'),
    b2 = design('b', '2')
  const one = data([a, b])
  const two = { ...one, designs: [a2, b] }
  const three = { ...two, designs: [a2, b2] }
  const steps = [
    { before: one, after: two, from: 'a', to: 'a' },
    { before: two, after: three, from: 'b', to: 'b' },
  ]
  assert.equal(nextStep(steps, three, 'a', false), 0)
  assert.equal(nextStep(steps, three, 'b', false), 1)
  assert.equal(overlaps(steps[0], steps[1]), false)

  const video = design('video', 'movie')
  const live = data([...three.designs, video], [{ id: 'upload' }])
  const undone = applyStep(steps[0], live, 'a', false)
  assert.deepEqual(undone.designs, [a, b2, video])
  assert.deepEqual(undone.assets, live.assets)
  assert.deepEqual(applyStep(steps[0], undone, 'a', true).designs, [a2, b2, video])

  const removal = { before: three, after: { ...three, designs: [a2] }, from: 'b', to: 'a' }
  assert.equal(nextStep([removal], removal.after, 'a', false), 0)
  assert.deepEqual(applyStep(removal, removal.after, 'a', false).designs, [a2, b2])
})

test('a chat edit and a manual edit to one component source combine by line', async () => {
  const { mergeText } = await load('src/merge-edits.ts')
  const before = 'one\ntwo\nthree\nfour\n'
  assert.equal(
    mergeText(before, 'ONE\ntwo\nthree\nfour\n', 'one\ntwo\nthree\nFOUR!\n'),
    'ONE\ntwo\nthree\nFOUR!\n',
  )
  assert.equal(
    mergeText(before, 'one\nthree\nfour\n', 'one\ntwo\nthree\nfour\nfive\n'),
    'one\nthree\nfour\nfive\n',
  )
  assert.equal(mergeText(before, 'one\nTwo\nthree\nfour\n', 'one\ntwO\nthree\nfour\n'), undefined)
  assert.equal(mergeText(before, before, 'x'), 'x')
  assert.equal(mergeText(before, 'x', before), 'x')
})

test('a design that leaves a folder takes its undo steps with it', async () => {
  const { forget } = await load('src/undo.ts')
  const data = (...ids) => ({ designs: ids.map((id) => designs[id]), assets: [], styles: [] })
  const designs = Object.fromEntries(['a', 'a2', 'b', 'b2'].map((id) => [id, { id: id[0], name: id }]))
  const only = { before: data('a', 'b'), after: data('a2', 'b'), from: 'a', to: 'a' }
  assert.equal(forget(only, 'a'), undefined)
  const both = { before: data('a', 'b'), after: data('a2', 'b2'), from: 'a', to: 'b' }
  const left = forget(both, 'a')
  assert.deepEqual([left.before.designs, left.after.designs], [[designs.b], [designs.b2]])
  assert.deepEqual([left.from, left.to], ['b', 'b'])
  assert.equal(forget(left, 'a'), left)
})

test('native imports preserve design bytes and apply image and size limits', async (t) => {
  const { readImport } = await load('desktop/import-file.ts')
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-import-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const bytes = Buffer.from([0, 1, 0x80, 0xfe, 0xff])
  const image = join(dir, 'File.JPG')
  const html = join(dir, 'File.html')
  writeFileSync(image, bytes)
  writeFileSync(html, Buffer.alloc(3 * 1024 * 1024 + 1))
  const design = await readImport(image, false)
  assert.equal(design.name, 'File.JPG')
  assert.deepEqual(design.data, bytes)
  assert.equal((await readImport(image, true)).data, 'data:image/jpeg;base64,' + bytes.toString('base64'))
  await assert.rejects(readImport(html, false), /under 3 MB/)
  await assert.rejects(readImport(html, true), /Unsupported image/)
  await assert.rejects(readImport(dir, false), /regular file/)
})

test('a damaged library opens its backup and never overwrites it', async (t) => {
  const { loadLibrary, saveLibrary } = await load('desktop/library.ts')
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-library-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'studio.json')
  const state = (name) => library({ name })
  assert.deepEqual(loadLibrary(file), { data: null })
  saveLibrary(file, state('first'))
  saveLibrary(file, state('second é'))
  assert.equal(loadLibrary(file).data, state('second é'))
  assert.equal(readFileSync(file + '.bak', 'utf8'), state('first'))
  assert.throws(() => saveLibrary(file, '{"version":1,"projects":[]}'), /Invalid/)

  writeFileSync(file, '{"version":1,"proj')
  const { data, damaged } = loadLibrary(file, 7)
  assert.equal(data, state('first'))
  assert.equal(readFileSync(damaged, 'utf8'), '{"version":1,"proj')
  saveLibrary(file, state('third'))
  assert.equal(readFileSync(file + '.bak', 'utf8'), state('first'))
  assert.deepEqual(readdirSync(dir).sort(), ['studio-damaged-7.json', 'studio.json', 'studio.json.bak'])

  writeFileSync(file, '')
  writeFileSync(file + '.bak', '')
  assert.throws(() => loadLibrary(file, 8), /damaged/)
})

test('a reply times out on silence, not while it is still arriving', async () => {
  const { deadline } = await load('desktop/deadline.ts')
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  const abort = new AbortController()
  const limit = deadline(abort.signal, 'Claude', { idle: 200, total: 60_000 })
  for (let i = 0; i < 8; i++) {
    await wait(50)
    limit.touch()
  }
  assert.equal(limit.signal.aborted, false)
  await wait(400)
  assert.equal(limit.signal.reason.name, 'TimeoutError')
  assert.match(limit.signal.reason.message, /^Claude sent nothing/)
  limit.done()
  const stopped = deadline(abort.signal, 'Claude')
  abort.abort(Error('Stopped'))
  assert.equal(stopped.signal.reason.message, 'Stopped')
  stopped.done()
})
