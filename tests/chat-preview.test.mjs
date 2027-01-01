import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

async function closeTabs(page) {
  assert.equal(await page.getByTitle('Close preview', { exact: true }).count(), 0)
  const tabs = page.locator('.scrolltabs .tab')
  for (let count = await tabs.count(); count > 0; count--) {
    await page.locator('.scrolltabs .chosen .close-tab').click()
    if (count > 1) assert.equal(await tabs.count(), count - 1)
  }
  await page.locator('.chat-only').waitFor()
}

test('chat stays expanded across creations and opens the requested artifact in the same thread', async () => {
  await withStudio(async ({ page, click, saved, reply }) => {
    const chat = page.locator('.cp-chat')
    const box = chat.getByLabel('Message', { exact: true })
    const original = await saved()
    await click('Close tab · Forma')
    await page.locator('.chat-only').waitFor()
    await page.locator('#sidebar').getByText('Forma', { exact: true }).first().click()
    await page.locator('.board iframe').first().waitFor()
    await box.fill('Create a deck')
    await closeTabs(page)
    await page.locator('.chat-only').waitFor()
    assert.equal(await box.inputValue(), 'Create a deck')
    assert.equal(await page.locator('.rail, .canvas, .cp-grip').count(), 0)
    assert.ok((await chat.boundingBox()).width > 1000)
    for (const name of ['Coast', 'City']) {
      await reply({
        answer: 'Ready',
        create: {
          kind: 'slides',
          name,
          frames: ['Cover', 'Details'].map((label) => ({
            name: label,
            html: '<html><body><h1>' + name + ' ' + label + '</h1></body></html>',
          })),
        },
      })
      await box.fill('Create a deck about ' + name)
      await box.press('Enter')
      await page.locator('.chat-only .cp-creation').filter({ hasText: name }).waitFor()
    }
    const card = chat.locator('.cp-creation').first()
    await click('Next design frame', card)
    await click('Preview design', card)
    await click('Browse slides')
    await page.locator('.sr-rows button[aria-current=true]').filter({ hasText: 'Details' }).waitFor()
    await page.keyboard.press('Escape')
    await click('Exit preview')
    await click('Open design', card)
    await page.locator('.board iframe').first().contentFrame().getByText('Coast Details').waitFor()
    await page.locator('.tab.chosen').filter({ hasText: 'Coast' }).waitFor()
    await page.locator('.board iframe').first().waitFor()
    assert.equal((await saved()).c.id, original.c.id)
    await click('Close tab · Coast')
    await closeTabs(page)
    await click('Open design', chat.locator('.cp-creation').first())
    await page.locator('.tab.chosen').filter({ hasText: 'Coast' }).waitFor()
    await page.setViewportSize({ width: 980, height: 700 })
    await closeTabs(page)
    await click('Show preview')
    await page.locator('.board iframe').first().waitFor()
    assert.equal((await saved()).c.id, original.c.id)
  })
})

