import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  writeFileSync,
  readFileSync,
  existsSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  mkdirSync,
  readdirSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'

// A portrait animation and synthetic A4 soundtrack, with no camera or mic.
async function record() {
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 400
  const context = canvas.getContext('2d')
  const stream = canvas.captureStream(24)
  const audio = new AudioContext()
  const tone = audio.createOscillator()
  const output = audio.createMediaStreamDestination()
  tone.connect(output)
  stream.addTrack(output.stream.getAudioTracks()[0])
  const recorder = new MediaRecorder(stream, { mimeType: 'video/mp4;codecs="avc1.42E01E,mp4a.40.2"' })
  const done = new Promise((resolve, reject) => {
    recorder.ondataavailable = (ev) => resolve(ev.data)
    recorder.onerror = (ev) => reject(ev.error)
  })
  await audio.resume()
  recorder.start()
  tone.start()
  for (let i = 0; i < 42; i++) {
    context.fillStyle = i < 20 ? 'green' : 'navy'
    context.fillRect(0, 0, 320, 400)
    await new Promise((resolve) => setTimeout(resolve, 52))
  }
  recorder.stop()
  const blob = await done
  stream.getTracks().forEach((track) => track.stop())
  await audio.close()
  return new Uint8Array(await blob.arrayBuffer()).toBase64()
}

function audioTrack(dir) {
  // First half-second is silent. The trim should place the following A5
  // immediately at the chosen timeline position.
  const path = join(dir, 'tone.wav'),
    result = join(dir, 'tone.m4a')
  const size = 44100 * 4
  const pcm = Buffer.alloc(44 + size)
  pcm.write('RIFF', 0)
  pcm.writeUInt32LE(size + 36, 4)
  pcm.write('WAVEfmt ', 8)
  pcm.writeUInt32LE(16, 16)
  pcm.writeUInt16LE(1, 20)
  pcm.writeUInt16LE(1, 22)
  pcm.writeUInt32LE(44100, 24)
  pcm.writeUInt32LE(88200, 28)
  pcm.writeUInt16LE(2, 32)
  pcm.writeUInt16LE(16, 34)
  pcm.write('data', 36)
  pcm.writeUInt32LE(size, 40)
  for (let i = 22050; i < size / 2; i++)
    pcm.writeInt16LE(20000 * Math.sin((i * 2 * Math.PI * 880) / 44100), 44 + i * 2)
  writeFileSync(path, pcm)
  execFileSync('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', path, result])
  return readFileSync(result).toString('base64')
}

async function inspect(data) {
  const node = document.createElement('video')
  node.muted = true
  node.src = 'data:video/mp4;base64,' + data
  document.body.append(node)
  await new Promise((resolve, reject) => {
    node.onloadedmetadata = resolve
    node.onerror = reject
  })
  const canvas = document.createElement('canvas')
  canvas.width = node.videoWidth
  canvas.height = node.videoHeight
  const context = canvas.getContext('2d')
  const red = []
  for (const time of [0.22, 0.85, 1.88]) {
    await new Promise((resolve) => {
      node.onseeked = resolve
      node.currentTime = time
    })
    context.drawImage(node, 0, 0)
    const pixels = context.getImageData(0, 0, 320, 200).data
    let count = 0
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] > 150 && pixels[i + 1] < 90 && pixels[i + 2] < 90) count++
    red.push(count)
  }
  node.remove()
  const result = { duration: node.duration, width: canvas.width, height: canvas.height, red }
  const ac = new OfflineAudioContext(1, 1, 16000)
  const audio = await ac.decodeAudioData(Uint8Array.fromBase64(data).buffer).catch(() => null)
  if (!audio) return result
  const samples = audio.getChannelData(0)
  const level = (t, f) => {
    let a = 0,
      b = 0
    for (let i = 0; i < 1600; i++) {
      const n = samples[Math.floor(t * 16000) + i] || 0
      a += n * Math.sin((i * 2 * Math.PI * f) / 16000)
      b += n * Math.cos((i * 2 * Math.PI * f) / 16000)
    }
    return Math.hypot(a, b) / 800
  }
  return {
    ...result,
    base: level(0.15, 440),
    first: level(0.72, 880),
    second: level(1.42, 880),
    past: level(1.85, 880),
  }
}

