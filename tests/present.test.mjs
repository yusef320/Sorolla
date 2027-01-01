import test from 'node:test'
import { fixtures, openForma } from '../scripts/library-fixture.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import electron from 'electron'
import { _electron } from 'playwright-core'

// Exercise the native window once. All tests run with an isolated profile, no
// ambient credentials and no provider calls, even if an action fires by mistake.
async function launch(t, fixture = false, windowed = fixture) {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-present-'))
  const start = join(root, 'start.cjs')
  const file = join(root, 'studio.json')
  const errors = []
  if (fixture) {
    const frames = [
      [
        'First',
        480,
        720,
        '<input aria-label="Draft"><a href="#" data-go="2" data-go-hash="jump">Details</a>',
      ],
      ['Second', 800, 450, '<div style="height:1500px"></div><button id="jump" data-go="1">Back</button>'],
    ].map(([name, w, h, html], i) => ({ id: 'f' + i, name, w, h, html, pins: [], x: i * 560, y: 0 }))
    const design = { id: 'sample', name: 'Prototype', kind: 'prototype', frames, duration: 1, heading: '' }
    const thread = {
      id: 'chat',
      provider: 'Codex',
      name: 'New chat',
      model: '',
      draft: '',
      messages: [],
      designId: 'sample',
    }
    const workspace = {
      id: 'space',
      name: 'Studio',
      active: 'sample',
      data: { designs: [design], assets: [], styles: [] },
      thread: 'chat',
      chats: [thread],
    }
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        welcome: 2,
        current: 'space',
        projects: [{ id: 'p', path: '', name: 'Local', workspaces: [workspace] }],
      }),
    )
  }
  writeFileSync(
    start,
    `
    const {app, ipcMain, session} = require('electron')
    const handle = ipcMain.handle.bind(ipcMain)
    ipcMain.handle = (n,fn) => handle(n,n==='ask'?()=>{throw Error('Network disabled')}:n==='providers'?()=>({}):fn)
    app.on('browser-window-created',(_,w)=>{
      w.webContents.setBackgroundThrottling(false)
      if(process.env.WINDOWED) w.hide()
    })
    require(process.env.SOROLLA_ENTRY)
    if(process.env.WINDOWED) app.whenReady().then(()=>session.defaultSession.setPermissionRequestHandler((_,p,cb)=>cb(false)))
  `,
  )
  let app
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
    assert.deepEqual(errors, [])
  })
  app = await _electron.launch({
    executablePath: electron,
    args: [start, '--user-data-dir=' + root],
    env: {
      HOME: root,
      TMPDIR: root,
      PATH: '/usr/bin:/bin',
      SOROLLA_TEST_HOME: root,
      SOROLLA_ENTRY: resolve('dist/main.cjs'),
      WINDOWED: windowed ? 'yes' : '',
    },
  })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5500)
  if (!fixture) {
    await page.evaluate(await fixtures())
    await openForma(page)
  }
  await page.locator('.board iframe').first().waitFor()
  const bounds = () =>
    app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows()[0]
      const b = w.getBounds()
      const { bounds: display, workArea } = screen.getDisplayMatching(b)
      // macOS may reserve the camera strip at the very top of the panel.
      // Both fullscreen modes must reach the bottom and both lateral edges.
      const covers =
        b.width === display.width &&
        b.x === display.x &&
        b.y >= display.y &&
        b.y <= workArea.y &&
        b.height + b.y === display.height + display.y
      return { b, covers, full: w.isFullScreen() || w.isSimpleFullScreen() }
    })
  const initialBounds = (await bounds()).b
  const settled = async (full) => {
    const start = Date.now()
    const matches = (state) =>
      state.full === full &&
      (full ? state.covers : Object.keys(initialBounds).every((key) => state.b[key] === initialBounds[key]))
    while (Date.now() - start < 5500) {
      if (matches(await bounds())) {
        await pause(180)
        const stable = await bounds()
        if (matches(stable)) return stable
      }
      await pause(65)
    }
    assert.fail('Unexpected full screen state ' + JSON.stringify(await bounds()))
  }
  return {
    page,
    app,
    settled,
    read: () => JSON.parse(readFileSync(file, 'utf8')),
    btn: (name) => page.getByTitle(name, { exact: true }),
  }
}

