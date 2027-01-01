import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { withStudio } from '../scripts/studio-regression.mjs'
import { waitForSaved } from '../scripts/library-fixture.mjs'
import { worker } from './fixtures/library-worker.mjs'

// Two real slide iframes plus their thumbnails. Stable layer ids allow us to
// check the saved draft, rendered geometry and stacking independently.
const slide = { w: 1200, h: 675 }
const html = `<!doctype html><html><head><style>
body{margin:0;width:${slide.w}px;height:${slide.h}px;font:24px Helvetica;background:#fff}
body>*{margin:0;position:absolute;box-sizing:border-box}
h1{left:100px;top:80px;width:630px;height:78px;font-size:52px}
section{left:760px;top:78px;width:320px;height:160px;padding:24px;background:#eef0f4}
article{width:190px;height:128px;border-radius:20px;top:330px}
</style></head>
<body data-s="body">
<h1 data-s="title">Assembly study</h1>
<section data-s="card"><strong data-s="caption">Nested caption</strong></section>
<article data-s="red" style="left:126px;background:#d84d49"></article>
<article data-s="blue" style="left:402px;background:#4775cb"></article>
<article data-s="back" style="left:720px;background:#9c4a59">Lower tile</article>
<article data-s="front" style="left:820px;top:392px;background:#317252">Upper tile</article>
</body></html>`
const nextHTML =
  '<!doctype html><html><body data-s="next-body"><h2 data-s="next">Second slide</h2></body></html>'

function fixture() {
  const frames = [html, nextHTML].map((html, i) => ({
    id: 'slide' + i,
    name: 'Layout ' + (i + 1),
    ...slide,
    x: 0,
    y: 0,
    pins: [],
    html,
  }))
  const design = { id: 'deck', kind: 'slides', name: 'Assembly', heading: '', duration: 4, frames }
  const workspace = {
    id: 'work',
    name: 'Local',
    active: design.id,
    data: { designs: [design], assets: [], styles: [] },
    thread: 'chat',
    chats: [
      {
        id: 'chat',
        designId: design.id,
        name: 'Offline',
        provider: 'Codex',
        model: '',
        draft: '',
        messages: [],
      },
    ],
  }
  return {
    version: 1,
    welcome: 2,
    current: workspace.id,
    projects: [{ id: 'project', name: 'On this Mac', path: '', workspaces: [workspace] }],
  }
}

const board = (page, id = 0) => page.locator(`.canvas .board[data-frame="slide${id}"]`)
const frame = (page, id = 0) => board(page, id).locator('iframe')
const layer = (page, id, index = 0) =>
  board(page, index).frameLocator('iframe').locator(`html[data-s-editing] [data-s="${id}"]`)
const menu = (page) => page.getByRole('menu', { name: 'Layer actions', exact: true })
const item = (page, name) => menu(page).getByRole('menuitem', { name, exact: true })
async function expectPair(layers, label) {
  await layers.nth(1).waitFor()
  assert.equal(await layers.count(), 2, label)
}

async function until(check, label) {
  const end = Date.now() + 8000
  do {
    const result = await check()
    if (result) return result
    await delay(35)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + label)
}

// Exercise the real on-disk library worker in an offline, headless renderer.
function layerTest(name, run) {
  test(name, async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'sorolla-layer-test-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const db = join(root, 'studio.json')
    writeFileSync(db, JSON.stringify(fixture()))
    const io = await worker(root)
    const storage = {
      load: async () => (await io({ type: 'load' })).data,
      save: async (data) => (await io({ type: 'save', data })).warning,
    }
    await withStudio(
      async ({ page }) => {
        const ready = async () => {
          await layer(page, 'title').waitFor()
          await page.evaluate(() => {
            // All tested copy/paste actions must use the editor's local layer clipboard.
            for (const type of ['copy', 'cut', 'paste'])
              document.addEventListener(type, (event) => event.preventDefault())
            Object.defineProperty(navigator, 'clipboard', { value: undefined })
          })
          for (const [selector, title] of [
            ['.sidebar', 'Toggle sidebar'],
            ['.cp-chat', 'Close chat'],
          ]) {
            if (await page.locator(selector).isVisible()) {
              await page.getByTitle(title, { exact: true }).first().click()
              await page.locator(selector).waitFor({ state: 'hidden' })
            }
          }
          // Wait until the slide stops moving after panel changes before using its coordinates.
          await board(page).locator('.surface').click({ trial: true })
        }
        await ready()
        const read = () =>
          JSON.parse(readFileSync(db, 'utf8')).projects[0].workspaces[0].data.designs[0].frames
        await run({
          page,
          read,
          saved: async (check, label) => {
            await waitForSaved(page)
            assert.ok(check(read()), label)
          },
          reload: async () => {
            await waitForSaved(page)
            await page.reload()
            await ready()
          },
        })
      },
      { storage },
    )
  })
}

