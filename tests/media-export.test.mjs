import test from 'node:test'
import assert from 'node:assert/strict'
import { realpathSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import JSZip from 'jszip'

// Synthetic canvas animation and silence, without microphone, file picker,
// provider calls, certificates or a pre-existing workspace.
async function makeFixtures() {
  async function clip(type, codec) {
    const c = document.createElement('canvas')
    c.width = 160
    c.height = 90
    const paint = c.getContext('2d')
    const stream = c.captureStream(24)
    const recorder = new MediaRecorder(stream, { mimeType: type + ';codecs="' + codec + '"' })
    const done = new Promise((resolve, reject) => {
      recorder.ondataavailable = (ev) => resolve(ev.data)
      recorder.onerror = (ev) => reject(ev.error)
    })
    recorder.start()
    for (let i = 0; i < 13; i++) {
      paint.fillStyle = i < 6 ? 'red' : 'blue'
      paint.fillRect(0, 0, c.width, c.height)
      await new Promise((resolve) => setTimeout(resolve, 52))
    }
    recorder.stop()
    const blob = await done
    stream.getTracks().forEach((track) => track.stop())
    return (
      'data:' + type + ';base64,' + btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))
    )
  }
  // Silent mono MPEG-1 Layer III frames at 128 kbps, 44.1 kHz.
  const silence = String.fromCharCode(0xff, 0xfb, 0x90, 0xc0) + '\x00'.repeat(413)
  const [mp4, webm] = await Promise.all([clip('video/mp4', 'avc1.42E01E'), clip('video/webm', 'vp8')])
  const mp3 = 'data:audio/mpeg;base64,' + btoa(silence.repeat(40))
  const assets = [mp4, webm, mp3].map((data, index) => ({
    id: 'asset-' + index,
    name: 'PRIVATE_GENERATION_NAME',
    data,
  }))
  const frame = {
    id: 'first',
    name: 'Media',
    w: 480,
    h: 300,
    html: fixture.normalize(
      '<style>body{margin:0} video{width:160px;height:90px}</style>' +
        '<video src="@asset(asset-0)" data-s-locked="1" data-s-group="group-123" autoplay loop muted onplay="alert(1)" poster="https://invalid.invalid/p.jpg" data-go="2"><track src="file:///tmp/bad.vtt">PRIVATE_FALLBACK</video>' +
        '<video src="@asset(asset-1)"></video><audio src="@asset(asset-2)" autoplay></audio>' +
        '<a href="#" data-go="2" data-go-hash="end">Continue</a>',
    ),
  }
  const other = { id: 'second', name: 'Outro', w: 480, h: 300, html: '<h1 id="end">Complete</h1>' }
  const design = { name: 'Listening', kind: 'slides', frames: [frame, other] }
  const facts = await fixture.handoffFacts(design, { assets }, new AbortController().signal)
  const prompt = fixture.implementationRequest(facts, 'Build @asset(asset-0) ' + mp3)
  fixture.present(design, assets)
  return {
    prompt,
    job: {
      name: design.name,
      kind: design.kind,
      duration: 1,
      frames: design.frames.map((b) => ({ ...b, html: fixture.renderHTML(b, assets, false) })),
    },
  }
}

async function play() {
  const doc = document.querySelector('iframe')?.contentDocument ?? document
  const media = [...doc.querySelectorAll('video,audio')]
  return Promise.all(
    media.map(async (node) => {
      node.muted = true
      await node.play()
      for (let i = 0; i < 60 && node.currentTime === 0; i++) await new Promise((r) => setTimeout(r, 50))
      node.pause()
      return [node.controls, node.videoWidth ?? 0, node.currentTime > 0, Number.isFinite(node.duration)]
    }),
  )
}

