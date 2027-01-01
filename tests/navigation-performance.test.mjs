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
