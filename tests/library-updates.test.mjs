import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'
const png = 'data:image/png;base64,' + readFileSync('assets/Sorolla-mini.png', 'base64')
test('Limits pins the first two providers and remembers moves', async () => {
  await withStudio(async ({ page, click }) => {
    await page.evaluate(() => {
      window.studio.providers = async () =>
        Object.fromEntries(
          ['Claude', 'Codex', 'Gemini'].map((name, i) => [
            name,
            { available: true, models: [], quota: [{ label: 'Weekly', remaining: 98 - i }] },
          ]),
        )
    })
    await click('AI limits')
    await click('Refresh limits')
    const pinned = page.locator('.usage-pinned')
    await page.getByText('96% left').waitFor()
    assert.deepEqual(await pinned.allTextContents(), ['97%', '98%'])
    await click('Move Gemini up')
    assert.deepEqual(await pinned.allTextContents(), ['97%', '96%'])
    await click('Move Gemini up')
    assert.deepEqual(await pinned.allTextContents(), ['96%', '97%'])
    await page.locator('#sidebar').screenshot({ path: 'output/limits-menu.png' })
    await page.reload()
    await page.locator('.usage-pinned').first().waitFor()
    assert.equal(await pinned.first().getAttribute('data-provider'), 'Codex')
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem('sorolla.limit-order'))[0]),
      'Gemini',
    )
  })
})
test('Mobile and desktop screens can be framed separately and use an app animation', async () => {
  await withStudio(async ({ page, click, addExample, saved }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await addExample('animation', 'Loading dots')
    await addExample('prototype', 'Inbox')
    const { state, d } = await saved()
    d.frames.push({ ...d.frames[0], id: 'desktop', w: 1440, h: 900, name: 'Desktop', x: 1200 })
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
    await page.reload()
    await click('Choose device', page.locator('.design-tabs'))
    const pop = page.getByRole('dialog', { name: 'Device settings' })
    await pop.getByTitle('No frame').waitFor()
    await click('iPhone', pop)
    await pop.getByLabel('Apply frame to').selectOption('group')
    await pop.screenshot({ path: 'output/device-settings.png' })
    await click('Apply device', pop)
    const frames = (await saved()).d.frames
    assert.deepEqual(
      frames.map((f) => f.device),
      ['iphone', 'iphone', 'none'],
    )
    await click('Choose device', page.locator('.design-tabs'))
    await pop.getByLabel('Preview screen').selectOption('desktop')
    await pop.locator('[title="No frame"][aria-pressed=true]').waitFor()
    await click('MacBook', pop)
    await click('Apply device', pop)
    assert.deepEqual(
      (await saved()).d.frames.map((f) => f.device),
      ['iphone', 'iphone', 'macbook'],
    )
    await click('Design menu')
    await click('Insert animation · Loading dots')
    const scene = page.locator('.board[data-frame="desktop"] iframe').first().contentFrame()
    await scene.locator('.pulse i').first().waitFor()
    assert.equal(
      await scene
        .locator('.pulse i')
        .first()
        .evaluate((el) => getComputedStyle(el).animationName),
      'pulse',
    )
  })
})
test('Generated assets support follow-up edits without resending the image', async () => {
  await withStudio(async ({ page, reply, click, turns, saved }) => {
    const seed = await saved()
    seed.d.frames[0].html = '<html><body><img data-s="avatar" src="@asset(forma)"></body></html>'
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), seed.state)
    await page.reload()
    await page.evaluate((png) => {
      window.studio.generateMedia = async () => {}
      window.studio.readMedia = async () => png
    }, png)
    await reply({ answer: 'Painting', media: { kind: 'image', prompt: 'Blue paper boat' } })
    const box = page.locator('.cp-chat').getByLabel('Message', { exact: true })
    await box.fill('Paint an image of a boat')
    await box.press('Enter')
    await page.getByAltText('Generated image').waitFor()
    const { w, d } = await saved()
    const ref = '@asset(media-' + w.media[0].id + ')'
    await reply({ answer: 'Added', edits: [{ frame: d.frames[0].id, id: 'avatar', src: ref }] })
    await box.fill('Use it as my profile picture')
    await box.press('Enter')
    await page.waitForFunction(() => window.studio.fixture.requests.length === 2)
    const next = (await turns())[1]
    assert.equal(next.payload.latestChatImage, ref)
    assert.equal(next.payload.conversation.at(-2).generatedImage, ref)
    assert.ok(!JSON.stringify(next.payload).includes(png))
    assert.ok((await saved()).d.frames[0].html.includes(ref))
  })
})
test('Automatic images keep their approved account through chat, save and explicit retries', async () => {
  await withStudio(async ({ page, click, saved, reply }) => {
    await page.evaluate(async (png) => {
      const accounts = await window.studio.providers()
      window.switchImageAccount = (activeProfile) =>
        window.dispatchEvent(
          new CustomEvent('provider-info', {
            detail: { ...accounts, Codex: { ...accounts.Codex, activeProfile } },
          }),
        )
      window.switchImageAccount('first-image-account')
      window.studio.fixture.pause = true
      window.images = []
      window.studio.generateMedia = async (_, request, profile) =>
        window.images.push([request.prompt, profile])
      window.studio.readMedia = async () => png
    }, png)
    const prompt = 'Blue paper boat'
    await reply({ answer: 'Painting', media: { kind: 'image', prompt } })
    const box = page.locator('.cp-chat').getByLabel('Message', { exact: true })
    await box.fill('Paint an image of a boat')
    await box.press('Enter')
    await page.waitForFunction(() => window.studio.fixture.resume)
    await page.evaluate(() => {
      window.switchImageAccount('second-image-account')
      window.studio.fixture.resume()
    })
    const card = page.locator('.cp-media-card[data-kind="image"]')
    await card.getByText(/Codex account changed/).waitFor()
    assert.deepEqual(await page.evaluate(() => window.images), [])
    await page.evaluate(() => {
      const save = window.studio.save
      window.studio.save = async (state) => {
        if (state.includes('"stage":"generating"')) {
          window.switchImageAccount('third-image-account')
          window.studio.save = save
        }
        return save(state)
      }
    })
    await click('Retry', card)
    await page.waitForFunction(async () => {
      const state = JSON.parse(await window.studio.load())
      return state.projects
        .flatMap((p) => p.workspaces)
        .some(
          (w) =>
            w.media?.filter((j) => j.stage === 'failed' && j.error.includes('Codex account changed'))
              .length === 2,
        )
    })
    assert.deepEqual(await page.evaluate(() => window.images), [])
    await click('Retry', card)
    await card.getByAltText('Generated image').waitFor()
    assert.deepEqual(await page.evaluate(() => window.images), [[prompt, 'third-image-account']])
    assert.doesNotMatch(JSON.stringify((await saved()).w.media), /-image-account/)
  })
})

