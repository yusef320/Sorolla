// Run from the repository root with node scripts/studio-regression.mjs.
// Bundle the actual renderer in memory. All navigation is fulfilled locally.
// No Electron app, account discovery, native clipboard, or live provider.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { rendererAssets } from './renderer-assets.mjs'
import { chromium } from 'playwright-core'
import JSZip from 'jszip'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { screenshots as output } from './bundle.mjs'
import { addDesign, fixtures, waitForSaved } from './library-fixture.mjs'
import { firstReply, icon } from '../tests/fixtures/ember-system.mjs'

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const origin = 'https://studio.invalid'
const desktop = { width: 1500, height: 948 }

function bridge() {
  if (window !== window.top) return
  const replies = []
  const requests = []
  const blocked = JSON.parse(sessionStorage.getItem('blocked') || '[]')
  let clip, activity
  const disabled = (name) => async () => {
    blocked.push(name)
    sessionStorage.setItem('blocked', JSON.stringify(blocked))
    throw Error(name + ' is disabled in offline checks')
  }
  const listen = () => () => {}
  window.studio = {
    load: async () => {
      if (window.readTestLibrary) return window.readTestLibrary()
      // The suites below work on Forma. Pass library: '' for a first launch.
      if (!sessionStorage.getItem('studio') && window.fixtures.library)
        sessionStorage.setItem('studio', JSON.stringify(window.fixtures.library()))
      return sessionStorage.getItem('studio')
    },
    save: async (data) =>
      window.writeTestLibrary ? window.writeTestLibrary(data) : sessionStorage.setItem('studio', data),
    providers: async () => ({
      Codex: {
        available: true,
        models: ['gpt-6.3-astra', 'gpt-6-astra'],
        status: 'Offline fixture',
        setup: '',
      },
      Claude: {
        available: true,
        models: ['claude-sonnet-5-6', 'claude-opus-5-6', 'claude-fable-5-2', 'claude-fable-5-1'],
        status: 'Offline fixture',
        setup: '',
      },
    }),
    onAction: listen,
    onChatSearch: (handler) => {
      window.studio.fixture.searchChats = handler
    },
    onAccountSwitch: (handler) => {
      window.studio.fixture.switched = handler
    },
    onDictation: (handler) => {
      window.studio.fixture.partial = handler
      return () => {}
    },
    onLiveInput: (handler) => {
      window.studio.fixture.live = handler
    },
    onProgress: (handler) => {
      window.studio.fixture.write = handler
    },
    onMediaTicket: listen,
    onMediaProgress: listen,
    onLoginProgress: listen,
    onFullscreen: listen,
    fullscreen: async () => false,
    onActivity: (handler) => {
      activity = handler
    },
    ask: async (id, provider, prompt, model, images, options) => {
      const payload = JSON.parse(prompt.trim().split('\n').at(-1))
      requests.push({ id, provider, model, payload, images: images.length, options })
      if (!replies.length) return disabled('unexpected model request')()
      activity?.(id, { kind: 'model', label: model })
      const fixture = window.studio.fixture
      if (fixture.pause) {
        fixture.emit = (event) => activity?.(id, event)
        fixture.progress = (text) => fixture.write(id, text)
        await new Promise((resolve) => {
          fixture.resume = resolve
        })
        fixture.pause = false
      }
      return JSON.stringify(replies.shift())
    },
    hasElevenKey: async () => false,
    saveKit: async (name, data) => {
      window.studio.fixture.zip = { name, bytes: Array.from(data) }
      return true
    },
    importMedia: async () => clip?.info,
    readMedia: async (id) => {
      if (id !== clip?.info.id) throw Error('Unknown fixture clip')
      return clip.data
    },
    mcp: { list: async () => [], call: disabled('MCP request') },
    ...Object.fromEntries(
      [
        'key',
        'apiKey',
        'accountProfile',
        'login',
        'elevenKey',
        'generateMedia',
        'renderMotion',
        'dictate',
        'exportFile',
        'exportVideo',
        'downloadMedia',
        'folder',
        'importFile',
        'extract',
        'listProjectFiles',
        'readProjectFiles',
        'pdfText',
      ].map((name) => [name, disabled(name)]),
    ),
    fixture: {
      requests,
      blocked,
      reply: (answer) => replies.push(answer),
      video: (value) => {
        clip = value
      },
    },
  }
}

