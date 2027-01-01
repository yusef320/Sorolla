import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'

// A private UIElement bundle prevents Dock activation before the test main
// process can install its activation policy. Never alter the installed app.
function runtime(dir) {
  const copy = join(dir, 'MotionTest.app')
  const plist = join(copy, 'Contents/Info.plist')
  execFileSync('/usr/bin/ditto', ['node_modules/electron/dist/Electron.app', copy])
  execFileSync('/usr/bin/plutil', ['-replace', 'LSUIElement', '-bool', 'true', plist])
  execFileSync('/usr/bin/plutil', [
    '-replace',
    'CFBundleIdentifier',
    '-string',
    'studio.sorolla.motiontest.' + randomUUID(),
    plist,
  ])
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', copy], { stdio: 'pipe' })
  return join(copy, 'Contents/MacOS/Electron')
}

async function prepare(dist) {
  mkdirSync(dist)
  execFileSync('/usr/bin/swiftc', [
    '-target',
    (process.arch === 'arm64' ? 'arm64' : 'x86_64') + '-apple-macos26.0',
    '-O',
    'scripts/RenderMotion.swift',
    '-o',
    join(dist, 'SorollaMotion'),
  ])
  const desktop = { platform: 'node', external: ['electron'], bundle: true, target: 'node22' }
  await build({
    entryPoints: ['desktop/scene3d.ts'],
    bundle: true,
    loader: { '.png': 'dataurl' },
    outfile: join(dist, 'scene3d.js'),
  })
  const main = readFileSync('desktop/main.ts', 'utf8')
  const marker = 'show: !waitForPaint,'
  assert.equal(main.split(marker).length, 2)
  // Run the same IPC handlers, origin restrictions, storage and preload as
  // production. The only window change is to keep the host hidden.
  await build({
    ...desktop,
    stdin: {
      contents: main.replace(marker, 'show:false,focusable:false,skipTaskbar:true,'),
      loader: 'ts',
      resolveDir: resolve('desktop'),
    },
    banner: {
      js: `
      const {app:testApp}=require('electron')
      testApp.setActivationPolicy('prohibited')
      globalThis.uiEvents=[]
      testApp.on('browser-window-created',(_,win)=>{
        for(const e of ['focus','show'])win.on(e,()=>globalThis.uiEvents.push(e))
      })
    `,
    },
    outfile: join(dist, 'main.cjs'),
  })
  await build({
    ...desktop,
    entryPoints: ['desktop/library-worker.ts'],
    outfile: join(dist, 'library-worker.cjs'),
  })
  await build({ ...desktop, entryPoints: ['desktop/preload.ts'], outfile: join(dist, 'preload.cjs') })
  await build({
    stdin: {
      contents: "export {renderHTML} from './src/html'; export {parseMotion} from './src/motion-source'",
      resolveDir: process.cwd(),
    },
    globalName: 'fixture',
    loader: { '.jpg': 'empty' },
    bundle: true,
    outfile: join(dist, 'app.js'),
  })
  writeFileSync(
    join(dist, 'index.html'),
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; media-src data:"><body><script src="app.js"></script>`,
  )
}

// Inspect the actual video track's MP4 sample tables, including the frame
// count and presentation interval. Duration alone can't detect dropped frames.
function timing(bytes) {
  function box(parent, name) {
    for (let i = 0; i + 8 <= parent.length;) {
      const size = parent.readUInt32BE(i)
      assert(size >= 8 && size <= parent.length - i)
      if (parent.toString('latin1', i + 4, i + 8) === name) return parent.subarray(i + 8, i + size)
      i += size
    }
    assert.fail('Missing ' + name + ' MP4 atom')
  }
  const track = box(box(box(bytes, 'moov'), 'trak'), 'mdia')
  const media = box(track, 'mdhd')
  const timescale = media.readUInt32BE(media[0] === 1 ? 20 : 12)
  const samples = box(box(track, 'minf'), 'stbl')
  const sizes = box(samples, 'stsz')
  const frames = sizes.readUInt32BE(8)
  const values = box(samples, 'stts')
  assert.equal(box(samples, 'stsd').toString('latin1', 12, 16), 'avc1')
  let count = 0
  for (let i = 0; i < values.readUInt32BE(4); i++) {
    count += values.readUInt32BE(8 + i * 8)
    assert.equal(values.readUInt32BE(12 + i * 8) * 24, timescale)
  }
  assert.equal(count, frames)
  return frames
}

