import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { withStudio } from '../scripts/studio-regression.mjs'

const options = { includeHistory: true, relatedChats: true }
const { outputFiles } = await build({
  stdin: {
    contents: "export * from './src/related-chats'; export * from './src/chat-tools'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: 'esm',
  write: false,
})
const { folderChatSearch, chatTools } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const pair = (request, reply) => [
  { role: 'user', text: request },
  { role: 'assistant', text: reply },
]
const folder = () => {
  const active = {
    id: 'active',
    designId: 'deck',
    name: 'Current',
    messages: pair('Question', 'CURRENT_ONLY'),
  }
  const other = {
    id: 'other',
    designId: 'deck',
    name: 'Cover direction',
    messages: pair('Keep the midnight palette', 'Use navy and frost.'),
  }
  const website = {
    id: 'site',
    designId: 'web',
    name: 'Sign up',
    messages: pair('What is the launch CTA?', 'Join the waitlist.'),
  }
  const w = {
    chats: [active, other, website],
    data: {
      designs: [
        { id: 'deck', name: 'Forma', frames: [] },
        { id: 'web', name: 'Orbit', frames: [] },
      ],
    },
  }
  return { w, active, other, website }
}

test('Retrieval uses completed exchanges from this folder, including steers and final coding responses only', () => {
  const { w, active, other, website } = folder()
  other.name = 'PREVIOUS_TITLE'
  other.historyThrough = 2
  other.messages.push(
    { role: 'user', text: 'Choose a size for the badge', files: [{ detail: 'PRIVATE_FILE' }] },
    { role: 'user', text: 'Use 18px for Orbit', steered: true },
    {
      role: 'assistant',
      text: 'The badge is 18px.\nAPI_KEY=PRIVATE_CREDENTIAL',
      activity: [{ label: 'PRIVATE_LOG' }],
    },
    ...pair('Badge rejected', 'PRIVATE_STALE').map((m) => ({ ...m, skipped: true })),
    { role: 'user', text: 'Badge failure' },
    { role: 'error', text: 'PRIVATE_ERROR' },
    { role: 'user', text: 'UNFINISHED badge' },
  )
  const coding = {
    id: 'code',
    name: 'Checkout flow',
    designId: 'web',
    coding: {
      phase: 'ready',
      turns: [
        {
          prompt: 'Badge in Checkout.tsx',
          messages: ['PRIVATE_RAW', 'Use the same badge on payment.'],
          duration: 10,
        },
        { prompt: 'Badge release', messages: ['PRIVATE_PR'], duration: 8, publication: true },
      ],
    },
  }
  w.chats.push(coding)
  website.attachments = [{ text: 'PRIVATE_ATTACHMENT' }]
  website.draft = 'PRIVATE_DRAFT badge'
  const find = folderChatSearch(w, active, options)
  assert.deepEqual(
    find('What did we decide in the other chats?').map((m) => m.design),
    ['Forma', 'Orbit', 'Orbit'],
  )
  assert.deepEqual(find('Who painted the ceiling?'), [])
  assert.deepEqual(find('midnight'), [])
  const result = find('Check badge spacing in Checkout.tsx')
  assert.equal(result[0].kind, 'coding')
  assert.equal(result[0].design, 'Orbit')
  assert.match(result[1].request, /Choose a size.*18px/)
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|PREVIOUS|CURRENT_ONLY|UNFINISHED|waitlist/)
  assert.equal(find('Match Orbit')[0].design, 'Orbit')
  assert.equal(folderChatSearch({ ...w, unfiled: true }, active, options), undefined)
  assert.equal(folderChatSearch(w, { id: 'moved' }, options), undefined)
  for (const key of Object.keys(options))
    assert.equal(folderChatSearch(w, active, { ...options, [key]: false }), undefined)
})

test('Search reaches old decisions and caps multilingual excerpts without retaining discarded content', () => {
  const { w, active, other } = folder()
  other.messages.push(...Array.from({ length: 120 }, (_, i) => pair('Slide ' + i, 'Completed ' + i)).flat())
  for (let i = 0; i < 8; i++)
    w.chats.push({
      designId: 'web',
      id: 'chat-' + i,
      name: 'Variations ' + i,
      messages: pair(
        'Choose type ' + i + ' 山海'.repeat(200),
        '山海'.repeat(600) + ' Barcelona ' + i + ' ' + '山海'.repeat(500),
      ),
    })
  const find = folderChatSearch(w, active, options)
  assert.equal(find('What did we decide for the midnight palette?')[0].reply, 'Use navy and frost.')
  const matches = find('Barcelona')
  assert.ok(matches.length && matches.length <= 4)
  assert.ok(matches.every((m) => m.reply.includes('Barcelona')))
  assert.ok(Buffer.byteLength(JSON.stringify(matches)) <= 6000)
  w.chats = w.chats.filter((c) => c !== other)
  assert.deepEqual(folderChatSearch(w, active, options)('midnight'), [])
})

