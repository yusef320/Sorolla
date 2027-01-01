import assert from 'node:assert/strict'
import { withStudio } from './studio-regression.mjs'

// Real renderer, offline fixtures. Timings are diagnostic. Only work counts
// and observable interactions are asserted so slow CI machines can run this.
await withStudio(async ({ page, reply, click }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return
    window.keyChecks = 0
    window.studio.elevenKeySource = async () => {
      window.keyChecks++
      return 'saved'
    }
  })
  await page.evaluate(() => {
    const state = JSON.parse(sessionStorage.studio)
    const w = state.projects[0].workspaces[0]
    const c = w.chats.find((c) => c.id === w.thread)
    c.messages = Array.from({ length: 200 }, (_, i) =>
      i % 2 === 0
        ? { role: 'user', text: 'Review concept ' + i }
        : {
            role: 'assistant',
            text: 'Try **warmer light** and bolder headings for concept ' + i,
            media: i % 8 === 1 ? { kind: 'speech', prompt: 'Read concept ' + i } : undefined,
          },
    )
    sessionStorage.studio = JSON.stringify(state)
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.reload()
  await page.locator('.cp-media-card').last().waitFor({ state: 'attached' })
  await page.evaluate(() => document.fonts.ready)
  const panels = await page.evaluate(async () => {
    const samples = []
    let dropped = 0
    for (let i = 0; i < 8; i++) {
      const wasOpen = !!document.querySelector('#sidebar')
      const start = performance.now()
      document.querySelector('button[title="Toggle sidebar"]').click()
      if (!window.dispatchEvent(new PointerEvent('pointerdown', { cancelable: true }))) dropped++
      await new Promise((resolve, reject) => {
        function check() {
          if (!!document.querySelector('#sidebar') !== wasOpen) return resolve()
          if (performance.now() - start > 1000) return reject(new Error('Sidebar did not toggle'))
          requestAnimationFrame(check)
        }
        requestAnimationFrame(check)
      })
      samples.push(performance.now() - start)
      await document.activeViewTransition?.finished
    }
    return {
      dropped,
      keyChecks: window.keyChecks,
      cards: document.querySelectorAll('.cp-media-card').length,
      medianMs: samples.sort((a, b) => a - b)[4],
    }
  })
  await reply({ answer: 'Final answer.' })
  await page.evaluate(() => (window.studio.fixture.pause = true))
  const message = page.getByLabel('Message', { exact: true })
  await message.fill('Continue')
  await click('Send', page.locator('.cp-chat'))
  await page.waitForFunction(() => window.studio.fixture.resume)
  const ticks = await page.evaluate(async () => {
    let count = 0
    const tick = () => count++
    window.addEventListener('turn', tick)
    for (let i = 0; i < 200; i++) window.studio.fixture.progress('{"answer":"Working ' + i)
    await new Promise((done) => requestAnimationFrame(done))
    window.removeEventListener('turn', tick)
    window.studio.fixture.resume()
    return count
  })
  await page.getByText('Final answer.', { exact: true }).waitFor()
  console.log({ ...panels, ticks })
  assert.equal(panels.cards, 25)
  assert.equal(panels.dropped, 0)
  assert.equal(panels.keyChecks, 1)
  assert.equal(ticks, 1)
})