// Mouse coordinates always come from the rendered slide. Thumbnail iframes
// and CSS zoom must not participate in hit testing.
async function point(page, x, y) {
  const bounds = await frame(page).boundingBox()
  const sx = bounds.width / slide.w
  const sy = bounds.height / slide.h
  return { x: bounds.x + x * sx, y: bounds.y + y * sy, sx, sy }
}
async function hit(page, x, y, options) {
  const p = await point(page, x, y)
  await page.mouse.click(p.x, p.y, options)
}
async function drag(page, x, y, dx, dy, marquee = false) {
  const p = await point(page, x, y)
  await page.mouse.move(p.x, p.y)
  await page.mouse.down()
  await page.mouse.move(p.x + dx * p.sx, p.y + dy * p.sy, { steps: 8 })
  if (marquee) await page.locator('.canvas > .layer-marquee').waitFor()
  await page.mouse.up()
}
async function selectPair(page) {
  await hit(page, 210, 390)
  await page.keyboard.down('Shift')
  try {
    await hit(page, 490, 390)
  } finally {
    await page.keyboard.up('Shift')
  }
  await expectPair(board(page).locator('.layer-part'), 'two selected layers')
}
async function context(page, x, y) {
  await hit(page, x, y, { button: 'right' })
  await menu(page).waitFor()
}
async function layout(page) {
  return frame(page).evaluate((iframe) => {
    const doc = iframe.contentDocument
    const result = {}
    for (const node of doc.querySelectorAll('[data-s]')) {
      const r = node.getBoundingClientRect()
      result[node.dataset.s] = { x: r.x, y: r.y, group: node.dataset.sGroup, locked: node.dataset.sLocked }
    }
    return result
  })
}
async function change(page, label, check) {
  return until(async () => {
    const result = await layout(page)
    return result.red && result.blue && check(result) && result
  }, label)
}
const original = (state) =>
  state.red.x === 126 && state.red.y === 330 && state.blue.x === 402 && state.blue.y === 330

layerTest(
  'A duplicated slide with identical markup supports independent layer edits',
  async ({ page, saved }) => {
    await page.locator('.rail').getByTitle('Duplicate slide', { exact: true }).click()
    const copy = page.locator('.canvas .board:not([data-frame="slide0"])')
    await copy.frameLocator('iframe').locator('html[data-s-editing] [data-s="red"]').waitFor()
    const surface = copy.locator('.surface')
    const bounds = await surface.boundingBox()
    await surface.click({
      position: { x: (210 * bounds.width) / slide.w, y: (390 * bounds.height) / slide.h },
    })
    await copy.locator('.outline:not(.hover) .handle').waitFor()
    await page.keyboard.press('ArrowRight')
    await saved(
      (frames) => frames.length === 3 && frames[0].html === html && frames[1].html !== html,
      'only the duplicated slide changed',
    )
  },
)

layerTest(
  'Slide text edits, Shift selection, joint dragging, marquee and atomic undo',
  async ({ page, saved }) => {
    await hit(page, 224, 119, { clickCount: 2 })
    const editor = page.getByRole('dialog', { name: 'Edit text' })
    await editor.getByRole('textbox', { name: 'Edit text' }).fill('Revised assembly')
    await editor.getByRole('button', { name: 'Save' }).click()
    await saved((frames) => frames[0].html.includes('Revised assembly'), 'double-click text edit')
    await layer(page, 'title').filter({ hasText: 'Revised assembly' }).waitFor()
    await selectPair(page)
    await drag(page, 210, 390, 36, 47)
    const moved = await change(page, 'group moved', (r) => r.red.x > 146 && r.red.y > 360)
    assert.equal(moved.blue.x - moved.red.x, 276)
    assert.equal(moved.red.y, moved.blue.y)
    assert.equal(moved.back.x, 720)
    await page.keyboard.press('Meta+z')
    await change(page, 'one undo restores both layers', original)
    assert.equal(await layer(page, 'title').textContent(), 'Revised assembly')
    await hit(page, 72, 270)
    await drag(page, 78, 278, 572, 228, true)
    await expectPair(board(page).locator('.layer-part'), 'marquee selects exactly the enclosed pair')
    await page.keyboard.press('ArrowRight')
    await change(page, 'keyboard nudge of both layers', (r) => r.red.x === 127 && r.blue.x === 403)
    await page.keyboard.press('Meta+z')
    await change(page, 'undo keyboard nudge', original)
  },
)

