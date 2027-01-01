import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import JSZip from 'jszip'
import { files as fixture } from './claude-design/fixture.mjs'

// The packer never opens a window, so Electron itself is not needed.
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export {renderExport, validateProject} from './desktop/export'
               export {exportProject} from './src/claude-design/export'`,
  },
  loader: { '.jpg': 'empty' },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  plugins: [
    {
      name: 'no-electron',
      setup(b) {
        b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}' }))
      },
    },
  ],
})
const module = { exports: {} }
const { createRequire } = await import('node:module')
new Function('module', 'exports', 'require', outputFiles[0].text)(
  module,
  module.exports,
  createRequire(import.meta.url),
)
const { exportProject, renderExport, validateProject } = module.exports
const files = Object.entries(fixture).map(([path, value]) =>
  typeof value === 'string' ? { path, text: value } : { path, data: value.toString('base64') },
)
const job = {
  format: 'claude',
  name: 'Olive',
  kind: 'prototype',
  duration: 4,
  frames: [{ name: 'a', w: 900, h: 640, html: '' }],
}

test('a Claude Design ZIP holds the exact project files', async () => {
  const zip = await JSZip.loadAsync(await renderExport({ ...job, files }))
  assert.deepEqual(Object.keys(zip.files).sort(), Object.keys(fixture).sort())
  for (const [path, value] of Object.entries(fixture))
    assert.ok((await zip.file(path).async('nodebuffer')).equals(Buffer.from(value)), path)
})

test('assets with names differing only in case keep distinct files and links', async () => {
  const dc = { path: 'Main.dc.html', source: '<x-dc><img src="@asset(a)"><img src="@asset(b)"></x-dc>' }
  const design = { ...job, frames: [{ ...job.frames[0], x: 0, y: 0, dc }] }
  const { files } = await exportProject(design, [
    { id: 'a', name: 'Logo.png', data: 'data:image/png;base64,AAAA' },
    { id: 'b', name: 'logo.png', data: 'data:image/png;base64,AQID' },
  ])
  const zip = await JSZip.loadAsync(await renderExport({ ...job, files }))
  const page = await zip.file('project/Main.dc.html').async('string')
  assert.equal(page, '<x-dc><img src="assets/Logo.png"><img src="assets/logo-2.png"></x-dc>')
  assert.equal(await zip.file('project/assets/Logo.png').async('base64'), 'AAAA')
  assert.equal(await zip.file('project/assets/logo-2.png').async('base64'), 'AQID')
})

test('renaming a converted board project replaces the stale HTML entry and keeps supporting files', async () => {
  const dc = { path: 'Main.dc.html', source: '<x-dc>Edited</x-dc>' }
  const frames = [{ ...job.frames[0], x: 0, y: 0, dc }]
  const files = { 'support.js': { text: '/* retained */' } }
  const index = JSON.stringify({ title: 'Alpha', boards: { 'Original.html': {} } })
  const claude = { index, files }
  const result = await exportProject({ name: 'Beta', frames, claude }, [])
  const canvas = JSON.parse(result.files.find((f) => f.path === 'project/canvas.json').text)
  assert.equal(canvas.title, 'Beta')
  assert.deepEqual(Object.keys(canvas.boards), ['Main.dc.html'])
  assert.equal(result.files.find((f) => f.path === 'project/support.js').text, files['support.js'].text)
})

test('a filename fallback becomes a project title only after a rename', async () => {
  const index = '{"boards":{},"order":[]}'
  const claude = { index, importedName: 'Alpha', files: {} }
  const manifest = async (name) => (await exportProject({ name, frames: [], claude }, [])).files[0].text
  assert.equal(await manifest('Alpha'), index)
  assert.equal(JSON.parse(await manifest('Beta')).title, 'Beta')
})

test('the main process refuses unsafe project files', async () => {
  const good = { path: 'project/canvas.json', text: '{}' }
  for (const bad of [
    { path: '../outside.txt', text: '' },
    { path: 'project/../../x', text: '' },
    { path: '/etc/hosts', text: '' },
    { path: 'project\\x', text: '' },
    { path: 'C:x', text: '' },
    { path: 'project/', text: '' },
    { path: 'project/CANVAS.json', text: '{}' },
    { path: 'project/a.png', data: 'not base64!' },
    { path: 'project/a.png', data: 'AA' },
    { path: 'project/a.png', data: 'AAAA____' },
    { path: 'project/a.png', data: 'AAAA', text: null },
    { path: 'project/a.png', data: 1234, text: '' },
    { path: 'project/a.png' },
    { path: 'project/a.png', text: '', data: '' },
    null,
  ])
    assert.throws(() => validateProject([good, bad]), undefined, JSON.stringify(bad))
  assert.throws(() => validateProject([{ path: 'project/a.txt', text: '' }]))
  assert.throws(() => validateProject(undefined))
  await assert.rejects(renderExport(job))
})

test('standalone HTML and ZIP pages retain the size of each viewport', async () => {
  const html = '<html><head></head><body>Gallery</body></html>'
  const phone = { ...job.frames[0], html, w: 390, h: 844 }
  const frames = [phone, { ...phone, w: 1280, h: 720 }]
  const single = await renderExport({ ...job, frames, format: 'html' })
  const zip = await JSZip.loadAsync(await renderExport({ ...job, frames, format: 'zip' }))
  assert.match(single.toString(), /name="sorolla-size" content="390x844"/)
  assert.equal(await zip.file('index.html').async('string'), single.toString())
  assert.match(await zip.file('screen-2.html').async('string'), /name="sorolla-size" content="1280x720"/)
})

test('offline HTML archives preserve Unicode across chunks and abort during compression', async () => {
  const html = 'x'.repeat(16383) + '🎨' + 'y'.repeat(30000)
  const bundle = { ...job, format: 'zip', frames: [{ ...job.frames[0], html }] }
  const zip = await JSZip.loadAsync(await renderExport(bundle), { checkCRC32: true })
  assert.equal(await zip.file('index.html').async('string'), html)
  const stop = new AbortController()
  await assert.rejects(
    renderExport(bundle, () => stop.abort(), stop.signal),
    { name: 'AbortError' },
  )
})
