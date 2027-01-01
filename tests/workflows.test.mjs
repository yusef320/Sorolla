import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import electron from 'electron'
import JSZip from 'jszip'
import { _electron } from 'playwright-core'
import { addDesign, openForma } from '../scripts/library-fixture.mjs'

const paidHarnesses = {
  'Gemini API': 'Use API provider',
  'OpenAI API': 'Use API provider',
  'Anthropic API': 'Use API provider',
  Copilot: 'Use GitHub Copilot',
  OpenCode: 'Use OpenCode',
  Vibe: 'Use Mistral Vibe',
}

const catalog = {
  Codex: ['gpt-6.3-astra', 'gpt-6-astra'],
  Claude: ['claude-sonnet-5-6', 'claude-opus-5-6'],
  Gemini: ['gemini-4-neon-medium', 'gemini-4-neon-high'],
  'Gemini API': ['gemini-3.8-flash'],
  'OpenAI API': ['gpt-6.2-sol'],
  'Anthropic API': ['claude-haiku-5-5'],
  Copilot: ['gpt-6.1-sol'],
  OpenCode: ['fixture/llm'],
  Vibe: ['custom:example', 'mistral-large-4-0'],
}
const harnesses = Object.keys(catalog)
const metadataOnly = new Set(['Gemini', 'Copilot', 'OpenCode', 'Vibe'])

// The picker, provider and voice boundaries use synthetic fixtures. Writes go through
// the app's project store except during an explicitly simulated storage failure.
const bootstrap = String.raw`
const {app,ipcMain,dialog} = require('electron')
app.on('browser-window-created',(_,w)=>{
  w.webContents.setBackgroundThrottling(false)
  w.hide()
})
dialog.showOpenDialog = async (_,options)=>({
  canceled:false,
  filePaths:[options.properties.includes('openDirectory')?
    (require('node:fs').existsSync(process.env.REPO + '/New app') ? process.env.REPO + '/New app' : process.env.REPO):
    options.filters?.[0]?.name==='Image'?process.env.IMAGE:process.env.HTML]
})
dialog.showSaveDialog = async (_, options)=> options.title === 'New project'
  ? {canceled:false,filePath:process.env.REPO + '/New app'}
  : {canceled:true}
globalThis.turns=[]
globalThis.voiceEvents=[]
globalThis.mediaRequests=0
const dictations=new Map()
globalThis.denyWrites=false
let denied=0
const handlers = {
  providers:()=>Object.fromEntries(Object.entries(${JSON.stringify(catalog)}).map(([name,models])=>[name,{
    available:true,status:'Test fixture',setup:'',models
  }])),
  key:()=>{throw Error('Credential access is disabled during tests')},
  'media-account':()=>false,
  'media-generate':()=>{
    globalThis.mediaRequests++
    throw Error('Media generation is disabled during tests')
  },
  dictate:(event,id,file,locale)=>{
    globalThis.voiceEvents.push({action:'start',id,file,locale})
    if(file)return Promise.resolve('Synthetic audio transcript')
    return new Promise(resolve=>{
      dictations.set(id,resolve)
      event.sender.send('dictation',id,'Partial text')
    })
  },
  'end-dictation':(_,id,discard)=>{
    globalThis.voiceEvents.push({action:'end',id,discard})
    const resolve=dictations.get(id)
    if(!resolve)throw Error('Missing test dictation session')
    dictations.delete(id)
    resolve(discard?'':'Synthetic audio transcript')
  },
  ask:(event,id,provider,prompt,model,images=[],options)=>{
    const payload=JSON.parse(prompt.trim().split('\n').at(-1))
    globalThis.turns.push({id,provider,model,payload,images,options})
    if(payload.purpose==='design-system'){
      return JSON.stringify({answer:'A sea-blue accent for the display face.',name:'Tide',tokens:{
        color:{tokens:[
          {name:'background',value:'#FFFAF3'},{name:'foreground',value:'#151927'},{name:'accent',value:'#195BD0'}
        ]},
        type:{families:{heading:'Georgia, serif',body:'"Helvetica Neue", sans-serif'}},
        radius:{tokens:[{name:'radius',value:'8px'}]},
        spacing:{tokens:[{name:'space',value:'10px'}]}
      }})
    }
    if(payload.videoStudio){
      return JSON.stringify({answer:'Review this camera move.',media:{
        kind:'video',prompt:'A slow push toward a walnut speaker in amber light.',duration:6
      }})
    }
    if(payload.measurements?.spacingOnly && payload.measurements.selected.id==='first'){
      const {frame, selected}=payload.measurements
      return JSON.stringify({answer:'Changed the label too.',edits:[
        {frame,id:selected.id,text:'Unexpected replacement',style:{translate:'-2px -2px'}}
      ]})
    }
    if(payload.measurements?.spacingOnly && payload.measurements.selected.id==='middle'){
      const {frame, selected}=payload.measurements
      return JSON.stringify({answer:'The middle tile needs to move two pixels left and up.',edits:[
        {frame,id:selected.id,style:{translate:'-2px -2px'}}
      ]})
    }
    if(payload.conversation.at(-1)?.text==='Review the typography carefully.'){
      const emit = eventData => event.sender.send('activity',id,eventData)
      emit({kind:'model',label:'gpt-6-astra'})
      emit({kind:'tool',id:'review',label:'Inspect typography',state:'running'})
      emit({kind:'tool',id:'review',label:'Inspect typography',state:'done'})
      emit({kind:'usage',label:'Token usage',inputTokens:123,outputTokens:42})
      // A completion can race the last activity events on a separate IPC channel.
      return JSON.stringify({answer:'Consistent hierarchy throughout.',title:'Typography review',edits:[]})
    }
    if(payload.conversation.at(-1)?.text.includes('Create a deck')){
      return JSON.stringify({answer:'Review this deck.',create:{
        name:'Coastal escapes',kind:'slides',frames:[
          {name:'Cover',html:'<html><body><h1>Coastal escapes</h1></body></html>'},
          {name:'Routes',html:'<html><body><p>Routes</p></body></html>'}
        ]
      }})
    }
    const request=payload.conversation.at(-1)?.text
    // Both targets exist, but the other design is indexed without markup.
    // Even guessing its element ID must reject the entire batch.
    if(request==='Revise this website'){
      const active=payload.designs.find(d=>d.id===payload.active)
      const other=payload.designs.find(d=>d.id!==payload.active)
      return JSON.stringify({answer:'Changed both headlines.',edits:[active,other].map(d=>({
        frame:d.frames[0].id,id:'headline',text:'Unrequested batch'
      }))})
    }
    const headline=payload.selection?.id==='headline' && ['Shorten this headline','Wait for review'].includes(request)
    const result=request==='Move during review'
      ? JSON.stringify({answer:'Moved', edits:[{...payload.selection,style:{translate:'50px 50px'}}]})
      : JSON.stringify({answer:headline?'Shortened the headline.':'Reviewed this design.',edits:headline?[
      {...payload.selection, text:'Shape the sound',style:{color:'#ff0055'}}
    ]:[]})
    if(request==='Wait for review'||request==='Move during review'){
      event.sender.send('progress',id,'Preparing review')
      return new Promise((resolve,reject)=>{
        globalThis.finish=()=>resolve(result)
        globalThis.stop=chat=>{if(chat===id)reject(Error('Stopped'))}
      })
    }
    return result
  },
  stop:(_,id)=>globalThis.stop?.(id)
}
const handle = ipcMain.handle.bind(ipcMain)
ipcMain.handle=(name,fn)=>{
  if(name==='save')return handle(name,(...args)=>{
    if(globalThis.denyWrites)throw Error('Storage failure '+(++denied))
    return fn(...args)
  })
  return handle(name,handlers[name]??fn)
}
require(process.env.SOROLLA_ENTRY)
// Deny native fullscreen, which would otherwise activate hidden windows on macOS.
// Keyboard and navigation tests exercise the in-window presentation fallback.
app.whenReady().then(()=>{
  const s = require('electron').session.defaultSession
  s.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false))
  s.setPermissionCheckHandler(()=>false)
})
`

const inputHtml = `<!doctype html>
<html><head><style>h1 {color:#146ead}</style></head>
<body><h1 data-s="sample">Isolated sample</h1>
<table><tr><td>Keep static content</td></tr></table>
<script>document.body.textContent='Unexpected script execution'</script>
<iframe></iframe></body></html>`

async function until(read, message, timeout = 6000) {
  const end = Date.now() + timeout
  do {
    const result = await read()
    if (result) return result
    await delay(50)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + message)
}

function active(state) {
  const w = state.projects.flatMap((p) => p.workspaces).find((w) => w.id === state.current)
  return {
    state,
    w,
    d: w.data.designs.find((d) => d.id === w.active),
    thread: w.chats.find((c) => c.id === w.thread),
  }
}

async function studio(t, { defaultPanels = false, archive, sourceHtml = inputHtml } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-e2e-'))
  const profile = join(root, 'profile')
  const repo = join(root, 'Sample repository')
  const source = join(repo, 'sample.html')
  const start = join(root, 'run.cjs')
  const errors = []
  let app, page
  t.after(async () => {
    try {
      if (app) await app.close()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
    assert.deepEqual(errors, [], 'Uncaught renderer errors')
  })
  mkdirSync(profile)
  execFileSync('git', ['init', '-q', '--template=', repo], { env: { HOME: root, PATH: '/usr/bin:/bin' } })
  writeFileSync(source, sourceHtml)
  const importFile = archive ? join(root, 'bundle.zip') : source
  if (archive) writeFileSync(importFile, archive)
  writeFileSync(start, bootstrap)
  async function launch(first = false) {
    app = await _electron.launch({
      executablePath: electron,
      args: [start, '--user-data-dir=' + profile],
      env: {
        HOME: root,
        PATH: '/usr/bin:/bin',
        TMPDIR: root,
        REPO: repo,
        HTML: importFile,
        IMAGE: resolve('assets/ridge.jpg'),
        SOROLLA_TEST_HOME: profile,
        SOROLLA_ENTRY: resolve('dist/main.cjs'),
      },
      timeout: 12000,
    })
    page = await app.firstWindow({ timeout: 8000 })
    page.on('pageerror', (error) => errors.push(String(error)))
    page.setDefaultTimeout(5000)
    // A later launch must open whatever was saved, including an empty folder.
    if (first) await openForma(page)
    await page
      .locator('.board[data-frame] iframe, main.mq-video-stage, .start')
      .first()
      .waitFor({ state: 'attached' })
    if (!defaultPanels) {
      if (await page.locator('.sidebar').isVisible()) await click(page, 'Toggle sidebar')
      if (await page.locator('.cp-chat').isVisible()) await click(page, 'Close chat')
    }
    return page
  }
  await launch(true)
  const read = () => active(JSON.parse(readFileSync(join(profile, 'studio.json'), 'utf8')))
  return {
    page,
    read,
    async saved(check, message) {
      return until(() => {
        try {
          const current = read()
          return check(current) && current
        } catch (e) {
          if (e.code !== 'ENOENT') throw e
        }
      }, message)
    },
    async relaunch(legacyState) {
      await app.close()
      app = null
      if (legacyState) writeFileSync(join(profile, 'studio.json'), JSON.stringify(legacyState))
      return launch()
    },
    async turns() {
      return app.evaluate(() => globalThis.turns)
    },
    async mediaRequests() {
      return app.evaluate(() => globalThis.mediaRequests)
    },
    async voiceEvents() {
      return app.evaluate(() => globalThis.voiceEvents)
    },
    async finish() {
      return app.evaluate(() => globalThis.finish())
    },
    async blockWrites(blocked) {
      await app.evaluate((_, value) => {
        globalThis.denyWrites = value
      }, blocked)
    },
    async menu(label) {
      return app.evaluate(({ Menu }, label) => {
        const item = Menu.getApplicationMenu()
          .items.flatMap((item) => item.submenu?.items ?? [])
          .find((item) => item.label === label || item.accelerator === label)
        if (!item) throw Error('Missing native menu action ' + label)
        item.click()
      }, label)
    },
    assertSourceUnchanged() {
      assert.deepEqual(readdirSync(repo).sort(), ['.git', 'sample.html'])
      assert.equal(readFileSync(source, 'utf8'), sourceHtml)
    },
  }
}

const click = async (scope, title) => {
  const button = scope.getByTitle(title, { exact: true }).and(scope.locator('button')).first()
  await button.click()
  // The next gesture uses a measured canvas point. Wait for the new layout
  // before measuring, including when Chromium animates a hidden test window.
  if (['Toggle sidebar', 'Show chat', 'Close chat'].includes(title)) {
    await button.page().evaluate(() => document.activeViewTransition?.finished)
  }
}
const board = (page, id) =>
  page.locator(id ? '.board[data-frame="' + id + '"]' : '.board[data-frame]').first()
const inside = (page, selector, id) => board(page, id).frameLocator('iframe').locator(selector)

// The editor's transparent hit surface covers each live iframe. Use its rendered
// element geometry so this exercises real hit testing at arbitrary zoom levels.
async function point(page, selector, id) {
  await inside(page, selector, id).waitFor({ state: 'visible' })
  return board(page, id)
    .locator('iframe')
    .evaluate((frame, selector) => {
      const el = frame.contentDocument.querySelector(selector).getBoundingClientRect()
      const box = frame.getBoundingClientRect()
      return {
        x: box.x + ((el.x + el.width * 0.35) * box.width) / frame.offsetWidth,
        y: box.y + ((el.y + el.height * 0.5) * box.height) / frame.offsetHeight,
      }
    }, selector)
}

async function select(page, selector, id) {
  const { x, y } = await point(page, selector, id)
  await page.mouse.click(x, y)
}

const kinds = {
  Website: 'website',
  Slides: 'slides',
  Document: 'document',
  'One-pager': 'brief',
  Poster: 'poster',
  'Social post': 'social',
  Mockup: 'mockup',
  Prototype: 'prototype',
  Motion: 'motion',
  Freeform: 'free',
}
// Bundled examples stand in for work made earlier. Creation has its own tests.
async function create(page, format, name, options) {
  await addDesign(page, kinds[format], name, options)
}
async function createFolder(page, name) {
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByRole('button', { name: 'Create folder', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
}
async function blankSlides(page) {
  await click(page.locator('.tabs'), 'New design')
  const picker = page.getByRole('dialog', { name: 'New design' })
  await click(picker, 'Format · Auto')
  await click(picker, 'Slides')
  await click(picker, 'Blank canvas')
  await picker.waitFor({ state: 'hidden' })
}

async function chooseHarness(panel, provider) {
  const selector = panel.getByTitle('Choose model', { exact: true })
  const mark = selector.locator('.cp-mark')
  const original = await mark.getAttribute('data-name')
  await selector.click()
  const menu = panel.getByRole('dialog', { name: 'Choose model' })
  const model = catalog[provider][0]
  await menu.getByRole('searchbox').fill(model)
  await menu
    .locator(`button[data-choice][data-provider="${provider}"][data-model="${model}"]`)
    .first()
    .click()
  if (paidHarnesses[provider] && original !== provider) {
    assert.equal(await mark.getAttribute('data-name'), original, 'harness unchanged before confirmation')
    await click(menu, paidHarnesses[provider])
  }
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await mark.getAttribute('data-name'), provider)
  assert.equal(await selector.getAttribute('data-model'), catalog[provider][0])
}

async function chooseCatalogModel(panel, id) {
  await click(panel, 'Choose model')
  const menu = panel.getByRole('dialog', { name: 'Choose model' })
  const search = menu.getByRole('searchbox')
  await search.fill(id)
  await search.press('Enter')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await panel.getByTitle('Choose model', { exact: true }).getAttribute('data-model'), id)
}

// Attach the selected layer to the chat from its properties.
async function askSelection(page) {
  await click(page, 'Selection properties')
  await click(page, 'Ask about selection')
  await click(page, 'Selection properties')
}

async function chooseDesignModel(picker, provider, model) {
  const trigger = picker.getByTitle('Design model', { exact: true })
  await trigger.click()
  await picker.getByRole('searchbox').fill(model)
  await picker.locator(`button[data-choice][data-provider="${provider}"][data-model="${model}"]`).click()
  assert.equal(await trigger.getAttribute('data-provider'), provider)
  assert.equal(await trigger.getAttribute('data-model'), model)
}

// Adding a bundled example reloads the page, which brings the sidebar back.
async function showSidebar(page) {
  if (!(await page.locator('.sidebar').isVisible())) await click(page, 'Toggle sidebar')
}

async function showChat(page) {
  if (!(await page.locator('.cp-chat').isVisible())) await click(page, 'Show chat')
}

// Use the actual picker for the few workflows that require a multi-frame web canvas.
async function websiteStudio(t) {
  const session = await studio(t)
  const { page } = session
  await create(page, 'Website', 'Venue')
  const { d } = await session.saved(({ d }) => d.kind === 'website' && d.name === 'Venue', 'website')
  await inside(page, 'h1', d.frames[0].id).waitFor()
  if (await page.locator('.cp-chat').isVisible()) await click(page, 'Close chat')
  return session
}

test('named designs coexist, custom dimensions persist, and motion and prototype templates remain editable', async (t) => {
  const session = await studio(t)
  const { page } = session
  const created = []
  for (const [label, kind, frames] of [
    ['Document', 'document', 2],
    ['One-pager', 'brief', 1],
    ['Poster', 'poster', 1],
    ['Social post', 'social', 1],
    ['Mockup', 'mockup', 2],
    ['Prototype', 'prototype', 2],
    ['Motion', 'motion', 1],
    ['Freeform', 'free', 1],
  ]) {
    const name = 'Test ' + kind
    const dimensions = kind === 'free' ? { w: 850, h: 520 } : undefined
    await create(page, label, name, dimensions)
    const { w, d } = await session.saved(({ d }) => d.kind === kind && d.name === name, label)
    assert.equal(d.frames.length, frames)
    created.push(d.id)
    assert.equal(new Set(w.data.designs.map((d) => d.id)).size, created.length + 1)
    const b = d.frames[0]
    await inside(page, 'body[data-s]', b.id).waitFor({ state: 'attached' })
    if (kind === 'prototype') {
      assert.equal(await inside(page, 'button', b.id).getAttribute('data-go'), '2')
    }
    if (kind === 'mockup') {
      const screen = board(page, b.id)
      await screen.locator('[data-device="iphone"]').waitFor()
      await click(page.locator('.design-tabs'), 'Choose device')
      const settings = page.getByRole('dialog', { name: 'Device settings' })
      await click(settings, 'iPad')
      await click(settings, 'Device size')
      await click(settings, 'Rotate device')
      await settings.getByRole('button', { name: 'Apply device' }).click()
      await screen.locator('[data-device="ipad"]').waitFor()
      const changed = await session.saved(({ d }) => d.frames[0].device === 'ipad', 'rotated tablet')
      const [tablet, other] = changed.d.frames
      assert.deepEqual([tablet.w, tablet.h], [1180, 820])
      assert.equal(tablet.html, b.html)
      assert.deepEqual(other, d.frames[1])
    }
    if (kind === 'motion') {
      assert.notEqual(
        await inside(page, 'h1', b.id).evaluate((el) => getComputedStyle(el).animationName),
        'none',
      )
      const timeline = page.getByLabel('Timeline', { exact: true })
      await click(page.locator('.motion'), 'Play')
      await until(async () => Number(await timeline.inputValue()) > 0, 'animation playback')
      await click(page.locator('.motion'), 'Pause')
      await timeline.press('End')
      assert.equal(Number(await timeline.inputValue()), d.duration)
      await until(
        async () => inside(page, 'h1', b.id).evaluate((el) => el.getAnimations()[0]?.currentTime === 4000),
        'scrubbing',
      )
    }
    if (dimensions) assert.deepEqual({ w: b.w, h: b.h }, dimensions)
  }
  await session.relaunch()
  const { w, d } = session.read()
  assert.equal(d.kind, 'free')
  assert.equal(d.frames[0].w, 850)
  assert.ok(created.every((id) => w.data.designs.some((d) => d.id === id)))
  const tablet = w.data.designs.find((d) => d.kind === 'mockup').frames[0]
  assert.deepEqual([tablet.device, tablet.w, tablet.h], ['ipad', 1180, 820])
  assert.deepEqual(await session.turns(), [])
})

test('a blank video opens the clip editor without sending a prompt and survives tab changes and restart', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const start = await session.saved(({ d }) => d.kind === 'slides', 'initial deck')
  await addDesign(page, 'video', 'Untitled video')
  const stage = page.getByRole('main', { name: 'Video project' })
  await stage.locator('.mq-stage-empty').waitFor()
  await stage.getByTitle('Import video or audio').waitFor()
  assert.equal(await page.locator('.board[data-frame]').count(), 0)
  const film = await session.saved(({ d }) => d.kind === 'video', 'blank video')
  assert.notEqual(film.thread.id, start.thread.id)
  assert.equal(film.thread.designId, film.d.id)
  assert.deepEqual(film.thread.messages, [])
  await click(page.getByLabel('Design chat'), 'Attach')
  assert.equal(await page.locator('.cp-attach-menu').getByTitle('ElevenLabs video').count(), 0)
  assert.equal(await page.locator('.cp-attach-menu').getByTitle('Tools').count(), 0)
  await page.keyboard.press('Escape')
  await click(page.locator('.tabs'), start.d.name)
  await inside(page, 'h1', start.d.frames[0].id).waitFor()
  assert.equal(await stage.count(), 0)
  await click(page.locator('.tabs'), film.d.name)
  await stage.locator('.mq-stage-empty').waitFor()
  await session.saved(({ d, thread }) => d.id === film.d.id && thread.id === film.thread.id, 'video tab')
  assert.deepEqual(await session.turns(), [])
  assert.equal(await session.mediaRequests(), 0)
  const reopened = await session.relaunch()
  await reopened.getByRole('main', { name: 'Video project' }).locator('.mq-stage-empty').waitFor()
  assert.equal(session.read().thread.id, film.thread.id)
  assert.deepEqual(
    session.read().w.data.designs.find((d) => d.id === start.d.id),
    start.d,
  )
})

