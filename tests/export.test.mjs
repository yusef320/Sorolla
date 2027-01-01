import test from 'node:test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import electron from 'electron'

test('Electron exports real Sorolla frames to HTML, linked ZIP, PNG, PDF, PPTX and animated WebM', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'sorolla-export-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const main = join(root, 'exports.cjs')
  const template = join(root, 'fixture.js')
  await build({
    entryPoints: ['tests/export-check.ts'],
    bundle: true,
    external: ['electron'],
    platform: 'node',
    outfile: main,
  })
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
  import {artifact, demoDeck} from './src/templates'
  import {renderFrames,renderHTML} from './src/html'
  window.renderFrames = renderFrames
  window.renderHTML = renderHTML
  window.framesFor = (kind, demo) => {
    const design = demo ? demoDeck() : artifact(kind, 'Example')
    return design.frames.map(frame => ({ ...frame, html: renderHTML(frame, [], false) }))
  }
 `,
    },
    bundle: true,
    loader: { '.jpg': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl' },
    outfile: template,
  })
  await writeFile(join(root, 'fixture.html'), '<script src="fixture.js"></script>')
  await promisify(execFile)(electron, [main, '--user-data-dir=' + root], {
    cwd: root,
    timeout: 60000,
    env: { HOME: root, PATH: '/usr/bin:/bin', TMPDIR: root },
  })
})
