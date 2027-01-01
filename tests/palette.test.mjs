import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import electron from 'electron'
import { _electron } from 'playwright-core'

const frame = (id) => ({
  id,
  name: id,
  w: 1280,
  h: 720,
  x: 0,
  y: 0,
  pins: [],
  html: `<!DOCTYPE html><html><head><style>
    body{margin:0;height:100vh}
    h1{position:absolute;margin:0;left:35%;top:40%;font:64px Arial}
    </style></head><body data-s="page"><h1 data-s="title">${id}</h1></body></html>`,
})

// The same element ID deliberately appears on both slides. Looking up a pin
// must switch to the correct slide before selecting the element.
function fixture() {
  const design = {
    id: 'slides',
    name: 'Slides',
    kind: 'slides',
    frames: [frame('Cover'), frame('Next')],
    duration: 4,
    heading: '',
  }
  const chat = {
    id: 'local',
    name: 'Local',
    designId: design.id,
    provider: 'Codex',
    model: '',
    draft: 'Unfinished draft',
    messages: [],
  }
  const workspace = {
    id: 'test',
    name: 'Test',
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

// Only local project reads and writes are allowed. Fail on any attempted
// provider request, dictation, credential lookup or native file picker.
const startup = `
const { app, ipcMain } = require('electron')
app.on('browser-window-created', (_, win) => {
  win.webContents.setBackgroundThrottling(false)
  win.hide()
})
globalThis.blocked = []
const register = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (name, handler) => {
  if (name === 'providers') return register(name, () => ({}))
  if (name === 'fullscreen') return register(name, () => false)
  if (name === 'load' || name === 'save') return register(name, handler)
  return register(name, () => {
    globalThis.blocked.push(name)
    throw Error('Disabled during palette tests: ' + name)
  })
}
require(process.env.SOROLLA_ENTRY)
`

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true })
const board = (page) => page.locator('.board[data-frame]')
const layer = (page, selector) => board(page).frameLocator('iframe').locator(selector)
const tool = (page, name) => button(page.locator('.toolbar'), name)

// Convert a live element's local bounds to editor coordinates. The editor's
// transparent hit surface covers the scaled iframe and receives the real click.
const headingBox = (page) =>
  board(page)
    .locator('iframe')
    .evaluate((iframe) => {
      const heading = iframe.contentDocument.querySelector('h1').getBoundingClientRect()
      const box = iframe.getBoundingClientRect()
      const scale = box.width / iframe.offsetWidth
      return {
        x: box.x + heading.x * scale,
        y: box.y + heading.y * scale,
        width: heading.width * scale,
        height: heading.height * scale,
      }
    })

async function launch(t, narrow = false) {
  const home = mkdtempSync(join(tmpdir(), 'sorolla-palette-'))
  const entry = join(home, 'start.cjs')
  const file = join(home, 'studio.json')
  const errors = []
  let app
  t.after(async () => {
    try {
      if (app) assert.deepEqual(await app.evaluate(() => globalThis.blocked), [], 'Unexpected IPC calls')
      assert.deepEqual(errors, [], 'Renderer errors')
    } finally {
      try {
        await app?.close()
      } finally {
        rmSync(home, { recursive: true, force: true })
      }
    }
  })
  writeFileSync(file, JSON.stringify(fixture()))
  writeFileSync(entry, startup)
  app = await _electron.launch({
    executablePath: electron,
    args: [entry, '--user-data-dir=' + home],
    env: {
      HOME: home,
      TMPDIR: home,
      PATH: '/usr/bin:/bin',
      SOROLLA_ENTRY: resolve('dist/main.cjs'),
      SOROLLA_TEST_HOME: home,
    },
    timeout: 15000,
  })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5500)
  await layer(page, 'h1').waitFor()
  if (narrow) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(940, 660))
    await page.waitForFunction(() => innerWidth === 940 && innerHeight === 660)
  } else {
    const sidebar = button(page, 'Toggle sidebar')
    if ((await sidebar.getAttribute('aria-expanded')) === 'true') {
      await sidebar.click()
      await page.evaluate(() => document.activeViewTransition?.finished)
      assert.equal(await sidebar.getAttribute('aria-expanded'), 'false')
    }
    if (await page.locator('.cp-chat').isVisible()) {
      await button(page, 'Close chat').click()
      await page.evaluate(() => document.activeViewTransition?.finished)
      await button(page, 'Show chat').waitFor()
    }
  }
  async function saved(condition, message) {
    const end = Date.now() + 5000
    do {
      const workspace = JSON.parse(readFileSync(file, 'utf8')).projects[0].workspaces[0]
      const frames = workspace.data.designs[0].frames
      if (condition(frames[0])) {
        assert.deepEqual(workspace.chats, fixture().projects[0].workspaces[0].chats)
        assert.deepEqual(frames[1], frame('Next'))
        return frames[0]
      }
      await pause(40)
    } while (Date.now() < end)
    assert.fail(message)
  }
  return { page, saved }
}

