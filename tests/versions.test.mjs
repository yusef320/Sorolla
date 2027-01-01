import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// A disposable renderer exercises real store writes and the history dialog.
// No user profile, authenticated services, assistant requests or dist build.
test('persistent frame and element versions', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-versions-'))
  let app
  const errors = []
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    }
    assert.deepEqual(errors, [])
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(
    main,
    `
  const {app,BrowserWindow,session}=require('electron')
  app.whenReady().then(()=>{
    const base=require('node:url').pathToFileURL(__dirname+'/').href
    session.defaultSession.webRequest.onBeforeRequest((req,cb)=>{
      cb({cancel:![base,'data:','about:'].some(prefix=>req.url.startsWith(prefix))})
    })
    global.win=new BrowserWindow({width:1210,height:840,show:false,webPreferences:{backgroundThrottling:false,sandbox:true}})
    global.win.loadFile(__dirname+'/index.html')
  })`,
  )
  writeFileSync(
    join(dir, 'index.html'),
    '<!DOCTYPE html><link rel="stylesheet" href="app.css"><div id="root"></div><script src="app.js"></script>',
  )
  await build({
    stdin: {
      contents: `
    import './src/style.css'
    import {createRoot} from 'react-dom/client'
    import {Versions} from './src/VersionsPanel'
    import {current,boot,save,edit,update,history,saveVersion,restoreVersion} from './src/store'
    import {apply} from './src/dispatch'
    import {versionsFor,recordChanges,restoredFrame,previewVersion} from './src/versions'
    import {modify,normalize,parse} from './src/html'
    import {initial,workspace} from './src/model'
    import {demoDeck} from './src/templates'
    const root=createRoot(document.getElementById('root'))
    const forma=()=>{
      const state=initial()
      state.projects[0].workspaces=[workspace('Studio',demoDeck())]
      state.current=state.projects[0].workspaces[0].id
      return JSON.stringify(state)
    }
    window.studio={load:async()=>localStorage.db??forma(),save:async s=>{localStorage.db=s}}
    const frame=()=>current().d.frames[0]
    const list=()=>versionsFor(current().w,current().d.id,frame().id)
    const open=(target)=>root.render(<Versions frame={frame()} target={target?{frame:frame().id,id:target}:undefined} close={()=>root.render(null)}/>)
    boot().then(()=>window.testAPI={current,edit,update,history,save,restoreVersion,saveVersion,frame,list,apply,open,modify,normalize,parse,versionsFor,recordChanges,restoredFrame,previewVersion})
    `,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    bundle: true,
    outfile: join(dir, 'app.js'),
    jsx: 'automatic',
    loader: { '.jpg': 'dataurl', '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
  })
  app = await _electron.launch({
    args: [main, '--user-data-dir=' + dir],
    env: { HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin' },
  })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.setDefaultTimeout(7500)
  await page.waitForFunction(() => window.testAPI)
  const dialog = page.getByRole('dialog', { name: 'Version history' })
  const button = (name) => dialog.getByTitle(name, { exact: true })
  const read = () =>
    page.evaluate(() => {
      const { frame, current, list, parse } = window.testAPI
      const f = frame(),
        doc = parse(f.html)
      return {
        heading: doc.querySelector('h1')?.textContent,
        subtitle: doc.querySelector('h2')?.textContent,
        other: current().d.frames[1].name,
        pins: f.pins.map((p) => p.body),
        w: f.w,
        versions: list().map((v) => ({ label: v.label, source: v.source })),
      }
    })
  await t.test(
    'approved proposals and manual changes survive restart, including a named version',
    async () => {
      await page.evaluate(() => {
        const { frame, current, edit, modify, update, apply } = window.testAPI
        edit((d) =>
          modify(d.frames[0], 'headline', (el) => {
            el.textContent = 'Tempo'
          }),
        )
        const b = frame()
        update((s) => {
          current(s).c.messages.push({
            role: 'assistant',
            text: 'Approved',
            proposals: [
              {
                frame: b.id,
                name: b.name,
                before: b.html,
                after: b.html.replace('>Tempo</h1>', '>Alto</h1>'),
              },
            ],
          })
        })
        apply(0)
        edit((d) => {
          const f = d.frames[0]
          f.w = 1300
          f.html = f.html.replace('A listening room', 'A new perspective')
          d.frames[1].name = 'Independent edit'
        })
        edit((d) => {
          d.frames[0].pins.push({
            id: 'pin',
            x: 0.5,
            y: 0.5,
            target: 'headline',
            body: 'Keep this comment',
          })
        })
        window.testAPI.open('headline')
      })
      await dialog.waitFor()
      const before = await read()
      assert.equal(before.heading, 'Alto')
      assert.deepEqual(
        before.versions.map((v) => v.source),
        ['edit', 'apply', 'edit'],
      )
      await button('Save version').click()
      await dialog.getByLabel('Version name').fill('Review copy')
      await button('Save').click()
      await dialog.getByText('Review copy', { exact: true }).first().waitFor()
      await button('Close').click()
      await page.evaluate(() => window.testAPI.save())
      await page.reload()
      await page.waitForFunction(() => window.testAPI)
      assert.equal((await read()).versions[0].label, 'Review copy')
    },
  )
  await t.test('real comparison, isolated element restore, undo and redo', async () => {
    await page.evaluate(() => window.testAPI.open('headline'))
    await button('Preview version 2').click()
    await button('Compare with current').click()
    const previews = dialog.locator('.vh-stage iframe')
    await previews.nth(1).waitFor()
    assert.equal(await previews.count(), 2)
    assert.equal(await previews.first().getAttribute('sandbox'), 'allow-same-origin')
    const titles = dialog.locator('.vh-stage').frameLocator('iframe')
    await titles.first().getByRole('heading', { name: 'Tempo', exact: true }).waitFor()
    await titles.last().getByRole('heading', { name: 'Alto', exact: true }).waitFor()
    await dialog.locator('.vh-thumbnail iframe').first().waitFor()
    await button('Restore element').click()
    await dialog.waitFor({ state: 'hidden' })
    const restored = await read()
    assert.equal(restored.heading, 'Tempo')
    assert.equal(restored.subtitle, 'A new perspective')
    assert.equal(restored.w, 1300)
    assert.equal(restored.other, 'Independent edit')
    assert.deepEqual(restored.pins, ['Keep this comment'])
    await page.evaluate(() => window.testAPI.history())
    assert.equal((await read()).heading, 'Alto')
    await page.evaluate(() => window.testAPI.history(true))
    assert.equal((await read()).heading, 'Tempo')
  })
  await t.test(
    'whole slide restores dimensions and HTML while preserving live pins and siblings',
    async () => {
      await page.evaluate(() => window.testAPI.open())
      await button('Preview version 1').click()
      await button('Restore slide').click()
      await dialog.waitFor({ state: 'hidden' })
      const restored = await read()
      assert.equal(restored.heading, 'Forma')
      assert.equal(restored.subtitle, 'A listening room')
      assert.equal(restored.w, 1280)
      assert.equal(restored.other, 'Independent edit')
      assert.deepEqual(restored.pins, ['Keep this comment'])
      assert.equal(restored.versions[0].source, 'restore')
      await page.evaluate(() => window.testAPI.history())
      assert.equal((await read()).w, 1300)
    },
  )
  await t.test('stale or foreign revisions, absent and locked elements are rejected', async () => {
    const result = await page.evaluate(() => {
      const { current, frame, edit, restoreVersion, versionsFor, list, restoredFrame } = window.testAPI
      const old = frame()
      const v = list()[0]
      edit((d) => {
        d.frames[0].name = 'Latest title'
      })
      const errors = []
      for (const check of [
        () => restoreVersion(old, v),
        () => restoreVersion(frame(), { ...v, id: 'foreign' }),
        () => restoredFrame(old, old, 'missing'),
        () =>
          restoredFrame(
            {
              ...old,
              html: old.html.replace('data-s="headline"', 'data-s="headline" data-s-locked="true"'),
            },
            old,
            'headline',
          ),
      ]) {
        try {
          check()
        } catch (e) {
          errors.push(e.message)
        }
      }
      return { errors, title: frame().name, elsewhere: versionsFor(current().w, 'other-design', old.id) }
    })
    assert.equal(result.errors.length, 4)
    assert.equal(result.title, 'Latest title')
    assert.deepEqual(result.elsewhere, [])
  })
  await t.test('coalesces typing, deduplicates inline media and prunes unreachable bytes', async () => {
    const result = await page.evaluate(() => {
      const { recordChanges, previewVersion } = window.testAPI
      const bytes = 'data:image/png;base64,' + 'ABCD'.repeat(1024)
      let b = {
        id: 'f',
        name: 'Cover',
        x: 0,
        y: 0,
        w: 800,
        h: 600,
        pins: [],
        html: '<img src="' + bytes + '"><p>A</p>',
      }
      const data = (f) => ({ designs: [{ id: 'one', frames: [f] }] })
      const w = { data: data(b) }
      function change(next) {
        const after = data(next)
        w.versions = recordChanges(w, after, 'edit').log
        w.data = after
        b = next
      }
      change({ ...b, html: b.html.replace('A</p>', 'AB</p>') })
      change({ ...b, html: b.html.replace('AB</p>', 'ABC</p>') })
      const typing = w.versions.items.length
      for (let i = 1; i <= 38; i++) change({ ...b, x: i })
      const items = w.versions.items.length
      const copies = JSON.stringify(w.versions).split(bytes).length - 1
      const recovered = previewVersion(w, w.versions.items[0]).html === b.html
      for (let i = 1; i <= 35; i++) change({ ...b, html: '<p>New</p>', y: i })
      return { typing, items, copies, recovered, remaining: Object.keys(w.versions.media) }
    })
    assert.deepEqual(result, { typing: 1, items: 32, copies: 1, recovered: true, remaining: [] })
  })
  await t.test('named versions stay accessible after a burst of edits', async () => {
    const result = await page.evaluate(() => {
      const { saveVersion, frame, list, edit } = window.testAPI
      const id = saveVersion(frame(), 'Original layout')
      for (let i = 0; i < 42; i++)
        edit((d) => {
          d.frames[0].x += 1
        })
      return {
        count: list().length,
        named: list().find((item) => item.id === id)?.label,
        latest: list()[0].source,
      }
    })
    assert.deepEqual(result, { count: 32, named: 'Original layout', latest: 'edit' })
    // Flush the coalesced edits before Electron starts quitting. The last
    // named version must also survive the actual serialized round trip.
    assert.equal(await page.evaluate(() => window.testAPI.save()), true)
    await page.reload()
    await page.waitForFunction(() => window.testAPI)
    assert.ok(await page.evaluate(() => window.testAPI.list().some((v) => v.label === 'Original layout')))
  })
})