// Compile once per suite. Only immutable source bytes are shared, never
// a browser process, account, profile or library.
let renderer
async function compileRenderer() {
  const { outputFiles } = await build({
    stdin: {
      contents: `
          import './src/index.tsx'
          import { hasUnsavedChanges, saveError } from './src/store'
          window.studio.fixture.isSaved = () => !hasUnsavedChanges()
          window.studio.fixture.saveError = saveError
        `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    minify: true,
    write: false,
    outfile: 'app.js',
    target: 'chrome138',
    legalComments: 'external',
    ...rendererAssets,
  })
  const files = new Map(outputFiles.map((file) => ['/' + basename(file.path), Buffer.from(file.contents)]))
  files.set('/', readFileSync('src/index.html'))
  files.set('/dc-frame.html', readFileSync('src/claude-design/frame.html'))
  return files
}

/** library: 'forma' for the sample deck, or '' for the start screen of a new library. */
export async function withStudio(
  run,
  { viewport = desktop, library = 'forma', clock = false, storage } = {},
) {
  const temp = mkdtempSync(join(tmpdir(), 'sorolla-headless-'))
  let browser
  try {
    const files = await (renderer ??= compileRenderer())
    browser = await chromium.launch({
      executablePath: chrome,
      headless: true,
      env: { HOME: temp, TMPDIR: temp, PATH: '/usr/bin:/bin' },
      chromiumSandbox: true,
      args: [
        '--disable-background-networking',
        '--disable-sync',
        '--disable-default-apps',
        '--host-resolver-rules=MAP * ~NOTFOUND',
        '--mute-audio',
      ],
    })
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      offline: true,
      serviceWorkers: 'block',
      colorScheme: 'light',
      locale: 'en-US',
      reducedMotion: 'reduce',
    })
    const errors = []
    await context.route('**/*', async (route) => {
      const { origin: requestOrigin, pathname } = new URL(route.request().url())
      const body = files.get(pathname)
      if (requestOrigin !== origin || !body) {
        errors.push('Blocked resource ' + requestOrigin + pathname)
        return route.abort('blockedbyclient')
      }
      await route.fulfill({
        status: 200,
        body,
        headers: {
          'Permissions-Policy': 'clipboard-read=(), clipboard-write=(), camera=(), microphone=()',
        },
        contentType:
          pathname === '/' || pathname.endsWith('.html')
            ? 'text/html'
            : pathname.endsWith('.jpg')
              ? 'image/jpeg'
              : pathname.endsWith('.png')
                ? 'image/png'
                : pathname.endsWith('.js')
                  ? 'text/javascript'
                  : 'text/css',
      })
    })
    await context.addInitScript({ content: await fixtures(library) })
    await context.addInitScript(bridge)
    const page = await context.newPage()
    if (storage) {
      await page.exposeFunction('readTestLibrary', storage.load)
      await page.exposeFunction('writeTestLibrary', storage.save)
    }
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(5000)
    // Install before any canvas frames mount so they share the same clock.
    if (clock) await page.clock.install()
    await page.goto(origin)
    await page.locator('.board iframe, .start').first().waitFor()
    mkdirSync(output, { recursive: true })
    const button = (name, root = page) =>
      root
        .locator('button')
        .and(root.getByTitle(name, { exact: true }))
        .filter({ visible: true })
        .first()
    const click = (name, root) => button(name, root).click()
    const shot = async (name, target = page) => {
      await page.mouse.move(3, 3)
      await page.evaluate(async () => {
        await document.fonts.ready
        await document.activeViewTransition?.finished
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      })
      assert.match(name, /^[a-z0-9._-]+$/i)
      const path = join(output, name + '.png')
      await target.screenshot({ path, scale: 'css', animations: 'disabled', caret: 'hide' })
      console.log(path)
    }
    const saved = async () => {
      await waitForSaved(page)
      const state = await page.evaluate(async () => JSON.parse(await window.studio.load()))
      const w = state.projects.flatMap((p) => p.workspaces).find((w) => w.id === state.current)
      return {
        state,
        w,
        d: w.data.designs.find((d) => d.id === w.active),
        c: w.chats.find((c) => c.id === w.thread),
      }
    }
    const turns = () => page.evaluate(() => window.studio.fixture.requests)
    const reply = (answer) => page.evaluate((answer) => window.studio.fixture.reply(answer), answer)
    const addExample = (kind, name) => addDesign(page, kind, name)
    const result = await run({ page, click, button, shot, saved, turns, reply, addExample })
    assert.deepEqual(errors, [], 'renderer and request errors')
    assert.deepEqual(
      await page.evaluate(() => window.studio.fixture.blocked),
      [],
      'forbidden service calls',
    )
    return result
  } finally {
    await browser?.close()
    rmSync(temp, { recursive: true, force: true })
  }
}

