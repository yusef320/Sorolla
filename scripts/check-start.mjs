// The empty library, prompt-first creation and the one-time sample cleanup, in
// the same offline browser as studio-regression. No desktop or provider.
import assert from 'node:assert/strict'
import { withStudio } from './studio-regression.mjs'

const desktop = { width: 1500, height: 948 }
const narrow = { width: 900, height: 675 }
const page1 = (title) =>
  '<html><head><style>body{margin:0;padding:64px;background:#f4f1e7;font:20px sans-serif}</style></head><body><h1>' +
  title +
  '</h1><p>Open every morning from seven.</p></body></html>'
const creation = (kind, name, frame = {}) => ({
  answer: name + ' is ready.',
  title: name,
  create: { kind, name, frames: [{ name: 'Home', html: page1(name), ...frame }] },
})
const file = (name, mimeType, text) => ({ name, mimeType, buffer: Buffer.from(text) })
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

const names = (w) => w.data.designs.map((d) => d.name)
const act = (page, detail) =>
  page.evaluate((detail) => window.dispatchEvent(new CustomEvent('action', { detail })), detail)

async function firstLaunch({ page, click, button, shot, saved, reply, turns }) {
  const start = page.locator('.start')
  const idea = page.getByLabel('Design idea')
  await start.getByRole('heading', { name: 'What do you want to make?' }).waitFor()
  assert.equal(await idea.evaluate((el) => document.activeElement === el), true)
  const firstPainting = await start.getAttribute('data-painting')
  assert.match(firstPainting, /^(walk|sail|coast|port|terrace)$/)
  assert.ok(
    await start
      .locator('h1 em')
      .evaluate(
        (el) =>
          getComputedStyle(el).fontStyle === 'italic' &&
          getComputedStyle(el).fontFamily.includes('Iowan Old Style'),
      ),
  )
  const first = await saved()
  assert.deepEqual(names(first.w), ['Untitled'])
  assert.equal(first.state.projects.length, 1)
  assert.equal(await page.getByText('Forma').count(), 0)
  // No canvas, toolbar, palette or chat around an empty folder.
  for (const part of ['.canvas', '.palette', '.cp-chat', '.rail', 'main .top', '[title="Undo"]'])
    assert.equal(await page.locator(part).filter({ visible: true }).count(), 0, part)
  const checkEdge = async () => {
    assert.equal((await start.boundingBox()).y, 0)
    assert.equal(await page.locator('.design-tabs:visible, .chat-reopen:visible').count(), 0)
    assert.ok(await start.evaluate((el) => el.contains(document.elementFromPoint(innerWidth - 10, 5))))
  }
  await checkEdge()
  await shot('start')
  await click('Toggle sidebar')
  await page.locator('.sidebar').waitFor({ state: 'hidden' })
  await checkEdge()
  await click('Toggle sidebar')
  await page.locator('.sidebar').waitFor()
  await idea.focus()
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('start-dark')
  await page.emulateMedia({ colorScheme: 'light' })
  // Shortcuts for a design have nothing to act on.
  for (const detail of ['export', 'versions', 'media', 'chat', 'source', 'newchat', 'delete', 'new'])
    await act(page, detail)
  assert.equal(await page.locator('dialog[open], .veil').count(), 0)
  assert.equal(await idea.evaluate((el) => document.activeElement === el), true)
  assert.equal(await button('Generate design').isDisabled(), true)

  // Nothing is assumed from the words. The model picks a format from the request.
  for (const text of ['Un cartel para la feria de abril', 'Something for my bakery', 'a short video']) {
    await idea.fill(text)
    assert.equal(await start.getByTitle(/^Format ·/).count(), 0)
  }
  await idea.fill('')
  assert.equal(await start.getAttribute('data-painting'), firstPainting)
  assert.ok(
    await start.evaluate((el) =>
      getComputedStyle(el, '::before').backgroundImage.includes('Sorolla-' + el.dataset.painting + '.jpg'),
    ),
  )
  assert.equal(await start.locator('.cp-suggestions, .design-ideas, .start-examples').count(), 0)
  assert.equal(await idea.inputValue(), '')
  assert.equal(await idea.evaluate((el) => document.activeElement === el), true)
  assert.equal((await turns()).length, 0)

  // A very long prompt scrolls in its own field and keeps the controls reachable.
  const long = 'A landing page with a section about sourdough. '.repeat(400)
  await idea.fill(long)
  await page.setViewportSize(narrow)
  for (const name of ['Generate design', 'Blank canvas', 'Import design', 'Attach']) {
    const box = await button(name, start).boundingBox()
    assert.ok(box.y > 45 && box.y + box.height < narrow.height && box.x + box.width < narrow.width, name)
  }
  await shot('start-long-narrow')
  await page.setViewportSize(desktop)

  // Leaving for another folder and coming back keeps an unsent prompt.
  await idea.fill('A landing page for a bakery')
  await click('Add folder', page.locator('.sidebar'))
  await page.getByRole('menuitem', { name: 'New folder', exact: true }).click()
  const folder = page.getByRole('dialog', { name: 'New folder in Local', exact: true })
  await folder.getByLabel('Name', { exact: true }).fill('Second')
  await shot('new-folder')
  await folder.getByRole('button', { name: 'Create folder', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.start textarea')?.value === '')
  assert.equal((await saved()).w.name, 'Second')
  await click('Back')
  await page.waitForFunction(() => document.querySelector('.start textarea')?.value)
  assert.equal(await idea.inputValue(), 'A landing page for a bakery')

  await page.evaluate(() => (window.studio.fixture.pause = true))
  await reply(creation('website', 'Bakery'))
  await idea.press('Enter')
  await page.waitForFunction(() => !!window.studio.fixture.resume)
  await page.locator('.chat-only .cp-feed').getByText('A landing page for a bakery').waitFor()
  assert.equal(await page.locator('.draft-stage,.cp-grip,.chat-collapse').count(), 0)
  assert.equal(await page.locator('.design-tabs').isVisible(), false)
  const width = await page
    .locator('.body')
    .evaluate((el) => el.clientWidth - (el.querySelector('.sidebar')?.offsetWidth ?? 0))
  assert.ok(Math.abs((await page.locator('.cp-chat').boundingBox()).width - width) < 2)
  await page.locator('.cp-chat').getByTitle('Stop', { exact: false }).first().waitFor()
  await page.locator('.sidebar').waitFor()
  await click('Toggle sidebar')
  await page.locator('.sidebar').waitFor({ state: 'hidden' })
  const toggle = await button('Toggle sidebar').boundingBox()
  const header = await page.locator('.cp-chat > header').boundingBox()
  assert.ok(toggle.x + toggle.width <= header.x)
  await click('Toggle sidebar')
  await page.locator('.sidebar').waitFor()
  const pending = page.getByRole('article', { name: 'Response in progress' })
  await pending.locator('.cp-timeline[data-live] .cp-activity-summary').waitFor()
  assert.equal(await pending.locator('.shore').count(), 0)
  const label = await pending.locator('b').boundingBox()
  const progress = await pending.locator('.cp-activity-summary').boundingBox()
  assert.ok(progress.y - (label.y + label.height) < 12)
  assert.equal((await saved()).c.name, 'New chat')
  await shot('start-making')
  await page.evaluate(() => window.studio.fixture.resume())
  await page.locator('.board').frameLocator('iframe').getByText('Bakery', { exact: true }).waitFor()
  const made = await saved()
  assert.deepEqual(names(made.w), ['Bakery'], 'the first design replaces the placeholder')
  assert.equal(made.c.designId, made.d.id)
  assert.equal(made.c.name, 'Bakery')
  assert.equal(await pending.count(), 0)
  assert.equal(made.c.messages[0].text, 'A landing page for a bakery')
  assert.equal(made.w.chats.length, 1)
  assert.equal(await start.count(), 0)
  await shot('start-made')

  // The same conversation goes on.
  await reply({ answer: 'It opens at seven.', edits: [] })
  await page.getByLabel('Message', { exact: true }).fill('When does it open?')
  await page.getByLabel('Message', { exact: true }).press('Enter')
  await page.locator('.cp-chat').getByText('It opens at seven.').waitFor()
  assert.equal((await saved()).c.id, made.c.id)

  // Undo goes back to an empty folder, and redo returns the design.
  await click('Undo')
  await start.waitFor()
  assert.deepEqual(names((await saved()).w), ['Untitled'])
  await idea.press('Meta+Shift+z')
  await page.locator('.board').frameLocator('iframe').getByText('Bakery', { exact: true }).waitFor()
  const redone = await saved()
  assert.deepEqual(names(redone.w), ['Bakery'])
  assert.equal(redone.w.chats.length, 1, 'the start screen leaves no empty chat behind')
}

async function dialogFlow({ page, click, button, shot, saved, reply, turns }) {
  const dialog = page.getByRole('dialog', { name: 'New design' })
  const idea = dialog.getByLabel('Design idea')
  await act(page, 'new')
  await idea.waitFor()
  assert.equal(await idea.evaluate((el) => document.activeElement === el), true)
  const bounds = await dialog.boundingBox()
  const sidebar = await page.locator('#sidebar').boundingBox()
  const radius = await page
    .locator('#sidebar')
    .evaluate((el) => parseFloat(getComputedStyle(el).borderTopRightRadius))
  assert.ok(radius > 0)
  assert.equal(bounds.x, sidebar.width - radius)
  assert.equal(bounds.y, sidebar.y)
  assert.equal(bounds.height, sidebar.height)
  assert.equal(bounds.width + bounds.x, page.viewportSize().width)
  const heading = await dialog.locator('h2').innerText()
  await dialog
    .locator('.nd-composer')
    .evaluate((el) => Promise.all(el.getAnimations().map((anim) => anim.finished)))
  const box = await dialog.locator('.nd-composer').boundingBox()
  const painting = await dialog.getAttribute('data-painting')
  const space = page.viewportSize().width - sidebar.width
  assert.ok(Math.abs(box.x + box.width / 2 - (sidebar.width + space / 2)) < 1)
  assert.ok(Math.abs(box.y + box.height / 2 - bounds.height / 2 - 48) < 16)
  assert.equal(bounds.height, page.viewportSize().height)
  assert.ok(
    await dialog.evaluate((el) =>
      getComputedStyle(el, '::before').backgroundImage.includes('Sorolla-' + el.dataset.painting + '.jpg'),
    ),
  )
  await shot('new-design')
  assert.equal(await dialog.getByRole('button', { name: 'Suggest a design' }).count(), 0)
  assert.equal(await idea.inputValue(), '')
  // Closing keeps the words. So does a visit to Settings, which leads back.
  await idea.fill('Un cartel A3 para un concierto')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await click('New design', page.locator('.sidebar'))
  assert.notEqual(await dialog.locator('h2').innerText(), heading)
  assert.notEqual(await dialog.getAttribute('data-painting'), painting)
  assert.equal(await idea.inputValue(), 'Un cartel A3 para un concierto')
  await click('Attach', dialog)
  await click('Work from · Bakery', dialog)
  await dialog.locator('.nd-files').getByText('Bakery').waitFor()
  await dialog
    .locator('input[type=file]')
    .setInputFiles([
      { name: 'Photo.png', mimeType: 'image/png', buffer: pixel },
      file('Notes.md', 'text/markdown', '# Doors at nine'),
    ])
  await dialog.locator('.nd-files').getByText('Notes.md').waitFor()
  await shot('new-design-files')
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('new-design-dark')
  await page.emulateMedia({ colorScheme: 'light' })

  // A failure keeps the prompt and the files, one press away from a retry.
  await reply({ answer: 'x', create: { kind: 'poster', name: 'Broken', frames: [] } })
  await idea.press('Enter')
  const composer = page.getByLabel('Message', { exact: true })
  await page.locator('.cp-chat .cp-error').first().waitFor()
  assert.equal(await composer.inputValue(), 'Un cartel A3 para un concierto')
  const failed = await saved()
  assert.equal(failed.c.attachments.length, 2)
  assert.deepEqual(names(failed.w), ['Bakery'])
  const sent = (await turns()).at(-1).payload
  assert.equal(sent.creationBrief.kind, 'auto')
  assert.deepEqual([sent.creationBrief.width, sent.creationBrief.height], [1080, 1528])
  assert.ok(sent.referenceDesign, 'the chosen design travels as a reference')
  await shot('new-design-failed')
  await reply(creation('poster', 'Concierto'))
  await composer.press('Enter')
  await page.locator('.board').frameLocator('iframe').getByText('Concierto', { exact: true }).waitFor()
  const { d, w } = await saved()
  assert.deepEqual([d.frames[0].w, d.frames[0].h], [1080, 1528])
  assert.deepEqual(names(w), ['Bakery', 'Concierto'])

  await act(page, 'new')
  assert.equal(await dialog.getByTitle(/^Format ·/).count(), 0)
  await click('Blank canvas', dialog)
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await saved()).d.kind, 'free')
  const prompts = page.getByRole('group', { name: 'Suggested prompts' })
  await prompts.waitFor()
  assert.equal(await page.locator('.cp-chat .shore').count(), 0)
  const input = page.getByLabel('Message', { exact: true })
  assert.equal(await prompts.getByRole('button').count(), 3)
  assert.equal(await input.inputValue(), '')
  await shot('blank-chat')
  const count = (await turns()).length
  await prompts.getByRole('button', { name: 'Sketch a habit tracker' }).press('Enter')
  assert.match(await input.inputValue(), /habit tracker for iPhone/)
  assert.ok(await input.evaluate((el) => document.activeElement === el))
  assert.equal((await turns()).length, count)
}

