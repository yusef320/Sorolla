import { withStudio } from './studio-regression.mjs'
import assert from 'node:assert/strict'
await withStudio(async ({ page }) => {
  await page.evaluate(() => {
    const state = {
      configured: true,
      automatic: true,
      phase: 'idle',
      reports: false,
      analyticsAvailable: true,
      analytics: false,
      channel: 'preview',
      version: '1.2.3',
      system: 'macOS',
    }
    let update
    window.studio.support = {
      state: async () => state,
      open: async (target) => {
        window.opened = target
      },
      subscribe: (fn) => {
        update = fn
        return () => {}
      },
      change: async (key, value) => {
        state[key] = value
        update({ ...state })
      },
      check: async () => update({ ...state, phase: 'ready' }),
      feedback: async (data) => {
        if (window.offline) throw Error('Offline')
        if (window.limited) return 'limited'
        window.sent = data
      },
    }
  })
  await page.locator('.sidebar-settings').click()
  await page.getByRole('button', { name: 'Updates & feedback' }).click()
  const pane = page.locator('.pref-body')
  const consent = pane.getByRole('switch', { name: 'Share crash and error reports' })
  await consent.waitFor()
  const analytics = pane.getByRole('switch', { name: 'Share usage analytics' })
  assert.equal(await analytics.isChecked(), false)
  await analytics.click()
  assert.equal(await analytics.isChecked(), true)
  assert.equal(await consent.isChecked(), false)
  await analytics.click()
  assert.equal(await analytics.isChecked(), false)
  assert.equal(await pane.locator('form [role="status"]').textContent(), '')
  const details = pane.getByRole('switch', { name: 'Include system details' })
  assert.equal(await pane.locator('#feedback-details').count(), 0)
  await details.click()
  await pane.getByText('Sorolla 1.2.3 · preview · macOS').waitFor()
  await details.click()
  assert.equal(await pane.locator('#feedback-details').count(), 0)
  assert.equal(await consent.isChecked(), false)
  await consent.click()
  assert.equal(await consent.isChecked(), true)
  await pane.getByRole('button', { name: 'Check now' }).click()
  await pane.getByRole('button', { name: 'Restart & update' }).waitFor()
  await consent.click()
  assert.equal(await consent.isChecked(), false)
  await pane.locator('textarea').fill('Sample feedback')
  assert.equal(await pane.getByRole('button', { name: /Save feedback|Save a copy/ }).count(), 0)
  await pane.getByLabel('Contact email').fill('invalid')
  await pane.getByRole('button', { name: 'Send feedback' }).click()
  await pane.getByText('Enter a valid email address or leave it blank.').waitFor()
  assert.equal(await page.evaluate(() => window.sent), undefined)
  await pane.getByLabel('Contact email').fill('')
  await page.evaluate(() => (window.offline = true))
  await pane.getByRole('button', { name: 'Send feedback' }).click()
  await pane.getByText(/Couldn’t send feedback/).waitFor()
  assert.equal(await pane.locator('textarea').inputValue(), 'Sample feedback')
  assert.equal(await page.evaluate(() => window.sent), undefined)
  await page.evaluate(() => {
    window.offline = false
    window.limited = true
  })
  await pane.getByRole('button', { name: 'Send feedback' }).click()
  await pane.getByText('Too many reports. Try again later.').waitFor()
  assert.equal(await pane.locator('textarea').inputValue(), 'Sample feedback')
  assert.equal(await page.evaluate(() => window.sent), undefined)
  await page.evaluate(() => (window.limited = false))
  await pane.getByRole('button', { name: 'Send feedback' }).click()
  await pane.getByText('Thanks for your feedback.').waitFor()
  assert.equal(await pane.locator('textarea').inputValue(), '')
  assert.deepEqual(await page.evaluate(() => window.sent), {
    message: 'Sample feedback',
    email: '',
    diagnostics: false,
  })
  assert.ok(await pane.evaluate((element) => element.scrollWidth <= element.clientWidth))
  await page.getByRole('button', { name: 'About Sorolla' }).click()
  await pane.getByText('Preview 1.2.3').waitFor()
  await pane.getByText(/Your work is yours/).waitFor()
  assert.equal(await pane.locator('.about-link small').count(), 0)
  for (const [label, target] of [
    ['Sorolla website', 'website'],
    ['Source code on GitHub', 'repository'],
    ['Apache 2.0 license', 'license'],
    ['Name & logo policy', 'brand'],
    ['Help & contact', 'support'],
    ['Privacy Policy', 'privacy'],
    ['Terms of Service', 'terms'],
    ['Third-party notices', 'notices'],
  ]) {
    await pane.getByRole('button', { name: new RegExp(label) }).click()
    assert.equal(await page.evaluate(() => window.opened), target)
  }
  assert.ok(await pane.evaluate((element) => element.scrollWidth <= element.clientWidth))
})
