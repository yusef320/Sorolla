import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron } from 'playwright-core'

const fixture = `
import {createRoot} from 'react-dom/client'
import {artifact} from './src/templates'
import {CompareScreens} from './src/CompareScreens'
import {renderedViews} from './src/rendered-views'
import './src/style.css'
import './src/appearance.css'
const root=createRoot(document.getElementById('root'))
const design=artifact('prototype','Forma',390,844,'iphone')
const assets=[]
window.measure=()=>renderedViews(design)
function render(index=0) {
  const b=design.frames[index]
  root.render(<div className="body"><CompareScreens d={design} b={b} assets={assets}
    select={id=>render(design.frames.findIndex(f=>f.id===id))}
    close={()=>root.render(<p>Editor</p>)} ask={()=>window.requested=b.id} /></div>)
}
window.longPage=()=>{
  design.frames[0]={...design.frames[0],html:'<style>body{height:3000px} @media(min-width:700px){h1{color:red}}</style><h1>Revised</h1>'}
  render()
}
render()
`

async function openComparison(t) {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-compare-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow}=require('electron')
    app.whenReady().then(()=>{
      global.win=new BrowserWindow({show:false,width:1130,height:840,webPreferences:{backgroundThrottling:false,sandbox:true}})
      global.win.loadFile(__dirname+'/fixture.html')
    })
  `,
  )
  writeFileSync(
    join(dir, 'fixture.html'),
    '<!DOCTYPE html><link rel="stylesheet" href="app.css"><div id="root"></div><script src="app.js"></script>',
  )
  await build({
    stdin: { contents: fixture, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true,
    jsx: 'automatic',
    outfile: join(dir, 'app.js'),
    loader: { '.jpg': 'dataurl', '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
  })
  app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(5000)
  const screens = page.locator('[data-comparison]')
  const waitFor = async (text) =>
    page.waitForFunction((text) => {
      const frames = [...document.querySelectorAll('iframe')]
      return (
        frames.length === 3 &&
        frames.every((f) => f.contentDocument.querySelector('h1')?.textContent === text)
      )
    }, text)
  const snapshot = async (name) => {
    if (process.env.SOROLLA_COMPARE_CAPTURE)
      await page.screenshot({
        path: join(process.env.SOROLLA_COMPARE_CAPTURE, name + '.png'),
        scale: 'css',
      })
  }
  await waitFor('Listening sessions')
  return { page, app, errors, screens, waitFor, snapshot }
}

test('comparison renders one editable source at real viewport sizes with synchronized page and scroll', async (t) => {
  const { page, app, errors, screens, waitFor, snapshot } = await openComparison(t)
  const id = await screens.first().getAttribute('data-comparison')
  assert.deepEqual(
    await screens.evaluateAll((views) =>
      views.map((v) => {
        const f = v.querySelector('iframe')
        return [
          v.dataset.comparison,
          v.dataset.device,
          f.contentWindow.innerWidth,
          f.contentWindow.innerHeight,
          f.sandbox.value,
        ]
      }),
    ),
    [
      [id, 'notch', 375, 812, 'allow-same-origin'],
      [id, 'iphone', 390, 844, 'allow-same-origin'],
      [id, 'iphone', 430, 932, 'allow-same-origin'],
    ],
  )
  await snapshot('compare')
  await page.waitForFunction(() => {
    try {
      return window.measure()?.views.length === 3
    } catch {
      return false
    }
  })
  const measured = await page.evaluate(() => window.measure())
  assert.equal(measured.comparing, true)
  assert.deepEqual(
    measured.views.map((v) => [v.frame, v.w, v.h, v.device.device]),
    [
      [id, 375, 812, 'notch'],
      [id, 390, 844, 'iphone'],
      [id, 430, 932, 'iphone'],
    ],
  )
  for (const view of measured.views) assert.ok(view.layers.some((l) => l.id === 'headline'))
  await screens.first().frameLocator('iframe').getByRole('button', { name: 'View session' }).click()
  await waitFor('After hours')
  await page.getByLabel('Compare page').selectOption(id)
  await waitFor('Listening sessions')
  await page.getByTitle('Ask to review').click()
  assert.equal(await page.evaluate(() => window.requested), id)
  await page.getByLabel('Device 3', { exact: true }).selectOption('820')
  await page.waitForFunction(
    () => document.querySelector('[data-width="820"] iframe')?.contentWindow.innerWidth === 820,
  )
  await snapshot('tablet')
  await page.evaluate(() => window.longPage())
  await waitFor('Revised')
  assert.equal(
    await screens
      .last()
      .frameLocator('iframe')
      .locator('h1')
      .evaluate((el) => getComputedStyle(el).color),
    'rgb(255, 0, 0)',
  )
  await screens
    .first()
    .locator('iframe')
    .evaluate((f) => f.contentWindow.scrollTo(0, 5000))
  await page.waitForFunction(() =>
    [...document.querySelectorAll('iframe')].every((f) => {
      const el = f.contentDocument.scrollingElement
      return Math.abs(el.scrollHeight - el.scrollTop - el.clientHeight) < 2
    }),
  )
  await page.getByTitle('Sync scrolling').click()
  await screens
    .first()
    .locator('iframe')
    .evaluate((f) => f.contentWindow.scrollTo(0, 0))
  await page.waitForTimeout(100)
  assert.ok(
    await screens
      .last()
      .locator('iframe')
      .evaluate((f) => f.contentWindow.scrollY > 1000),
  )
  await page.getByTitle('Actual size').click()
  await page.waitForFunction(() => document.querySelector('iframe').getBoundingClientRect().width === 375)
  assert.equal((await screens.first().locator('iframe').boundingBox()).width, 375)
  await page.getByTitle('Fit').click()
  await page.getByLabel('Device 3', { exact: true }).selectOption('430')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(420, 730))
  await page.waitForFunction(() => innerWidth === 420)
  await page.getByLabel('Compare page').selectOption({ index: 1 })
  await waitFor('After hours')
  await snapshot('narrow')
  const last = await screens.last().boundingBox()
  assert.ok(last.x + last.width <= 420)
  assert.equal(
    await page
      .locator('.cmp-stage')
      .evaluate((el) => el.scrollHeight === el.clientHeight && el.scrollWidth === el.clientWidth),
    true,
  )
  await page.getByTitle('Back to edit').click()
  await page.getByText('Editor').waitFor()
  assert.deepEqual(errors, [])
})

test('comparison zooms through Fit, keeps the pointer anchored and leaves iframe scroll independent', async (t) => {
  const { page, app, screens, snapshot, waitFor, errors } = await openComparison(t)
  const stage = page.locator('.cmp-stage')
  const iframe = screens.last().locator('iframe')
  const scale = () => iframe.evaluate((el) => el.getBoundingClientRect().width / el.clientWidth)
  const atScale = async (value) =>
    page.waitForFunction((value) => {
      const f = document.querySelectorAll('iframe')[2]
      return Math.abs(f.getBoundingClientRect().width / f.clientWidth - value) < 0.00001
    }, value)
  const fitted = async () => {
    await page.waitForFunction(() => document.querySelector('[title="Fit"]').ariaPressed === 'true')
    assert.ok(
      await stage.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return (
          el.scrollWidth === el.clientWidth &&
          el.scrollHeight === el.clientHeight &&
          [...el.querySelectorAll('.cmp-slot')].every((slot) => {
            const s = slot.getBoundingClientRect()
            return s.left >= r.left && s.top >= r.top && s.right <= r.right && s.bottom <= r.bottom
          })
        )
      }),
    )
  }
  await page.getByLabel('Comparison layout').selectOption('responsive')
  await snapshot('responsive')
  await fitted()
  const initial = await scale()
  await page.getByTitle('Zoom out').click()
  await atScale(initial * 0.8)
  await snapshot('zoomed-out')
  assert.ok(
    await stage.evaluate((el) => el.scrollWidth === el.clientWidth && el.scrollHeight === el.clientHeight),
  )
  await page.keyboard.press('=')
  await atScale(initial)
  await page.keyboard.press('Meta+0')
  await fitted()
  const point = async () =>
    iframe.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [r.left + r.width * 0.4, r.top + r.height * 0.3]
    })
  const before = await point()
  await iframe.evaluate((el) => {
    const doc = el.contentDocument
    doc.body.dispatchEvent(
      new WheelEvent('wheel', {
        ctrlKey: true,
        deltaY: -80,
        clientX: el.clientWidth * 0.4,
        clientY: el.clientHeight * 0.3,
        bubbles: true,
        cancelable: true,
      }),
    )
  })
  await atScale(initial * Math.exp(0.64))
  const after = await point()
  assert.ok(Math.hypot(after[0] - before[0], after[1] - before[1]) < 2)
  await snapshot('zoomed-in')
  await stage.dispatchEvent('wheel', { metaKey: true, deltaY: 5, deltaMode: 1, clientX: 460, clientY: 300 })
  await atScale(initial)
  // A pinch interrupts the transition at the visible scale, even if the
  // next frame of a much larger zoom would already be queued.
  const interrupted = await page.evaluate(async () => {
    const f = document.querySelectorAll('iframe')[2]
    const before = f.getBoundingClientRect().width
    document.querySelector('[title="Actual size"]').click()
    while (f.getBoundingClientRect().width === before) await new Promise(requestAnimationFrame)
    const scale = f.getBoundingClientRect().width / f.clientWidth
    document.querySelector('.cmp-stage').dispatchEvent(
      new WheelEvent('wheel', {
        ctrlKey: true,
        deltaY: 10,
        clientX: 550,
        clientY: 310,
        cancelable: true,
      }),
    )
    return scale
  })
  assert.ok(interrupted > initial && interrupted < 1)
  await atScale(interrupted * Math.exp(-0.08))
  await page.getByTitle('Actual size').click()
  await atScale(1)
  assert.deepEqual(
    await screens.evaluateAll((screens) =>
      screens.map((screen) => screen.querySelector('iframe').getBoundingClientRect().width),
    ),
    [390, 820, 1440],
  )
  await page.getByTitle('Fit').click()
  await fitted()
  await page.getByTitle('Focus device 1').click()
  await page.getByTitle('Zoom in').click()
  await page.getByTitle('Fit').click()
  await fitted()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const instant = await page.evaluate(async () => {
    document.querySelector('[title="Actual size"]').click()
    await Promise.resolve()
    return document.querySelector('iframe').getBoundingClientRect().width
  })
  assert.equal(instant, 390)
  await page.getByTitle('Fit').click()
  await fitted()
  await page.evaluate(() => window.longPage())
  await waitFor('Revised')
  await iframe.hover()
  await page.mouse.wheel(0, 100)
  await page.waitForFunction(() =>
    [...document.querySelectorAll('iframe')].every((el) => el.contentWindow.scrollY > 0),
  )
  await atScale(initial)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(420, 730))
  await page.waitForFunction(() => innerWidth === 420)
  await snapshot('responsive-narrow')
  await fitted()
  assert.deepEqual(errors, [])
})
