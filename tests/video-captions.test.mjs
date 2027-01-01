import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electron from 'electron'
import { _electron } from 'playwright-core'

// One synthetic silent clip, no microphone, network or provider traffic.
async function movie() {
  const c = document.createElement('canvas')
  c.width = 640
  c.height = 360
  const p = c.getContext('2d')
  const stream = c.captureStream(20)
  const recorder = new MediaRecorder(stream, {
    videoKeyFrameIntervalCount: 2,
    mimeType: 'video/mp4;codecs="avc1.42E01E"',
  })
  const done = new Promise((resolve) => {
    recorder.ondataavailable = (e) => resolve(e.data)
  })
  recorder.start()
  for (let i = 0; i < 24; i++) {
    const g = p.createLinearGradient(0, 0, 500, 360)
    g.addColorStop(0, '#1c3559')
    g.addColorStop(1, '#73cdc1')
    p.fillStyle = g
    p.fillRect(0, 0, c.width, c.height)
    p.fillStyle = '#ffcb74'
    p.beginPath()
    p.arc(308 + i * 2, 139, 72, 0, Math.PI * 2)
    p.fill()
    await new Promise((resolve) => setTimeout(resolve, 52))
  }
  recorder.stop()
  const blob = await done
  stream.getTracks().forEach((t) => t.stop())
  const reader = new FileReader()
  const data = new Promise((resolve) => {
    reader.onload = () => resolve(reader.result)
  })
  reader.readAsDataURL(blob)
  return 'data:video/mp4;base64,' + (await data).split(',').pop()
}

function fixture() {
  const frame = {
    id: 'canvas',
    name: 'Movie',
    x: 0,
    y: 0,
    w: 640,
    h: 360,
    pins: [],
    html: '<body data-s="page"></body>',
  }
  const design = { id: 'video', name: 'Solar', kind: 'video', frames: [frame], duration: 1.2, heading: '' }
  const chat = {
    id: 'chat',
    name: 'New chat',
    designId: design.id,
    provider: 'Codex',
    model: '',
    draft: '',
    messages: [],
  }
  const source = {
    id: '12345678-9ab',
    design: design.id,
    frame: frame.id,
    local: { name: 'Sunrise.mp4', size: 4000, converted: false },
    prompt: '',
    created: Date.now(),
    duration: 1.2,
    stage: 'ready',
    kind: 'video',
  }
  const ws = {
    id: 'studio',
    name: 'Studio',
    active: design.id,
    thread: chat.id,
    chats: [chat],
    data: { designs: [design], assets: [], styles: [] },
    media: [source],
  }
  return {
    version: 1,
    welcome: 2,
    current: ws.id,
    projects: [{ id: 'p', path: '', name: 'Local', workspaces: [ws] }],
  }
}

