import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transform } from 'esbuild'
import { withStudio } from '../scripts/studio-regression.mjs'

const { code } = await transform(readFileSync('src/guides.ts', 'utf8'), { loader: 'ts', format: 'esm' })
const { snapMove, distances } = await import('data:text/javascript,' + encodeURIComponent(code))
const box = (x, y, w, h) => ({ x, y, w, h })
const peers = [box(40, 80, 60, 50), box(210, 80, 80, 40)]
const moving = box(130, 240, 40, 60)
const lengths = (lines, kind) => lines.filter((l) => l.kind === kind).map((l) => l.end - l.start)

test('unequal rectangles snap by actual gaps and edge positions at different zoom levels', () => {
  for (const z of [0.2, 0.5, 1, 2, 4]) {
    const { move, lines } = snapMove(moving, { x: 5 + 2 / z, y: -160 + 2 / z }, peers, z)
    assert.deepEqual(move, { x: 5, y: -160 })
    assert.deepEqual(lengths(lines, 'equal'), [35, 35])
    assert(lines.some((l) => l.kind === 'align' && l.axis === 'x' && l.at === 80))
  }
  const vertical = ({ x, y, w, h }) => box(y, x, h, w)
  const column = snapMove(vertical(moving), { x: -160, y: 3 }, peers.map(vertical), 1)
  assert.deepEqual(column.move, { x: -160, y: 5 })
  assert.deepEqual(lengths(column.lines, 'equal'), [35, 35])
})
test('repeat adjacent spacing at either end of a row without snapping to a different row', () => {
  const items = [box(100, 50, 45, 33), box(169, 50, 87, 20), box(261, 150, 55, 55)]
  const before = snapMove(box(0, 51, 60, 20), { x: 13, y: 0 }, items, 1)
  const after = snapMove(box(0, 51, 60, 20), { x: 282, y: 0 }, items, 1)
  assert.deepEqual(before.move, { x: 16, y: 0 })
  assert.deepEqual(after.move, { x: 280, y: 0 })
  for (const result of [before, after]) assert.deepEqual(lengths(result.lines, 'equal'), [24, 24])
  const separate = snapMove(box(0, 92, 60, 20), { x: 282, y: 0 }, items, 1)
  assert.deepEqual(lengths(separate.lines, 'equal'), [])
  assert.equal(separate.move.x, 282)
})
test('parent centers, opposite edges, fractional alignment, threshold and grid fallback', () => {
  const frame = box(-100, 35, 801, 540)
  const item = box(10, 20, 20, 60)
  const center = snapMove(item, { x: 282, y: 254 }, [], 1, 1, [frame])
  assert.deepEqual(center.move, { x: 280.5, y: 255 })
  assert.equal(center.lines.length, 2)
  const opposite = snapMove(item, { x: 670, y: 0 }, [box(701, 0, 300, 200)], 1)
  assert.equal(opposite.move.x, 671)
  assert.equal(snapMove(item, { x: 283, y: 0 }, [], 2, 1, [frame]).move.x, 283)
  assert.deepEqual(snapMove(item, { x: 36.4, y: -21 }, [], 1, 8, [frame]).move, { x: 40, y: -24 })
})
test('Option measurements show both-axis insets, diagonal projections and shortest gaps', () => {
  const a = box(42, 8, 121, 22)
  assert.deepEqual(lengths(distances(a, box(0, 0, 180, 60)), 'distance'), [42, 17, 8, 30])
  const b = box(200, 62, 70, 50)
  for (const pair of [
    [a, b],
    [b, a],
  ]) {
    const lines = distances(...pair)
    assert.deepEqual(lengths(lines, 'distance'), [37, 32])
    assert.equal(lengths(lines, 'extension').length, 2)
  }
  assert.deepEqual(lengths(distances(...peers), 'distance'), [110])
})

