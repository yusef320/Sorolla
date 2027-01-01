// The pinned Electron package downloads its runtime on first use, including
// on a clean machine that has never launched the development app.
import 'electron'
import { studioArt } from '../desktop/studio-art.mts'
import { posthogToken } from './analytics.mjs'
import { config } from '../desktop/support.ts'
const support = config(
  existsSync('preview.local.json') ? JSON.parse(readFileSync('preview.local.json', 'utf8')) : {},
)
import { bundle } from './bundle.mjs'
import { dirname } from 'node:path'
import { execFileSync as run } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  cpSync,
  writeFileSync,
  rmSync,
  renameSync,
  readFileSync,
} from 'node:fs'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
function requireClosed() {
  const running = run('/bin/ps', ['-axo', 'command='], { encoding: 'utf8' })
    .split('\n')
    .some((line) => line.trimStart().startsWith(bundle + '/Contents/MacOS/Sorolla'))
  if (running) throw Error('Quit this version of Sorolla before rebuilding.')
}
requireClosed()
mkdirSync('dist/Sorolla.iconset', { recursive: true })
run('swift', ['scripts/icon.swift'])
run('iconutil', ['-c', 'icns', 'dist/Sorolla.iconset', '-o', 'assets/Sorolla.icns'])
// Read the installed runtime directly. Spawning Electron here can steal focus.
const runtime = readFileSync('node_modules/electron/dist/version', 'utf8').trim()
if (runtime !== JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version)
  throw Error('Electron runtime and package versions differ. Reinstall the dependencies.')
mkdirSync(dirname(bundle), { recursive: true })
const stage = mkdtempSync(dirname(bundle) + '/.staging-')
const root = stage + '/Sorolla.app'
const previous = stage + '/previous.app'
const contents = root + '/Contents'
const res = contents + '/Resources'
const plist = contents + '/Info.plist'
try {
  // Use copy-on-write on APFS. macOS cp falls back to copying on other volumes.
  run('/bin/cp', ['-cR', 'node_modules/electron/dist/Electron.app', root])
  renameSync(contents + '/MacOS/Electron', contents + '/MacOS/Sorolla')
  for (const helper of [
    'SorollaDictate',
    'SorollaPDF',
    'SorollaImportMedia',
    'SorollaExportVideo',
    'SorollaMotion',
  ])
    cpSync('dist/' + helper, contents + '/MacOS/' + helper)
  run('plutil', [
    '-replace',
    'NSMicrophoneUsageDescription',
    '-string',
    'Dictate your message on this Mac. Review the transcript before sending.',
    plist,
  ])
  rmSync(res + '/default_app.asar')
  rmSync(res + '/electron.icns')
  run('plutil', ['-remove', 'ElectronAsarIntegrity', plist])
  for (const [key, value] of Object.entries({
    CFBundleName: 'Sorolla',
    CFBundleDisplayName: 'Sorolla',
    CFBundleExecutable: 'Sorolla',
    CFBundleIconFile: 'Sorolla.icns',
    CFBundleIdentifier: 'studio.sorolla.desktop',
    CFBundleVersion: version,
    CFBundleShortVersionString: version,
    LSApplicationCategoryType: 'public.app-category.graphics-design',
    LSMinimumSystemVersion: '26.0',
  }))
    run('plutil', ['-replace', key, '-string', value, plist])
  cpSync('assets/Sorolla.icns', res + '/Sorolla.icns')
  cpSync('assets/samples/sorolla-studio-loop.mp4', res + '/sorolla-studio-loop.mp4')
  for (const [source, file] of [
    ['LICENSE', 'SOROLLA-APACHE-2.0.txt'],
    ['NOTICE', 'SOROLLA-NOTICE.txt'],
    ['BRAND.md', 'SOROLLA-BRAND.md'],
  ])
    cpSync(source, res + '/' + file)
  cpSync('licenses/Sorolla.txt', res + '/SOROLLA-LICENSE.txt')
  cpSync('dist/THIRD_PARTY_NOTICES.txt', res + '/THIRD_PARTY_NOTICES.txt')
  for (const file of ['LICENSE', 'LICENSES.chromium.html'])
    cpSync('node_modules/electron/dist/' + file, res + '/' + file)
  mkdirSync(res + '/app', { recursive: true })
  for (const f of [
    'main.cjs',
    'library-worker.cjs',
    'preload.cjs',
    'eleven-mcp-server.cjs',
    'app.js',
    'scene3d.js',
    'app.js.LEGAL.txt',
    'index.html',
    'dc-frame.html',
    'app.css',
    ...studioArt,
  ])
    cpSync('dist/' + f, res + '/app/' + f)
  writeFileSync(
    res + '/app/package.json',
    JSON.stringify({ name: 'Sorolla', version, main: 'main.cjs', support, posthogToken }),
  )
  run('codesign', ['--force', '--deep', '--sign', '-', root])
  // Build to completion before replacing a previous package. Never touch the
  // user's library or an older release, even if a tool fails midway through.
  requireClosed()
  if (existsSync(bundle)) renameSync(bundle, previous)
  try {
    renameSync(root, bundle)
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, bundle)
    throw error
  }
  if (existsSync(previous)) rmSync(previous, { recursive: true })
  console.log(bundle)
} finally {
  // Retain a recoverable previous app if the rollback itself failed.
  if (!existsSync(previous)) rmSync(stage, { recursive: true, force: true })
}
