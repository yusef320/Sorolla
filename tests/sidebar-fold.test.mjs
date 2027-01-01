import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('Sidebar folds folders, moves a chat and keeps navigation and search in reach', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-sidebar-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const main = join(dir, 'main.cjs')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow} = require('electron')
    app.whenReady().then(()=>{
      global.win=new BrowserWindow({show:false,width:1180,height:840,webPreferences:{sandbox:true,backgroundThrottling:false}})
      win.loadFile(__dirname+'/test.html')
    })
  `,
  )
  writeFileSync(
    join(dir, 'test.html'),
    '<!DOCTYPE html><link rel="stylesheet" href="fixture.css"><div id="root"></div><script src="fixture.js"></script>',
  )
  await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
      import {createRoot} from 'react-dom/client'
      import {useState} from 'react'
      import './src/style.css'
      import './src/chat.css'
      import {Sidebar,Tabs,Search} from './src/Chrome'
      import {boot,current,update,useDB} from './src/store'
      import {initial,workspace,activateChat,startChat} from './src/model'
      import {demoDeck} from './src/templates'
      import './src/finish.css'
      import './src/appearance.css'

      const seed=initial()
      seed.projects[0].name='On this Mac' // legacy unlinked project
      const primary=workspace('Studio',demoDeck())
      seed.projects[0].workspaces=[primary]
      seed.current=primary.id
      const extra=workspace('Campaign')
      extra.id='campaign' // folds are saved by ID
      extra.data.designs[0].name='Outdoor'
      extra.data.designs[0].kind='video'
      extra.media=[{id:'scene',design:extra.data.designs[0].id,kind:'video',stage:'ready',prompt:'private-media-request',
        comments:[{id:'wave',at:34.5,body:'Cut before the lighthouse'}]}]
      primary.chats[0].name='Review the color palette of this pitch deck'
      primary.chats[0].messages=[{role:'user',text:'Choose a warm café background'}]
      const sample=primary.data.designs[0].frames[1]
      sample.name='Tropical courtyard'
      sample.html='<style>.secret{display:none}</style><main><h1>Rooftop marigolds</h1><p hidden>hidden-copy</p><p class="secret">secret-value</p><span style="visibility:hidden">offscreen-word</span><img src="https://invalid.test/untrusted.jpg"></main>'
      sample.pins=[{id:'annotation',target:'t',body:'Change the doorway color',x:10,y:15}]
      window.slide=sample.id
      primary.data.designs.push({...extra.data.designs[0],kind:'poster',name:'Poster',id:'poster'})
      const original=primary.thread
      const next=startChat(primary)
      next.designId='poster'
      next.name='Refine copy'
      primary.thread=original
      seed.projects[0].workspaces.push(extra)
      seed.projects.push({name:'Archive',path:'/demo/Archive',id:'archive',workspaces:[workspace('Past work')]})
      window.studio={load:async()=>JSON.stringify(seed),save:async()=>{}}
      window.active=()=>current().w.name
      function Harness(){
        const {w,d}=current(useDB())
        const [side,toggle]=useState(true)
        const [chat,setChat]=useState(false)
        const [search,show]=useState(false)
        const action=(kind,id)=>kind==='chat'?setChat(v=>!v):kind==='search'?show(true):window.lastAction={kind,id}
        const choose=(id,thread)=>update(s=>{
          s.current=id
          if(thread)activateChat(current(s).w,thread)
        })
        return <><Tabs side={side} toggle={()=>toggle(v=>!v)} chat={chat} action={action} zoom={1}/>
          <div className="body" style={{height:'calc(100% - 47px)'}}>
          {side&&<Sidebar key={w.id+d.id} showPreview={()=>{}} chatOpen={chat} action={action} newWorkspace={id=>action('new workspace',id)} choose={choose}/>}
          {chat&&<div className="cp-chat"><header><button aria-label="Close chat" onClick={()=>setChat(false)}>Close panel</button></header></div>}
          </div>{search&&<Search close={()=>show(false)} choose={choose} jump={target=>window.jump=target}/>}</>
      }
      boot().then(()=>createRoot(document.getElementById('root')).render(<Harness/>))
    `,
    },
    bundle: true,
    jsx: 'automatic',
    outfile: join(dir, 'fixture.js'),
    loader: { '.jpg': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
  })
  const app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  t.after(() => app.close())
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.setDefaultTimeout(8000)
  const side = page.locator('.sidebar')
  const btn = (title) => side.getByTitle(title, { exact: true })
  const row = (name) => side.getByRole('treeitem', { name, exact: true })
  const menu = async (name, item) => {
    await row(name).click({ button: 'right' })
    await side.getByRole('menuitem', { name: item, exact: true }).click()
  }
  await side.waitFor()
  await t.test(
    'Navigation keeps the sidebar toggle first and shows the chat opener only when needed',
    async () => {
      const nav = page.getByRole('group', { name: 'Navigation' })
      const toggle = nav.getByTitle('Toggle sidebar')
      const show = nav.getByTitle('Show chat')
      const close = page.getByRole('button', { name: 'Close chat' })
      for (const width of [940, 1180]) {
        await app.evaluate(
          ({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 840),
          width,
        )
        await page.waitForFunction((w) => window.innerWidth === w, width)
        for (const sidebar of [true, false]) {
          const history = sidebar ? ['Back', 'Forward'] : []
          for (const open of [false, true]) {
            const names = await nav.locator('button').evaluateAll((buttons) => buttons.map((b) => b.title))
            assert.deepEqual(names, ['Toggle sidebar', ...history, ...(open ? [] : ['Show chat'])])
            const box = await toggle.boundingBox()
            assert.ok(box.x >= 75, 'traffic lights remain unobstructed')
            if (sidebar) {
              const back = await nav.getByTitle('Back').boundingBox()
              const forward = await nav.getByTitle('Forward').boundingBox()
              assert.ok(back.x >= box.x + box.width)
              assert.ok(forward.x >= back.x + back.width)
              if (!open) assert.ok((await show.boundingBox()).x >= forward.x + forward.width)
            } else assert.equal(box.x, 92)
            if (!open) {
              assert.ok((await show.boundingBox()).x >= box.x + box.width)
              await show.click()
              await close.waitFor()
            } else {
              assert.ok(
                (await nav.boundingBox()).x + (await nav.boundingBox()).width <=
                  (await close.boundingBox()).x,
              )
              await close.click()
              await show.waitFor()
            }
          }
          await toggle.click()
          await side.waitFor({ state: sidebar ? 'hidden' : 'visible' })
        }
      }
      await show.click()
      await close.waitFor()
    },
  )
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await t.test('Design systems opens directly and folder settings target the right workspace', async () => {
    const actions = await side
      .locator('.side-actions button')
      .evaluateAll((buttons) => buttons.map((b) => b.title))
    assert.deepEqual(actions, ['New design', 'Design systems', 'Import design'])
    await btn('Design systems').click()
    assert.equal(await page.evaluate(() => window.lastAction.kind), 'systems')
    for (const name of ['Studio', 'Campaign', 'Past work']) {
      await menu(name, 'Folder settings')
      const id = (await row(name).getAttribute('data-row')).replace('workspace-', '')
      assert.deepEqual(await page.evaluate(() => window.lastAction), { kind: 'folder-settings', id })
      assert.equal(await page.evaluate(() => window.active()), 'Studio')
    }
    await menu('Past work', 'New folder')
    assert.deepEqual(await page.evaluate(() => window.lastAction), { kind: 'new workspace', id: 'archive' })
  })
  const highlighted = async (name) => {
    assert.equal(await side.locator('[data-highlight]').count(), 1)
    assert.equal(await side.locator('[data-highlight]').getAttribute('aria-label'), name)
  }
  assert.match(await row('Past work').getAttribute('title'), /\/demo\/Archive/)
  await highlighted('Review the color palette of this pitch deck')
  await page.getByRole('button', { name: 'Close chat' }).click()
  await highlighted('Forma')
  await row('Studio').click()
  await row('Forma').waitFor({ state: 'detached' })
  await highlighted('Studio')
  await row('Studio').click()
  await highlighted('Forma')
  await row('Poster').click()
  await highlighted('Poster')
  assert.equal(await page.evaluate(() => window.active()), 'Studio')
  await menu('Poster', 'Show chats')
  await row('Refine copy').dragTo(row('Campaign'))
  await page.waitForFunction(() => window.active() === 'Campaign')
  await row('Refine copy').waitFor()
  await row('Campaign').click()
  await page.reload()
  await side.waitFor()
  assert.equal(await row('Campaign').getAttribute('aria-expanded'), 'false', 'folds are remembered')
  await row('Campaign').click()
  await row('Forma').click()
  await t.test('Search filters, matches message text and opens the keyboard selection', async () => {
    const dialog = page.getByRole('dialog', { name: 'Search Sorolla' })
    const input = dialog.getByRole('textbox')
    const options = dialog.getByRole('listbox')
    const selected = options.getByRole('option', { selected: true })
    const location = dialog.getByLabel('Search location')
    let remote = 0
    await page.route('https://invalid.test/**', (r) => {
      remote++
      return r.abort()
    })
    for (const [q, label] of [
      ['rooftop marigolds', 'Slide 2'],
      ['tropical courtyard', 'Slide 2'],
      ['doorway color', 'Comment'],
    ]) {
      await btn('Search').click()
      assert.equal(await location.inputValue(), 'current')
      assert.equal(await dialog.locator('.search-location span').innerText(), 'Studio')
      await input.fill(q)
      assert.match(await selected.innerText(), new RegExp(label))
      await input.press('Enter')
      assert.ok(await page.evaluate(() => window.jump?.frame === window.slide))
    }
    await btn('Search').click()
    for (const text of [
      'hidden-copy',
      'secret-value',
      'offscreen-word',
      'private-media-request',
      'untrusted.jpg',
      '/demo/Archive',
    ]) {
      await input.fill(text)
      assert.equal(await options.getByRole('option').count(), 0)
    }
    assert.equal(remote, 0)
    await input.fill('')
    await location.selectOption('all')
    assert.ok(await options.getByRole('option').filter({ hasText: 'Archive' }).count())
    await location.selectOption('current')
    await input.fill('Project Archive')
    assert.equal(await dialog.locator('.search-other').count(), 1)
    assert.match(await selected.innerText(), /Project · Archive/)
    await input.fill('Local')
    assert.match(await selected.innerText(), /Local/)
    await dialog.getByTitle('Chats').click()
    await input.fill('cafe studio')
    assert.match(await selected.innerText(), /warm café/)
    assert.equal(await selected.locator('.search-snippet mark').innerText(), 'café')
    await dialog.getByTitle('Clear search').click()
    await dialog.getByRole('button', { name: 'Designs', exact: true }).click()
    await input.fill('Studio')
    await input.press('ArrowDown')
    assert.match(await selected.innerText(), /Poster/)
    await input.press('Enter')
    await page.locator('.tab.chosen').filter({ hasText: 'Poster' }).waitFor()
    await btn('Search').click()
    await input.fill('no-such-design')
    await dialog.getByText('No matches').waitFor()
    await input.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await btn('Search').click()
    await dialog.getByTitle('Comments').click()
    await input.fill('lighthouse')
    assert.match(await selected.innerText(), /0:34.500/)
    await input.press('Enter')
    assert.deepEqual(
      await page.evaluate(() => [window.jump.jobId, window.jump.commentId, window.active()]),
      ['scene', 'wave', 'Campaign'],
    )
    await btn('Search').click()
    await input.fill('campaign')
    await dialog.getByTitle('Folders').click()
    await input.press('Enter')
    await page.locator('.tab.chosen').filter({ hasText: 'Outdoor' }).waitFor()
    await row('Campaign').click()
    await row('Outdoor').waitFor({ state: 'detached' })
    await btn('Search').click()
    await input.fill('Campaign')
    await input.press('Enter')
    await row('Outdoor').waitFor()
    for (const control of ['Undo', 'Redo', 'Fit all frames', 'Zoom'])
      assert.equal(await page.locator('.design-tabs').getByTitle(control, { exact: true }).count(), 0)
  })
  assert.deepEqual(errors, [])
})
