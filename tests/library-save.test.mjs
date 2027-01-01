import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
const library = (extra) => JSON.stringify({ version: 1, projects: [{ id: 'p' }], ...extra })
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