async function visibleControl(locator) {
  await locator.waitFor()
  const covered = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) return 'outside viewport'
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return hit && el.contains(hit) ? '' : 'covered by ' + hit?.tagName
  })
  assert.equal(covered, '', String(locator))
}

test('zero comments still allow placement, and saving a focused note stays local and locates its slide', async (t) => {
  const { page, saved } = await launch(t)
  const place = button(page, 'Place comment')
  const comments = button(page, 'Show comments')
  const review = dialog(page, 'Comments')
  const note = dialog(page, 'Comment')
  await visibleControl(place)
  await visibleControl(comments)
  assert.equal(await comments.locator('strong').count(), 0)
  assert.equal(await page.locator('.top [title*=comment i]').count(), 0)
  await place.click()
  assert.equal(await place.getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  assert.equal(await place.getAttribute('aria-pressed'), 'false')
  await comments.click()
  await button(review, 'Add comment').click()
  await review.waitFor({ state: 'hidden' })
  assert.equal(await place.getAttribute('aria-pressed'), 'true')
  const title = await headingBox(page)
  await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2)
  const input = note.getByRole('textbox', { name: 'Comment' })
  await input.waitFor()
  assert.ok(await input.evaluate((el) => el === document.activeElement), 'comment should focus immediately')
  const text = 'Align this heading with the caption.'
  await page.keyboard.type(text)
  assert.equal(await input.inputValue(), text)
  await button(note, 'Save note').click()
  await note.waitFor({ state: 'hidden' })
  const first = await saved((f) => f.pins.length === 1, 'Note did not persist')
  assert.equal(first.pins[0].body, text)
  assert.equal(first.pins[0].target, 'title')
  assert.equal(await comments.locator('strong').innerText(), '1')
  await button(page, 'slide 2').click()
  await layer(page, 'h1').filter({ hasText: 'Next' }).waitFor()
  await comments.click()
  await review.getByText(text, { exact: true }).waitFor()
  await button(review, 'Locate element').click()
  await review.waitFor({ state: 'hidden' })
  await layer(page, 'h1').filter({ hasText: 'Cover' }).waitFor()
  await button(board(page), text).waitFor()
  const selected = await board(page).locator('.outline:not(.hover)').boundingBox()
  const target = await headingBox(page)
  for (const k of ['x', 'y', 'width', 'height'])
    assert.ok(Math.abs(selected[k] - target[k]) < 3, 'wrong selection ' + k)
  await comments.click()
  await button(review, 'Open comment 1 on Cover').click()
  await input.waitFor()
  assert.equal(await input.inputValue(), text)
  await input.fill('Recheck the alignment')
  await input.press('Enter')
  await note.waitFor({ state: 'hidden' })
  await saved((f) => f.pins[0]?.body === 'Recheck the alignment', 'Edit should update only the saved note')
  await comments.click()
  await button(review, 'Resolve comment').click()
  await saved((f) => !f.pins.length, 'Resolve did not remove the note')
  if (await review.isVisible()) await page.keyboard.press('Escape')
  await page.keyboard.press('Meta+z')
  await saved((f) => f.pins[0]?.id === first.pins[0].id, 'Undo did not restore the anchor')
})

