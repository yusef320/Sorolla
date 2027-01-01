import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { _electron } from 'playwright-core'
import JSZip from 'jszip'
import { addDesign, openForma } from '../scripts/library-fixture.mjs'

const editor = `
const {app,ipcMain,dialog} = require('electron')
app.on('browser-window-created',(_,win)=>{
  win.webContents.setBackgroundThrottling(false)
  win.hide()
})
const handle=ipcMain.handle.bind(ipcMain)
ipcMain.handle=(name,fn)=>{
  if(name==='providers')return handle(name,()=>({}))
  if(name==='key'||name==='ask')return handle(name,()=>{throw Error('Providers disabled for this test')})
  return handle(name,fn)
}
dialog.showSaveDialog=async (_,options)=>{
  const ext=options.filters[0].extensions[0]
  if(!['html','zip'].includes(ext))throw Error('Unexpected export format')
  return {canceled:false,filePath:require('node:path').join(process.env.OUT,'Florence.'+ext)}
}
require(process.env.ENTRY)
`

// A separate Electron process has no editor preload or profile. Deny every
// request other than the exported HTML files themselves and embedded data.
const offlineViewer = `
const {app,BrowserWindow,session}=require('electron')
const allowed=new Set(JSON.parse(process.env.FILES))
globalThis.blocked=[]
app.whenReady().then(()=>{
  const s=session.defaultSession
  s.setPermissionRequestHandler((_,__,cb)=>cb(false))
  s.webRequest.onBeforeRequest((req,cb)=>{
    const cancel=req.url!=='about:blank'&&!req.url.startsWith('data:')&&!allowed.has(req.url)
    if(cancel)globalThis.blocked.push(req.url.slice(0,200))
    cb({cancel})
  })
  const win=globalThis.viewer=new BrowserWindow({show:false,width:1440,height:940,
    webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}})
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.loadURL('about:blank')
})
`

async function launch(profile, source, env) {
  mkdirSync(profile)
  const bootstrap = join(profile, 'main.cjs')
  writeFileSync(bootstrap, source)
  return _electron.launch({
    args: [bootstrap, '--user-data-dir=' + profile],
    env: { HOME: profile, TMPDIR: profile, PATH: '/usr/bin:/bin', ...env },
    timeout: 15000,
  })
}

async function exportFromEditor(root, output) {
  const profile = join(root, 'studio')
  const app = await launch(profile, editor, {
    ENTRY: resolve('dist/main.cjs'),
    SOROLLA_TEST_HOME: profile,
    OUT: output,
  })
  try {
    const page = await app.firstWindow({ timeout: 8000 })
    page.setDefaultTimeout(10000)
    await openForma(page)
    await addDesign(page, 'website', 'Venue')
    await page.locator('.board').first().frameLocator('iframe').locator('img.hero').waitFor()
    for (const [label, ext] of [
      ['Standalone HTML', 'html'],
      ['HTML bundle · ZIP', 'zip'],
    ]) {
      await page.locator('.export-button').click()
      await page.getByRole('dialog').getByTitle(label, { exact: true }).click()
      await page
        .locator('.toast')
        .filter({ hasText: 'Florence.' + ext })
        .waitFor()
    }
  } finally {
    await app.close()
  }
  rmSync(profile, { recursive: true, force: true })
}

async function checkImages(page, expectedWidths) {
  const result = await page.evaluate(async () => {
    const pictures = [...document.images]
    const css = getComputedStyle(document.body).backgroundImage
    for (const source of css.match(/data:image\/jpeg;base64,[a-zA-Z0-9+/=]+/g) ?? []) {
      const image = new Image()
      image.src = source
      pictures.push(image)
    }
    await Promise.all(pictures.map((img) => img.decode()))
    return {
      offline: !navigator.onLine,
      isolated: typeof window.studio === 'undefined' && typeof window.require === 'undefined',
      embedded: pictures.every((img) => img.src.startsWith('data:image/')),
      widths: pictures.map((img) => img.naturalWidth),
    }
  })
  assert.deepEqual(
    result,
    { offline: true, isolated: true, embedded: true, widths: expectedWidths },
    page.url(),
  )
}

test('standalone HTML and all ZIP screens retain images and links after Sorolla closes', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-independent-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const output = join(root, 'export')
  mkdirSync(output)
  await exportFromEditor(root, output)

  // Move the single file away from its original location, with no sibling assets.
  const standalone = join(root, 'Forma in Florence.html')
  renameSync(join(output, 'Florence.html'), standalone)
  const archive = await JSZip.loadAsync(readFileSync(join(output, 'Florence.zip')))
  const bundle = join(root, 'Moved prototype')
  mkdirSync(bundle)
  const names = [
    'index.html',
    'screen-2.html',
    'screen-3.html',
    'screen-4.html',
    'screen-5.html',
    'screen-6.html',
  ]
  assert.deepEqual(Object.keys(archive.files).sort(), names)
  const urls = [pathToFileURL(standalone).href]
  for (const name of names) {
    const path = join(bundle, name)
    const html = await archive.file(name).async('string')
    assert.ok(!html.includes('@asset('), 'Unresolved asset in ' + name)
    writeFileSync(path, html)
    urls.push(pathToFileURL(path).href)
  }
  rmSync(output, { recursive: true })
  const browser = await launch(join(root, 'viewer'), offlineViewer, { FILES: JSON.stringify(urls) })
  try {
    const page = await browser.firstWindow({ timeout: 8000 })
    page.setDefaultTimeout(5000)
    await page.context().setOffline(true)
    await page.goto(urls[0])
    await checkImages(page, [1920])
    assert.equal(await page.getByLabel('Session').inputValue(), 'Friday, 16 October at 19:30')
    await page.goto(urls[1])
    await checkImages(page, [1920])
    for (const [label, destination, widths] of [
      ['Book a seat', 3, [1500, 1500]],
      ['Reserve a seat', 4, [1500, 1500]],
      ['Back to Forma', 1, [1920]],
    ]) {
      await page.getByRole('button', { name: label }).click()
      await page.waitForURL(urls[destination])
      await checkImages(page, widths)
    }
    for (const [index, width] of [
      [2, 1920],
      [5, 1500],
      [6, 1500],
    ]) {
      await page.goto(urls[index])
      await checkImages(page, [width])
    }
    assert.deepEqual(await browser.evaluate(() => globalThis.blocked), [], 'No requests outside the export')
  } finally {
    await browser.close()
  }
})
