import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

async function bundle(entry, root, name, platform = 'node') {
  const outfile = join(root, name + '.mjs')
  await build({
    entryPoints: [entry],
    platform,
    bundle: true,
    format: 'esm',
    loader: { '.jpg': 'dataurl', '.png': 'dataurl', '.svg': 'text', '.css': 'text' },
    outfile,
  })
  return import(pathToFileURL(outfile))
}

test('Canvas virtualization handles 500 screens with strict iframe budget, hysteresis and LOD', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-test-v1-canvas-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { planCanvasVisibility, extractBoardLod, nearbyPeers, MAX_LIVE_IFRAMES } = await bundle(
    'src/canvas-virtualization.ts',
    root,
    'canvas-virt',
  )

  const frames = Array.from({ length: 500 }, (_, i) => ({
    id: 'frame-' + i,
    name: 'Screen ' + i,
    w: 1440,
    h: 900,
    x: (i % 25) * 1600,
    y: Math.floor(i / 25) * 1100,
    pins: [],
    html: `<style>body{background:#0f172a;--accent:#38bdf8}</style><body><h1>Screen ${i}</h1></body>`,
  }))

  // 1. Fit-All overview zoom (z = 0.03): all 500 intersect viewport, but live iframes stay tightly capped.
  const overview = planCanvasVisibility(
    frames,
    'frame-0',
    { x: 20, y: 20, z: 0.03 },
    1440,
    900,
    new Set(),
    new Set(),
  )
  assert.equal(overview.mounted.length, 500)
  assert.ok(overview.liveIds.has('frame-0'), 'active frame is always live')
  assert.ok(
    overview.liveIds.size <= 4,
    `expected <= 4 live iframes in overview, got ${overview.liveIds.size}`,
  )

  // Pinning/hovering a distant frame immediately promotes it to live.
  const promoted = planCanvasVisibility(
    frames,
    'frame-0',
    { x: 20, y: 20, z: 0.03 },
    1440,
    900,
    new Set(overview.mounted.map((f) => f.id)),
    overview.liveIds,
    'frame-250',
  )
  assert.ok(promoted.liveIds.has('frame-250'))

  // 2. Editing zoom (z = 0.5): only nearby frames mount and live iframes never exceed MAX_LIVE_IFRAMES.
  const editing = planCanvasVisibility(
    frames,
    'frame-0',
    { x: 0, y: 0, z: 0.5 },
    1440,
    900,
    new Set(),
    new Set(),
  )
  assert.ok(editing.mounted.length < 20)
  assert.ok(editing.liveIds.size <= MAX_LIVE_IFRAMES)

  // 3. Hysteresis: a board at x = 1440 + 350 = 1790px (between 300px mount and 420px unmount) stays mounted only if previously mounted.
  const edgeFrame = { ...frames[1], id: 'edge', x: (1440 + 350) / 0.5, y: 0 }
  const cold = planCanvasVisibility(
    [frames[0], ...frames.slice(1, 10), edgeFrame],
    'frame-0',
    { x: 0, y: 0, z: 0.5 },
    1440,
    900,
    new Set(),
    new Set(),
  )
  assert.ok(!cold.mounted.some((f) => f.id === 'edge'))
  const warm = planCanvasVisibility(
    [frames[0], ...frames.slice(1, 10), edgeFrame],
    'frame-0',
    { x: 0, y: 0, z: 0.5 },
    1440,
    900,
    new Set(['edge']),
    new Set(),
  )
  assert.ok(warm.mounted.some((f) => f.id === 'edge'))

  // 4. Fast regex LOD extraction across 500 frames.
  const start = performance.now()
  for (const f of frames) {
    const lod = extractBoardLod(f.html)
    assert.equal(lod.bg, '#0f172a')
    assert.equal(lod.dark, true)
    assert.equal(lod.accent, '#38bdf8')
  }
  assert.ok(performance.now() - start < 200)

  // 5. Spatial guide peer culling caps 500 frames to 48 nearest peers.
  const peers = nearbyPeers(frames[0], frames)
  assert.equal(peers.length, 48)
  assert.ok(!peers.some((f) => f.id === 'frame-0'))
})

