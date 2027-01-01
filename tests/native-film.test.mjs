import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

// Keep Electron out of this check. Only stub the app path and save dialog.
// The asset store, request validation, native AVFoundation render and decoder
// all run against actual media in a disposable, offline profile.
async function prepare(folder) {
  const dist = join(folder, 'dist')
  mkdirSync(dist)
  execFileSync('/usr/bin/swiftc', [
    '-parse-as-library',
    '-target',
    (process.arch === 'arm64' ? 'arm64' : 'x86_64') + '-apple-macos26.0',
    '-O',
    'scripts/ExportVideo.swift',
    '-o',
    join(dist, 'SorollaExportVideo'),
  ])
  const electron = join(folder, 'electron.js')
  const outfile = join(dist, 'video.cjs')
  writeFileSync(
    electron,
    `
    export const app = {getPath: () => ${JSON.stringify(folder)}}
    export const dialog = {showSaveDialog: async (_, options) => ({filePath: ${JSON.stringify(folder)} + '/' + options.defaultPath})}
    export const safeStorage = {}
  `,
  )
  await build({
    stdin: {
      contents: "export * from './desktop/video-export'; export {validateEdit} from './src/validate-film'",
      resolveDir: process.cwd(),
    },
    platform: 'node',
    bundle: true,
    alias: { electron },
    outfile,
  })
  return createRequire(import.meta.url)(outfile)
}

async function inspect({ data, times }) {
  const video = document.createElement('video')
  video.muted = true
  await new Promise((resolve, reject) => {
    video.onloadeddata = resolve
    video.onerror = () => reject(Error('Unreadable video'))
    video.src = data
  })
  const canvas = document.createElement('canvas')
  canvas.width = 480
  canvas.height = 270
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const frames = []
  for (const at of times) {
    await new Promise((resolve) => {
      video.onseeked = resolve
      video.currentTime = at
    })
    ctx.drawImage(video, 0, 0, 480, 270)
    const rgb = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3)
    const pixels = ctx.getImageData(0, 0, 480, 270).data
    let orange = 0,
      blue = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] - pixels[i + 2] > 80) orange++
      if (pixels[i + 2] - pixels[i] > 70) blue++
    }
    frames.push({
      orange,
      blue,
      background: rgb(35, 50),
      driver: rgb(272, 171),
      dial: rgb(300, 78),
      upper: rgb(269, 55),
      lower: rgb(291, 192),
      left: rgb(181, 78),
    })
  }
  const context = new OfflineAudioContext(2, 1, 16000)
  const audio = await context
    .decodeAudioData(Uint8Array.fromBase64(data.split(',')[1]).buffer)
    .catch(() => null)
  let peak = 0
  const envelope = []
  if (audio) {
    const samples = audio.getChannelData(0)
    // Measure each 20ms window. AAC re-encoding changes individual samples,
    // but the sound at both sides of the splice must still match the source.
    for (let i = 0; i + 320 <= samples.length; i += 320) {
      let sum = 0
      for (const n of samples.subarray(i, i + 320)) {
        peak = Math.max(peak, Math.abs(n))
        sum += n * n
      }
      envelope.push(Math.sqrt(sum / 320))
    }
  }
  return {
    frames,
    peak,
    envelope,
    sound: audio?.duration,
    duration: video.duration,
    width: video.videoWidth,
    height: video.videoHeight,
  }
}

