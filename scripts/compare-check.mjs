// Exercise the packaged UI with only our synthetic fixtures, offline.
import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { addDesign, openForma } from './library-fixture.mjs'
const home = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-test-comparison-')))
const missing = join(home, 'no-cli')
const app = await _electron.launch({
  executablePath: resolve(bundle, 'Contents/MacOS/Sorolla'),
  args: ['--user-data-dir=' + home, '--disable-background-networking'],
  env: {
    HOME: home,
    TMPDIR: home,
    PATH: '/usr/bin:/bin',
    SOROLLA_CLAUDE: missing,
    SOROLLA_CODEX: missing,
    SOROLLA_GEMINI: missing,
    SOROLLA_OPENCODE: missing,
    SOROLLA_COPILOT: missing,
  },
})
let page
try {
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), home)
  await app.evaluate(({ ipcMain }) => {
    for (const method of ['providers', 'ask']) ipcMain.removeHandler(method)
    ipcMain.handle('providers', () => ({
      Codex: { available: true, status: 'Test fixture', models: ['gpt-6.3-astra'], setup: '' },
    }))
    globalThis.turns = []
    ipcMain.handle('ask', (_, id, provider, prompt) => {
      const c = JSON.parse(prompt.split('\n').at(-1))
      const screens = c.renderedViews
      const frame = c.designs.find((d) => d.id === c.active).frames[0]
      if (
        !frame.html.includes('Listening sessions') ||
        !screens ||
        prompt.includes('PRIVATE-FIELD') ||
        prompt.includes('data:image/')
      )
        throw Error('Unexpected screen source')
      globalThis.turns.push({ screens, source: frame.id })
      if (!screens.comparing) return JSON.stringify({ answer: 'The canvas uses the original phone width.' })
      const html = frame.html
        .replace('Listening sessions</h1>', 'Sound sessions</h1>')
        .replace('</head>', '<style>@media(max-width:380px){h1{font-size:30px}}</style></head>')
      return JSON.stringify({
        title: 'Responsive session titles',
        answer: 'I shortened the title and set it to 30 px on the smallest phone.',
        edits: [{ frame: frame.id, html }],
      })
    })
  })
  const turns = () => app.evaluate(() => globalThis.turns)
  const resize = (w, h) =>
    app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h), [w, h])
  page = await app.firstWindow()
  await page.context().setOffline(true)
  page.setDefaultTimeout(9000)
  await page.reload()
  const click = async (name, root = page) =>
    root.getByTitle(name, { exact: true }).filter({ visible: true }).first().click()
  const shot = async (n) => {
    await page.waitForTimeout(540)
    await page.screenshot({ path: 'screenshots/' + n + '.png', scale: 'css' })
  }
  await resize(1500, 948)
  await openForma(page)
  await addDesign(page, 'mockup', 'Sessions')
  await shot('compare-editor')
  await resize(960, 675)
  await shot('compare-editor-narrow')
  const bounds = await page.getByTitle('Compare sizes', { exact: true }).evaluate((el) => {
    const stage = el.closest('main').getBoundingClientRect()
    const area = el.getBoundingClientRect()
    return area.left >= stage.left && area.right <= stage.right
  })
  assert(bounds)
  await click('Compare sizes')
  await resize(1500, 948)
  const ready = async (name) =>
    page.waitForFunction((name) => {
      const nodes = [...document.querySelectorAll('[data-comparison] iframe')]
      return (
        nodes.length === 3 &&
        nodes.every((n) => n.contentDocument?.querySelector('h1')?.textContent === name)
      )
    }, name)
  await ready('Listening sessions')
  await shot('compare')
  const metrics = () =>
    page.locator('[data-comparison] iframe').evaluateAll((nodes) =>
      nodes.map((el) => {
        const t = el.contentDocument.querySelector('h1')
        const r = t.getBoundingClientRect()
        return {
          w: el.contentWindow.innerWidth,
          h: el.contentWindow.innerHeight,
          fontPx: parseFloat(el.contentWindow.getComputedStyle(t).fontSize),
          box: [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10),
        }
      }),
    )
  const initial = await metrics()
  assert.deepEqual(
    initial.map((v) => v.w),
    [375, 390, 430],
  )
  await page.getByLabel('Device 3').selectOption('820')
  await page.waitForFunction(
    () => document.querySelectorAll('[data-comparison] iframe')[2].contentWindow.innerWidth === 820,
  )
  await shot('compare-tablet')
  await page.getByLabel('Device 3').selectOption('430')
  await resize(960, 675)
  await shot('compare-narrow')
  await resize(1500, 948)
  await page.waitForTimeout(540)
  await page
    .locator('[data-comparison] iframe')
    .first()
    .evaluate((el) => {
      const f = el.contentDocument.createElement('input')
      f.value = 'PRIVATE-FIELD'
      f.type = 'hidden'
      el.contentDocument.body.append(f)
    })
  await click('Ask to review')
  await click('Ask to review')
  const composer = page.getByLabel('Message', { exact: true })
  const draft = await composer.inputValue()
  for (const size of initial) assert(draft.includes(size.w + ' × ' + size.h))
  assert.equal(draft.split('Review “').length, 2)
  assert.equal((await turns()).length, 0)
  await click('Send', page.locator('.cp-chat'))
  await page.getByTitle('Undo changes', { exact: true }).waitFor()
  const [context] = await turns()
  assert(context.screens.comparing)
  assert.equal(context.screens.views.length, 3)
  for (const [i, v] of context.screens.views.entries()) {
    assert.equal(v.frame, context.source)
    assert.equal(v.w, initial[i].w)
    assert.equal(v.h, initial[i].h)
    const headline = v.layers.find((l) => l.id === 'headline')
    assert.deepEqual(headline.box, initial[i].box)
    assert.equal(headline.fontPx, Math.round(initial[i].fontPx * 10) / 10)
    assert(v.device.safe.top > 0 && v.device.cutoutW > 0)
    assert(headline.lines >= 1)
  }
  await ready('Sound sessions')
  await shot('compare-context')
  const revised = await metrics()
  assert.equal(revised[0].fontPx, 30)
  assert.equal(revised[1].fontPx, initial[1].fontPx)
  await click('Undo', page.locator('.tabs'))
  await ready('Listening sessions')
  await click('Redo', page.locator('.tabs'))
  await ready('Sound sessions')
  await click('Back to edit')
  await page
    .locator('.canvas .board iframe')
    .first()
    .contentFrame()
    .getByText('Sound sessions', { exact: true })
    .waitFor()
  await click('Undo', page.locator('.tabs'))
  await page
    .locator('.canvas .board iframe')
    .first()
    .contentFrame()
    .getByText('Listening sessions', { exact: true })
    .waitFor()
  await composer.fill('Check the original width.')
  await click('Send', page.locator('.cp-chat'))
  await page.getByText('The canvas uses the original phone width.').waitFor()
  const [, normal] = await turns()
  assert(!normal.screens.comparing)
  assert.equal(normal.screens.views.find((v) => v.frame === context.source).w, 390)
  await click('Redo', page.locator('.tabs'))
  await page
    .locator('.canvas .board iframe')
    .first()
    .contentFrame()
    .getByText('Sound sessions', { exact: true })
    .waitFor()
  await page.waitForTimeout(700)
  await page.reload()
  await click('Compare sizes')
  await ready('Sound sessions')
  assert.equal((await metrics())[0].fontPx, 30)
  await page.keyboard.press('Escape')
  await page.locator('.canvas').waitFor()
  console.log(
    'Packaged mockup passed. One source at 375, 390 and 430 px, tablet switch, narrow fit, matching measured layouts, safe areas, unsent review, form privacy, responsive CSS proposal, apply, undo, redo, normal canvas context, reload and Escape. Offline provider fixture.',
  )
} catch (error) {
  if (page) await page.screenshot({ path: '/tmp/sor-compare-error.png' })
  throw error
} finally {
  await app.close()
  rmSync(home, { recursive: true, force: true })
}