async function chatChecks({ page, click, button, shot, saved, turns, reply }) {
  const sidebar = page.locator('.sidebar')
  const chat = page.locator('.cp-chat')
  const composer = chat.getByLabel('Message', { exact: true })
  const wordmark = sidebar.getByRole('heading', { name: 'Sorolla', exact: true })
  await wordmark.waitFor()
  assert.equal(await wordmark.innerText(), 'Sorolla')
  await composer.waitFor()
  assert.equal((await saved()).d.frames.length, 6)
  await shot('studio')
  const palette = page.locator('.toolbar.palette')
  const corners = (panel) =>
    panel.evaluate((el) => {
      const style = getComputedStyle(el)
      return [style.borderTopRightRadius, style.borderBottomRightRadius]
    })
  // Both panels share the rounded right edge. The canvas stays square.
  const rounded = ['20px', '20px']
  assert.deepEqual(await corners(chat), rounded)
  assert.deepEqual(await corners(page.locator('main')), ['0px', '0px'])
  assert.deepEqual(await corners(sidebar), rounded)
  const ask = button('Show comments', palette)
  assert.deepEqual(
    await ask.evaluate((b) => [getComputedStyle(b).backgroundColor, getComputedStyle(b).boxShadow]),
    ['rgba(0, 0, 0, 0)', 'none'],
  )
  await shot('palette', palette)
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('studio-dark')
  await shot('palette-dark', palette)
  const pane = await chat.boundingBox()
  await page.screenshot({
    path: join(output, 'chat-corners.png'),
    clip: { x: 0, y: 0, width: pane.x + pane.width + 47, height: pane.height },
    animations: 'disabled',
    caret: 'hide',
  })
  const grip = page.getByRole('separator', { name: 'Resize chat' })
  const handle = await grip.boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 130)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 + 60, handle.y + 130, { steps: 5 })
  await page.mouse.up()
  assert.equal((await chat.boundingBox()).width, pane.width + 60)
  assert.deepEqual(await corners(chat), rounded)
  await grip.dblclick()
  assert.equal((await chat.boundingBox()).width, pane.width)
  await page.emulateMedia({ colorScheme: 'light' })
  await shot('sidebar', sidebar)
  await shot('composer', chat.locator('.cp-composer'))
  await page.setViewportSize({ width: 960, height: 675 })
  assert.ok(await sidebar.locator('.usage-trigger').evaluate((el) => el.scrollWidth <= el.clientWidth))
  for (const control of [wordmark, composer, button('Send', chat)]) {
    const box = await control.boundingBox()
    assert.ok(
      box &&
        box.width > 0 &&
        box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= 960 &&
        box.y + box.height <= 675,
    )
  }
  await shot('studio-narrow')
  await click('Choose model', chat)
  const modelPopup = chat.locator('.fp-popup')
  await modelPopup.waitFor()
  await shot('chat-narrow-picker')
  const bounds = await modelPopup.boundingBox()
  assert.ok(
    bounds &&
      bounds.x >= 0 &&
      bounds.y >= 0 &&
      bounds.x + bounds.width <= 960 &&
      bounds.y + bounds.height <= 675,
  )
  await page.keyboard.press('Escape')
  await modelPopup.waitFor({ state: 'hidden' })
  await page.setViewportSize(desktop)
  const first = 'What should I say as I open the presentation?'
  const answer =
    'Start with a sound the audience knows. Then introduce Forma as a room built for listening.'
  async function send(text, response, title) {
    await reply({ answer: response, title, edits: [] })
    await composer.fill(text)
    await click('Send', chat)
    await chat.locator('.cp-assistant .cp-message-body').getByText(response, { exact: true }).waitFor()
  }
  await send(first, answer, 'Opening the presentation')
  const article = chat.locator('article.cp-assistant').first()
  await button('Copy response', article).waitFor()
  assert.equal(await chat.getByTitle('Fork conversation').count(), 0)
  assert.equal(await chat.getByTitle('Chat actions').count(), 0)
  assert.equal(await chat.locator('.cp-actions .lucide-ellipsis').count(), 0)
  await shot('chat-actions')
  // Chrome's page policy blocks native writes. Exercise the actual manual-copy
  // fallback and verify it selects just the answer, without metadata or actions.
  await click('Copy response', article)
  await page.waitForFunction((text) => window.getSelection().toString() === text, answer)
  await send('How long should the opening last?', 'Give it fifteen seconds before advancing.')
  const privateDraft = 'Hold this thought for the next rehearsal.'
  await composer.fill(privateDraft)
  await page.waitForFunction(
    (text) => JSON.parse(sessionStorage.studio).projects[0].workspaces[0].chats[0].draft === text,
    privateDraft,
  )
  const original = await saved()
  assert.equal(original.c.messages.length, 4)
  await article.hover()
  await button('Copy response', article).waitFor()
  assert.equal(await article.locator('.cp-message-tools button').count(), 1)
  await click('Attach', chat)
  await button('From workspace', chat).waitFor()
  assert.equal(await chat.locator('.cp-attach-menu button').count(), 2)
  await page.keyboard.press('Escape')
  await click('Chat tools', chat)
  for (const action of [
    'Subagents',
    'Make a video',
    'Generate media',
    'Media queue',
    'Voice language',
    'Transcribe audio',
  ])
    assert.ok(await button(action, chat.locator('.cp-tools-menu')).isVisible())
  await page.keyboard.press('Escape')
  assert.equal((await turns()).length, 2)
  assert.equal(await composer.inputValue(), privateDraft)
  await page.reload()
  await chat.getByText('Give it fifteen seconds before advancing.').waitFor()
  const restored = await saved()
  assert.equal(restored.c.id, original.c.id)
  assert.deepEqual(restored.c.messages, original.c.messages)
  assert.equal(restored.w.chats.length, original.w.chats.length)
  // The active design expands on restore. Exercise both disclosure states.
  await click('Hide chats for ' + original.d.name, sidebar)
  await sidebar.locator('[data-chat="' + original.c.id + '"]').waitFor({ state: 'hidden' })
  await click('Show chats for ' + original.d.name, sidebar)
  await sidebar.locator('[data-chat="' + original.c.id + '"]').click()
  assert.equal(await composer.inputValue(), privateDraft)
  await composer.fill('')
  await click('Close chat', chat)
  const nav = page.getByRole('group', { name: 'Navigation' })
  await button('Show chat', nav).waitFor()
  for (const width of [960, desktop.width]) {
    await page.setViewportSize({ ...desktop, width })
    const boxes = await nav.locator('button').evaluateAll((nodes) =>
      nodes.map((b) => ({
        title: b.title,
        left: b.getBoundingClientRect().left,
        right: b.getBoundingClientRect().right,
      })),
    )
    assert.deepEqual(
      boxes.map((b) => b.title),
      ['Toggle sidebar', 'Back', 'Forward', 'Show chat'],
    )
    assert.ok(boxes[0].left >= 75)
    assert.ok(boxes.at(-1).right <= (await sidebar.boundingBox()).width)
    for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i].left >= boxes[i - 1].right)
  }
  await shot('collapsed-chat', sidebar)
  await click('Show chat', nav)
  await composer.waitFor()
  assert.equal(await nav.getByTitle('Show chat').count(), 0)
  await click('Close chat', chat)
}

