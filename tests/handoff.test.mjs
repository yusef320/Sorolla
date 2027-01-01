import test from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
import electron from 'electron'
import { _electron } from 'playwright-core'
import JSZip from 'jszip'

const response = [
  '# Build the Pier sessions prototype',
  '',
  '## Screens',
  'Implement the schedule in `index.html` and the ticket in `screen-2.html`. Use `design.json` for dimensions.',
  '',
  '## Verification',
  'Compare both screens at their original sizes. Test the booking flow with a keyboard and preserve the return link.',
].join('\n')
const reviewed = response + '\n\n## Review\n- [ ] Keep the label “Café stage”.\n- [ ] Support focus rings.'
const revised = response.replace('Build the Pier sessions prototype', 'Implement the two booking screens')
const goal = 'Implement the booking flow with semantic buttons.'
const paths = ['index.html', 'screen-2.html']
const dimensions = [
  { path: paths[0], name: 'Schedule', width: 1040, height: 720 },
  { path: paths[1], name: 'Day ticket', width: 390, height: 844 },
]
const privateMarkers = /PRIVATE_FIXTURE|sorolla-handoff-test-/

function fixture(repo) {
  const frames = dimensions.map(({ name, width: w, height: h }, i) => ({
    name,
    w,
    h,
    x: i * 1100,
    y: 0,
    id: 'screen-' + i,
    pins: [],
    html: `<!DOCTYPE html><html><head><style>
      body{margin:0;background:#f8eaea;color:#092341;font-family:Arial}
      h1{position:absolute;left:38px;top:54px;width:calc(50vw - 28px);height:60px;margin:0;font:38px Arial}
      img{width:32px;height:32px}
      button{position:absolute;top:180px;left:38px;width:146px;height:48px}
    </style></head><body data-s="page">
    <img data-s="logo" alt="Badge" src="@asset(dot)">
    <h1 data-s="title">${i ? 'Café stage' : 'Events at the pier'}</h1>
    <button data-s="button" data-go="${i ? 1 : 2}">${i ? 'Back to events' : 'Book a visit'}</button>
    </body></html>`,
  }))
  const design = {
    id: 'current',
    kind: 'prototype',
    name: 'Pier sessions',
    frames,
    duration: 4,
    heading: '',
  }
  const other = {
    ...design,
    id: 'other',
    name: 'PRIVATE_FIXTURE_sibling',
    frames: [{ ...frames[0], id: 'unrelated', html: '<p>PRIVATE_FIXTURE_copy</p>' }],
  }
  const chat = {
    id: 'conversation',
    name: 'PRIVATE_FIXTURE_topic',
    designId: design.id,
    provider: 'Codex',
    model: '',
    draft: 'PRIVATE_FIXTURE_draft',
    messages: [{ role: 'user', text: 'PRIVATE_FIXTURE_history' }],
  }
  const asset = {
    id: 'dot',
    name: 'badge.png',
    data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  }
  const workspace = {
    id: 'space',
    name: 'Demo',
    thread: chat.id,
    chats: [chat],
    active: design.id,
    data: { designs: [design, other], assets: [asset], styles: [] },
  }
  return {
    version: 1,
    welcome: 2,
    current: workspace.id,
    projects: [{ id: 'p', name: 'Fixture', path: repo, workspaces: [workspace] }],
  }
}

// Keep the real IPC serialization, cancellation and export pipeline. The actual
// credential checks, model clients and native destination picker never run.
const editor = `
const {app,ipcMain,dialog}=require('electron')
app.on('browser-window-created',(_,win)=>{
  win.webContents.setBackgroundThrottling(false)
  win.hide()
})
globalThis.calls=[]
globalThis.stops=[]
globalThis.unexpected=[]
globalThis.saves=0
globalThis.plan=JSON.parse(process.env.PLAN)
const pending=new Map()
const mock={
  fullscreen:()=>false,
  'installed-agents':()=>['Codex'],
  providers:()=>Object.fromEntries(['Claude','Codex','Gemini','Gemini API'].map(name=>[name,{
    available:true,status:'Signed in',setup:'',models:[]
  }])),
  ask:(_,id,provider,prompt,model,images=[])=>{
    globalThis.calls.push({id,provider,prompt,model,images})
    const behavior=globalThis.plan.shift()
    if(behavior==='wait')return new Promise((_resolve,reject)=>pending.set(id,reject))
    if(behavior==='error')throw Error('Synthetic generation failure')
    if(behavior==='success')return process.env.RESPONSE
    if(behavior==='revision')return process.env.REVISED
    throw Error('Unexpected request')
  },
  stop:(_,id)=>{
    globalThis.stops.push(id)
    pending.get(id)?.(Error('Stopped'))
    pending.delete(id)
  }
}
const handle=ipcMain.handle.bind(ipcMain)
ipcMain.handle=(name,fn)=>handle(name,mock[name]??(['load','save','export'].includes(name)?fn:()=>{
  globalThis.unexpected.push(name)
  throw Error('Disabled during tests')
}))
dialog.showSaveDialog=async (_,options)=>{
  if(options.filters?.[0]?.extensions?.[0]!=='zip')throw Error('Expected ZIP')
  globalThis.saves++
  return {canceled:false,filePath:process.env.FILE}
}
require(process.env.ENTRY)
`