layerTest(
  'Grouped slide layers survive reload, protect locked content, and support drilling into one member',
  async (session) => {
    const { page } = session
    await selectPair(page)
    await context(page, 210, 390)
    await item(page, 'Group').click()
    const grouped = await change(
      page,
      'group membership',
      (r) => r.red.group && r.red.group === r.blue.group,
    )
    await hit(page, 70, 265)
    await hit(page, 210, 390)
    await expectPair(board(page).locator('.layer-part'), 'clicking one member selects both')
    await page.keyboard.press('ArrowDown')
    await change(page, 'group keyboard movement', (r) => r.red.y === 331 && r.blue.y === 331)
    await page.keyboard.press('Meta+z')
    await change(page, 'undo without ungrouping', (r) => original(r) && r.red.group === grouped.red.group)
    await hit(page, 210, 390, { clickCount: 2 })
    await page.keyboard.press('ArrowRight')
    await change(
      page,
      'double click enters just one group member',
      (r) => r.red.x === 127 && r.blue.x === 402,
    )
    await page.keyboard.press('Meta+z')
    await change(page, 'undo one-member adjustment', original)
    await hit(page, 70, 265)
    await hit(page, 490, 390)
    await page.keyboard.press('Meta+Shift+l')
    const locked = (r) => r.red.locked === 'true' && r.blue.locked === 'true'
    await change(page, 'lock both members', locked)
    await session.saved((frames) => frames[0].html.includes('data-s-locked="true"'), 'persisted lock')
    const lockedHTML = session.read()[0].html
    await session.reload()
    const restored = await change(page, 'lock restored after reload', locked)
    assert.equal(restored.blue.group, grouped.red.group)
    assert.equal(restored.red.group, grouped.red.group)
    await drag(page, 210, 390, 34, 32)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Backspace')
    await board(page).getByTitle('Unlock selection', { exact: true }).click()
    await change(page, 'unlock the actual selection', (r) => !r.red.locked && !r.blue.locked)
    assert.ok(original(await layout(page)), 'drag, arrow and delete cannot modify locked geometry')
    await page.keyboard.press('Meta+z')
    await change(page, 'undo unlock', locked)
    await session.saved(
      (frames) => frames[0].html === lockedHTML,
      'unlock was the only change after reload',
    )
    await context(page, 210, 390)
    await item(page, 'Unlock').click()
    await change(page, 'unlock from context menu', (r) => !r.red.locked && !r.blue.locked)
    await context(page, 210, 390)
    await item(page, 'Ungroup').click()
    await change(page, 'ungroup', (r) => !r.red.group && !r.blue.group)
    assert.equal(session.read()[1].html, nextHTML)
  },
)

async function topLayer(page) {
  return frame(page).evaluate((frame) =>
    frame.contentDocument?.elementFromPoint(855, 436)?.closest('[data-s]')?.getAttribute('data-s'),
  )
}
layerTest('Context menu can pick an obscured layer and reorder without reflow', async (session) => {
  const { page } = session
  assert.equal(await topLayer(page), 'front')
  await context(page, 855, 436)
  await item(page, 'Select layer').hover()
  const pick = page.getByRole('menu', { name: 'Select layer', exact: true })
  await pick.getByRole('menuitem', { name: /Lower tile/ }).click()
  await page.keyboard.press('ArrowLeft')
  await change(page, 'hidden tile is selected', (r) => r.back.x === 719 && r.front.x === 820)
  await page.keyboard.press('Meta+z')
  await change(page, 'undo hidden tile nudge', (r) => r.back.x === 720)
  await context(page, 855, 436)
  await item(page, 'Send to back').click()
  await until(async () => (await topLayer(page)) === 'back', 'visible stacking order changed')
  const after = await layout(page)
  assert.deepEqual([after.back.x, after.front.x, after.back.y, after.front.y], [720, 820, 330, 392])
  await page.keyboard.press('Meta+z')
  await until(async () => (await topLayer(page)) === 'front', 'undo restores stacking')
  await context(page, 752, 365)
  await item(page, 'Bring to front').click()
  await until(async () => (await topLayer(page)) === 'back', 'underlying tile now on top')
  await session.saved((frames) => frames[0].html.includes('z-index'), 'persist stacking')
  await session.reload()
  await until(async () => (await topLayer(page)) === 'back', 'stacking restored after reload')
})

