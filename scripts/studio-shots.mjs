import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import { realpathSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { openForma } from './library-fixture.mjs'

const home = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-studio-')))
const missing = join(home, 'no-cli')
const app = await _electron.launch({
  executablePath: resolve(bundle, 'Contents/MacOS/Sorolla'),
  args: ['--user-data-dir=' + home],
  env: {
    HOME: home,
    TMPDIR: home,
    PATH: '/usr/bin:/bin',
    SOROLLA_CLAUDE: missing,
    SOROLLA_CODEX: missing,
    SOROLLA_GEMINI: missing,
    SOROLLA_COPILOT: missing,
    SOROLLA_OPENCODE: missing,
  },
})
try {
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), home)
  const page = await app.firstWindow()
  page.setDefaultTimeout(5000)
  await openForma(page)
  const btn = (name) => page.getByTitle(name, { exact: true }).filter({ visible: true }).first()
  const click = (name) => btn(name).click()
  const shot = async (name) => {
    await page.waitForTimeout(430)
    await page.screenshot({ path: 'screenshots/' + name + '.png', scale: 'css' })
  }

  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('providers')
    ipcMain.handle('providers', () => ({
      Codex: {
        available: true,
        models: ['gpt-6.3-astra', 'gpt-6.2-sol'],
        status: 'ChatGPT sign-in',
        setup: '',
      },
    }))
    ipcMain.removeHandler('ask')
    ipcMain.handle('ask', () => {
      throw Error('Disabled during offline checks')
    })
  })
  await page.context().setOffline(true)
  await page.reload()
  await page.locator('.board iframe').first().waitFor()
  await click('Settings')
  await click('Appearance')
  await page.getByRole('radio', { name: 'Dark', exact: true }).check()
  await shot('appearance')
  await click('Done')
  await shot('dark')
  await click('Close chat')
  await page.locator('.cp-chat').waitFor({ state: 'hidden' })
  await click('Show chat')
  await page.waitForTimeout(420)
  const getX = async () => (await btn('Toggle sidebar').boundingBox()).x
  const x = await getX()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setFullScreen(true))
  await page.waitForSelector('html[data-native-fullscreen]')
  await page.waitForTimeout(900)
  const full = await getX()
  assert(full < x - 36, 'Should release the traffic light inset')
  await shot('full-screen')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setFullScreen(false))
  await page.waitForSelector('html[data-native-fullscreen]', { state: 'detached' })
  await page.waitForTimeout(1060)
  assert.equal(await getX(), x)
  console.log('Verified native fullscreen sidebar inset', x, full, x)
  await click('Choose model')
  const popup = page.locator('.fp-popup')
  assert.doesNotMatch(await popup.innerText(), /Claude|Gemini|OpenCode|Copilot|Metered/i)
  await shot('only-codex')
  await page.keyboard.press('Escape')
  await click('Settings')
  await click('Appearance')
  await page.getByRole('radio', { name: 'Light', exact: true }).check()
  await click('Done')
  await page.getByRole('button', { name: 'slide 3', exact: true }).click()
  await click('Check alignment')
  await page.locator('.alignment-guides').first().waitFor()
  await click('Add alignment to chat')
  await page.waitForTimeout(320)
  await click('Add alignment to chat')
  await page.locator('.cp-files .cp-file-chip').first().waitFor()
  assert.equal(await page.locator('.cp-files .cp-file-chip').count(), 1)
  await shot('alignment')
  console.log('Verified connected-only selector, theme and measured alignment draft.')
} finally {
  await app.close()
  rmSync(home, { recursive: true, force: true })
}
