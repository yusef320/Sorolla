import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

test('Long chats defer closed activity and preserve reading position through streaming and typing', async () => {
  await withStudio(async ({ page, saved, reply }) => {
    const { state, c } = await saved()
    c.messages = Array.from({ length: 80 }, (_, i) => [
      { role: 'user', text: 'Design question ' + i },
      {
        role: 'assistant',
        text: 'Reply ' + i + ' with **emphasis**',
        activity: [
          { kind: 'tool', label: 'Read file', state: 'done' },
          { kind: 'usage', label: 'Tokens', inputTokens: 123, outputTokens: 42 },
        ],
        durationMs: 1200,
      },
    ]).flat()
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
    await page.reload()
    const feed = page.locator('.cp-feed')
    const rows = feed.locator('.cp-assistant')
    await rows.last().waitFor()
    assert.equal(await rows.count(), 80)
    assert.equal(await feed.locator('.cp-activity-log').count(), 0)
    const input = page.getByLabel('Message', { exact: true })
    await reply({ answer: 'Finished.' })
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await input.fill('Check these colors.')
    await input.press('Enter')
    await page.waitForFunction(() => !!window.studio.fixture.progress)
    const row = rows.nth(12)
    const summary = row.locator('.cp-activity-summary')
    await summary.click()
    await row.getByText('165 tokens').click()
    await summary.click()
    await summary.click()
    await row.getByText('123 input · 42 output').waitFor()
    assert.equal(await feed.locator('.cp-assistant:not([aria-label]) .cp-activity-log').count(), 1)
    await input.fill('One more thing')
    await input.clear()
    await row.getByText('123 input · 42 output').waitFor()
    const position = await row.evaluate((el) => {
      el.scrollIntoView({ block: 'center' })
      window.getSelection().selectAllChildren(el.querySelector('strong'))
      return el.closest('.cp-feed').scrollTop
    })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await page.evaluate(() => window.studio.fixture.progress('{"answer":"The colors look good'))
    await feed.getByText('The colors look good').waitFor()
    await page.evaluate(() => window.studio.fixture.resume())
    await feed.getByText('Finished.', { exact: true }).waitFor()
    assert.equal(await feed.evaluate((el) => el.scrollTop), position)
    assert.equal(await page.evaluate(() => window.getSelection().toString()), 'emphasis')
    assert.equal(await row.locator('.cp-message-tools').getAttribute('data-visible'), 'false')
    assert.equal(await rows.last().locator('.cp-message-tools').getAttribute('data-visible'), 'true')
  })
})