async function fitted(page) {
  const layout = await page.locator('.sr-projection iframe').evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    const z = Math.min(innerWidth / el.width, innerHeight / el.height)
    return [
      width - el.width * z,
      height - el.height * z,
      x * 2 + width - innerWidth,
      y * 2 + height - innerHeight,
    ]
  })
  assert.ok(
    layout.every((delta) => Math.abs(delta) < 1),
    'projection should fill the window without cropping',
  )
}

test('full screen uses the display, navigates with keys and clicks, and restores the editor', async (t) => {
  const { page, app, btn, settled, read } = await launch(t)
  const original = await settled(false)
  const before = read()
  await page.getByRole('button', { name: 'slide 2', exact: true }).click()
  const editor = page.locator('.board[data-frame]').first()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('zoom', { detail: 1.25 })))
  await page.waitForTimeout(100)
  const frame = await editor.getAttribute('data-frame')
  const geometry = await editor.boundingBox()
  await btn('Present').focus()
  await page.keyboard.press('Enter')
  const preview = page.locator('.preview')
  const slide = async (i) =>
    preview
      .locator('.sr-position')
      .filter({ hasText: i + ' / 6' })
      .waitFor()
  await slide(2)
  await page.waitForFunction(() => document.fullscreenElement?.classList.contains('preview'))
  await settled(true)
  await fitted(page)
  const heading = preview.frameLocator('iframe').locator('h1')
  await heading.dblclick()
  await btn('Enter full screen').waitFor()
  assert.deepEqual(await settled(false), original)
  await pause(420)
  await slide(2)
  await fitted(page)
  await heading.dblclick()
  await btn('Exit full screen').waitFor()
  await settled(true)
  await slide(2)
  await fitted(page)
  await btn('Previous').click()
  await slide(1)
  await preview.frameLocator('iframe').locator('h1').click()
  await slide(2)
  for (const [key, n] of [
    ['Space', 3],
    ['ArrowLeft', 2],
    ['Home', 1],
    ['End', 6],
    ['PageUp', 5],
    ['ArrowRight', 6],
  ]) {
    await page.keyboard.press(key)
    await slide(n)
  }
  await page.keyboard.press('4')
  await page.keyboard.press('Enter')
  await slide(4)
  await page.keyboard.press('g')
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await slide(1)
  await btn('Browse slides').click()
  await page.locator('.sr-rows button').nth(3).click()
  await slide(4)
  await page.keyboard.press('Delete')
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'hidden' })
  assert.deepEqual(await settled(false), original)
  assert.equal(await page.evaluate(() => document.activeElement?.title), 'Present')
  assert.equal(await editor.getAttribute('data-frame'), frame)
  assert.deepEqual(await editor.boundingBox(), geometry)
  assert.deepEqual(read(), before)
  const thumbnail = page.getByRole('button', { name: 'slide 3', exact: true })
  await thumbnail.dblclick()
  await slide(3)
  await btn('Exit preview').click()
  await preview.waitFor({ state: 'hidden' })
  await pause(950)
  assert.deepEqual(await settled(false), original, 'a quick exit must cancel a pending native transition')
  if (process.platform === 'darwin') {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSimpleFullScreen(true))
    await settled(true)
    await page.waitForFunction(() => innerWidth === screen.width && innerHeight >= screen.availHeight)
    await btn('Present').click()
    await slide(3)
    await fitted(page)
    await page.keyboard.press('f')
    await page.locator('.sr-inset').waitFor()
    await page.keyboard.press('f')
    await page.locator('.sr-inset').waitFor({ state: 'hidden' })
    await slide(3)
    await page.keyboard.press('Escape')
    await preview.waitFor({ state: 'hidden' })
    assert.ok((await settled(true)).full, 'preserve an existing full screen window')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSimpleFullScreen(false))
    assert.deepEqual(await settled(false), original)
  }
})