// One chat, no format: talk first, then make a video, a poster and a deck in it.
const scene =
  '<html><head><style>body{margin:0;background:#123}h1{color:#fff;animation:up 2s both}@keyframes up{from{opacity:0}to{opacity:1}}</style></head><body><h1>Sunrise</h1></body></html>'
async function openChat({ page, click, shot, saved, reply, turns }) {
  await page.evaluate(() => {
    window.studio.renderMotion = async () => {
      throw Error('No renderer in this check.')
    }
  })
  const fixture = (name, ...args) =>
    page.evaluate(([name, args]) => window.studio.fixture[name](...args), [name, args])
  const paused = async () => {
    await page.waitForFunction(() => !!window.studio.fixture.resume)
  }
  const resume = () =>
    page.evaluate(() => {
      const { resume } = window.studio.fixture
      delete window.studio.fixture.resume
      resume()
    })
  const pause = () => page.evaluate(() => void (window.studio.fixture.pause = true))
  const stage = page.locator('.draft-stage')
  const chat = page.locator('.cp-chat')
  const composer = page.getByLabel('Message', { exact: true })

  await reply({ answer: 'Who is it for?', title: 'Bakery launch', edits: [] })
  await page.locator('.start').getByLabel('Design idea').fill('Help me think about a bakery launch')
  await page.locator('.start').getByLabel('Design idea').press('Enter')
  await chat.getByText('Who is it for?').waitFor()
  await page.locator('.chat-only .cp-chat').waitFor()
  assert.equal(await stage.count(), 0)
  assert.doesNotMatch(await page.locator('#root').innerText(), /Website/)
  const talk = await saved()
  assert.equal(talk.c.creating, 'auto')
  assert.deepEqual(names(talk.w), ['Untitled'])
  const { payload } = (await turns()).at(-1)
  assert.equal(payload.creationBrief.kind, 'auto')
  assert.ok(payload.motionInstructions && payload.creationBrief.directions.video)
  await shot('open-chat-empty')

  // The reasoning a provider shares is readable while it works, and afterwards.
  await pause()
  await reply({
    answer: 'Here is your sunrise.',
    motion: { name: 'Sunrise', w: 1280, h: 720, duration: 4, html: scene },
  })
  await composer.fill('Make a video of a sunrise over the ovens')
  await composer.press('Enter')
  await paused()
  await fixture('emit', { kind: 'status', id: 'phase', label: 'Thinking', state: 'running' })
  await fixture('emit', {
    kind: 'thought',
    id: 'thought',
    label: '**Pacing the light**\n\nThe glow should lead the title.',
  })
  const thought = chat.locator('.cp-thought')
  await thought.getByText('The glow should lead the title.').waitFor()
  await chat.locator('.cp-current-step').getByText('Pacing the light', { exact: true }).waitFor()
  assert.equal(await chat.getByText('Pacing the light', { exact: true }).count(), 1)
  await shot('open-chat-thinking')
  await resume()
  await chat.getByText('Here is your sunrise.').waitFor()
  const film = await saved()
  assert.equal(film.d.kind, 'video')
  assert.equal(film.c.id, talk.c.id, 'the video opens in the chat that asked for it')
  assert.equal(film.c.creating, undefined)
  assert.deepEqual(names(film.w), ['Sunrise'])
  assert.equal(film.w.chats.length, 1)
  assert.equal(film.w.media[0].design, film.d.id)
  assert.equal(await thought.isVisible(), false, 'folded once the reply is in')
  await chat.locator('.cp-timeline > summary').last().click()
  await thought.getByText('The glow should lead the title.').waitFor()

  // Another type from the same chat. Both tabs keep the conversation.
  await reply(creation('poster', 'Opening day'))
  await composer.fill('Now a poster to go with it')
  await composer.press('Enter')
  await page.locator('.board').frameLocator('iframe').getByText('Opening day', { exact: true }).waitFor()
  const both = await saved()
  assert.deepEqual([both.d.kind, both.c.id, both.w.chats.length], ['poster', talk.c.id, 1])
  await shot('open-chat-poster')
  await click('Open video', chat)
  await page.getByRole('main', { name: 'Video project' }).waitFor()
  assert.deepEqual((({ d, c, w }) => [d.kind, c.id, w.chats.length])(await saved()), [
    'video',
    talk.c.id,
    1,
  ])
  await click('Opening day', page.locator('.tabs'))
  assert.deepEqual((({ d, c, w }) => [d.kind, c.id, w.chats.length])(await saved()), [
    'poster',
    talk.c.id,
    1,
  ])

  // A video of a design is asked for in the same chat too.
  await act(page, 'make-video')
  assert.match(await composer.inputValue(), /short video based on “Opening day”/)
  await reply({
    answer: 'Moving now.',
    motion: { name: 'Opening film', w: 1280, h: 720, duration: 4, html: scene },
  })
  await composer.press('Enter')
  await chat.getByText('Moving now.').waitFor()
  const third = await saved()
  assert.deepEqual([third.d.name, third.c.id, third.w.chats.length], ['Opening film', talk.c.id, 1])
  assert.equal(third.w.data.designs.length, 3)

  // Slides appear one by one while they are written.
  await act(page, 'new')
  const dialog = page.getByRole('dialog', { name: 'New design' })
  await pause()
  const slides = ['First light', 'Second rise'].map((name) => ({ name, html: page1(name) }))
  const deck = { answer: 'Two slides.', create: { kind: 'slides', name: 'Morning', frames: slides } }
  await reply(deck)
  await dialog.getByLabel('Design idea').fill('A deck about mornings')
  await dialog.getByLabel('Design idea').press('Enter')
  await paused()
  const raw = JSON.stringify(deck)
  await fixture('emit', {
    kind: 'status',
    id: 'phase',
    label: 'Drafting slides',
    detail: 'Slide 2',
    state: 'running',
  })
  await fixture('progress', raw.slice(0, raw.indexOf('Second rise') + 40))
  await stage.frameLocator('iframe').getByText('First light', { exact: true }).waitFor()
  await stage.getByRole('status').getByText('Drafting slides · Slide 2').waitFor()
  await shot('open-chat-drafting')
  await resume()
  await page.locator('.rail').waitFor()
  assert.equal((await saved()).d.frames.length, 2)
}