const html = `<!doctype html><html><head><style>
html,body{margin:0;height:100%;overflow:hidden}
body{background:linear-gradient(to bottom,#ea1414 0 49%,#1616dd 51% 100%)}
i{display:block;position:absolute;top:15%;width:10%;height:15%;background:#14ed14;animation:across 1s linear both}
@keyframes across{from{left:5%}to{left:85%}}
</style></head><body><i></i></body></html>`

async function inspect(id) {
  const data = await window.studio.readMedia(id)
  const el = document.createElement('video')
  el.muted = true
  document.body.append(el)
  await new Promise((resolve, reject) => {
    el.onloadeddata = resolve
    el.onerror = () => reject(Error('Failed to decode H.264'))
    el.src = data
  })
  const width = el.videoWidth,
    height = el.videoHeight
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const frames = []
  for (const time of [0, 0.5, 23 / 24]) {
    await new Promise((resolve) => {
      el.onseeked = resolve
      el.currentTime = time + 0.002
    })
    ctx.drawImage(el, 0, 0)
    const row = ctx.getImageData(0, Math.floor(height * 0.22), width, 1).data
    let x = 0,
      n = 0
    for (let i = 0; i < width; i++) {
      if (row[i * 4 + 1] > 150 && row[i * 4] < 90) {
        x += i
        n++
      }
    }
    frames.push({
      green: x / n / width,
      top: row[8],
      bottom: ctx.getImageData(2, Math.floor(height * 0.85), 1, 1).data[2],
    })
  }
  el.remove()
  return { width, height, duration: el.duration, frames }
}

