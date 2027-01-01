import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron } from 'playwright-core'

// Exercise the same sanitizer, viewer, native controls and offline screen
// linker as the app without touching the actual profile or entering a Space.
const fixture = `
import {createRoot} from 'react-dom/client'
import {artifact} from './src/templates'
import {modify,renderHTML,textOnly} from './src/html'
import {FrameView} from './src/Canvas'
import {Preview} from './src/Present'
import {linkScreens} from './desktop/export-renderer'
import './src/style.css'
HTMLElement.prototype.requestFullscreen=()=>Promise.reject(new Error('Windowed fixture'))
const root=createRoot(document.getElementById('root'))
window.textOnly=textOnly
window.renderHTML=renderHTML
window.inspect=(kind,w=390,h=844)=>{
 const d=artifact(kind,'Forma',w,h)
 root.render(<div style={{display:'flex',justifyContent:'center',alignItems:'center',gap:32,height:'100vh',background:'#e7e7e8'}}>
 {d.frames.map(b=><FrameView key={b.id} b={b} assets={[]}/>)}</div>)
}
window.openApp=(kind,device)=>{
 const d=artifact(kind,'Forma',device==='ipad'?820:390,device==='ipad'?1180:844,device)
 root.render(<Preview key={d.id} d={d} b={d.frames[0]} assets={[]} close={()=>root.render(null)}/>)
}
window.exportApp=async()=>{
 const d=artifact('prototype','Forma')
 const files=[]
 for(const [i,b] of d.frames.entries()){
   if(!i)modify(b,'headline',e=>e.textContent='Evenings in Florence')
   files.push(linkScreens(d.frames.length,renderHTML(b,[],false)))
 }
 return files
}
window.inspect('prototype')
`
test('Phone templates stay editable, navigate in Preview and keep native interactions offline', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-phone-'))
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
  global.win=new BrowserWindow({show:false,width:990,height:960,fullscreenable:false,webPreferences:{backgroundThrottling:false,sandbox:true}})
  global.win.loadFile(__dirname+'/fixture.html')
 })
 `,
  )
  writeFileSync(
    join(dir, 'fixture.html'),
    '<!DOCTYPE html><link rel="stylesheet" href="app.css"><style>#root iframe{flex-shrink:0}</style><div id="root"></div><script src="app.js"></script>',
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
  await page.waitForURL('**/fixture.html')
  const snap = async (name) => {
    if (process.env.SOROLLA_PHONE_CAPTURE)
      await page.screenshot({ path: join(process.env.SOROLLA_PHONE_CAPTURE, name + '.png'), scale: 'css' })
  }
  const editorial = page.frameLocator('iframe[title="Listening sessions"]')
  await editorial.getByRole('heading', { name: 'Listening sessions' }).waitFor()
  const cached = await page.evaluate(() => {
    const board = { html: '<body data-s="page"><img data-s="photo" src="&#64;asset(photo)"></body>' }
    const assets = []
    const render = () => window.renderHTML(board, assets, false)
    const missing = render()
    assets.push({ id: 'photo', data: 'data:image/png;base64,AAAA' })
    const editor = window.renderHTML(board, assets)
    const exported = render()
    assets[0].data = 'data:image/png;base64,BBBB'
    const changed = render()
    assets.pop()
    return { missing, editor, exported, changed, removed: render() }
  })
  assert.match(cached.editor, /caret-color:transparent/)
  assert.doesNotMatch(cached.exported, /caret-color:transparent/)
  assert.match(cached.exported, /base64,AAAA/)
  assert.match(cached.changed, /base64,BBBB/)
  assert.equal(cached.missing, cached.removed)
  await snap('pair')
  for (const [kind, w, h] of [
    ['prototype', 390, 844],
    ['mockup', 390, 844],
    ['mockup', 360, 800],
    ['prototype', 320, 640],
    ['mockup', 820, 1180],
  ]) {
    await page.evaluate(([k, w, h]) => window.inspect(k, w, h), [kind, w, h])
    await page.waitForFunction(
      (width) =>
        [...document.querySelectorAll('iframe')].every(
          (f) =>
            f.width === String(width) &&
            f.contentDocument.querySelector('h1') &&
            [...f.contentDocument.images].every((i) => i.complete && i.naturalWidth),
        ),
      w,
    )
    const screens = await page.evaluate(() =>
      [...document.querySelectorAll('iframe')].map((f) => {
        const d = f.contentDocument
        return {
          buttons: d.querySelectorAll('button').length,
          target: d.querySelector('button').dataset.go,
          editable:
            !!d.querySelector('h1[data-s="headline"]') &&
            [...d.body.querySelectorAll('*')].every(
              (node) =>
                ![...node.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) ||
                (node.hasAttribute('data-s') && window.textOnly(node)),
            ),

          width: d.documentElement.scrollWidth,
          height: d.documentElement.scrollHeight,
          actions: d.querySelector('.action').getBoundingClientRect().bottom,
        }
      }),
    )
    assert.equal(screens.length, 2)
    for (const [i, s] of screens.entries()) {
      assert.equal(s.buttons, 1)
      assert.equal(s.target, String(2 - i))
      assert.ok(s.editable)
      assert.ok(s.width <= w, JSON.stringify(s))
      if (h === 844 || h === 1180) assert.ok(s.height <= h, JSON.stringify(s))
      assert.ok(s.actions <= h, JSON.stringify(s))
    }
  }
  for (const kind of ['prototype', 'mockup']) {
    await page.evaluate((k) => window.openApp(k), kind)
    const view = page.locator('.preview').frameLocator('iframe')
    await view.getByRole('heading', { name: 'Listening sessions' }).waitFor()
    assert.equal(await page.locator('.preview .sd-device').count(), kind === 'mockup' ? 1 : 0)
    await snap(kind)
    await view.getByText('Before the bells', { exact: true }).click()
    await view.getByText(/a rooftop above the Arno/).waitFor()
    await view.getByRole('button', { name: 'View session' }).click()
    await view.getByRole('heading', { name: 'After hours' }).waitFor()
    await snap(kind + '-detail')
    const ticket = view.getByRole('checkbox', { name: 'Show ticket' })
    await view.getByText('Show ticket', { exact: true }).click()
    assert.equal(await ticket.isChecked(), true)
    await view.getByRole('img', { name: 'Sample entry barcode' }).waitFor()
    await snap(kind + '-pass')
    await ticket.press('Space')
    assert.equal(await ticket.isChecked(), false)
    await view.getByRole('button', { name: 'All sessions' }).click()
    await view.getByRole('heading', { name: 'Listening sessions' }).waitFor()
  }
  for (const device of ['ipad', 'notch', 'none']) {
    await page.evaluate((device) => window.openApp('mockup', device), device)
    const preview = page.locator('.preview')
    const view = preview.frameLocator('iframe')
    await view.getByRole('heading', { name: 'Listening sessions' }).waitFor()
    await page.waitForFunction(
      () => document.querySelector('.preview iframe').contentDocument.images[0]?.naturalWidth,
    )
    await snap(device)
    await view.getByRole('button', { name: 'View session' }).click()
    await view.getByRole('heading', { name: 'After hours' }).waitFor()
  }
  const files = await page.evaluate(() => window.exportApp())
  for (const [i, html] of files.entries()) {
    assert.doesNotMatch(html, /<script\b|@asset\(/)
    writeFileSync(join(dir, i ? 'screen-2.html' : 'index.html'), html)
  }
  await page.goto('file://' + join(dir, 'index.html'))
  await page.getByRole('heading', { name: 'Evenings in Florence' }).waitFor()
  await page.getByRole('button', { name: 'View session' }).click()
  await page.waitForURL('**/screen-2.html')
  await page.getByText('Show ticket', { exact: true }).click()
  await page.getByRole('img', { name: 'Sample entry barcode' }).waitFor()
  await page.getByRole('button', { name: 'All sessions' }).click()
  await page.waitForURL('**/index.html')
  assert.deepEqual(errors, [])
})