test('Claude Design compatibility: <dc-import> slots, destructuring tweaks, CSS colors and @font-face', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-test-v1-claude-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { dcRuntime } = await bundle('src/claude-design/runtime.ts', root, 'dc-runtime')
  const { setTweak, parseSource } = await bundle('src/claude-design/source.ts', root, 'dc-source')
  const { isColor } = await bundle('src/system-tokens.ts', root, 'sys-tokens')
  const { writeTokens } = await bundle('src/system-files.ts', root, 'sys-files')

  // 1. <dc-import> forwards children into <slot> and falls back when empty.
  const rt = dcRuntime()
  const cardSource = `<x-dc><section class="card"><slot>Default slot</slot></section></x-dc>`
  const pageSource = `<x-dc><main><dc-import name="Card"><p>Projected child</p></dc-import><dc-import name="Card"></dc-import></main></x-dc>`
  const still = await rt.still({
    entry: 'Main.dc.html',
    width: 800,
    height: 600,
    files: {
      'Main.dc.html': { source: pageSource, ids: ['m', 'i1', 'p1', 'i2'] },
      'Card.dc.html': { source: cardSource, ids: ['c1', 's1'] },
    },
  })
  assert.match(still.html, /Projected child/)
  assert.match(still.html, /Default slot/)

  // 2. setTweak updates both props.accent ?? fallback and destructuring default.
  const tweakSource = `<script data-dc-script data-props='{"accent":{"editor":"color","default":"#111111"}}'>
export default class extends DCLogic {
  get color() { const { accent = '#111111' } = this.props; return accent ?? this.props.accent ?? '#111111' }
}
</script><x-dc><div>{{color}}</div></x-dc>`
  const parsed = parseSource(tweakSource)
  const updated = setTweak(
    { source: tweakSource, ids: parsed.elements.map((_, i) => 'e' + i) },
    'accent',
    '#2266ff',
  )
  assert.ok(updated)
  assert.ok(!updated.source.includes('#111111'))
  assert.match(updated.source, /const \{ accent = '#2266ff' \} = this\.props/)

  // 3. system-tokens accepts standard CSS colors while still blocking unsafe functions.
  assert.equal(isColor('transparent'), true)
  assert.equal(isColor('currentColor'), true)
  assert.equal(isColor('color-mix(in srgb, #112233 50%, white)'), true)
  assert.equal(isColor('url(https://evil.example/x.png)'), false)
  assert.equal(isColor('expression(alert(1))'), false)

  // 4. writeTokens preserves @font-face relative URLs in generated tokens.css.
  const files = {
    'tokens.json': '{}',
    'tokens.css': '/* generated from tokens.json */\n:root {}\n',
    'fonts/Inter.woff2': 'data:font/woff2;base64,AAAA',
  }
  const next = writeTokens(files, {
    color: { tokens: [{ name: 'ink', value: '#111111' }] },
    type: { fonts: [{ family: 'Inter', file: 'Inter.woff2', weight: '400' }] },
  })
  assert.match(next['tokens.css'], /@font-face/)
  assert.match(next['tokens.css'], /url\("\.\/fonts\/Inter\.woff2"\)/)
})

test('Process group termination escalates SIGTERM to SIGKILL and library writes clean up temp files', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-test-v1-proc-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { registerProcess, terminateProcessGroup, trackTempDir, cleanupTrackedTempDirs } = await bundle(
    'desktop/process.ts',
    root,
    'process',
  )
  const { saveLibrary, loadLibrary } = await bundle('desktop/library.ts', root, 'library')

  // 1. Process trapping SIGTERM is escalated and terminated via SIGKILL.
  const stubborn = spawn(
    process.execPath,
    ['-e', 'process.on("SIGTERM", () => {}); console.log("ready"); setInterval(() => {}, 1000)'],
    { detached: true, stdio: ['pipe', 'pipe', 'ignore'] },
  )
  registerProcess(stubborn)
  await new Promise((resolve) => stubborn.stdout.once('data', resolve))
  const exited = new Promise((resolve) => stubborn.once('close', (code, sig) => resolve({ code, sig })))
  terminateProcessGroup(stubborn, 120)
  const outcome = await exited
  assert.equal(outcome.sig, 'SIGKILL')

  // 2. Tracked temp dirs are removed on shutdown cleanup.
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-turn-'))
  trackTempDir(dir)
  assert.equal(existsSync(dir), true)
  cleanupTrackedTempDirs()
  assert.equal(existsSync(dir), false)

  // 3. Atomic saveLibrary creates backup with no leftover .tmp files and recovers damaged main file.
  const libFile = join(root, 'studio.json')
  const valid1 = JSON.stringify({ version: 1, projects: [{ id: 'p1', workspaces: [] }] })
  const valid2 = JSON.stringify({ version: 1, projects: [{ id: 'p2', workspaces: [] }] })
  saveLibrary(libFile, valid1)
  saveLibrary(libFile, valid2)
  assert.ok(!readdirSync(root).some((name) => name.endsWith('.tmp')))
  assert.equal(existsSync(libFile + '.bak'), true)
  writeFileSync(libFile, '{corrupt')
  const recovered = loadLibrary(libFile)
  assert.equal(recovered.data, valid1)
  assert.ok(!readdirSync(root).some((name) => name.endsWith('.tmp')))
})