test('a video brief opens an independent conversation and an editable proposal before any media request', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const start = await session.saved(({ d }) => d.kind === 'slides', 'initial deck')
  await click(page.locator('.sidebar'), 'New design')
  const picker = page.getByRole('dialog', { name: 'New design' })
  const idea = 'Create a six-second video of a walnut speaker at sunset.'
  await picker.getByLabel('Design idea').fill(idea)
  await click(picker, 'Format · Auto')
  await click(picker, 'Video')
  await chooseDesignModel(picker, 'Claude', 'claude-sonnet-5-6')
  assert.deepEqual(await session.turns(), [])
  await click(picker, 'Generate design')
  const stage = page.getByRole('main', { name: 'Video project' })
  await stage.locator('.mq-stage-empty').waitFor()
  await click(page.getByLabel('Design chat'), 'Review video options')
  const prompt = stage.getByLabel('Media prompt')
  assert.equal(await prompt.inputValue(), 'A slow push toward a walnut speaker in amber light.')
  assert.equal(await stage.getByLabel('Video length').inputValue(), '6')
  await prompt.fill('Pan slowly across the speaker grille.')
  assert.ok(await stage.getByTitle('Generate with ElevenLabs').isDisabled())
  const film = await session.saved(
    ({ d, thread }) => d.kind === 'video' && thread.messages[1]?.media,
    'video proposal',
  )
  assert.notEqual(film.thread.id, start.thread.id)
  assert.equal(film.thread.designId, film.d.id)
  const turns = await session.turns()
  assert.equal(turns.length, 1)
  const [{ provider, model, payload }] = turns
  assert.equal(provider, 'Claude')
  assert.equal(model, 'claude-sonnet-5-6')
  assert.equal(payload.videoStudio, true)
  assert.equal(payload.active, film.d.id)
  assert.deepEqual(payload.designs.find((d) => d.id === film.d.id).frames, [])
  assert.deepEqual(
    payload.conversation.map((m) => m.text),
    [idea],
  )
  assert.equal(session.read().w.media?.length ?? 0, 0)
  assert.equal(await session.mediaRequests(), 0)
})

async function ask(page, request) {
  await page.getByLabel('Message', { exact: true }).fill(request)
  await click(page, 'Send')
}

function assertGeneralRequest(payload) {
  // The workspace HTML remains available. No current or historical pointer to
  // a particular element or slide should accompany an ordinary message.
  assert.deepEqual(payload.comments, [])
  assert.doesNotMatch(
    JSON.stringify(payload),
    /"(selection|measurements|target|activeFrame|activeSlide|selectedFrame)"\s*:/,
  )
  assert.ok(payload.conversation.every((message) => !message.context))
}

test('ordinary chat stays untargeted through slide navigation, selection and one-time explicit requests', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const panel = page.getByLabel('Design chat')
  const chip = panel.getByTitle(/^Remove selection/)
  const rail = page.locator('.rail')
  const { d } = await session.saved(({ d }) => d.kind === 'slides', 'initial slide deck')
  const [cover, second] = d.frames
  const selection = { frame: cover.id, id: 'headline' }
  const selectedTools = page.getByTitle('Selection properties', { exact: true })
  let count = 0
  async function sendAndRead(text) {
    await ask(page, text)
    count++
    const { thread } = await session.saved(
      ({ thread }) => thread.messages[count * 2 - 1]?.role === 'assistant',
      text,
    )
    const turns = await session.turns()
    assert.equal(turns.length, count)
    const { payload } = turns.at(-1)
    assert.equal(payload.conversation.at(-1).text, text)
    assert.equal(payload.active, d.id)
    return { payload, message: thread.messages[count * 2 - 2] }
  }
  async function general(text) {
    assert.equal(await chip.count(), 0)
    const { payload, message } = await sendAndRead(text)
    assertGeneralRequest(payload)
    assert.equal(message.target, undefined)
    assert.ok(!message.context)
    return payload
  }
  await panel.getByLabel('Message', { exact: true }).waitFor()
  assert.equal(await panel.locator('.cp-box').getByText('Cover', { exact: true }).count(), 0)
  await general('What story does this presentation tell?')
  await rail.getByRole('button', { name: 'slide 2', exact: true }).click()
  await inside(page, 'h1', second.id).waitFor()
  await general('How long should the talk be?')
  await rail.getByRole('button', { name: 'slide 1', exact: true }).click()
  await select(page, 'h1[data-s="headline"]', cover.id)
  await selectedTools.waitFor()
  await general('What else could we include?')
  await askSelection(page)
  await chip.waitFor()
  const explicit = await sendAndRead('How could I improve this heading?')
  assert.deepEqual(explicit.payload.selection, selection)
  assert.deepEqual(explicit.message.target, selection)
  assert.match(explicit.message.context, /Cover/)
  assert.equal(explicit.payload.measurements.selected.id, selection.id)
  assert.deepEqual(session.read().d, d, 'a question about the selected heading leaves the deck intact')
  assert.equal(await panel.getByTitle('Undo changes').count(), 0)
  await chip.waitFor({ state: 'detached' })
  const followup = await general('How should I open the talk?')
  assert.ok(
    followup.conversation.some((m) => m.text === explicit.message.text),
    'keep prior messages',
  )
  assert.ok(!JSON.stringify(followup.conversation).includes(explicit.message.context))

  await selectedTools.waitFor()
  await click(panel, 'Attach')
  assert.deepEqual(
    await panel.locator('.cp-attach-menu button').evaluateAll((buttons) => buttons.map((b) => b.title)),
    ['Add photos or files', 'Attach selection', 'From workspace'],
  )
  await click(panel, 'Attach selection')
  await chip.click()
  await chip.waitFor({ state: 'detached' })
  assert.ok(await selectedTools.isVisible(), 'removing a chat chip keeps the canvas selection')
  await general('Give me a closing line.')
  await click(panel, 'Attach')
  await click(panel, 'Attach selection')
  await chip.waitFor()
  const attached = await sendAndRead('Review this label.')
  assert.deepEqual(attached.payload.selection, selection)
  assert.deepEqual(attached.message.target, selection)
  await chip.waitFor({ state: 'detached' })
  await general('What should I prepare before presenting?')
})

test('chat applies a targeted edit on reply, supports comparison and undo, and shares the result across threads and restart', async (t) => {
  const session = await websiteStudio(t)
  const { page } = session
  const initial = await session.saved(({ d }) => d.kind === 'website', 'starter design')
  const [desktop, mobile] = initial.d.frames
  const headline = 'h1[data-s="headline"]'
  await showChat(page)
  await select(page, headline, desktop.id)
  await askSelection(page)
  const panel = page.getByLabel('Design chat')
  await ask(page, 'Shorten this headline')
  const after = await session.saved(
    ({ d, thread }) => thread.messages[1]?.applied && d.frames[0].html.includes('Shape the sound'),
    'automatic targeted change',
  )
  const [first] = await session.turns()
  assert.deepEqual(first.payload.selection, { frame: desktop.id, id: 'headline' })
  assert.equal(first.payload.comments.length, 0)
  assert.equal(first.payload.conversation.at(-1).text, 'Shorten this headline')
  assert.equal(after.d.frames[1].html, mobile.html, 'same data-s on sibling board must not be changed')
  assert.equal(await panel.getByTitle('Apply changes', { exact: true }).count(), 0)
  const title = inside(page, headline, desktop.id)
  await title.filter({ hasText: 'Shape the sound' }).waitFor()
  assert.equal(await title.evaluate((el) => getComputedStyle(el).color), 'rgb(255, 0, 85)')
  await page.locator('.cp-changes summary').first().click()
  const changed = page.locator('.cp-compare').frameLocator('iframe').locator('h1')
  await changed.filter({ hasText: 'Shape the sound' }).waitFor()
  await click(page, 'Before')
  await changed.filter({ hasText: 'Listen to Florence' }).waitFor()
  await click(page, 'Compare at full size')
  await page.keyboard.press('ArrowRight')
  await page
    .locator('.cp-creation-preview')
    .frameLocator('iframe')
    .locator('h1')
    .filter({ hasText: 'Shape the sound' })
    .waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.cp-creation-preview').waitFor({ state: 'hidden' })
  await click(panel, 'Undo changes')
  await session.saved(({ d }) => d.frames[0].html === desktop.html, 'chat undo')
  await title.filter({ hasText: 'Listen to Florence' }).waitFor()
  await click(panel, 'Redo changes')
  const restored = await session.saved(({ d }) => d.frames[0].html === after.d.frames[0].html, 'chat redo')
  assert.deepEqual(restored.d.frames, after.d.frames)
  await title.filter({ hasText: 'Shape the sound' }).waitFor()
  assert.equal((await session.turns()).length, 1, 'undo and redo run locally')
  await click(page.getByLabel('Design chat'), 'New chat')
  const second = await session.saved(
    ({ w }) => w.chats.length === initial.w.chats.length + 1,
    'second chat',
  )
  assert.notEqual(initial.thread.id, second.thread.id)
  assert.deepEqual(second.thread.messages, [])
  assert.equal(second.d.frames[0].html, after.d.frames[0].html)
  await ask(page, 'What is on this canvas?')
  const latest = await session.saved(
    ({ thread }) => thread.messages.length === 2 && thread.messages[1].role === 'assistant',
    'second assistant response',
  )
  const turns = await session.turns()
  assert.equal(turns.length, 2)
  assert.notEqual(turns[0].id, turns[1].id)
  assert.deepEqual(
    turns[1].payload.conversation.map((m) => m.text),
    ['What is on this canvas?'],
  )
  assert.deepEqual(latest.d.frames, after.d.frames, 'advice alone does not edit the design')
  assert.match(
    turns[1].payload.designs.find((d) => d.id === initial.d.id).frames[0].html,
    /Shape the sound/,
  )
  const reopened = await session.relaunch()
  await inside(reopened, headline, desktop.id).filter({ hasText: 'Shape the sound' }).waitFor()
  assert.deepEqual(session.read().w.chats, latest.w.chats)
})

test('HTML import keeps static content and styling, isolates the embedded document, and preserves the source', async (t) => {
  const session = await studio(t)
  const { page } = session
  const start = await session.saved(({ d }) => d.kind === 'slides', 'original design')
  await session.menu('Import design…')
  const back = page.getByRole('button', { name: 'Back to new chat' })
  const backgroundAlpha = () =>
    back.evaluate((button) => {
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.fillStyle = getComputedStyle(button).backgroundColor
      ctx.fillRect(0, 0, 1, 1)
      return ctx.getImageData(0, 0, 1, 1).data[3]
    })
  await back.hover()
  assert.equal(await backgroundAlpha(), 255)
  await page.mouse.down()
  assert.equal(await backgroundAlpha(), 255)
  await page.mouse.move(0, 0)
  await page.mouse.up()
  await click(page.getByRole('dialog', { name: 'Import design' }), 'Choose file')
  const { d } = await session.saved(
    ({ d }) => d.frames.some((b) => b.html.includes('Isolated sample')),
    'imported HTML',
  )
  assert.notEqual(session.read().thread.id, start.thread.id)
  assert.equal(session.read().thread.designId, d.id)
  assert.deepEqual(session.read().thread.messages, [])
  const imported = d.frames.find((b) => b.html.includes('Isolated sample'))
  assert.doesNotMatch(imported.html, /<script|<iframe|Unexpected script execution/i)
  const body = inside(page, 'body', imported.id)
  assert.match(await body.innerText(), /Keep static content/)
  assert.equal(
    await inside(page, 'h1', imported.id).evaluate((el) => getComputedStyle(el).color),
    'rgb(20, 110, 173)',
  )
  const embedded = await board(page, imported.id)
    .locator('iframe')
    .evaluate((frame) => ({
      scripts: frame.sandbox.contains('allow-scripts'),
      restricted: frame.hasAttribute('sandbox'),
      bridge: typeof frame.contentWindow.studio,
      node: typeof frame.contentWindow.require,
    }))
  assert.deepEqual(embedded, { scripts: false, restricted: true, bridge: 'undefined', node: 'undefined' })
  session.assertSourceUnchanged()
})