async function slideChecks({ page, click, shot, saved }) {
  const { d } = await saved()
  const inspector = page.locator('.inspector')
  const noDevices = async () => {
    for (const title of ['Choose device', 'Compare sizes', 'MacBook', 'iPhone'])
      assert.equal(
        await page.getByTitle(title, { exact: true }).count(),
        0,
        'slide must not offer ' + title,
      )
    assert.equal(await page.getByLabel('Device frame', { exact: true }).count(), 0)
  }
  await click('Design menu')
  const menu = page
    .locator('.menu .popover')
    .filter({ has: page.getByTitle('Slide settings', { exact: true }) })
  await menu.waitFor()
  await noDevices()
  await shot('slide-menu')
  await click('Slide settings', menu)
  const width = inspector.getByLabel('Slide width')
  await width.waitFor()
  assert.equal(await width.inputValue(), String(d.frames[0].w))
  await noDevices()
  await shot('slide-settings')
  await width.fill('1278')
  await width.press('Tab')
  await click('Match other slides at 1280 × 720', inspector)
  assert.deepEqual((await saved()).d.frames, d.frames)
  await inspector.getByLabel('Size preset').selectOption('1024×768')
  assert.ok((await saved()).d.frames.every((f) => f.w === 1024 && f.h === 768))
  await click('Undo', page.locator('.tabs'))
  assert.deepEqual((await saved()).d.frames, d.frames)
  await click('Close inspector')
  await click('Slide settings', page.locator('.board').first())
  await width.waitFor()
  await noDevices()
  await click('Close inspector')
}