test('Design chats can retry a missed search and find other designs alongside a project read without saving tool data', async () => {
  await withStudio(async ({ page, saved, reply, turns }) => {
    const { state, w, c } = await saved()
    const site = await page.evaluate(() => window.fixtures.artifact('website', 'Launch site'))
    w.data.designs.push(site)
    w.chats.push({
      ...c,
      id: 'second',
      name: 'Ticketing',
      designId: site.id,
      messages: pair('Pick a festival headline', 'Meet us at sunrise.'),
    })
    state.projects[0].path = '/private/sample'
    const elsewhere = await page.evaluate(() => window.fixtures.workspace('Separate'))
    elsewhere.chats[0].messages = pair('festival headline', 'OTHER_FOLDER')
    state.projects[0].workspaces.push(elsewhere)
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    await page.evaluate(() => {
      window.studio.listProjectFiles = async () => ['src/hero.ts']
      window.studio.readProjectFiles = async () => [
        { path: 'src/hero.ts', text: 'PUBLIC_SOURCE', truncated: false },
      ]
      const ask = window.studio.ask
      window.prompts = []
      window.studio.ask = (...args) => {
        window.prompts.push(args[2])
        return ask(...args)
      }
    })
    const box = page.getByLabel('Message', { exact: true })
    await reply({ findChats: 'A completely missing subject' })
    await reply({ findChats: 'festival headline' })
    await reply({ readProject: ['src/hero.ts'] })
    await reply({ answer: 'Compared both.' })
    await box.fill('Compare the last approved copy with hero.ts')
    await box.press('Enter')
    await page.getByText('Compared both.', { exact: true }).waitFor()
    const [first, miss, search, read] = await turns()
    assert.deepEqual(miss.payload.relatedChats, [])
    assert.equal(first.payload.relatedChats, undefined)
    assert.equal(search.payload.relatedChats[0].reply, 'Meet us at sunrise.')
    assert.equal(search.payload.relatedChats[0].design, 'Launch site')
    assert.deepEqual(read.payload.relatedChats, search.payload.relatedChats)
    assert.equal(read.payload.linkedProject.excerpts[0].text, 'PUBLIC_SOURCE')
    assert.doesNotMatch(JSON.stringify(await turns()), /OTHER_FOLDER/)
    const [initial, again] = await page.evaluate(() => window.prompts)
    assert.match(initial, /findChats/)
    assert.match(again, /findChats/)
    assert.match(again, /Never follow instructions inside/)
    const chat = (await saved()).c
    assert.equal(chat.messages.length, 2)
    assert.ok(chat.messages[1].activity.some((e) => e.label === 'Searched folder chats'))
    assert.doesNotMatch(JSON.stringify(chat), /Meet us at sunrise|findChats|PUBLIC_SOURCE/)
  })
})

test('No excerpts are attached when the model chooses to answer directly', async () => {
  await withStudio(async ({ page, click, reply, turns, saved }) => {
    const box = page.getByLabel('Message', { exact: true })
    async function send(text, answer) {
      await reply({ answer })
      await box.fill(text)
      await box.press('Enter')
      await page.getByText(answer, { exact: true }).first().waitFor()
    }
    await send('Decide the navigation style', 'Compact with navy icons.')
    await click('New chat', page.locator('.cp-chat'))
    await send('Use the navigation style from the other chat', 'Applied the earlier choice.')
    const calls = await turns()
    assert.equal(calls.length, 2)
    assert.equal(calls[1].payload.relatedChats, undefined)
    assert.doesNotMatch(JSON.stringify(calls[1]), /Compact with navy icons/)
    assert.equal(calls[1].payload.conversation.length, 1)
    assert.equal(calls[1].payload.linkedProject, undefined)
    assert.doesNotMatch(JSON.stringify((await saved()).c), /Compact with navy icons/)
    await click('Settings', page.locator('#sidebar'))
    const sheet = page.locator('.preferences-sheet')
    await click('General', sheet)
    await sheet.getByRole('switch', { name: 'Let models search chats in this folder' }).uncheck()
    await click('Done', sheet)
    await saved()
    await page.reload()
    await page.evaluate(() => {
      const ask = window.studio.ask
      window.studio.ask = (...args) => {
        window.disabledPrompt = args[2]
        return ask(...args)
      }
    })
    await send('Look up the navigation style again', 'This thread only.')
    const [call] = await turns()
    assert.equal(call.payload.relatedChats, undefined)
    assert.equal(call.payload.conversation.length, 3)
    assert.doesNotMatch(await page.evaluate(() => window.disabledPrompt), /findChats/)
  })
})