test('Expanded chat aligns the header, thread and input with and without navigation', async () => {
  await withStudio(async ({ page, click }) => {
    await closeTabs(page)
    const chat = page.locator('.chat-only .cp-chat')
    await chat.waitFor()
    const heading = page.locator('#sidebar .side-heading')
    const [wordmark, search] = await Promise.all(
      ['h1', 'button'].map((selector) => heading.locator(selector).boundingBox()),
    )
    const sidebar = await page.locator('#sidebar').boundingBox()
    assert.ok(Math.abs(wordmark.x - sidebar.x - 20) <= 1)
    assert.equal(await page.locator('#sidebar .side-painting').count(), 0)
    assert.ok(Math.abs(wordmark.y + wordmark.height / 2 - search.y - search.height / 2) < 1)
    for (const width of [1920, 940]) {
      await page.setViewportSize({ width, height: width === 940 ? 660 : 1080 })
      for (let i = 0; i < 2; i++) {
        const panel = await chat.boundingBox()
        const field = chat.locator('.cp-composer')
        const input = field.locator('textarea')
        await input.focus()
        assert.equal(await field.evaluate((el) => getComputedStyle(el, '::before').content), 'none')
        const composer = await field.boundingBox()
        assert.ok(composer.height < 112, 'A short message leaves room for the conversation')
        const switcher = chat.getByTitle('Switch chat', { exact: true })
        assert.equal(await switcher.isVisible(), i === 1)
        assert.ok(await chat.getByTitle('New chat', { exact: true }).isVisible())
        assert.ok(Math.abs(panel.x + panel.width / 2 - composer.x - composer.width / 2) < 1)
        assert.ok(panel.height - composer.y - composer.height >= 16)
        if (i === 1) {
          const title = await switcher.boundingBox()
          assert.ok(title.x >= composer.x && title.x - composer.x < 115)
        }
        assert.ok(await chat.evaluate((el) => el.scrollWidth === el.clientWidth))
        await input.fill('First line\nSecond line\nThird line')
        assert.ok((await field.boundingBox()).height > composer.height + 24)
        await input.fill('')
        await click('Toggle sidebar')
      }
    }
    await click('Show preview')
    await chat.waitFor({ state: 'hidden' })
    assert.ok((await page.locator('.cp-chat').boundingBox()).width <= 520)
  })
})

test('Sidebar and chat resize independently, retain widths and reset on double click', async () => {
  await withStudio(async ({ page }) => {
    await page.setViewportSize({ width: 1550, height: 840 })
    for (const [name, selector] of [
      ['sidebar', '#sidebar'],
      ['chat', '.cp-chat'],
    ]) {
      const grip = page.getByRole('separator', { name: 'Resize ' + name })
      const panel = page.locator(selector)
      const before = await panel.boundingBox()
      const box = await grip.boundingBox()
      await page.mouse.move(box.x + 6, box.y + 100)
      await page.mouse.down()
      await page.mouse.move(box.x + 46, box.y + 100, { steps: 5 })
      await page.locator(selector + ' .panel-grip.moving').waitFor()
      assert.equal(await grip.evaluate((el) => getComputedStyle(el, '::after').height), '44px')
      await page.mouse.up()
      await page.locator(selector + ' .panel-grip.moving').waitFor({ state: 'detached' })
      assert.equal((await panel.boundingBox()).width, before.width + 40)
      await page.reload()
      await grip.waitFor()
      assert.equal((await panel.boundingBox()).width, before.width + 40)
      await grip.dblclick()
      await page.waitForFunction(
        ([selector, width]) => document.querySelector(selector)?.offsetWidth === width,
        [selector, before.width],
      )
    }
  })
})

test('Sidebar selects only the open chat and falls back to the visible design', async () => {
  await withStudio(async ({ page, click }) => {
    const side = page.locator('#sidebar')
    const selected = side.locator('[data-highlight]')
    const active = side.locator('.sb-chat[aria-current="page"][aria-selected="true"]')
    await active.waitFor()
    const first = await active.getAttribute('data-chat')
    const metrics = (title) =>
      page
        .getByTitle(title, { exact: true })
        .locator('svg')
        .evaluate((el) => {
          const css = getComputedStyle(el)
          return [css.width, css.height, css.strokeWidth]
        })
    assert.deepEqual(await metrics('Close chat'), await metrics('Toggle sidebar'))
    await click('New chat', page.locator('.cp-chat header'))
    await side.locator('.sb-chat').nth(1).waitFor()
    assert.notEqual(await active.getAttribute('data-chat'), first)
    await side.locator('[data-chat="' + first + '"]').click()
    assert.equal(await selected.getAttribute('data-chat'), first)
    await click('Hide chats for Forma', side)
    assert.ok(await selected.evaluate((el) => el.classList.contains('sb-design')))
    await click('Show chats for Forma', side)
    await active.waitFor()
    assert.equal(await selected.getAttribute('data-chat'), first)
    await click('Close chat')
    await page.getByTitle('Show chat', { exact: true }).waitFor()
    assert.ok(await selected.evaluate((el) => el.classList.contains('sb-design')))
    await click('Show chat')
    await active.waitFor()
    assert.equal(await selected.getAttribute('data-chat'), first)
  })
})