async function prototypeChecks({ page, click, button, shot, saved, turns, reply, addExample }) {
  const sidebar = page.locator('.sidebar')
  const picker = page.getByRole('dialog', { name: 'New design' })
  const tabs = page.locator('.design-tabs')
  await addExample('prototype', 'Listening sessions')
  const board = page.locator('.board').first()
  await board.frameLocator('iframe').getByText('Listening sessions', { exact: true }).first().waitFor()
  if (await page.locator('.cp-chat').isVisible()) await click('Close chat')
  const initial = (await saved()).d
  assert.equal(initial.kind, 'prototype')
  assert.ok(initial.frames.every((f) => f.device === 'none' && f.w === 390 && f.h === 844))
  assert.ok(initial.frames.every((f) => !f.html.includes('9:41')))
  assert.equal(await page.locator('.board .sd-device').count(), 0)
  await shot('prototype-plain')
  await click('Preview')
  const preview = page.locator('.preview')
  const screen = preview.frameLocator('iframe')
  await screen.getByRole('button', { name: 'View session' }).click()
  await screen.getByRole('heading', { name: 'After hours' }).waitFor()
  assert.equal(await preview.locator('.sd-device').count(), 0)
  await screen.getByRole('button', { name: 'All sessions' }).click()
  await click('Exit preview')
  await preview.waitFor({ state: 'hidden' })
  await click('Choose device', tabs)
  const options = page.getByRole('dialog', { name: 'Device settings' })
  await click('iPhone with notch', options)
  await click('Apply device', options)
  await board.locator('.sd-notch').waitFor()
  await shot('prototype-opt-in')
  assert.equal((await saved()).d.frames[0].html, initial.frames[0].html)
  await click('Undo', page.locator('.tabs'))
  assert.deepEqual((await saved()).d, initial)
  await click('Choose device', tabs)
  await click('MacBook', options)
  assert.equal(await options.getByLabel('Device width').inputValue(), String(initial.frames[0].w))
  await click('Device size', options)
  assert.equal(await options.getByLabel('Device width').inputValue(), '1440')
  assert.equal(await options.getByLabel('Device height').inputValue(), '900')
  assert.ok(await button('Rotate device', options).isDisabled())
  await shot('device-options')
  await click('Apply device', options)
  await board.locator('.sd-laptop').waitFor()
  const { d } = await saved()
  const frame = d.frames[0]
  assert.deepEqual([frame.device, frame.w, frame.h], ['macbook', 1440, 900])
  assert.equal(frame.html, initial.frames[0].html)
  assert.deepEqual(d.frames.slice(1), initial.frames.slice(1))
  await page.keyboard.press('Meta+0')
  await shot('prototype-macbook')
  await click('Design menu')
  await click('Compare sizes', page.locator('.menu .popover'))
  const layout = page.getByLabel('Comparison layout')
  await layout.waitFor()
  const checkSizes = async (expected) => {
    await page.waitForFunction(
      ({ expected, id }) => {
        const views = [...document.querySelectorAll('[data-comparison]')]
        return (
          views.length === expected.length &&
          views.every((view, i) => {
            const child = view.querySelector('iframe')
            return (
              view.dataset.comparison === id &&
              child?.contentWindow.innerWidth === expected[i] &&
              child.contentDocument?.querySelector('h1')?.textContent === 'Listening sessions'
            )
          })
        )
      },
      { expected, id: frame.id },
    )
  }
  assert.equal(await layout.inputValue(), 'responsive')
  await checkSizes([390, 820, 1440])
  await shot('compare-responsive')
  await click('Focus device 1')
  await button('Show all devices').waitFor()
  await shot('prototype-focused')
  await click('Show all devices')
  await checkSizes([390, 820, 1440])
  await layout.selectOption('laptops')
  await checkSizes([1280, 1440, 1728])
  assert.equal(await page.locator('[data-comparison] .sd-laptop').count(), 3)
  await shot('compare-macbooks')
  await page.getByLabel('Device 2', { exact: true }).selectOption('1512')
  await checkSizes([1280, 1512, 1728])
  await click('Back to edit')
  await board.locator('.sd-laptop').waitFor()
  assert.deepEqual((await saved()).d, d, 'comparisons leave the source unchanged')
  await page.reload()
  await board.locator('.sd-laptop').waitFor()
  assert.deepEqual((await saved()).d, d)
  // The laptop and rotated tablet may reflow a screen, never replace its
  // original geometry. Go through a reload before taking the device off.
  await click('Choose device', tabs)
  await click('iPad', options)
  await click('Device size', options)
  await click('Rotate device', options)
  await click('Apply device', options)
  const tablet = (await saved()).d.frames[0]
  assert.deepEqual([tablet.w, tablet.h], [1180, 820])
  const coords = ({ x, y, w, h }) => ({ x, y, w, h })
  assert.deepEqual(tablet.deviceLayout.original, coords(initial.frames[0]))
  await page.reload()
  await click('Choose device', tabs)
  await click('No frame', options)
  assert.equal(await button('Restore size', options).getAttribute('aria-pressed'), 'true')
  assert.equal(await options.getByLabel('Device width').inputValue(), String(initial.frames[0].w))
  await shot('restore-screen')
  await click('Apply device', options)
  const restored = (await saved()).d.frames[0]
  assert.deepEqual(coords(restored), coords(initial.frames[0]))
  assert.equal(restored.deviceLayout, undefined)
  assert.equal(restored.html, initial.frames[0].html)
  await click('Undo', page.locator('.tabs'))
  assert.deepEqual((await saved()).d.frames[0], tablet)
  await click('Choose device', tabs)
  // Clearing all hardware in Keep size mode preserves each viewport. The
  // explicit Restore size action above separately checks original geometry.
  await options.getByLabel('Apply frame to').selectOption('clear')
  await click('Apply device', options)
  const all = (await saved()).d.frames
  assert.deepEqual(all.map(coords), [coords(tablet), ...initial.frames.slice(1).map(coords)])
  assert.ok(all.every((f) => !f.deviceLayout && f.device === 'none'))
  await click('Undo', page.locator('.tabs'))
  assert.deepEqual((await saved()).d.frames[0], tablet)
  await click('Choose device', tabs)
  await click('MacBook', options)
  await click('Device size', options)
  await click('Apply device', options)
  assert.deepEqual((await saved()).d.frames[0], frame)

  await click('New design', sidebar)
  await picker.getByLabel('Design idea').fill('A prototype for a booking flow')
  assert.equal(await picker.getByTitle(/^Format ·/).count(), 0)
  assert.equal(await picker.getByLabel('Device frame').count(), 0)
  await reply({
    answer: 'Your booking prototype is ready.',
    create: {
      kind: 'prototype',
      name: 'Booking',
      frames: [{ name: 'Booking', html: '<html><body><h1>Book a room</h1></body></html>' }],
    },
  })
  await click('Generate design', picker)
  await board.frameLocator('iframe').getByText('Book a room', { exact: true }).waitFor()
  const { creationBrief: brief } = (await turns()).at(-1).payload
  assert.equal(brief.kind, 'auto')
  assert.equal(brief.device, undefined)
  assert.deepEqual(brief.devices.macbook, [1440, 900])
  const booking = (await saved()).d
  const screenSize = booking.frames[0]
  assert.deepEqual(
    [booking.kind, screenSize.w, screenSize.h, screenSize.device],
    ['prototype', 390, 844, 'none'],
  )
  assert.equal(await page.locator('.board .sd-device').count(), 0)
}

