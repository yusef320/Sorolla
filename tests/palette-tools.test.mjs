import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electron from 'electron'
import { _electron } from 'playwright-core'

function fixture() {
  const page = {
    id: 'drawing',
    name: 'Canvas',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    pins: [],
    html: '<!DOCTYPE html><html><head><style>body{margin:0;height:100vh;background:#f8f6f1}</style></head><body data-s="page"></body></html>',
  }
  const design = { id: 'test', name: 'Sketches', kind: 'slides', frames: [page], duration: 4, heading: '' }
  const chat = {
    id: 'local',
    name: 'New chat',
    designId: design.id,
    provider: 'Codex',
    model: '',
    draft: '',
    messages: [],
  }
  const workspace = {
    id: 'study',
    name: 'Studio',
    active: design.id,
    thread: chat.id,
    chats: [chat],
    data: { designs: [design], assets: [], styles: [] },
  }
  return {
    version: 1,
    welcome: 2,
    current: workspace.id,
    projects: [{ id: 'p', path: '', name: 'Local', workspaces: [workspace] }],
  }
}

async function launch(t) {
  const home = mkdtempSync(join(tmpdir(), 'sorolla-tools-'))
  const entry = join(home, 'start.cjs')
  const errors = []
  let app
  t.after(async () => {
    try {
      assert.deepEqual(errors, [])
    } finally {
      try {
        await app?.close()
      } finally {
        rmSync(home, { recursive: true, force: true })
      }
    }
  })
  writeFileSync(join(home, 'studio.json'), JSON.stringify(fixture()))
  writeFileSync(
    entry,
    `
  const {app,ipcMain} = require('electron')
  app.on('browser-window-created',(_,win)=>{
    win.webContents.setBackgroundThrottling(false)
    win.hide()
  })
  const register=ipcMain.handle.bind(ipcMain)
  ipcMain.handle=(name,fn)=>register(name,['load','save'].includes(name)?fn:()=>({}))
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
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  const board = page.locator('.canvas .board[data-frame="drawing"]')
  const art = board.frameLocator('iframe')
  await art.locator('body[data-s="page"]').waitFor()
  return { page, app, board, art }
}

const shot = async (page, name) => {
  if (process.env.SOROLLA_PREVIEW_DIR) {
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect.getTiming().iterations === 1)
          .map((a) => a.finished.catch(() => {})),
      ),
    )
    await page.screenshot({ path: join(process.env.SOROLLA_PREVIEW_DIR, name + '.png') })
  }
}

test('pen draws immediately, keeps drawing, honors ink options, cancels and undoes', async (t) => {
  const { page, app, board, art } = await launch(t)
  const { mouse, keyboard } = page
  const bar = page.getByRole('toolbar', { name: 'Drawing tools' })
  const button = (name) => bar.getByRole('button', { name, exact: true })
  const pen = button('Pencil')
  const ink = button('Pencil options')
  const options = bar.getByRole('dialog', { name: 'Pencil options' })
  const lines = board.locator('.sketch-overlay polyline')
  const box = await board.locator('.surface').boundingBox()
  const x = box.x + box.width * 0.15,
    y = box.y + box.height * 0.16
  await pen.hover()
  assert.match(await pen.evaluate((el) => getComputedStyle(el, '::after').content), /Draw/)
  await shot(page, 'toolbar')
  await pen.click()
  assert.equal(await bar.getByRole('dialog').count(), 0)
  assert.equal(await pen.getAttribute('aria-pressed'), 'true')
  await mouse.move(x, y)
  await mouse.down()
  await mouse.move(x + 58, y + 25, { steps: 12 })
  await board.locator('.drawing polyline').waitFor({ state: 'attached' })
  await mouse.up()
  await lines.first().waitFor({ state: 'attached' })
  assert.equal(await pen.getAttribute('aria-pressed'), 'true')
  await ink.click()
  await options.waitFor()
  await button('Coral').click()
  await button('8 px').click()
  await shot(page, 'ink')
  await keyboard.press('Escape')
  assert.ok(await ink.evaluate((el) => el === document.activeElement))
  await mouse.move(x, y + 47)
  await mouse.down()
  await mouse.move(x + 54, y + 64, { steps: 8 })
  await mouse.up()
  await lines.nth(1).waitFor({ state: 'attached' })
  assert.equal(await lines.nth(1).getAttribute('stroke'), '#fa684d')
  assert.equal(await lines.nth(1).getAttribute('stroke-width'), '8')
  assert.notEqual(await lines.first().getAttribute('stroke'), '#fa684d')
  await mouse.click(x + 72, y + 58)
  await lines.nth(2).waitFor({ state: 'attached' })
  assert.equal(await lines.nth(2).evaluate((el) => el.points.numberOfItems), 2)
  await keyboard.press('Meta+z')
  await lines.nth(2).waitFor({ state: 'detached' })
  assert.equal(await lines.count(), 2)
  await mouse.move(x, y)
  await mouse.down()
  await mouse.move(x + 20, y + 18)
  await keyboard.press('Escape')
  await mouse.up()
  await board.locator('.drawing').waitFor({ state: 'detached' })
  assert.equal(await lines.count(), 2)
  await keyboard.press('Escape')
  assert.equal(await button('Select').getAttribute('aria-pressed'), 'true')
  assert.equal(await art.locator('svg[data-stroke-width]').count(), 0)
  await pen.click()
  await keyboard.press('Backspace')
  assert.equal(await lines.count(), 1)
  await button('Clear sketch on this frame').click()
  assert.equal(await lines.count(), 0)
  await keyboard.press('Meta+z')
  await lines.first().waitFor({ state: 'attached' })
  await button('Remove last stroke').click()
  assert.equal(await lines.count(), 0)
  await keyboard.press('Escape')
  await keyboard.press('p')
  assert.equal(await pen.getAttribute('aria-pressed'), 'true')
  assert.equal(await options.count(), 0)
  await keyboard.press('Shift+p')
  await options.waitFor()
  await keyboard.press('Escape')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(940, 660))
  await page.waitForFunction(() => innerWidth === 940 && innerHeight === 660)
  await ink.click()
  await options.waitFor()
  assert.equal(await options.evaluate((el) => getComputedStyle(el).animationName), 'none')
  await shot(page, 'tools-narrow')
  assert.deepEqual(
    await bar.locator(':scope > button').evaluateAll((buttons) =>
      buttons
        .filter((el) => {
          const box = el.getBoundingClientRect()
          return !el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        })
        .map((el) => el.title),
    ),
    [],
  )
})

test('shapes use matching previews, constrain reverse drags with Shift and create regular shapes on click', async (t) => {
  const { page, board, art } = await launch(t)
  const { mouse, keyboard } = page
  const bar = page.getByRole('toolbar', { name: 'Drawing tools' })
  const button = (name) => bar.getByRole('button', { name, exact: true })
  const box = await board.locator('.surface').boundingBox()
  const x = box.x + box.width * 0.56,
    y = box.y + box.height * 0.47
  await button('Select').focus()
  await keyboard.press('r')
  await page.waitForFunction(() => document.activeElement?.title === 'Rectangle')
  await keyboard.press('ArrowDown')
  assert.ok(await button('Diamond').evaluate((el) => el === document.activeElement))
  await keyboard.press('ArrowUp')
  await keyboard.press('ArrowRight')
  await keyboard.press('Enter')
  assert.equal(await button('Ellipse').getAttribute('aria-pressed'), 'true')
  await shot(page, 'figures')
  await keyboard.press('Escape')
  await keyboard.down('Shift')
  await mouse.move(x, y)
  await mouse.down()
  await mouse.move(x - 56, y - 21, { steps: 7 })
  const preview = await board.locator('.drawing').boundingBox()
  assert.ok(Math.abs(preview.width - 56) < 2)
  assert.ok(Math.abs(preview.width - preview.height) < 0.01)
  await mouse.up()
  await keyboard.up('Shift')
  const circle = art.locator('[data-shape="ellipse"]')
  await circle.waitFor()
  const inserted = await circle.boundingBox()
  for (const key of ['x', 'y', 'width', 'height'])
    assert.ok(Math.abs(preview[key] - inserted[key]) < 2, key)
  await keyboard.press('Escape')
  for (const [i, name] of ['Rectangle', 'Triangle', 'Diamond', 'Hexagon', 'Star'].entries()) {
    await button('Shape').click()
    await button(name).click()
    const clip = await button(name)
      .locator('.palette-figure')
      .evaluate((el) => getComputedStyle(el).clipPath)
    await keyboard.press('Escape')
    await mouse.click(box.x + box.width * (0.1 + 0.16 * i), box.y + box.height * 0.57)
    const shape = art.locator('[data-shape="' + name.toLowerCase() + '"]')
    await shape.waitFor()
    const actual = await shape.evaluate((el) => ({
      clip: getComputedStyle(el).clipPath,
      width: el.offsetWidth,
      height: el.offsetHeight,
    }))
    assert.equal(actual.clip, clip)
    assert.equal(actual.width, 120)
    assert.equal(actual.height, [90, 104, 120, 104, 114][i])
    await keyboard.press('Escape')
  }
  assert.equal(await art.locator('[data-shape]').count(), 6)
  await shot(page, 'geometry')
})
