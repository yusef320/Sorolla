import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { openForma } from './library-fixture.mjs'

const dir = mkdtempSync(join(tmpdir(), 'sorolla-interactions-'))
const app = await _electron.launch({
  ...(process.env.DEV ? {} : { executablePath: bundle + '/Contents/MacOS/Sorolla' }),
  args: [...(process.env.DEV ? ['.'] : []), '--user-data-dir=' + dir],
  env: { ...process.env, SOROLLA_TEST_HOME: dir },
})
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  await openForma(page)
  const output = join(dir, 'Forma.zip')
  await app.evaluate(({ ipcMain, dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
    // The handoff and favorites walkthroughs use only connected catalog entries.
    // Pair their existing synthetic responses with deterministic account discovery.
    ipcMain.removeHandler('providers')
    ipcMain.handle('providers', () =>
      Object.fromEntries(
        Object.entries({
          Codex: ['gpt-6.3-astra', 'gpt-6.2-sol'],
          Claude: ['claude-sonnet-5-6', 'claude-opus-5-6'],
          Gemini: ['gemini-4-neon-medium', 'gemini-4-neon-high'],
        }).map(([provider, models]) => [
          provider,
          { available: true, status: 'Screenshot fixture', setup: '', models },
        ]),
      ),
    )
    ipcMain.removeHandler('ask')
    ipcMain.handle('ask', async (_, id, provider, prompt) => {
      const request = JSON.parse(prompt.split('\n').at(-1))
      if (request.purpose !== 'implementation-handoff' || request.facts.files.length !== 6)
        throw Error('Unexpected request in the handoff fixture')
      return [
        '# Forma — listening room presentation',
        '',
        'Build a six-slide presentation for the Florence listening room. Preserve the editorial scale and the contrast between warm paper, ink and vermilion.',
        '',
        '## Reference files',
        ...request.facts.files.map(
          (file, i) => '- ' + file.path + ' · ' + file.name + ' (' + file.width + ' × ' + file.height + ')',
        ),
        '',
        '## Layout and typography',
        'Use the measured bounds in design.json. Keep the 16:9 canvas centered and scale it uniformly. On the cover, place the title to the left of the speaker and reuse the image embedded in index.html.',
        '',
        '## Interaction and checks',
        'Let readers navigate with the arrow keys. This is a recommended interaction. Compare each page with the original at 1280 × 720, then check a smaller screen for clipped type. Verify keyboard focus and image descriptions.',
      ].join('\n')
    })
  }, output)
  const click = (name) => page.getByTitle(name, { exact: true }).filter({ visible: true }).first().click()
  const capture = async (name) => {
    await page.mouse.move(263, 80)
    await page.waitForTimeout(360)
    await page.screenshot({ path: 'screenshots/' + name + '.png', scale: 'css' })
    console.log(name)
  }
  const cover = page.locator('.board[data-frame]').first().frameLocator('iframe')
  await cover.locator('h1').waitFor()
  await page.evaluate(async () => {
    const detail = await window.studio.providers()
    window.dispatchEvent(new CustomEvent('provider-info', { detail }))
  })
  await page.waitForTimeout(800)
  await click('Export')
  await capture('export')
  await click('Prepare ZIP')
  await page
    .getByLabel('Implementation goal', { exact: false })
    .fill('Create a keyboard-friendly web presentation.')
  await page.waitForFunction(() => document.querySelector('[title="Generate prompt"]:enabled') !== null)
  await capture('handoff-start')
  await click('Generate prompt')
  await page.locator('.handoff-doc textarea').waitFor()
  await capture('handoff')
  await click('Export ZIP')
  await page
    .locator('.toast')
    .getByText('Forma.zip', { exact: false })
    .or(page.locator('.toast').filter({ hasText: 'Forma.zip' }))
    .first()
    .waitFor()
  const zip = await JSZip.loadAsync(readFileSync(output))
  const { files } = JSON.parse(await zip.file('design.json').async('string'))
  assert.equal(files.length, 6)
  assert.ok(files.every((f) => !!zip.file(f.path)))
  assert.match(await zip.file('IMPLEMENTATION.md').async('string'), /# Forma/)
  assert.match(await zip.file('index.html').async('string'), /data:image\/jpeg;base64,/)
  console.log('Verified reviewed prompt, offline image, manifest and all six ZIP entries')
  await page.locator('.toast').waitFor({ state: 'hidden' })
  const f = page.getByLabel('Favorite model', { exact: true })
  const save = async (name, provider, model, effort, fast = false, primary = false) => {
    await click('Choose model')
    await click('Save as favorite')
    await page.getByLabel('Favorite name').fill(name)
    await page.getByLabel('Favorite provider').selectOption(provider)
    const options = await f
      .locator('option')
      .evaluateAll((nodes) => nodes.map((n) => n.value).filter((x) => x && x !== 'custom'))
    const id = options.find((id) => id === model) || options[0]
    if (!id) throw Error('Missing model for ' + provider)
    await f.selectOption(id)
    if (effort) await page.getByLabel('Thinking effort').selectOption(effort)
    if (fast) await page.getByLabel('Fast mode').check()
    if (primary) await page.getByLabel('Use for new chats').check()
    if (primary) await capture('favorite-edit')
    await click('Save favorite')
  }
  await save('Studio', 'Codex', 'gpt-6.3-astra', 'high', true, true)
  await save('Editorial review', 'Claude', 'claude-opus-5-6', 'xhigh')
  await save('Visual ideas', 'Gemini', 'gemini-4-neon-medium')
  await save('Quick changes', 'Codex', 'gpt-6.3-astra', 'low')
  await click('Switch chat')
  await click('Rename chat')
  await page.getByRole('dialog').getByRole('textbox').fill('Opening sequence')
  await page.getByRole('dialog').getByRole('textbox').press('Enter')
  await click('New chat')
  await click('Choose model')
  await page.getByTitle('Use favorite · Studio').waitFor()
  await capture('favorites')
  await click('All models')
  await capture('all-models')
  await page.keyboard.press('Escape')
  const h = await cover.locator('h1').boundingBox()
  const sub = await cover.locator('h2').boundingBox()
  await page.mouse.click(h.x + h.width / 2, h.y + h.height / 2)
  await page.keyboard.down('Shift')
  await page.mouse.click(sub.x + sub.width / 2, sub.y + sub.height / 2)
  await page.keyboard.up('Shift')
  await page.getByTitle('Group layers').waitFor()
  await capture('selection')
  await click('Selection properties')
  await click('Ask about selection')
  await capture('selection-chat')
  await page.getByTitle(/^Remove selection/).click()
  await page.mouse.click(h.x + h.width / 2, h.y + h.height / 2, { button: 'right' })
  await page.locator('.layer-menu').first().waitFor()
  await capture('layers')
  await page.getByRole('menuitem', { name: 'Group', exact: true }).click()
  await page.getByTitle('Ungroup layers').waitFor()
  await click('Lock selection')
  await page.getByTitle('Unlock selection').first().waitFor()
  await capture('locked')
  await click('Unlock selection')
  await page.getByTitle('Ungroup layers').waitFor()
  console.log('Verified favorites, multi-selection, group, lock and unlock')
} finally {
  await app.close()
  rmSync(dir, { recursive: true, force: true })
}