async function libraryChecks({ page, click, shot, saved, reply, turns }) {
  const before = await saved()
  await click('Design systems', page.locator('.sidebar'))
  const library = page.getByRole('dialog', { name: 'Design systems', exact: true })
  const card = (name) => library.locator('article').filter({ hasText: name })
  const menu = async (name, item) => {
    await click(name + ' options', card(name).first())
    await card(name).first().getByRole('button', { name: item, exact: true }).click()
  }
  const importer = library.getByLabel('Design system file')
  const editor = page.getByRole('dialog', { name: 'Design system', exact: true })
  const message = editor.locator('.sw-composer textarea')
  const send = async (text, answer) => {
    await reply(answer)
    await message.fill(text)
    await click('Send', editor)
    await editor.getByText(answer.answer, { exact: true }).waitFor()
  }
  const value = (label) => editor.getByLabel(label + ' value', { exact: true })

  await click('Create design system', library)
  // One prompt, then a complete system.
  assert.ok(await message.evaluate((el) => el === document.activeElement))
  assert.equal(await editor.locator('.sd').count(), 0)
  await shot('system-start')
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await shot('system-start-dark')
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await send('Ember, a neighborhood coffee roaster', firstReply)
  const first = (await turns()).at(-1)
  assert.equal(first.payload.purpose, 'design-system')
  assert.equal(first.payload.system, undefined)
  assert.equal(await editor.getByLabel('System name').inputValue(), 'Ember')
  const preview = editor.locator('[data-id="component:Button"] iframe')
  await click('Components', editor.locator('.sd-nav'))
  assert.equal(await preview.getAttribute('sandbox'), 'allow-same-origin')
  await preview.contentFrame().getByRole('button', { name: 'Add to basket' }).waitFor()
  const corner = () =>
    preview
      .contentFrame()
      .locator('.em-btn')
      .first()
      .evaluate((el) => getComputedStyle(el).borderRadius)
  assert.equal(await corner(), '12px')
  await shot('system-components')

  // Changes apply at once. Each turn can be undone and redone.
  await send('Rounder buttons and a cup icon', {
    answer: 'Rounder corners and a cup.',
    tokens: { radius: { tokens: [{ name: 'radius-md', value: '22px' }] } },
    files: { 'assets/Icons/cup.svg': icon('<path d="M5 8h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z"/>') },
  })
  assert.ok((await turns()).at(-1).payload.system.files['components/bundle.css'])
  await editor.locator('[data-id="token:radius-md"][data-changed]').waitFor()
  assert.equal(await value('radius-md').inputValue(), '22px')
  await click('Undo this change', editor)
  assert.equal(await value('radius-md').inputValue(), '12px')
  assert.equal(await editor.locator('.sd-assets img').count(), 0)
  await click('Redo this change', editor)
  assert.equal(await value('radius-md').inputValue(), '22px')

  // A reply with a bad value changes nothing and keeps the request.
  await reply({
    answer: 'Nope',
    tokens: { color: { tokens: [{ name: 'ink', value: 'chartreuse' }] } },
    files: { 'README.md': 'Replaced' },
  })
  await message.fill('A bolder ink')
  await click('Send', editor)
  await editor.getByRole('alert').filter({ hasText: 'ink has an unsupported color' }).waitFor()
  assert.equal(await message.inputValue(), 'A bolder ink')
  assert.equal(await value('ink').inputValue(), '#2B1D16')
  assert.equal(await editor.getByText('Replaced').count(), 0)
  await message.fill('')

  // Values are directly editable, and a wrong one stays out.
  await value('ember').fill('tomato')
  await value('ember').press('Enter')
  await editor.getByText('Use a hex, rgb, hsl or oklch color', { exact: false }).waitFor()
  await value('ember').fill('#A03508')
  await value('ember').press('Enter')
  await page.locator('h3').filter({ hasText: 'Colors' }).click()
  await page.keyboard.press('Meta+z')
  assert.equal(await value('ember').inputValue(), '#B8400E')
  await click('Redo', editor)
  assert.equal(await value('ember').inputValue(), '#A03508')

  // Escape protects unsaved work.
  await page.keyboard.press('Escape')
  const leaving = page.getByRole('dialog', { name: 'Save this design system?' })
  await leaving.waitFor()
  await click('Save and close', leaving)
  await library.waitFor()
  const entry = (await saved()).state.systems.find((s) => s.brand.name === 'Ember')
  assert.equal(entry.brand.accent, '#A03508')
  assert.equal(entry.brand.radius, 22)
  assert.ok(entry.brand.kit.files['components/Button/preview.html'])
  assert.deepEqual((await saved()).w.data, before.w.data)

  // Export and import are the same Claude layout.
  await menu('Ember', 'Export for Claude')
  await page.waitForFunction(() => window.studio.fixture.zip?.bytes.length > 0)
  const { name, bytes } = await page.evaluate(() => window.studio.fixture.zip)
  assert.equal(name, 'Ember')
  const zip = await JSZip.loadAsync(Uint8Array.from(bytes))
  assert.equal(JSON.parse(await zip.file('project/design-system.json').async('text')).title, 'Ember')
  for (const [path, text] of Object.entries(entry.brand.kit.files))
    assert.equal(await zip.file('project/' + path).async('text'), text)
  await menu('Ember', 'Delete')
  await click('Delete system')
  await library.getByText('Start from a template').waitFor()
  await importer.setInputFiles({
    name: 'Ember.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(bytes),
  })
  await editor.getByLabel('System name').waitFor()
  await editor.getByLabel('System name').fill('Ember print')
  await click('Save system', editor)
  await card('Ember print').waitFor()

  // A system saved by an earlier version keeps its records until it is edited.
  const old = {
    name: 'Forma Studio',
    background: '#F4F1E7',
    foreground: '#21201E',
    accent: '#FF4C1B',
    heading: 'Georgia',
    font: 'Helvetica Neue',
    radius: 32,
    spacing: 8,
    follow: true,
    kit: {
      items: [
        {
          kind: 'component',
          name: 'Reserve',
          path: 'components/reserve.html',
          content: '<button>Book a seat</button>',
        },
      ],
    },
  }
  await importer.setInputFiles({
    name: 'forma.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(old)),
  })
  await click('Components', editor.locator('.sd-nav'))
  await editor
    .locator('[data-id="component:Reserve"] iframe')
    .contentFrame()
    .getByText('Book a seat')
    .waitFor()
  await click('Save system', editor)
  await card('Forma Studio').waitFor()
  const kept = () =>
    saved().then(({ state }) => state.systems.filter((s) => s.brand.name.startsWith('Forma Studio')))
  assert.deepEqual((await kept())[0].brand, old)
  await menu('Forma Studio', 'Duplicate')
  await click('Edit system', card('Forma Studio copy'))
  await value('accent').fill('#E44D28')
  await value('accent').press('Enter')
  await click('Save system', editor)
  await library.waitFor()
  assert.deepEqual(
    (await kept()).map((s) => [s.brand.accent, !!s.brand.kit.files]),
    [
      ['#E44D28', true],
      ['#FF4C1B', false],
    ],
  )
  await library.getByRole('heading', { name: 'Design systems' }).click()
  await page.locator('.toast').waitFor({ state: 'hidden', timeout: 6000 })
  await shot('system-library')

  // Designs in the folder get the real tokens and components in their chat.
  await menu('Ember print', 'Use in folder')
  await click('Use system', page.getByRole('dialog', { name: 'Use in folder' }))
  await page.reload()
  await page.locator('.board').first().waitFor()
  const after = await saved()
  assert.equal(after.w.data.brand.name, 'Ember print')
  assert.equal(after.w.data.brand.kit.files['README.md'], entry.brand.kit.files['README.md'])
  assert.deepEqual(after.w.data.designs, before.w.data.designs)
  assert.equal(after.state.systems.length, 3)
}