test(
  'Native video export preserves timing, trims, local audio levels and caption visibility',
  { timeout: 60000 },
  async (t) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-test-export-')))
    let app
    t.after(async () => {
      await app?.close()
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    })
    const dist = join(dir, 'dist'),
      profile = join(dir, 'profile'),
      assets = join(profile, 'Media')
    mkdirSync(dist)
    mkdirSync(assets, { recursive: true })
    const main = join(dist, 'main.cjs')
    execFileSync('/usr/bin/swiftc', [
      '-parse-as-library',
      '-target',
      process.arch === 'arm64' ? 'arm64-apple-macos26.0' : 'x86_64-apple-macos26.0',
      'scripts/ExportVideo.swift',
      '-o',
      join(dist, 'SorollaExportVideo'),
    ])
    await build({
      stdin: {
        contents: `
    import {app,BrowserWindow,dialog,session} from 'electron'
    import {exportVideo} from './desktop/video-export'
    globalThis.exportRequest=async (request,path)=>{
      dialog.showSaveDialog=async (win,options)=>{
        if(win!==globalThis.win||options.filters[0].extensions[0]!=='mp4')throw Error('wrong save panel')
        return {filePath:path,canceled:!path}
      }
      return exportVideo(globalThis.win,request)
    }
    app.whenReady().then(()=>{
      session.defaultSession.setPermissionRequestHandler((_,__,cb)=>cb(false))
      session.defaultSession.webRequest.onBeforeRequest((req,cb)=>cb({cancel:! /^(file|data|about):/.test(req.url)}))
      const win=globalThis.win=new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
      win.webContents.setAudioMuted(true)
      win.loadFile(__dirname+'/test.html')
    })
  `,
        resolveDir: process.cwd(),
      },
      bundle: true,
      external: ['electron'],
      platform: 'node',
      outfile: main,
    })
    await build({
      entryPoints: ['src/video-caption-draw.ts'],
      bundle: true,
      globalName: 'fixture',
      outfile: join(dist, 'fixture.js'),
    })
    writeFileSync(
      join(dist, 'test.html'),
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; media-src data:"><body><script src="fixture.js"></script>`,
    )
    app = await _electron.launch({
      args: [main, '--user-data-dir=' + profile],
      env: { HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin' },
    })
    const page = await app.firstWindow()
    await page.waitForURL('**/test.html')
    const id = randomUUID(),
      sound = randomUUID(),
      effect = randomUUID(),
      other = randomUUID()
    const source = await page.evaluate(record)
    const raw = 'data:video/mp4;base64,' + source
    writeFileSync(join(assets, id + '.asset'), raw)
    writeFileSync(join(assets, sound + '.asset'), 'data:audio/mp4;base64,' + audioTrack(dir))
    const silentFrame = Buffer.alloc(417)
    silentFrame.set([0xff, 0xfb, 0x90, 0xc0])
    writeFileSync(
      join(assets, effect + '.asset'),
      'data:audio/mpeg;base64,' + Buffer.concat(Array(40).fill(silentFrame)).toString('base64'),
    )
    const media = [
      { id, kind: 'video', design: 'movie' },
      { id: sound, kind: 'speech', design: 'movie' },
      { id: effect, kind: 'sound', design: 'movie' },
      { id: other, kind: 'speech', design: 'other' },
    ].map((m) => ({ ...m, stage: 'ready' }))
    writeFileSync(
      join(profile, 'studio.json'),
      JSON.stringify({ current: 'w', projects: [{ workspaces: [{ id: 'w', active: 'movie', media }] }] }),
    )
    const save = (request, path) =>
      app.evaluate((_, args) => globalThis.exportRequest(...args), [request, path])
    const overlays = await page.evaluate(() =>
      fixture.renderCaptions(
        [
          {
            id: 'title',
            start: 0.48,
            end: 1.26,
            text: 'Title',
            x: 0.5,
            y: 0.25,
            size: 11,
            color: '#ff0000',
            bold: true,
            align: 'center',
            background: true,
          },
        ],
        320,
        400,
      ),
    )
    const layer = {
      id: 'a',
      source: sound,
      start: 0.6,
      trim: 0.6,
      duration: 0.45,
      volume: 0.5,
      muted: false,
    }
    const mix = [layer, { ...layer, id: 'b', start: 1.25, volume: 0.25 }]
    await t.test(
      'rejects invalid requests, preserves existing destinations and honors cancellation',
      async () => {
        assert.equal(await save({ id }, null), false)
        const path = join(dir, 'keep.mp4')
        writeFileSync(path, 'keep')
        await assert.rejects(save({ id }, path), /new file name/)
        assert.equal(readFileSync(path, 'utf8'), 'keep')
        for (const request of [
          { id: '../file' },
          { id, sourceVolume: -1 },
          { id, output: { format: 'avi' } },
          { id, output: { format: 'mp4', codec: 'prores' } },
          { id, output: { format: 'gif', fps: 500 } },
          { id, mix: Array(9).fill(layer) },
          { id, mix: [{ ...layer, source: other }] },
          { id, mix: [{ ...layer, trim: -0.1 }] },
          { id, overlays: [{ ...overlays[0], data: 'https://invalid.invalid' }] },
        ])
          await assert.rejects(save(request, path), /Check video/)
        const outside = join(dir, 'invalid.mp4')
        await assert.rejects(save({ id, mix: [{ ...layer, start: 99 }] }, outside), /outside/)
        assert(!existsSync(outside))
      },
    )
    const render = async (name, request) => {
      const dest = join(dir, name + '.mp4')
      assert.equal((await save({ id, ...request }, dest)).path, dest)
      const result = await page.evaluate(inspect, readFileSync(dest).toString('base64'))
      assert.equal(result.width, 320)
      assert.equal(result.height, 400)
      assert(result.duration > 2)
      return result
    }
    await t.test(
      'mixes two independently timed A5 regions and an attenuated source under a timed title',
      async () => {
        const result = await render('mix', { sourceVolume: 0.2, mix, overlays })
        assert(result.red[0] === 0 && result.red[1] > 100 && result.red[2] === 0, JSON.stringify(result))
        assert(result.base > 0.09 && result.base < 0.34, JSON.stringify(result))
        assert(result.first > 0.18 && result.first < 0.4, JSON.stringify(result))
        assert(result.second > 0.08 && result.second < result.first * 0.65, JSON.stringify(result))
        assert(result.past < 0.01)
      },
    )
    await t.test('source and added tracks can be muted independently or together', async () => {
      const result = await render('muted-base', {
        sourceMuted: true,
        mix: [layer, { ...mix[1], muted: true }],
      })
      assert(result.base < 0.01 && result.first > 0.18 && result.second < 0.01, JSON.stringify(result))
      assert.equal((await render('silent', { sourceMuted: true })).base, undefined)
    })
    await t.test('mixes an overlapping MP3 effect with the AAC layer', async () => {
      const result = await render('overlap', {
        sourceMuted: true,
        mix: [layer, { ...layer, id: 'mp3', source: effect, trim: 0, duration: 0.7 }],
      })
      assert(result.first > 0.18 && result.first < 0.4, JSON.stringify(result))
    })
    assert.equal(readFileSync(join(assets, id + '.asset'), 'utf8'), raw)
    assert.equal(
      readdirSync(dir).some((f) => f.startsWith('sorolla-video-')),
      false,
    )
  },
)