test('in-window preview hides and reveals controls and preserves typing, cross-page anchors, links and exit', async (t) => {
  const { page, btn } = await launch(t, true)
  // OS pointer events can reset the idle deadline in a foreground window.
  // Keep the real fullscreen regression above and test its shared controls
  // with a deterministic clock in the hidden fixture.
  await page.clock.install()
  await btn('Preview').click()
  const preview = page.locator('.preview')
  await btn('Enter full screen').waitFor()
  const view = preview.frameLocator('iframe')
  await fitted(page)
  await page.mouse.move(70, 80)
  await page.clock.fastForward(2000)
  assert.equal(await page.locator('.sr-idle').count(), 0)
  await page.clock.fastForward(500)
  await page.locator('.sr-idle').waitFor()
  await page.mouse.move(100, 140)
  await page.locator('.sr-idle').waitFor({ state: 'hidden' })
  await page.clock.fastForward(2500)
  await page.locator('.sr-idle').waitFor()
  await page.keyboard.press('Tab')
  await page.locator('.sr-idle').waitFor({ state: 'hidden' })
  const input = view.getByRole('textbox', { name: 'Draft' })
  await input.focus()
  await page.keyboard.type('go 2')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  assert.equal(await input.inputValue(), 'go 2')
  assert.equal(await input.evaluate((el) => el.selectionStart), 1)
  await view.getByText('Details', { exact: true }).click()
  const back = view.getByRole('button', { name: 'Back' })
  await back.waitFor()
  await fitted(page)
  assert.ok(await back.evaluate((el) => el.ownerDocument.documentElement.scrollTop > 1000))
  await back.click()
  await input.waitFor()
  await btn('Exit preview').click()
  await preview.waitFor({ state: 'hidden' })
})

test('slide turns keep zoom, support fast keyboard navigation and reorder without losing focus', async (t) => {
  const { page } = await launch(t, false, true)
  const rows = page.locator('.rail .thumb')
  const board = page.locator('.canvas .board')
  const names = () => rows.locator('iframe').evaluateAll((els) => els.map((el) => el.title))
  const initial = await names()
  const original = await board.getAttribute('data-frame')
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('zoom', { detail: 1.25 })))
  await page.waitForTimeout(100)
  const geometry = await board.boundingBox()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await rows.first().focus()
  for (const key of ['End', 'Home', 'ArrowDown', 'ArrowDown']) await page.keyboard.press(key)
  await page.waitForFunction((title) => document.querySelector('.board iframe').title === title, initial[2])
  assert.deepEqual(await board.boundingBox(), geometry)
  assert.equal(await board.locator('iframe').evaluate((el) => el.getAnimations().length), 0)
  await page.keyboard.press('Home')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const drag = async (cancel) => {
    const start = await rows.first().boundingBox()
    const end = await rows.nth(2).boundingBox()
    const x = start.x + start.width / 2
    await page.mouse.move(x, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(x, end.y + end.height / 2, { steps: 6 })
    await page.locator('.ordering .lifted').waitFor()
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    await page.locator('.ordering').waitFor({ state: 'detached' })
  }
  await drag(true)
  assert.deepEqual(await names(), initial)
  await drag(false)
  assert.deepEqual(await names(), [initial[1], initial[2], initial[0], ...initial.slice(3)])
  assert.equal(await board.getAttribute('data-frame'), original)
  await rows.nth(2).focus()
  await page.keyboard.press('Alt+ArrowUp')
  assert.deepEqual(await names(), [initial[1], initial[0], ...initial.slice(2)])
  assert.deepEqual(await board.boundingBox(), geometry)
})