test('A manually approved Codex image waits behind another job without adopting a new account', async () => {
  await withStudio(async ({ page, click }) => {
    await page.evaluate(async (png) => {
      const accounts = await window.studio.providers()
      window.images = []
      window.studio.generateMedia = async (_, request, profile) => {
        window.images.push([request.prompt, profile])
        if (window.images.length === 1)
          await new Promise((ok) => {
            window.complete = ok
          })
      }
      window.studio.readMedia = async () => png
      window.changeProfile = () =>
        window.dispatchEvent(
          new CustomEvent('provider-info', {
            detail: { ...accounts, Codex: { ...accounts.Codex, activeProfile: 'next-account' } },
          }),
        )
    }, png)
    await click('Chat tools')
    await click('Generate media')
    const panel = page.locator('.mq-panel')
    const prompt = panel.getByLabel('Media prompt')
    await prompt.fill('First boat')
    await click('Add to queue', panel)
    await page.waitForFunction(() => window.complete)
    await click('Create media', panel)
    await prompt.fill('Next boat')
    await click('Add to queue', panel)
    await panel.getByText('Queued', { exact: true }).waitFor()
    await page.evaluate(() => {
      window.changeProfile()
      window.complete()
    })
    await panel.getByText(/Codex account changed/).waitFor()
    assert.deepEqual(await page.evaluate(() => window.images), [['First boat', '']])
    await click('Review and retry', panel)
    assert.equal(await prompt.inputValue(), 'Next boat')
    await click('Add to queue', panel)
    await panel.locator('.mq-player img').waitFor()
    assert.deepEqual(await page.evaluate(() => window.images), [
      ['First boat', ''],
      ['Next boat', 'next-account'],
    ])
  })
})

