import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { worker, workspace, library } from './fixtures/library-worker.mjs'

const { outputFiles } = await build({
  entryPoints: ['desktop/library.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
})
// Each import is a separate launch, with no memory of earlier saves.
let launches = 0
const launch = () =>
  import(
    'data:text/javascript;base64,' +
      Buffer.from(outputFiles[0].text + '\n//' + launches++).toString('base64')
  )
function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-library-'))
  t.after(() => {
    chmodSync(dir, 0o700)
    rmSync(dir, { recursive: true, force: true })
  })
  const file = join(dir, 'studio.json')
  return {
    dir,
    file,
    read: (name) => readFileSync(join(dir, name), 'utf8'),
    list: () => readdirSync(dir).sort(),
  }
}

// Exercise the real renderer scheduler in isolation, holding each desktop
// acknowledgement until the test releases it. No Electron, DOM or user data.
async function renderer() {
  const { outputFiles } = await build({
    entryPoints: ['src/store.ts'],
    platform: 'node',
    bundle: true,
    format: 'esm',
    write: false,
    loader: { '.jpg': 'empty', '.png': 'empty' },
    banner: {
      js: 'export const host = new EventTarget(); const window = host, localStorage = { getItem: () => null };',
    },
  })
  const store = await import(
    'data:text/javascript;base64,' +
      Buffer.from(outputFiles[0].text + '\n//' + launches++).toString('base64')
  )
  const projects = ['a', 'b'].map((id) => ({
    id,
    name: id,
    path: '/' + id,
    workspaces: [workspace(id)],
  }))
  const writes = []
  store.host.studio = {
    load: async () => library({ projects, current: 'a', samplesRemoved: 0, welcome: 2 }),
    save: (data) =>
      new Promise((resolve, reject) => writes.push({ state: JSON.parse(data), resolve, reject })),
  }
  await store.boot()
  return { ...store, writes }
}

test('switching repositories submits the new path before observers run and close waits for its save', async () => {
  const { host, writeChatDraft, update, save, subscribeStudio, writes, saveError } = await renderer()
  writeChatDraft('a', 'keep the prior chat')
  const pending = save()
  const off = subscribeStudio(() => assert.equal(writes.at(-1).state.current, 'b'))
  update((s) => {
    s.current = 'b'
  })
  off()
  assert.equal(writes.length, 2)
  assert.equal(writes[1].state.projects[0].workspaces[0].chats[0].draft, 'keep the prior chat')
  let closed = false
  host.close = () => {
    closed = true
  }
  assert.equal(host.dispatchEvent(new Event('beforeunload', { cancelable: true })), false)
  writes[0].reject(Error('earlier write interrupted'))
  await new Promise(setImmediate)
  assert.equal(closed, false)
  writes[1].resolve('')
  assert.equal(await pending, true)
  assert.equal(saveError(), '')
  assert.equal(closed, true)
  assert.equal(writes.length, 2)
})

test('a failed save drains newer edits once and only an explicit retry can close after a final failure', async () => {
  const { host, writeChatDraft, save, writes, saveError } = await renderer()
  writeChatDraft('a', 'first')
  const pending = save()
  writeChatDraft('a', 'second')
  writeChatDraft('a', 'latest')
  assert.equal(writes.length, 1)
  writes[0].reject(Error('full disk'))
  await new Promise(setImmediate)
  assert.equal(writes.length, 2)
  assert.equal(writes[1].state.projects[0].workspaces[0].chats[0].draft, 'latest')
  writes[1].reject(Error('full disk'))
  assert.equal(await pending, false)
  assert.match(saveError(), /full disk/)
  let closed = false
  host.close = () => {
    closed = true
  }
  const close = () => host.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  assert.equal(close(), false)
  assert.equal(writes.length, 2)
  assert.equal(closed, false)
  const retry = save()
  assert.equal(close(), false)
  writes[2].resolve('Saved in Sorolla only.')
  assert.equal(await retry, true)
  assert.equal(closed, true)
  assert.equal(saveError(), 'Saved in Sorolla only.')
  assert.equal(close(), true)
})

test('a stopped worker fails just its active write and a fresh worker can save again', async (t) => {
  const { dir, read } = profile(t)
  const io = await worker(dir)
  const script = join(dir, 'library-worker.cjs')
  const original = read('library-worker.cjs')
  writeFileSync(script, "require('node:worker_threads').parentPort.once('message', () => process.exit(1))")
  await assert.rejects(io({ type: 'save', data: library({ edit: 1 }) }), /process stopped/)
  writeFileSync(script, original)
  assert.equal((await io({ type: 'load' })).data, null)
  const data = library({ edit: 2 })
  await io({ type: 'save', data })
  assert.equal(read('studio.json'), data)
})