test('a late edit updates the shared design from its original thread without switching chats', async (t) => {
  const session = await studio(t)
  const { page } = session
  const { thread } = await session.saved(({ thread }) => thread.messages.length === 0, 'new chat')
  await showChat(page)
  await select(page, 'h1[data-s="headline"]')
  await askSelection(page)
  await ask(page, 'Wait for review')
  await until(async () => (await session.turns()).length === 1, 'first request')
  await click(page.getByLabel('Design chat'), 'New chat')
  const next = await session.saved(({ w }) => w.thread !== thread.id, 'new thread')
  await session.finish()
  const { w } = await session.saved(
    ({ w }) => w.chats.find((c) => c.id === thread.id)?.messages.length === 2,
    'reply to background chat',
  )
  assert.equal(w.thread, next.thread.id)
  assert.equal(w.chats.find((c) => c.id === thread.id).messages[1].role, 'assistant')
  assert.equal(w.chats.find((c) => c.id === thread.id).messages[1].applied, true)
  assert.deepEqual(w.chats.find((c) => c.id === w.thread).messages, [])
  await inside(page, 'h1[data-s="headline"]').filter({ hasText: 'Shape the sound' }).waitFor()
  // New chat focuses the composer. Target the canvas before using its history.
  await select(page, 'h1[data-s="headline"]')
  await page.keyboard.press('Meta+z')
  await session.saved(({ d }) => d.frames[0].html === next.d.frames[0].html, 'undo background edit')
  await page.keyboard.press('Meta+Shift+z')
  await session.saved(({ d }) => d.frames[0].html.includes('Shape the sound'), 'redo background edit')
  assert.equal((await session.turns()).length, 1)
})

test('a fresh chat sends the exact connected model shown even without opening the model picker', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const panel = page.getByLabel('Design chat')
  const choice = panel.getByTitle('Choose model', { exact: true })
  await choice.locator('[data-name="Codex"]').waitFor()
  // Simulate changing the signed-in profile to one with a different catalog.
  const model = 'gpt-6.2-sol'
  await page.evaluate((id) => {
    const detail = { Codex: { available: true, status: 'Test profile', setup: '', models: [id] } }
    window.dispatchEvent(new CustomEvent('provider-info', { detail }))
  }, model)
  await until(async () => (await choice.getAttribute('data-model')) === model, 'updated model label')
  assert.match(await choice.innerText(), /GPT-6\.2 Sol/)
  assert.deepEqual(await session.turns(), [])
  await ask(page, 'Describe the first slide.')
  await panel.locator('article.cp-assistant').getByTitle(model, { exact: true }).waitFor()
  const [turn] = await session.turns()
  assert.equal(turn.provider, 'Codex')
  assert.equal(turn.model, model)
})

test('subscription and API provider choices are distinct, and stopping a turn restores the draft', async (t) => {
  const session = await studio(t)
  const { page } = session
  await showChat(page)
  const panel = page.getByLabel('Design chat')
  await click(panel, 'Provider settings')
  const modal = page.getByRole('dialog', { name: 'Settings' })
  assert.equal(await modal.getByTitle('Providers', { exact: true }).getAttribute('aria-pressed'), 'true')
  await click(modal, 'API providers')
  assert.match(await modal.innerText(), /charge per request/i)
  for (const name of ['OpenAI API', 'Anthropic API', 'Gemini API'])
    await modal.getByLabel(name + ' key', { exact: true }).waitFor()
  await click(modal, 'Done')
  await chooseHarness(panel, 'Gemini API')
  assert.equal(await panel.locator('.fp-paid').count(), 0)
  await click(panel, 'Choose model')
  const menu = panel.getByRole('dialog', { name: 'Choose model' })
  const active = menu.locator('button[data-provider="Gemini API"][aria-pressed="true"]')
  assert.equal(await active.locator('.fp-warn').innerText(), 'API')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await chooseHarness(panel, 'Claude')
  assert.equal(await panel.locator('.fp-paid').count(), 0)
  await chooseCatalogModel(panel, 'claude-opus-5-6')
  await ask(page, 'Wait for review')
  await panel.getByText('Preparing review', { exact: false }).waitFor()
  await click(panel, 'Stop')
  await session.saved(
    ({ thread }) => thread.draft === 'Wait for review' && thread.messages.some((m) => m.role === 'error'),
    'restored draft',
  )
  assert.equal(await panel.getByLabel('Message', { exact: true }).inputValue(), 'Wait for review')
  const turns = await session.turns()
  assert.equal(turns.length, 1)
  assert.equal(turns[0].provider, 'Claude')
  assert.equal(turns[0].model, 'claude-opus-5-6')
})

async function drag(page, point, dx, dy) {
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 8 })
  await page.mouse.up()
}

// Exact screen-distance assertions need to bypass alignment and grid snapping.
async function freeDrag(page, point, dx, dy) {
  await page.keyboard.down('Meta')
  try {
    await drag(page, point, dx, dy)
  } finally {
    await page.keyboard.up('Meta')
  }
}

test('direct manipulation moves HTML and whole frames, supports undo and redo, and pans and zooms without a provider', async (t) => {
  const session = await websiteStudio(t)
  const { page } = session
  const { d } = await session.saved(({ d }) => d.kind === 'website', 'starter project')
  const [first] = d.frames
  const lead = board(page, first.id)
  const headline = 'h1[data-s="headline"]'
  const photo = inside(page, 'img.hero', first.id)
  await until(async () => photo.evaluate((img) => img.complete && img.naturalWidth > 0), 'local hero photo')
  const start = await point(page, headline, first.id)
  await freeDrag(page, start, 24, -30)
  const changed = await session.saved(({ d }) => /translate:/.test(d.frames[0].html), 'moved HTML layer')
  await until(
    async () => Math.abs((await point(page, headline, first.id)).y - start.y + 30) < 2,
    'visible layer movement',
  )
  await page.keyboard.press('Meta+z')
  await session.saved(({ d }) => d.frames[0].html === first.html, 'undo')
  await page.keyboard.press('Meta+Shift+z')
  await session.saved(({ d }) => d.frames[0].html === changed.d.frames[0].html, 'redo')
  const title = await lead.locator('.frame-title span').boundingBox()
  await drag(page, { x: title.x + 12, y: title.y + title.height / 2 }, 20, 10)
  const moved = await session.saved(
    ({ d }) => d.frames[0].x > first.x && d.frames[0].y > first.y,
    'frame movement',
  )
  const before = await lead.boundingBox()
  await page.keyboard.down('Space')
  await drag(page, { x: before.x + 50, y: before.y + 50 }, 15, 10)
  await page.keyboard.up('Space')
  await until(async () => Math.abs((await lead.boundingBox()).x - before.x - 15) < 1, 'canvas panning')
  await page.keyboard.press('=')
  await until(async () => (await lead.boundingBox()).width > before.width, 'canvas zoom in')
  await page.keyboard.press('-')
  await until(async () => Math.abs((await lead.boundingBox()).width - before.width) < 1, 'canvas zoom out')
  assert.deepEqual(session.read().d.frames, moved.d.frames, 'viewport changes should not move frames')
  assert.deepEqual(await session.turns(), [])
})

test('a late proposal cannot overwrite a subsequent direct edit', async (t) => {
  const session = await studio(t)
  const { page } = session
  await showChat(page)
  const headline = 'h1[data-s="headline"]'
  await select(page, headline)
  await askSelection(page)
  await ask(page, 'Move during review')
  await until(async () => (await session.turns()).length === 1, 'pending request')
  await drag(page, await point(page, headline), 25, -20)
  const changed = await session.saved(({ d }) => /translate:/.test(d.frames[0].html), 'manual move')
  await session.finish()
  await page.getByText('The design changed.', { exact: false }).waitFor()
  const late = await session.saved(({ thread }) => thread.messages[1]?.proposals?.length, 'late change')
  assert.ok(!late.thread.messages[1].applied)
  assert.deepEqual(late.w.data, changed.w.data)
  for (const action of ['Apply changes', 'Undo changes', 'Redo changes'])
    assert.equal(await page.getByTitle(action, { exact: true }).count(), 0)
})

test('a reply editing an unrelated design rejects the entire batch and restores the request', async (t) => {
  const session = await websiteStudio(t)
  const { page } = session
  await showChat(page)
  const original = session.read()
  const request = 'Revise this website'
  await ask(page, request)
  const rejected = await session.saved(
    ({ thread }) => thread.messages[1]?.role === 'error',
    'out-of-scope edit rejection',
  )
  assert.match(rejected.thread.messages[1].text, /another design/)
  assert.equal(rejected.thread.draft, request)
  assert.deepEqual(rejected.w.data, original.w.data)
  assert.equal(await page.getByTitle('Undo changes').count(), 0)
  const [turn] = await session.turns()
  assert.equal(turn.payload.active, original.d.id)
  assert.equal(turn.payload.designs.length, 2)
  const active = turn.payload.designs.find((d) => d.id === original.d.id)
  const other = turn.payload.designs.find((d) => d.id !== original.d.id)
  assert.match(active.frames[0].html, /data-s="headline"/)
  assert.equal(other.frames[0].html, '')
  assert.equal(other.frames[0].partial, true)
  assert.match(original.w.data.designs.find((d) => d.id === other.id).frames[0].html, /data-s="headline"/)
})

test('slide layouts, duplicate, reorder, delete and keyboard presentation work on a shared deck', async (t) => {
  const session = await studio(t)
  const { page } = session
  await create(page, 'Slides', 'Pitch')
  const { d } = await session.saved(({ d }) => d.kind === 'slides' && d.name === 'Pitch', 'new deck')
  const rail = page.locator('.rail')
  assert.equal(await rail.locator('.thumb').count(), 3)
  await click(rail, 'Add slide')
  const added = await session.saved(({ d }) => d.frames.length === 4, 'new slide')
  const created = added.d.frames[1]
  assert.match(created.html, /Slide title/)
  await click(rail, 'Duplicate slide')
  const copy = await session.saved(({ d }) => d.frames.length === 5, 'duplicate')
  const duplicate = copy.d.frames.find((b) => !added.d.frames.some((a) => a.id === b.id))
  assert.equal(duplicate.html, created.html)
  assert.notEqual(duplicate.id, created.id)
  await click(rail, 'Move up')
  await session.saved(({ d }) => d.frames[1].id === duplicate.id, 'slide reorder')
  await click(rail, 'Delete slide')
  await session.saved(
    ({ d }) => d.frames.length === 4 && !d.frames.some((b) => b.id === duplicate.id),
    'deleted slide',
  )
  await click(rail, 'Insert layout')
  await click(rail, 'Gallery')
  const gallery = await session.saved(({ d }) => d.frames.length === 5, 'gallery layout')
  assert.equal(gallery.d.frames.filter((b) => b.html.includes('Three materials')).length, 2)
  await rail.getByRole('button', { name: 'slide 1', exact: true }).click()
  await click(page, 'Present')
  const preview = page.locator('.preview')
  const show = preview.frameLocator('iframe')
  await show.locator('h1').filter({ hasText: 'Forma' }).waitFor()
  await page.keyboard.press('ArrowRight')
  await show.locator('h1').filter({ hasText: 'Three materials' }).waitFor()
  await page.keyboard.press('ArrowRight')
  await show.locator('h1').filter({ hasText: 'Slide title' }).waitFor()
  await page.keyboard.press('ArrowLeft')
  await show.locator('h1').filter({ hasText: 'Three materials' }).waitFor()
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'hidden' })
  await showChat(page)
  await ask(page, 'What is included in this presentation?')
  const [turn] = await until(async () => {
    const turns = await session.turns()
    return turns.length && turns
  }, 'request about slide deck')
  assert.equal(turn.payload.active, d.id)
  assert.equal(turn.payload.designs.length, 2)
  assert.equal(turn.payload.designs.find((a) => a.id === d.id).frames.length, 5)
  assert.equal(turn.payload.designs.find((a) => a.id !== d.id).frames.length, 6)
})

test('prototype links go to the requested screen and back', async (t) => {
  const session = await studio(t)
  const { page } = session
  await create(page, 'Prototype', 'Guides')
  await session.saved(({ d }) => d.kind === 'prototype', 'prototype')
  await click(board(page), 'Open prototype preview')
  const preview = page.locator('.preview')
  const show = preview.frameLocator('iframe')
  await show.getByRole('button', { name: 'View session' }).click()
  await show.getByRole('heading', { name: 'After hours' }).waitFor()
  await show.getByRole('button', { name: 'All sessions' }).click()
  await show.getByRole('heading', { name: 'Listening sessions' }).waitFor()
  await click(preview, 'Exit preview')
  await preview.waitFor({ state: 'hidden' })
})

test('reusable styles and linked reference images stay in the workspace while only image references reach chat', async (t) => {
  const session = await studio(t)
  const { page } = session
  await board(page).locator('.frame-title span').dblclick()
  const inspector = page.locator('.inspector')
  await inspector.waitFor()
  await select(page, 'h1[data-s="headline"]')
  await inspector.getByPlaceholder('Save style as…').fill('Display')
  await click(inspector, 'Save style')
  await session.saved(({ w }) => w.data.styles.some((style) => style.name === 'Display'), 'saved style')
  const style = session.read().w.data.styles[0]
  await click(inspector, style.name)
  await session.saved(
    ({ d }) => /background-color: (rgb\(255, 76, 27\)|#ff4c1b)/.test(d.frames[0].html),
    'applied workspace style',
  )
  await click(inspector, 'Close inspector')
  await click(page, 'Insert')
  await click(page, 'Reference images')
  const library = page.getByRole('dialog', { name: 'Reference images' })
  await click(library, 'Import image')
  await click(library, 'ridge.jpg')
  const { w } = await session.saved(
    ({ w, d }) =>
      w.data.assets.length === 1 && d.frames[0].html.includes('@asset(' + w.data.assets[0].id + ')'),
    'reference image',
  )
  const [asset] = w.data.assets
  assert.match(asset.data, /^data:image\/jpeg;base64,/)
  await showChat(page)
  await ask(page, 'What is on this canvas?')
  await session.saved(
    ({ thread }) => thread.messages.length === 2 && thread.messages[1].role === 'assistant',
    'reply',
  )
  const [turn] = await session.turns()
  assert.deepEqual(
    turn.payload.assets.find((a) => a.id === asset.id),
    { id: asset.id, name: 'ridge.jpg' },
  )
  assert.doesNotMatch(JSON.stringify(turn.payload), /data:image|;base64,/)
})

test('An opt-in project file restores designs with fresh chats after leaving the library', async (t) => {
  const session = await studio(t)
  const { page } = session
  const original = session.read().state
  await click(page, 'Toggle sidebar')
  await click(page.locator('.sidebar'), 'Settings')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await click(settings, 'General')
  await settings.getByLabel('Save copies in new projects').check()
  await click(settings, 'Done')
  await addFolder(page, 'New project')
  const opened = await session.saved(({ w }) => w.name === 'Main', 'new project')
  assert.equal(opened.state.projects.at(-1).name, 'New app')
  await create(page, 'Poster', 'A new poster')
  const made = await session.saved(({ d }) => d.name === 'A new poster', 'saved poster')
  await click(page.locator('.sidebar'), 'Settings')
  await click(settings, 'General')
  await settings.getByLabel('Save copies in new projects').uncheck()
  await click(settings, 'Done')
  const restarted = await session.relaunch(original)
  await click(restarted, 'Toggle sidebar')
  await addFolder(restarted, 'Open project')
  const restored = await session.saved(({ d }) => d.id === made.d.id, 'restored poster')
  assert.equal(restored.state.projects.at(-1).storage, 'local')
  assert.deepEqual(restored.d, made.d)
  assert.notEqual(restored.thread.id, made.thread.id)
  assert.equal(restored.thread.designId, restored.d.id)
})

test('repository workspaces are isolated, reopen without duplication and preserve edits across chats', async (t) => {
  const session = await studio(t)
  const { page } = session
  await click(page, 'Toggle sidebar')
  await addFolder(page, 'Open project')
  const main = await session.saved(
    ({ w, state }) => w.name === 'Main' && state.projects.length === 2,
    'linked repository',
  )
  await click(page.locator('.sidebar'), 'Import design')
  await click(page.getByRole('dialog', { name: 'Import design' }), 'Choose file')
  const imported = await session.saved(({ d }) => d.name === 'sample', 'local import')
  const linked = spaceRow(page, main.w.id)
  assert.equal(await linked.getAttribute('title'), 'Sample repository\n' + main.state.projects[1].path)
  await rowAction(linked, 'New folder')
  const picker = page.getByRole('dialog')
  assert.equal(await picker.getByLabel('Design system', { exact: true }).inputValue(), '')
  await createFolder(page, 'Campaign')
  await create(page, 'Poster', 'Campaign')
  const second = await session.saved(({ w }) => w.name === 'Campaign', 'second workspace')
  assert.notEqual(second.w.id, main.w.id)
  assert.equal(second.w.data.designs.length, 1)
  assert.equal(second.d.kind, 'poster')
  await rowAction(designRow(page, second.d.id), 'New chat')
  await ask(page, 'Describe this workspace.')
  await session.saved(
    ({ thread }) => thread.messages.length === 2 && thread.messages[1].role === 'assistant',
    'poster chat',
  )
  const [turn] = await session.turns()
  assert.equal(turn.payload.designs.length, 1)
  assert.equal(turn.payload.designs[0].kind, 'poster')
  assert.doesNotMatch(JSON.stringify(turn.payload), /Isolated sample|Sample repository/)
  await designRow(page, imported.d.id).click()
  const restored = await session.saved(({ w }) => w.id === main.w.id, 'first workspace')
  assert.deepEqual(restored.w.data, imported.w.data)
  assert.equal(restored.thread.id, imported.thread.id)
  await designRow(page, second.d.id).click()
  await session.saved(({ w }) => w.id === second.w.id, 'poster workspace')
  await addFolder(page, 'Open project')
  const reopened = await session.saved(({ w }) => w.id === main.w.id, 'existing repository')
  assert.equal(reopened.state.projects.length, 2)
  assert.equal(reopened.state.projects[1].storage, 'local')
  session.assertSourceUnchanged()
  await click(page.locator('.sidebar'), 'Settings')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await click(settings, 'General')
  const file = join(main.state.projects[1].path, 'sorolla.json')
  const toggle = settings.getByLabel('Save a copy in this project')
  await toggle.check()
  await session.saved(({ state }) => state.projects[1].storage === 'file', 'file copy enabled')
  const snapshot = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(snapshot.workspaces.length, 2)
  assert.equal(snapshot.workspaces[0].data.designs[0].name, 'sample')
  assert.equal(snapshot.workspaces[1].chats, undefined)
  await toggle.uncheck()
  await session.saved(({ state }) => state.projects[1].storage === 'local', 'file copy disabled')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), snapshot)
  assert.equal(reopened.state.projects.find((p) => p.name === 'Sample repository').workspaces.length, 2)
})

