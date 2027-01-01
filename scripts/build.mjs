import { build } from 'esbuild'
import { rendererAssets } from './renderer-assets.mjs'
import { writeNotices } from './notices.mjs'
import { mkdirSync, copyFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
mkdirSync('dist', { recursive: true })
for (const [variant, width] of [
  ['mini', 64],
  ['header', 640],
]) {
  const out = 'assets/Sorolla-' + variant + '.png'
  if ((statSync(out, { throwIfNoEntry: false })?.mtimeMs ?? 0) < statSync('assets/Sorolla-art.png').mtimeMs)
    execFileSync('sips', ['--resampleWidth', String(width), 'assets/Sorolla-art.png', '--out', out])
}
for (const [file, out, opts] of [
  ['scripts/dictate.swift', 'dist/SorollaDictate', ['-parse-as-library']],
  ['scripts/ImportMedia.swift', 'dist/SorollaImportMedia', ['-parse-as-library']],
  ['scripts/ExportVideo.swift', 'dist/SorollaExportVideo', ['-parse-as-library']],
  ['scripts/RenderMotion.swift', 'dist/SorollaMotion', []],
  ['scripts/PDFText.swift', 'dist/SorollaPDF', []],
]) {
  if (
    (statSync(out, { throwIfNoEntry: false })?.mtimeMs ?? 0) <
    Math.max(statSync(file).mtimeMs, statSync('scripts/build.mjs').mtimeMs)
  )
    execFileSync(
      'swiftc',
      [
        ...opts,
        '-target',
        (process.arch === 'arm64' ? 'arm64' : 'x86_64') + '-apple-macos26.0',
        '-O',
        file,
        '-o',
        out,
      ],
      { stdio: 'inherit' },
    )
}
const metadata = []
async function bundle(options) {
  const { metafile } = await build({ ...options, metafile: true })
  metadata.push(metafile)
}
await bundle({
  entryPoints: ['desktop/scene3d.ts'],
  bundle: true,
  minify: true,
  loader: { '.png': 'dataurl' },
  outfile: 'dist/scene3d.js',
  target: 'chrome138',
})
for (const name of ['main', 'library-worker', 'preload', 'eleven-mcp-server'])
  await bundle({
    entryPoints: ['desktop/' + name + '.ts'],
    platform: 'node',
    external: ['electron'],
    bundle: true,
    outfile: 'dist/' + name + '.cjs',
    target: 'node22',
  })
await bundle({
  entryPoints: ['src/index.tsx'],
  bundle: true,
  minify: true,
  legalComments: 'external',
  outfile: 'dist/app.js',
  ...rendererAssets,
  target: 'chrome138',
})
copyFileSync('src/index.html', 'dist/index.html')
copyFileSync('src/claude-design/frame.html', 'dist/dc-frame.html')
writeNotices(metadata)
