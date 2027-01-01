import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

test('Same-folder reference search in an isolated renderer', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-reference-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(join(dir, 'fixture.html'), '<!DOCTYPE html>')
  writeFileSync(
    main,
    `
 const {app,BrowserWindow}=require('electron')
 app.whenReady().then(()=>{
 global.requests=[]
 global.win=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
 global.win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(e,next)=>{global.requests.push(e.url);next({cancel:true})})
 global.win.loadFile(__dirname+'/fixture.html')})
 `,
  )
  const fixture = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
 export {folderContext} from './src/folder-context'
 export {buildPrompt} from './src/assistant'
 export {demoDeck,artifact} from './src/templates'
 export {workspace,chat} from './src/model'
 `,
    },
    bundle: true,
    format: 'iife',
    globalName: 'fixture',
    write: false,
    loader: { '.jpg': 'empty' },
  })
  app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  const page = await app.firstWindow()
  await page.waitForURL('**/fixture.html')
  await page.addScriptTag({ content: fixture.outputFiles[0].text })
  const run = (fn) => page.evaluate(fn)
  await t.test('Forma deck to video preserves ordered slide story, typography and color', async () => {
    const context = await run(() => {
      const { folderContext, workspace, demoDeck, artifact } = fixture
      const w = workspace('Private folder', artifact('video', 'New project'))
      const c = w.chats[0],
        deck = demoDeck()
      const other = artifact('document', 'Unrelated journal')
      w.data.designs.push(other, deck, structuredClone(deck))
      c.messages.push({ role: 'user', text: 'Make a video inspired by the Forma slides' })
      const before = JSON.stringify(w)
      const result = folderContext(w, c)
      if (JSON.stringify(w) !== before) throw Error('Mutated a design')
      return result
    })
    assert.equal(context.references.length, 1)
    const [deck] = context.references
    assert.equal(deck.kind, 'slides')
    assert.equal(deck.name, 'Forma')
    assert.deepEqual(
      deck.frames.map((f) => f.number),
      [1, 2, 3, 4, 5, 6],
    )
    assert.match(JSON.stringify(deck), /Walnut loudspeaker/)
    assert.match(JSON.stringify(deck), /Come listen/)
    assert.ok(deck.palette.includes('#ff4c1b'))
    assert.ok(deck.fonts.includes('Helvetica Neue'))
    assert.doesNotMatch(
      JSON.stringify(context),
      /Private folder|Unrelated journal|@asset|data-s|"id"|"target"/,
    )
  })
  await t.test(
    'Finds live UI and document content, including a prior active design in a fresh conversation',
    async () => {
      const result = await run(() => {
        const { folderContext, artifact, workspace } = fixture
        const w = workspace('Tests', artifact('mockup', 'Wallet'))
        const c = w.chats[0],
          app = w.data.designs[0],
          document = artifact('document', 'Field notes')
        w.data.designs.push(document)
        app.frames[0].html = '<h1>Quick wallet</h1><p>Blueberry club</p>'
        document.frames[0].html = '<h2>Winter</h2><p>Cranberry season</p>'
        c.creating = 'poster'
        const ask = (text) => {
          c.messages.push({ role: 'user', text })
          return folderContext(w, c)
        }
        const first = ask('Use Blueberry in a poster')
        app.frames[0].html = '<p>Mint membership</p>'
        const removed = ask('Use Blueberry in a poster')
        const updated = ask('Reuse the mint membership')
        const docs = ask('Write about cranberry season')
        return { first, removed, updated, docs }
      })
      assert.equal(result.first.references[0].name, 'Wallet')
      assert.equal(result.removed, undefined)
      assert.match(JSON.stringify(result.updated), /Mint membership/)
      assert.equal(result.docs.references[0].kind, 'document')
    },
  )
  await t.test(
    'A moved thread cannot query the source. Only still-current applied assistant changes count, with history enabled.',
    async () => {
      const result = await run(() => {
        const { folderContext, artifact, workspace, demoDeck, chat } = fixture
        const w = workspace('Local', artifact('video', 'Scene'))
        const c = w.chats[0],
          deck = demoDeck()
        const elsewhere = workspace('Separate folder', artifact('slides', 'OTHER_FOLDER_DATA'))
        w.data.designs.push(deck)
        c.messages = [{ role: 'user', text: 'Use Forma' }]
        c.historyThrough = 1
        const previous = folderContext(w, c)
        c.messages.push({ role: 'user', text: 'What decisions did we make in other chats about Forma?' })
        const other = chat()
        other.name = 'PRIVATE_CHAT'
        other.draft = 'DRAFT'
        other.attachments = [{ kind: 'text', name: 'PRIVATE_FILE', text: 'ATTACHMENT' }]
        const accepted = (i) => ({
          role: 'assistant',
          applied: true,
          text: 'PRIVATE_ASSISTANT',
          proposals: [{ frame: deck.frames[i].id, after: deck.frames[i].html }],
        })
        other.messages = [
          accepted(0),
          accepted(1),
          { ...accepted(2), applied: false },
          { ...accepted(3), role: 'user', text: 'PRIVATE_USER' },
          accepted(4),
        ]
        other.historyThrough = 1
        deck.frames[4].html += '<p>Changed since approval</p>'
        w.chats.push(other)
        return {
          previous,
          cross: folderContext(elsewhere, c),
          withHistory: folderContext(w, c),
          withoutHistory: folderContext(w, c, false),
        }
      })
      assert.equal(result.previous, undefined)
      assert.equal(result.cross, undefined)
      assert.deepEqual(result.withHistory.references[0].decisions.appliedFrames, [2])
      assert.equal(result.withoutHistory.references[0].decisions, undefined)
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE|OTHER_FOLDER_DATA|ATTACHMENT|DRAFT/)
    },
  )
  await t.test(
    'Integrated prompt includes current applied clip state only when history is enabled',
    async () => {
      const result = await run(() => {
        const { buildPrompt, workspace, artifact, chat } = fixture
        const w = workspace('Local', artifact('slides', 'New presentation'))
        const c = w.chats[0],
          source = artifact('video', 'Solar')
        w.data.designs.push(source)
        const other = chat()
        other.messages.push({
          role: 'assistant',
          text: 'PRIVATE_SUMMARY',
          applied: true,
          timeline: {
            clip: 'private-handle',
            after: { sourceVolume: 0.6, sourceMuted: false, mix: [], overlays: [] },
          },
        })
        w.chats.push(other)
        w.media = [
          {
            id: 'private-handle',
            duration: 8,
            design: source.id,
            kind: 'video',
            stage: 'ready',
            sourceVolume: 0.6,
            prompt: 'PRIVATE_PROMPT',
          },
        ]
        c.messages.push({ role: 'user', text: 'Build on the Solar clip' })
        const ask = (includeHistory) =>
          JSON.parse(
            buildPrompt(w, c, undefined, [], undefined, { customInstructions: '', includeHistory })
              .split('\n')
              .at(-1),
          ).folderContext
        const yes = ask(true),
          no = ask(false)
        w.media[0].sourceVolume = 0
        return { yes, no, changed: ask(true) }
      })
      assert.equal(result.yes.references[0].clips[0].timelineEdited, true)
      assert.equal(result.no.references[0].clips[0].timelineEdited, undefined)
      assert.equal(result.changed.references[0].clips[0].timelineEdited, undefined)
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE|private-handle/)
    },
  )
  await t.test('Output format is not used as a source when requesting a video from slides', async () => {
    const result = await run(() => {
      const { workspace, artifact, demoDeck, folderContext } = fixture
      const w = workspace('Local', artifact('video', 'New project'))
      w.data.designs.push(artifact('video', 'Unrelated video'), demoDeck())
      w.chats[0].messages.push({ role: 'user', text: 'Make a video from my slides' })
      return folderContext(w, w.chats[0])
    })
    assert.deepEqual(
      result.references.map((d) => d.name),
      ['Forma'],
    )
  })
  await t.test('Inactive scripts, contact details, private media, pins and drafts stay out', async () => {
    const data = await run(() => {
      const { folderContext, workspace, artifact } = fixture
      const w = workspace('Workspace', artifact('slides', 'New presentation'))
      const clip = artifact('video', 'Orbit'),
        site = artifact('website', 'Launch')
      w.data.designs.push(site, clip)
      const c = w.chats[0]
      c.draft = 'PRIVATE_DRAFT'
      c.attachments = [{ text: 'PRIVATE_NOTE' }]
      c.messages.push({ role: 'user', text: 'Use the Orbit video and Launch website' })
      const media = {
        design: clip.id,
        stage: 'ready',
        id: 'PRIVATE_CLIP_ID',
        kind: 'video',
        local: { name: 'PRIVATE_FILE.mov' },
        overlays: [{ text: 'PRIVATE_CAPTION' }],
        duration: 6,
        prompt: 'PRIVATE_PROMPT',
      }
      w.media = [media, { ...media, stage: 'failed' }, { ...media, design: 'another' }]
      const f = site.frames[0]
      f.pins.push({ body: 'PRIVATE_PIN' })
      f.html =
        '<h1>Altitude</h1><script>window.PWNED=1;PRIVATE_SCRIPT</script><img src="https://invalid.test/image" alt="PRIVATE_FILE.png"><img alt="Blue sky"><style>.not-public{display: none}</style><p class="not-public">PRIVATE_STYLE</p><p hidden>PRIVATE_HIDDEN</p><p style="display:none">PRIVATE_HIDDEN</p><p>test@test.invalid</p><p>+1 (555) 333-4444</p><p>/Users/private/test</p><p>data:image/png;base64,PRIVATE</p><input value="PRIVATE"><textarea>PRIVATE</textarea><style>body{font-family:PRIVATE;font-size:2em}</style><p>Open the observatory.</p>'
      return { context: folderContext(w, c), ran: window.PWNED }
    })
    assert.equal(data.ran, undefined)
    assert.deepEqual(data.context.references.find((d) => d.name === 'Orbit').clips, [
      { seconds: 6, textLayers: 1, audioLayers: 0 },
    ])
    assert.match(JSON.stringify(data), /Open the observatory/)
    assert.match(JSON.stringify(data), /Blue sky/)
    assert.doesNotMatch(JSON.stringify(data), /PRIVATE|555|test.invalid|Users|script|data:image/i)
    assert.deepEqual(await app.evaluate(() => global.requests), [])
  })
  await t.test(
    'A request for an unrelated active edit sends no other artifact, while an explicit late slide survives the byte budget',
    async () => {
      const data = await run(() => {
        const { folderContext, workspace, artifact, demoDeck } = fixture
        const w = workspace('Workspace', artifact('video', 'Scene'))
        const c = w.chats[0],
          deck = demoDeck()
        deck.frames = Array.from({ length: 50 }, (_, i) => ({
          ...deck.frames[0],
          name: 'Page ' + (i + 1),
          html: '<h1>Chapter ' + (i + 1) + '</h1><p>' + '山海 '.repeat(130) + (i + 1) + '</p>',
        }))
        w.data.designs.push(deck)
        c.messages.push({ role: 'user', text: 'Make the title larger' })
        const unrelated = folderContext(w, c)
        c.messages.push({
          role: 'user',
          text: 'Crea un video basado en la diapositiva 49 de la presentación Forma',
        })
        return { unrelated, referenced: folderContext(w, c) }
      })
      assert.equal(data.unrelated, undefined)
      assert.ok(data.referenced.references[0].frames.some((f) => f.number === 49))
      assert.ok(Buffer.byteLength(JSON.stringify(data.referenced)) <= 8000)
    },
  )
})
