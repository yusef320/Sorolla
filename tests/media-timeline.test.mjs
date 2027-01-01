import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function wav(seconds = 4, silent = false) {
  const hz = 16000
  const samples = seconds * hz
  const bytes = Buffer.alloc(44 + samples * 2)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(hz, 24)
  bytes.writeUInt32LE(hz * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(samples * 2, 40)
  // Vary the amplitude in the first half, leaving the second half silent.
  if (!silent)
    for (let i = 0; i < samples / 2; i++)
      bytes.writeInt16LE(
        16384 * Math.sin((i * Math.PI) / 16) * (0.65 + 0.35 * Math.cos(i / 450)),
        44 + i * 2,
      )
  return 'data:audio/wav;base64,' + bytes.toString('base64')
}

async function movie(withAudio) {
  const c = document.createElement('canvas')
  c.width = 96
  c.height = 120
  const paint = c.getContext('2d')
  const stream = c.captureStream(20)
  const ctx = new AudioContext()
  // Synthetic oscillator routed to the recording only, never to speakers.
  const tone = ctx.createOscillator()
  if (withAudio) {
    const dest = ctx.createMediaStreamDestination()
    tone.connect(dest)
    stream.addTrack(dest.stream.getAudioTracks()[0])
    tone.start()
    await ctx.resume()
  }
  const mimeType = withAudio ? 'video/mp4;codecs="avc1.42E01E,mp4a.40.2"' : 'video/mp4;codecs="avc1.42E01E"'
  const recorder = new MediaRecorder(stream, { mimeType })
  const done = new Promise((resolve, reject) => {
    recorder.ondataavailable = (e) => resolve(e.data)
    recorder.onerror = (e) => reject(e.error)
  })
  recorder.start()
  for (let i = 0; i < 15; i++) {
    paint.fillStyle = 'rgb(' + i * 14 + ',80,20)'
    paint.fillRect(0, 0, c.width, c.height)
    await new Promise((resolve) => setTimeout(resolve, 52))
  }
  recorder.stop()
  const blob = await done
  stream.getTracks().forEach((t) => t.stop())
  await ctx.close()
  const reader = new FileReader()
  const result = new Promise((resolve) => {
    reader.onload = () => resolve(reader.result)
  })
  reader.readAsDataURL(blob)
  return 'data:video/mp4;base64,' + (await result).split(',').pop()
}

test('Timeline in a private local Electron renderer', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-timeline-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  writeFileSync(join(dir, 'fixture.html'), '<!DOCTYPE html><div id="root"></div>')
  const main = join(dir, 'main.cjs')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow}=require('electron')
    app.whenReady().then(()=>{
      global.win=new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
      global.win.loadFile(__dirname+'/fixture.html')
    })
  `,
  )
  const fixture = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
    import {createRoot} from 'react-dom/client'
    import {useState,useRef} from 'react'
    import './src/style.css'
    import './src/media.css'
    import './src/appearance.css'
    import {MediaTimeline} from './src/MediaTimeline'
    const root=createRoot(document.querySelector('#root'))
    let version=0
    export function load(data,comments){ root.render(<Panel key={++version} data={data} comments={comments}/>) }
    function Panel({data,comments}){
      const ref=useRef(null)
      const [active,select]=useState()
      const [range,setRange]=useState()
      const [levels,setLevels]=useState('')
      const [at,time]=useState(0)
      const Player=data.startsWith('data:audio')?'audio':'video'
      return <div className="mq-panel" style={{width:610,display:'block',height:'auto'}}>
        <div className="mq-content">
          <div className="mq-player"><Player muted controls ref={ref} src={data} onTimeUpdate={e=>time(e.currentTarget.currentTime)}/></div>
          <MediaTimeline data={data} player={ref.current} current={at} range={range} onRange={setRange} onLevels={setLevels}
           comments={comments} onComment={select} activeComment={active}/>
          <output hidden>{JSON.stringify({range,levels,active})}</output>
        </div>
      </div>
    }
  `,
    },
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    outfile: 'fixture.js',
    globalName: 'fixture',
    write: false,
  })
  app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  await page.waitForURL('**/fixture.html')
  await page.addStyleTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.js')).text })
  const timeline = page.locator('.mq-timeline')
  const track = page.getByRole('slider', { name: 'Playback position' })
  const read = async () => JSON.parse(await page.locator('output').textContent())
  const load = async (data, state, comments) => {
    const prior = await timeline.elementHandles()
    await page.evaluate(([data, markers]) => fixture.load(data, markers), [data, comments])
    if (prior.length) await prior[0].waitForElementState('hidden')
    await page.waitForSelector('.mq-timeline[data-wave=' + state + ']')
  }
  const drag = async (from, to) => {
    const box = await track.boundingBox()
    await page.mouse.move(box.x + from * box.width, box.y + 15)
    await page.mouse.down()
    await page.mouse.move(box.x + to * box.width, box.y + 15, { steps: 6 })
    await page.mouse.up()
  }
  await t.test('real audio, measured levels and range selection in both directions', async () => {
    await load(wav(), 'ready')
    const box = await timeline.boundingBox()
    assert.ok(box.height <= 80 && box.height >= 64)
    assert.match((await read()).levels, /Whole clip.*-6\.0 dBFS.*50%/)
    const envelope = await track.locator('.mq-envelope').first().getAttribute('d')
    assert.match(envelope, /^M0 32L.*Z$/)
    assert.ok(envelope.split(' ').length > 1000)
    assert.notEqual(await track.locator('.mq-energy').first().getAttribute('d'), envelope)
    assert.deepEqual(await track.locator('.mq-major span').allTextContents(), [
      '0:00',
      '0:01',
      '0:02',
      '0:03',
      '0:04',
    ])
    await track.click({ position: { x: 140, y: 26 } })
    assert.equal(await track.getAttribute('aria-valuenow'), '1')
    await drag(0.25, 0.75)
    assert.deepEqual((await read()).range, [1, 3])
    assert.equal(await page.locator('.mq-selection').count(), 1)
    if (process.env.SOROLLA_TIMELINE_SHOT)
      await page.locator('.mq-content').screenshot({ path: process.env.SOROLLA_TIMELINE_SHOT })
    await drag(0.75, 0.875)
    assert.deepEqual((await read()).range, [1, 3.5])
    await page.getByLabel('Clear range').click()
    await drag(0.875, 0.625)
    assert.deepEqual((await read()).range, [2.5, 3.5])
    assert.match((await read()).levels, /Selected range.*peak zero.*100%/)
    await track.press('Escape')
    assert.equal((await read()).range, undefined)
  })
  await t.test('scrubbing, arrows, mark in and mark out leave native controls intact', async () => {
    await page.keyboard.down('Shift')
    await drag(0.125, 0.5)
    await page.keyboard.up('Shift')
    assert.equal((await read()).range, undefined)
    assert.equal(await track.getAttribute('aria-valuenow'), '2')
    await track.press('i')
    await track.press('Shift+ArrowRight')
    await track.press('o')
    assert.deepEqual((await read()).range, [2, 3])
    await track.press('ArrowLeft')
    assert.ok(Math.abs(Number(await track.getAttribute('aria-valuenow')) - 2.9) < 0.001)
    assert.equal(await page.locator('audio[controls]').count(), 1)
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
    if (process.env.SOROLLA_TIMELINE_SHOT)
      await page
        .locator('.mq-content')
        .screenshot({ path: process.env.SOROLLA_TIMELINE_SHOT.replace('.png', '-dark.png') })
  })
  await t.test(
    'silence is measured and long recordings use the ruler without invented values',
    async () => {
      await load(wav(1, true), 'silent')
      assert.match((await read()).levels, /peak zero.*100%/)
      await load(wav(151, true), 'ruler')
      assert.equal((await read()).levels, '')
      await drag(0.25, 0.75)
      assert.deepEqual((await read()).range, [37.75, 113.25])
    },
  )
  await t.test('muted portrait MP4 with no audio track retains the time ruler', async () => {
    await load(await page.evaluate(movie, false), 'ruler')
    assert.equal((await read()).levels, '')
    await drag(0.25, 0.75)
    assert.ok((await read()).range[0] > 0)
  })
  await t.test('muted portrait MP4 with audio decodes without starting playback', async () => {
    await load(await page.evaluate(movie, true), 'ready')
    assert.match((await read()).levels, /Whole clip.*dBFS/)
    assert.equal(await page.locator('video').evaluate((v) => v.paused && v.muted), true)
  })
  await t.test(
    'comment flags stay in bounds, separate coincident times and activate by mouse or keyboard',
    async () => {
      const comments = [0, 1.234, 1.234, 3.98, 4, 7].map((at, i) => ({
        id: 'c' + i,
        at,
        body: 'Review ' + i,
      }))
      await load(wav(), 'ready', comments)
      const flags = timeline.locator('.mq-comment-marker')
      assert.equal(await flags.count(), 5)
      assert.equal(await flags.nth(1).getAttribute('title'), 'Comment at 0:01.234 · Review 1')
      await flags.nth(1).click()
      assert.equal((await read()).active, 'c1')
      await flags.nth(1).press('ArrowRight')
      assert.equal(await page.evaluate(() => document.activeElement.dataset.commentId), 'c2')
      await page.keyboard.press('Enter')
      assert.equal((await read()).active, 'c2')
      assert.equal(await flags.nth(2).getAttribute('aria-pressed'), 'true')
      assert.equal(await track.getAttribute('aria-valuenow'), '0')
      assert.equal((await read()).range, undefined)
      if (process.env.SOROLLA_TIMELINE_SHOT)
        await page
          .locator('.mq-content')
          .screenshot({ path: process.env.SOROLLA_TIMELINE_SHOT.replace('.png', '-comments.png') })
      await page.locator('.mq-panel').evaluate((el) => {
        el.style.width = '360px'
      })
      await page.waitForFunction(() => {
        const bounds = document.querySelector('.mq-timeline').getBoundingClientRect()
        return [...document.querySelectorAll('.mq-comment-marker')].every(
          (flag) => flag.getBoundingClientRect().right <= bounds.right,
        )
      })
      const bounds = await timeline.boundingBox()
      let right = bounds.x
      for (const flag of await flags.all()) {
        const box = await flag.boundingBox()
        assert.ok(box.x >= right && box.x + box.width <= bounds.x + bounds.width)
        right = box.x + box.width
        await flag.click()
        assert.equal((await read()).active, await flag.getAttribute('data-comment-id'))
      }
    },
  )
  await t.test('a one-sample transient survives resizing and playback advances the cursor', async () => {
    const bytes = Buffer.from(wav(4, true).split(',')[1], 'base64')
    bytes.writeInt16LE(32767, 44 + 2 * 31_999)
    await load('data:audio/wav;base64,' + bytes.toString('base64'), 'ready')
    for (const width of [620, 340]) {
      await page.locator('.mq-panel').evaluate((el, size) => {
        el.style.width = size + 'px'
      }, width)
      await page.waitForFunction(() => {
        const svg = document.querySelector('.mq-amplitude')
        return svg.viewBox.baseVal.width === Math.min(3500, Math.round(svg.clientWidth * devicePixelRatio))
      })
      const peaks = await track.locator('.mq-envelope').first().getAttribute('d')
      assert.match(peaks, / 2\.00 /)
      assert.doesNotMatch(await track.locator('.mq-energy').first().getAttribute('d'), / 2\.00 /)
    }
    await page.locator('audio').evaluate((audio) => audio.play())
    await page.waitForFunction(() => Number(document.querySelector('.mq-track').ariaValueNow) > 0.1)
    await page.locator('audio').evaluate((audio) => audio.pause())
  })
})
