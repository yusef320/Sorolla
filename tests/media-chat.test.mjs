import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Media briefs in an isolated chat renderer', async (t) => {
  let app
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-media-chat-'))
  t.after(async () => {
    await app?.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) win.destroy()
    })
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(join(dir, 'fixture.html'), '<!DOCTYPE html><div id="root"></div>')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow}=require("electron")
    app.whenReady().then(()=>{
      global.win=new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
      global.win.loadFile(__dirname+'/fixture.html')
    })
  `,
  )
  const fixture = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import './src/style.css'
      import {ChatPanel} from './src/ChatPanel'
      import {boot,current,update} from './src/store'
      import {workspace} from './src/model'
      import {moveChat,send,thread} from './src/dispatch'
      export {buildPrompt,parseAnswer,mediaBrief} from './src/assistant'
      export {current,update}
      export {queueDesignComments,queuedComments} from './src/comment-queue'
      export {newChat,running,queuedMessages,sessions} from './src/dispatch'
      export const calls=[], reviews=[], jobs=[]
      window.addEventListener('open-media',e=>reviews.push(e.detail))
      let reply, elevenKey = ''
      window.studio={
        onDictation:()=>()=>{},providers:async()=>({}),load:async()=>null,save:async()=>{},
        hasElevenKey:async()=>!!elevenKey,
        elevenKeySource:async()=>elevenKey?'saved':'',
        elevenKey:async v=>{elevenKey=v},
        ask:async(id,provider,prompt,model,images)=>{
          calls.push({context:JSON.parse(prompt.slice(prompt.lastIndexOf(String.fromCharCode(10))+1)),images})
          return reply
        },
        readMedia:async()=>'',
        generateMedia:async(id,request)=>{jobs.push(request)}
      }
      export async function start(){
        await boot()
        update(s=>{
          const {w,d,project}=current(s)
          d.frames[0].html='<html><body data-s="body"><img data-s="hero" src="@asset(ref)"/><video data-s="clip" src="@asset(movie)"></video><audio data-s="track" src="data:audio/wav,PRIVATE_AUDIO"></audio><p data-s="caption">Initial caption</p><img data-s="locked" data-s-locked="true" src="@asset(ref)"/></body></html>'
          w.data.assets.push({id:'movie',name:'Sample',data:'data:video/mp4;base64,PRIVATE_BYTES'})
          project.workspaces.push(workspace('Next'))
        })
        const noop=()=>{}
        createRoot(document.querySelector('#root')).render(<ChatPanel pins={[]} setPins={noop} clearSelection={noop} close={noop} settings={noop} rename={noop}/>)
      }
      export function move(){const {w,c,project}=current();moveChat(w.id,c.id,project.workspaces[1].id)}
      export async function ask(text,response,selection){
        reply=typeof response==='string'?response:JSON.stringify(response)
        thread(c=>{c.draft=text})
        await send(selection,[])
        return current().c.messages.at(-1)
      }
    `,
    },
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    outfile: 'fixture.js',
    globalName: 'fixture',
    write: false,
    loader: { '.jpg': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
  })
  app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  const page = await app.firstWindow()
  page.setDefaultTimeout(4000)
  await page.waitForURL('**/fixture.html')
  await page.addStyleTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.js')).text })
  await page.evaluate(() => fixture.start())

  await t.test(
    'Composer opens image review without sending or consuming the draft and omits odd menus',
    async () => {
      const draft = 'Compose a soundtrack for an evening drive'
      const message = page.getByLabel('Message', { exact: true })
      await message.fill(draft)
      await page.getByTitle('Attach', { exact: true }).click()
      const attachments = page.locator('.cp-attach-menu')
      await attachments.getByTitle('From workspace').waitFor()
      assert.equal(await page.getByTitle('Chat actions', { exact: true }).count(), 0)
      assert.equal(await attachments.locator('button').count(), 2)
      await page.keyboard.press('Escape')
      await page.getByTitle('Chat tools').click()
      const actions = page.locator('.cp-tools-menu')
      assert.equal(await actions.getByTitle('ElevenLabs video').count(), 0)
      assert.equal(await actions.getByTitle('Tools').count(), 0)
      await actions.getByTitle('Generate media').click()
      assert.equal(await message.inputValue(), draft)
      assert.deepEqual(await page.evaluate(() => [fixture.calls, fixture.reviews, fixture.jobs]), [
        [],
        [{ kind: 'image', prompt: draft }],
        [],
      ])
    },
  )

  await t.test(
    'Disconnected ElevenLabs asks for inline setup in chat and unlocks generation once saved',
    async () => {
      const { frame, msg, reviews, call } = await page.evaluate(async () => {
        const frame = fixture.current().d.frames[0].id
        const msg = await fixture.ask(
          'Create a 3D video of a glass cube with Veo.',
          {
            answer: 'Connect ElevenLabs below to generate this clip.',
            media: {
              kind: 'video',
              prompt: 'Glass cube at dawn',
              duration: 4,
              frame: 'made-up',
              target: 'made-up',
              reference: 'private',
            },
          },
          { frame, id: 'clip' },
        )
        return { frame, msg, reviews: fixture.reviews.length, call: fixture.calls.at(-1) }
      })
      assert.deepEqual(call.context.elevenLabs, { connected: false })
      assert.deepEqual(msg.media, {
        kind: 'video',
        prompt: 'Glass cube at dawn',
        duration: 4,
        frame,
        target: 'clip',
      })
      assert.equal(reviews, 1)
      const genBtn = page.getByTitle('Generate with ElevenLabs')
      await genBtn.waitFor()
      assert.ok(await genBtn.isDisabled())
      await page.getByLabel('ElevenLabs API key').fill('inline-secret')
      await page.getByRole('button', { name: 'Save key' }).click()
      await page.waitForFunction(async () => await window.studio.hasElevenKey())
      assert.equal(await genBtn.isDisabled(), false)
      await page.getByTitle('Review video options').click()
      const event = await page.evaluate(() => fixture.reviews.at(-1))
      assert.equal(event.origin.chat, await page.evaluate(() => fixture.current().c.id))
      assert.equal(event.origin.message, 1)
      const content = Object.fromEntries(
        Object.entries(event).filter(([k, v]) => k !== 'origin' && v !== undefined),
      )
      assert.deepEqual(content, {
        ...msg.media,
        aspectRatio: '16:9',
        resolution: '720p',
        eleven: true,
      })
      assert.deepEqual(
        await page.evaluate(() => {
          const { w, d } = fixture.current()
          const frame = d.frames[0].id
          return [
            ['image', 'hero'],
            ['music', 'track'],
            ['sound', 'track'],
            ['speech', 'track'],
            ['video', 'hero'],
            ['image', 'locked'],
            ['image', 'hero', ['hero', 'clip']],
            ['image', undefined],
          ].map(
            ([kind, id, ids]) =>
              fixture.mediaBrief(w, { kind, prompt: 'A', target: 'hero' }, { frame, id, ids }).target,
          )
        }),
        ['hero', 'track', 'track', 'track', undefined, undefined, undefined, undefined],
      )
    },
  )

  await t.test(
    'Iteration includes only the previous creative brief, with no reference bytes or targets',
    async () => {
      const { msg, call } = await page.evaluate(async () => {
        const msg = await fixture.ask('Warm it up with Veo.', {
          answer: 'Sunset lighting.',
          media: { kind: 'video', prompt: 'Glass cube at dusk', target: 'clip' },
        })
        return { msg, call: fixture.calls.at(-1) }
      })
      assert.deepEqual(msg.media, { kind: 'video', prompt: 'Glass cube at dusk' })
      assert.deepEqual(call.context.conversation.at(-2).media, {
        kind: 'video',
        prompt: 'Glass cube at dawn',
        duration: 4,
      })
      assert.deepEqual(call.images, [])
      assert.doesNotMatch(JSON.stringify(call), /PRIVATE_/)
      const noHistory = await page.evaluate(() => {
        const { w, c } = fixture.current()
        const next = { ...c, messages: [...c.messages, { role: 'user', text: 'Start over.' }] }
        return fixture.buildPrompt(w, next, undefined, [], undefined, {
          includeHistory: false,
          customInstructions: '',
        })
      })
      assert.doesNotMatch(noHistory, /Glass cube at (dawn|dusk)/)
    },
  )

  await t.test('Model can request ElevenLabs setup directly with setupElevenLabs', async () => {
    await page.evaluate(async () => {
      await window.studio.elevenKey('')
      window.dispatchEvent(
        new CustomEvent('elevenlabs-change', { detail: { connected: false, source: '' } }),
      )
      await fixture.ask('Can you add voiceovers?', {
        answer: 'Set up ElevenLabs below so I can generate voiceovers.',
        setupElevenLabs: true,
      })
    })
    await page.locator('.cp-eleven-setup').getByText('Set up ElevenLabs').waitFor()
    await page.locator('.cp-eleven-setup').getByLabel('ElevenLabs API key').fill('restored-key')
    await page.locator('.cp-eleven-setup').getByRole('button', { name: 'Save key' }).click()
    await page.locator('.cp-eleven-setup').getByText('ElevenLabs connected').waitFor()
  })

  await t.test('A local video request cannot silently become an external media job', async () => {
    const reply = await page.evaluate(() =>
      fixture.ask('Create a 3D video of a glass cube.', {
        answer: 'External proposal.',
        media: { kind: 'video', prompt: 'A glass cube' },
      }),
    )
    assert.equal(reply.role, 'error')
    assert.equal(reply.media, undefined)
  })

  await t.test('Only explicit requests with no competing change receive a prose fallback', async () => {
    const [image, negative, edit, errors] = await page.evaluate(async () => {
      const image = await fixture.ask('Generate a photo of a blue moon', 'Try a blue moon.')
      const negative = await fixture.ask('Do not generate an image.', 'Understood.')
      const { w, d } = fixture.current()
      const edits = [{ frame: d.frames[0].id, id: 'caption', text: 'Edited' }]
      const edit = await fixture.ask('Create an image', { answer: 'Edited caption.', edits })
      const media = { kind: 'image', prompt: 'A moon' }
      const errors = [
        { media, edits },
        { media, create: {} },
        { media: { ...media, kind: 'other' } },
        { media: { ...media, prompt: 'data:image/jpeg;base64,PRIVATE_BYTES' } },
      ].map((value) => fixture.parseAnswer(w, JSON.stringify({ answer: 'Proposal', ...value })).role)
      return [image, negative, edit, errors]
    })
    assert.equal(image.media.kind, 'image')
    assert.match(await page.locator('.cp-media-card[data-kind="image"]').innerText(), /Codex/)
    assert.equal(negative.media, undefined)
    assert.equal(edit.proposals?.length, 1)
    assert.equal(edit.media, undefined)
    assert.deepEqual(errors, ['error', 'error', 'error', 'error'])
  })

  await t.test(
    'Audio prompts render inline confirmation cards with editable prompt and no manual modal required',
    async () => {
      for (const [kind, label, prompt] of [
        ['speech', 'voiceover', 'Bienvenidos a Valencia.'],
        ['sound', 'sound effect', 'Waves breaking on the shore'],
        ['music', 'music', 'A Spanish guitar in 3/4'],
      ]) {
        await page.evaluate(
          (media) =>
            fixture.ask('Generate a ' + media.kind + ' asset.', { answer: 'Review the prompt.', media }),
          { kind, prompt },
        )
        const card = page.locator(`.cp-media-card[data-kind="${kind}"]`)
        await card.waitFor()
        assert.match(await card.innerText(), /ElevenLabs/)
        assert.match(await card.innerText(), new RegExp(prompt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
        await card.getByTitle('Generate ' + label).waitFor()
        await card.getByTitle('Edit ' + label).click()
        assert.equal(await card.getByLabel('Media prompt').inputValue(), prompt)
        await card.getByTitle('Done editing').click()
      }
    },
  )

  await t.test('Moving a chat retires review actions and previous briefs', async () => {
    await page.evaluate(() => fixture.move())
    await page.locator('.cp-media-card').first().waitFor({ state: 'detached' })
    assert.equal(await page.locator('.cp-media-card').count(), 0)
    assert.deepEqual(
      await page.evaluate(async () => {
        await fixture.ask('What is here?', 'A blank design.')
        return [
          fixture.calls.at(-1).context.conversation.some((m) => m.media),
          fixture.jobs.map((j) => j.prompt),
        ]
      }),
      [false, ['Generate a photo of a blue moon']],
    )
  })

  await t.test(
    'Queued replies stay with their chat, respect stop and leave newer drafts alone',
    async () => {
      await page.evaluate(() => {
        fixture.newChat()
        window.replies = []
        window.studio.ask = (id, provider, prompt) =>
          new Promise((resolve) => replies.push({ id, prompt, resolve }))
        window.studio.stop = async () => {}
      })
      const message = page.getByLabel('Message', { exact: true })
      const send = async (text) => {
        await message.fill(text)
        await message.press('Enter')
      }
      await send('first turn')
      await send('second turn')
      await send('third turn')
      await page.getByLabel('Message queue').getByText('third turn').waitFor()
      await message.fill('unsent note')
      await page.evaluate(() => fixture.newChat())
      await send('parallel turn')
      await send('later turn')
      await page.getByTitle('Stop', { exact: true }).click()
      await page.evaluate(() => {
        replies[1].resolve('Late response')
        replies[0].resolve('First answer')
      })
      await page.waitForFunction(() => replies.length === 3)
      await page.getByTitle('Resume messages').waitFor()
      assert.equal(await message.inputValue(), 'parallel turn')
      assert.deepEqual(
        await page.evaluate(() => [
          replies[0].id !== replies[1].id,
          replies[2].id === replies[0].id,
          replies[2].prompt.includes('second turn'),
          replies[2].prompt.includes('First answer'),
          replies[2].prompt.includes('unsent note'),
          fixture.current().c.messages.at(-1).role,
        ]),
        [true, true, true, true, false, 'error'],
      )
      await page.evaluate(() => replies[2].resolve('Second answer'))
      await page.waitForFunction(() => replies.length === 4)
      await page.evaluate(() => replies[3].resolve('Third answer'))
      await page.waitForFunction(() => fixture.running.size === 0)
      assert.deepEqual(
        await page.evaluate(() => {
          const first = fixture.current().w.chats.find((c) => c.id === replies[0].id)
          return [first.draft, first.messages.map((m) => m.text)]
        }),
        [
          'unsent note',
          ['first turn', 'First answer', 'second turn', 'Second answer', 'third turn', 'Third answer'],
        ],
      )
      await page.getByTitle('Resume messages').click()
      await page.waitForFunction(() => replies.length === 5)
      await page.evaluate(() => replies[4].resolve('Final answer'))
      await page.waitForFunction(() => fixture.running.size === 0 && fixture.queuedMessages.size === 0)
      assert.equal(await message.inputValue(), 'parallel turn')
    },
  )

  await t.test('A provider error pauses the queue and a changed account blocks resume', async () => {
    await page.evaluate(() => {
      fixture.newChat()
      window.studio.ask = () =>
        new Promise((resolve, reject) => {
          window.failTurn = reject
        })
      window.changeProfile = (activeProfile) =>
        window.dispatchEvent(
          new CustomEvent('provider-info', {
            detail: { [fixture.current().c.provider]: { available: true, models: [], activeProfile } },
          }),
        )
      window.changeProfile('first')
    })
    const message = page.getByLabel('Message', { exact: true })
    await message.fill('failed request')
    await message.press('Enter')
    await message.fill('pending request')
    await page.getByTitle('Queue message').click()
    await page.evaluate(() => window.failTurn(new Error('Offline')))
    const resume = page.getByTitle('Resume messages')
    await resume.waitFor()
    assert.equal(await message.inputValue(), 'failed request')
    await page.evaluate(() => window.changeProfile('second'))
    await resume.click()
    assert.equal(await page.evaluate(() => fixture.running.size), 0)
    await page.getByLabel('Message queue').getByTitle('Remove from queue').click()
    assert.equal(await page.evaluate(() => fixture.queuedMessages.size), 0)
  })

  await t.test(
    'Queued follow-ups edit the newly created artifact and never replay delivered pins',
    async () => {
      await page.evaluate(() => {
        fixture.newChat()
        fixture.update((state) => {
          fixture.current(state).c.creating = 'auto'
        })
        window.replies = []
        window.studio.ask = (id, provider, prompt) =>
          new Promise((resolve) => replies.push({ id, prompt, resolve }))
      })
      const message = page.getByLabel('Message', { exact: true })
      const send = async (text) => {
        await message.fill(text)
        await message.press('Enter')
      }
      await send('Design a ticket')
      await send('Use a bigger heading')
      await page.evaluate(() =>
        replies[0].resolve(
          JSON.stringify({
            answer: 'Done',
            create: {
              kind: 'prototype',
              name: 'Ticket',
              frames: [{ name: 'Start', html: '<body><h1>Admit one</h1></body>' }],
            },
          }),
        ),
      )
      await page.waitForFunction(() => replies.length === 2)
      assert.deepEqual(
        await page.evaluate(() => [
          fixture.current().d.name,
          replies[1].prompt.includes('Admit one'),
          replies[1].prompt.includes('Use a bigger heading'),
        ]),
        ['Ticket', true, true],
      )
      await page.evaluate(() => replies[1].resolve('Heading enlarged'))
      await page.waitForFunction(() => !fixture.running.size)
      await page.evaluate(() => {
        fixture.update((state) => {
          const board = fixture.current(state).d.frames[0]
          board.pins.push({ id: 'ticket-pin', body: 'Change contrast', target: '', x: 10, y: 15 })
        })
        fixture.queueDesignComments(['ticket-pin'])
      })
      await page.waitForFunction(() => replies.length === 3)
      await send('Try a darker blue')
      await page.evaluate(() => replies[2].resolve('Contrast updated'))
      await page.waitForFunction(() => replies.length === 4)
      assert.equal(await page.evaluate(() => !!fixture.queuedComments(fixture.current().c.id)), false)
      await page.evaluate(() => replies[3].resolve('Color updated'))
      await page.waitForFunction(() => !fixture.running.size)
      assert.equal(await page.evaluate(() => replies.length), 4)
    },
  )

  await t.test('Queued comments split into turns by the model chosen for each one', async () => {
    const result = await page.evaluate(async () => {
      const calls = []
      window.studio.ask = async (id, provider, prompt, model) => {
        calls.push([provider, model])
        return 'Noted'
      }
      const { c } = fixture.current()
      const ids = ['one', 'two', 'three', 'four']
      fixture.update((s) => {
        const frame = fixture.current(s).d.frames[0]
        for (const id of ids)
          frame.pins.push({ id: 'model-' + id, target: 'caption', x: 0.5, y: 0.5, body: 'Note ' + id })
      })
      const opus = { provider: 'Claude', model: 'claude-opus-5-6', options: {} }
      fixture.queueDesignComments(['model-one'])
      fixture.queueDesignComments(['model-two'], opus)
      fixture.queueDesignComments(['model-three'], opus)
      fixture.queueDesignComments(['model-four'])
      const end = Date.now() + 4000
      while (fixture.queuedComments(c.id)) {
        if (fixture.queuedComments(c.id).paused || Date.now() > end) throw Error('Queue did not drain')
        await new Promise((r) => setTimeout(r, 20))
      }
      const now = fixture.current().c
      return {
        turns: calls,
        sent: now.messages
          .filter((m) => m.role === 'user')
          .slice(-3)
          .map((m) => m.text),
        chat: [c.provider, c.model],
        after: [now.provider, now.model],
      }
    })
    const [provider] = result.chat
    assert.deepEqual(
      result.turns.map(([name]) => name),
      [provider, 'Claude', provider],
    )
    assert.equal(result.turns[1][1], 'claude-opus-5-6')
    assert.deepEqual(result.sent, ['Note one', 'Address these 2 comments.', 'Note four'])
    assert.deepEqual(result.after, result.chat)
  })

  await t.test(
    'Background comments and messages drain in submission order, even after switching chats',
    async () => {
      await page.evaluate(() => {
        fixture.newChat()
        window.replies = []
        window.studio.ask = (id, provider, prompt) =>
          new Promise((resolve) => replies.push({ id, prompt, resolve }))
        fixture.update((state) => {
          const board = fixture.current(state).d.frames[0]
          for (const id of ['one', 'two'])
            board.pins.push({ id, body: 'note ' + id, target: '', x: 10, y: 15 })
        })
      })
      const message = page.getByLabel('Message', { exact: true })
      await message.fill('begin')
      await message.press('Enter')
      await page.evaluate(() => fixture.queueDesignComments(['one']))
      await message.fill('middle')
      await message.press('Enter')
      await page.evaluate(() => {
        fixture.queueDesignComments(['two'])
        fixture.newChat()
      })
      for (let i = 0; i < 4; i++) {
        await page.waitForFunction((n) => replies.length === n, i + 1)
        await page.evaluate((n) => replies[n].resolve('Done'), i)
      }
      await page.waitForFunction(() => !fixture.running.size)
      assert.deepEqual(
        await page.evaluate(() => {
          const turns = replies.map((r) => JSON.parse(r.prompt.split('\n').at(-1)))
          return [
            new Set(replies.map((r) => r.id)).size,
            fixture.current().c.messages.length,
            turns.map((t) => t.comments?.map((p) => p.body) ?? []),
            replies[2].prompt.includes('middle'),
          ]
        }),
        [1, 0, [[], ['note one'], [], ['note two']], true],
      )
    },
  )

  await t.test(
    'A declined live input falls back once and a failed queued turn can be retried without losing a draft',
    async () => {
      await page.evaluate(() => {
        fixture.newChat()
        window.replies = []
        window.studio.ask = (id, provider, prompt) =>
          new Promise((resolve, reject) => replies.push({ id, prompt, resolve, reject }))
        window.studio.followUp = async () => false
      })
      const message = page.getByLabel('Message', { exact: true })
      await message.fill('first')
      await message.press('Enter')
      await page.evaluate(() => (fixture.sessions.get(fixture.current().c.id).token = 'live'))
      await message.fill('retry me')
      await page.getByTitle('Send follow-up now').click()
      await page.getByLabel('Message queue').getByText('retry me').waitFor()
      await message.fill('private draft')
      await page.evaluate(() => replies[0].resolve('First done'))
      await page.waitForFunction(() => replies.length === 2)
      await page.evaluate(() => replies[1].reject(Error('Offline')))
      await page.getByTitle('Resume messages').click()
      await page.waitForFunction(() => replies.length === 3)
      await page.evaluate(() => replies[2].resolve('Success'))
      await page.waitForFunction(() => !fixture.running.size)
      assert.equal(await message.inputValue(), 'private draft')
      assert.deepEqual(
        await page.evaluate(() => [
          replies.length,
          fixture.queuedMessages.size,
          replies[2].prompt.includes('private draft'),
        ]),
        [3, 0, false],
      )
    },
  )
  await t.test(
    'Priority input waits for cancellation, skips the backlog and leaves the draft alone',
    async () => {
      await page.evaluate(() => {
        fixture.newChat()
        window.replies = []
        window.stops = []
        window.studio.ask = (id, provider, prompt) =>
          new Promise((resolve, reject) => replies.push({ id, prompt, resolve, reject }))
        window.studio.stop = async (id) => {
          stops.push(id)
        }
      })
      const message = page.getByLabel('Message', { exact: true })
      for (const text of ['original', 'later', 'urgent']) {
        await message.fill(text)
        await message.press('Enter')
      }
      await message.fill('unsent note')
      await page.getByLabel('Message queue').getByTitle('Interrupt & send queued message').last().click()
      assert.deepEqual(
        await page.evaluate(() => [replies.length, stops.length, stops[0] === replies[0].id]),
        [1, 1, true],
      )
      await page.evaluate(() => replies[0].resolve('Obsolete answer'))
      await page.waitForFunction(() => replies.length === 2)
      assert.deepEqual(
        await page.evaluate(() => [
          replies[1].prompt.includes('urgent'),
          replies[1].prompt.includes('unsent note'),
          fixture.current().c.messages.some((m) => m.text === 'Obsolete answer'),
        ]),
        [true, false, false],
      )
      await page.evaluate(() => replies[1].resolve('Revised'))
      await page.waitForFunction(() => replies.length === 3)
      await page.evaluate(() => replies[2].resolve('Done'))
      await page.waitForFunction(() => !fixture.running.size)
      assert.equal(await message.inputValue(), 'unsent note')
      assert.deepEqual(
        await page.evaluate(() =>
          fixture
            .current()
            .c.messages.filter((m) => m.role === 'user')
            .map((m) => m.text),
        ),
        ['original', 'urgent', 'later'],
      )
    },
  )
  await t.test(
    'Return queues even on live input and Command Return steers ahead of queued text',
    async () => {
      await page.evaluate(() => {
        fixture.newChat()
        window.replies = []
        window.inputs = []
        window.studio.followUp = async (id, token, text) => {
          inputs.push([token, text])
          return true
        }
      })
      const message = page.getByLabel('Message', { exact: true })
      await message.fill('start')
      await message.press('Enter')
      await page.waitForFunction(() => replies.length === 1)
      await page.evaluate(() => (fixture.sessions.get(fixture.current().c.id).token = 'stream'))
      await message.fill('later')
      await message.press('Enter')
      await message.fill('change direction')
      await message.press('Meta+Enter')
      await page.waitForFunction(() => inputs.length === 1)
      assert.deepEqual(
        await page.evaluate(() => [
          inputs,
          replies.length,
          fixture.queuedMessages.get(fixture.current().c.id).items.map((i) => i.text),
        ]),
        [[['stream', 'change direction']], 1, ['later']],
      )
      await page.evaluate(() => replies[0].resolve('Revised'))
      await page.waitForFunction(() => replies.length === 2)
      await page.evaluate(() => replies[1].resolve('Done'))
      await page.waitForFunction(() => !fixture.running.size)
    },
  )
  await t.test(
    'Interrupting a queued turn replaces it once and Stop cancels a pending handoff',
    async () => {
      await page.evaluate(() => {
        fixture.newChat()
        window.replies = []
        window.stops = []
        window.studio.ask = (id, provider, prompt) =>
          new Promise((resolve, reject) => replies.push({ id, prompt, resolve, reject }))
        window.studio.stop = async (id) => {
          stops.push(id)
        }
      })
      const message = page.getByLabel('Message', { exact: true })
      for (const text of ['original', 'superseded', 'last']) {
        await message.fill(text)
        await message.press('Enter')
      }
      await page.evaluate(() => replies[0].resolve('Done'))
      await page.waitForFunction(() => replies.length === 2)
      await message.fill('urgent')
      await message.press('Meta+Enter')
      await page.waitForFunction(() => stops.length === 1)
      await page.evaluate(() => replies[1].reject(Error('Stopped')))
      await page.waitForFunction(() => replies.length === 3)
      assert.deepEqual(
        await page.evaluate(() => [
          fixture.current().c.messages.at(-1).text,
          fixture.queuedMessages.get(fixture.current().c.id).items.map((i) => i.text),
        ]),
        ['urgent', ['last']],
      )
      await message.fill('hold this')
      await page.getByTitle('Interrupt & send', { exact: true }).click()
      await page.getByTitle('Stop', { exact: true }).click()
      await page.evaluate(() => replies[2].reject(Error('Stopped')))
      await page.getByTitle('Resume messages').waitFor()
      assert.deepEqual(
        await page.evaluate(() => [
          replies.length,
          fixture.queuedMessages.get(fixture.current().c.id).items.map((i) => i.text),
        ]),
        [3, ['urgent', 'hold this', 'last']],
      )
      for (let i = 0; i < 3; i++) await page.getByTitle('Remove from queue').first().click()
    },
  )
  await t.test('Two chats finish in reverse order on the same heading and keep both edits', async () => {
    const target = await page.evaluate(() => {
      fixture.newChat()
      window.replies = []
      const frame = fixture.current().d.frames[0]
      return {
        frame: frame.id,
        id: new DOMParser().parseFromString(frame.html, 'text/html').querySelector('h1').dataset.s,
      }
    })
    const message = page.getByLabel('Message', { exact: true })
    await message.fill('Change the heading')
    await message.press('Enter')
    await page.evaluate(() => fixture.newChat())
    await message.fill('Color the heading')
    await message.press('Enter')
    assert.equal(await page.evaluate(() => fixture.running.size), 2)
    await page.evaluate(
      (target) =>
        replies[1].resolve(
          JSON.stringify({ answer: 'Color', edits: [{ ...target, style: { color: 'blue' } }] }),
        ),
      target,
    )
    await page.waitForFunction(() => fixture.running.size === 1)
    await page.evaluate(
      (target) =>
        replies[0].resolve(JSON.stringify({ answer: 'Copy', edits: [{ ...target, text: 'Welcome' }] })),
      target,
    )
    await page.waitForFunction(() => !fixture.running.size)
    assert.deepEqual(
      await page.evaluate(() => {
        const { d, w, c } = fixture.current()
        const heading = new DOMParser().parseFromString(d.frames[0].html, 'text/html').querySelector('h1')
        return [
          heading.textContent,
          heading.style.color,
          c.id === replies[1].id,
          ...replies.map((r) => w.chats.find((t) => t.id === r.id).messages.at(-1).applied),
        ]
      }),
      ['Welcome', 'blue', true, true, true],
    )
  })
})
