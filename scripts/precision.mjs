import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

// Intentionally stagger the middle panel 4 px right and down in the imported design.
const fixture = `<!doctype html><html><head><style>
* { box-sizing:border-box }
body{margin:0;color:#282725;background:#f8f6f0;font:500 24px "Helvetica Neue",sans-serif}
header,footer{display:flex;justify-content:space-between;margin:55px 132px;padding-bottom:24px;border-bottom:1px solid #bcbab3}
header span:first-child{font-weight:bold;letter-spacing:-.03em} header span:last-child{font-size:20px}
h1{font-size:80px;letter-spacing:-.038em;font-weight:470;margin:50px 132px 0}
article{position:absolute;top:306px;width:360px;height:370px;background:#d6d4bb;overflow:hidden;padding:32px;font-size:33px;letter-spacing:-.02em}
article:before,article:after{position:absolute;display:block;content:'';border-radius:50%}
article[data-s=base]{left:132px;background:#e6c6a9}
article[data-s=base]:after{background:repeating-radial-gradient(circle,#995e40 1px,#995e40 6px,#b17e59 7px,#b17e59 9px);width:420px;height:420px;left:-32px;top:110px}
article[data-s=middle]{left:544px;top:310px;background:#fd6232;color:#151414}
article[data-s=middle]:before{background:#1e1c1c;width:410px;height:410px;left:-25px;top:110px;box-shadow:inset 0 0 0 22px #2b2926,inset 0 0 0 28px #151515}
article[data-s=middle]:after{background:radial-gradient(circle at 30% 26%,#53504e,#141312 65%);width:138px;height:138px;left:111px;top:246px}
article[data-s=end]{left:948px;background:#426658;color:#fff}
article[data-s=end]:after{border-radius:3px;background:repeating-linear-gradient(90deg,#d4ddc3 0px,#d4ddc3 5px,transparent 6px,transparent 11px);transform:rotate(15deg);width:490px;height:410px;left:-38px;top:145px}
footer{position:absolute;bottom:22px;left:0;right:0;border-bottom:0;border-top:1px solid #bcbab3;padding:24px 0 0;font-size:20px}
</style></head>
<body><header><span>Forma</span><span>Material studies &nbsp; / &nbsp; 03</span></header>
<h1>The anatomy of sound</h1>
<article data-s="base">Walnut</article><article data-s="middle">Driver</article><article data-s="end">Cloth</article>
<footer><span>Reference series</span><span>Studio notes &nbsp; · &nbsp; Firenze</span></footer></body></html>`
const dir = mkdtempSync(join(tmpdir(), 'sorolla-align-'))
const design = join(dir, 'Materials.html')
writeFileSync(design, fixture)
const app = await _electron.launch({
  ...(process.env.DEV ? {} : { executablePath: bundle + '/Contents/MacOS/Sorolla' }),
  args: [...(process.env.DEV ? ['.'] : []), '--user-data-dir=' + dir],
  env: { ...process.env, SOROLLA_TEST_HOME: dir },
})
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(5000)
  await app.evaluate(({ ipcMain, dialog }, path) => {
    ipcMain.removeHandler('ask')
    ipcMain.handle('ask', async () => {
      throw Error('Network requests disabled')
    })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, design)
  const click = (name) => page.getByTitle(name, { exact: true }).filter({ visible: true }).first().click()
  const capture = async (name) => {
    await page.waitForTimeout(330)
    await page.screenshot({ path: 'screenshots/' + name + '.png', scale: 'css' })
    console.log(name)
  }
  await click('Import design')
  await click('Choose file')
  const board = page.locator('.board')
  const middle = board.frameLocator('iframe').locator('[data-s=middle]')
  await middle.waitFor()
  await click('Close chat')
  await click('Toggle sidebar')
  await page.waitForTimeout(300)
  await page.locator('.toast').waitFor({ state: 'hidden', timeout: 6000 })
  const b = await middle.boundingBox()
  const x = b.x + b.width * 0.5,
    y = b.y + b.height * 0.5
  await page.mouse.click(x, y)
  await click('Check spacing')
  await page.locator('.spacing-review').waitFor()
  await page.mouse.move(160, 110)
  await capture('spacing')
  await click('Close spacing review')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 4, y - 4, { steps: 4 })
  await page.locator('[data-guide=equal]').first().waitFor({ state: 'attached' })
  await capture('guides')
  await page.mouse.up()
  await page.waitForTimeout(180)
  assert.deepEqual(
    await middle.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [r.x, r.y]
    }),
    [540, 306],
  )
  if (!process.env.GUIDES_ONLY) {
    await page.mouse.click(100, 300)
    if (!(await page.locator('.toolbar [data-tool=shape]').count())) await click('Insert')
    await click('Shape')
    await capture('shapes')
    await page.keyboard.press('Escape')
    await click('Text')
    await capture('text')
    await page.keyboard.press('Escape')
    await click('Place comment')
    await capture('place-comment')
  }
} finally {
  await app.close()
  rmSync(dir, { recursive: true, force: true })
}