async function claudeDesign({ page, click, button, shot, saved, reply, turns }) {
  const start = page.locator('.start')
  const idea = start.getByLabel('Design idea')
  const drop = (name, text) =>
    start.evaluate(
      (target, [name, text]) => {
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File([text], name))
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
      },
      [name, text],
    )
  await drop('song.mp3', 'x')
  await start.getByRole('alert').waitFor()
  // With a prompt, a dropped design is what the prompt is about.
  await idea.fill('Make the headline warmer')
  await drop('Main.dc.html', page1('Harbor'))
  await start.locator('.nd-files').getByText('Main.dc.html').waitFor()
  await drop('Other.html', page1('Second'))
  await start.getByText('Import one design at a time.').waitFor()
  await shot('start-design')
  await reply({ answer: 'Warmer now.', title: 'Warmer headline', edits: [] })
  await idea.press('Enter')
  await page.locator('.board').frameLocator('iframe').getByText('Harbor', { exact: true }).waitFor()
  await page.locator('.cp-chat').getByText('Warmer now.').waitFor()
  const { w, c } = await saved()
  assert.equal(w.data.designs.length, 1, 'an import replaces the placeholder')
  assert.equal(c.messages[0].text, 'Make the headline warmer')
  assert.ok(JSON.stringify((await turns()).at(-1).payload.designs).includes('Harbor'))

  // Undo to the empty folder. Without a prompt, a pasted design simply opens.
  await click('Undo')
  await idea.waitFor()
  await idea.evaluate(
    (target, text) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', text)
      target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
    },
    '<!doctype html>' + page1('Lighthouse'),
  )
  await page.locator('.board').frameLocator('iframe').getByText('Lighthouse', { exact: true }).waitFor()
  assert.equal((await saved()).w.data.designs.length, 1)
  assert.equal((await turns()).length, 1)
}