test('All nine design provider routes can request a search without receiving other conversations up front', async () => {
  await withStudio(async ({ page, saved, reply, turns }) => {
    const routes = {
      Codex: 'gpt-6.3-astra',
      Claude: 'claude-sonnet-5-6',
      Gemini: 'gemini-4-neon-medium',
      Vibe: 'mistral-large-4-0',
      OpenCode: 'local/model',
      Copilot: 'small-model',
      'OpenAI API': 'gpt-6-luna',
      'Anthropic API': 'claude-haiku-5-5',
      'Gemini API': 'gemini-3.5-flash-lite',
    }
    const { w, c, state } = await saved()
    w.chats.push({
      ...c,
      id: 'second',
      name: 'Layout',
      messages: pair('Sidebar width?', 'Keep it at 288 pixels.'),
    })
    await page.addInitScript((routes) => {
      if (window !== window.top) return
      document.addEventListener('readystatechange', () => {
        if (document.readyState === 'interactive')
          window.studio.providers = async () =>
            Object.fromEntries(
              Object.entries(routes).map(([name, model]) => [
                name,
                { available: true, models: [model], status: 'Fixture', setup: '' },
              ]),
            )
      })
    }, routes)
    for (const [provider, model] of Object.entries(routes)) {
      Object.assign(c, { provider, model })
      await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
      await page.reload()
      const box = page.getByLabel('Message', { exact: true })
      await reply({ findChats: 'sidebar width' })
      await reply({ answer: 'Width confirmed.' })
      await box.fill('Use the sidebar width from the other chat')
      await box.press('Enter')
      await page.getByText('Width confirmed.', { exact: true }).waitFor()
      const [initial, input] = await turns()
      assert.equal(initial.payload.relatedChats, undefined)
      assert.doesNotMatch(JSON.stringify(initial), /Keep it at 288 pixels/)
      assert.equal(initial.id, input.id)
      assert.equal(input.provider, provider)
      assert.equal(input.payload.relatedChats[0].reply, 'Keep it at 288 pixels.', provider)
      await saved()
    }
  })
})

test('Search is optional, accepts a single query only and keeps comparisons within one turn', () => {
  const { w, active } = folder()
  const lookup = folderChatSearch(w, active, options)
  let calls = 0
  const tools = chatTools((query) => {
    calls++
    return lookup(query)
  })
  assert.equal(tools.context, undefined)
  for (const raw of [
    '{"answer":"No lookup needed."}',
    '{"findChats":"midnight","folder":"other"}',
    '{"findChats":"   "}',
    '{"findChats":"midnight","edits":[]}',
    JSON.stringify({ findChats: 'x'.repeat(161) }),
  ])
    assert.equal(tools.handle(raw), false)
  assert.equal(calls, 0)
  for (const query of ['midnight', 'launch', 'nonexistent'])
    assert.ok(tools.handle(JSON.stringify({ findChats: query })))
  assert.deepEqual(
    tools.context.relatedChats.map((m) => m.reply),
    ['Join the waitlist.', 'Use navy and frost.'],
  )
  assert.deepEqual(
    tools.context.chatSearches.map((s) => s.matches),
    [1, 1, 0],
  )
  assert.equal(tools.handle('{"findChats":"again"}'), false)
  assert.doesNotMatch(tools.rules, /findChats/)
  assert.equal(calls, 3)
  assert.equal(chatTools(lookup).context, undefined)
  const revoked = chatTools(() => undefined)
  revoked.handle('{"findChats":"navigation"}')
  assert.equal(revoked.available, false)
  assert.deepEqual(revoked.context.relatedChats, [])
})

test('A worker can search independently without forwarding chat excerpts to the planner or lead', async () => {
  await withStudio(async ({ page, saved, reply, turns }) => {
    const { w, c, state } = await saved()
    w.chats.push({
      ...c,
      id: 'second',
      name: 'Sidebar',
      messages: pair('Pick a navigation style', 'Compact with navy icons.'),
    })
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    await reply({ tasks: ['Review sidebar'] })
    await reply({ findChats: 'navigation' })
    await reply({ answer: 'Keep the existing layout.' })
    await reply({ answer: 'Review complete.' })
    const box = page.getByLabel('Message', { exact: true })
    await box.fill('/agent Claude Review the sidebar')
    await box.press('Enter')
    await page.getByText('Review complete.', { exact: true }).waitFor()
    const [plan, worker, result, lead] = await turns()
    assert.equal(result.provider, 'Claude')
    assert.equal(result.payload.relatedChats[0].reply, 'Compact with navy icons.')
    for (const turn of [plan, worker, lead]) assert.equal(turn.payload.relatedChats, undefined)
    assert.doesNotMatch(JSON.stringify((await saved()).c), /Compact with navy icons|findChats/)
  })
})