test('Private CSS motion render, MP4 timing and cancellation', { timeout: 90000 }, async (t) => {
  const dir = realpathSync(mkdtempSync('/tmp/sorolla-movie-test-'))
  const dist = join(dir, 'dist'),
    home = join(dir, 'profile'),
    tmp = join(dir, 'tmp')
  mkdirSync(home)
  mkdirSync(tmp)
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  await prepare(dist)
  app = await _electron.launch({
    executablePath: runtime(dir),
    args: [join(dist, 'main.cjs'), '--user-data-dir=' + home, '--disable-background-networking'],
    env: { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin', SOROLLA_TEST_HOME: home },
  })
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), home)
  const page = await app.firstWindow()
  page.setDefaultTimeout(5000)
  await page.context().setOffline(true)
  await page.waitForURL('**/index.html')
  const scene = (input) =>
    page.evaluate((value) => {
      const workspace = { data: { assets: [] } }
      const result = fixture.parseMotion(workspace, value)
      return { ...result, html: fixture.renderHTML(result, workspace.data.assets, false) }
    }, input)
  const asset = (id) => join(home, 'Media', id + '.asset')
  const frame = await scene({ w: 270, h: 480, name: 'Motion test', html })
  async function render(id, source = frame, duration = 1, cancel = false) {
    return page.evaluate(
      async ({ id, source, duration, cancel }) => {
        const progress = []
        const unsubscribe = window.studio.onMediaProgress((job, value) => {
          if (id === job) {
            progress.push(value)
            if (cancel && progress.length === 2) void window.studio.stop(id)
          }
        })
        try {
          await window.studio.renderMotion(id, source, duration)
          return { progress }
        } catch (e) {
          return { error: e.message, progress }
        } finally {
          unsubscribe()
        }
      },
      { id, source, duration, cancel },
    )
  }
  await t.test('3D clips render from declarative geometry and local elevation data offline', async () => {
    for (const html of [
      '<div data-sorolla-3d data-camera="4 1 0"><div data-shape="box" data-size="2 1 1" data-color="#217040" data-spin="35 0 0"></div></div>',
      '<div data-sorolla-3d data-terrain="teide"></div>',
    ]) {
      const id = randomUUID()
      const { error } = await render(
        id,
        await scene({ name: 'Spatial', w: 480, h: 270, html: '<html><body>' + html + '</body></html>' }),
      )
      assert.ifError(error)
      assert.equal(timing(Buffer.from(readFileSync(asset(id), 'utf8').split(',')[1], 'base64')), 24)
    }
  })
  for (const [w, h] of [
    [481, 271],
    [1920, 1080],
    [1080, 1920],
  ]) {
    await t.test(w + ' × ' + h + ' CSS animation produces exactly 24 upright H.264 frames', async () => {
      const id = randomUUID()
      const { progress, error } = await render(id, await scene({ name: frame.name, w, h, html }))
      assert.ifError(error)
      assert.equal(progress[0], 0)
      assert.equal(progress.at(-1), 1)
      assert(progress.length >= 4 && progress.every((v, i) => !i || v > progress[i - 1]))
      const data = readFileSync(asset(id), 'utf8')
      assert(data.startsWith('data:video/mp4;base64,'))
      assert.equal(statSync(asset(id)).mode & 0o777, 0o600)
      const bytes = Buffer.from(data.split(',')[1], 'base64')
      assert.equal(timing(bytes), 24)
      const movie = await page.evaluate(inspect, id)
      assert.equal(movie.width, w + (w % 2))
      assert.equal(movie.height, h + (h % 2))
      assert(Math.abs(movie.duration - 1) < 0.01)
      for (let i = 0; i < 3; i++) {
        const f = movie.frames[i]
        assert(f.top > 180 && f.bottom > 170, JSON.stringify(movie))
        assert(Math.abs(f.green - [0.1, 0.5, 0.867][i]) < 0.025, JSON.stringify(movie))
      }
    })
  }
  await t.test('decoded AAC contains timed accents, and explicit silence omits the track', async () => {
    const id = randomUUID()
    const source = await scene({
      w: 270,
      h: 480,
      name: 'Accent',
      html,
      score: {
        layers: [
          {
            wave: 'sine',
            notes: [
              [0.5, 0.3, 440, 0.4],
              [0.5, 0.3, 660, 0.3],
            ],
          },
          { wave: 'noise', notes: [[0.8, 0.15, 5000, 0.25, 250]] },
        ],
      },
    })
    assert.ifError((await render(id, source)).error)
    const peaks = await page.evaluate(async (id) => {
      const bytes = Uint8Array.from(atob((await window.studio.readMedia(id)).split(',')[1]), (c) =>
        c.charCodeAt(0),
      ).buffer
      const audio = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(bytes)
      const pcm = audio.getChannelData(0)
      const peak = (start) =>
        pcm.slice(start, start + 4800).reduce((max, s) => Math.max(max, Math.abs(s)), 0)
      return [peak(0), peak(24000), peak(38400)]
    }, id)
    assert.ok(peaks[0] < 0.001 && peaks[1] > 0.1 && peaks[2] > 0.025, JSON.stringify(peaks))
    const muted = randomUUID()
    assert.ifError((await render(muted, { ...source, score: false })).error)
    assert.ok(!Buffer.from(readFileSync(asset(muted), 'utf8').split(',')[1], 'base64').includes('soun'))
  })
  await t.test('long scores and video drain independently for all 720 frames', async () => {
    const work = join(dir, 'encoder')
    mkdirSync(work)
    const jpeg = Buffer.from(
      await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 180
        return canvas.toDataURL('image/jpeg').split(',')[1]
      }),
      'base64',
    )
    const length = Buffer.alloc(4)
    length.writeUInt32BE(jpeg.length)
    const input = Buffer.concat(Array(720).fill(Buffer.concat([length, jpeg])))
    writeFileSync(
      join(work, 'score.json'),
      JSON.stringify({ style: 'pulse', melody: [48, 60, 63, 67], bpm: 120, hits: [0, 22] }),
    )
    execFileSync(join(dist, 'SorollaMotion'), ['320', '180', '720'], { cwd: work, input, timeout: 25000 })
    const bytes = readFileSync(join(work, 'movie.mp4'))
    assert.equal(timing(bytes), 720)
    assert.ok(bytes.includes('mp4a'))
  })
  await t.test('cancels a running movie and removes all partial outputs', async () => {
    const id = randomUUID()
    const { progress, error } = await render(id, frame, 30, true)
    assert.match(error, /Stopped/)
    assert(progress.some((p) => p > 0) && !progress.includes(1))
    assert(!existsSync(asset(id)))
    assert(!readdirSync(tmp).some((name) => name.startsWith('sorolla-motion-')))
  })
  await t.test('rejects invalid input and static clips without publishing an asset', async () => {
    const id = randomUUID()
    assert.match((await render('../escape')).error, /identifier/)
    assert.match((await render(id, frame, 31)).error, /duration/)
    assert.match((await render(id, { ...frame, w: 1921 })).error, /1920/)
    assert.match((await render(id, { ...frame, html: '<p>Static</p>' })).error, /animation/)
    assert.match((await render(id, { ...frame, html: frame.html.replace('85%', '5%') })).error, /animation/)
    await assert.rejects(
      scene({ ...frame, html: html.replace('<i>', '<script>void 0</script><i>') }),
      /Unsupported/,
    )
    assert(!existsSync(asset(id)))
  })
  assert.deepEqual(
    await app.evaluate(({ BrowserWindow }) => [globalThis.uiEvents, BrowserWindow.getAllWindows().length]),
    [[], 1],
  )
})