async function brokenDesign({ page, saved, turns }) {
  const start = page.locator('.start')
  const idea = start.getByLabel('Design idea')
  await idea.fill('Tighten this up')
  await start
    .locator('input[type=file]')
    .setInputFiles([{ name: 'broken.zip', mimeType: 'application/zip', buffer: Buffer.from('nope') }])
  await start.locator('.nd-files').getByText('broken.zip').waitFor()
  await idea.press('Enter')
  await start.getByRole('alert').getByText(/ZIP/).waitFor()
  assert.equal(await idea.inputValue(), 'Tighten this up')
  assert.deepEqual(names((await saved()).w), ['Untitled'])
  assert.equal((await turns()).length, 0)
}

// Enter works while accounts are still being checked. Stop returns the prompt.
async function waiting({ page, click, saved, turns, shot }) {
  await page.addInitScript(() => {
    if (window !== window.top) return
    const { providers } = window.studio
    window.studio.providers = async (...args) => {
      await new Promise((resolve) => (window.connect = resolve))
      return providers(...args)
    }
  })
  await page.reload()
  const idea = page.locator('.start').getByLabel('Design idea')
  await page.getByText('Checking models…').waitFor()
  await idea.fill('A poster for a jazz night')
  await idea.press('Enter')
  assert.equal((await turns()).length, 0)
  await page.evaluate(() => {
    window.studio.ask = () =>
      new Promise((_, reject) => (window.studio.stop = async () => reject(Error('Request stopped.'))))
    window.connect()
  })
  await page.locator('.chat-only .cp-chat').waitFor()
  const chat = page.locator('.cp-chat')
  await click('Stop', chat)
  await chat.getByTitle('Send', { exact: true }).waitFor()
  assert.equal(await chat.getByLabel('Message', { exact: true }).inputValue(), 'A poster for a jazz night')
  assert.deepEqual(names((await saved()).w), ['Untitled'])
  await shot('start-stopped')
  await click('Back to start')
  await idea.waitFor()
}

