import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import { realpathSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { openForma } from './library-fixture.mjs'

const home = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-history-')))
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
  const board = page.locator('.board[data-frame]').first()
  const slide = board.frameLocator('iframe')
  const heading = (name) => slide.getByRole('heading', { name, exact: true })
  await heading('Forma').waitFor()
  await click('Version history')
  await click('Save version')
  await page.getByLabel('Version name').fill('Opening concept')
  await click('Save')
  await page.locator('.vh-items').getByText('Opening concept').waitFor()
  await page.locator('.vh-header [title="Close"]').click()
  const [x, y] = await board.locator('iframe').evaluate((iframe) => {
    const rect = iframe.getBoundingClientRect()
    const title = iframe.contentDocument.querySelector('h1').getBoundingClientRect()
    return [
      rect.left + ((title.left + title.width * 0.15) * rect.width) / iframe.offsetWidth,
      rect.top + ((title.top + title.height * 0.5) * rect.height) / iframe.offsetHeight,
    ]
  })
  await page.mouse.dblclick(x, y)
  const edit = page.getByRole('dialog', { name: 'Edit text' })
  await edit.getByRole('textbox', { name: 'Edit text' }).fill('Forte')
  await edit.getByRole('button', { name: 'Save', exact: true }).click()
  await heading('Forte').waitFor()
  await page.mouse.click(x, y, { button: 'right' })
  await page.locator('.layer-menu [title="Version history"]').click()
  await page.locator('.vh-items').getByText('Opening concept').click()
  await click('Compare with current')
  assert(await btn('Restore element').isEnabled())
  await shot('versions')
  await click('Restore element')
  await heading('Forma').waitFor()
  await page.keyboard.press('Meta+z')
  await heading('Forte').waitFor()
  console.log('Verified named version, right-click comparison, heading restore and undo.')
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await click('Settings')
  await click('Media')
  await shot('media-settings')
  await page.keyboard.press('Escape')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(940, 660))
  await page.waitForTimeout(410)
  await click('Design menu')
  await page.locator('.top [title="Media queue"]:visible').last().click()
  await click('Video')
  const key = page.getByLabel('ElevenLabs API key')
  await key.waitFor()
  await page.getByLabel('Media prompt').fill('A record spinning in daylight')
  assert(await btn('Add to queue').isDisabled())
  const box = await key.boundingBox()
  const bounds = await page.evaluate(() => [innerWidth, innerHeight])
  assert(box && box.x >= 0 && box.x + box.width <= bounds[0] && box.y + box.height <= bounds[1])
  await shot('media-narrow')
  console.log('Verified missing-key state at', bounds, 'with submission disabled.')
} finally {
  await app.close()
  rmSync(home, { recursive: true, force: true })
}