test('Design system opens next to sidebar and saves a generated icon in the folder', async () => {
  await withStudio(async ({ page, reply, click, saved }) => {
    await page.evaluate((png) => {
      window.studio.generateMedia = async (id, req) => {
        window.icon = req
      }
      window.studio.readMedia = async () => png
    }, png)
    await click('Design menu')
    await click('Design system', page.locator('.design-popover'))
    const editor = page.locator('.sw-file')
    await editor.getByRole('button', { name: 'Set up by hand' }).click()
    await editor.getByLabel('System name').fill('Shore')
    await reply({
      answer: 'Added',
      generateImage: { name: 'Sailboat', group: 'Icons', prompt: 'Painted sailboat' },
    })
    await editor.locator('textarea').first().fill('Generate a sailboat icon')
    await click('Send', editor)
    await editor.getByText('Added Sailboat to Icons.').waitFor()
    await editor.locator('.sw-preview img').evaluate((img) => img.decode())
    assert.equal(await editor.locator('.sd-nav [aria-current]').innerText(), 'Assets')
    await editor.locator('.sw-preview').click()
    assert.equal(await editor.locator('.sd-nav [aria-current]').innerText(), 'Assets')
    await page.screenshot({ path: 'output/system-file.png' })
    await click('Save system', editor)
    await page.locator('.sb-system').click()
    await page.locator('.sw-file').getByLabel('System name').waitFor()
    const { w } = await saved()
    assert.equal(w.data.brand.kit.files['assets/Icons/Sailboat.png'], png)
  })
})

test('System files share the design chat layout and preserve drafts when switching chats', async () => {
  await withStudio(async ({ page, click }) => {
    const chat = page.locator('#design-chat')
    const bounds = () =>
      chat.evaluate((el) => [
        el.offsetWidth,
        el.getBoundingClientRect().top,
        el.querySelector('header').offsetHeight,
        el.querySelector('.cp-composer').offsetHeight,
      ])
    const original = await bounds()
    await click('Design menu')
    await click('Design system', page.locator('.design-popover'))
    const prompts = chat.getByRole('group', { name: 'Suggested prompts' })
    await prompts.waitFor()
    assert.equal(await chat.count(), 1)
    assert.deepEqual(await bounds(), original)
    const input = chat.locator('textarea')
    assert.equal(await chat.locator('.cp-empty .shore').count(), 0)
    assert.equal(await prompts.getByRole('button').count(), 3)
    const feed = await chat.locator('.cp-feed').boundingBox()
    const group = await prompts.boundingBox()
    assert.ok(Math.abs(group.y + group.height / 2 - (feed.y + feed.height / 2)) < 2)
    for (const prompt of await prompts.getByRole('button').all()) {
      const box = await prompt.boundingBox()
      assert.ok(Math.abs(box.x + box.width / 2 - (feed.x + feed.width / 2)) < 2)
    }
    await chat.screenshot({ path: 'output/system-chat-empty.png' })
    await prompts.getByRole('button').first().press('Enter')
    assert.match(await input.inputValue(), /palette|contrast/i)
    assert.ok(await input.evaluate((el) => document.activeElement === el))
    assert.equal(await chat.locator('.cp-user').count(), 0)
    await input.fill('My first draft')
    await click('New chat', chat)
    assert.equal(await input.inputValue(), '')
    await click('Switch chat', chat)
    await chat.getByText('My first draft', { exact: true }).click()
    assert.equal(await input.inputValue(), 'My first draft')
    await click('Close chat', chat)
    await click('Show chat')
    assert.equal(await input.inputValue(), 'My first draft')
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('action', { detail: 'chat' })))
    await page.getByTitle('Show chat', { exact: true }).waitFor()
    await click('Show chat')
    await click('Choose model', chat)
    await chat.locator('.fp-popup').waitFor()
    await chat.locator('.fp-popup').press('Escape')
    await chat.getByRole('separator', { name: 'Resize chat' }).press('ArrowRight')
    assert.equal((await bounds())[0], original[0] + 10)
    await click('Toggle sidebar')
    await click('Close chat', chat)
    await click('Show chat')
    assert.equal(await input.inputValue(), 'My first draft')
  })
})

