import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Whole design revisions in a private renderer', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-revisions-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(join(dir, 'fixture.html'), '<!DOCTYPE html><body></body>')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow}=require('electron')
    if(process.platform==='darwin') app.setActivationPolicy('prohibited')
    app.whenReady().then(()=>{
      global.requests=[]
      global.win=new BrowserWindow({show:false,focusable:false,webPreferences:{sandbox:true}})
      global.win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(e,next)=>{global.requests.push(e.url); next({cancel:true})})
      global.win.loadFile(__dirname+'/fixture.html')
    })
  `,
  )
  const fixture = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
      export * from './src/design-revision'
      export {acceptChanges,patchScreens} from './src/chat-edits'
      export {buildPrompt,parseAnswer} from './src/assistant'
      export {send,thread} from './src/dispatch'
      export {current,boot,editFolder,history,save} from './src/store'
      export {parse,normalize} from './src/html'
      import {inlineImages} from './src/markup'
      import {workspace} from './src/model'
      import {artifact,board} from './src/templates'
      import {parseRevision} from './src/design-revision'
      export function sample(kind='slides'){
        const d=artifact(kind,'Songs',390,844,'notch')
        if(kind==='slides') d.frames=['Beginning','Middle','End'].map(name=>board(name,1280,720,'<body data-s="page"><h1 data-s="title">'+name+'</h1></body>'))
        const w=workspace('Local',d)
        w.data.designs.push(artifact('free','Other'))
        return {w,d,items:d.frames.map(({id})=>({id}))}
      }
      export function context(w) {
        return {active:w.active,designs:w.data.designs.map(d=>({kind:d.kind,id:d.id,frames:d.frames.map(({id,name,x,y,w,h,html})=>({id,name,x,y,w,h,html:inlineImages(html).source,partial:false}))}))}
      }
      export function rejected(w,input,sent=context(w)){
        const before=JSON.stringify(w)
        try{parseRevision(w,input,sent)} catch(err) {
          if(JSON.stringify(w)!==before)throw Error('Rejected proposal changed the workspace.')
          return err.message
        }
        throw Error('Accepted an unsafe revision: '+JSON.stringify(input).slice(0,200))
      }
    `,
    },
    bundle: true,
    format: 'iife',
    globalName: 'fixture',
    write: false,
    loader: { '.jpg': 'empty', '.svg': 'dataurl', '.png': 'empty', '.css': 'empty' },
  })
  app = await _electron.launch({
    args: [main, '--user-data-dir=' + dir],
    env: { HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin' },
  })
  const page = await app.firstWindow()
  await page.waitForURL('**/fixture.html')
  const startupErrors = []
  page.on('pageerror', (error) => startupErrors.push(error.message))
  await page.addScriptTag({ content: fixture.outputFiles[0].text })
  assert.deepEqual(startupErrors, [], 'Load the design revision fixture')
  const run = (fn) => page.evaluate(fn)
  await t.test(
    'Concurrent layer changes merge by property and preserve insertions through undo',
    async () => {
      await run(() => {
        const { sample, normalize, acceptChanges, patchScreens } = fixture
        const { w, d } = sample()
        const f = d.frames[0]
        const before = normalize('<body data-s="page"><h1 data-s="title" style="color:red">Old</h1></body>')
        f.html = normalize(
          before.replace('red', 'blue').replace('</body>', '<p data-s="extra">Extra</p></body>'),
        )
        const prior = f.html
        const after = before.replace('Old', 'New').replace('color:red', 'color:red;font-size:32px')
        const msg = { role: 'assistant', proposals: [{ frame: f.id, before, after }] }
        acceptChanges(w, w.chats[0], msg, new Set([f.id]))
        if (!msg.applied || !['New', 'blue', 'Extra', '32px'].every((s) => f.html.includes(s)))
          throw Error(f.html)
        if (!patchScreens(w, msg, true) || f.html !== prior) throw Error('Undo removed another edit')
        for (const html of [
          before.replace('Old', 'Other'),
          before.replace('<h1', '<h1 data-s-locked="true"'),
          before.replace('red', 'green'),
        ]) {
          f.html = html
          const conflict = {
            role: 'assistant',
            proposals: [{ frame: f.id, before, after: after.replace('red', 'purple') }],
          }
          acceptChanges(w, w.chats[0], conflict, new Set([f.id]))
          if (!conflict.skipped || f.html !== html) throw Error('Conflicting change applied')
        }
      })
    },
  )
  await t.test(
    'A background revision retains concurrent edits to other pages without changing focus',
    async () => {
      await run(() => {
        const { sample, context, parseRevision, applyIncomingRevision } = fixture
        const { w, d, items } = sample()
        const rev = parseRevision(
          w,
          { design: d.id, frames: [{ ...items[0], name: 'New page' }, ...items.slice(1)] },
          context(w),
        )
        const active = (w.active = w.data.designs[1].id)
        d.frames[1].html = d.frames[1].html.replace('Middle', 'Revised')
        if (
          !applyIncomingRevision(w, rev) ||
          w.active !== active ||
          w.data.designs[0].frames[0].name !== 'New page' ||
          !w.data.designs[0].frames[1].html.includes('Revised')
        )
          throw Error('Lost another chat edit')
      })
    },
  )
  await t.test(
    'New frames clear resized hardware and stale workspace image references prevent application',
    async () => {
      const result = await run(() => {
        const { sample, context, parseRevision, applyRevision } = fixture
        const { w, d, items } = sample('mockup')
        w.data.assets.push({ id: 'local', name: 'test.png', data: 'data:image/png;base64,QQ==' })
        const revision = parseRevision(
          w,
          {
            design: d.id,
            frames: [
              { name: 'Cover', html: '<body><img src="@asset(local)"></body>' },
              items[0],
              { ...items[1], x: 2000, w: 640 },
            ],
          },
          context(w),
        )
        w.data.assets = []
        return {
          x: revision.after.frames[0].x,
          applied: applyRevision(w, revision),
          length: w.data.designs[0].frames.length,
        }
      })
      assert.ok(result.x > 2640)
      assert.equal(result.applied, false)
      assert.equal(result.length, 2)
    },
  )
  await t.test(
    'Chat applies one valid revision automatically, drops snapshots from saved messages and skips late replies',
    async () => {
      const result = await run(async () => {
        const { sample, current, boot, send, save, editFolder, thread, history } = fixture
        const { w, d, items } = sample()
        w.chats[0].draft = 'Lead with the finale'
        let data = JSON.stringify({
          version: 1,
          welcome: 2,
          examplesVersion: 1,
          current: w.id,
          projects: [{ id: 'p', name: 'Local', path: '', workspaces: [w] }],
        })
        let pending = false
        window.studio = {
          load: async () => data,
          save: async (value) => {
            data = value
          },
          ask: async () => {
            if (pending)
              editFolder(w.id, (space) => {
                space.data.designs[0].frames[0].name = 'Changed manually'
              })
            return JSON.stringify({
              answer: 'Updated',
              revision: {
                design: d.id,
                name: pending ? 'Stale' : 'Songbook',
                frames: [items[2], items[0], items[1]],
              },
            })
          },
        }
        await boot()
        await send(undefined, [])
        await save()
        const first = JSON.parse(data).projects[0].workspaces[0].chats[0].messages.at(-1)
        const firstName = current().d.name
        history()
        const undoName = current().d.name
        history(true)
        pending = true
        thread((c) => {
          c.draft = 'Change title again'
        })
        await send(undefined, [])
        await save()
        return {
          first,
          firstName,
          undoName,
          last: current().c.messages.at(-1),
          title: current().d.name,
          manual: current().d.frames[0].name,
        }
      })
      assert.equal(result.first.applied, true, result.first.text)
      assert.equal(result.first.revision, undefined)
      assert.equal(result.firstName, 'Songbook')
      assert.equal(result.undoName, 'Songs')
      assert.equal(result.last.skipped, true)
      assert.equal(result.last.revision, undefined)
      assert.equal(result.title, 'Songbook')
      assert.equal(result.manual, 'Changed manually')
    },
  )
  await t.test(
    'Real prompts allow one revision and reject mixed actions or overwrites of a truncated page',
    async () => {
      const result = await run(() => {
        const { sample, buildPrompt, parseAnswer } = fixture
        const { w, d, items } = sample()
        const c = w.chats[0]
        c.messages.push({ role: 'user', text: 'Turn the second slide into a photo essay' })
        const payload = {
          answer: 'Revised',
          revision: {
            design: d.id,
            frames: [items[0], { ...items[1], html: '<body><h1>Photo essay</h1></body>' }, items[2]],
          },
        }
        const prompt = buildPrompt(w, c, undefined, [])
        const reply = parseAnswer(w, JSON.stringify(payload), prompt)
        const mixed = [
          { edits: [{ frame: items[0].id, id: 'title', text: 'No' }] },
          { media: {} },
          { motion: {} },
          { timeline: {} },
          { create: {} },
        ].map((extra) => parseAnswer(w, JSON.stringify({ ...payload, ...extra }), prompt).role)
        const missing = parseAnswer(w, JSON.stringify(payload)).role
        d.frames[1].html = '<body>' + 'x'.repeat(380000) + '</body>'
        const partial = parseAnswer(w, JSON.stringify(payload), buildPrompt(w, c, undefined, []))
        return { mixed, missing, role: reply.role, html: reply.revision?.after.frames[1].html, partial }
      })
      assert.equal(result.role, 'assistant')
      assert.match(result.html, /Photo essay/)
      assert.deepEqual(result.mixed, Array(5).fill('error'))
      assert.equal(result.missing, 'error')
      assert.equal(result.partial.role, 'error')
      assert.match(result.partial.text, /whole page/)
    },
  )
  await t.test(
    'Rewrites, inserts, resizes, reorders and explicitly removes pages as one reversible change',
    async () => {
      const result = await run(() => {
        const { sample, context, parseRevision, applyRevision } = fixture
        const { w, d, items } = sample()
        d.frames[0].pins.push({ id: 'p', target: 'title', body: 'Remember this', x: 0.5, y: 0.25 })
        const before = JSON.stringify(w)
        const revision = parseRevision(
          w,
          {
            design: d.id,
            name: 'Reprise',
            frames: [
              { ...items[2], w: 1080, h: 1080 },
              { name: 'Intermission', html: '<body><p>Pause</p></body>' },
              {
                ...items[0],
                name: 'Finale',
                w: 1080,
                h: 1080,
                html: '<body><h1 data-s="title">Curtain call</h1></body>',
              },
            ],
            remove: [items[1].id],
          },
          context(w),
        )
        const intact = JSON.stringify(w) === before
        const applied = applyRevision(w, revision),
          duplicate = applyRevision(w, revision)
        const changed = w.data.designs[0]
        const undo = applyRevision(w, revision, true),
          restored = JSON.stringify(w) === before
        const redo = applyRevision(w, revision)
        return {
          intact,
          applied,
          duplicate,
          undo,
          restored,
          redo,
          changed,
          items,
          summary: revision.summary,
        }
      })
      for (const k of ['intact', 'applied', 'undo', 'restored', 'redo']) assert.equal(result[k], true, k)
      assert.equal(result.duplicate, false)
      const { changed, items } = result
      assert.deepEqual(
        changed.frames.map((f) => f.name),
        ['End', 'Intermission', 'Finale'],
      )
      assert.ok(changed.frames.every((f) => f.w === 1080 && f.h === 1080))
      assert.ok(!items.some((item) => item.id === changed.frames[1].id))
      assert.equal(changed.frames[0].id, items[2].id)
      assert.equal(changed.frames[2].id, items[0].id)
      assert.match(changed.frames[2].html, /Curtain call/)
      assert.match(changed.frames[2].html, /data-s="page"/)
      assert.equal(changed.frames[2].pins[0].body, 'Remember this')
      assert.match(result.summary.join(' '), /Reordered/)
    },
  )
  await t.test(
    'The real folder transaction stores version history and undo, redo, save and reload retain page identity',
    async () => {
      const result = await run(async () => {
        const { sample, context, parseRevision, applyRevision, current, boot, editFolder, history, save } =
          fixture
        const { w, d, items } = sample()
        let data = JSON.stringify({
          version: 1,
          welcome: 2,
          examplesVersion: 1,
          current: w.id,
          projects: [{ id: 'p', name: 'Local', path: '', workspaces: [w] }],
        })
        window.studio = {
          load: async () => data,
          save: async (value) => {
            data = value
          },
        }
        await boot()
        const currentIDs = () => current().d.frames.map((f) => f.id)
        const before = currentIDs()
        const revision = parseRevision(
          current().w,
          { design: d.id, frames: [{ ...items[1], name: 'New name' }, items[0]], remove: [items[2].id] },
          context(current().w),
        )
        editFolder(
          w.id,
          (folder) => {
            if (!applyRevision(folder, revision)) throw Error('Unexpected stale edit')
          },
          'apply',
        )
        const applied = currentIDs()
        const log = current().w.versions?.items.map((i) => i.source)
        history()
        const restored = currentIDs()
        history(true)
        const redo = currentIDs()
        await save()
        await boot()
        return {
          before,
          applied,
          restored,
          redo,
          log,
          reloaded: currentIDs(),
          name: current().d.frames[0].name,
        }
      })
      assert.deepEqual(result.applied, [result.before[1], result.before[0]])
      assert.deepEqual(result.restored, result.before)
      assert.deepEqual(result.redo, result.applied)
      assert.deepEqual(result.reloaded, result.applied)
      assert.ok(result.log.includes('apply'))
      assert.equal(result.name, 'New name')
    },
  )
  await t.test(
    'Device frames keep hardware, same-dimension inserts inherit it and numbered links follow retained pages',
    async () => {
      const out = await run(() => {
        const { sample, context, parseRevision, parse, rejected } = fixture
        const { w, d, items } = sample('prototype')
        const change = {
          design: d.id,
          frames: [
            { ...items[1], x: 930, y: 10 },
            { name: 'Intro', html: '<body><button data-go="3">Start</button></body>' },
            items[0],
          ],
        }
        const { after } = parseRevision(w, change, context(w))
        const dangling = rejected(w, { design: d.id, frames: [items[0]], remove: [items[1].id] })
        return {
          devices: after.frames.map((f) => f.device),
          positions: after.frames.map((f) => f.x),
          links: after.frames.map((f) => parse(f.html).querySelector('[data-go]').getAttribute('data-go')),
          dangling,
        }
      })
      assert.deepEqual(out.devices, ['notch', 'notch', 'notch'])
      assert.deepEqual(out.links, ['3', '3', '1'])
      assert.equal(out.positions[0], 930)
      assert.ok(out.positions[1] > 1320)
      assert.match(out.dangling, /links/)
    },
  )
  await t.test(
    'Unknown IDs, duplicate IDs, missing pages, invalid bounds and protected source contexts fail atomically',
    async () => {
      await run(() => {
        const { sample, context, rejected } = fixture
        const { w, d, items } = sample()
        const value = { design: d.id, frames: items, name: 'Revision' }
        for (const bad of [
          { design: w.data.designs[1].id },
          { frames: [] },
          { frames: items.slice(1) },
          { frames: [...items, items[1]] },
          { frames: [...items, { id: w.data.designs[1].frames[0].id }] },
          { frames: [...items, { id: 'invented' }] },
          { frames: [...items, { name: 'Missing content' }] },
          { frames: Array(33).fill(items[0]) },
          { remove: [items[0].id] },
          { remove: ['other'] },
          { remove: 'all' },
          { kind: 'website' },
          { name: '' },
        ])
          rejected(w, { ...value, ...bad })
        for (const props of [
          { w: 0 },
          { w: 100.2 },
          { h: 4097 },
          { w: 800 },
          { x: 20 },
          { device: 'notch' },
          { pins: [] },
          { html: 7 },
          { html: 'x'.repeat(150001) },
        ])
          rejected(w, { ...value, frames: [{ ...items[0], ...props }, ...items.slice(1)] })
        for (const props of [
          { active: 'other' },
          { creationBrief: {} },
          { measurements: { spacingOnly: true } },
          { polish: 'fix' },
          { videoStudio: true },
          { designs: [] },
        ])
          rejected(w, value, { ...context(w), ...props })
        const movie = sample('video')
        rejected(movie.w, { design: movie.d.id, frames: movie.items, name: 'Changed' })
        const motion = sample('motion')
        rejected(motion.w, {
          design: motion.d.id,
          frames: [...motion.items, { name: 'More', html: '<body>Extra</body>' }],
        })
      })
    },
  )
  await t.test('Locked, commented or partial pages cannot be overwritten or dropped', async () => {
    await run(() => {
      const { sample, context, rejected } = fixture
      for (const protection of ['locked', 'comment', 'partial']) {
        const { w, d, items } = sample()
        const frame = d.frames[0]
        if (protection === 'locked') frame.html = frame.html.replace('<h1', '<h1 data-s-locked="true"')
        if (protection === 'comment') frame.pins.push({ id: 'anchor', target: 'title' })
        const sent = context(w)
        if (protection === 'partial') sent.designs[0].frames[0].partial = true
        rejected(
          w,
          { design: d.id, frames: [{ ...items[0], html: '<body>Replaced</body>' }, ...items.slice(1)] },
          sent,
        )
        rejected(w, { design: d.id, frames: items.slice(1), remove: [frame.id] }, sent)
      }
    })
  })
  await t.test(
    'Incoming pins follow their page through a revision and undo without resurrecting resolved notes',
    async () => {
      const result = await run(() => {
        const { sample, context, parseRevision, applyRevision } = fixture
        const { w, d, items } = sample()
        const page = d.frames[0]
        const pin = { id: 'early', target: 'title', body: 'Original', x: 0.1, y: 0.7 }
        page.pins.push(pin, { ...pin, id: 'resolved' })
        const rev = parseRevision(
          w,
          {
            design: d.id,
            frames: [
              items[2],
              items[1],
              { ...items[0], html: '<body><h1 data-s="title">New title</h1></body>' },
            ],
          },
          context(w),
        )
        pin.body = 'Edited'
        d.canvasNotes = [{ id: 'one', text: 'Local note', x: 0, y: -50, w: 200, size: 16, title: false }]
        page.pins.splice(1, 1, { ...pin, id: 'late', target: 'page', body: 'Also adjust this' })
        const applied = applyRevision(w, rev)
        const after = w.data.designs[0].frames[2]
        const undo = applyRevision(w, rev, true)
        const restored = w.data.designs[0].frames[0]
        const redo = applyRevision(w, rev)
        return {
          applied,
          undo,
          redo,
          id: after.id,
          page: page.id,
          notes: w.data.designs[0].canvasNotes,
          restored: restored.pins,
          after: after.pins,
          live: page.pins,
          snapshot: rev.after.frames[2].pins.map((p) => p.body),
        }
      })
      assert.ok(result.applied && result.undo && result.redo)
      assert.equal(result.id, result.page)
      assert.equal(result.notes[0].text, 'Local note')
      assert.deepEqual(result.after, result.live)
      assert.deepEqual(result.restored, result.live)
      assert.deepEqual(result.snapshot, ['Original', 'Original'])
    },
  )
  await t.test('Removed, reused or ambiguous targets block a revision even for late pins', async () => {
    await run(() => {
      const { sample, context, parseRevision, applyRevision, rejected } = fixture
      const { w, d, items } = sample()
      const change = (html) => ({ design: d.id, frames: [{ ...items[0], html }, ...items.slice(1)] })
      rejected(w, change('<body><h1 data-s="title">One</h1><p data-s="title">Two</p></body>'))
      rejected(w, change('<body><h1 data-s="page">Body reused</h1></body>'))
      for (const input of [
        change('<body><h1>Replacement</h1></body>'),
        { design: d.id, frames: items.slice(1), remove: [items[0].id] },
      ]) {
        const live = structuredClone(w)
        const rev = parseRevision(w, input, context(w))
        live.data.designs[0].frames[0].pins.push({
          id: 'late',
          target: 'title',
          body: 'Hold on',
          x: 0.2,
          y: 0.6,
        })
        const prior = JSON.stringify(live)
        if (applyRevision(live, rev) || JSON.stringify(live) !== prior)
          throw Error('A pending pin lost its anchor')
      }
    })
  })
  await t.test(
    'A moved chat, changed dimensions, invalid pins, different active design or later edits invalidate the whole transaction',
    async () => {
      await run(() => {
        const { sample, context, parseRevision, applyRevision } = fixture
        const { w, d, items } = sample()
        const rev = parseRevision(w, { design: d.id, name: 'Revised', frames: items }, context(w))
        for (const mutate of [
          (w) => (w.id = 'elsewhere'),
          (w) => (w.active = w.data.designs[1].id),
          (w) => w.data.designs[0].frames.reverse(),
          (w) => w.data.designs[0].frames[0].pins.push({ target: 'title' }),
          (w) => (w.data.designs[0].frames[0].html += '<b>Hi</b>'),
          (w) => w.data.designs[0].frames[0].w++,
          (w) => (w.data.designs[0].frames[0].device = 'ipad'),
        ]) {
          const live = structuredClone(w)
          mutate(live)
          const prior = JSON.stringify(live)
          if (applyRevision(live, rev) || JSON.stringify(live) !== prior)
            throw Error('Overwrote stale target')
        }
      })
    },
  )
  await t.test(
    'No active markup, remote references or cross-page embedded assets. Existing inline images can be retained once.',
    async () => {
      const result = await run(() => {
        const { sample, context, parseRevision, normalize, rejected } = fixture
        const { w, d, items } = sample()
        const make = (html) => ({ design: d.id, frames: [{ ...items[0], html }, ...items.slice(1)] })
        for (const unsafe of [
          '<script>window.pwned=1</script>',
          '<img src="https://invalid.test/a">',
          '<img src="folder/pic.png">',
          '<iframe srcdoc="bad"></iframe>',
          '<div onclick="throw 1">click</div>',
          '<img src="@asset(missing)">',
          '<img src="@inline(0)">',
          '<button data-go="5">Missing page</button>',
          '<p style="background:url(//invalid.test/a)">Test</p>',
          '<form action="x"></form>',
        ])
          rejected(w, make('<body>' + unsafe + '</body>'))
        d.frames[0].html = normalize('<body><img src="data:image/png;base64,QQ=="></body>')
        rejected(w, make('<body><img src="@inline(0)"><img src="@inline(0)"></body>'))
        rejected(w, make('<body><p>@inline(0)</p></body>'))
        const { after } = parseRevision(
          w,
          make('<body><h1>Title</h1><img src="@inline(0)"></body>'),
          context(w),
        )
        return { html: after.frames[0].html, ran: window.pwned }
      })
      assert.match(result.html, /data:image\/png;base64,QQ==/)
      assert.doesNotMatch(result.html, /@inline|@asset/)
      assert.equal(result.ran, undefined)
      assert.deepEqual(await app.evaluate(() => global.requests), [])
    },
  )
})