test('double-click edits text, pencil sketches stay separate from shape layers, frame drags add custom boards', async (t) => {
  const session = await websiteStudio(t)
  const { page } = session
  const p = await point(page, 'h1[data-s="headline"]')
  await page.mouse.dblclick(p.x, p.y)
  const editor = page.getByRole('dialog', { name: 'Edit text' })
  await editor.getByRole('textbox', { name: 'Edit text' }).fill('Design the route')
  await editor.getByRole('button', { name: 'Save' }).click()
  await session.saved(({ d }) => d.frames[0].html.includes('Design the route'), 'edited heading')
  const lead = board(page)
  const box = await lead.boundingBox()
  await click(page, 'Pencil')
  await drag(page, { x: box.x + 100, y: box.y + 100 }, 42, 37)
  await session.saved(
    ({ d }) => d.frames[0].sketches?.length === 1 && !d.frames[0].html.includes('<polyline'),
    'reference sketch',
  )
  await lead.locator('.sketch-overlay polyline').waitFor({ state: 'attached' })
  await click(page, 'Insert')
  await click(page, 'Shape')
  await drag(page, { x: box.x + 180, y: box.y + 140 }, 80, 36)
  await session.saved(({ d }) => d.frames[0].html.includes('border-radius: 0'), 'rectangle layer')
  await click(page, 'Frame')
  await drag(page, { x: box.x + 40, y: box.y - 104 }, 96, 60)
  const { d } = await session.saved(({ d }) => d.frames.length === 7, 'custom-size artboard')
  assert.ok(d.frames[6].w > d.frames[6].h && d.frames[6].w < 1440)
  assert.deepEqual(await session.turns(), [])
})

test('a comment can use its own model without changing the one the chat uses', async (t) => {
  const session = await websiteStudio(t)
  const { page } = session
  const before = (await session.saved(({ d }) => d.frames.length, 'design')).thread
  await click(page.locator('.toolbar'), 'Show comments')
  const list = page.getByRole('dialog', { name: 'Comments' })
  await click(list, 'Add comment')
  await select(page, 'h1')
  const note = page.getByRole('dialog', { name: 'Comment' })
  await note.getByRole('textbox').fill('Try a shorter headline')
  await chooseDesignModel(note, 'Claude', 'claude-opus-5-6')
  // Escape belongs to the open menu first. The unsent note stays.
  await click(note, 'Design model')
  await page.keyboard.press('Escape')
  await note.getByRole('searchbox').waitFor({ state: 'hidden' })
  assert.equal(await note.getByRole('textbox').inputValue(), 'Try a shorter headline')
  await click(note, 'Send comment')
  const { thread } = await session.saved(
    ({ thread }) => thread.messages[1]?.role === 'assistant',
    'reply to the comment',
  )
  const turns = await session.turns()
  assert.equal(turns.length, 1)
  assert.equal(turns[0].provider, 'Claude')
  assert.equal(turns[0].model, 'claude-opus-5-6')
  assert.equal(thread.messages[1].provider, 'Claude')
  assert.equal(thread.provider, before.provider)
  assert.equal(thread.model, before.model)
  // The next comment starts from the chat's model again.
  await select(page, 'strong')
  assert.equal(
    await note.getByTitle('Design model', { exact: true }).getAttribute('data-provider'),
    before.provider,
  )
})

test('multiple comments stay anchored to real elements and can be sent together without unrelated pins', async (t) => {
  const session = await websiteStudio(t)
  const { page } = session
  const notes = [
    ['h1', 'Try a shorter headline'],
    ['strong', 'Make this logo larger'],
  ]
  for (const [selector, body] of notes) {
    await page.keyboard.press('c')
    await select(page, selector)
    const modal = page.getByRole('dialog', { name: 'Comment' })
    await modal.getByRole('textbox').fill(body)
    await modal.getByRole('button', { name: 'Save note' }).click()
  }
  const { d } = await session.saved(({ d }) => d.frames[0].pins.length === 2, 'two anchored comments')
  assert.deepEqual(await session.turns(), [], 'saving notes stays local')
  const [frame] = d.frames
  assert.equal(frame.pins[0].target, 'headline')
  assert.notEqual(frame.pins[0].target, frame.pins[1].target)
  assert.equal(await board(page).locator('.pin').count(), 2)
  const pin = board(page).getByTitle(notes[0][1])
  const before = await pin.boundingBox()
  // Comment stays on after a note, so return to the pointer before moving anything.
  await page.keyboard.press('v')
  const heading = await point(page, 'h1')
  await freeDrag(page, { x: heading.x + 44, y: heading.y }, 24, -15)
  await until(async () => {
    const now = await pin.boundingBox()
    return Math.abs(now.x - before.x - 24) < 2 && Math.abs(now.y - before.y + 15) < 2
  }, 'comment following moved heading')
  await click(page, 'Show comments')
  const dialog = page.getByRole('dialog', { name: 'Comments' })
  await dialog.getByText(notes[0][1], { exact: true }).click()
  assert.equal(await dialog.locator('input:checked').count(), 1)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await click(page, 'Show comments')
  await dialog.waitFor()
  assert.equal(
    await dialog.locator('input:checked').count(),
    0,
    'discarded selections must not be sent later',
  )
  assert.ok(await dialog.getByTitle('Send selected').isDisabled())
  for (const [, body] of notes) await dialog.getByText(body, { exact: false }).click()
  await click(dialog, 'Send selected')
  await session.saved(
    ({ thread }) => thread.messages.length === 2 && thread.messages[1].role === 'assistant',
    'batched comments',
  )
  const [turn] = await session.turns()
  assert.deepEqual(
    turn.payload.comments.map((note) => note.body),
    notes.map(([, text]) => text),
  )
  assert.deepEqual(
    turn.payload.comments.map((note) => note.target),
    frame.pins.map((note) => note.target),
  )
  assert.ok(turn.payload.comments.every((note) => note.frame === frame.id))
})

test('save failures keep the last good file and pending edits until the Cmd+S action succeeds', async (t) => {
  const session = await studio(t)
  const { page } = session
  const initial = await session.saved(({ d }) => d.kind === 'slides', 'starter design')
  const heading = 'h1[data-s="headline"]'
  const start = await point(page, heading)
  const toast = page.locator('.toast')
  await session.blockWrites(true)
  try {
    await freeDrag(page, start, 27, -15)
    await toast.filter({ hasText: 'Could not save changes' }).waitFor()
    assert.deepEqual(
      session.read().w.data,
      initial.w.data,
      'failed autosave must leave previous file intact',
    )
    // Invoke the native menu item bound to Cmd+S, even in a hidden test window.
    await session.menu('Cmd+S')
    await toast.filter({ hasText: 'Storage failure 2' }).waitFor()
    assert.match(await toast.innerText(), /Could not save changes/)
    assert.doesNotMatch(await toast.innerText(), /Saved on this Mac/)
    assert.deepEqual(session.read().w.data, initial.w.data, 'manual save failure must not overwrite data')
    await until(
      async () => Math.abs((await point(page, heading)).x - start.x - 27) < 2,
      'pending edit still on canvas',
    )
  } finally {
    await session.blockWrites(false)
    await session.menu('Cmd+S')
  }
  await toast.filter({ hasText: 'Saved on this Mac' }).waitFor()
  const restored = await session.saved(
    ({ d }) => d.frames[0].html.includes('translate:'),
    'retry after recovery',
  )
  const reopened = await session.relaunch()
  assert.deepEqual(session.read().w.data, restored.w.data)
  assert.ok(Math.abs((await point(reopened, heading)).x - start.x - 27) < 2)
})

test('a blank deck and a new design from chat coexist, remain editable and survive relaunch', async (t) => {
  const session = await studio(t)
  const { page } = session
  await blankSlides(page)
  const blank = await session.saved(({ d }) => d.name === 'Untitled slides', 'blank presentation')
  assert.equal(blank.d.kind, 'slides')
  assert.equal(blank.d.frames.length, 1)
  assert.equal((await inside(page, 'body[data-s]').innerText()).trim(), '')
  const rail = page.locator('.rail')
  assert.equal(await rail.locator('.thumb').count(), 1)
  await showChat(page)
  const panel = page.getByLabel('Design chat')
  await click(panel, 'New chat')
  const idea = 'Create a deck about the coast'
  await ask(page, idea)
  const generated = await session.saved(
    ({ d, thread }) => d.name === 'Coastal escapes' && thread.messages.at(-1)?.creation?.id === d.id,
    'generated deck opens on reply',
  )
  assert.equal(generated.thread.designId, generated.d.id)
  assert.equal(generated.d.kind, 'slides')
  assert.equal(generated.d.frames.length, 2)
  assert.equal(generated.w.data.designs.length, blank.w.data.designs.length + 1)
  for (const previous of blank.w.data.designs) {
    assert.deepEqual(
      generated.w.data.designs.find((d) => d.id === previous.id),
      previous,
    )
  }
  assert.equal(await panel.getByTitle('Add design').count(), 0)
  await panel.getByTitle('Open design').waitFor()
  await click(panel, 'Preview design')
  const preview = page.locator('.preview')
  await preview.frameLocator('iframe').getByRole('heading', { name: 'Coastal escapes' }).waitFor()
  await page.keyboard.press('ArrowRight')
  await preview.frameLocator('iframe').getByText('Routes', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'hidden' })
  assert.deepEqual(session.read().w.data, generated.w.data, 'preview does not modify existing work')
  assert.equal(await rail.locator('.thumb').count(), 2)
  assert.ok(await page.getByTitle('Present', { exact: true }).isEnabled())
  assert.ok(await rail.getByTitle('Add slide', { exact: true }).isEnabled())
  const [cover] = generated.d.frames
  const pos = await point(page, 'h1[data-s]', cover.id)
  await page.mouse.dblclick(pos.x, pos.y)
  const editor = page.getByRole('dialog', { name: 'Edit text' })
  const edited = 'Summer by the sea'
  await editor.getByRole('textbox', { name: 'Edit text' }).fill(edited)
  await editor.getByRole('button', { name: 'Save' }).click()
  await session.saved(({ d }) => d.frames[0].html.includes(edited), 'edited generated slide')
  await click(panel, 'New chat')
  const followup = 'What changed on this slide?'
  await ask(page, followup)
  await session.saved(
    ({ thread }) =>
      thread.messages[0]?.text === followup &&
      thread.messages.length === 2 &&
      thread.messages[1].role === 'assistant',
    'second chat',
  )
  const [first, second] = await session.turns()
  assert.equal(first.payload.active, blank.d.id)
  assert.equal(second.payload.active, generated.d.id)
  assert.notEqual(first.id, second.id)
  assert.deepEqual(
    second.payload.conversation.map((m) => m.text),
    [followup],
  )
  assert.ok(second.payload.designs.find((d) => d.id === generated.d.id).frames[0].html.includes(edited))
  assert.ok(second.payload.designs.some((d) => d.id === blank.d.id))
  if (await page.locator('#sidebar').isVisible()) await click(page, 'Toggle sidebar')
  await click(panel, 'Switch chat')
  await click(panel, generated.thread.name)
  await session.saved(({ thread }) => thread.id === generated.thread.id, 'original chat')
  await click(panel, 'Open design')
  await inside(page, 'h1', cover.id).filter({ hasText: edited }).waitFor()
  assert.equal(
    session.read().w.data.designs.length,
    generated.w.data.designs.length,
    'open cannot duplicate the deck',
  )
  const reopened = await session.relaunch()
  await inside(reopened, 'h1', cover.id).filter({ hasText: edited }).waitFor()
  await click(reopened.locator('.tabs'), 'Untitled slides')
  const after = await session.saved(({ d }) => d.id === blank.d.id, 'return to original blank deck')
  assert.deepEqual(after.d, blank.d)
})

