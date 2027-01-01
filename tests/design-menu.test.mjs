import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

async function openCanvas({ page, saved, click }) {
  const { state, d } = await saved()
  d.kind = 'free'
  d.name = 'Marina'
  d.frames = d.frames.slice(0, 2).map((f, index) => ({
    ...f,
    name: index ? 'Booking details' : 'Frame 1',
    x: index * 1320,
    y: 0,
    w: 1200,
    h: 800,
  }))
  await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
  await page.reload()
  await page.setViewportSize({ width: 1550, height: 920 })
  await click('Design menu')
  const menu = page.locator('.design-popover')
  await menu.waitFor()
  return menu
}

test('Frame navigation retargets the open design menu, settings and duplicate command', async () => {
  await withStudio(async (studio) => {
    const { page, saved, click, shot } = studio
    const menu = await openCanvas(studio)
    await shot('design-menu', menu)
    assert.equal(await menu.getByRole('button', { name: 'Previous frame' }).isDisabled(), true)
    await menu.getByText('1 / 2').waitFor()
    const jump = menu.getByLabel('Jump to frame')
    await jump.selectOption({ index: 1 })
    await menu.getByText('Booking details', { exact: true }).waitFor()
    await click('Previous frame', menu)
    await menu.getByText('Frame 1', { exact: true }).waitFor()
    await click('Next frame', menu)
    await menu.getByText('Booking details', { exact: true }).waitFor()
    assert.equal(await menu.getByRole('button', { name: 'Next frame' }).isDisabled(), true)
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html[data-theme="dark"]').waitFor()
    await shot('design-menu-dark', menu)
    await click('Frame settings', menu)
    const name = page.getByLabel('Frame name', { exact: true })
    assert.equal(await name.inputValue(), 'Booking details')
    await click('Close inspector')
    await click('Design menu')
    await page.keyboard.press('Meta+d')
    await menu.waitFor({ state: 'hidden' })
    assert.deepEqual(
      (await saved()).d.frames.map((f) => f.name),
      ['Frame 1', 'Booking details', 'Booking details copy'],
    )
  })
})

test('Delete distinguishes one frame from the whole design and Escape safely returns', async () => {
  await withStudio(async (studio) => {
    const { page, saved, click, shot } = studio
    const menu = await openCanvas(studio)
    await click('Delete…', menu)
    await shot('design-menu-delete', menu)
    await menu.getByText('Marina · 2 frames').waitFor()
    await page.keyboard.press('Escape')
    await menu.getByTitle('Add frame').waitFor()
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => document.activeElement?.title), 'Design menu')
    await page.keyboard.press('Enter')
    await click('Delete…', menu)
    await click('Delete frame', menu)
    const result = await saved()
    assert.deepEqual(
      result.d.frames.map((f) => f.name),
      ['Booking details'],
    )
    await click('Design menu')
    await click('Delete design…', menu)
    assert.equal(await menu.getByTitle('Delete frame').count(), 0)
    await click('Back to design menu', menu)
    await page.keyboard.press('End')
    assert.equal(await page.evaluate(() => document.activeElement?.title), 'Delete design…')
    await page.keyboard.press('Escape')
    assert.equal((await saved()).d.id, result.d.id)
  })
})

test('Drafting a video by keyboard keeps the existing text without duplicating or sending it', async () => {
  await withStudio(async (studio) => {
    const { page, saved, turns } = studio
    const menu = await openCanvas(studio)
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    const box = page.getByLabel('Message', { exact: true })
    await box.fill('Keep the original colors.')
    for (let i = 0; i < 2; i++) {
      await page.getByTitle('Design menu', { exact: true }).press('Space')
      await menu.getByRole('button', { name: 'Draft video prompt' }).press('Space')
      await menu.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Message')
      assert.equal(
        await box.inputValue(),
        'Make a short video based on “Marina”.\nKeep the original colors.',
      )
    }
    const { c, d } = await saved()
    assert.equal(c.referenceDesign, d.id)
    assert.equal((await turns()).length, 0)
  })
})
