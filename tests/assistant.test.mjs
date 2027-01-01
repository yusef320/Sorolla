import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Assistant context and proposed edits in an isolated renderer', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-assistant-'))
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
  const {app,BrowserWindow}=require("electron")
  app.whenReady().then(()=>{
    global.testWindow=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
    global.testWindow.loadFile(__dirname+'/fixture.html')
  })
 `,
  )
  const fixture = await build({
    stdin: {
      contents: `
 export * from './src/assistant'
 export * from './src/video-proposal'
 export * from './src/model'
 import {initial as seed} from './src/model'
 import {artifact} from './src/templates'
 export function initial(){
  const state=seed(), w=state.projects[0].workspaces[0], d=artifact('website','Listening room')
  w.data.designs=[d];w.active=d.id;w.chats[0].designId=d.id
  return state
 }
 export * from './src/templates'
 export * from './src/html'
 `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: 'iife',
    globalName: 'fixture',
    write: false,
    loader: { '.jpg': 'empty' },
  })
  app = await _electron.launch({
    args: [main, '--user-data-dir=' + dir],
  })
  const page = await app.firstWindow()
  await page.waitForURL('**/fixture.html')
  await page.addScriptTag({ content: fixture.outputFiles[0].text })
  const run = (fn) => page.evaluate(fn)
  await t.test('Only the first successful reply requests a chat title, even with history off', async () => {
    const result = await run(() => {
      const { initial, buildPrompt, parseAnswer } = fixture
      const w = initial().projects[0].workspaces[0],
        c = w.chats[0]
      const user = { role: 'user', text: '¿Qué colores mejorarían el contraste?' }
      c.messages = [user]
      const ask = () => buildPrompt(w, c, undefined, [], undefined, { includeHistory: false })
      const prompt = ask()
      const read = (title) => parseAnswer(w, JSON.stringify({ answer: 'Azul oscuro.', title }), prompt)
      const answer = read('Contraste de color')
      c.messages.push(answer, user)
      const next = ask()
      c.messages = [user]
      c.renamed = true
      return [prompt, answer, next, ask(), read('broken\nname')]
    })
    assert.match(result[0], /top-level "title".*user’s language/)
    assert.deepEqual(result[1], { role: 'assistant', text: 'Azul oscuro.', title: 'Contraste de color' })
    assert.doesNotMatch(result[2], /top-level "title"/)
    assert.doesNotMatch(result[3], /top-level "title"/)
    assert.deepEqual(result[4], { role: 'assistant', text: 'Azul oscuro.' })
  })
  await t.test('movie turns preserve model-authored sound without adding a default score', async () => {
    const results = await run(() => {
      const { initial, buildPrompt, parseAnswer } = fixture
      const w = initial().projects[0].workspaces[0],
        c = w.chats[0]
      return [
        'Make a 3D video',
        'Create a video without audio',
        'Make a video, do not add music, only a noise sweep',
      ].map((text, i) => {
        c.messages = [{ role: 'user', text }]
        const prompt = buildPrompt(w, c, undefined, [])
        const context = JSON.parse(prompt.split('\n').at(-1))
        const motion = {
          name: 'Cube',
          score: [undefined, false, { layers: [{ wave: 'noise', notes: [[0.5, 1, 200, 0.3, 800]] }] }][i],
          html: '<html><head><style>@keyframes move{to{left:100%}}i{animation:move 2s}</style></head><body><i>Cube</i></body></html>',
        }
        const reply = parseAnswer(w, JSON.stringify({ answer: 'Done', motion }), prompt)
        return [
          !!context.motionInstructions,
          !!context.componentInstructions,
          !!context.revisionInstructions,
          reply.motion.score === false,
        ]
      })
    })
    assert.deepEqual(
      results,
      [true, true, false].map((muted) => [true, false, false, muted]),
    )
  })
  await t.test('a model can request narration alongside its own scene and score', async () => {
    const result = await run(() => {
      const { initial, buildPrompt, parseAnswer } = fixture
      const w = initial().projects[0].workspaces[0],
        c = w.chats[0]
      c.messages = [{ role: 'user', text: 'Make a video with music and narration' }]
      const prompt = buildPrompt(w, c, undefined, [])
      const motion = {
        name: 'Sunrise',
        html: '<html><head><style>@keyframes rise{to{top:0}}i{animation:rise 2s}</style></head><body><i>Sunrise</i></body></html>',
        score: { layers: [{ wave: 'sine', notes: [[0, 1, 440, 0.2]] }] },
      }
      const request = (kind) =>
        parseAnswer(
          w,
          JSON.stringify({
            answer: 'Ready',
            motion: { ...motion, media: { kind, prompt: 'Good morning' } },
          }),
          prompt,
        )
      return [request('speech'), request('video').role]
    })
    assert.deepEqual(result[0].media, { kind: 'speech', prompt: 'Good morning' })
    assert.ok(result[0].motion.score.layers.length)
    assert.equal(result[1], 'error')
  })
  await t.test('a score-only edit preserves scene markup, dimensions and timing', async () => {
    const [reply, invalid] = await run(() => {
      const { workspace, artifact, buildPrompt, parseAnswer } = fixture
      const w = workspace('Scratch', artifact('video', 'Product'))
      w.activeVideo = { [w.active]: 'take' }
      w.media = [
        {
          id: 'take',
          design: w.active,
          kind: 'video',
          stage: 'ready',
          duration: 5,
          motion: {
            name: 'Loop',
            w: 720,
            h: 1280,
            html: '<html><head><style>@keyframes slide{to{left:100%}}i{animation:slide 5s}</style></head><body><i>Still here</i></body></html>',
          },
        },
      ]
      const prompt = buildPrompt(w, w.chats[0], undefined, [])
      const request = (score) =>
        parseAnswer(w, JSON.stringify({ answer: 'Ready', motion: { score } }), prompt)
      return [request({ layers: [{ wave: 'sine', notes: [[0, 1, 440, 0.2]] }] }), request({ layers: [] })]
    })
    assert.equal(reply.motionDuration, 5)
    assert.equal(reply.motion.w, 720)
    assert.equal(reply.motion.h, 1280)
    assert.match(reply.motion.html, /Still here/)
    assert.equal(invalid.role, 'error')
  })
  await t.test('3D scenes keep compact editable source and render shaded faces locally', async () => {
    const result = await run(() => {
      const { initial, buildPrompt, parseAnswer, renderHTML, parse } = fixture
      const w = initial().projects[0].workspaces[0],
        c = w.chats[0]
      c.messages = [{ role: 'user', text: 'Make a 3D video' }]
      const prompt = buildPrompt(w, c, undefined, [])
      const motion = {
        name: 'Solids',
        html: '<html><head><style>@keyframes spin{to{transform:rotateY(1turn)}}body{perspective:900px}div{animation:spin 4s}</style></head><body><div data-sorolla-solid="box 120 70 40 #3344ef"></div><div data-sorolla-solid="cylinder 80 150 #eeeeee"></div><div data-sorolla-solid="box -1 1 1 #ffffff"></div></body></html>',
      }
      const { html } = parseAnswer(w, JSON.stringify({ answer: 'Ready', motion }), prompt).motion
      const doc = parse(renderHTML({ html }, [], false))
      return [
        prompt.includes('data-sorolla-solid'),
        html.includes('<span'),
        ...Array.from(doc.body.children, (el) => el.children.length),
        doc.querySelector('span').style.transform,
        doc.querySelector('span').style.backgroundColor,
      ]
    })
    assert.deepEqual(result.slice(0, 5), [true, false, 6, 34, 0])
    assert.match(result[5], /translateZ\(20px\)/)
    assert.ok(result[6])
  })
  await t.test('fresh briefs only include full source for explicitly referenced designs', async () => {
    const result = await run(() => {
      const { initial, buildPrompt, artifact } = fixture
      const w = initial().projects[0].workspaces[0],
        c = w.chats[0]
      const other = artifact('slides', 'Other')
      w.data.designs.push(other)
      c.creating = 'auto'
      c.messages = [{ role: 'user', text: 'Make a 3D video' }]
      const sources = () =>
        JSON.parse(buildPrompt(w, c, undefined, []).split('\n').at(-1)).designs.map((d) =>
          d.frames.some((f) => !!f.html),
        )
      const fresh = sources()
      c.messages[0].referenceDesign = other.id
      return [fresh, sources()]
    })
    assert.deepEqual(result, [
      [false, false],
      [false, true],
    ])
  })
  await t.test('latest design, selected comments and only this conversation', async () => {
    const { payload, label } = await run(() => {
      const { initial, artifact, buildPrompt, describeContext, chat } = fixture
      const w = initial().projects[0].workspaces[0],
        c = w.chats[0],
        b = w.data.designs[0].frames[1]
      w.data.designs.push(artifact('slides', 'Research deck'))
      w.data.assets.push({
        id: 'local',
        name: 'reference.jpg',
        data: 'IMAGE_BYTES',
      })
      b.html = b.html.replace('@asset(florence)', 'data:image/jpeg;base64,INLINE_BYTES')
      b.pins.push(
        { ...b.pins[0], id: 'second', body: 'Increase contrast.' },
        { ...b.pins[0], id: 'omitted', body: 'PRIVATE_NOTE' },
      )
      const other = chat()
      other.messages.push({ role: 'user', text: 'OTHER_CHAT' })
      w.chats.push(other)
      c.messages.push(
        { role: 'error', text: 'LOGS' },
        {
          role: 'user',
          text: 'Inspect this.',
          target: { frame: b.id, id: 'headline' },
          context: 'PRIOR_COMMENTS',
        },
        { role: 'assistant', text: 'What next?' },
        { role: 'user', text: 'Refine this.' },
      )
      const target = { frame: b.id, id: 'headline' },
        pins = [b.pins[0].id, 'second']
      return {
        payload: buildPrompt(w, c, target, pins),
        label: describeContext(w, target, pins),
      }
    })
    const p = JSON.parse(payload.split('\n').at(-1))
    assert.equal(p.designs.length, 2)
    assert.equal(p.designs[1].kind, 'slides')
    assert.equal(p.comments.length, 2)
    assert.equal(p.selection.id, 'headline')
    assert.equal(p.conversation[0].target, undefined)
    assert.deepEqual(p.conversation.at(-1).target, p.selection)
    assert.equal(p.conversation.at(-1).text, 'Refine this.')
    assert.match(label, /Increase contrast/)
    assert.match(payload, /@inline\(0\)/)
    assert.doesNotMatch(payload, /OTHER_CHAT|PRIVATE_NOTE|IMAGE_BYTES|INLINE_BYTES|LOGS|PRIOR_COMMENTS/)
  })
  await t.test(
    "new threads receive all latest designs and none of an earlier thread's messages",
    async () => {
      const { payload, label } = await run(() => {
        const { initial, artifact, buildPrompt, describeContext, chat } = fixture
        const w = initial().projects[0].workspaces[0]
        w.chats[0].messages.push({ role: 'user', text: 'PREVIOUS_THREAD' })
        const deck = artifact('slides', 'Presentation')
        w.data.designs.push(deck)
        w.active = deck.id
        const slide = deck.frames[1]
        slide.html = slide.html.replace('</body>', '<p data-s="new">Revised slide</p></body>')
        const c = chat()
        w.chats.push(c)
        const target = { frame: slide.id, id: '' }
        return {
          payload: buildPrompt(w, c, target, []),
          label: describeContext(w, target, []),
        }
      })
      const p = JSON.parse(payload.split('\n').at(-1))
      assert.equal(p.active, p.designs[1].id)
      assert.equal(p.selection.frame, p.designs[1].frames[1].id)
      assert.equal(label, p.designs[1].frames[1].name)
      assert.match(p.designs[1].frames[1].html, /Revised slide/)
      assert.equal(p.conversation.length, 0)
      assert.doesNotMatch(payload, /PREVIOUS_THREAD/)
    },
  )
  await t.test('one prompt proposes a new multi-slide deck without touching the workspace', async () => {
    const { reply, same, hasCreationInstructions, hasIds } = await run(() => {
      const { initial, buildPrompt, parseAnswer, parse } = fixture
      const w = initial().projects[0].workspaces[0],
        chat = w.chats[0]
      chat.messages.push({
        role: 'user',
        text: 'Make a 3-slide deck for the tram museum.',
      })
      const snapshot = JSON.stringify(w)
      const prompt = buildPrompt(w, chat, undefined, [])
      const frames = ['Tram museum', 'First electric line', 'Restoration data: ridership and mileage'].map(
        (name, i) => ({
          name,
          ...(i === 0 ? { w: 1600, h: 900 } : {}),
          html: '<html><head><style>body{margin:0}</style></head><body><h1>' + name + '</h1></body></html>',
        }),
      )
      const raw = JSON.stringify({
        answer: 'Review this presentation.',
        create: { name: 'The tram museum', kind: 'slides', frames },
      })
      const reply = parseAnswer(w, raw, prompt)
      return {
        reply,
        same: snapshot === JSON.stringify(w),
        hasCreationInstructions:
          prompt.includes('"create":') &&
          prompt.includes('one complete, self-contained HTML frame per slide'),
        hasIds: reply.creation?.frames.every((f) => parse(f.html).querySelector('h1[data-s]')),
      }
    })
    assert.equal(reply.role, 'assistant', reply.text)
    assert.ok(same && hasCreationInstructions && hasIds)
    assert.equal(reply.proposals, undefined)
    assert.equal(reply.creation.kind, 'slides')
    assert.equal(reply.creation.name, 'The tram museum')
    const { frames, id } = reply.creation
    assert.equal(frames.length, 3)
    assert.equal(new Set([id, ...frames.map((f) => f.id)]).size, 4)
    assert.ok(
      frames.every((f) => f.w === 1600 && f.h === 900 && f.pins.length === 0 && f.x === 0 && f.y === 0),
    )
    assert.match(frames[2].html, /Restoration/)
    assert.doesNotMatch(JSON.stringify(reply.creation), /Listening room/)
  })
  await t.test(
    'Video timeline proposals use the current clip, isolate audio, and reject stale edits',
    async () => {
      const result = await run(() => {
        const { workspace, buildPrompt, parseAnswer, artifact, clipForProposal } = fixture
        const w = workspace('Scratch', artifact('video', 'Product'))
        const c = w.chats[0]
        const job = {
          id: 'a',
          kind: 'video',
          stage: 'ready',
          design: w.active,
          duration: 5,
          prompt: 'Secret',
          local: { name: 'PRIVATE.mov' },
        }
        w.media = [
          job,
          { ...job, id: 'b', kind: 'music', local: undefined },
          { ...job, id: 'c', design: 'other', kind: 'sound' },
        ]
        const prompt = buildPrompt(w, c, undefined, [])
        const parse = (patch) =>
          parseAnswer(
            w,
            JSON.stringify({ answer: 'Review timing', timeline: { clip: 'a', ...patch } }),
            prompt,
          )
        const valid = parse({
          sourceVolume: 0.6,
          captions: [{ text: 'Atelier', start: 0.4, end: 3 }],
          audio: [{ source: 'b', start: 1, duration: 3, volume: 0.5 }],
        })
        const bad = [
          parse({ clip: 'c', sourceMuted: true }),
          parse({ captions: [{ text: 'X', start: 2, end: 6 }] }),
          parse({ audio: [{ source: 'c', duration: 2 }] }),
          parse({ audio: [{ source: 'b', duration: 3, trim: 4 }] }),
          parse({ captions: [{ id: 'missing', remove: true }] }),
          parse({ sourceVolume: 2 }),
        ]
        const before = !!clipForProposal(w, valid.timeline, false)
        Object.assign(job, valid.timeline.after)
        const undo = !!clipForProposal(w, valid.timeline, true)
        job.overlays[0] = { ...job.overlays[0], text: 'Changed' }
        job.sourceMuted = true
        const stale =
          !clipForProposal(w, valid.timeline, true) && !clipForProposal(w, valid.timeline, false)
        return [
          valid.role,
          valid.timeline.before,
          valid.timeline.after.mix[0].source,
          bad.every((m) => m.role === 'error'),
          before,
          undo,
          stale,
          /PRIVATE|Secret/.test(prompt),
        ]
      })
      assert.deepEqual(result, [
        'assistant',
        { mix: [], overlays: [], sourceMuted: false, sourceVolume: 1 },
        'b',
        true,
        true,
        true,
        true,
        false,
      ])
    },
  )
  await t.test(
    'Hardware measurements, generated screens and video briefs use the actual editor context',
    async () => {
      const result = await run(() => {
        const { workspace, buildPrompt, parseAnswer, artifact } = fixture
        const w = workspace('Scratch', artifact('prototype', 'Demo'))
        const c = w.chats[0],
          b = w.data.designs[0].frames[0]
        b.device = 'notch'
        b.w = 390
        b.h = 844
        const payload = (p) => JSON.parse(p.slice(p.lastIndexOf('\n') + 1))
        const context = payload(buildPrompt(w, c, undefined, []))
        c.creating = 'mockup'
        c.device = 'ipad'
        const prompt = buildPrompt(w, c, undefined, [])
        const answer = parseAnswer(
          w,
          JSON.stringify({
            answer: 'Done',
            create: {
              kind: 'mockup',
              name: 'Ticket',
              frames: [{ name: 'Start', html: '<body><h1>Ticket</h1></body>' }],
            },
          }),
          prompt,
        )
        // Prototypes use their viewport dimensions without simulated hardware.
        c.creating = 'prototype'
        c.size = [1440, 900]
        const prototype = buildPrompt(w, c, undefined, [])
        const screen = parseAnswer(
          w,
          JSON.stringify({
            answer: 'Done',
            create: {
              kind: 'prototype',
              name: 'Checkout',
              frames: [{ name: 'Start', html: '<body><h1>Checkout</h1></body>' }],
            },
          }),
          prototype,
        )
        const video = workspace('Clips', artifact('video', 'Shoot'))
        video.chats[0].messages.push({ role: 'user', text: 'Create a video with Veo' })
        const task = buildPrompt(video, video.chats[0], undefined, [])
        const reply = parseAnswer(
          video,
          JSON.stringify({ answer: 'Draft', media: { kind: 'video', prompt: 'A city at night' } }),
          task,
        )
        const fake = parseAnswer(
          video,
          JSON.stringify({
            answer: 'Done',
            create: { kind: 'video', name: 'X', frames: [{ name: 'X', html: '<body>fake</body>' }] },
          }),
          task,
        )
        return [
          context.designs[0].frames[0].device,
          payload(prompt).creationBrief,
          answer.creation?.frames[0],
          payload(task),
          reply.media,
          fake.role,
          payload(prototype).creationBrief,
          screen.creation?.frames[0],
        ]
      })
      const [notch, brief, frame, context, media, invalid, prototype, screen] = result
      assert.deepEqual(notch.safe, { top: 47, right: 0, bottom: 34, left: 0 })
      assert.equal(brief.device.device, 'ipad')
      assert.deepEqual([frame.w, frame.h, frame.device], [820, 1180, 'ipad'])
      assert.equal(prototype.device, undefined)
      assert.deepEqual([screen.w, screen.h, screen.device], [1440, 900, 'none'])
      assert.equal(context.videoStudio, true)
      assert.equal(context.designs[0].frames.length, 0)
      assert.equal(media.kind, 'video')
      assert.equal(invalid, 'error')
    },
  )
  await t.test(
    'all canvas formats start from generated HTML with valid local assets and links',
    async () => {
      const result = await run(() => {
        const { workspace, parseAnswer, formats } = fixture
        const w = workspace('Scratch')
        w.data.assets.push({ id: 'mural', name: 'Mural', data: 'IMAGE_BYTES' })
        const screens = [
          {
            name: 'Opening',
            html: '<html><head><style>body{background:url("@asset(lake)")}</style></head><body><img src="@asset(mural)"><button data-go="2">Continue</button></body></html>',
          },
          {
            name: 'Detail',
            w: 390,
            h: 844,
            html: '<body><button data-go="1">Back</button></body>',
          },
        ]
        return Object.keys(formats)
          .filter((k) => k !== 'video')
          .map((kind) => {
            const frames =
              kind === 'website' || kind === 'prototype'
                ? screens
                : [{ name: 'Main', html: '<body><h1>One idea</h1></body>' }]
            const reply = parseAnswer(
              w,
              JSON.stringify({
                answer: 'Review.',
                edits: [],
                create: { kind, name: 'The mural', frames },
              }),
            )
            return { kind, reply, dimensions: formats[kind].slice(1, 3) }
          })
      })
      for (const { kind, reply, dimensions } of result) {
        assert.equal(reply.role, 'assistant', kind + ' ' + reply.text)
        const [first, second] = reply.creation.frames
        assert.deepEqual([first.w, first.h], dimensions)
        if (second) {
          assert.ok(second.x >= first.w)
          assert.match(first.html, /@asset\(mural\)/)
          assert.match(first.html, /data-go="2"/)
          assert.doesNotMatch(first.html, /IMAGE_BYTES/)
        }
      }
    },
  )
  await t.test(
    'creation rejects mixed edits, invalid or oversized frames, unknown assets and active content',
    async () => {
      const result = await run(() => {
        const { workspace, parseAnswer } = fixture
        const w = workspace('Scratch'),
          b = w.data.designs[0].frames[0]
        const valid = { name: 'Cover', html: '<body>Ready</body>' },
          base = { kind: 'slides', name: 'Deck', frames: [valid] }
        const create = (input, edits = []) =>
          parseAnswer(
            w,
            JSON.stringify({
              answer: 'Ready',
              edits,
              create: { ...base, ...input },
            }),
          )
        return [
          create({}, [{ frame: b.id, html: '<body>Overwrite</body>' }]),
          create({ kind: '__proto__' }),
          create({ name: ' ' }),
          create({ frames: [] }),
          create({ frames: Array(33).fill(valid) }),
          create({ frames: [valid, { ...valid, w: 900 }] }),
          create({ frames: Array(7).fill({ ...valid, w: 4096, h: 4096 }) }),
          ...[0, 4097, 680.5, '1080'].map((w) => create({ frames: [{ ...valid, w }] })),
          ...[
            '',
            '<script>alert(1)</script>',
            '<img src="@asset(unknown)">',
            '<p style="background:url(\'@asset(missing\')">No</p>',
            '<img src="//example.test/image">',
            '<img src="local.jpg">',
            '<p onclick="alert(1)">No</p>',
            '<button data-go="9">Hop</button>',
            '<p style="background:url(//example.test/image)">No</p>',
            '<iframe srcdoc="nested"></iframe>',
            'A'.repeat(150001),
          ].map((markup) =>
            create({
              frames: [valid, { name: 'Invalid', html: '<body>' + markup + '</body>' }],
            }),
          ),
        ].map((m) => ({
          role: m.role,
          creation: !!m.creation,
          changes: !!m.proposals,
        }))
      })
      for (const [index, row] of result.entries())
        assert.deepEqual(
          row,
          { role: 'error', creation: false, changes: false },
          'invalid creation ' + index,
        )
    },
  )
  await t.test('multi-frame edits are proposals, grouped and non-mutating', async () => {
    const result = await run(() => {
      const { initial, parseAnswer, parse, getElement } = fixture
      const w = initial().projects[0].workspaces[0]
      const [a, b] = w.data.designs[0].frames
      const edits = [
        { frame: a.id, id: 'headline', text: 'Hello\n<script>' },
        { frame: a.id, id: 'headline', style: { color: 'red' } },
        { frame: b.id, id: 'headline', text: 'Mobile' },
      ]
      const reply = parseAnswer(w, '```json\n' + JSON.stringify({ answer: 'Ready', edits }) + '\n```')
      const heading = getElement(parse(reply.proposals[0].after), 'headline')
      return {
        count: reply.proposals.length,
        same: a.html === reply.proposals[0].before,
        title: heading.innerHTML,
        color: heading.style.color,
        mobile: reply.proposals[1].after.includes('Mobile'),
      }
    })
    assert.equal(result.count, 2)
    assert.ok(result.same && result.mobile)
    assert.match(result.title, /Hello<br[^>]*>&lt;script&gt;/)
    assert.equal(result.color, 'red')
  })
  await t.test('plain answers, new layouts, round-trip embedded images, no-op detection', async () => {
    const result = await run(() => {
      const { workspace, parseAnswer, buildPrompt } = fixture
      const w = workspace('Scratch'),
        b = w.data.designs[0].frames[0]
      const replace = (html) =>
        parseAnswer(w, JSON.stringify({ answer: 'Ready', edits: [{ frame: b.id, html }] }))
      const fresh = replace('<html><body><h1>Welcome</h1></body></html>')
      b.html = fresh.proposals[0].after.replace(
        '</body>',
        '<img data-s="a" src="data:image/png;base64,QUJD"></body>',
      )
      const json = JSON.parse(buildPrompt(w, w.chats[0], undefined, []).split('\n').at(-1))
      const source = json.designs[0].frames[0].html
      return {
        fresh: fresh.proposals[0].after,
        roundtrip: replace(source.replace('Welcome', 'Greetings')).proposals[0].after,
        noop: replace(source),
        plain: parseAnswer(w, 'A natural answer.'),
      }
    })
    assert.match(result.fresh, /<h1 data-s=/)
    assert.match(result.roundtrip, /Greetings.*data:image\/png;base64,QUJD/)
    assert.equal(result.noop.proposals, undefined)
    assert.equal(result.plain.text, 'A natural answer.')
  })
  await t.test('oversized frames allow identified targets only, never full replacements', async () => {
    const result = await run(() => {
      const { workspace, buildPrompt, parseAnswer, normalize } = fixture
      const w = workspace('Scratch'),
        b = w.data.designs[0].frames[0]
      b.html = normalize(
        '<body><h1 data-s="headline">Header</h1><p data-s="paragraph">' +
          'A'.repeat(420000) +
          '</p></body>',
      )
      const prompt = buildPrompt(w, w.chats[0], { frame: b.id, id: 'headline' }, [])
      const edit = (patch) =>
        parseAnswer(
          w,
          JSON.stringify({
            answer: 'Ready',
            edits: [{ frame: b.id, ...patch }],
          }),
          prompt,
        )
      return {
        length: prompt.length,
        partial: JSON.parse(prompt.split('\n').at(-1)).designs[0].frames[0].partial,
        changed: edit({
          id: 'headline',
          text: 'Good',
        }).proposals[0].after.includes('Good'),
        hidden: edit({ id: 'paragraph', text: 'Bad' }).role,
        whole: edit({ html: '<body>Bad</body>' }).role,
      }
    })
    assert.ok(result.partial && result.changed && result.length < 400000)
    assert.equal(result.whole, 'error')
    assert.equal(result.hidden, 'error')
  })
  await t.test(
    'multi-selection reaches the provider, and locked layers reject targeted and whole-frame edits',
    async () => {
      const result = await run(() => {
        const { initial, parseAnswer, buildPrompt, describeContext } = fixture
        const w = initial().projects[0].workspaces[0],
          b = w.data.designs[0].frames[0]
        b.html =
          '<html><head></head><body data-s="page"><section data-s="item" data-s-locked="true"><h1 data-s="title">Headline</h1></section><p data-s="body">Intro</p></body></html>'
        const selection = { frame: b.id, id: 'title', ids: ['title', 'body'] }
        const input = JSON.parse(buildPrompt(w, w.chats[0], selection, []).split('\n').at(-1))
        const replies = [
          { id: 'title', text: 'Changed' },
          { html: '<body>Replacement</body>' },
          { id: 'body', text: 'Allowed' },
        ].map((edit) =>
          parseAnswer(w, JSON.stringify({ answer: 'Ready', edits: [{ frame: b.id, ...edit }] })),
        )
        return { ids: input.selection.ids, label: describeContext(w, selection, []), replies }
      })
      assert.deepEqual(result.ids, ['title', 'body'])
      assert.match(result.label, /2 layers/)
      assert.equal(result.replies[0].role, 'error')
      assert.equal(result.replies[1].role, 'error')
      assert.ok(result.replies[2].proposals[0].after.includes('Allowed'))
    },
  )
  await t.test('invalid targets, CSS, scripts and lost anchors reject the entire batch', async () => {
    const result = await run(() => {
      const { initial, parseAnswer } = fixture
      const w = initial().projects[0].workspaces[0],
        [a, b] = w.data.designs[0].frames
      return [
        { id: 'absent', text: 'x' },
        { id: 'headline', style: { color: 'not-a-color' } },
        {
          id: 'headline',
          style: { background: 'url(https://example.test/)' },
        },
        { html: '<body><script>alert()</script></body>' },
        { html: '<body>Missing pin</body>' },
      ].map((edit) =>
        parseAnswer(
          w,
          JSON.stringify({
            answer: 'Ready',
            edits: [
              { frame: a.id, id: 'headline', text: 'Changed' },
              { frame: b.id, ...edit },
            ],
          }),
        ),
      )
    })
    for (const reply of result) {
      assert.equal(reply.role, 'error')
      assert.equal(reply.proposals, undefined)
    }
  })
})