test('repository styles from a local scan follow new slides, chat and layouts across restart', async (t) => {
  const session = await studio(t)
  const { page } = session
  await click(page, 'Toggle sidebar')
  await addFolder(page, 'Open project')
  const { state } = await session.saved(({ state }) => state.projects.length === 2, 'linked repository')
  const dir = state.projects[1].path
  const source = join(dir, 'theme.css')
  const sample =
    ':root{--accent:#bc1a73;--background:#fcfbef;--text:#312354;--radius:12px;--space:6px} h1{font-family:Georgia;}'
  writeFileSync(source, sample)
  await create(page, 'Poster', 'Notice')
  await click(page, 'Design menu')
  await click(page.locator('.design-popover'), 'Design system')
  const dialog = page.getByRole('dialog', { name: 'Design system' })
  await dialog.waitFor()
  await dialog.getByRole('button', { name: /^Code / }).click()
  await dialog.getByText(/files? scanned/).waitFor()
  await dialog.getByRole('button', { name: 'Set up by hand' }).click()
  await until(
    async () =>
      (await dialog.getByLabel('accent value', { exact: true }).inputValue()).toLowerCase() === '#bc1a73',
    'extracted palette',
  )
  await click(dialog, 'Save system')
  const saved = await session.saved(({ w }) => !!w.data.brand, 'saved brand')
  assert.equal(saved.w.data.brand.follow, true)
  assert.equal(saved.w.data.brand.font, 'Georgia')
  await create(page, 'Slides', 'Identity')
  const deck = await session.saved(({ d }) => d.kind === 'slides', 'branded presentation')
  assert.ok(deck.d.frames.every((f) => f.html.toLowerCase().includes('#bc1a73')))
  assert.equal(
    await inside(page, 'h1').evaluate((el) => getComputedStyle(el).fontFamily.split(',')[0]),
    'Georgia',
  )
  await click(page, 'Add slide')
  const extended = await session.saved(({ d }) => d.frames.length === 4, 'new matching layout')
  assert.match(extended.d.frames[1].html, /bc1a73/i)
  await showChat(page)
  await ask(page, 'What is our design system?')
  await session.saved(({ thread }) => thread.messages.length === 2, 'brand context')
  const [turn] = await session.turns()
  const { kit, ...styles } = saved.w.data.brand
  const { references, ...shared } = turn.payload.designSystem
  assert.deepEqual(shared, styles)
  assert.match(references, /--accent: #bc1a73/i)
  assert.equal(JSON.stringify(turn.payload).includes('theme.css'), false)
  assert.equal(readFileSync(source, 'utf8'), sample)
  await session.relaunch()
  assert.deepEqual(session.read().w.data.brand, saved.w.data.brand)
})

test('closing a tab preserves the design and sidebar search reopens it', async (t) => {
  const session = await studio(t)
  const { page } = session
  await create(page, 'Slides', 'Lookbook')
  await click(page, 'Close tab · Lookbook')
  const closed = await session.saved(
    ({ d, w }) => d.name === 'Forma' && w.data.designs.length === 2,
    'previous tab selected',
  )
  assert.equal(closed.w.data.designs.length, 2)
  await showSidebar(page)
  await click(page, 'Search')
  const input = page.getByRole('dialog').getByRole('textbox')
  await input.fill('Lookbook')
  await input.press('Enter')
  await page.locator('.tab.chosen').filter({ hasText: 'Lookbook' }).waitFor()
  const open = await session.saved(({ d }) => d.name === 'Lookbook', 'reopened tab')
  assert.equal(open.w.hidden.length, 0)
  await click(page, 'Back')
  await page.locator('.tab.chosen').filter({ hasText: 'Forma' }).waitFor()
  await click(page, 'Forward')
  await page.locator('.tab.chosen').filter({ hasText: 'Lookbook' }).waitFor()
})

test('a standalone deck borrows a folder palette, applies it to new layouts, and keeps its workspace', async (t) => {
  const session = await studio(t)
  const { page } = session
  const start = await session.saved(({ d }) => d.kind === 'slides', 'original workspace')
  await create(page, 'Slides', 'Untitled slides', { blank: true })
  await click(page, 'Design menu')
  await click(page.locator('.design-popover'), 'Design system')
  const modal = page.getByRole('dialog', { name: 'Design system' })
  await modal.waitFor()
  await modal.getByRole('button', { name: /^Code / }).click()
  await modal.getByText('Only style values, names and component patterns', { exact: false }).waitFor()
  await modal.getByRole('button', { name: 'Set up by hand' }).click()
  assert.equal(
    (await modal.getByLabel('accent value', { exact: true }).inputValue()).toLowerCase(),
    '#146ead',
  )
  // The repository name is not filled in, because the system name is sent with chat.
  assert.equal(await modal.getByLabel('System name').inputValue(), 'Untitled system')
  await modal.getByLabel('System name').fill('Sample repository')
  await click(modal, 'Apply to design')
  const state = await session.saved(
    ({ d }) => d.name === 'Untitled slides' && d.useSystem,
    'styled standalone deck',
  )
  assert.equal(state.w.id, start.w.id)
  assert.equal(state.state.projects.length, 1)
  assert.equal(state.w.data.brand.name, 'Sample repository')
  await click(page, 'Insert layout')
  await click(page, 'Studio cover')
  const extended = await session.saved(({ d }) => d.frames.length === 2, 'template based on preview')
  assert.match(extended.d.frames[1].html, /Sample repository/)
  const circle = inside(page, 'svg')
  await circle.waitFor()
  assert.equal(await circle.evaluate((el) => getComputedStyle(el).color), 'rgb(20, 110, 173)')
  await create(page, 'Slides', 'Different direction', { follow: false })
  await click(page, 'Insert layout')
  await click(page, 'Key figure')
  const separate = await session.saved(
    ({ d }) => d.name === 'Different direction' && d.frames.length === 4,
    'one-off style override',
  )
  assert.doesNotMatch(separate.d.frames[1].html, /Sample repository|data-sorolla-brand/)
  session.assertSourceUnchanged()
  assert.deepEqual(await session.turns(), [])
})

const chatRow = (page, id) => page.locator('.sidebar .sb-row[data-chat="' + id + '"]')
const designRow = (page, id) => page.locator('.sidebar [data-row="design-' + id + '"]')
const spaceRow = (page, id) => page.locator('.sidebar [data-row="workspace-' + id + '"]')
async function rowAction(row, name) {
  await row.click({ button: 'right' })
  await row.page().getByRole('menuitem', { name, exact: true }).click()
}
async function addFolder(page, name) {
  await click(page.locator('.sidebar'), 'Add folder')
  await page.getByRole('menuitem', { name, exact: true }).click()
}
const workspaceById = (state, id) => state.projects.flatMap((p) => p.workspaces).find((w) => w.id === id)

async function prepareMove(session) {
  const { page } = session
  const source = await session.saved(({ d }) => d.kind === 'slides', 'original workspace')
  await click(page, 'Toggle sidebar')
  await addFolder(page, 'New folder')
  await createFolder(page, 'Campaign')
  await create(page, 'Poster', 'Campaign')
  const destination = await session.saved(({ w }) => w.name === 'Campaign', 'destination workspace')
  await designRow(page, source.d.id).click()
  await session.saved(({ w }) => w.id === source.w.id, 'return to original workspace')
  await rowAction(designRow(page, source.d.id), 'Show chats')
  await showChat(page)
  const panel = page.getByLabel('Design chat')
  await panel.waitFor()
  return { source, destination, panel, row: chatRow(page, source.thread.id) }
}

test('sidebar has a static title, a new design action and matching provider marks on the toolbar and composer', async (t) => {
  const session = await studio(t)
  const { page } = session
  await click(page, 'Toggle sidebar')
  const sidebar = page.locator('.sidebar')
  await sidebar.getByRole('heading', { name: 'Sorolla', exact: true }).waitFor()
  assert.equal(await sidebar.locator('h1 button, button h1, h1[role=button]').count(), 0)
  assert.equal(await sidebar.getByTitle('Sorolla menu').count(), 0)
  assert.doesNotMatch(await sidebar.innerText(), /Accounts & settings/i)
  await click(sidebar, 'New design')
  await click(page.getByRole('dialog', { name: 'New design' }), 'Close')
  await showChat(page)
  const panel = page.getByLabel('Design chat')
  const composer = panel.getByTitle('Choose model', { exact: true }).locator('.cp-mark')
  for (const provider of [...harnesses, 'Codex']) {
    await chooseHarness(panel, provider)
    await composer.waitFor({ state: 'visible' })
    assert.equal(await composer.getAttribute('data-name'), provider)
    await composer.evaluate((img) => img.decode())
    assert.ok(await composer.evaluate((img) => img.naturalWidth > 0))
  }
  assert.deepEqual(await session.turns(), [])
})

test('drag chat to a workspace preserves history, draft and provider while future edits use the destination design', async (t) => {
  const session = await studio(t)
  const { page } = session
  const { source, destination, panel, row } = await prepareMove(session)
  await chooseHarness(panel, 'Claude')
  await chooseCatalogModel(panel, 'claude-opus-5-6')
  await select(page, 'h1[data-s="headline"]')
  await askSelection(page)
  await ask(page, 'Shorten this headline')
  const edited = await session.saved(
    ({ d, thread }) => thread.messages[1]?.applied && d.frames[0].html.includes('Shape the sound'),
    'edited source design',
  )
  await ask(page, 'Create a deck for the journey')
  await panel.getByTitle('Open design').waitFor()
  const draft = 'Describe the current poster'
  const composer = panel.getByLabel('Message', { exact: true })
  await composer.fill(draft)
  const original = await session.saved(({ thread }) => thread.draft === draft, 'draft saved before drag')
  assert.ok(original.thread.messages[0].target)
  assert.ok(original.thread.messages[1].proposals.length)
  assert.equal(original.thread.messages[3].creation.id, original.d.id)
  assert.notEqual(original.d.id, source.d.id)
  assert.deepEqual(
    original.w.data.designs.find((d) => d.id === source.d.id),
    edited.d,
  )
  await click(panel, 'Close chat')
  // The conversation is now listed under the deck it created.
  await rowAction(designRow(page, original.d.id), 'Show chats')
  const button = row
  assert.equal(await button.evaluate((el) => el.draggable), true)
  await button.dragTo(spaceRow(page, destination.w.id))
  const moved = await session.saved(
    ({ w, thread }) => w.id === destination.w.id && thread.id === original.thread.id,
    'dropped chat selected at destination',
  )
  assert.deepEqual(moved.w.data, destination.w.data)
  assert.ok(moved.w.chats.some((c) => c.id === destination.thread.id))
  assert.equal(moved.w.chats.filter((c) => c.id === original.thread.id).length, 1)
  assert.deepEqual(moved.thread.messages, original.thread.messages)
  assert.equal(moved.thread.provider, 'Claude')
  assert.equal(moved.thread.model, 'claude-opus-5-6')
  assert.equal(moved.thread.draft, draft)
  const previous = workspaceById(moved.state, source.w.id)
  assert.deepEqual(previous.data, original.w.data, 'both changes stay at the source')
  assert.equal(previous.chats.length, 1)
  assert.equal(previous.thread, previous.chats[0].id)
  assert.notEqual(previous.thread, moved.thread.id)
  assert.deepEqual(previous.chats[0].messages, [])
  assert.equal(previous.chats[0].draft, '')
  await panel.waitFor({ state: 'visible' })
  assert.equal(await composer.inputValue(), draft)
  assert.match(await panel.innerText(), /Shortened the headline/)
  assert.match(await panel.innerText(), /Review this deck/)
  for (const action of [
    'Apply changes',
    'Undo changes',
    'Redo changes',
    'Preview design',
    'Add design',
    'Restore design',
    'Open design',
  ]) {
    assert.equal(await panel.getByTitle(action, { exact: true }).count(), 0)
  }
  assert.equal((await session.turns()).length, 2, 'moving does not send anything')
  await click(panel, 'Send')
  await session.saved(
    ({ thread }) => thread.messages.length === 6 && thread.messages.at(-1).role === 'assistant',
    'reply from the destination workspace',
  )
  const turns = await session.turns()
  assert.equal(turns.length, 3)
  const { payload, provider, model: chosen } = turns[2]
  assert.equal(provider, 'Claude')
  assert.equal(chosen, 'claude-opus-5-6')
  assert.equal(payload.active, destination.d.id)
  assert.deepEqual(
    payload.designs.map((d) => d.id),
    [destination.d.id],
  )
  assert.equal(payload.designs[0].frames[0].html, destination.d.frames[0].html)
  assert.equal(payload.conversation.at(-1).text, draft)
  assert.deepEqual(
    payload.conversation.slice(0, -1).map((message) => message.text),
    original.thread.messages.map((message) => message.text),
  )
  assert.ok(payload.conversation.slice(0, -1).every((message) => message.previousWorkspace === true))
  assert.equal(payload.conversation.at(-1).previousWorkspace, undefined)
  assert.ok(payload.conversation.every((message) => !message.target))
  assert.deepEqual(payload.comments, [])
  for (const id of previous.data.designs.flatMap((d) => [d.id, ...d.frames.map((frame) => frame.id)])) {
    assert.ok(!JSON.stringify(payload).includes(id), 'previous frame IDs stay local')
  }
  await session.relaunch()
  const restored = session.read()
  assert.equal(restored.w.id, destination.w.id)
  assert.equal(restored.thread.id, original.thread.id)
  assert.equal(restored.thread.messages.length, 6)
  assert.deepEqual(workspaceById(restored.state, source.w.id), previous)
})

test('move chat by keyboard across repositories keeps the active source conversation intact', async (t) => {
  const session = await studio(t)
  const { page } = session
  const local = await session.saved(({ d }) => d.kind === 'slides', 'local workspace')
  await click(page, 'Toggle sidebar')
  await addFolder(page, 'Open project')
  await session.saved(({ w }) => w.name === 'Main', 'linked workspace')
  await create(page, 'Poster', 'Notice')
  const linked = await session.saved(
    ({ w, d }) => w.name === 'Main' && d.name === 'Notice',
    'linked design',
  )
  await showChat(page)
  const panel = page.getByLabel('Design chat')
  await panel.getByLabel('Message', { exact: true }).fill('Unsent notes')
  await click(panel, 'New chat')
  const activeSource = await session.saved(({ w }) => w.chats.length === 2, 'second source chat')
  const row = chatRow(page, linked.thread.id)
  await rowAction(designRow(page, linked.d.id), 'Show chats')
  await row.focus()
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Move to folder…' }).focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Move to folder' })
  await dialog.waitFor()
  const search = dialog.getByLabel('Find folder')
  assert.ok(await search.evaluate((el) => el === document.activeElement))
  await page.keyboard.type('Missing project')
  await dialog.getByText('No matching folders').waitFor()
  await search.fill('Studio')
  const destination = dialog.getByTitle('Local / Studio', { exact: true })
  await destination.waitFor()
  await page.keyboard.press('Tab')
  assert.ok(await destination.evaluate((el) => el === document.activeElement))
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  const moved = await session.saved(
    ({ w, thread }) => w.id === local.w.id && thread.id === linked.thread.id,
    'keyboard transfer',
  )
  const prior = workspaceById(moved.state, linked.w.id)
  assert.deepEqual(prior.chats, [activeSource.thread])
  assert.equal(prior.thread, activeSource.thread.id)
  assert.equal(moved.thread.draft, 'Unsent notes')
  assert.deepEqual(moved.w.data, local.w.data)
  assert.deepEqual(prior.data, linked.w.data)
  assert.deepEqual(await session.turns(), [])
  session.assertSourceUnchanged()
})

test('move chat guards reject a same-workspace drop and disable transfers until a pending reply finishes', async (t) => {
  const session = await studio(t)
  const { page } = session
  const { source, destination, panel, row } = await prepareMove(session)
  const thread = row
  const move = page.getByRole('menuitem', { name: 'Move to folder…' })
  const before = session.read().w
  await thread.dragTo(spaceRow(page, source.w.id))
  await page.waitForTimeout(400)
  assert.deepEqual(session.read().w, before)
  await ask(page, 'Wait for review')
  await panel.getByTitle('Stop', { exact: true }).waitFor()
  await row.click({ button: 'right' })
  assert.ok(await move.isDisabled())
  await page.keyboard.press('Escape')
  assert.equal(await thread.evaluate((el) => el.draggable), false)
  await thread.dragTo(spaceRow(page, destination.w.id))
  assert.equal(session.read().w.id, source.w.id)
  await session.finish()
  const completed = await session.saved(
    ({ thread }) => thread.messages.at(-1)?.role === 'assistant',
    'reply completed in original workspace',
  )
  assert.equal(completed.thread.id, source.thread.id)
  assert.equal(completed.w.id, source.w.id)
  assert.deepEqual(workspaceById(completed.state, destination.w.id), destination.w)
  await until(() => thread.evaluate((el) => el.draggable), 'move re-enabled')
  await row.click({ button: 'right' })
  assert.ok(await move.isEnabled())
  assert.equal((await session.turns()).length, 1)
})

test('a reply arriving after a folder switch updates only the original design and its undo history', async (t) => {
  const session = await studio(t)
  const { page } = session
  const { source, destination, panel } = await prepareMove(session)
  const heading = 'h1[data-s="headline"]'
  await select(page, heading, source.d.frames[0].id)
  await askSelection(page)
  await ask(page, 'Wait for review')
  await panel.getByText('Preparing review').waitFor()
  await designRow(page, destination.d.id).click()
  const active = await session.saved(({ w }) => w.id === destination.w.id, 'other folder')
  await session.finish()
  const finished = await session.saved(
    ({ state }) =>
      workspaceById(state, source.w.id).chats.find((c) => c.id === source.thread.id)?.messages[1]?.applied,
    'background edit',
  )
  assert.deepEqual(finished.w, active.w)
  assert.equal(await panel.getByTitle('Undo changes').count(), 0)
  await designRow(page, source.d.id).click()
  await inside(page, heading, source.d.frames[0].id).filter({ hasText: 'Shape the sound' }).waitFor()
  await select(page, heading, source.d.frames[0].id)
  await page.keyboard.press('Meta+z')
  const undone = await session.saved(({ d }) => d.frames[0].html === source.d.frames[0].html, 'folder undo')
  assert.deepEqual(undone.w.data, source.w.data)
  assert.deepEqual(workspaceById(undone.state, destination.w.id), active.w)
  assert.equal((await session.turns()).length, 1)
})

async function openComposer(session) {
  const { page } = session
  await showChat(page)
  const panel = page.getByLabel('Design chat')
  const composer = panel.getByLabel('Message', { exact: true })
  await composer.waitFor()
  assert.doesNotMatch(await panel.innerText(), /Sends this chat and workspace HTML/i)
  return { panel, composer }
}