test('Video titles can be timed, styled, dragged, saved and exported as the same transparent layers', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'sorolla-test-titles-'))
  const entry = join(home, 'start.cjs')
  const errors = []
  let app
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      rmSync(home, { recursive: true, force: true, maxRetries: 3 })
    }
    assert.deepEqual(errors, [])
  })
  const file = join(home, 'studio.json')
  const layers = () => JSON.parse(readFileSync(file, 'utf8')).projects[0].workspaces[0].media[0].overlays
  writeFileSync(file, JSON.stringify(fixture()))
  writeFileSync(
    entry,
    `
  const {app,ipcMain} = require('electron')
  app.on('browser-window-created',(_,win)=>{
    win.webContents.setBackgroundThrottling(false)
    win.setSize(1380,900)
    win.hide()
  })
  let clip
  const register=ipcMain.handle.bind(ipcMain)
  ipcMain.handle=(name,fn)=>register(name,['load','save'].includes(name)?fn:
  name==='media-read'?e=>clip??=e.sender.executeJavaScript(${JSON.stringify('(' + movie.toString() + ')()')}):
  name==='video-export'?(_,request)=>{global.exported=request;return {name:'Solar.mp4',size:1}}:()=>({}))
  require(process.env.SOROLLA_ENTRY)
 `,
  )
  app = await _electron.launch({
    executablePath: electron,
    args: [entry, '--user-data-dir=' + home],
    env: {
      HOME: home,
      TMPDIR: home,
      PATH: '/usr/bin:/bin',
      SOROLLA_ENTRY: resolve(process.env.SOROLLA_TEST_DIST || 'dist', 'main.cjs'),
      SOROLLA_TEST_HOME: home,
    },
    timeout: 15000,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  const field = (name) => page.locator('[aria-label="' + name + '"]')
  const button = (name) => page.locator('button[title="' + name + '"]')
  const hit = page.locator('.vc-hit')
  const video = page.locator('.mq-picture video')
  const edit = async (name, value) => {
    const input = field(name)
    await input.fill(value)
    await input.press('Enter')
  }
  const shot = async (name) => {
    if (process.env.SOROLLA_PREVIEW_DIR)
      await page.screenshot({ path: join(process.env.SOROLLA_PREVIEW_DIR, name + '.png') })
  }
  try {
    await button('Add text layer').click()
    await field('Layer text').fill('An early start')
    await hit.waitFor()
    await edit('Text start', '0.15')
    await edit('Text end', '0.85')
    await edit('Text size', '8')
    await button('Text background').click()
    await button('Align text left').click()
    await button('Bold text').click()
    await field('Text color').fill('#fdea91')
    await hit.waitFor()
    const box = await hit.boundingBox()
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 47, y - 22, { steps: 6 })
    await page.mouse.up()
    await hit.press('Shift+ArrowUp')
    await page.waitForFunction(() => parseFloat(document.querySelector('.vc-hit').style.top) < 55)
    assert.ok((await field('Layer text').boundingBox()).height <= 31)
    await shot('video-captions')
    const preview = await page.locator('.vc-stage canvas').evaluate((c) => c.toDataURL())
    await button('Export video').click()
    await button('Choose where to save').click()
    const exported = await app.evaluate(async () => {
      for (let i = 0; i < 100 && !global.exported; i++) await new Promise((r) => setTimeout(r, 25))
      return global.exported
    })
    await button('Done').click()
    assert.equal(exported?.overlays?.length, 1)
    assert.equal(exported.overlays[0].data === preview, true, 'preview and export raster must match')
    assert.equal(exported.overlays[0].start, 0.15)
    assert.equal(exported.overlays[0].end, 0.85)
    const [layer] = layers()
    assert.equal(layer.start, 0.15)
    assert.equal(layer.end, 0.85)
    assert.equal(layer.text, 'An early start')
    assert.equal(layer.color, '#fdea91')
    assert.equal(layer.bold, false)
    assert.equal(layer.size, 8)
    assert.equal(layer.align, 'left')
    assert.ok(layer.x > 0.5 && layer.y < 0.63)
    await video.evaluate((el) => {
      el.currentTime = 1
    })
    await hit.waitFor({ state: 'hidden' })
    await video.evaluate((el) => {
      el.currentTime = 0.4
    })
    await hit.waitFor()
    await page.reload()
    await page.locator('.st-block-text').click()
    await video.evaluate((el) => {
      el.currentTime = 0.4
    })
    await hit.waitFor()
    assert.equal(await field('Layer text').inputValue(), layer.text)
    await button('Add text layer').click()
    await field('Layer text').fill('A second title')
    await page.locator('.vc-hit').nth(1).waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(940, 720))
    await shot('video-captions-narrow')
    assert.ok(await page.locator('.vc-controls').evaluate((el) => el.clientWidth >= el.scrollWidth - 1))
    await button('Delete text layer').click()
    assert.equal(await hit.count(), 1)
    await hit.click()
    assert.equal(await field('Layer text').inputValue(), layer.text)
    await field('Layer text').press('Escape')
    await field('Layer text').waitFor({ state: 'hidden' })
  } catch (e) {
    await shot('video-captions-error')
    console.log((await page.locator('body').innerText()).slice(0, 650), errors)
    throw e
  }
})