test('canvas previews and commits the same guide positions, measures across frames and cancels', async () => {
  await withStudio(
    async ({ page, saved, click }) => {
      const { state, d } = await saved()
      d.kind = 'free'
      d.heading = ''
      const tiles = [...peers, moving].map(
        ({ x, y, w, h }, i) =>
          `<div data-s="tile${i}" style="position:absolute;background:#1f2230;left:${x}px;top:${y}px;width:${w}px;height:${h}px"></div>`,
      )
      const html = `<html><body data-s="root" style="margin:0">${tiles.join('')}</body></html>`
      d.frames = [box(0, 0, 420, 340), box(510, 40, 220, 260)].map((f, i) => ({
        ...f,
        id: 'f' + i,
        name: 'Board ' + (i + 1),
        html: i ? '<body data-s="root"></body>' : html,
        pins: [],
      }))
      await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
      await page.reload()
      const frame = page.locator('.board[data-frame=f0]')
      const second = page.locator('.board[data-frame=f1]')
      const layer = frame.frameLocator('iframe').locator('html[data-s-editing] [data-s=tile2]')
      const position = () =>
        layer.evaluate((el) => {
          const { x, y } = el.getBoundingClientRect()
          return [x, y]
        })
      const guide = page.locator('.smart-guides')
      const align = guide.locator('[data-guide=align]').first()
      const { mouse, keyboard: keys } = page

      async function beginDrag(x, y, dx, dy) {
        await mouse.move(x, y)
        await mouse.down()
        await mouse.move(x + dx, y + dy, { steps: 6 })
        // The canvas applies the latest pointer position once per paint.
        await page.evaluate(() => new Promise(requestAnimationFrame))
      }
      async function dragTile(dx, dy, offset = 0) {
        await layer.waitFor()
        // Wait for a stable hit target before measuring the fitted or zoomed canvas.
        const surface = frame.locator('.surface')
        await surface.click({ trial: true })
        const bounds = await surface.boundingBox()
        const z = bounds.width / d.frames[0].w
        const [x, y] = await position()
        await beginDrag(bounds.x + (x + 20) * z, bounds.y + (y + 20) * z, dx * z + offset, dy * z + offset)
        return z
      }
      async function alignTile() {
        // Drop two screen pixels from the target to exercise the snap radius.
        const z = await dragTile(5, -160, 2)
        await align.waitFor({ state: 'attached' })
        assert.equal(await guide.locator('[data-guide=equal]').count(), 2)
        assert.deepEqual(await guide.locator('text').allTextContents(), ['35', '35'])
        assert.deepEqual(await position(), [135, 80])
        return z
      }

      const firstZoom = await alignTile()
      await keys.down('Meta')
      await guide.waitFor({ state: 'detached' })
      assert.notEqual((await position())[0], 135)
      await keys.up('Meta')
      await align.waitFor({ state: 'attached' })
      await keys.press('Escape')
      await mouse.up()
      await guide.waitFor({ state: 'detached' })
      assert.deepEqual(await position(), [moving.x, moving.y])

      await keys.press('-')
      await page.waitForFunction(
        (width) => document.querySelector('.board[data-frame=f0]').getBoundingClientRect().width < width,
        firstZoom * d.frames[0].w - 1,
      )
      const z = await alignTile()
      // The outgoing preview retains its transform until the edited iframe reloads.
      await mouse.up()
      assert.notEqual((await saved()).d.frames[0].html, html)
      await guide.waitFor({ state: 'detached' })
      assert.deepEqual(await position(), [135, 80])

      const b = await second.boundingBox()
      await mouse.move(b.x + 40 * z, b.y + 80 * z)
      await keys.down('Alt')
      await guide.waitFor()
      assert.deepEqual(await guide.locator('text').allTextContents(), ['335'])
      await keys.up('Alt')
      await guide.waitFor({ state: 'detached' })

      const title = await second.locator('.frame-title span').boundingBox()
      await beginDrag(title.x + 8, title.y + title.height / 2, 25 * z, -40 * z + 2)
      await align.waitFor({ state: 'attached' })
      const preview = await second.boundingBox()
      assert.ok(Math.abs(preview.y - (await frame.boundingBox()).y) < 0.2)
      await mouse.up()
      await guide.waitFor({ state: 'detached' })
      assert.deepEqual(await second.boundingBox(), preview)
      assert.equal((await saved()).d.frames[1].y, 0)

      await click('Settings', page.locator('.sidebar'))
      const settings = page.getByRole('dialog', { name: 'Settings' })
      await click('Canvas', settings)
      await settings.getByLabel('Smart guides').uncheck()
      await settings.getByLabel('Snap to grid').selectOption('8')
      await click('Done', settings)
      await dragTile(18, 9)
      assert.equal(await guide.count(), 0)
      assert.deepEqual(await position(), [151, 88])
      await mouse.up()
      await saved()
      await page.reload()
      assert.deepEqual(await position(), [151, 88], 'both drags persist after reload')

      // Holding Space over a frame caption must move the entire canvas.
      await frame.locator('.surface').click({ position: { x: 10, y: 10 } })
      const before = await frame.boundingBox()
      const caption = await second.locator('.frame-title span').boundingBox()
      await keys.down('Space')
      await page.locator('.canvas.pan').waitFor()
      await beginDrag(caption.x + 8, caption.y + caption.height / 2, -40, 20)
      await mouse.up()
      await keys.up('Space')
      const after = await frame.boundingBox()
      assert.ok(Math.abs(after.x - before.x + 40) < 0.01 && Math.abs(after.y - before.y - 20) < 0.01)
      assert.equal((await saved()).d.frames[1].y, 0, 'panning leaves frame coordinates untouched')
    },
    { viewport: { width: 1440, height: 900 } },
  )
})
