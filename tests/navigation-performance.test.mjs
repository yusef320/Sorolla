import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

test('Large library navigation keeps one tab stop and reuses indexed text as a query changes', async () => {
  await withStudio(async ({ page, saved }) => {
    const { state, w, c, d } = await saved()
    const size = 300
    for (let i = 1; i <= size; i++) {
      const id = 'poster-' + i
      w.data.designs.push({
        ...d,
        id,
        name: 'Poster ' + i,
        kind: 'poster',
        frames: [{ ...d.frames[0], id: id + '-frame', html: '<h1>Concert ' + i + '</h1>' }],
      })
      w.chats.push({
        ...c,
        designId: id,
        id: id + '-chat',
        name: 'Campaign ' + i,
        messages: [
          { role: 'user', text: 'Rare sentence ' + i + ' about an evening in Valencia.' + 'x'.repeat(150) },
        ],
      })
      ;(w.hidden ??= []).push(id)
    }
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    const side = page.locator('#sidebar')
    const row = side.locator('[data-row="design-poster-1"]')
    await row.waitFor()
    await row.focus()
    const ms = await page.evaluate(async () => {
      const start = performance.now()
      for (let i = 0; i < 30; i++) {
        document.activeElement.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
        )
        await Promise.resolve()
      }
      return Math.round(performance.now() - start)
    })
    console.log('30 row moves in a 300-design sidebar took ' + ms + 'ms')
    const tab = side.locator('[role="treeitem"][tabindex="0"]')
    assert.equal(await tab.count(), 1)
    assert.equal(await tab.getAttribute('data-row'), 'design-poster-31')
    assert.equal(await page.evaluate(() => document.activeElement.dataset.row), 'design-poster-31')
    await page.evaluate(() => {
      window.normalizations = 0
      const normalize = String.prototype.normalize
      String.prototype.normalize = function (...args) {
        if (this.length > 150 && this.startsWith('rare sentence ')) window.normalizations++
        return normalize.apply(this, args)
      }
    })
    await side.getByTitle('Search', { exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Search Sorolla' })
    const input = dialog.getByLabel('Search', { exact: true })
    await dialog.getByTitle('Chats', { exact: true }).click()
    for (const q of ['valen', 'valenci', 'valencia']) await input.fill(q)
    const result = dialog.getByRole('listbox').getByRole('option', { selected: true })
    assert.match(await result.innerText(), /Campaign 1\b/)
    const count = await page.evaluate(() => window.normalizations)
    console.log('Message normalizations for three queries', count)
    assert.ok(count <= size)
    await input.press('End')
    for (let i = 0; i < 60; i++) await input.press('ArrowDown')
    assert.match(await result.innerText(), /Campaign 61\b/)
    await input.press('Enter')
    assert.equal((await saved()).c.id, 'poster-61-chat')
  })
})

test('New chats reuse the tab strip and retain navigation in a large workspace', async () => {
  await withStudio(async ({ page, saved }) => {
    const { state, w, d, c } = await saved()
    for (let i = 0; i < 500; i++) {
      const id = 'poster-' + i
      w.data.designs.push({
        ...d,
        id,
        name: 'Poster ' + i,
        kind: 'poster',
        frames: [{ ...d.frames[0], id: id + '-frame', html: '<body><h1>Concert ' + i + '</h1></body>' }],
      })
      if (i >= 100) (w.hidden ??= []).push(id)
      for (let j = 0; j < 3; j++) {
        w.chats.push({
          ...c,
          id: 'thread-' + i + '-' + j,
          designId: j ? id : d.id,
          name: 'Chat ' + i + ' ' + j,
          messages: [{ role: 'user', text: 'Design question ' + i + ' ' + j }],
        })
      }
    }
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    const old = page.locator('#sidebar [data-chat="thread-499-0"]')
    await old.waitFor({ state: 'attached' })
    const times = await page.evaluate(async () => {
      const observe = ResizeObserver.prototype.observe
      let registrations = 0
      ResizeObserver.prototype.observe = function (element, options) {
        if (element.matches('.scrolltabs, .tab')) registrations++
        return observe.call(this, element, options)
      }
      const elapsed = []
      try {
        for (let i = 0; i < 3; i++) {
          const start = performance.now()
          document.querySelector('.cp-chat [title="New chat"]').click()
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          elapsed.push(Math.round(performance.now() - start))
        }
      } finally {
        ResizeObserver.prototype.observe = observe
      }
      return { registrations, elapsed }
    })
    console.log('New chats with 500 designs and 1,500 conversations', times)
    assert.equal(times.registrations, 0)
    const after = await saved()
    assert.equal(after.w.chats.length, w.chats.length + 3)
    assert.equal(after.c.id, after.w.chats[0].id)
    assert.deepEqual(
      after.w.chats.slice(0, 3).map((chat) => chat.designId),
      [d.id, d.id, d.id],
    )
    assert.equal(await page.locator('#sidebar [data-highlight]').getAttribute('data-chat'), after.c.id)
    await old.click()
    await page.getByText('Design question 499 0', { exact: true }).waitFor()
    assert.equal(await old.getAttribute('aria-selected'), 'true')
    await old.press('F2')
    const name = old.getByRole('textbox', { name: 'Name' })
    await name.fill('Reviewed conversation')
    await name.press('Enter')
    assert.equal(await old.getAttribute('aria-label'), 'Reviewed conversation')
    await page.locator('.tab').getByTitle('Poster 75', { exact: true }).hover()
    await page.getByTitle('Close tab · Poster 75').click()
    await page.getByTitle('Close tab · Poster 75').waitFor({ state: 'detached' })
    assert.equal(await old.getAttribute('aria-selected'), 'true')
  })
})

test('A chat created from an inactive design stays grouped with it across reloads', async () => {
  await withStudio(async ({ page, saved, click, turns, addExample, reply }) => {
    const start = await saved()
    const sidebar = page.locator('#sidebar')
    const group = (id) => sidebar.locator(`[data-design="${id}"]`)
    const menu = async (row, name) => {
      await row.click({ button: 'right' })
      await page.getByRole('menuitem', { name, exact: true }).click()
    }
    const dismiss = async (name, control) => {
      const dialog = page.getByRole('dialog', { name, exact: true })
      await dialog.getByLabel(control, { exact: true }).first().waitFor()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    }
    await click('Design systems', sidebar)
    await dismiss('Design systems', 'Create design system')
    await menu(sidebar.locator(`[data-row="workspace-${start.w.id}"]`), 'Folder settings')
    await dismiss('Folder settings', 'Design system')
    await click('Import design', sidebar)
    await dismiss('Import design', 'Choose file')
    assert.deepEqual((await saved()).w.data, start.w.data)
    assert.deepEqual(await turns(), [])

    await addExample('poster', 'Spring season')
    const poster = await saved()
    const first = group(start.d.id)
    await menu(first.locator('[data-row="design-' + start.d.id + '"]'), 'New chat')
    await first.locator('.sb-chat[data-highlight]').waitFor()
    const { c, w, d } = await saved()
    assert.equal(w.chats.length, 3)
    assert.equal(d.id, start.d.id)
    assert.notEqual(c.id, start.c.id)
    assert.equal(c.designId, start.d.id)
    assert.equal(await first.locator('.sb-chat').count(), 2)
    assert.equal(await group(poster.d.id).locator('.sb-chat-toggle').getAttribute('aria-expanded'), 'false')
    await reply({ answer: 'Ready', edits: [] })
    const composer = page.getByLabel('Message', { exact: true })
    await composer.fill('Review the pacing of this presentation for a live event with a long title')
    await composer.press('Enter')
    await page.locator('.cp-assistant').getByText('Ready', { exact: true }).waitFor()
    assert.equal((await saved()).c.messages.length, 2)
    assert.equal(await first.locator('.sb-chat[aria-current]').getAttribute('data-chat'), c.id)
    await click('Hide chats for Forma', first)
    await first.locator('.sb-chat').first().waitFor({ state: 'hidden' })
    await click('Show chats for Forma', first)
    await sidebar.locator('[data-row="design-' + poster.d.id + '"]').click()
    assert.equal((await saved()).c.id, poster.c.id)
    await page.reload()
    await sidebar.locator('.sb-chat[data-highlight]').waitFor()
    assert.equal(await sidebar.locator('.sb-group').count(), 2)
    assert.equal(await sidebar.locator('[data-highlight]').getAttribute('data-chat'), poster.c.id)
  })
})

test('Toggling panels preserves draft and fit, including with reduced motion', async () => {
  await withStudio(async ({ page, click, saved, turns }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const draft = page.getByLabel('Message', { exact: true })
    await draft.fill('Hold this draft')
    const original = (await page.locator('.board[data-frame]').first().boundingBox()).width
    await click('Close chat')
    await draft.waitFor({ state: 'hidden' })
    await page.waitForFunction(
      (width) => document.querySelector('.board').getBoundingClientRect().width > width,
      original,
    )
    const navigation = page.getByRole('group', { name: 'Navigation' })
    await click('Show chat', navigation)
    assert.equal(await draft.inputValue(), 'Hold this draft')
    await page.waitForFunction(
      (width) => Math.abs(document.querySelector('.board').getBoundingClientRect().width - width) < 1,
      original,
    )
    await page.getByTitle('Close chat', { exact: true }).dispatchEvent('click')
    await navigation.getByTitle('Show chat', { exact: true }).dispatchEvent('click')
    assert.equal(await draft.inputValue(), 'Hold this draft')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const sidebar = page.getByLabel('Sidebar', { exact: true })
    await click('Toggle sidebar', navigation)
    await sidebar.waitFor({ state: 'hidden' })
    await click('Toggle sidebar', navigation)
    await sidebar.waitFor()
    assert.equal(await sidebar.evaluate((el) => getComputedStyle(el).animationName), 'none')
    const { c } = await saved()
    assert.equal(c.draft, 'Hold this draft')
    assert.deepEqual(c.messages, [])
    assert.deepEqual(await turns(), [])
  })
})