test('composer dictation and audio-file transcripts remain editable and never send automatically', async (t) => {
  const session = await studio(t)
  const { panel, composer } = await openComposer(session)
  await composer.fill('My introduction')
  await click(panel, 'Chat tools')
  await click(panel, 'Voice language')
  await click(panel, 'Español')
  await click(panel, 'Dictate')
  await panel.getByTitle('Finish dictation', { exact: true }).waitFor()
  await until(
    async () =>
      (await panel.innerText()).includes('Partial text') ||
      (await composer.inputValue()).includes('Partial text'),
    'interim dictation',
  )
  await click(panel, 'Finish dictation')
  await until(
    async () => (await composer.inputValue()).includes('Synthetic audio transcript'),
    'voice draft',
  )
  const draft = await composer.inputValue()
  assert.match(draft, /^My introduction/)
  assert.doesNotMatch(draft, /Partial text/)
  await composer.fill('Revised introduction')
  await click(panel, 'Chat tools')
  await click(panel, 'Transcribe audio')
  await until(
    async () => (await composer.inputValue()).includes('Synthetic audio transcript'),
    'file transcript',
  )
  const fileDraft = await composer.inputValue()
  assert.match(fileDraft, /^Revised introduction/)
  await session.saved(({ thread }) => thread.draft === fileDraft, 'transcript retained as a draft')
  const [start, finish, file] = await session.voiceEvents()
  assert.equal(start.action, 'start')
  assert.equal(start.file, false)
  assert.equal(start.locale, 'es-ES')
  assert.equal(finish.action, 'end')
  assert.equal(finish.id, start.id)
  assert.equal(finish.discard, false)
  assert.equal(file.action, 'start')
  assert.equal(file.file, true)
  assert.equal(file.locale, 'es-ES')
  assert.equal(session.read().thread.messages.length, 0)
  assert.deepEqual(await session.turns(), [])
})

test('composer dictation cancellation and switching chats discard partial audio while preserving typed drafts', async (t) => {
  const session = await studio(t)
  const { panel, composer } = await openComposer(session)
  const draft = 'Keep this typed text'
  await composer.fill(draft)
  const original = await session.saved(({ thread }) => thread.draft === draft, 'typed text')
  await click(panel, 'Dictate')
  await click(panel, 'Cancel dictation')
  await panel.getByTitle('Dictate', { exact: true }).waitFor()
  assert.equal(await composer.inputValue(), draft)
  await click(panel, 'Dictate')
  await panel.getByTitle('Finish dictation', { exact: true }).waitFor()
  await click(panel, 'New chat')
  await until(async () => (await session.voiceEvents()).length === 4, 'dictation ended on chat switch')
  await panel.getByTitle('Dictate', { exact: true }).waitFor()
  const events = await session.voiceEvents()
  for (const index of [0, 2]) {
    const start = events[index]
    assert.equal(start.action, 'start')
    assert.equal(start.file, false)
    assert.deepEqual(events[index + 1], { action: 'end', id: start.id, discard: true })
  }
  const changed = await session.saved(({ thread }) => thread.id !== original.thread.id, 'new chat active')
  assert.equal(await composer.inputValue(), '')
  assert.equal(changed.thread.draft, '')
  assert.equal(changed.w.chats.find((c) => c.id === original.thread.id).draft, draft)
  assert.doesNotMatch(await panel.innerText(), /Partial text|Synthetic audio transcript/)
  assert.deepEqual(await session.turns(), [])
})

const fileNote = '# Reference ideas\nUse the green ridgeline for the itinerary cover.'
async function attachFiles(panel) {
  await panel.locator('input[type=file]').setInputFiles([
    { name: 'review.md', mimeType: 'text/markdown', buffer: Buffer.from(fileNote) },
    { name: 'ridge.jpg', mimeType: 'image/jpeg', buffer: readFileSync('assets/ridge.jpg') },
  ])
  for (const name of ['review.md', 'ridge.jpg']) {
    await panel.getByTitle('Remove · ' + name, { exact: true }).waitFor()
  }
}

test('Mistral Vibe appears in Models and requires a separate choice for each chat', async (t) => {
  const { page } = await studio(t, { defaultPanels: true })
  await click(page.locator('.sidebar'), 'Settings')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await click(settings, 'Models')
  await settings.locator('section[aria-label="Vibe"][data-connection="connected"]').waitFor()
  const account = settings.getByTitle('Manage Vibe', { exact: true })
  assert.match(await account.innerText(), /Mistral Vibe/)
  await account.locator('img').evaluate((img) => img.decode())
  const provider = settings.getByLabel('Default provider')
  await provider.locator('option[value="Gemini"]').waitFor({ state: 'attached' })
  assert.equal(await provider.locator('option[value="Vibe"]').count(), 0)
})

for (const provider of harnesses) {
  test('composer uploads send Markdown and image references only once via ' + provider, async (t) => {
    const session = await studio(t)
    const { page } = session
    const { panel } = await openComposer(session)
    await chooseHarness(panel, provider)
    await attachFiles(panel)
    assert.deepEqual(await session.turns(), [])
    await ask(page, 'Review the attached files.')
    await session.saved(({ thread }) => thread.messages[1]?.role === 'assistant', 'attachment reply')
    assert.equal(await panel.locator('[title^="Remove · "]').count(), 0)
    const [turn] = await session.turns()
    assert.equal(turn.provider, provider)
    assert.equal(turn.model, catalog[provider][0])
    await panel.locator('article.cp-assistant').getByTitle(turn.model, { exact: true }).waitFor()
    const { attachments } = turn.payload
    assert.equal(attachments.length, 2)
    const image = attachments.find((item) => item.kind === 'image')
    const note = attachments.find((item) => item.kind === 'text')
    assert.ok(note.id && image.id && note.id !== image.id)
    assert.equal(note.name, 'review.md')
    assert.equal(note.text, fileNote)
    assert.equal(image.name, 'ridge.jpg')
    assert.deepEqual([image.width, image.height], [1500, 894])
    assert.ok(image.palette.length > 0)
    assert.ok(image.palette.every((value) => /^#[0-9a-f]{6}$/i.test(value)))
    assert.equal(image.preview, !metadataOnly.has(provider))
    const prompt = JSON.stringify(turn.payload)
    assert.ok(!/data:image|;base64,/.test(prompt), 'the prompt must not include image bytes')
    if (metadataOnly.has(provider)) {
      assert.deepEqual(turn.images, [], 'the text-only CLI gets colors and dimensions only')
    } else {
      assert.equal(turn.images.length, 1)
      const [uri] = turn.images
      assert.ok(/^data:image\/(?:jpeg|png);base64,/.test(uri))
      assert.ok(!prompt.includes(uri.split(',')[1].slice(0, 80)))
      const [width, height] = await page.evaluate(async (data) => {
        const thumb = new Image()
        thumb.src = data
        await thumb.decode()
        return [thumb.naturalWidth, thumb.naturalHeight]
      }, uri)
      assert.ok(width > 0 && height > 0 && width <= image.width && height <= image.height)
      assert.ok(Math.abs(width / height - image.width / image.height) < 0.02)
    }
    await ask(page, 'What else would you change?')
    await session.saved(({ thread }) => thread.messages[3]?.role === 'assistant', 'follow-up reply')
    const turns = await session.turns()
    assert.equal(turns.length, 2)
    assert.deepEqual(turns[1].images, [])
    assert.deepEqual(turns[1].payload.attachments ?? [], [])
    assert.ok(!JSON.stringify(turns[1].payload).includes('Use the green ridgeline'))
  })
}

test('composer uploads stay with the draft chat and removed files never reach the provider', async (t) => {
  const session = await studio(t)
  const { page } = session
  const { panel } = await openComposer(session)
  const source = session.read()
  await attachFiles(panel)
  await click(panel, 'New chat')
  await session.saved(({ thread }) => thread.id !== source.thread.id, 'new chat')
  assert.equal(await panel.locator('[title^="Remove · "]').count(), 0)
  await click(page, 'Toggle sidebar')
  if (!(await chatRow(page, source.thread.id).isVisible()))
    await click(page.locator('.sidebar'), 'Show chats for ' + source.d.name)
  await chatRow(page, source.thread.id).click()
  await click(panel, 'Remove · review.md')
  await click(panel, 'Remove · ridge.jpg')
  assert.equal(await panel.locator('[title^="Remove · "]').count(), 0)
  assert.deepEqual(await session.turns(), [])
  await ask(page, 'Describe the current screen.')
  await session.saved(({ thread }) => thread.messages[1]?.role === 'assistant', 'plain reply')
  const [turn] = await session.turns()
  assert.equal(turn.id, source.thread.id)
  assert.deepEqual(turn.images, [])
  assert.deepEqual(turn.payload.attachments ?? [], [])
  assert.doesNotMatch(JSON.stringify(turn.payload), /review\.md|ridge\.jpg|Use the green ridgeline/)
})

test('composer attachment submenus can combine an existing image, a design frame and comments in a single request', async (t) => {
  const session = await websiteStudio(t)
  const { page } = session
  const { panel } = await openComposer(session)
  const { d, w } = session.read()
  const [desktop, phone] = d.frames
  await select(page, 'h1[data-s="headline"]', desktop.id)
  await click(panel, 'Attach')
  await click(panel, 'From workspace')
  await click(panel, 'Choose comments')
  await click(panel, 'Attach all comments')
  await click(panel, 'Attach')
  await click(panel, 'From workspace')
  await click(panel, 'Designs and slides')
  await click(panel, d.name + ' / ' + desktop.name)
  await click(panel, 'Done')
  await panel.getByTitle('Remove · ' + desktop.name, { exact: true }).waitFor()
  await click(panel, 'Attach')
  await click(panel, 'From workspace')
  await click(panel, 'Reference images')
  await click(panel, 'lake')
  await panel.getByTitle('Remove · lake', { exact: true }).waitFor()
  await click(panel, 'Done')
  assert.deepEqual(await session.turns(), [])
  await ask(page, 'Review these references together.')
  const sent = await session.saved(
    ({ thread }) => thread.messages[1]?.role === 'assistant',
    'combined references',
  )
  const [turn] = await session.turns()
  assert.equal(turn.payload.attachments.length, 2)
  assert.equal(turn.payload.selection, undefined)
  assert.equal(turn.payload.measurements, undefined)
  assert.equal(sent.thread.messages[0].target, undefined)
  assert.equal(turn.payload.attachments.find((f) => f.kind === 'frame').id, desktop.id)
  assert.equal(turn.payload.attachments.find((f) => f.kind === 'image').id, 'lake')
  assert.equal(turn.images.length, 1)
  assert.deepEqual(
    turn.payload.comments.map((p) => p.id),
    phone.pins.map((p) => p.id),
  )
  assert.deepEqual(sent.w.data.assets, w.data.assets, 'linked image was not duplicated')
})

test('opening an older library renames only the local placeholder and collects each design system once', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  await addFolder(session.page, 'Open project')
  const { state } = await session.saved(({ state }) => state.projects.length === 2, 'linked repository')
  const brand = {
    name: 'Evening',
    background: '#fffdf4',
    foreground: '#222222',
    accent: '#b43217',
    font: 'Helvetica Neue',
    heading: 'Georgia',
    spacing: 8,
    radius: 12,
    follow: true,
  }
  delete state.systems
  for (const project of state.projects) {
    project.name = 'On this Mac'
    project.workspaces[0].data.brand = brand
  }
  state.projects[0].workspaces[0].chats[0].draft = 'Still editing the first slide'
  await session.relaunch(state)
  const { state: migrated } = session.read()
  assert.deepEqual(
    migrated.projects.map((p) => p.name),
    ['Local', 'On this Mac'],
  )
  assert.deepEqual(
    migrated.projects.map((p) => p.workspaces),
    state.projects.map((p) => p.workspaces),
  )
  assert.deepEqual(
    migrated.systems.map((s) => s.brand),
    [brand],
  )
  await session.relaunch()
  assert.deepEqual(session.read().state, migrated)
  assert.deepEqual(await session.turns(), [])
  session.assertSourceUnchanged()
})

test('fresh Studio opens the editable six-slide Forma demo with its sidebar and chat', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const { w, state, d } = await session.saved(({ d }) => d.kind === 'slides', 'initial presentation')
  assert.equal(state.projects[0].name, 'Local')
  // One project needs no level of its own.
  assert.equal(await page.locator('.side-scroll').getByText('Local', { exact: true }).count(), 0)
  assert.equal(w.name, 'Studio')
  assert.equal(d.name, 'Forma')
  assert.equal(d.frames.length, 6)
  assert.equal(await page.locator('.rail .thumb').count(), 6)
  assert.ok(await page.locator('.sidebar').isVisible())
  assert.ok(await page.getByLabel('Design chat').isVisible())
  assert.equal(await page.locator('.sidebar [data-highlight]').getAttribute('data-chat'), w.thread)
  const title = 'h1[data-s="headline"]'
  assert.equal(await inside(page, title).textContent(), 'Forma')
  const cover = await point(page, title)
  await page.mouse.dblclick(cover.x, cover.y)
  const edit = page.getByRole('dialog', { name: 'Edit text' })
  await edit.getByRole('textbox', { name: 'Edit text' }).fill('Forma after hours')
  await edit.getByRole('button', { name: 'Save' }).click()
  await session.saved(({ d }) => d.frames[0].html.includes('Forma after hours'), 'edited sample')
  await page.keyboard.press('Meta+z')
  await session.saved(({ d: current }) => current.frames[0].html === d.frames[0].html, 'restored sample')
  assert.deepEqual(await session.turns(), [])
})

test('new designs have separate conversations, inherit a model, and tab switches restore each history', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const panel = page.getByLabel('Design chat')
  const tabs = page.locator('.tabs')
  await chooseHarness(panel, 'Claude')
  await chooseCatalogModel(panel, 'claude-opus-5-6')
  await ask(page, 'review the format and explain the sample presentation')
  const first = await session.saved(
    ({ thread }) => thread.messages[1]?.role === 'assistant',
    'demo conversation',
  )
  assert.equal(first.thread.name, 'Review the format and explain the sample')
  await create(page, 'Poster', 'Concert')
  const created = await session.saved(({ d }) => d.name === 'Concert', 'poster')
  assert.notEqual(created.thread.id, first.thread.id)
  assert.equal(created.thread.designId, created.d.id)
  assert.equal(created.w.chats.length, first.w.chats.length + 1)
  assert.deepEqual(created.thread.messages, [])
  assert.equal(created.thread.draft, '')
  assert.equal(created.thread.provider, 'Claude')
  assert.equal(created.thread.model, 'claude-opus-5-6')
  assert.equal((await session.turns()).length, 1)
  await ask(page, 'Check the typography')
  const second = await session.saved(
    ({ thread }) => thread.messages[1]?.role === 'assistant',
    'poster conversation',
  )
  const [, next] = await session.turns()
  assert.equal(next.payload.active, created.d.id)
  assert.deepEqual(
    next.payload.conversation.map((m) => m.text),
    ['Check the typography'],
  )
  assert.deepEqual(next.payload.designs.map((d) => d.id).sort(), [first.d.id, second.d.id].sort())
  for (const previous of [first, second]) {
    await click(tabs, previous.d.name)
    const restored = await session.saved(
      ({ thread, d }) => thread.id === previous.thread.id && d.id === previous.d.id,
      'tab restores ' + previous.d.name,
    )
    assert.deepEqual(restored.thread.messages, previous.thread.messages)
    await panel.locator('.cp-user').getByText(previous.thread.messages[0].text, { exact: true }).waitFor()
  }
  await click(page.locator('.sidebar'), 'Recent')
  await designRow(page, first.d.id).click()
  await session.saved(
    ({ d, thread }) => d.id === first.d.id && thread.id === first.thread.id,
    'recent design and chat',
  )
  const reopened = await session.relaunch()
  await click(reopened.locator('.tabs'), second.d.name)
  await session.saved(
    ({ thread }) => thread.id === second.thread.id,
    'restored chat association after restart',
  )
  assert.deepEqual(await session.turns(), [])
})

test('Send comment sends only the new anchor and keeps a queued pin as a draft', async (t) => {
  const session = await websiteStudio(t)
  const { page } = session
  const [desktop, phone] = session.read().d.frames
  const queued = phone.pins[0]
  await click(page, 'Show comments')
  const list = page.getByRole('dialog', { name: 'Comments' })
  await list.getByText(queued.body, { exact: true }).click()
  await click(list, 'Add to chat')
  await page
    .getByLabel('Design chat')
    .getByTitle('Remove comment · ' + queued.body, { exact: true })
    .waitFor()
  assert.deepEqual(await session.turns(), [])
  await click(page, 'Place comment')
  await select(page, 'h1[data-s="headline"]', desktop.id)
  const note = page.getByRole('dialog', { name: 'Comment' })
  const body = 'Keep this on one line'
  await note.getByRole('textbox').fill(body)
  await click(note, 'Send comment')
  const sent = await session.saved(
    ({ thread }) => thread.messages[1]?.role === 'assistant',
    'direct comment response',
  )
  const [created] = sent.d.frames[0].pins
  assert.equal(created.body, body)
  assert.equal(created.target, 'headline')
  const turns = await session.turns()
  assert.equal(turns.length, 1)
  const { comments } = turns[0].payload
  assert.equal(turns[0].payload.selection, undefined)
  assert.equal(turns[0].payload.measurements, undefined)
  assert.equal(comments.length, 1)
  for (const [frame, pin] of [[desktop, created]]) {
    const anchored = comments.find((p) => p.id === pin.id)
    assert.equal(anchored.frame, frame.id)
    assert.equal(anchored.target, pin.target)
    assert.equal(anchored.body, pin.body)
  }
  await ask(page, 'What did you notice?')
  await session.saved(({ thread }) => thread.messages[3]?.role === 'assistant', 'followup')
  const [, followup] = await session.turns()
  assert.deepEqual(
    followup.payload.comments.map((note) => note.id),
    [queued.id],
    'the draft comment goes with the message it was added to',
  )
})