async function withoutModel({ page, click, button, shot, saved, turns }) {
  const start = page.locator('.start')
  const idea = start.getByLabel('Design idea')
  await button('Connect a model', start).waitFor()
  await idea.fill('A landing page for a bakery')
  await shot('start-no-model')
  await idea.press('Enter')
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('heading', { name: 'Models', exact: true }).waitFor()
  await page.evaluate(() => {
    window.studio.providers = async () => ({
      Claude: { available: true, models: ['claude-opus-5-6'], status: '', setup: '' },
    })
  })
  await click('Refresh providers', settings)
  await click('Done', settings)
  // Back at the same prompt, ready to send.
  await button('Generate design', start).waitFor()
  assert.equal(await idea.inputValue(), 'A landing page for a bakery')
  assert.equal(await button('Generate design', start).isEnabled(), true)
  await click('Blank canvas', start)
  await page.locator('.canvas .board').waitFor()
  const { d, w } = await saved()
  assert.deepEqual([d.kind, d.name, w.data.designs.length], ['free', 'Untitled canvas', 1])
  assert.ok(d.updatedAt, 'a blank canvas someone asked for is not a placeholder')
  assert.equal((await turns()).length, 0)
  await page.reload()
  await page.locator('.canvas .board').waitFor()

  // From the dialog, Settings returns to the dialog.
  await page.evaluate(() => {
    window.studio.providers = async () => ({
      Claude: { available: false, models: [], status: '', setup: '' },
    })
    window.dispatchEvent(new CustomEvent('provider-info', { detail: { Claude: { available: false } } }))
  })
  await act(page, 'new')
  const dialog = page.getByRole('dialog', { name: 'New design' })
  await dialog.getByLabel('Design idea').fill('A menu')
  await click('Connect a model', dialog)
  await click('Done', settings)
  await dialog.waitFor()
  assert.equal(await dialog.getByLabel('Design idea').inputValue(), 'A menu')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
}