async function videoChecks({ page, click, shot, saved, turns, addExample }) {
  // Blank canvas always opens a freeform design. No model or format prompt
  // is needed. Use a separate blank video project for the player checks.
  const before = (await turns()).length
  await click('New design', page.locator('.sidebar'))
  await click('Blank canvas', page.getByRole('dialog', { name: 'New design' }))
  const blank = (await saved()).d
  assert.equal(blank.kind, 'free')
  assert.equal(blank.frames.length, 1)
  assert.equal((await turns()).length, before)
  const file = resolve('assets/samples/sorolla-studio-loop.mp4')
  if (!existsSync(file)) {
    console.log('Skipped video. The optional local clip is absent.')
    return
  }
  await addExample('video', 'Studio loop', { blank: true })
  const bytes = readFileSync(file)
  const initial = (await turns()).length
  await page.evaluate(
    ({ data, size }) => {
      window.studio.fixture.video({
        info: {
          id: crypto.randomUUID(),
          name: 'Studio loop.mp4',
          kind: 'video',
          size,
          duration: 5,
          converted: false,
        },
        data: 'data:video/mp4;base64,' + data,
      })
    },
    { data: bytes.toString('base64'), size: bytes.length },
  )
  const stage = page.getByRole('main', { name: 'Video project' })
  await click('Import video or audio', stage)
  await page.waitForFunction(() => document.querySelector('.mq-picture video')?.readyState >= 2)
  const video = stage.locator('.mq-picture video')
  await video.evaluate((v) => {
    v.pause()
    v.currentTime = 1.625
  })
  await page.waitForFunction(() => {
    const v = document.querySelector('.mq-picture video')
    return v && !v.seeking && v.currentTime === 1.625
  })
  await click('Add text layer', stage)
  const caption = 'Forma • Listening sessions'
  await stage.getByLabel('Layer text').fill(caption)
  await page.keyboard.press('Escape')
  await page.waitForFunction(
    (caption) =>
      JSON.parse(sessionStorage.studio).projects[0].workspaces[0].media?.[0]?.overlays?.[0]?.text ===
      caption,
    caption,
  )
  const { w, d } = await saved()
  assert.equal(d.kind, 'video')
  assert.equal(w.media[0].design, d.id)
  assert.equal(w.media[0].overlays[0].start, 1.625)
  assert.equal((await turns()).length, initial)
  await shot('video-captions')
  await click('Comment on video', stage)
  const place = page.locator('.vm-place')
  const bounds = await place.boundingBox()
  await place.click({
    position: { x: Math.round(bounds.width * 0.42), y: Math.round(bounds.height * 0.42) },
  })
  const note = 'Soften this reflection.'
  await page.getByLabel('Video comment').fill(note)
  await click('Save note')
  const marker = stage.locator('.st-comment-dot').and(stage.getByTitle(note))
  await marker.waitFor()
  const current = (await saved()).w.media[0]
  assert.equal(current.comments[0].at, 1.625)
  assert.equal(current.comments[0].body, note)
  assert.equal((await turns()).length, initial)
  await marker.click()
  await page
    .locator('.vm-popover .vm-body')
    .and(page.getByText(note, { exact: true }))
    .waitFor()
  await shot('video-note')
}

async function smoke(ui) {
  await chatChecks(ui)
  await slideChecks(ui)
  await prototypeChecks(ui)
  await libraryChecks(ui)
  await videoChecks(ui)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await withStudio(smoke)
  console.log('Offline Sorolla renderer checks passed.')
}
