import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

test('Limits remember drag and keyboard order and retain readings after a refresh fails', async () => {
  await withStudio(async ({ page, click }) => {
    await page.evaluate(() => {
      localStorage.setItem('sorolla.limit-order', JSON.stringify(['Gemini', 'Unknown', 'Gemini', 'Claude']))
    })
    await page.reload()
    const install = () =>
      page.evaluate(() => {
        window.studio.providers = async () =>
          Object.fromEntries(
            ['Codex', 'Claude', 'Gemini'].map((name, i) => [
              name,
              {
                available: true,
                models: [],
                quota: [{ label: 'Weekly', remaining: [0.02, 75, 99.95][i] }],
              },
            ]),
          )
      })
    await install()
    await click('AI limits')
    await click('Refresh limits')
    const pins = page.locator('.usage-pinned')
    await page.getByText('<0.1% left').waitFor()
    assert.deepEqual(await pins.allTextContents(), ['>99.9%', '75%'])
    await page.keyboard.press('Escape')
    await click('Toggle sidebar')
    await click('Toggle sidebar')
    assert.deepEqual(await pins.allTextContents(), ['>99.9%', '75%'])
    await click('AI limits')
    const rows = page.locator('.usage-name')
    await rows.last().dragTo(rows.first())
    assert.deepEqual(await pins.allTextContents(), ['<0.1%', '>99.9%'])
    await page.getByTitle('Move Codex down').press('Enter')
    assert.deepEqual(await pins.allTextContents(), ['>99.9%', '<0.1%'])
    await page.reload()
    await install()
    await click('AI limits')
    await click('Refresh limits')
    await page.getByText('<0.1% left').waitFor()
    assert.deepEqual(await pins.allTextContents(), ['>99.9%', '<0.1%'])
    await page.evaluate(() => {
      window.studio.providers = async () => {
        throw Error('Offline')
      }
    })
    await click('Refresh limits')
    await page.getByText(/Refresh failed/).waitFor()
    assert.deepEqual(await pins.allTextContents(), ['>99.9%', '<0.1%'])
    await click('Reset limit order')
    assert.deepEqual(await pins.allTextContents(), ['<0.1%', '75%'])
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.usage-trigger').evaluate((el) => el === document.activeElement), true)
  })
})

test('Sidebar limits update automatically, pause offscreen and catch up once on return', async () => {
  await withStudio(
    async ({ page }) => {
      await page.clock.pauseAt(new Date(Date.now() + 2000))
      await page.evaluate(() => {
        const reading = (remaining) => ({
          Codex: { available: true, quota: [{ label: 'Weekly', remaining }] },
          Claude: { available: false },
        })
        window.probes = []
        window.studio.providers = async (_, names) => {
          window.probes.push(names)
          if (window.probes.length === 2) throw Error('Offline')
          return reading(80 - window.probes.length)
        }
        window.dispatchEvent(new CustomEvent('provider-info', { detail: reading(80) }))
      })
      const limits = page.getByRole('button', { name: 'AI limits' })
      const tick = (ms) => page.clock.fastForward(ms)
      const calls = () => page.evaluate(() => window.probes)
      const hidden = (value) =>
        page.evaluate((hidden) => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
          document.dispatchEvent(new Event('visibilitychange'))
        }, value)
      await tick(119999)
      assert.deepEqual(await calls(), [])
      await tick(1)
      assert.deepEqual(await calls(), [['Codex']])
      assert.match(await limits.textContent(), /79%/)
      await hidden(true)
      await tick(600000)
      assert.equal((await calls()).length, 1)
      await hidden(false)
      assert.equal((await calls()).length, 2)
      assert.match(await limits.textContent(), /79%/)
      assert.equal(await page.getByTitle('Check provider setup').count(), 0)
      await tick(120000)
      assert.equal((await calls()).length, 3)
      assert.match(await limits.textContent(), /77%/)
      await limits.dispatchEvent('click')
      await page.evaluate(() => {
        window.studio.providers = async (_, names) => {
          window.probes.push(names)
          throw Error('Offline')
        }
      })
      await page.getByRole('button', { name: 'Refresh limits' }).dispatchEvent('click')
      await page.getByText(/Refresh failed/).waitFor()
      assert.match(await limits.textContent(), /77%/)
      assert.deepEqual((await calls()).at(-1), ['Codex', 'Claude', 'Gemini'])
      assert.equal(await page.getByTitle('Check provider setup').count(), 0)
    },
    { clock: true },
  )
})

test('A failed refresh preserves the reset check and a late reply cannot replace a new account', async () => {
  await withStudio(
    async ({ page }) => {
      await page.clock.pauseAt(new Date(Date.now() + 2000))
      await page.evaluate(() => {
        const account = (activeProfile, remaining, resetAt) => ({
          Codex: { available: true, activeProfile, quota: [{ label: 'Weekly', remaining, resetAt }] },
        })
        const update = (detail) => window.dispatchEvent(new CustomEvent('provider-info', { detail }))
        window.probes = 0
        window.studio.providers = async () => {
          if (++window.probes === 1) throw Error('Offline')
          return new Promise((resolve) => {
            window.switchAccount = () => {
              update(account('new', 99))
              resolve(account('old', 30))
            }
          })
        }
        update(account('old', 20, Date.now() + 5000))
      })
      await page.getByRole('button', { name: 'AI limits' }).dispatchEvent('click')
      await page.getByRole('button', { name: 'Refresh limits' }).dispatchEvent('click')
      await page.getByText(/Refresh failed/).waitFor()
      await page.clock.fastForward(5000)
      assert.equal(await page.evaluate(() => window.probes), 2)
      await page.clock.fastForward(240000)
      assert.equal(await page.evaluate(() => window.probes), 2)
      await page.evaluate(() => window.switchAccount())
      assert.match(await page.getByRole('button', { name: 'AI limits' }).textContent(), /99%/)
    },
    { clock: true },
  )
})