test('background saves stay ordered across failed writes, folder access and media hydration', async (t) => {
  const { dir, read } = profile(t)
  const io = await worker(dir)
  const path = join(realpathSync(dir), 'example')
  mkdirSync(path)
  mkdirSync(join(dir, 'Media'))
  const generated = 'abababab-1234-1234-1234-123456789012'
  writeFileSync(join(dir, 'Media', generated + '.asset'), 'data:image/png;base64,AAAA')
  const assets = [{ id: 'media-' + generated, generated, data: '@media(' + generated + ')' }]
  const workspaces = [workspace('w')]
  workspaces[0].data.assets = assets
  const data = library({ current: 'w', projects: [{ id: 'p', path, storage: 'file', workspaces }] })
  const first = library({ edit: 1 })
  const [, , , saved, loaded] = await Promise.all([
    io({ type: 'open', path, mode: 'local' }),
    io({ type: 'save', data: first }),
    assert.rejects(io({ type: 'save', data: '{}' }), /Invalid project data/),
    io({ type: 'save', data }),
    io({ type: 'load' }),
  ])
  assert.equal(saved.warning, '')
  assert.equal(loaded.active, path)
  assert.deepEqual(loaded.linked, [path])
  assert.match(loaded.data, /data:image\/png;base64,AAAA/)
  assert.equal(read('studio.json'), data)
  assert.equal(read('studio.json.bak'), first)
  const folder = await io({ type: 'open', path, mode: 'file' })
  assert.match(folder.data, /data:image\/png;base64,AAAA/)
  assert.match(read('example/sorolla.json'), /@media\(/)
})

test('the library from before a cleanup outlives every later save', async (t) => {
  const { file, read, list } = profile(t)
  const original = library({ note: 'quoted "samplesRemoved": 1 in a chat' })
  writeFileSync(file, original)
  let { saveLibrary } = await launch()
  saveLibrary(file, library({ samplesRemoved: 5 }))
  assert.equal(read('studio.json.bak'), original)
  for (const edit of [1, 2, 3]) saveLibrary(file, library({ samplesRemoved: 5, edit }))
  assert.notEqual(read('studio.json.bak'), original, 'the ordinary backup only covers one save')
  assert.equal(read('studio.before-cleanup.json'), original)
  ;({ saveLibrary } = await launch())
  saveLibrary(file, library({ samplesRemoved: 5, edit: 4 }))
  assert.deepEqual(list(), ['studio.before-cleanup.json', 'studio.json', 'studio.json.bak'])
  // An old library put back by hand is a new original. Keep both.
  const older = library({ older: true })
  writeFileSync(file, older)
  ;({ saveLibrary } = await launch())
  saveLibrary(file, library({ samplesRemoved: 1 }))
  assert.equal(read('studio.before-cleanup.json'), original)
  assert.equal(read('studio.before-cleanup-2.json'), older)
})

test('ordinary saves keep one backup and no extra copy', async (t) => {
  const { file, read, list } = profile(t)
  const { saveLibrary } = await launch()
  saveLibrary(file, library({ samplesRemoved: 0 }))
  assert.deepEqual(list(), ['studio.json'])
  saveLibrary(file, library({ samplesRemoved: 0, edit: 1 }))
  assert.equal(read('studio.json.bak'), library({ samplesRemoved: 0 }))
  assert.throws(() => saveLibrary(file, '{"version":1,"projects":[]}'), /Invalid project data/)
  assert.throws(() => saveLibrary(file, '{'))
  assert.equal(read('studio.json'), library({ samplesRemoved: 0, edit: 1 }))
  assert.deepEqual(list(), ['studio.json', 'studio.json.bak'])
})

test('malformed project containers cannot replace either save, and recovery preserves newer libraries', async (t) => {
  const { file, read } = profile(t)
  const { saveLibrary, loadLibrary } = await launch()
  const first = library({ revision: 1 })
  const second = library({ revision: 2 })
  saveLibrary(file, first)
  saveLibrary(file, second)
  for (const projects of [
    'invalid',
    [null],
    [{ workspaces: {} }],
    [{ storage: 'file' }],
    [{ id: 'p' }],
    [{ workspaces: [] }],
    [{ workspaces: [workspace('other')] }],
    [{ workspaces: [null] }],
  ]) {
    assert.throws(() => saveLibrary(file, library({ projects })), /Invalid project data/)
  }
  assert.equal(read('studio.json'), second)
  assert.equal(read('studio.json.bak'), first)
  const future = library({ version: 2 })
  writeFileSync(file, future)
  assert.throws(() => loadLibrary(file), /newer version/)
  assert.equal(read('studio.json'), future)
  assert.equal(read('studio.json.bak'), first)
  const damaged = library({ projects: [{ workspaces: {} }] })
  writeFileSync(file, damaged)
  const restored = loadLibrary(file, 8)
  assert.equal(restored.data, first)
  assert.equal(read('studio-damaged-8.json'), damaged)
  writeFileSync(file, 'second failure')
  loadLibrary(file, 8)
  assert.equal(read('studio-damaged-8.json'), damaged)
  assert.equal(read('studio-damaged-8-2.json'), 'second failure')
  assert.equal(read('studio.json'), first)
  assert.equal(read('studio.json.bak'), first)
})

test('a broken workspace cannot replace either save or block startup when the backup is usable', async (t) => {
  const { dir, file, read } = profile(t)
  const io = await worker(dir)
  const snapshot = (space, current = 'a') =>
    library({ current, projects: [{ id: 'p', workspaces: [workspace('a'), space] }] })
  const first = snapshot(workspace('b'))
  const second = snapshot(workspace('b'), 'b')
  await io({ type: 'save', data: first })
  await io({ type: 'save', data: second })
  for (const damaged of [
    { data: null },
    { data: { assets: [], designs: [] } },
    ...[null, [], [null], [{ html: '', pins: null }]].map((frames) => ({
      data: { assets: [], designs: [{ id: 'd', frames }] },
    })),
    { chats: [] },
    { chats: [null] },
    { thread: 'missing' },
  ]) {
    const data = snapshot({ ...workspace('b'), ...damaged })
    await assert.rejects(io({ type: 'save', data }), /Invalid project data/)
  }
  assert.equal(read('studio.json'), second)
  assert.equal(read('studio.json.bak'), first)
  const broken = snapshot({ ...workspace('b'), thread: 'missing' }, 'b')
  writeFileSync(file, broken)
  const restored = await io({ type: 'load' })
  assert.equal(restored.data, first)
  assert.equal(readFileSync(restored.damaged, 'utf8'), broken)
  assert.equal(read('studio.json'), first)
  assert.equal(read('studio.json.bak'), first)
})

test('startup recovers when design systems or an inactive slide history cannot be migrated', async (t) => {
  const { dir, file, read } = profile(t)
  const io = await worker(dir)
  const slides = workspace('slides')
  slides.data.designs[0].kind = 'slides'
  const snapshot = (versions, systems = []) =>
    library({ systems, projects: [{ workspaces: [workspace('w'), { ...slides, versions }] }] })
  const good = snapshot({ items: [], media: {} })
  await io({ type: 'save', data: good })
  await io({ type: 'save', data: library() })
  for (const data of [
    snapshot({ items: null }),
    snapshot({ items: [null] }),
    snapshot(undefined, {}),
    snapshot(undefined, [null]),
  ]) {
    await assert.rejects(io({ type: 'save', data }), /Invalid project data/)
    writeFileSync(file, data)
    const restored = await io({ type: 'load' })
    assert.equal(restored.data, good)
    assert.equal(readFileSync(restored.damaged, 'utf8'), data)
    assert.equal(read('studio.json.bak'), good)
  }
})

test('responsive CSS alone never walks or serializes a large library during media recovery', async () => {
  const { outputFiles } = await build({
    entryPoints: ['desktop/media-files.ts'],
    platform: 'node',
    bundle: true,
    format: 'esm',
    write: false,
  })
  const { hydrate } = await import(
    'data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64')
  )
  const data = library({ css: '@media(max-width:700px){body{display:block}}'.repeat(1000) })
  const parsed = {
    get projects() {
      assert.fail('unnecessary library scan')
    },
  }
  assert.equal(hydrate('', data, parsed), data)
})

test('nothing is replaced when the original cannot be copied', async (t) => {
  const { dir, file, read } = profile(t)
  const original = library({ mine: true })
  writeFileSync(file, original)
  writeFileSync(file + '.tmp', '')
  const { saveLibrary } = await launch()
  chmodSync(dir, 0o500)
  assert.throws(() => saveLibrary(file, library({ samplesRemoved: 2 })))
  assert.equal(read('studio.json'), original)
})