async function systems({ page, click, button, shot, saved, reply, turns }) {
  // A design system in the folder appears as one switch, on by default.
  await page.evaluate(() => {
    const state = JSON.parse(sessionStorage.getItem('studio'))
    const brand = {
      name: 'Northwind',
      background: '#f4f3ea',
      foreground: '#232828',
      accent: '#006561',
      font: 'Georgia',
      heading: 'Georgia',
      radius: 8,
      spacing: 8,
      follow: true,
    }
    state.systems = [{ id: 'north', brand }]
    state.projects[0].workspaces[0].data.brand = brand
    sessionStorage.setItem('studio', JSON.stringify(state))
  })
  await page.reload()
  const toggle = button('Use Northwind styles')
  await toggle.waitFor()
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
  await page.getByLabel('Design idea').fill('A clickable prototype of an iPhone app for tides')
  await page.setViewportSize(narrow)
  await shot('start-system-narrow')
  const row = page.locator('.nd-row')
  assert.ok(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'controls fit on one row')
  await page.setViewportSize(desktop)
  await toggle.click()
  await shot('start-system-off')
  await reply(creation('prototype', 'Tides'))
  await page.getByLabel('Design idea').press('Enter')
  await page.locator('.board').frameLocator('iframe').getByText('Tides', { exact: true }).waitFor()
  assert.equal((await saved()).d.useSystem, false)
  const [screen] = (await saved()).d.frames
  assert.deepEqual(
    [screen.device, screen.w, screen.h],
    ['none', 390, 844],
    'prototypes use the phone viewport without a device shell',
  )
  assert.equal((await turns()).length, 1)

  // Setting up a system in a new folder leaves the folder empty and ready.
  await click('Add folder', page.locator('.sidebar'))
  await page.getByRole('menuitem', { name: 'New folder', exact: true }).click()
  const folder = page.getByRole('dialog', { name: 'New folder in Local', exact: true })
  await folder.getByLabel('Name', { exact: true }).fill('Atelier')
  await folder.getByLabel('Design system').selectOption({ label: 'Create design system…' })
  await folder.getByRole('button', { name: 'Create folder', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Design system', exact: true })
  await setup.getByRole('button', { name: 'Set up by hand' }).click()
  await setup.getByLabel('System name').fill('Atelier kit')
  await click('Save system', setup)
  await setup.waitFor({ state: 'hidden' })
  await page.locator('.start').waitFor()
  const { w } = await saved()
  assert.deepEqual([w.name, w.data.brand.name, names(w)], ['Atelier', 'Atelier kit', ['Untitled']])
  await click('Add folder', page.locator('.sidebar'))
  await page.getByRole('menuitem', { name: 'New folder', exact: true }).click()
  await folder.getByLabel('Name', { exact: true }).fill('Harbor')
  await folder.getByLabel('Design system').selectOption({ label: 'Northwind' })
  await folder.getByRole('button', { name: 'Create folder', exact: true }).click()
  await toggle.waitFor()
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
}

async function samplesOnRequest({ page, click, saved, shot }) {
  await page.evaluate(() => {
    window.studio.exampleVideo = async () => ({ id: '5c2ada8c-1280-47c0-aa80-47eec1a72936', size: 100 })
    window.studio.readMedia = async () => {
      throw Error('No footage in this check')
    }
  })
  await click('Add sample designs')
  await page.locator('.board iframe').first().waitFor()
  const { state, w } = await saved()
  assert.equal(w.name, 'Samples')
  assert.deepEqual(names(w), ['Forma', 'Sessions', 'Website', 'Motion', 'Studio loop'])
  assert.deepEqual(
    state.projects[0].workspaces.map((x) => x.name),
    ['Studio', 'Samples'],
  )
  // Samples someone asked for are theirs to keep.
  await page.reload()
  await page.locator('.board iframe').first().waitFor()
  assert.equal((await saved()).w.data.designs.length, 5)
  await shot('samples')
}

// Libraries as earlier versions left them. Each case changes one thing.
async function cleanup({ page }) {
  const results = await page.evaluate(() => {
    const { initial, addSamples, clearSamples, artifact, workspace } = window.fixtures
    const clip = { id: '5c2ada8c-1280-47c0-aa80-47eec1a72936', size: 4521 }
    // A first launch put all five in "Studio", with one empty chat on Forma.
    const old = (folderName = 'Studio') => {
      const state = initial()
      state.projects[0].workspaces = []
      addSamples(state, clip)
      state.projects[0].workspaces[0].name = folderName
      delete state.samplesRemoved
      return JSON.parse(JSON.stringify(state))
    }
    const mine = (name, updatedAt = 1000) => ({ ...artifact('website', name), updatedAt })
    const chat = (extra) => ({
      id: crypto.randomUUID(),
      name: 'New chat',
      provider: 'Codex',
      model: '',
      messages: [],
      draft: '',
      ...extra,
    })
    const find = (w, name) => w.data.designs.find((d) => d.name === name)
    const run = (change, state = old()) => {
      const w = state.projects[0].workspaces[0]
      change?.(w, state)
      const before = JSON.stringify(state)
      const removed = clearSamples(state)
      const once = JSON.stringify(state)
      const again = clearSamples(state)
      const at = state.projects.flatMap((p) => p.workspaces).find((x) => x.id === state.current)
      return {
        removed,
        again: again === 0 && JSON.stringify(state) === once,
        flag: state.samplesRemoved,
        folders: state.projects.flatMap((p) =>
          p.workspaces.map((x) => [x.name, x.data.designs.map((d) => d.name)]),
        ),
        open: [at?.name, at?.data.designs.find((d) => d.id === at.active)?.name],
        valid: state.projects
          .flatMap((p) => p.workspaces)
          .every(
            (x) =>
              x.data.designs.some((d) => d.id === x.active) &&
              x.chats.some((c) => c.id === x.thread) &&
              x.chats.every((c) => !c.designId || x.data.designs.some((d) => d.id === c.designId)) &&
              (x.media ?? []).every((j) => x.data.designs.some((d) => d.id === j.design)),
          ),
        before: before.length,
        state: once,
      }
    }
    const samples = ['Forma', 'Sessions', 'Website', 'Motion', 'Studio loop']
    const near = {}
    const keep = (label, name, change) => (near[label] = { name, ...run(change) })
    keep('one changed character', 'Forma', (w) => {
      const f = find(w, 'Forma').frames[1]
      f.html = f.html.replace('The room', 'The rooM')
    })
    keep('renamed', 'Sessions', (w) => (find(w, 'Sessions').name = 'Sessions 2'))
    keep('edited and undone, with a date', 'Motion', (w) => (find(w, 'Motion').updatedAt = 5))
    keep('a frame resized', 'Sessions', (w) => (find(w, 'Sessions').frames[0].w = 391))
    keep('a frame removed', 'Forma', (w) => find(w, 'Forma').frames.pop())
    keep('a device changed', 'Sessions', (w) => (find(w, 'Sessions').frames[0].device = 'ipad'))
    keep('one message', 'Forma', (w) => w.chats[0].messages.push({ role: 'user', text: 'hi' }))
    keep('a draft', 'Forma', (w) => (w.chats[0].draft = 'maybe'))
    keep('a draft of spaces', 'Forma', (w) => (w.chats[0].draft = ' '))
    keep(
      'an attachment',
      'Forma',
      (w) => (w.chats[0].attachments = [{ kind: 'text', id: 'a', name: 'a', text: 'a' }]),
    )
    keep('a renamed chat', 'Forma', (w) => (w.chats[0].renamed = true))
    keep('a message in a second chat', 'Motion', (w) =>
      w.chats.push(chat({ designId: find(w, 'Motion').id, messages: [{ role: 'user', text: 'x' }] })),
    )
    keep('a pin', 'Forma', (w) =>
      find(w, 'Forma').frames[0].pins.push({ id: 'p', target: 'headline', x: 0, y: 0, body: 'Bigger' }),
    )
    keep('the bundled pin deleted', 'Website', (w) => (find(w, 'Website').frames[1].pins = []))
    keep('the bundled pin rewritten', 'Website', (w) => (find(w, 'Website').frames[1].pins[0].body += '!'))
    keep('a version', 'Forma', (w) => {
      const d = find(w, 'Forma')
      w.versions = { items: [{ id: 'v', design: d.id, frame: d.frames[0].id, html: '' }], media: {} }
    })
    keep('a frame attached in another chat', 'Forma', (w) => {
      w.data.designs.push(mine('Mine'))
      w.chats.push(
        chat({
          designId: find(w, 'Mine').id,
          attachments: [{ kind: 'frame', id: find(w, 'Forma').frames[2].id, name: 'x' }],
        }),
      )
    })
    keep('a video based on it', 'Sessions', (w) => {
      w.data.designs.push(mine('Mine'))
      w.chats.push(chat({ designId: find(w, 'Mine').id, referenceDesign: find(w, 'Sessions').id }))
    })
    keep(
      'a video note',
      'Studio loop',
      (w) => (w.media[0].comments = [{ id: 'n', at: 1, x: 0, y: 0, body: 'Softer' }]),
    )
    keep('an edited caption', 'Studio loop', (w) => (w.media[0].overlays[0].text = 'After hour'))
    keep('a moved caption', 'Studio loop', (w) => (w.media[0].overlays[0].x = 0.2))
    keep('a second take', 'Studio loop', (w) =>
      w.media.push({ ...w.media[0], id: 'take', parent: clip.id }),
    )
    keep('a mix', 'Studio loop', (w) => (w.media[0].sourceMuted = true))
    keep('media on a sample', 'Motion', (w) => {
      const d = find(w, 'Motion')
      w.media.push({
        id: 'm',
        kind: 'image',
        design: d.id,
        frame: d.frames[0].id,
        stage: 'ready',
        created: 1,
      })
    })
    const user = (w) => w.data.designs.push(mine('Mine', 50), mine('Latest', 900), mine('Older', 10))
    return {
      samples,
      near,
      fresh: run(),
      moved: run((w) => {
        find(w, 'Forma').frames[0].x = 40
        find(w, 'Website').frames[1].y = -12
        w.hidden = [find(w, 'Motion').id]
        // Opening a sample made it an empty chat.
        const c = chat({ designId: find(w, 'Sessions').id })
        w.chats.unshift(c)
        w.active = c.designId
        w.thread = c.id
        w.designThreads = { [c.designId]: c.id }
      }),
      renamed: run((w) => (w.name = 'Client work')),
      asset: run((w) =>
        w.data.assets.push({ id: 'photo', name: 'Photo', data: 'data:image/png;base64,AA' }),
      ),
      usedAsset: run((w) => {
        w.data.assets.push({ id: 'photo', name: 'Photo', data: 'data:image/png;base64,AA' })
        const d = mine('Mine')
        d.frames[0].html = d.frames[0].html.replace('</body>', '<img src="@asset(photo)"></body>')
        w.data.designs.push(d)
      }),
      beside: run(user),
      besideActive: run((w) => {
        user(w)
        w.active = find(w, 'Mine').id
        w.chats.push(chat({ designId: w.active, draft: 'keep me' }))
        w.thread = w.chats.at(-1).id
      }),
      elsewhere: (() => {
        const state = old('Examples')
        const work = workspace('Work', mine('Site', 70))
        const other = workspace('Other', mine('Newest', 9000))
        state.areas = [
          { id: 'personal', name: 'Personal' },
          { id: 'b', name: 'B' },
        ]
        state.projects[0].workspaces.unshift(work)
        state.projects.push({ id: 'pb', areaId: 'b', name: 'B', path: '', workspaces: [other] })
        const result = run(undefined, state)
        return result
      })(),
      blankOnly: (() => {
        const state = initial()
        delete state.samplesRemoved
        return run(undefined, state)
      })(),
    }
  })
  const { samples, near } = results
  for (const [label, r] of Object.entries(near)) {
    const left = r.folders[0][1]
    const kept = label === 'renamed' ? 'Sessions 2' : r.name
    assert.ok(left.includes(kept), label + ' keeps ' + kept)
    assert.ok(r.again && r.valid, label)
    // Only that sample stays. The untouched ones beside it still leave.
    const others = samples.filter((s) => s !== r.name && left.includes(s))
    assert.deepEqual(others, [], label)
  }
  const everything = Object.entries(results).filter(([key]) => !['samples', 'near'].includes(key))
  for (const [label, r] of everything) assert.ok(r.again && r.valid && r.flag === r.removed, label)
  assert.deepEqual([results.fresh.removed, results.fresh.folders], [5, [['Studio', ['Untitled']]]])
  assert.deepEqual([results.moved.removed, results.moved.folders], [5, [['Studio', ['Untitled']]]])
  assert.deepEqual(results.renamed.folders, [['Client work', ['Untitled']]])
  assert.equal(results.asset.removed, 0, 'an unplaced upload leaves the folder alone')
  assert.deepEqual(results.usedAsset.folders, [['Studio', ['Mine']]])
  assert.deepEqual(results.beside.folders, [['Studio', ['Mine', 'Latest', 'Older']]])
  assert.deepEqual(results.beside.open, ['Studio', 'Latest'])
  assert.deepEqual(results.besideActive.open, ['Studio', 'Mine'])
  assert.ok(results.besideActive.state.includes('keep me'))
  // The emptied folder was open. Follow the most recent design in the unified library.
  assert.deepEqual(results.elsewhere.open, ['Other', 'Newest'])
  assert.deepEqual(
    results.elsewhere.folders.map(([name]) => name),
    ['Work', 'Examples', 'Other'],
  )
  assert.equal(results.blankOnly.removed, 0)

  // Through a real launch, then a second one.
  await page.evaluate(
    (state) => {
      const old = JSON.parse(state)
      sessionStorage.setItem('studio', JSON.stringify(old))
    },
    results.near['a draft'].state.replace(/"samplesRemoved":\d+,?/, '').replace(/,}/g, '}'),
  )
  await page.reload()
  await page.locator('.board iframe').first().waitFor()
  const read = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('studio')))
  const launched = await read()
  assert.equal(launched.samplesRemoved, 0)
  assert.deepEqual(names(launched.projects[0].workspaces[0]), ['Forma'])
  await page.reload()
  await page.locator('.board iframe').first().waitFor()
  assert.deepEqual((await read()).projects, launched.projects)
}

const run = async (name, flow, setup) => {
  await withStudio(
    async (ui) => {
      // Saving follows an edit after a short pause.
      const saved = async () => {
        await ui.page.waitForTimeout(500)
        return ui.saved()
      }
      if (setup) await setup(ui)
      await flow({ ...ui, saved })
    },
    { library: '' },
  )
  console.log(name + ' passed.')
}
await run('First launch and the dialog', async (ui) => {
  await firstLaunch(ui)
  await dialogFlow(ui)
})
await run('One open chat', openChat)
await run('Claude Design files', claudeDesign)
await run('Damaged imports', brokenDesign)
await run('Checking accounts and stopping', waiting)
await run('Without a model', withoutModel, async ({ page }) => {
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent('provider-info', {
        detail: { Claude: { available: false, models: [], status: 'CLI missing', setup: '' } },
      }),
    ),
  )
})
await run('Design systems', systems)
await run('Samples on request', samplesOnRequest)
await run('Sample cleanup', cleanup)