async function cards(page) {
  return frame(page).evaluate((iframe) => {
    const doc = iframe.contentDocument
    const ids = [...doc.querySelectorAll('[data-s]')].map((n) => n.dataset.s)
    const boxes = [...doc.querySelectorAll('section')].map((el) => {
      const r = el.getBoundingClientRect()
      return {
        id: el.dataset.s,
        inner: el.querySelector('strong')?.dataset.s,
        caption: el.textContent,
        x: r.x,
        y: r.y,
      }
    })
    return { boxes, unique: new Set(ids).size === ids.length }
  })
}
async function expectCards(page, count) {
  const found = await until(async () => {
    const result = await cards(page)
    return result.boxes.length === count && result
  }, count + ' live copies of nested card')
  assert.ok(found.unique, 'all data-s identifiers remain unique')
  for (const card of found.boxes) {
    assert.ok(card.id && card.inner)
    assert.equal(card.caption, 'Nested caption')
  }
  return found.boxes
}

layerTest(
  'Copy, paste, duplicate and delete manipulate whole nested layers without cloning slides',
  async (session) => {
    const { page } = session
    const [original] = await expectCards(page, 1)
    await hit(page, 1030, 193)
    await page.keyboard.press('Meta+c')
    await page.keyboard.press('Meta+v')
    const two = await expectCards(page, 2)
    const paste = two.find((c) => c.id !== original.id)
    assert.notEqual(paste.inner, original.inner)
    assert.deepEqual([paste.x - original.x, paste.y - original.y], [18, 18])
    await page.keyboard.press('Meta+d')
    const three = await expectCards(page, 3)
    const duplicate = three.find((c) => !two.some((p) => p.id === c.id))
    assert.deepEqual([duplicate.x - paste.x, duplicate.y - paste.y], [18, 18])
    await page.keyboard.press('Delete')
    assert.deepEqual(await expectCards(page, 2), two, 'delete removes only the newest selection')
    await page.keyboard.press('Meta+z')
    assert.deepEqual(await expectCards(page, 3), three, 'undo restores ids and offsets')
    await context(page, 773, 160)
    await item(page, 'Delete').click()
    const remaining = await expectCards(page, 2)
    assert.ok(remaining.every((c) => c.id !== original.id))
    await session.saved((frames) => !frames[0].html.includes('data-s="card"'), 'removed original')
    assert.equal(session.read().length, 2)
    await session.reload()
    assert.deepEqual(await expectCards(page, 2), remaining)
  },
)

layerTest(
  'A group copied to another slide has independent membership and a single undo step',
  async (session) => {
    const { page } = session
    await selectPair(page)
    await page.keyboard.press('Meta+g')
    const grouped = await change(
      page,
      'group from keyboard shortcut',
      (r) => r.red.group && r.red.group === r.blue.group,
    )
    await session.saved((frames) => frames[0].html.includes('data-s-group='), 'group saved before copying')
    const [first, second] = session.read()
    await context(page, 210, 390)
    await item(page, 'Copy').click()
    await page.getByRole('button', { name: 'slide 2', exact: true }).click()
    await layer(page, 'next', 1).waitFor()
    await board(page, 1)
      .locator('.surface')
      .click({ button: 'right', position: { x: 140, y: 145 } })
    await item(page, 'Paste').click()
    const copies = board(page, 1).frameLocator('iframe').locator('article[data-s-group]')
    await expectPair(copies, 'pair copied to slide two')
    const [a, b] = await copies.evaluateAll((els) =>
      els.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return { id: el.dataset.s, group: el.dataset.sGroup, x, y, width, height }
      }),
    )
    assert.ok(a.group && a.group === b.group && a.group !== grouped.red.group)
    assert.equal(new Set([a.id, b.id, 'red', 'blue']).size, 4)
    assert.equal(Math.abs(a.x - b.x), 276)
    assert.equal(a.y, b.y)
    assert.deepEqual([a.width, a.height, b.width, b.height], [190, 128, 190, 128])
    await session.saved((frames) => frames[1].html.includes(a.group), 'copied group saved on destination')
    assert.equal(session.read()[0].html, first.html)
    await page.keyboard.press('Meta+z')
    await session.saved((frames) => frames[1].html === second.html, 'undo paste of both members')
    assert.equal(session.read()[0].html, first.html)
    await page.getByRole('button', { name: 'slide 1', exact: true }).click()
    await change(page, 'source remains intact', (r) => original(r) && r.red.group === grouped.red.group)
  },
)