test('chat resize and settings survive reopening, and the model picker excludes metered defaults', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const panel = page.getByLabel('Design chat')
  const resize = page.getByRole('separator', { name: 'Resize chat' })
  const before = await panel.boundingBox()
  const edge = await resize.boundingBox()
  const rail = page.locator('.rail')
  const sidebar = await page.locator('.sidebar').boundingBox()
  assert.ok(sidebar.x + sidebar.width <= before.x + 1, 'chat is next to the sidebar')
  assert.ok(before.x + before.width <= (await rail.boundingBox()).x + 1, 'chat precedes the slide rail')
  assert.ok(Math.abs(edge.x + edge.width / 2 - before.x - before.width) < 6, 'grip is on the right')
  await drag(page, { x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 }, 50, 0)
  await until(async () => (await panel.boundingBox()).width > before.width + 40, 'resized chat')
  const width = (await panel.boundingBox()).width
  await resize.press('ArrowLeft')
  await until(async () => (await panel.boundingBox()).width === width - 10, 'left arrow narrows chat')
  await resize.press('ArrowRight')
  await until(async () => (await panel.boundingBox()).width === width, 'right arrow widens chat')
  await click(page.locator('.sidebar'), 'Settings')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await click(settings, 'General')
  assert.equal(await settings.getByLabel('Chat width').count(), 0)
  await click(settings, 'Appearance')
  await settings.getByLabel('Chat text size').press('ArrowRight')
  const size = await settings.getByLabel('Chat text size').inputValue()
  await click(settings, 'General')
  await settings.getByLabel('Send comments on Enter').uncheck()
  await settings.getByLabel('Expand activity').uncheck()
  await click(settings, 'Canvas')
  await settings.getByLabel('Grid', { exact: true }).check()
  await settings.getByLabel('Snap to grid').selectOption('8')
  await click(settings, 'Models')
  const provider = settings.getByLabel('Default provider')
  await provider.locator('option[value="Gemini"]').waitFor({ state: 'attached' })
  const defaults = await provider.locator('option').evaluateAll((options) => options.map((o) => o.value))
  for (const name of Object.keys(paidHarnesses))
    assert.ok(!defaults.includes(name), name + ' needs explicit selection')
  await provider.selectOption('Gemini')
  await click(settings, 'Done')
  const reopened = await session.relaunch()
  const next = reopened.getByLabel('Design chat')
  assert.ok(Math.abs((await next.boundingBox()).width - width) <= 2)
  await click(next, 'Provider settings')
  const restored = reopened.getByRole('dialog', { name: 'Settings' })
  await restored
    .getByLabel('Default provider')
    .locator('option[value="Gemini"]:enabled')
    .waitFor({ state: 'attached' })
  assert.equal(await restored.getByLabel('Default provider').inputValue(), 'Gemini')
  await click(restored, 'Appearance')
  assert.equal(await restored.getByLabel('Chat text size').inputValue(), size)
  await click(restored, 'General')
  assert.equal(await restored.getByLabel('Send comments on Enter').isChecked(), false)
  assert.equal(await restored.getByLabel('Expand activity').isChecked(), false)
  await click(restored, 'Canvas')
  assert.ok(await restored.getByLabel('Grid', { exact: true }).isChecked())
  assert.equal(await restored.getByLabel('Snap to grid').inputValue(), '8')
  await click(restored, 'Done')
  await click(next, 'New chat')
  const saved = await session.saved(
    ({ w }) => w.chats.length === 2,
    'new chat created after changing preferences',
  )
  assert.equal(saved.thread.provider, 'Gemini')
  await click(reopened, 'Place comment')
  await select(reopened, 'h1[data-s="headline"]')
  const field = reopened.getByRole('dialog', { name: 'Comment' }).getByRole('textbox')
  await field.fill('Save for later')
  await field.press('Enter')
  await next.getByTitle('Remove comment · Save for later').waitFor()
  await session.saved(({ d }) => d.frames[0].pins[0]?.body === 'Save for later', 'automatic comments off')
  assert.deepEqual(await session.turns(), [])
})

test('design-system brief previews and undoes suggestions without sharing workspace content or editing the deck', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const start = await session.saved(({ d }) => d.kind === 'slides', 'initial deck')
  await click(page, 'Design menu')
  await click(page.locator('.design-popover'), 'Design system')
  const dialog = page.getByRole('dialog', { name: 'Design system' })
  const brief = dialog.locator('.sw-composer textarea')
  const accent = dialog.getByLabel('accent value', { exact: true })
  const request = 'Try an ocean blue palette and a classic serif.'
  await brief.fill(request)
  await click(dialog, 'Send')
  await dialog.getByText('A sea-blue accent for the display face.').waitFor()
  assert.equal(await accent.inputValue(), '#195BD0')
  assert.deepEqual(session.read().w.data, start.w.data)
  const [first] = await session.turns()
  assert.equal(first.payload.purpose, 'design-system')
  assert.deepEqual(first.payload.conversation, [{ role: 'user', text: request }])
  assert.deepEqual(Object.keys(first.payload).sort(), ['attachments', 'conversation', 'purpose'])
  assert.deepEqual(first.payload.attachments, [])
  assert.equal(first.provider, start.thread.provider)
  assert.deepEqual(first.images, [])
  await click(dialog, 'Undo this change')
  assert.equal(await accent.count(), 0)
  await brief.fill('Bring back the blue palette.')
  await click(dialog, 'Send')
  await until(async () => (await session.turns()).length === 2, 'second request')
  await accent.waitFor()
  await click(dialog, 'Save system')
  const { w, d, thread } = await session.saved(
    ({ w }) => w.data.brand?.name === 'Tide',
    'approved design system',
  )
  assert.equal(w.data.brand.heading, 'Georgia')
  assert.equal(w.data.brand.accent, '#195BD0')
  assert.deepEqual(d, start.d)
  assert.deepEqual(thread.messages, [])
  assert.equal((await session.turns())[1].payload.conversation.length, 3)
})

test('response options reach the selected model and the named conversation retains usage and tool activity', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const panel = page.getByLabel('Design chat')
  await chooseHarness(panel, 'Codex')
  await chooseCatalogModel(panel, 'gpt-6-astra')
  await click(panel, 'Choose model')
  await click(panel, 'Effort')
  await click(panel, 'High')
  await panel.getByLabel('Fast mode').check()
  await panel.getByLabel('Message', { exact: true }).click()
  await ask(page, 'Review the typography carefully.')
  const { thread } = await session.saved(
    ({ thread }) => thread.messages[1]?.role === 'assistant',
    'assistant with usage',
  )
  assert.equal(thread.name, 'Typography review')
  await rowAction(designRow(page, thread.designId), 'Show chats')
  await chatRow(page, thread.id).getByText(thread.name, { exact: true }).waitFor()
  const [turn] = await session.turns()
  assert.equal(turn.model, 'gpt-6-astra')
  assert.equal(turn.options.effort, 'high')
  assert.equal(turn.options.fast, true)
  const { activity } = thread.messages[1]
  assert.equal(activity.filter((a) => a.id === 'review').length, 1, JSON.stringify(activity))
  assert.equal(activity.find((a) => a.id === 'review').state, 'done')
  assert.equal(activity.find((a) => a.kind === 'model').label, 'gpt-6-astra')
  const usage = activity.find((a) => a.kind === 'usage')
  assert.equal(usage.inputTokens, 123)
  assert.equal(usage.outputTokens, 42)
  const timeline = panel.locator('.cp-assistant .cp-timeline')
  await timeline.locator('.cp-activity-summary').click()
  await timeline.getByText('165 tokens', { exact: true }).click()
  await timeline.getByText('Inspect typography', { exact: true }).waitFor()
  await timeline.getByText('123 input · 42 output', { exact: true }).waitFor()
  await session.relaunch()
  assert.deepEqual(session.read().thread.messages[1].activity, activity)
  assert.equal(session.read().thread.name, thread.name)
})

test('new design applies the selected thinking effort and opens the generated deck in a new chat', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const start = await session.saved(({ d }) => d.kind === 'slides', 'demo')
  await click(page.locator('.sidebar'), 'New design')
  const picker = page.getByRole('dialog', { name: 'New design' })
  const generate = picker.getByTitle('Generate design', { exact: true })
  assert.ok(await generate.isDisabled())
  const idea = 'Create a deck for an evening of acoustic music'
  await picker.getByLabel('Design idea').fill(idea)
  await chooseDesignModel(picker, 'Claude', 'claude-sonnet-5-6')
  await click(picker, 'Design model')
  await click(picker, 'Thinking effort')
  await click(picker, 'Medium')
  assert.match(await picker.getByTitle('Thinking effort').innerText(), /Medium/)
  await page.keyboard.press('Escape')
  assert.deepEqual(await session.turns(), [])
  await generate.click()
  const generated = await session.saved(
    ({ d, thread }) => d.name === 'Coastal escapes' && thread.messages.at(-1)?.creation?.id === d.id,
    'generated deck opens automatically',
  )
  assert.notEqual(generated.thread.id, start.thread.id)
  assert.equal(generated.thread.creating, undefined)
  assert.equal(generated.thread.designId, generated.d.id)
  assert.deepEqual(
    generated.w.chats.find((c) => c.id === start.thread.id),
    start.thread,
  )
  assert.equal(generated.w.data.designs.length, start.w.data.designs.length + 1)
  const turns = await session.turns()
  assert.equal(turns.length, 1)
  assert.equal(turns[0].id, generated.thread.id)
  assert.equal(turns[0].provider, 'Claude')
  assert.equal(turns[0].model, 'claude-sonnet-5-6')
  assert.equal(turns[0].options.effort, 'medium')
  assert.equal(turns[0].payload.conversation.length, 1)
  assert.ok(turns[0].payload.conversation[0].text.includes(idea))
  assert.equal(generated.d.kind, 'slides')
  assert.deepEqual(
    generated.w.data.designs.find((d) => d.id === start.d.id),
    start.d,
  )
  assert.equal(generated.d.frames.length, 2)
  await inside(page, 'h1', generated.d.frames[0].id).filter({ hasText: 'Coastal escapes' }).waitFor()
  await select(page, 'h1', generated.d.frames[0].id)
  await page.keyboard.press('Meta+z')
  const undone = await session.saved(
    ({ w }) => !w.data.designs.some((d) => d.id === generated.d.id),
    'undo the generated design',
  )
  assert.deepEqual(undone.w.data, start.w.data)
  assert.equal(undone.thread.id, start.thread.id)
  await select(page, 'h1', start.d.frames[0].id)
  await page.keyboard.press('Meta+Shift+z')
  const redone = await session.saved(
    ({ w }) => w.data.designs.some((d) => d.id === generated.d.id),
    'restore the generated design',
  )
  assert.deepEqual(redone.w.data, generated.w.data)
  await click(page.locator('.tabs'), generated.d.name)
  await session.saved(({ thread }) => thread.id === generated.thread.id, 'restored design chat')
  await click(page.locator('.tabs'), start.d.name)
  await session.saved(({ thread }) => thread.id === start.thread.id, 'original design chat')
  await click(page.locator('.tabs'), generated.d.name)
  await session.saved(({ thread }) => thread.id === generated.thread.id, 'generated design chat')
  assert.equal((await session.turns()).length, 1, 'reopening never resubmits the brief')
})

test('native ZIP import isolates static screens and opens a separate design and chat', async (t) => {
  const zip = new JSZip()
  zip.file(
    'index.html',
    inputHtml.replace(
      '</body>',
      '<a href="screen-2.html">Next scene</a><img src="photos/ridge.jpg"></body>',
    ),
  )
  zip.file('photos/ridge.jpg', readFileSync('assets/ridge.jpg'))
  zip.file('screen-2.html', '<!DOCTYPE html><html><body><h1>Another page</h1></body></html>')
  const archive = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  const session = await studio(t, { archive })
  const { page } = session
  const start = await session.saved(({ d }) => d.kind === 'slides', 'demo')
  await session.menu('Import design…')
  await click(page.getByRole('dialog', { name: 'Import design' }), 'Choose file')
  const { w, d, thread } = await session.saved(({ d }) => d.id !== start.d.id, 'imported bundle')
  assert.equal(d.kind, 'prototype')
  assert.equal(d.frames.length, 2)
  assert.match(d.frames[0].html, /Isolated sample/)
  assert.match(d.frames[1].html, /Another page/)
  assert.equal(await inside(page, 'a', d.frames[0].id).getAttribute('data-go'), '2')
  await until(
    async () =>
      inside(page, 'img', d.frames[0].id).evaluate((img) => img.complete && img.naturalWidth === 1500),
    'linked archive image',
  )
  assert.doesNotMatch(d.frames[0].html, /<script|<iframe|Unexpected script execution/i)
  assert.deepEqual(
    w.data.designs.find((d) => d.id === start.d.id),
    start.d,
  )
  assert.notEqual(thread.id, start.thread.id)
  assert.equal(thread.designId, d.id)
  assert.deepEqual(thread.messages, [])
  assert.deepEqual(await session.turns(), [])
  session.assertSourceUnchanged()
  const reopened = await session.relaunch()
  assert.equal(session.read().thread.id, thread.id)
  await until(
    async () =>
      inside(reopened, 'img', d.frames[0].id).evaluate((img) => img.complete && img.naturalWidth === 1500),
    'linked archive image on restart',
  )
})

test('sending a single anchored comment preserves unsent drafts and their file attachments', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const panel = page.getByLabel('Design chat')
  const composer = panel.getByLabel('Message', { exact: true })
  const draft = 'Keep this unfinished idea private'
  await composer.fill(draft)
  await attachFiles(panel)
  const { d } = await session.saved(
    ({ thread }) => thread.draft === draft && thread.attachments?.length === 2,
    'unrelated draft',
  )
  await click(page, 'Place comment')
  await select(page, 'h1[data-s="headline"]')
  const dialog = page.getByRole('dialog', { name: 'Comment' })
  const note = dialog.getByRole('textbox')
  const text = 'Check the title alignment'
  await note.fill(text)
  await note.press('Enter')
  const { thread } = await session.saved(
    ({ thread }) => thread.messages[1]?.role === 'assistant',
    'comment delivered by Return',
  )
  assert.equal(thread.messages[0].text, text)
  assert.equal(thread.draft, draft)
  assert.equal(thread.attachments.length, 2)
  assert.equal(await composer.inputValue(), draft)
  const [turn] = await session.turns()
  assert.equal(turn.payload.comments.length, 1)
  assert.equal(turn.payload.comments[0].frame, d.frames[0].id)
  assert.equal(turn.payload.comments[0].target, 'headline')
  assert.equal(turn.payload.comments[0].body, text)
  assert.deepEqual(turn.images, [])
  assert.deepEqual(turn.payload.attachments ?? [], [])
  assert.ok(!JSON.stringify(turn.payload).includes(draft))
})

test('a stopped design brief and a rejected format preserve the editor, previous conversation and retry path', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const original = await session.saved(({ d }) => d.kind === 'slides', 'starter')
  const panel = page.getByLabel('Design chat')
  const box = panel.getByLabel('Message', { exact: true })
  await box.fill('Private draft in earlier chat')
  await click(page.locator('.sidebar'), 'New design')
  const picker = page.getByRole('dialog', { name: 'New design' })
  await picker.getByLabel('Design idea').fill('Wait for review')
  await click(picker, 'Format · Auto')
  await click(picker, 'Slides')
  await click(picker, 'Generate design')
  await panel.getByText('Preparing review').waitFor()
  await click(panel, 'Stop')
  const stopped = await session.saved(
    ({ thread }) => thread.messages.at(-1)?.role === 'error',
    'cancelled brief',
  )
  assert.equal(stopped.thread.draft, 'Wait for review')
  assert.deepEqual(stopped.w.data, original.w.data)
  assert.equal(stopped.thread.creating, 'slides')
  assert.equal((await session.turns())[0].payload.creationBrief.kind, 'slides')
  assert.ok(!JSON.stringify(await session.turns()).includes('Private draft'))
  await click(page, 'Back to editor')
  assert.equal(await box.inputValue(), 'Private draft in earlier chat')
  await click(page.locator('.sidebar'), 'New design')
  await picker.getByLabel('Design idea').fill('Create a deck about fjords')
  await click(picker, 'Format · Auto')
  await click(picker, 'Website')
  await click(picker, 'Generate design')
  const failed = await session.saved(
    ({ thread }) => thread.messages.at(-1)?.text.includes('selected format'),
    'wrong format rejected',
  )
  assert.equal(failed.thread.creating, 'website')
  assert.deepEqual(failed.w.data, original.w.data)
  await click(page, 'Back to editor')
  await click(page.locator('.sidebar'), 'New design')
  await picker.getByLabel('Design idea').fill('Create a deck about islands')
  await click(picker, 'Generate design')
  const generated = await session.saved(({ d }) => d.name === 'Coastal escapes', 'retry created the deck')
  assert.equal(generated.thread.creating, undefined)
  assert.equal(generated.w.data.designs.length, original.w.data.designs.length + 1)
  await page.locator('.rail').getByRole('button', { name: 'slide 2', exact: true }).click()
  await inside(page, 'p', generated.d.frames[1].id).filter({ hasText: 'Routes' }).waitFor()
  assert.equal((await session.turns()).length, 3)
  await ask(page, 'Review the final result')
  const reviewed = await session.saved(({ thread }) => thread.messages.length === 4, 'post creation turn')
  assert.deepEqual(reviewed.w.data, generated.w.data)
  const final = (await session.turns()).at(-1).payload
  assert.equal(final.creationBrief, undefined)
  assert.equal(final.active, generated.d.id)
  assert.equal(final.conversation.length, 3)
  assert.ok(final.designs.find((d) => d.id === generated.d.id).frames[0].html.includes('Coastal escapes'))
  await click(page.locator('.tabs'), 'Forma')
  assert.equal(await box.inputValue(), 'Private draft in earlier chat')
})