const offlineViewer = `
const {app, BrowserWindow, session}=require('electron')
globalThis.blocked=[]
app.whenReady().then(()=>{
 const allowed = new Set(JSON.parse(process.env.FILES))
 session.defaultSession.webRequest.onBeforeRequest((req,done)=>{
  const cancel = req.url!=='about:blank' && !allowed.has(req.url) && !req.url.startsWith('data:')
  if(cancel)globalThis.blocked.push(req.url)
  done({cancel})
 })
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
 const win=globalThis.viewer=new BrowserWindow({show:false,webPreferences:{
   sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false
 }})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.loadURL('about:blank')
})
`

async function launch(home, bootstrap, env) {
  const main = join(home, 'run.cjs')
  writeFileSync(main, bootstrap)
  return _electron.launch({
    executablePath: electron,
    args: [main, '--user-data-dir=' + home],
    env: { HOME: home, TMPDIR: home, PATH: '/usr/bin:/bin', ...env },
    timeout: 15000,
  })
}
async function until(predicate, message) {
  const end = Date.now() + 15000
  while (Date.now() < end) {
    if (await predicate()) return
    await pause(40)
  }
  assert.fail('Timed out waiting for ' + message)
}
const button = (scope, name) => scope.getByTitle(name, { exact: true }).and(scope.locator('button'))
async function open(t, plan) {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-handoff-test-'))
  const home = join(root, 'studio'),
    repo = join(root, 'PRIVATE_FIXTURE_repo'),
    file = join(root, 'delivery.zip')
  mkdirSync(home)
  mkdirSync(repo)
  // Already checked for old samples, which happens once when a library opens.
  const state = { ...fixture(repo), examplesVersion: 1, samplesRemoved: 0 }
  const db = join(home, 'studio.json')
  writeFileSync(db, JSON.stringify(state))
  writeFileSync(join(repo, 'sample.txt'), 'PRIVATE_FIXTURE_repository_content')
  let app
  const errors = []
  const close = async () => {
    if (!app) return
    const session = app
    app = undefined
    try {
      assert.deepEqual(await session.evaluate(() => globalThis.unexpected), [])
      assert.deepEqual(errors, [])
    } finally {
      await session.close()
    }
    assert.deepEqual(
      JSON.parse(readFileSync(db, 'utf8')),
      state,
      'The handoff must not change any chat or design',
    )
    assert.deepEqual(readdirSync(repo), ['sample.txt'])
    assert.equal(readFileSync(join(repo, 'sample.txt'), 'utf8'), 'PRIVATE_FIXTURE_repository_content')
  }
  t.after(async () => {
    try {
      await close()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  app = await launch(home, editor, {
    ENTRY: resolve('dist/main.cjs'),
    SOROLLA_TEST_HOME: home,
    FILE: file,
    PLAN: JSON.stringify(plan),
    RESPONSE: response,
    REVISED: revised,
  })
  const page = await app.firstWindow({ timeout: 15000 })
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.locator('.board').first().frameLocator('iframe').locator('h1').waitFor()
  // Avoid reading from or writing to the user's system clipboard.
  await page.evaluate(() => {
    document.addEventListener('copy', (event) => event.preventDefault())
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (data) => {
          window.testCopy = data
        },
      },
    })
  })
  await page.locator('.export-button').click()
  await button(page, 'Prepare ZIP').click()
  const modal = page.getByRole('dialog', { name: 'Implementation prompt', exact: true })
  await modal.waitFor()
  const calls = () => app.evaluate(() => globalThis.calls)
  const saves = () => app.evaluate(() => globalThis.saves)
  const stops = () => app.evaluate(() => globalThis.stops)
  const text = modal.locator('textarea[aria-label="Implementation prompt"]')
  const generate = button(modal, 'Generate prompt')
  await generate.waitFor()
  assert.deepEqual(await calls(), [], 'Opening the prompt editor must not contact a model')
  const copied = () => page.evaluate(() => window.testCopy)
  return { root, home, file, close, modal, generate, text, calls, saves, stops, copied }
}

function checkRequest({ provider, prompt, images }) {
  assert.equal(provider, 'Codex')
  assert.deepEqual(images, [])
  assert.doesNotMatch(prompt, privateMarkers)
  assert.doesNotMatch(prompt, /data:image|<html\b|<style\b|<body\b/i)
  const { purpose, facts, goal: requestedGoal } = JSON.parse(prompt.trim().split('\n').at(-1))
  assert.equal(purpose, 'implementation-handoff')
  assert.equal(requestedGoal, goal)
  assert.equal(facts.name, 'Pier sessions')
  assert.equal(facts.kind, 'prototype')
  assert.deepEqual(
    facts.files.map(({ path, name, width, height }) => ({ path, name, width, height })),
    dimensions,
  )
  const [first, second] = facts.files
  const heading = first.layers.find((layer) => layer.text === 'Events at the pier')
  assert.deepEqual(
    heading?.bounds,
    [38, 54, 492, 60],
    'Expected measured CSS geometry, not viewport or zoomed bounds',
  )
  assert.ok(first.links.some((link) => link.target === paths[1]))
  assert.ok(second.links.some((link) => link.target === paths[0]))
  return facts
}

