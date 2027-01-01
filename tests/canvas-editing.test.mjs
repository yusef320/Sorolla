import assert from 'node:assert/strict'
import test from 'node:test'
import { withStudio } from '../scripts/studio-regression.mjs'

test('a dense eight-page canvas mounts distant pages only when panned into view', async () => {
  await withStudio(async ({ page, saved }) => {
    const { state, d } = await saved()
    d.kind = 'website'
    d.heading = 'Pages'
    d.frames = Array.from({ length: 8 }, (_, i) => ({
      id: 'page-' + i,
      name: 'Page ' + i,
      x: i * 1850,
      y: 0,
      w: 1440,
      h: 900,
      pins: [],
      html: '<body><h1>Page ' + i + '</h1><p>' + 'x'.repeat(34000) + '</p></body>',
    }))
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    const canvas = page.locator('.canvas')
    const second = canvas.locator('.board[data-frame="page-1"]')
    const last = canvas.locator('.board[data-frame="page-7"]')
    await second.frameLocator('iframe').getByText('Page 1').waitFor()
    assert.equal(await last.count(), 0)
    const distance = (6 * 1850 * (await second.locator('.surface').boundingBox()).width) / 1440
    await canvas.dispatchEvent('wheel', { shiftKey: true, deltaX: distance, cancelable: true })
    await last.frameLocator('iframe').getByText('Page 7').waitFor()
    assert.equal(await second.count(), 0)
    await canvas.dispatchEvent('wheel', { shiftKey: true, deltaY: -distance, cancelable: true })
    await second.frameLocator('iframe').getByText('Page 1').waitFor()
    assert.equal(await last.count(), 0)
  })
})

for (const [viewport, horizontal] of [
  [{ width: 940, height: 660 }, 0.86],
  [{ width: 1170, height: 760 }, 0.86],
  // These straddle the 520px toolbar breakpoint with both sidebars open.
  [{ width: 1288, height: 660 }, 0.5],
  [{ width: 1289, height: 660 }, 0.5],
]) {
  test(`text options leave room to add and edit text on a slide at ${viewport.width}px`, async () => {
    await withStudio(
      async ({ page, click, saved }) => {
        const palette = page.locator('.toolbar.palette')
        const board = page.locator('.canvas .board').first()
        const frame = board.frameLocator('iframe')
        await frame.locator('body[data-s]').waitFor()
        const bounds = await board.locator('.surface').boundingBox()
        await click('Text', palette)
        const options = palette.getByRole('dialog', { name: 'Text options' })
        await click('Palatino', options)
        await click('Bold', options)
        await page.mouse.click(bounds.x + bounds.width * horizontal, bounds.y + bounds.height * 0.84)

        const editor = page.getByRole('dialog', { name: 'Edit text' })
        const input = editor.getByRole('textbox', { name: 'Edit text' })
        await input.fill('New detail')
        await click('Save', editor)

        const title = frame.getByText('New detail', { exact: true })
        await title.waitFor()
        assert.match(await title.evaluate((el) => getComputedStyle(el).fontFamily), /Palatino/)
        assert.equal(await title.evaluate((el) => getComputedStyle(el).fontWeight), '700')
        const box = await title.boundingBox()
        await page.mouse.dblclick(box.x + 5, box.y + box.height / 2)
        await input.fill('Revised detail')
        await click('Save', editor)
        await frame.getByText('Revised detail', { exact: true }).waitFor()
        assert.ok((await saved()).d.frames[0].html.includes('Revised detail'))
      },
      { viewport },
    )
  })
}

test('shape options leave the slide center available for dragging a styled ellipse', async () => {
  await withStudio(
    async ({ page, click, saved }) => {
      const palette = page.locator('.toolbar.palette')
      const board = page.locator('.canvas .board').first()
      const frame = board.frameLocator('iframe')
      await frame.locator('body[data-s]').waitFor()
      const { x, y, width, height } = await board.locator('.surface').boundingBox()
      await click('Shape', palette)
      const options = palette.getByRole('dialog', { name: 'Shape options' })
      await click('Ellipse', options)
      await click('Coral', options)
      await page.mouse.move(x + width * 0.5, y + height * 0.5)
      await page.mouse.down()
      await page.mouse.move(x + width * 0.8, y + height * 0.8, { steps: 6 })
      await page.mouse.up()
      const shape = frame.locator('[data-shape="ellipse"]')
      await shape.waitFor()
      assert.equal(await shape.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(250, 104, 77)')
      assert.ok(Math.abs((await shape.boundingBox()).width - width * 0.3) < 2)
      assert.ok((await saved()).d.frames[0].html.includes('data-shape="ellipse"'))
    },
    { viewport: { width: 940, height: 660 } },
  )
})

test('Undo and Redo follow a cleared draft while a fresh composer controls slide history', async () => {
  await withStudio(async ({ page, click, saved }) => {
    const composer = page.getByRole('textbox', { name: 'Message', exact: true })
    const count = (await saved()).d.frames.length
    await click('Duplicate slide')
    await composer.click()
    await composer.press('Meta+z')
    assert.equal((await saved()).d.frames.length, count)
    await composer.press('Meta+Shift+z')
    assert.equal((await saved()).d.frames.length, count + 1)

    await composer.pressSequentially('a draft')
    await composer.selectText()
    await composer.press('Backspace')
    await composer.press('Meta+z')
    assert.equal(await composer.inputValue(), 'a draft')
    await composer.press('Meta+Shift+z')
    assert.equal(await composer.inputValue(), '')
    assert.equal((await saved()).d.frames.length, count + 1)
  })
})

test('open menus keep canvas shortcuts from deleting a title or adding slides', async () => {
  await withStudio(async ({ page, click, saved }) => {
    const board = page.locator('.canvas .board').first()
    await board.frameLocator('iframe').locator('body[data-s]').waitFor()
    const { x, y, width, height } = await board.locator('.surface').boundingBox()
    await page.mouse.click(x + width / 2, y + height / 2)
    await page.locator('.selected-tools').getByTitle('Edit text').waitFor()
    const before = (await saved()).d.frames
    for (const menu of ['Zoom', 'Insert layout']) {
      await click(menu)
      await page.locator('.popover').waitFor()
      await page.keyboard.press('Backspace')
      await page.keyboard.press('f')
      await page.keyboard.press('Escape')
      await page.locator('.popover').waitFor({ state: 'hidden' })
      assert.deepEqual((await saved()).d.frames, before)
    }
  })
})
