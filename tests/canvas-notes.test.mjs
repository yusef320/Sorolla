import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

async function drag(page, x, y, dx, dy) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 6 })
  await page.mouse.up()
}

test('freeform notes stay on the canvas, support undo and leave frame artwork and comments alone', async () => {
  await withStudio(async ({ page, click, saved, turns, addExample }) => {
    const bar = page.locator('.toolbar.palette')
    assert.equal(await bar.locator('[data-tool=shape]').count(), 1, 'slides retain Shape')
    assert.equal(await bar.locator('[data-tool=note]').count(), 0)
    await addExample('free', 'Notes')
    const original = (await saved()).d
    const area = await page.locator('.canvas').boundingBox()
    const note = page.locator('.canvas-note')
    const editor = page.getByRole('textbox', { name: 'Note text' })
    const text = 'Open a day\n\n1. Expand the photo.\n\n2. Show the route and mark each stop.'
    await click('Note', bar)
    await drag(page, area.x + 85, area.y + 165, 316, 110)
    await editor.fill(text)
    await editor.press('Meta+Enter')
    assert.equal(await note.innerText(), text)
    assert.equal(await note.locator('strong').innerText(), 'Open a day')
    assert.equal(await note.getAttribute('data-fill'), 'orange')
    const box = await note.boundingBox()
    assert.ok(Math.abs(box.width - 316) < 1)
    await drag(page, box.x + 12, box.y + 12, 72, 48)
    const moved = await note.boundingBox()
    assert.ok(Math.abs(moved.x - box.x - 72) < 1 && Math.abs(moved.y - box.y - 48) < 1)
    const grip = await page.getByRole('separator', { name: 'Resize note' }).boundingBox()
    await drag(page, grip.x + grip.width / 2, grip.y + grip.height / 2, 68, 0)
    assert.ok(Math.abs((await note.boundingBox()).width - box.width - 68) < 1)
    await click('Mint note')
    await click('Duplicate note')
    await note.nth(1).locator('.canvas-note-tools').waitFor()
    await page.keyboard.press('Backspace')
    assert.equal(await note.count(), 1)
    await page.keyboard.press('Meta+z')
    assert.equal(await note.count(), 2)
    await page.keyboard.press('Meta+Shift+z')
    assert.equal(await note.count(), 1)
    await note.dblclick()
    await editor.fill('Discard me')
    await editor.press('Escape')
    assert.equal(await note.innerText(), text)
    await note.click()
    await page.keyboard.press('n')
    await page.mouse.click(area.x + 120, area.y + 110)
    await editor.fill('One day')
    await click('Turn into heading')
    await click('Save note')
    assert.equal(await page.locator('.canvas-heading').innerText(), 'One day')
    const { d } = await saved()
    assert.deepEqual(d.frames, original.frames)
    assert.equal(d.canvasNotes[0].fill, 'green')
    assert.equal(d.canvasNotes[1].title, true)
    await page.reload()
    await note.waitFor()
    assert.equal(await note.innerText(), text)
    assert.equal(await page.locator('.canvas-heading').innerText(), 'One day')
    await click('Insert', bar)
    await click('Shape', bar)
    const shapes = page.getByRole('dialog', { name: 'Shape options' })
    await shapes.waitFor()
    await page.keyboard.press('Escape')
    await shapes.waitFor({ state: 'hidden' })
    await page.keyboard.press('r')
    await shapes.waitFor()
    assert.deepEqual(await turns(), [])
  })
})

test('imported notes and headings can be edited in place and saved without altering the original index', async () => {
  await withStudio(async ({ page, click, saved }) => {
    const { state, d } = await saved()
    d.kind = 'free'
    d.frames = d.frames.slice(0, 1)
    const index = JSON.stringify({
      annotations: [
        { kind: 'title1', x: -550, y: -150, size: 65, text: 'Introduction' },
        { kind: 'sticky', x: -550, y: 0, size: 24, w: 500, fill: 'orange', text: 'First draft' },
      ],
    })
    d.claude = { index, files: {} }
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
    await page.reload()
    const note = page.locator('.canvas-note')
    await note.dblclick()
    const editor = page.getByRole('textbox', { name: 'Note text' })
    const text = 'Review\n\n' + 'Check the spacing between stops.\n'.repeat(60)
    await editor.fill(text)
    assert.ok(await editor.evaluate((el) => el.scrollHeight > el.clientHeight))
    await page.locator('.canvas-heading').click()
    await click('Edit note')
    await page.getByRole('textbox', { name: 'Heading text' }).fill('One day')
    await click('Save note')
    const edited = (await saved()).d
    assert.equal(edited.claude.index, index)
    assert.deepEqual(
      edited.canvasNotes.map((n) => [n.source, n.text]),
      [
        [0, 'One day'],
        [1, text],
      ],
    )
    await page.keyboard.press('Meta+0')
    await note.dblclick()
    assert.ok((await editor.boundingBox()).width >= 230, 'editing zooms in on small notes')
    await editor.press('Escape')
    await note.click({ position: { x: 15, y: 15 } })
    await click('Delete note')
    assert.equal(await note.count(), 0)
    await page.reload()
    await page.locator('.canvas-heading').waitFor()
    assert.equal(await note.count(), 0)
  })
})

test('panning a 500-frame overview moves notes and boards together without rewriting each board', async () => {
  await withStudio(async ({ page, saved }) => {
    const { state, d } = await saved()
    d.kind = 'mockup'
    d.heading = ''
    d.frames = Array.from({ length: 500 }, (_, i) => ({
      id: i ? 'frame-' + i : d.frames[0].id,
      name: 'Frame ' + i,
      x: (i % 25) * 470,
      y: Math.floor(i / 25) * 780,
      w: 420,
      h: 710,
      pins: [],
      html: '<body><h1 data-s="a">Heading ' + i + '</h1></body>',
    }))
    d.canvasNotes = [
      { id: 'n', text: 'Overview', fill: 'orange', x: -600, y: 0, w: 400, size: 40, title: false },
    ]
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    await page.waitForFunction(() => document.querySelectorAll('.canvas .board').length === 500)
    const board = page.locator('.board[data-frame="frame-50"]')
    const title = board.locator('.frame-title')
    const opacity = () => title.evaluate((el) => getComputedStyle(el).opacity)
    assert.equal(await opacity(), '0', 'tiny boards should not cover their neighbors with controls')
    await board.locator('.surface').hover()
    await board.locator('iframe').waitFor()
    assert.equal(await opacity(), '1', 'hover reveals controls and loads the real design')
    await page.mouse.move(1, 1)
    const result = await page.locator('.canvas').evaluate(async (canvas) => {
      const first = canvas.querySelector('.board')
      const note = canvas.querySelector('.canvas-note')
      const start = first.getBoundingClientRect()
      const origin = note.getBoundingClientRect()
      let writes = 0
      const observer = new MutationObserver((changes) => {
        for (const change of changes) if (change.target.matches('.board')) writes++
      })
      observer.observe(canvas, { subtree: true, attributes: true, attributeFilter: ['style'] })
      for (const deltaX of [-230, 230, -230]) {
        canvas.dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY: 5, cancelable: true }))
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
      }
      observer.disconnect()
      const end = first.getBoundingClientRect()
      const moved = note.getBoundingClientRect()
      return {
        writes,
        x: end.x - start.x,
        y: end.y - start.y,
        nx: moved.x - origin.x,
        ny: moved.y - origin.y,
      }
    })
    assert.deepEqual(result, { writes: 0, x: 230, y: -15, nx: 230, ny: -15 })
  })
})