async function verifyOffline(root, archive) {
  const moved = join(root, 'Moved prototype')
  mkdirSync(moved)
  const urls = []
  for (const name of paths) {
    const html = await archive.file(name).async('string')
    assert.match(html, /data:image\/png;base64,/)
    assert.doesNotMatch(html, /@asset\(|<script\b/i)
    assert.doesNotMatch(html, privateMarkers)
    const path = join(moved, name)
    writeFileSync(path, html)
    urls.push(pathToFileURL(path).href)
  }
  const home = join(root, 'viewer')
  mkdirSync(home)
  const app = await launch(home, offlineViewer, { FILES: JSON.stringify(urls) })
  try {
    const page = await app.firstWindow({ timeout: 15000 })
    page.setDefaultTimeout(10000)
    await page.context().setOffline(true)
    await page.goto(urls[0])
    for (const [index, label] of ['Book a visit', 'Back to events'].entries()) {
      const state = await page.evaluate(async () => {
        const img = document.querySelector('img')
        await img.decode()
        return [navigator.onLine, typeof window.studio, typeof window.require, img.naturalWidth]
      })
      assert.deepEqual(state, [false, 'undefined', 'undefined', 1])
      await page.getByRole('button', { name: label }).click()
      await page.waitForURL(urls[1 - index])
    }
    assert.deepEqual(await app.evaluate(() => globalThis.blocked), [])
  } finally {
    await app.close()
  }
}

test(
  'developer handoff sends only the active design and exports the reviewed Markdown with a portable prototype',
  { timeout: 90000 },
  async (t) => {
    const { root, home, file, close, modal, generate, text, calls, saves, copied } = await open(t, [
      'success',
    ])
    await button(modal, 'Files in this ZIP').click()
    const names = ['IMPLEMENTATION.md', 'design.json', ...paths]
    assert.deepEqual(await modal.locator('code').allTextContents(), names)
    await modal.getByLabel('Implementation goal').fill(goal)
    await generate.click()
    await until(async () => (await text.inputValue()).trim() === response, 'editable Markdown')
    const requests = await calls()
    assert.equal(requests.length, 1)
    const facts = checkRequest(requests[0])
    assert.equal(await saves(), 0)
    await text.fill(' ')
    assert.ok(await button(modal, 'Export ZIP').isDisabled())
    await text.fill(reviewed)
    await button(modal, 'Copy prompt').click()
    assert.equal(await copied(), reviewed)
    await button(modal, 'Export ZIP').click()
    await until(() => existsSync(file), 'handoff ZIP')
    assert.equal(await saves(), 1)
    assert.equal((await calls()).length, 1, 'Export must not regenerate an edited prompt')
    await close()
    rmSync(home, { recursive: true })
    const archive = await JSZip.loadAsync(readFileSync(file), { checkCRC32: true })
    assert.deepEqual(Object.keys(archive.files).sort(), names.sort())
    const markdown = await archive.file('IMPLEMENTATION.md').async('string')
    assert.equal(markdown.replace(/\n$/, ''), reviewed)
    const manifest = await archive.file('design.json').async('string')
    assert.doesNotMatch(manifest, privateMarkers)
    assert.deepEqual(JSON.parse(manifest), facts)
    await verifyOffline(root, archive)
  },
)

test(
  'handoff cancellation stops its own request and a failed generation can be retried without touching chat',
  { timeout: 90000 },
  async (t) => {
    const { file, modal, generate, text, calls, saves, stops } = await open(t, [
      'wait',
      'error',
      'success',
      'error',
      'revision',
    ])
    await generate.click()
    await until(async () => (await calls()).length === 1, 'first request')
    const [pending] = await calls()
    assert.notEqual(pending.id, 'conversation')
    await button(modal, 'Cancel generation').click()
    await until(async () => (await stops()).length === 1, 'cancellation')
    assert.deepEqual(await stops(), [pending.id])
    await generate.click()
    await modal.getByText('Synthetic generation failure', { exact: false }).waitFor()
    await generate.click()
    await until(async () => (await text.inputValue()).trim() === response, 'retry after error')
    await text.fill(reviewed)
    await button(modal, 'Regenerate').click()
    await modal.getByText('Synthetic generation failure', { exact: false }).waitFor()
    assert.equal(await text.inputValue(), reviewed, 'Failed regeneration must preserve manual edits')
    await modal.getByLabel('Handoff provider').selectOption('Claude')
    await button(modal, 'Regenerate').click()
    await until(async () => (await text.inputValue()).trim() === revised, 'explicit regeneration')
    await button(modal, 'Restore previous').click()
    assert.equal(await text.inputValue(), reviewed)
    assert.equal((await calls()).length, 5)
    assert.equal((await calls()).at(-1).provider, 'Claude')
    await button(modal, 'Export ZIP').waitFor()
    assert.equal(await saves(), 0)
    assert.equal(existsSync(file), false)
  },
)