test('safe media playback and offline exports', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-media-')))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  const bundle = (contents, opts) =>
    build({ stdin: { contents, resolveDir: process.cwd() }, bundle: true, ...opts })
  await bundle(
    `
    import {app,BrowserWindow,session} from 'electron'
    import {renderExport} from './desktop/export'
    import {pathToFileURL} from 'node:url'
    globalThis.exportJob=async(job,format)=>(await renderExport({...job,format})).toString('base64')
    app.whenReady().then(()=>{
      const allowed=new Set(['fixture.html','fixture.js','single.html','index.html','screen-2.html'].map(name=>pathToFileURL(__dirname+'/'+name).href))
      session.defaultSession.setPermissionRequestHandler((_,__,cb)=>cb(false))
      session.defaultSession.webRequest.onBeforeRequest((req,cb)=>cb({cancel:!allowed.has(req.url.split('#')[0])&&!/^(about|data):/.test(req.url)}))
      const win=globalThis.win=new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
      win.webContents.setAudioMuted(true)
      win.loadFile(__dirname+'/fixture.html')
    })
  `,
    { platform: 'node', external: ['electron'], outfile: main },
  )
  await bundle(
    `
    import {createRoot} from 'react-dom/client'
    import {createElement} from 'react'
    import {Preview} from './src/Present'
    export {normalize,renderHTML} from './src/html'
    export {handoffFacts} from './src/handoff-facts'
    export {implementationRequest} from './src/handoff-prompt'
    export function present(d,assets){
      const root=createRoot(document.getElementById('root'))
      root.render(createElement(Preview,{d,b:d.frames[0],assets,close:()=>root.unmount()}))
    }
  `,
    {
      globalName: 'fixture',
      loader: { '.jpg': 'empty', '.css': 'empty' },
      jsx: 'automatic',
      outfile: join(dir, 'fixture.js'),
    },
  )
  writeFileSync(
    join(dir, 'fixture.html'),
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src about: 'self'; media-src data:; img-src data:"><div id="root"></div><script src="fixture.js"></script>`,
  )
  app = await _electron.launch({
    args: [main, '--user-data-dir=' + dir],
    env: { HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin' },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(5000)
  await page.waitForURL('**/fixture.html')
  await t.test(
    'rejects inline, external, invalid, missing, mismatched and out-of-context media sources',
    async () => {
      const result = await page.evaluate(() =>
        fixture.renderHTML(
          {
            html:
              '<audio src="https://invalid.invalid/bad"></audio><video src="data:video/mp4;base64,ABCD"></video>' +
              '<video src="@asset(bad)"></video><video src="@asset(voice)"></video><video src="@asset(missing)"></video>' +
              '<img src="@asset(voice)"><a href="@asset(voice)">Link</a><p>@asset(voice)</p><video><source src="file:///etc/passwd"></video>',
          },
          [
            { id: 'bad', data: 'data:video/mp4;base64,ABCD" onplay="throw 1' },
            { id: 'voice', data: 'data:audio/mpeg;base64,ABCD' },
          ],
        ),
      )
      assert.doesNotMatch(result, /<(?:video|audio|source|track)|invalid\.invalid|ABCD|onplay|file:|@asset/)
      assert.match(result, /media-src data:/)
    },
  )
  const { job, prompt } = await page.evaluate(makeFixtures)
  const render = async (format) =>
    Buffer.from(await app.evaluate((_, args) => globalThis.exportJob(...args), [job, format]), 'base64')
  const played = [
    [true, 160, true, true],
    [true, 160, true, true],
    [true, 0, true, true],
  ]
  await t.test(
    'presenter plays MP4, WebM and MP3, keeps media controls independent of slide navigation and omits binary and private metadata from handoff',
    async () => {
      assert.doesNotMatch(prompt, /PRIVATE_|@asset\(|data:(audio|video)|asset-0/)
      assert.match(prompt, /"tag":"video"/)
      assert.match(job.frames[0].html, /data-s-group="group-123"/)
      assert.match(job.frames[0].html, /data-s-locked="1"/)
      const frame = page.frameLocator('iframe')
      await frame.locator('video').first().waitFor({ state: 'attached' })
      assert.deepEqual(await page.evaluate(play), played)
      await frame.locator('audio').evaluate((audio) => {
        audio.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
        )
        audio.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      })
      await frame.locator('video').first().waitFor({ state: 'attached' })
      await page.evaluate(() => document.querySelector('iframe').contentDocument.querySelector('a').click())
      await frame.getByText('Complete').waitFor({ state: 'attached' })
    },
  )
  await t.test(
    'visual exports capture the first frame and advance embedded clips in silent motion exports',
    async () => {
      const png = (await render('png')).toString('base64')
      const movie = (await render('webm')).toString('base64')
      const [still, end] = await page.evaluate(
        async ({ png, movie }) => {
          const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
          const sample = (element) => {
            ctx.drawImage(element, 0, 0)
            return [...ctx.getImageData(40, 30, 1, 1).data]
          }
          const image = new Image()
          image.src = 'data:image/png;base64,' + png
          await image.decode()
          const clip = document.createElement('video')
          clip.src = 'data:video/webm;base64,' + movie
          await new Promise((ok, no) => {
            clip.onloadeddata = ok
            clip.onerror = no
          })
          clip.currentTime = 0.95
          await new Promise((ok, no) => {
            clip.onseeked = ok
            clip.onerror = no
          })
          return [sample(image), sample(clip)]
        },
        { png, movie },
      )
      assert.ok(still[0] > 180 && still[2] < 80, 'Expected red still, got ' + still)
      assert.ok(end[0] < 80 && end[2] > 180, 'Expected blue end frame, got ' + end)
    },
  )
  await t.test(
    'standalone HTML and linked ZIP keep offline playback, asset bytes and controls after leaving the editor',
    async () => {
      const html = (await render('html')).toString()
      const zip = await JSZip.loadAsync(await render('zip'))
      const index = await zip.file('index.html').async('string')
      assert.match(index, /href="screen-2.html#end"/)
      writeFileSync(join(dir, 'screen-2.html'), await zip.file('screen-2.html').async('string'))
      for (const [name, text] of [
        ['single.html', html],
        ['index.html', index],
      ]) {
        assert.doesNotMatch(text, /PRIVATE_|onplay|autoplay|<script|<track|invalid\.invalid|@asset\(/)
        writeFileSync(join(dir, name), text)
        await page.goto(pathToFileURL(join(dir, name)).href)
        assert.deepEqual(await page.evaluate(play), played)
      }
      await page.locator('a').click()
      await page.getByText('Complete').waitFor()
      assert.ok(page.url().endsWith('/screen-2.html#end'))
    },
  )
})