test('Sketches guide the model, erase independently and never become design layers', async () => {
  await withStudio(async ({ page, click, turns, reply, saved }) => {
    const seed = await saved()
    const frame = seed.d.frames[0]
    const board = page.locator('.board[data-frame="' + frame.id + '"]')
    const box = await board.locator('.surface').boundingBox()
    const x = box.x + box.width * 0.35,
      y = box.y + box.height * 0.35
    const lines = board.locator('.sketch-line')
    await click('Pencil')
    for (const dy of [0, 45]) {
      await page.mouse.move(x, y + dy)
      await page.mouse.down()
      await page.mouse.move(x + 72, y + dy, { steps: 10 })
      await page.mouse.up()
    }
    await page.getByText('Reference sketch · 2 strokes').waitFor()
    await click('Eraser')
    await page.mouse.click(x + 25, y)
    await page.getByText('Reference sketch · 1 stroke', { exact: true }).waitFor()
    assert.equal(await lines.count(), 1)
    await click('Eraser')
    await page.mouse.move(2, 2)
    await page.screenshot({ path: 'output/sketch-reference.png' })
    const message = page.locator('.cp-chat').getByLabel('Message', { exact: true })
    await reply({ answer: 'I see the underline.' })
    await message.fill('What did I mark?')
    await message.press('Enter')
    await page.getByText('I see the underline.').waitFor()
    const first = (await turns())[0]
    assert.equal(first.images, 1)
    assert.deepEqual(first.payload.sketchImages, [frame.id])
    assert.equal(first.payload.sketchReferences[0].frame, frame.id)
    assert.equal(first.payload.sketchReferences[0].strokes.length, 1)
    assert.ok(first.payload.sketchReferences[0].strokes[0].points.length > 1)
    assert.equal((await saved()).d.frames[0].html, frame.html)
    assert.equal((await saved()).w.data.assets.length, seed.w.data.assets.length)
    await click('Clear all reference sketches')
    assert.equal(await lines.count(), 0)
    await reply({ answer: 'No marks.' })
    await message.fill('What is marked now?')
    await message.press('Enter')
    await page.getByText('No marks.').waitFor()
    const last = (await turns())[1]
    assert.equal(last.images, 0)
    assert.equal(last.payload.sketchReferences, undefined)
  })
})

test('An empty system keeps its chat and finishes in its own folder after leaving', async () => {
  const { firstReply } = await import('./fixtures/ember-system.mjs')
  await withStudio(async ({ page, click, reply, saved, turns }) => {
    const seed = await saved()
    const other = structuredClone(seed.w)
    other.id = 'other-folder'
    other.name = 'Other folder'
    other.chats[0].id = other.thread = 'other-chat'
    other.data.designs[0].id = other.active = 'other-design'
    seed.state.projects[0].workspaces.push(other)
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), seed.state)
    await page.reload()
    const row = (id) => page.locator('[data-workspace="' + id + '"] .sb-system')
    const editor = page.locator('.sw-file')
    const message = editor.locator('.sw-composer textarea')
    await row(seed.w.id).click()
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await reply(firstReply)
    await message.fill('Build the Ember system')
    await click('Send', editor)
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    const pending = editor.getByRole('article', { name: 'Response in progress' })
    await pending.locator('.cp-timeline[data-live]').waitFor()
    assert.equal(await pending.locator('.shore').count(), 0)
    await page
      .locator('[data-workspace="' + seed.w.id + '"] .sb-group .sb-design')
      .first()
      .click()
    await editor.waitFor({ state: 'hidden' })
    await row(seed.w.id).click()
    await editor.getByText('Build the Ember system', { exact: true }).waitFor()
    await editor.getByTitle('Save when ready').waitFor()
    await row(other.id).click()
    await editor.locator('.cp-empty .cp-suggestions').waitFor()
    await page.evaluate(() => window.studio.fixture.resume())
    await row(seed.w.id).getByText('Draft').waitFor()
    assert.equal(await row(seed.w.id).locator('.sb-name').innerText(), 'Design system')
    assert.equal(await editor.getByLabel('System name').count(), 0)
    await row(seed.w.id).click()
    await editor.getByText(firstReply.answer).waitFor()
    assert.equal(await editor.getByLabel('System name').inputValue(), 'Ember')
    assert.equal((await saved()).w.data.brand, undefined)
    assert.equal((await turns()).length, 1)
    await click('Save system', editor)
    await editor.waitFor({ state: 'hidden' })
    assert.equal((await saved()).w.data.brand.name, 'Ember')
    await page.reload()
    await row(seed.w.id).getByText('Design system', { exact: true }).waitFor()
    await row(seed.w.id).click()
    await editor.getByText(firstReply.answer).waitFor()
    assert.equal(await editor.getByLabel('System name').inputValue(), 'Ember')
    await reply({ answer: 'Ready.' })
    await message.fill('What type did you choose?')
    await click('Send', editor)
    await editor.getByText('Ready.', { exact: true }).waitFor()
    assert.match(JSON.stringify((await turns()).at(-1).payload), /Build the Ember system/)
  })
})

