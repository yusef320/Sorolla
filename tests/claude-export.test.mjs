import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import JSZip from 'jszip'
import { files as fixture } from './claude-design/fixture.mjs'

// The packer never opens a window, so Electron itself is not needed.
const { outputFiles } = await build({
  entryPoints: ['desktop/export.ts'],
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
const { renderExport, validateProject } = module.exports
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
    { path: 'project/a.png' },
    { path: 'project/a.png', text: '', data: '' },
    null,
  ])
    assert.throws(() => validateProject([good, bad]), undefined, JSON.stringify(bad))
  assert.throws(() => validateProject([{ path: 'project/a.txt', text: '' }]))
  assert.throws(() => validateProject(undefined))
  await assert.rejects(renderExport(job))
})