// Three sibling tiles have 24 and 20 px gaps. The middle tile sits 2 px low.
// Coordinates below are in the imported page, independent of the canvas zoom.
const unevenTiles = `<!doctype html>
<html><head><style>
body { margin:0 }
article {position:absolute;width:80px;height:50px;background:#ededed;top:300px}
</style></head>
<body><article data-s="first" style="left:320px">First</article>
<article data-s="middle" style="left:424px;top:302px">Middle</article>
<article data-s="last" style="left:524px">Last</article></body></html>`
const middleTile = 'article[data-s="middle"]'
const originalTiles = [
  [320, 300],
  [424, 302],
  [524, 300],
]

async function tileStudio(t) {
  const session = await studio(t, { sourceHtml: unevenTiles })
  const { page } = session
  await session.menu('Import design…')
  await click(page.getByRole('dialog', { name: 'Import design' }), 'Choose file')
  const { d } = await session.saved(
    ({ d }) => d.name === 'sample' && d.kind === 'website',
    'uneven tile fixture',
  )
  await inside(page, middleTile, d.frames[0].id).waitFor()
  assert.deepEqual(await tilePositions(page), originalTiles)
  return session
}

async function tilePositions(page) {
  return inside(page, 'article').evaluateAll((tiles) =>
    tiles.map((tile) => {
      const { x, y } = tile.getBoundingClientRect()
      return [x, y]
    }),
  )
}

async function checkSpacing(page, selector = middleTile) {
  await select(page, selector)
  await click(page.locator('.selected-tools'), 'Check spacing')
  const review = page.getByLabel('Spacing review', { exact: true })
  await review.waitFor()
  return review
}

async function expectTiles(page, middle) {
  await inside(page, middleTile).waitFor()
  await until(
    async () => {
      const pos = (await tilePositions(page))[1]
      return pos && pos[0] === middle[0] && pos[1] === middle[1]
    },
    'middle tile at ' + middle.join(', '),
  )
  assert.deepEqual(await tilePositions(page), [originalTiles[0], middle, originalTiles[2]])
}

test('spacing review measures real HTML gaps, applies individual fixes locally, and supports undo', async (t) => {
  const session = await tileStudio(t)
  const { page } = session
  const frame = session.read().d.frames[0]
  for (const [action, target] of [
    ['Fix spacing', [422, 302]],
    ['Fix alignment', [424, 300]],
    ['Distribute horizontally', [422, 302]],
    ['Align top', [424, 300]],
  ]) {
    const review = await checkSpacing(page)
    const gaps = board(page).locator('.spacing-gap')
    for (const n of [24, 20])
      await gaps
        .filter({ hasText: String(n) })
        .first()
        .waitFor()
    await review.getByTitle(action, { exact: true }).hover()
    await board(page).locator('.spacing-preview').waitFor({ state: 'attached' })
    assert.equal(session.read().d.frames[0].html, frame.html, 'preview leaves the original intact')
    await click(review, action)
    await session.saved(({ d }) => d.frames[0].html !== frame.html, action)
    await expectTiles(page, target)
    if (await review.isVisible()) await click(review, 'Close spacing review')
    await page.keyboard.press('Meta+z')
    await session.saved(({ d }) => d.frames[0].html === frame.html, 'undo ' + action)
    await expectTiles(page, originalTiles[1])
  }
  assert.deepEqual(await session.turns(), [])
  session.assertSourceUnchanged()
})

test('Ask about spacing applies the measured edit, supports undo and preserves unrelated drafts', async (t) => {
  const session = await tileStudio(t)
  const { page } = session
  const panel = page.getByLabel('Design chat')
  const composer = panel.getByLabel('Message', { exact: true })
  const draft = 'Keep this unfinished layout idea private'
  await composer.fill(draft)
  await attachFiles(panel)
  const before = await session.saved(
    ({ thread }) => thread.draft === draft && thread.attachments?.length === 2,
    'unrelated draft',
  )
  const review = await checkSpacing(page)
  assert.deepEqual(await session.turns(), [])
  await click(review, 'Ask about spacing')
  const changed = await session.saved(
    ({ d, thread }) => thread.messages[1]?.applied && d.frames[0].html !== before.d.frames[0].html,
    'automatic spacing edit',
  )
  assert.equal(changed.thread.messages[1].proposals.length, 1)
  assert.equal(changed.thread.draft, draft)
  assert.deepEqual(changed.thread.attachments, before.thread.attachments)
  assert.equal(await composer.inputValue(), draft)
  const turns = await session.turns()
  assert.equal(turns.length, 1)
  const [{ payload, images }] = turns
  assert.deepEqual(images, [])
  assert.deepEqual(payload.attachments ?? [], [])
  assert.ok(!JSON.stringify(payload).includes(draft))
  const { measurements } = payload
  assert.equal(measurements.spacingOnly, true)
  assert.ok(changed.thread.messages[1].activity.some((event) => event.label === 'Measured spacing'))
  assert.equal(measurements.frame, before.d.frames[0].id)
  assert.equal(measurements.design, before.d.id)
  assert.deepEqual(payload.selection, { frame: measurements.frame, id: 'middle' })
  const { id, x, y, width, height } = measurements.selected
  assert.deepEqual({ id, x, y, width, height }, { id: 'middle', x: 424, y: 302, width: 80, height: 50 })
  assert.deepEqual(measurements.neighbors.map((box) => box.id).sort(), ['first', 'last'])
  for (const [from, to, value] of [
    ['first', 'middle', 24],
    ['middle', 'last', 20],
  ]) {
    assert.ok(
      measurements.gaps.some(
        (gap) => gap.from === from && gap.to === to && gap.axis === 'x' && gap.value === value,
      ),
    )
  }
  assert.ok(measurements.issues.some((issue) => issue.kind === 'spacing' && issue.dx === -2))
  assert.ok(measurements.issues.some((issue) => issue.kind === 'alignment' && issue.dy === -2))
  await expectTiles(page, [422, 300])
  await page.keyboard.press('Meta+z')
  await session.saved(({ d }) => d.frames[0].html === before.d.frames[0].html, 'restored original spacing')
  await expectTiles(page, originalTiles[1])
  assert.equal((await session.turns()).length, 1)
  session.assertSourceUnchanged()
})

test('a spacing request rejects an out-of-scope text change without modifying the design', async (t) => {
  const session = await tileStudio(t)
  const { page } = session
  const before = session.read()
  const review = await checkSpacing(page, 'article[data-s="first"]')
  await click(review, 'Ask about spacing')
  const result = await session.saved(
    ({ thread }) => thread.messages[1]?.role === 'error',
    'scope rejection',
  )
  assert.match(result.thread.messages[1].text, /beyond the measured layout/)
  assert.deepEqual(result.w.data, before.w.data)
  assert.equal(await page.getByTitle('Apply changes', { exact: true }).count(), 0)
  assert.equal((await session.turns()).length, 1)
  session.assertSourceUnchanged()
})

test('smart guides snap a near miss to equal gaps and top alignment unless Command is held', async (t) => {
  const session = await tileStudio(t)
  const { page } = session
  const frame = session.read().d.frames[0]
  const guides = page.locator('.smart-guides')
  const start = await point(page, middleTile)
  // At fit zoom, moving three screen pixels overshoots both targets but
  // remains within the four-pixel magnetic radius.
  const move = async () => {
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x - 3, start.y - 3, { steps: 3 })
  }
  await move()
  await guides.locator('[data-guide=equal]').first().waitFor({ state: 'attached' })
  await guides.locator('[data-guide=align]').first().waitFor({ state: 'attached' })
  assert.equal(await guides.locator('text').filter({ hasText: /^22$/ }).count(), 2)
  await page.mouse.up()
  await session.saved(({ d }) => d.frames[0].html !== frame.html, 'snapped position')
  await expectTiles(page, [422, 300])
  await guides.waitFor({ state: 'hidden' })
  await page.keyboard.press('Meta+z')
  await session.saved(({ d }) => d.frames[0].html === frame.html, 'undo snapped movement')
  await expectTiles(page, originalTiles[1])
  await page.keyboard.down('Meta')
  try {
    await move()
    assert.equal(await guides.locator('[data-guide]').count(), 0)
    await page.mouse.up()
  } finally {
    await page.keyboard.up('Meta')
  }
  await session.saved(({ d }) => d.frames[0].html !== frame.html, 'free movement with Command')
  const zoom = (await board(page).locator('iframe').boundingBox()).width / frame.w
  const delta = Math.round(-3 / zoom)
  assert.ok(delta < -2)
  await expectTiles(page, [424 + delta, 302 + delta])
  assert.deepEqual(await session.turns(), [])
  session.assertSourceUnchanged()
})

test('chat preferences control actual request history, instructions and send keys without losing the transcript', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  await ask(page, 'Private example from a previous message')
  await session.saved(({ thread }) => thread.messages.length === 2, 'first turn')
  await click(page.locator('.sidebar'), 'Settings')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await click(settings, 'General')
  await settings.getByLabel('Custom instructions').fill('Review legibility at a distance.')
  await settings.getByLabel('Chat history').selectOption('latest')
  await settings.getByLabel('Send message with').selectOption('command')
  await click(settings, 'Done')
  const reopened = await session.relaunch()
  const box = reopened.getByLabel('Message', { exact: true })
  await box.fill('First line')
  await box.press('End')
  await box.press('Enter')
  await box.pressSequentially('Second line')
  assert.equal(await box.inputValue(), 'First line\nSecond line')
  assert.equal((await session.turns()).length, 0)
  await box.press('Meta+Enter')
  const saved = await session.saved(({ thread }) => thread.messages.length === 4, 'new message only')
  assert.equal(saved.thread.messages[0].text, 'Private example from a previous message')
  const [{ payload }] = await session.turns()
  assert.equal(payload.customInstructions, 'Review legibility at a distance.')
  assert.deepEqual(
    payload.conversation.map((m) => m.text),
    ['First line\nSecond line'],
  )
  assertGeneralRequest(payload)
  assert.equal(await reopened.locator('.preview').count(), 0)
})

test('the sidebar groups one-line chats under their design and starts new ones on the chosen design', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const side = page.locator('.sidebar')
  const start = await session.saved(({ d }) => d.kind === 'slides', 'initial design')
  const first = side.locator('.sb-group[data-design="' + start.d.id + '"]')
  assert.equal(await side.locator('.side-heading img').count(), 0)
  assert.equal(await side.locator('.side-actions [title="New chat"]').count(), 0)
  assert.equal(await side.locator('.side-actions [title="Design systems"]').count(), 1)
  await click(side, 'Design systems')
  const systems = page.getByRole('dialog', { name: 'Design systems', exact: true })
  await systems.getByRole('button', { name: 'Create design system' }).waitFor()
  await page.keyboard.press('Escape')
  await systems.waitFor({ state: 'hidden' })
  const folder = spaceRow(page, start.w.id)
  await rowAction(folder, 'Folder settings')
  const details = page.getByRole('dialog', { name: 'Folder settings', exact: true })
  await details.getByLabel('Design system', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await details.waitFor({ state: 'hidden' })
  assert.deepEqual(session.read().w.data, start.w.data)
  assert.deepEqual(await session.turns(), [])
  await click(side, 'Import design')
  assert.match(await page.getByRole('dialog').innerText(), /Claude Design/)
  await click(page.getByRole('dialog'), 'Close')
  await create(page, 'Poster', 'Spring season')
  const poster = await session.saved(({ d }) => d.name === 'Spring season', 'other design')
  const second = side.locator('.sb-group[data-design="' + poster.d.id + '"]')
  await rowAction(designRow(page, start.d.id), 'New chat')
  const chat = await session.saved(
    ({ d, w }) => d.id === start.d.id && w.chats.length === 3,
    'new chat on existing inactive design',
  )
  assert.notEqual(chat.thread.id, start.thread.id)
  assert.equal(chat.thread.designId, start.d.id)
  await first.locator('.sb-chat[data-highlight]').waitFor()
  assert.equal(await first.locator('.sb-chat').count(), 2)
  assert.equal(await second.locator('.sb-chat-toggle').getAttribute('aria-expanded'), 'false')
  await ask(page, 'Review the pacing of this presentation for a live event with a long title')
  await session.saved(({ thread }) => thread.messages.length === 2, 'long title')
  const designName = await designRow(page, start.d.id).locator('.sb-name').boundingBox()
  const thread = first.locator('.sb-chat[aria-current] .sb-name')
  assert.ok((await thread.boundingBox()).x > designName.x, 'chat names are indented under their design')
  assert.equal(await thread.evaluate((el) => getComputedStyle(el).whiteSpace), 'nowrap')
  await click(first, 'Hide chats for Forma')
  await first.locator('.sb-chat').first().waitFor({ state: 'hidden' })
  await click(first, 'Show chats for Forma')
  await designRow(page, poster.d.id).click()
  await session.saved(({ thread }) => thread.id === poster.thread.id, 'back to poster chat')
  const restored = await session.relaunch()
  assert.equal(await restored.locator('.sidebar .sb-group').count(), 2)
  await restored.locator('.sb-chat[data-highlight]').waitFor()
  assert.equal(
    await restored.locator('.sidebar [data-highlight]').getAttribute('data-row'),
    'chat-' + poster.thread.id,
  )
})

test('panel transitions preserve the draft and fit, tolerate rapid toggles and respect reduced motion', async (t) => {
  const session = await studio(t, { defaultPanels: true })
  const { page } = session
  const draft = page.getByLabel('Message', { exact: true })
  await draft.fill('Hold this draft')
  const cover = page.locator('.board[data-frame]').first()
  const original = await cover.boundingBox()
  assert.equal(await page.getByTitle('Show chat', { exact: true }).count(), 0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const result = await page.evaluate(async () => {
    document.querySelector('.cp-chat [title="Close chat"]').click()
    const active = document.activeViewTransition
    if (!active) return { focused: document.hasFocus() && !document.hidden, animated: false }
    await active.ready
    const animated = document.getAnimations().some((a) => a.animationName === 'panel-out')
    await active.finished
    return { focused: true, animated }
  })
  if (result.focused) assert.ok(result.animated, 'Chat should slide away')
  await page.locator('.cp-chat').waitFor({ state: 'hidden' })
  await until(async () => (await cover.boundingBox()).width > original.width, 'canvas expanded')
  const navigation = page.getByRole('group', { name: 'Navigation' })
  const commands = await navigation
    .locator('button')
    .evaluateAll((nodes) => nodes.map((node) => node.title))
  assert.equal(commands[0], 'Toggle sidebar')
  assert.equal(commands.at(-1), 'Show chat')
  await click(navigation, 'Show chat')
  assert.equal(await draft.inputValue(), 'Hold this draft')
  await until(
    async () => Math.abs((await cover.boundingBox()).width - original.width) < 1,
    'restored canvas',
  )
  await page.evaluate(async () => {
    document.querySelector('.cp-chat [title="Close chat"]').click()
    await document.activeViewTransition?.updateCallbackDone
    document.querySelector('.navigator [title="Show chat"]').click()
    await document.activeViewTransition?.finished
  })
  assert.equal(await draft.inputValue(), 'Hold this draft')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const noTransition = await page.evaluate(() => {
    document.querySelector('[title="Toggle sidebar"]').click()
    return !document.activeViewTransition
  })
  assert.ok(noTransition)
  await page.locator('.sidebar').waitFor({ state: 'hidden' })
  await click(page, 'Toggle sidebar')
  await page.locator('.sidebar').waitFor()
  assert.deepEqual(await session.turns(), [])
})
