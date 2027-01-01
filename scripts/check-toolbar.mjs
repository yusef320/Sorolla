import assert from 'node:assert/strict'
import { join } from 'node:path'
import { withStudio } from './studio-regression.mjs'
import { screenshots } from './bundle.mjs'
const desktop = { width: 1460, height: 940 }
await withStudio(async ({ page, click, turns, button, addExample }) => {
  const main = page.locator('main')
  const top = main.locator('.top')
  const shoot = async (name, target = main) => {
    await page.mouse.move(10, 10)
    await page.waitForTimeout(150)
    await target.screenshot({
      path: join(screenshots, name + '.png'),
      scale: 'css',
      animations: 'disabled',
      caret: 'hide',
    })
  }
  const sizes = async () => {
    const result = await top.evaluate((t) => {
      const r = t.getBoundingClientRect()
      const m = t.closest('main').getBoundingClientRect()
      const tools = (group) => {
        const surface = getComputedStyle(group)
        const button = group.querySelector('button')
        const icon = getComputedStyle(button.querySelector('svg'))
        return {
          surface: [surface.backgroundColor, surface.boxShadow],
          radius: surface.borderRadius,
          height: parseFloat(surface.height),
          button: [getComputedStyle(button).height, getComputedStyle(button).borderRadius],
          icon: [icon.width, icon.height, icon.strokeWidth],
        }
      }
      const items = [...t.querySelectorAll('button')].flatMap((e) => {
        const b = e.getBoundingClientRect()
        return b.width && b.height && !e.closest('.popover')
          ? [
              {
                title: e.title,
                left: b.left - m.left,
                right: b.right - m.left,
                w: b.width,
                y: b.top + b.height / 2,
                hit: [...document.elementsFromPoint(b.left + b.width / 2, b.top + b.height / 2)].includes(
                  e,
                ),
              },
            ]
          : []
      })
      return {
        selection: tools(t.querySelector('.selected-tools')),
        actions: tools(t.querySelector('.workspace-controls')),
        palette: tools(t.closest('main').querySelector('.toolbar.palette')),
        width: m.width,
        items,
        overflow: items.at(-1).right - m.width,
        rows: [...new Set(items.map((x) => x.y))],
      }
    })
    if (result.overflow > 0 || result.rows.length !== 1 || result.items.some((i) => !i.hit))
      console.log('BAD', result)
    assert.ok(result.overflow <= 0)
    assert.deepEqual(result.selection, result.actions)
    assert.deepEqual(result.actions.surface, result.palette.surface)
    assert.deepEqual(result.actions.icon, result.palette.icon)
    assert.ok(result.actions.height <= 36)
    assert.equal(result.rows.length, 1)
    assert.ok(result.items.every((i) => i.hit))
    return result.width
  }
  const board = page.locator('.canvas .board').first()
  async function pick(q, shift = false) {
    const target = board.frameLocator('iframe').locator(q).first()
    await target.waitFor()
    const { x, y } = await target.evaluate((e) => {
      const f = window.frameElement
      const scale = f.getBoundingClientRect().width / window.innerWidth
      const b = f.getBoundingClientRect(),
        r = e.getBoundingClientRect()
      return { x: b.x + (r.left + r.width / 2) * scale, y: b.y + (r.top + r.height / 2) * scale }
    })
    if (shift) await page.keyboard.down('Shift')
    await page.mouse.click(x, y)
    if (shift) await page.keyboard.up('Shift')
  }
  const widths = async () => {
    for (const width of [
      960, 940, 1024, 1111, 1106, 1160, 1210, 1320, 1370, 1400, 1490, 1520, 1560, 1630, 1650, 1720, 1900,
    ]) {
      await page.setViewportSize({ width, height: 800 })
      await sizes()
    }
    await page.setViewportSize(desktop)
  }
  await page.waitForTimeout(250)
  const slides = page.locator('.rail .thumb')
  await slides.first().press('ArrowDown')
  const selected = page.locator('.rail .thumb.current:focus-visible')
  await selected.waitFor()
  assert.deepEqual(
    await selected.evaluate((row) =>
      [row, row.querySelector(':scope > div')].map((el) => getComputedStyle(el).outlineStyle),
    ),
    ['none', 'solid'],
  )
  await selected.press('Home')
  await slides.first().locator('iframe').contentFrame().locator('h1').first().waitFor()
  await pick('h1')
  await button('Selection properties', top).waitFor()
  await widths()
  await page.setViewportSize({ width: 960, height: 690 })
  await shoot('toolbar-slides-compact', page)
  await click('Design menu', top)
  await shoot('toolbar-slides-menu', main)
  await click('Check alignment', top)
  await page.locator('.alignment-review').waitFor()
  await page.keyboard.press('Escape')
  await page.setViewportSize(desktop)
  await pick('h1')
  await pick('p', true)
  await button('Lock selection', top).waitFor()
  await widths()
  await shoot('toolbar-layers')
  await click('Lock selection', top)
  await button('Unlock selection', top).waitFor()
  await click('Unlock selection', top)
  await addExample('prototype', 'Listening sessions')
  await board.frameLocator('iframe').locator('button.action').waitFor()
  await page.waitForTimeout(250)
  await pick('button.action')
  await button('Selection properties', top).waitFor()
  await shoot('toolbar', top)
  await shoot('toolbar-context', main)
  await shoot('toolbar-studio', page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await shoot('toolbar-dark', main)
  await page.emulateMedia({ colorScheme: 'light' })
  await widths()
  assert.equal(await top.getByRole('button', { name: /animate/i }).count(), 0)
  assert.equal(await page.locator('main>.selected-tools').count(), 0)
  assert.equal(await top.locator('[title*=comment i]').count(), 0)
  await click('Check spacing', top)
  await page.locator('.spacing-review').waitFor()
  await click('Selection properties', top)
  await page.locator('.spacing-review').waitFor({ state: 'hidden' })
  await page.locator('.inspector').waitFor()
  await click('Layer effects', page.locator('.inspector'))
  await page.locator('.animation-picker').waitFor()
  await shoot('toolbar-effects')
  await page.keyboard.press('Escape')
  await click('Selection properties', top)
  await click('Edit source', top)
  await page.locator('.modal textarea').first().waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('c')
  await page.locator('.toolbar [data-tool=comment][aria-pressed=true]').waitFor()
  assert.equal(await top.getByRole('button', { name: 'Comment on selection' }).count(), 0)
  await click('Place comment')
  assert.equal(await page.locator('.feedback-shade').count(), 0)
  await click('Place comment')
  await pick('button.action')
  await page.locator('.feedback-shade').waitFor()
  await shoot('toolbar-comment')
  const note = page.locator('dialog.feedback-shade')
  await note.locator('textarea').fill('Use the accent here.')
  await note.getByRole('button', { name: 'Save note' }).click()
  await note.waitFor({ state: 'hidden' })
  await page.locator('.toolbar [data-tool=comment][aria-pressed=true]').waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await turns()).length, 0)
  console.log(
    'Selection and layer controls stayed on a single row at 17 widths. Opt-in effects and sticky comments passed.',
  )
})