test('Linked projects share background saves only with inheriting folders', async () => {
  const { firstReply } = await import('./fixtures/ember-system.mjs')
  await withStudio(async ({ page, click, reply, saved }) => {
    const seed = await saved()
    const project = seed.state.projects[0]
    project.path = '/example/project'
    project.storage = 'local'
    for (const id of ['shared', 'independent']) {
      const other = structuredClone(seed.w)
      other.id = id
      other.name = id
      other.projectSystem = id === 'shared'
      other.chats[0].id = other.thread = id + '-chat'
      other.data.designs[0].id = other.active = id + '-design'
      project.workspaces.push(other)
    }
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), seed.state)
    await page.reload()
    await page.evaluate(() => {
      window.studio.extract = async () => ({
        source: 'Example',
        files: 0,
        colors: [],
        fonts: [],
        radii: [],
        spacing: [],
        projectFiles: [],
      })
    })
    const row = (id) => page.locator('[data-workspace="' + id + '"] .sb-system')
    const editor = page.locator('.sw-file')
    await row(seed.w.id).click()
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await reply(firstReply)
    await editor.locator('.sw-composer textarea').fill('Create the default system')
    await click('Send', editor)
    await click('Save when ready', editor)
    await row('shared').click()
    await editor.getByTitle('Cancel queued save').waitFor()
    await row('independent').click()
    await editor.locator('.cp-empty .cp-suggestions').waitFor()
    const replying = row('shared').getByLabel('Replying')
    await replying.waitFor()
    await page.evaluate(() => window.studio.fixture.resume())
    await replying.waitFor({ state: 'hidden' })
    assert.equal(await row('shared').locator('.sb-name').innerText(), 'Design system')
    assert.equal(await editor.locator('.cp-empty .cp-suggestions').count(), 1)
    const result = (await saved()).state.projects[0]
    assert.equal(result.brand.name, 'Ember')
    assert.deepEqual(
      result.workspaces.map((w) => w.data.brand?.name),
      ['Ember', 'Ember', undefined],
    )
    await row(seed.w.id).click()
    await editor.getByText(firstReply.answer).waitFor()
  })
})
test('Restart restores interrupted system messages without replaying and remembers other chats', async () => {
  await withStudio(async ({ page, click, reply, saved, turns }) => {
    const row = page.locator('.sb-system').first()
    await row.click()
    const editor = page.locator('.sw-file')
    const message = editor.locator('.sw-composer textarea')
    await message.fill('Second palette')
    await click('New chat', editor)
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await reply({ answer: 'Delayed' })
    await message.fill('Check contrast')
    await click('Send', editor)
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    assert.equal((await saved()).w.systemEditor.turns.length, 1)
    await page.reload()
    await row.click()
    await editor.getByText(/The reply was interrupted/).waitFor()
    assert.equal(await row.locator('.spin').count(), 0)
    assert.equal((await turns()).length, 0)
    await click('Switch chat', editor)
    await editor.getByText('Second palette', { exact: true }).click()
    assert.equal(await message.inputValue(), 'Second palette')
  })
})