test(
  'Native video edits retain the original clip and write new, playable takes',
  { timeout: 90000 },
  async (t) => {
    const folder = mkdtempSync(join(tmpdir(), 'sorolla-test-native-film-'))
    let browser
    t.after(async () => {
      await browser?.close()
      rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
    })
    const { renderVideoEdit, exportVideo, validateEdit } = await prepare(folder)
    const media = join(folder, 'Media')
    mkdirSync(media)
    const id = randomUUID(),
      other = randomUUID()
    const asset = (id) => join(media, id + '.asset')
    const read = (id) => readFileSync(asset(id), 'utf8')
    const url = (file) => 'data:video/mp4;base64,' + readFileSync(file).toString('base64')
    const original = url('assets/samples/sorolla-studio-loop.mp4')
    writeFileSync(asset(id), original)
    const workspace = {
      id: 'one',
      active: 'movie',
      activeVideo: { movie: id },
      data: { designs: [{ id: 'movie', kind: 'video' }] },
      media: [other, id].map((id) => ({
        id,
        design: 'movie',
        stage: 'ready',
        kind: 'video',
        local: { name: 'Studio loop.mp4' },
      })),
    }
    writeFileSync(
      join(folder, 'studio.json'),
      JSON.stringify({ current: workspace.id, projects: [{ workspaces: [workspace] }] }),
    )
    const change = { from: '#ff6622', to: '#144ec7' }
    const keep = [
      { start: 0.4, end: 1.5 },
      { start: 2.5, end: 4 },
    ]
    await t.test(
      'reject invalid, unselected, out-of-bounds or stopped edits before publishing',
      async () => {
        assert.doesNotThrow(() => validateEdit({ id, keep, recolor: [change] }, 5))
        assert.throws(() => validateEdit({ id, keep }, 3), /Check the clip/)
        assert.throws(() => validateEdit({ id, recolor: [{ ...change, end: 6 }] }, 5), /Check the clip/)
        for (const request of [
          { id: other, keep },
          { id: '../file', keep },
          { id },
          { id, keep, track: 'other' },
          { id, keep: [] },
          { id, keep: keep.slice().reverse() },
          {
            id,
            keep: [
              { start: 1, end: 3 },
              { start: 2, end: 4 },
            ],
          },
          { id, keep: [{ start: 2, end: 12 }] },
          { id, keep: Array(33).fill(keep[0]) },
          { id, keep: [{ start: 0, end: 0.01 }] },
          { id, recolor: [{ ...change, from: 'not a color' }] },
          { id, recolor: [{ ...change, tolerance: NaN }] },
          { id, recolor: [{ ...change, region: { x: 0, y: 0.5, w: 1, h: 1 } }] },
          { id, recolor: [{ ...change, end: 8 }] },
          { id, recolor: Array(9).fill(change) },
          { id, keep, path: '/tmp/not-allowed' },
          { id, keep, sourceVolume: 0 },
        ])
          await assert.rejects(renderVideoEdit(request), /Check the clip|Reopen/)
        await assert.rejects(renderVideoEdit({ id, keep }, AbortSignal.abort()), /stopped/)
        assert.deepEqual(readdirSync(media), [id + '.asset'])
      },
    )
    browser = await chromium.launch({
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      env: { HOME: folder, TMPDIR: folder, PATH: '/usr/bin:/bin' },
      chromiumSandbox: true,
      headless: true,
      args: ['--disable-background-networking', '--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND'],
    })
    const page = await browser.newPage({ offline: true })
    const decode = (data, times) => page.evaluate(inspect, { data, times })
    const source = await decode(original, [0.5, 2.8])
    for (const track of ['audio', 'video']) {
      await t.test('isolate ' + track + ' without shifting the other track', async () => {
        const take = await renderVideoEdit({ id, track, keep: [{ start: 2, end: 4 }] })
        const out = await decode(read(take.id), [0.5, 2.8])
        assert(Math.abs(out.duration - source.duration) < 0.05)
        assert(out.frames[1].orange > 16000)
        assert(Math.max(...out.envelope.slice(110, 190)) > 0.001)
        if (track === 'audio') {
          assert(out.frames[0].orange > 16000)
          assert(Math.max(...out.envelope.slice(5, 90), ...out.envelope.slice(210, 240)) < 0.0001)
        } else {
          assert(out.frames[0].background.every((v) => v < 5))
          assert(Math.max(...out.envelope.slice(5, 90)) > 0.001)
        }
      })
    }
    const isBlue = ([r, , b]) => b - r > 70
    const isOrange = ([r, , b]) => r - b > 80
    await t.test(
      'recolor the rotating orange speaker while retaining its driver, dial, background and sound',
      async () => {
        const take = await renderVideoEdit({ id, recolor: [change] })
        assert.notEqual(take.id, id)
        assert.equal(take.name, 'Studio loop edit.mp4')
        const data = read(take.id)
        assert.equal(take.size, Buffer.from(data.split(',')[1], 'base64').length)
        const out = await decode(data, [0.5, 2.8])
        assert.equal(out.width, 1280)
        assert.equal(out.height, 720)
        assert(Math.abs(out.duration - take.duration) < 0.02)
        assert(Math.abs(out.duration - source.duration) < 0.05)
        assert(out.peak > 0.005 && Math.abs(out.sound - out.duration) < 0.1)
        for (let i = 0; i < 2; i++) {
          const expected = source.frames[i],
            frame = out.frames[i]
          assert(
            expected.orange > 16000 &&
              frame.blue > expected.orange * 0.9 &&
              frame.orange < expected.orange * 0.06,
            JSON.stringify(frame),
          )
          for (const field of i === 0 ? ['background', 'driver', 'dial'] : ['background'])
            assert(
              frame[field].every((v, k) => Math.abs(v - expected[field][k]) < 14),
              JSON.stringify(frame),
            )
        }
      },
    )
    await t.test(
      'cut out the middle, retaining audio sync, source-clock effects and top-left regions',
      async () => {
        const take = await renderVideoEdit({
          id,
          keep,
          recolor: [
            { ...change, start: 0.4, end: 0.9 },
            { ...change, start: 2.5, end: 3, region: { x: 0, y: 0, w: 1, h: 0.25 } },
          ],
        })
        const out = await decode(read(take.id), [0.1, 0.75, 1.4, 2.1])
        assert(Math.abs(out.duration - 2.6) < 0.04 && Math.abs(take.duration - 2.6) < 0.04)
        assert(out.peak > 0.005 && Math.abs(out.sound - out.duration) < 0.1)
        const expected = [...source.envelope.slice(20, 75), ...source.envelope.slice(125, 200)]
        const error = out.envelope.reduce((sum, level, i) => sum + Math.abs(level - expected[i]), 0)
        const relativeError = error / expected.reduce((sum, level) => sum + level, 0)
        assert(relativeError < 0.12, 'Audio envelope error ' + relativeError)
        const [opening, hold, later, finish] = out.frames
        assert(isBlue(opening.left) && hold.orange > 16000)
        assert(isBlue(later.upper) && isOrange(later.lower) && !isOrange(later.left), JSON.stringify(later))
        assert(finish.orange > 16000 && finish.blue < 100)
      },
    )
    await t.test('the original export path still accepts a muted source and preserves video', async () => {
      assert((await exportVideo(null, { id, name: 'export', sourceMuted: true })).size > 0)
      const out = await decode(url(join(folder, 'export.mp4')), [0.5])
      assert.equal(out.sound, undefined)
      assert(out.frames[0].orange > 16000 && Math.abs(out.duration - source.duration) < 0.05)
    })
    await t.test('every export format has the chosen size, frame rate, codec and length', async () => {
      const seen = []
      const save = async (name, output) => {
        const { path } = await exportVideo(null, { id, name, output }, { progress: (n) => seen.push(n) })
        return readFileSync(path)
      }
      const mp4 = await save('small', { format: 'mp4', codec: 'h264', side: 480, quality: 'low', fps: 24 })
      const out = await decode('data:video/mp4;base64,' + mp4.toString('base64'), [0.5])
      assert.deepEqual([out.width, out.height], [854, 480])
      assert(out.peak > 0.005 && out.frames[0].orange > 16000)
      assert(Math.abs(out.duration - source.duration) < 0.06)
      const best = await save('best', { format: 'mp4', codec: 'h264', side: 480, quality: 'high' })
      assert(best.length > mp4.length)
      const quiet = await save('quiet', { format: 'mp4', codec: 'h264', sound: false })
      const muted = await decode('data:video/mp4;base64,' + quiet.toString('base64'), [0.5])
      assert.equal(muted.sound, undefined)
      assert((await save('hevc', { format: 'mp4', codec: 'hevc', side: 480 })).includes('hvc1'))
      assert((await save('master', { format: 'mov', codec: 'prores' })).includes('apcn'))
      // Each frame carries a graphic control block with its delay.
      const gif = await save('loop', { format: 'gif', side: 240, fps: 15 })
      assert.equal(gif.toString('latin1', 0, 6), 'GIF89a')
      assert.deepEqual([gif.readUInt16LE(6), gif.readUInt16LE(8)], [426, 240])
      let frames = 0,
        length = 0
      for (let at = 0; (at = gif.indexOf(Buffer.from([0x21, 0xf9, 4]), at)) >= 0; at += 8)
        if (gif[at + 7] === 0) {
          frames++
          length += gif.readUInt16LE(at + 4)
        }
      assert.equal(frames, Math.round(source.duration * 15))
      assert(Math.abs(length / 100 - source.duration) < 0.05)
      assert.equal((await save('sound', { format: 'wav' })).toString('latin1', 0, 4), 'RIFF')
      assert((await save('voice', { format: 'm4a' })).includes('mp4a'))
      assert(seen.includes(0) && seen.some((n) => n > 0.5) && seen.every((n) => n >= 0 && n <= 1))
      await assert.rejects(
        exportVideo(null, { id, name: 'none', sourceMuted: true, output: { format: 'wav' } }),
        /no sound/,
      )
      const stopped = new AbortController()
      const request = { id, name: 'stopped', output: { format: 'mov', codec: 'prores' } }
      const progress = (n) => n > 0 && stopped.abort()
      assert.equal(await exportVideo(null, request, { signal: stopped.signal, progress }), false)
      assert(!readdirSync(folder).includes('stopped.mov'))
    })
    await t.test('trim to the selected 2.6–2.8 seconds and play the retained frames', async () => {
      const take = await renderVideoEdit({ id, keep: [{ start: 2.6, end: 2.8 }] })
      const out = await decode(read(take.id), [0.1])
      assert(Math.abs(out.duration - 0.2) < 0.02)
      assert(out.frames[0].orange > 16000 && out.peak > 0.005)
    })
    assert.equal(read(id), original)
    assert.equal(readdirSync(media).length, 6)
  },
)
