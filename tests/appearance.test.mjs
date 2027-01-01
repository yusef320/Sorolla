import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { fixtures } from '../scripts/library-fixture.mjs'

test('Editor appearance and native window insets', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-appearance-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const main = join(dir, 'main.cjs')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow} = require('electron')
    app.whenReady().then(()=>{
      global.win=new BrowserWindow({show:false,width:1290,height:840,webPreferences:{sandbox:true,backgroundThrottling:false}})
      win.loadFile(__dirname+'/test.html')
    })
  `,
  )
  writeFileSync(
    join(dir, 'test.html'),
    `<!DOCTYPE html><link rel="stylesheet" href="app.css">
    <div id="root"></div>
    <script src="fixtures.js"></script>
    <script>
      window.studio={
        load:async()=>JSON.stringify(window.fixtures.forma()),save:async()=>{},providers:async()=>({}),hasElevenKey:async()=>false,
        onMediaTicket(){},onActivity(){},onProgress(){},onAction(){},onDictation(){return ()=>{}},
        mcp:{list:async()=>[]},
        onFullscreen(cb){ window.transitionWindow=cb; return ()=>delete window.transitionWindow },
        fullscreen(){ return new Promise(resolve=>{ window.initialWindow=resolve }) }
      }
    </script><script src="app.js"></script>`,
  )
  writeFileSync(join(dir, 'fixtures.js'), await fixtures())
  await build({
    entryPoints: ['src/index.tsx'],
    bundle: true,
    outfile: join(dir, 'app.js'),
    target: 'chrome138',
    loader: { '.jpg': 'dataurl', '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
  })
  const app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  t.after(() => app.close())
  const page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  const title = (name) => page.getByTitle(name, { exact: true })
  const theme = (mode) => page.locator('html[data-theme="' + mode + '"]').waitFor()
  const appearance = async () => {
    await page.locator('.sidebar').getByTitle('Settings', { exact: true }).click()
    await page
      .locator('.preferences-sheet')
      .getByRole('button', { name: 'Appearance', exact: true })
      .click()
  }
  const choose = async (mode) => {
    await page.getByRole('radio', { name: mode, exact: true }).click()
    assert.ok(await page.getByRole('radio', { name: mode, exact: true }).isChecked())
  }
  const surface = (selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor)
  const paper = page.locator('.paper iframe').first()
  const artwork = () =>
    paper.evaluate((iframe) => {
      const doc = iframe.contentDocument
      const style = (el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]
      return [
        getComputedStyle(iframe).colorScheme,
        style(doc.body),
        style(doc.querySelector('[data-s]')),
        doc.body.innerText,
      ]
    })
  await page.waitForFunction(
    () => document.querySelector('.paper iframe')?.contentDocument?.querySelector('[data-s]') != null,
  )
  await t.test(
    'System follows macOS, explicit choices survive reload, and the deck keeps its colors',
    async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      await theme('light')
      const controls = ['.sidebar', '.cp-chat', '.rail', 'main', '.toolbar.palette']
      const checkComposer = async () => {
        await page.locator('.cp-box textarea').focus()
        assert.equal(
          await page.locator('.cp-composer').evaluate((el) => getComputedStyle(el, '::before').content),
          'none',
        )
        assert.equal(await surface('.cp-box'), 'rgba(0, 0, 0, 0)')
        assert.equal(await page.locator('.cp-box').evaluate((el) => getComputedStyle(el).boxShadow), 'none')
        assert.equal(
          await page.locator('.cp-composer').evaluate((el) => getComputedStyle(el).borderTopWidth),
          '1px',
        )
      }
      await checkComposer()
      const light = await Promise.all(controls.map(surface))
      const original = await artwork()
      await page.emulateMedia({ colorScheme: 'dark' })
      await theme('dark')
      await checkComposer()
      for (const [index, name] of controls.entries()) {
        const color = await surface(name)
        assert.notEqual(color, light[index], name)
        assert.ok(Number(color.match(/\d+/)[0]) < 100, name)
      }
      assert.deepEqual(await artwork(), original)
      await appearance()
      assert.ok(await page.getByRole('radio', { name: 'System', exact: true }).isChecked())
      const darkSheet = await surface('.preferences-sheet')
      await choose('Light')
      await theme('light')
      assert.notEqual(await surface('.preferences-sheet'), darkSheet)
      await choose('Dark')
      const sheet = page.locator('.preferences-sheet')
      const size = sheet.getByLabel('Chat text size')
      const width = sheet.getByLabel('Chat width')
      await size.press('ArrowRight')
      await width.press('End')
      const preview = sheet.locator('.pref-preview')
      assert.equal(await preview.evaluate((el) => getComputedStyle(el).fontSize), '15px')
      assert.equal((await preview.boundingBox()).width, 520)
      await title('Restore defaults for this section').click()
      assert.equal(await size.inputValue(), '14')
      assert.equal(await width.inputValue(), '350')
      assert.ok(await sheet.getByRole('radio', { name: 'System' }).isChecked())
      await title('Undo reset').click()
      assert.equal(await width.inputValue(), '520')
      assert.equal(await size.inputValue(), '15')
      await page.emulateMedia({ colorScheme: 'light' })
      await theme('dark')
      await page.reload()
      await theme('dark')
      await appearance()
      assert.ok(await page.getByRole('radio', { name: 'Dark', exact: true }).isChecked())
      await title('Restore defaults for this section').click()
      await theme('light')
      await title('Done').click()
      await page.emulateMedia({ colorScheme: 'dark' })
      await theme('dark')
      await title('Design menu').click()
      await title('Design system').click()
      assert.equal(await surface('[role="dialog"][aria-label="Design system"]'), darkSheet)
      await page.keyboard.press('Escape')
    },
  )
  await t.test(
    'A live fullscreen event supersedes a stale initial reply, including when panels collapse',
    async () => {
      await page.reload()
      const toggle = title('Toggle sidebar')
      const at = async (x) => {
        await page.waitForFunction(
          (x) => document.querySelector('.navigator button')?.getBoundingClientRect().x === x,
          x,
        )
      }
      const expanded = (await toggle.boundingBox()).x
      assert.ok(expanded > 78, 'expanded controls align to the trailing edge')
      await page.evaluate(() => {
        window.transitionWindow(true)
        window.initialWindow(false)
      })
      await at(12)
      await toggle.click()
      await at(12)
      const chat = title('Switch chat')
      const box = await toggle.boundingBox()
      assert.ok((await chat.boundingBox()).x >= box.x + box.width)
      await chat.click()
      assert.ok((await page.locator('.cp-chat > header .popover').boundingBox()).x >= 0)
      await chat.click()
      await title('Close chat').click()
      await at(12)
      assert.ok((await title('Show chat').boundingBox()).x >= box.x + box.width)
      await page.evaluate(() => window.transitionWindow(false))
      await at(78 + 14) // Native window controls plus the collapsed navigation gap.
      await title('Show chat').click()
      await toggle.click()
      await page.locator('.sidebar').waitFor()
      await at(expanded)
    },
  )
  await t.test('Reduced motion applies the initial fullscreen inset and exit immediately', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    await page.locator('.sidebar').waitFor()
    const expanded = (await title('Toggle sidebar').boundingBox()).x
    assert.deepEqual(
      await page.evaluate(async () => {
        const left = () => document.querySelector('.navigator button').getBoundingClientRect().x
        window.initialWindow(true)
        await Promise.resolve()
        const initial = left()
        window.transitionWindow(false)
        return [initial, left()]
      }),
      [12, expanded],
    )
  })
  assert.deepEqual(errors, [])
})