test('the shape and text palettes change real HTML, Escape dismisses controls, and edits undo', async (t) => {
  const { page, saved } = await launch(t)
  const shape = tool(page, 'Shape')
  const shapes = dialog(page, 'Shape options')
  const text = tool(page, 'Text')
  const type = dialog(page, 'Text options')
  const original = frame('Cover').html
  await shape.click()
  await button(shapes, 'Ellipse').click()
  await button(shapes, 'Coral').click()
  await page.keyboard.press('Escape')
  await shapes.waitFor({ state: 'hidden' })
  assert.equal(await shape.getAttribute('aria-pressed'), 'true')
  const box = await board(page).locator('iframe').boundingBox()
  const { mouse } = page
  const x = box.x + box.width * 0.15,
    y = box.y + box.height * 0.18
  await mouse.move(x, y)
  await mouse.down()
  await mouse.move(x + box.width * 0.2, y + box.height * 0.14, { steps: 6 })
  await mouse.up()
  const oval = layer(page, '[data-shape="ellipse"]')
  await oval.waitFor()
  const rect = await oval.boundingBox()
  assert.ok(rect.width > rect.height && rect.height > 15)
  assert.equal(await oval.evaluate((el) => getComputedStyle(el).borderRadius), '50%')
  assert.equal(await oval.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(250, 104, 77)')
  await saved((f) => f.html.includes('data-shape="ellipse"'), 'Ellipse missing from saved HTML')
  await page.keyboard.press('Meta+z')
  await saved((f) => f.html === original, 'Undo did not restore original HTML')
  await oval.waitFor({ state: 'detached' })
  await text.click()
  await button(type, 'Georgia').click()
  const size = type.getByLabel('Font size', { exact: true })
  await size.fill('48')
  await size.press('Enter')
  await page.keyboard.press('Escape')
  await type.waitFor({ state: 'hidden' })
  assert.equal(await text.getAttribute('aria-pressed'), 'true')
  await mouse.click(x, y)
  const editor = dialog(page, 'Edit text')
  const label = 'A small concert'
  await editor.getByRole('textbox', { name: 'Edit text', exact: true }).fill(label)
  await button(editor, 'Save').click()
  const newText = board(page).frameLocator('iframe').getByText(label, { exact: true })
  await newText.waitFor()
  const style = await newText.evaluate((el) => {
    const css = getComputedStyle(el)
    return { font: css.fontFamily, size: css.fontSize }
  })
  assert.match(style.font, /Georgia/)
  assert.equal(style.size, '48px')
  const styled = await saved(
    (f) => f.html.includes(label) && f.html.includes('Georgia') && f.html.includes('48px'),
    'Text styles did not persist',
  )
  // The new object is selected. Changing its face must not create another layer.
  await text.click()
  await button(type, 'Style selection').waitFor()
  await button(type, 'Palatino').click()
  await saved((f) => f.html.includes('Palatino'), 'Selected text did not receive the new face')
  await layer(page, 'div[style*="Palatino"]').waitFor()
  assert.equal(await newText.count(), 1)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Meta+z')
  await saved((f) => f.html === styled.html, 'Undo did not restore the previous face')
  await page.keyboard.press('Meta+z')
  await saved((f) => f.html === original, 'Undo did not remove styled text')
  await newText.waitFor({ state: 'detached' })
})

test('comment and drawing controls stay reachable in a 940 × 660 window with both panels open', async (t) => {
  const { page } = await launch(t, true)
  await page.locator('.sidebar').waitFor()
  await page.locator('.cp-chat').waitFor()
  await visibleControl(button(page, 'Place comment'))
  await button(page, 'Show comments').click()
  const review = dialog(page, 'Comments')
  await visibleControl(button(review, 'Add comment'))
  await page.keyboard.press('Escape')
  await review.waitFor({ state: 'hidden' })
  for (const [name, choice] of [
    ['Text', 'Georgia'],
    ['Shape', 'Ellipse'],
    ['Pencil', '8 px'],
  ]) {
    const trigger = tool(page, name)
    await visibleControl(trigger)
    await trigger.click()
    if (name === 'Pencil') {
      assert.equal(await dialog(page, 'Pencil options').count(), 0)
      const options = button(page, 'Pencil options')
      await visibleControl(options)
      await options.click()
    }
    const menu = dialog(page, name + ' options')
    await visibleControl(button(menu, choice))
    if (name === 'Text') await visibleControl(menu.getByLabel('Font size', { exact: true }))
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    await page.keyboard.press('Escape')
    assert.equal(await tool(page, 'Select').getAttribute('aria-pressed'), 'true')
  }
})
