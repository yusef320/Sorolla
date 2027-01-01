import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  realpathSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'

function wave() {
  const size = 44100 * 2
  const buffer = Buffer.alloc(44 + size)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(size + 36, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(44100, 24)
  buffer.writeUInt32LE(88200, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(size, 40)
  return buffer
}

// Portrait H.264 recording with a synthetic AAC track. Neither a camera nor
// a microphone is requested, and all test playback is muted.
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
  for (let i = 0; i < 16; i++) {
    context.fillStyle = i < 7 ? 'green' : 'navy'
    context.fillRect(0, 0, 320, 400)
    await new Promise((resolve) => setTimeout(resolve, 52))
  }
  recorder.stop()
  const blob = await done
  stream.getTracks().forEach((track) => track.stop())
  await audio.close()
  return new Uint8Array(await blob.arrayBuffer()).toBase64()
}

async function play(data) {
  const tag = data.startsWith('data:audio/') ? 'audio' : 'video'
  const html = fixture.renderHTML(
    { html: '<' + tag + ' src="@asset(a)"></' + tag + '>' },
    [{ id: 'a', data }],
    false,
  )
  const node = new DOMParser().parseFromString(html, 'text/html').querySelector(tag)
  document.body.append(node)
  node.muted = true
  await node.play()
  for (let i = 0; i < 80 && node.currentTime < 0.1; i++) await new Promise((r) => setTimeout(r, 25))
  node.pause()
  const result = {
    played: node.currentTime > 0 && Number.isFinite(node.duration),
    duration: node.duration,
    audio: node.webkitAudioDecodedByteCount > 0,
    ratio: tag === 'video' ? node.videoWidth / node.videoHeight : null,
  }
  node.remove()
  return result
}

test(
  'Import local audio and video using a private native playback copy',
  { timeout: 60_000 },
  async (t) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-test-import-')))
    let app
    t.after(async () => {
      await app?.close()
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    })
    const dist = join(dir, 'dist')
    const profile = join(dir, 'profile')
    const media = join(profile, 'Media')
    mkdirSync(dist)
    execFileSync('/usr/bin/swiftc', [
      '-parse-as-library',
      '-target',
      process.arch === 'arm64' ? 'arm64-apple-macos26.0' : 'x86_64-apple-macos26.0',
      'scripts/ImportMedia.swift',
      '-o',
      join(dist, 'SorollaImportMedia'),
    ])
    const main = join(dist, 'main.cjs')
    await build({
      stdin: {
        contents: `
      import { app, BrowserWindow, dialog, session } from 'electron'
      import { importMedia } from './desktop/import-media'
      import { readGenerated, saveMedia, hydrateMedia, exportGenerated } from './desktop/media'
      Object.assign(globalThis, {readGenerated,saveMedia,hydrateMedia,exportGenerated})
      globalThis.pick = async path=>{
        dialog.showOpenDialog = async (window,options)=>{
          if(window!==globalThis.win || !options.filters[0].extensions.includes('mp4')) throw Error('picker')
          return path ? {canceled:false,filePaths:[path]} : {canceled:true,filePaths:[]}
        }
        return importMedia(globalThis.win)
      }
      app.whenReady().then(()=>{
        session.defaultSession.setPermissionRequestHandler((_,__,cb)=>cb(false))
        session.defaultSession.webRequest.onBeforeRequest((req,cb)=>cb({cancel:! /^(file|data|about):/.test(req.url)}))
        const win=globalThis.win=new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
        win.webContents.setAudioMuted(true)
        win.loadFile(__dirname+'/fixture.html')
      })
    `,
        resolveDir: process.cwd(),
      },
      platform: 'node',
      external: ['electron'],
      bundle: true,
      outfile: main,
    })
    await build({
      entryPoints: ['src/html.ts'],
      globalName: 'fixture',
      loader: { '.jpg': 'empty' },
      bundle: true,
      outfile: join(dist, 'fixture.js'),
    })
    writeFileSync(
      join(dist, 'fixture.html'),
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; media-src data:"><body><script src="fixture.js"></script>`,
    )
    app = await _electron.launch({
      args: [main, '--user-data-dir=' + profile],
      env: { HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin' },
    })
    const page = await app.firstWindow()
    await page.waitForURL('**/fixture.html')
    const pick = (path) => app.evaluate((_, p) => globalThis.pick(p), path)
    const fixture = (name, bytes) => {
      const path = join(dir, name)
      writeFileSync(path, bytes)
      return path
    }
    const verify = async (path, kind, format, converted) => {
      const before = readFileSync(path)
      const result = await pick(path)
      assert.equal(result.kind, kind)
      assert.equal(join(dir, result.name), path)
      assert.equal(result.converted, converted)
      assert.ok(result.duration > 0.5 && result.duration < 1.6)
      assert.ok(result.size > 0 && result.size < 29 * 1024 * 1024)
      assert.ok(readFileSync(path).equals(before))
      const { id } = result
      assert.match(id, /^[a-f0-9-]{36}$/)
      const stored = join(media, id + '.asset')
      assert.equal(statSync(stored).mode & 0o777, 0o600)
      const data = await app.evaluate((_, id) => globalThis.readGenerated(id), id)
      assert.ok(data.startsWith('data:' + format + ';base64,'))
      assert.equal(data, readFileSync(stored, 'utf8'))
      const bytes = Buffer.from(data.split(',')[1], 'base64')
      assert.equal(bytes.length, result.size)
      if (!converted) assert.ok(bytes.equals(before))
      const played = await page.evaluate(play, data)
      assert.equal(played.played, true)
      assert.equal(played.audio, true)
      assert.ok(Math.abs(played.duration - result.duration) < 0.25)
      if (kind === 'video') assert.ok(Math.abs(played.ratio - 0.8) < 0.01)
      return { id, data, bytes }
    }

    await t.test(
      'rejects links, empty, unsupported, corrupt and oversized files without disclosing paths',
      async () => {
        assert.equal(await pick(null), undefined)
        const path = fixture('private.mp4', Buffer.from('0000ftypisominvalid movie'))
        const link = join(dir, 'symlink.mp4')
        symlinkSync(path, link)
        for (const p of [
          link,
          path,
          fixture('empty.mp3', ''),
          fixture('pretend.wav', '<html>'),
          fixture('unsafe.m3u8', '#EXTM3U'),
          fixture('broken.mp3', 'ID3 bad contents'),
        ])
          await assert.rejects(
            pick(p),
            (e) => /Choose a playable/.test(e.message) && !e.message.split('\n')[0].includes(dir),
          )
        truncateSync(path, 300 * 1024 * 1024 + 1)
        await assert.rejects(pick(path), /300 MB/)
        assert.equal(readdirSync(profile).includes('Media'), false)
      },
    )
    await t.test('retains MP3 bytes, rehydrates by ID and refuses collisions', async () => {
      const silence = Buffer.alloc(417)
      silence.set([0xff, 0xfb, 0x90, 0xc0])
      const path = fixture('Ambient study.MP3', Buffer.concat(Array(40).fill(silence)))
      const { id, data } = await verify(path, 'speech', 'audio/mpeg', false)
      await assert.rejects(
        app.evaluate((_, id) => globalThis.saveMedia(id, 'replacement'), id),
        /EEXIST/,
      )
      const restored = await app.evaluate(
        (_, id) =>
          globalThis.hydrateMedia(
            JSON.stringify({ assets: [{ id: 'media-' + id, generated: id, data: '@media(' + id + ')' }] }),
          ),
        id,
      )
      assert.equal(JSON.parse(restored).assets[0].data, data)
      assert.equal(
        readdirSync(media).some((f) => f.endsWith('.partial')),
        false,
      )
      await assert.rejects(
        app.evaluate(() => globalThis.readGenerated('../elsewhere')),
        /Invalid media/,
      )
    })
    await t.test('converts WAV to playable AAC, exports .m4a and reimports losslessly', async () => {
      const { id, bytes } = await verify(fixture('Recording.wav', wave()), 'speech', 'audio/mp4', true)
      const saved = join(dir, 'Voice.m4a')
      const extension = await app.evaluate(
        async ({ dialog }, { id, saved }) => {
          let ext
          dialog.showSaveDialog = async (_, options) => {
            ext = options.filters[0].extensions[0]
            return { filePath: saved, canceled: false }
          }
          await globalThis.exportGenerated(globalThis.win, id)
          return ext
        },
        { id, saved },
      )
      assert.equal(extension, 'm4a')
      assert.ok(readFileSync(saved).equals(bytes))
      await verify(saved, 'speech', 'audio/mp4', false)
    })
    const clip = Buffer.from(await page.evaluate(record), 'base64')
    const original = fixture('Portrait clip.mp4', clip)
    await t.test('retains small H.264 MP4 and M4V without recompression', async () => {
      await verify(original, 'video', 'video/mp4', false)
      await verify(fixture('Clip.m4v', clip), 'video', 'video/mp4', false)
    })
    await t.test('remuxes QuickTime to MP4, maintaining sound and portrait orientation', async () => {
      const movie = join(dir, 'Portrait.mov')
      execFileSync(
        '/usr/bin/avconvert',
        ['--source', original, '--preset', 'PresetPassthrough', '--output', movie],
        { stdio: 'pipe' },
      )
      await verify(movie, 'video', 'video/mp4', true)
    })
    await t.test(
      'creates a compact copy of an oversized MP4 without losing sound or portrait orientation',
      async () => {
        const free = Buffer.alloc(8)
        free.writeUInt32BE(39 * 1024 * 1024, 0)
        free.write('free', 4)
        const large = fixture('Large.mp4', Buffer.concat([clip, free]))
        truncateSync(large, clip.length + 39 * 1024 * 1024)
        await verify(large, 'video', 'video/mp4', true)
      },
    )
    assert.equal(
      readdirSync(dir).some((f) => f.startsWith('sorolla-import-')),
      false,
    )
  },
)
