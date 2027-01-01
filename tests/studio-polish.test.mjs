import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyUnslop } from '../scripts/verify-unslop.mjs'
import { withStudio } from '../scripts/studio-regression.mjs'

test('Launch painting fills the window until the library opens and never hides an error', async () => {
  await withStudio(async ({ page, shot }) => {
    const type = (el) => {
      const { fontFamily, fontStyle, fontWeight } = getComputedStyle(el)
      return { fontFamily, fontStyle, fontWeight }
    }
    const wordmark = await page.locator('.side-heading h1').evaluate(type)
    // Hold the library read so even the fast in-memory fixture exercises the opening state.
    await page.addInitScript(() => {
      if (window !== window.top) return
      document.addEventListener('readystatechange', () => {
        if (document.readyState !== 'interactive') return
        const { load } = window.studio
        window.studio.load = async () => {
          window.studio.load = load
          const fail = await new Promise((resolve) => (window.finishOpening = resolve))
          if (fail) throw Error('Could not read the library.')
          return load()
        }
      })
    })
    const opening = page.getByRole('status', { name: 'Opening Sorolla' })
    await page.goto(page.url())
    await page.waitForFunction(() => window.finishOpening)
    for (const [width, height, colorScheme] of [
      [1348, 786, 'light'],
      [940, 660, 'dark'],
    ]) {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await page.locator('html[data-theme="' + colorScheme + '"]').waitFor()
      assert.deepEqual(await opening.boundingBox(), { x: 0, y: 0, width, height })
      const title = opening.locator(':scope > *')
      assert.equal(await title.count(), 1)
      assert.equal(await title.innerText(), 'Sorolla')
      assert.deepEqual(await title.evaluate(type), wordmark)
      const boat = await title.evaluate((el) => {
        const mark = getComputedStyle(el, '::before')
        return {
          embedded: mark.backgroundImage.startsWith('url("data:image/png'),
          width: parseFloat(mark.width),
          space: parseFloat(getComputedStyle(el).paddingInlineStart),
        }
      })
      assert.ok(boat.embedded && boat.width > 0 && boat.space > boat.width)
      const box = await title.boundingBox()
      assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 1)
      assert.ok(Math.abs(box.y + box.height / 2 - height / 2) < 1)
      assert.ok(
        await opening.evaluate(async (el) => {
          const image = new Image()
          image.src = new URL('Sorolla-coast.jpg', location.href).href
          await image.decode()
          return (
            image.naturalWidth > 0 && getComputedStyle(el).backgroundImage === 'url("' + image.src + '")'
          )
        }),
      )
      assert.equal(await opening.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
      await shot(colorScheme === 'light' ? 'launch' : 'launch-dark', opening)
    }
    await page.evaluate(() => window.finishOpening(false))
    await page.locator('.board iframe').first().waitFor()
    assert.equal(await page.locator('#launch').count(), 0)

    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto(page.url())
    await page.waitForFunction(() => window.finishOpening)
    await opening.waitFor()
    await page.evaluate(() => window.finishOpening(false))
    await page.locator('.board iframe').first().waitFor()
    await opening.waitFor({ state: 'detached' })

    await page.reload()
    await page.waitForFunction(() => window.finishOpening)
    await page.evaluate(() => window.finishOpening(true))
    await page.getByRole('alert').filter({ hasText: 'Could not open Sorolla' }).waitFor()
    assert.equal(await page.locator('#launch').count(), 0)
  })
})

test('Long phone content scrolls behind a fixed device and collapsed chat keeps the sidebar rounded', async () => {
  await withStudio(async ({ page, saved, click, reply, turns }) => {
    const { state, d, c } = await saved()
    d.kind = 'website'
    d.frames = [
      {
        ...d.frames[0],
        x: 0,
        y: 0,
        w: 390,
        h: 1400,
        device: 'iphone',
        html: '<html><body style="margin:0"><main style="height:1400px">Long page</main></body></html>',
      },
    ]
    c.messages = []
    c.draft = ''
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
    await page.reload()
    const frame = page.locator('.board iframe').first()
    await frame.waitFor()
    await page.getByRole('group', { name: 'Suggested prompts' }).waitFor()
    assert.equal(await page.locator('.cp-empty .shore').count(), 0)
    assert.equal(await page.locator('.cp-suggestions button').count(), 3)
    await page.getByRole('button', { name: 'Polish layout and type' }).click()
    assert.equal((await turns()).length, 0)
    await reply({ answer: 'No changes needed.' })
    await page.getByLabel('Message', { exact: true }).press('Enter')
    await page.getByText('No changes needed.', { exact: true }).waitFor()
    verifyUnslop((await turns())[0].payload)
    await click('Close chat')
    await page.locator('.cp-chat').waitFor({ state: 'detached' })
    const side = page.locator('#sidebar')
    const controls = await side.locator('.usage-trigger, .sidebar-settings').evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect()
        return [rect.width, rect.height, rect.y, getComputedStyle(node).borderRadius]
      }),
    )
    assert.equal(controls.length, 2)
    assert.ok(controls[0][0] > controls[1][0])
    assert.deepEqual(controls[0].slice(1), controls[1].slice(1))
    assert.deepEqual(
      await side.evaluate((el) => [
        getComputedStyle(el).borderTopRightRadius,
        getComputedStyle(el).borderBottomRightRadius,
      ]),
      ['20px', '20px'],
    )
    assert.equal(await frame.evaluate((el) => el.clientHeight), 844)
    await page.locator('.board .surface').first().hover()
    await page.mouse.wheel(0, 120)
    await page.waitForFunction(
      () => document.querySelector('.board iframe').contentDocument.documentElement.scrollTop > 0,
    )
    assert.equal((await saved()).d.frames[0].h, 1400)
  })
})

test('Models lets each subscription switch on exhaustion and follows the successful sign-in', async () => {
  await withStudio(async ({ page, click }) => {
    await page.evaluate(() => {
      const profile = (window.accounts = {
        activeProfile: '',
        profiles: [
          { id: '', name: 'Default', identity: 'first@example.org' },
          { id: 'team', name: 'Team', identity: 'next@example.org' },
        ],
      })
      const initial = window.studio.providers
      window.studio.providers = async () => {
        const info = await initial()
        return {
          ...info,
          Claude: {
            ...info.Claude,
            ...profile,
            identity: profile.profiles.find((p) => p.id === profile.activeProfile).identity,
          },
        }
      }
      window.studio.accountProfile = async (name, action, value) => {
        if (name !== 'Claude' || action !== 'auto-switch') throw Error('Unexpected switch')
        profile.autoSwitch = value === 'on'
        return profile
      }
    })
    await click('Settings', page.locator('#sidebar'))
    const sheet = page.locator('.preferences-sheet')
    await click('Refresh providers', sheet)
    await sheet.getByText('first@example.org').waitFor()
    await click('Manage Claude', sheet)
    const toggle = sheet.getByRole('switch', { name: 'Switch Claude Code accounts at the usage limit' })
    assert.ok(await toggle.isChecked())
    await toggle.click()
    await page.waitForFunction(() => window.accounts.autoSwitch === false)
    await click('Done', sheet)
    await click('Provider settings')
    await click('Manage Claude', sheet)
    assert.ok(!(await toggle.isChecked()))
    await toggle.click()
    await page.waitForFunction(() => window.accounts.autoSwitch === true)
    await page.evaluate(() => {
      window.accounts.activeProfile = 'team'
      window.studio.fixture.switched('Claude', window.accounts)
    })
    await sheet.locator('.account-name').getByText('next@example.org').waitFor()
    assert.ok(await sheet.getByRole('button', { name: 'next@example.org', pressed: true }).count())
    await click('Done', sheet)
  })
})

test('Image settings open the shared key manager and queue the approved model', async () => {
  await withStudio(async ({ page, click, reply }) => {
    await page.evaluate(() => {
      window.studio.generateMedia = async (_id, request) => {
        window.approved = request
      }
    })
    await click('Provider settings')
    await click('Connectors')
    await page.getByLabel('Image model').selectOption('gpt-image-2')
    const automatic = page.getByRole('switch', { name: 'Generate images automatically' })
    assert.ok(await automatic.isChecked())
    await automatic.uncheck()
    await click('Manage API keys')
    await page.locator('.cp-key[aria-label="OpenAI API"]').waitFor()
    await click('Done')
    await reply({ answer: 'Ready for review.', media: { kind: 'image', prompt: 'A green boat' } })
    const input = page.getByLabel('Message', { exact: true })
    await input.fill('Generate an image of a green boat')
    await input.press('Enter')
    await click('Review image')
    await page.locator('.mq-panel').getByText('GPT Image 2', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.approved), undefined)
    await click('Add to queue')
    await page.waitForFunction(() => window.approved)
    assert.equal(await page.evaluate(() => window.approved.imageModel), 'gpt-image-2')
  })
})

test('A streamed revision shows the current slide and public update until the reply is applied', async () => {
  await withStudio(async ({ page, click, reply }) => {
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await reply({ answer: 'Finished the revision.' })
    await page.getByLabel('Message', { exact: true }).fill('Update the deck about Berlin.')
    await click('Send', page.locator('.cp-chat'))
    await page.waitForFunction(() => window.studio.fixture.emit !== undefined)
    const live = page.locator('.cp-timeline[data-live]')
    await page.evaluate(() => {
      const { progress, emit } = window.studio.fixture
      emit({ kind: 'status', label: 'Processing request', id: 'phase', state: 'running' })
      emit({ kind: 'commentary', label: 'I’ll keep the layout and revise the timeline.', state: 'done' })
      emit({
        kind: 'status',
        label: 'Revising design',
        id: 'phase',
        state: 'running',
        detail: 'Slide 3 of 5 · 10.1 kB',
      })
      progress(
        '{"answer":"Already finished","revision":{"design":"x","frames":[{"id":"s3","name":"A Capital in Crisis","html":"<html>',
      )
    })
    await live.getByText('Revising slide 3 of 5', { exact: true }).waitFor()
    await live.getByText('A Capital in Crisis').waitFor()
    await live.getByText('I’ll keep the layout and revise the timeline.').waitFor()
    assert.doesNotMatch(await page.locator('.cp-feed').innerText(), /Already finished|<html>|10.1 kB/)
    await live.locator('.cp-activity-summary').click()
    await page.evaluate(() => {
      const { progress, emit } = window.studio.fixture
      emit({
        kind: 'status',
        label: 'Drafting edits',
        id: 'phase',
        state: 'running',
        detail: 'Slide 4 of 5 · Edit 7 · 12.5 kB',
      })
      progress('{"edits":[{"frame":"s4","id":"title","text":"Private draft')
    })
    await live.getByText('Revising slide 4 of 5', { exact: true }).waitFor()
    assert.equal(await live.getAttribute('open'), null)
    await page.evaluate(() => window.studio.fixture.resume())
    await page.getByText('Finished the revision.').waitFor()
    assert.equal(await live.count(), 0)
  })
})

test('Chat streams visible summaries, folds usage into details and clears the collapse hover', async () => {
  await withStudio(async ({ page, click, reply }) => {
    const collapse = page.locator('.chat-collapse')
    const background = () => collapse.evaluate((el) => getComputedStyle(el).backgroundColor)
    await page.mouse.move(0, 0)
    assert.equal(await background(), 'rgba(0, 0, 0, 0)')
    await collapse.hover()
    await page.waitForTimeout(200)
    assert.notEqual(await background(), 'rgba(0, 0, 0, 0)')
    await page.mouse.move(0, 0)
    await page.waitForTimeout(200)
    assert.equal(await background(), 'rgba(0, 0, 0, 0)')
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await reply({ answer: 'The deck has six slides.' })
    await page.getByLabel('Message', { exact: true }).fill('Check the layout')
    await click('Send', page.locator('.cp-chat'))
    await page.waitForFunction(() => window.studio.fixture.emit !== undefined)
    const emit = (event) => page.evaluate((event) => window.studio.fixture.emit(event), event)
    const live = page.locator('.cp-timeline[data-live]')
    await emit({ kind: 'status', label: 'Thinking', state: 'running', id: 'phase' })
    await emit({ kind: 'thought', id: 'thought', label: '**Checking margins**' })
    await live.locator('.cp-current-step').getByText('Checking margins', { exact: true }).waitFor()
    assert.equal(await live.getByText('Checking margins', { exact: true }).count(), 1)
    await emit({
      kind: 'thought',
      id: 'thought',
      label: '**Checking margins**\n\nComparing the title positions.',
    })
    await live.getByText('Comparing the title positions.').waitFor()
    await emit({ kind: 'tool', id: 'measure', label: 'Read file', state: 'running' })
    await live.locator('.cp-current-step').getByText('Read file').waitFor()
    await emit({ kind: 'usage', label: 'Tokens', inputTokens: 123, outputTokens: 42 })
    await page.evaluate(() => window.studio.fixture.resume())
    await page.getByText('The deck has six slides.').waitFor()
    const done = page.locator('.cp-timeline').last()
    assert.equal(await done.locator('.cp-thought').isVisible(), false)
    await done.locator('.cp-activity-summary').click()
    await done.getByText('165 tokens').click()
    await done.getByText('123 input · 42 output').waitFor()
    await done.getByText('Comparing the title positions.').waitFor()
  })
})

test('Export opens an editable prompt and launches only after choosing a project', async () => {
  await withStudio(async ({ page, click, button, saved }) => {
    const { d } = await saved()
    await page.evaluate(() => {
      window.launches = []
      Object.assign(window.studio, {
        installedAgents: async () => ['Codex', 'Claude'],
        implementationFolder: async () => '/Users/example/Projects/Sorolla',
        implementationRepo: async () => undefined,
        implement: async (job) => {
          window.launches.push(job)
        },
      })
    })
    await click('Export')
    assert.equal(await page.getByText('Claude Design', { exact: true }).count(), 0)
    await click('Implement design')
    const text = page.getByRole('textbox', { name: 'Implementation prompt' })
    assert.equal((await text.inputValue()).split('\n').length, 3)
    assert.match(await text.inputValue(), /Build Forma from the selected frames/)
    assert.ok(await button('Choose a project to start').isDisabled())
    await click('Choose project folder')
    await page.getByText(/Terminal edits this folder directly/).waitFor()
    await text.fill('Implement the dashboard.')
    await click('Coding model')
    const picker = page.locator('.cp-actions .fp-popup')
    await picker.getByRole('searchbox').waitFor()
    const layout = await picker.evaluate((popup) => {
      const box = popup.closest('.cp-box').getBoundingClientRect()
      const menu = popup.getBoundingClientRect()
      return {
        aligned: Math.abs(menu.left - box.left) < 2 && menu.right <= box.right + 1,
        above: menu.bottom <= box.top,
        border: getComputedStyle(popup).borderTopWidth,
      }
    })
    assert.deepEqual(layout, { aligned: true, above: true, border: '0px' })
    await page.keyboard.press('Escape')
    await picker.waitFor({ state: 'hidden' })
    await click('Coding model')
    const choice = page.locator('.fp [data-choice][data-provider="Claude"][data-model]').first()
    await choice.waitFor()
    const id = await choice.getAttribute('data-model')
    await choice.click()
    await page.locator('.cp-chat .fp-trigger .cp-mark[data-name="Claude"]').waitFor()
    await click('Coding model')
    await picker.getByRole('searchbox').waitFor()
    assert.equal(await picker.locator('.fp-controls').count(), 1)
    await page.keyboard.press('Escape')
    await click('Open in Terminal')
    await page.locator('.implementation').waitFor({ state: 'hidden' })
    const jobs = await page.evaluate(() => window.launches)
    assert.equal(jobs.length, 1)
    assert.equal(jobs[0].agent, 'Claude')
    assert.equal(jobs[0].model, id)
    assert.equal(jobs[0].prompt, 'Implement the dashboard.')
    assert.equal(jobs[0].frames.length, d.frames.length)
    assert.match(jobs[0].frames[0], /<html/i)
  })
})

test('Canvas Play follows links in place, fullscreen navigates, and compare reflows fixed HTML', async () => {
  await withStudio(async ({ page, saved, click }) => {
    const { state, d, c } = await saved()
    d.kind = 'prototype'
    c.messages = []
    c.draft = ''
    d.frames = d.frames.slice(0, 2).map((f, i) => ({
      ...f,
      x: i * 450,
      y: 0,
      w: 390,
      h: 844,
      device: 'iphone',
      html:
        '<html><head><style>body{margin:0;width:390px;height:844px}main{width:390px;height:844px;padding-top:100px;box-sizing:border-box}button{padding:18px}</style></head><body><main>' +
        (i
          ? '<button data-go="1">Go back</button>'
          : '<button data-go="2">Continue</button><input type="checkbox">') +
        '</main></body></html>',
    }))
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
    await page.reload()
    const board = page.locator('.board').first()
    await board.waitFor()
    await click('Interact with design', board)
    const live = board.frameLocator('.canvas-prototype iframe')
    await live.locator('input').check()
    await live.getByText('Continue').click()
    await live.getByText('Go back').waitFor()
    await click('Open prototype preview', board)
    await page.frameLocator('.sr-stage .sr-projection iframe').getByText('Go back').click()
    await page.frameLocator('.sr-stage .sr-projection iframe').getByText('Continue').waitFor()
    await click('Exit preview')
    await click('Stop interacting', board)
    await board.locator('.surface').waitFor()
    await click('Design menu')
    await click('Compare sizes', page.locator('.menu .popover'))
    await page.waitForFunction(() =>
      [375, 390, 430].every((width) => {
        const el = document.querySelector('[data-width="' + width + '"] iframe')
        const main = el?.contentDocument?.querySelector('main')
        return main && main.offsetWidth === width && main.offsetHeight === el.clientHeight
      }),
    )
    await page.getByLabel('Comparison layout').selectOption('responsive')
    await page.waitForFunction(() =>
      [390, 820, 1440].every((width) => {
        const el = document.querySelector('[data-width="' + width + '"] iframe')
        return el?.contentDocument?.querySelector('main')?.offsetWidth === width
      }),
    )
    assert.equal((await saved()).d.frames[0].html, d.frames[0].html)
  })
})

test('Side chat centers prompt suggestions without artwork and keeps thread and text controls usable', async () => {
  await withStudio(async ({ page, saved, click }) => {
    const { state, d, c } = await saved()
    c.draft = ''
    c.messages = []
    d.frames[0].html =
      '<html><body style="margin:0"><h1 data-s="headline" style="font:500 36px Georgia;color:#204060;margin:80px">Lettering</h1></body></html>'
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
    await page.reload()
    const empty = page.locator('.cp-empty')
    await empty.waitFor()
    assert.equal(await empty.locator('.shore, .shore-scene, img').count(), 0)
    const prompts = empty.getByRole('group', { name: 'Suggested prompts' })
    assert.equal(await prompts.getByRole('button').count(), 3)
    await empty.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
    const delta = await prompts.evaluate((el) => {
      const a = el.getBoundingClientRect(),
        b = el.closest('.cp-feed').getBoundingClientRect()
      return [
        a.y + a.height / 2 - b.y - b.height / 2,
        ...Array.from(el.querySelectorAll('button'), (button) => {
          const rect = button.getBoundingClientRect()
          return rect.x + rect.width / 2 - b.x - b.width / 2
        }),
      ]
    })
    assert.ok(
      delta.every((n) => Math.abs(n) < 2),
      String(delta),
    )
    const group = page.locator('.sb-group[data-design="' + d.id + '"]')
    const toggle = group.locator('.sb-chat-toggle')
    const row = group.locator('.sb-design').first()
    await page.mouse.move(0, 0)
    const resting = await toggle.boundingBox()
    await row.hover()
    assert.equal((await toggle.boundingBox()).x, resting.x)
    await row.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Rename' }).waitFor()
    await page.keyboard.press('Escape')
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
    await group.locator('.sb-chat').first().waitFor()
    await toggle.click()
    await group.locator('.sb-chat').first().waitFor({ state: 'detached' })
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    await toggle.click()
    await group.locator('.sb-chat').first().waitFor()
    const board = page.locator('.board').first()
    const heading = board.frameLocator('iframe').locator('h1')
    const box = await heading.boundingBox()
    await page.mouse.dblclick(box.x + 10, box.y + box.height / 2)
    const dialog = page.getByRole('dialog', { name: 'Edit text' })
    await dialog.waitFor()
    assert.equal(await dialog.getByLabel('Font size', { exact: true }).inputValue(), '36')
    await click('Bold', dialog)
    await click('Jade', dialog)
    await click('Increase font size', dialog)
    await click('Align center', dialog)
    await click('Save', dialog)
    await page.waitForFunction(
      () =>
        document.querySelector('.board iframe').contentDocument.querySelector('h1')?.style.fontSize ===
        '37px',
    )
    assert.deepEqual(
      await heading.evaluate((el) => [el.style.fontWeight, el.style.color, el.style.textAlign]),
      ['700', 'rgb(28, 167, 127)', 'center'],
    )
    await click('Edit text', page.locator('.selected-tools'))
    await click('Italic', dialog)
    await click('Cancel', dialog)
    assert.equal(await heading.evaluate((el) => el.style.fontStyle), 'normal')
  })
})

test('Design menu can correct an import type without changing HTML', async () => {
  await withStudio(async ({ page, saved, click }) => {
    const { d } = await saved()
    for (const kind of ['website', 'slides']) {
      await click('Design menu')
      await click('Switch to ' + kind, page.locator('.menu .popover'))
      await page
        .locator(
          kind === 'website' ? '.preview-design[title="Preview"]' : '.preview-design[title="Present"]',
        )
        .waitFor()
      const current = await saved()
      assert.equal(current.d.kind, kind)
      assert.deepEqual(
        current.d.frames.map((f) => f.html),
        d.frames.map((f) => f.html),
      )
    }
  })
})

test('Chat changes expand into synchronized panes and return to the design', async () => {
  await withStudio(async ({ page, saved, click, shot }) => {
    const { state, d, c } = await saved()
    const frame = d.frames[0]
    const before = '<html><body><h1>Original version</h1></body></html>'
    c.messages = [
      {
        role: 'assistant',
        text: 'Updated',
        applied: true,
        proposals: d.frames.map((f) => ({ frame: f.id, name: f.name, before, after: f.html })),
      },
    ]
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
    await page.reload()
    const card = page.locator('.cp-changes')
    await card.getByText(d.frames.length + ' slides updated').waitFor()
    const summaries = card.locator('summary')
    assert.equal(await summaries.count(), 3)
    await click('Show all changes', card)
    assert.equal(await summaries.count(), d.frames.length)
    await summaries.last().click()
    await card.getByTitle('Compare at full size').waitFor()
    await click('Show fewer changes', card)
    assert.equal(await card.locator('iframe').count(), 0)
    await click('Undo changes', card)
    assert.ok((await saved()).d.frames.every((f) => f.html === before))
    await click('Redo changes', card)
    assert.deepEqual(
      (await saved()).d.frames.map((f) => f.html),
      d.frames.map((f) => f.html),
    )
    await summaries.first().click()
    const preview = page.getByTitle('Compare at full size')
    for (const width of [300, 520]) {
      await page.getByRole('separator', { name: 'Resize chat' }).press(width === 300 ? 'Home' : 'End')
      const box = await preview.boundingBox()
      const card = await page.locator('.cp-compare').boundingBox()
      assert.ok(box.width >= card.width - 22)
      assert.ok(Math.abs(box.height - (box.width * frame.h) / frame.w) < 2)
    }
    await click('Compare at full size')
    const view = page.locator('.revision-view')
    await view.locator('iframe').nth(1).waitFor()
    await shot('revision-split', view)
    const paper = view.locator('.revision-paper').first()
    const originalWidth = (await paper.boundingBox()).width
    await paper.dblclick()
    assert.ok((await paper.boundingBox()).width > originalWidth * 2)
    await click('Fit to window', view)
    await click('Spot differences', view)
    await view.locator('.revision-paper i').first().waitFor()
    await click('Next difference', view)
    await click('Spot differences', view)
    await click('Zoom in', view)
    await view
      .locator('.revision-scroll')
      .first()
      .evaluate((el) => (el.scrollLeft = 70))
    await page.waitForFunction(() => document.querySelectorAll('.revision-scroll')[1].scrollLeft === 70)
    await page.keyboard.press('ArrowRight')
    assert.equal(await view.locator('iframe').count(), 1)
    await page.keyboard.press('Escape')
    await view.waitFor({ state: 'hidden' })
    await click('Open ' + d.name, page.locator('.cp-feed'))
  })
})

test('Align opens directly below the toolbar with all slides and both measurements visible', async () => {
  await withStudio(async ({ page, click, button, turns }) => {
    const top = page.locator('main .top')
    const review = page.getByRole('region', { name: 'Alignment review' })
    const align = button('Check alignment', top)
    for (const width of [1700, 1190, 960]) {
      await page.setViewportSize({ width, height: 760 })
      await align.waitFor()
      await align.click()
      await review.waitFor()
      await review
        .locator('.alignment-progress')
        .filter({ hasText: 'Measuring' })
        .waitFor({ state: 'hidden' })
      await review.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
      const bar = await top.boundingBox()
      const panel = await review.boundingBox()
      assert.ok(Math.abs(panel.y - bar.y - bar.height - 10) < 1)
      assert.ok(Math.abs(panel.x + panel.width - bar.x - bar.width) < 1)
      assert.ok(panel.x >= bar.x && panel.width <= 318)
      assert.ok(
        await review.evaluate(
          (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
        ),
      )
      assert.equal(await align.getAttribute('aria-expanded'), 'true')
      assert.equal(await review.getByLabel('Alignment scope').inputValue(), 'all')
      for (const name of ['Alignment lines', 'Gap measurements'])
        assert.equal(await review.getByLabel(name).getAttribute('aria-pressed'), 'true')
      const differences = review.getByLabel('Show only differences')
      assert.equal(await differences.getAttribute('aria-pressed'), 'false')
      await differences.click()
      assert.equal(await differences.getAttribute('aria-pressed'), 'true')
      if (width === 1700) await align.click()
      else if (width === 1190) await page.keyboard.press('Escape')
      else await click('Close alignment review', review)
      await review.waitFor({ state: 'hidden' })
      assert.equal(await align.getAttribute('aria-expanded'), 'false')
    }
    assert.deepEqual(await turns(), [])
  })
})

test('Canvas and model picker use the light workspace palette and expose connected models', async () => {
  await withStudio(async ({ page, click, shot }) => {
    await click('Choose model', page.locator('.cp-chat'))
    const picker = page.locator('.cp-chat .fp')
    await picker.locator('[data-group="catalog"]').first().waitFor()
    await shot('connected-models', page.locator('.cp-chat .fp-popup'))
    assert.ok(await picker.locator('.fp-switch').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await picker.getByRole('searchbox').fill('opus')
    await picker.locator('[data-model="claude-opus-5-6"]').first().waitFor()
    await page.keyboard.press('Escape')
    await click('Check alignment', page.locator('main .top'))
    await page.locator('.alignment-review').waitFor()
    await page.locator('.alignment-progress').filter({ hasText: 'Measuring' }).waitFor({ state: 'hidden' })
    await shot('alignment-studio', page.locator('.alignment-review'))
    assert.equal(
      await page.locator('main').evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgb(233, 233, 234)',
    )
  })
})

test('Saved models can be added, reordered in place, searched and selected', async () => {
  await withStudio(async ({ page, click, shot }) => {
    const picker = page.locator('.cp-chat .fp')
    await click('Choose model', page.locator('.cp-chat'))
    await click('Favorite · claude-opus-5-6', picker)
    await click('Saved models', picker)
    await click('Add model', picker)
    await picker.getByLabel('Favorite name').fill('Studio')
    await click('Save favorite', picker)
    await click('Choose model', page.locator('.cp-chat'))
    const saved = picker.locator('.fp-row [data-choice]')
    assert.equal(await saved.count(), 2)
    await picker.getByTitle('Reorder favorite · Studio').dragTo(saved.first())
    assert.equal(await saved.first().getAttribute('title'), 'Use favorite · Studio')
    await shot('saved-models', page.locator('.cp-chat .fp-popup'))
    for (const width of ['255px', '300px', '']) {
      await page.locator('.cp-chat .fp-popup').evaluate((el, w) => (el.style.width = w), width)
      for (const selector of ['.fp-switch', '.fp-controls', '.fp-bottom']) {
        assert.ok(
          await picker.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth),
          selector + ' fits ' + width,
        )
      }
    }
    await picker.getByRole('searchbox').fill('studio')
    assert.equal(await saved.count(), 1)
    await saved.first().click()
    await picker.waitFor({ state: 'hidden' })
    await click('Choose model', page.locator('.cp-chat'))
    await click('All models', picker)
    await picker.locator('[data-group="catalog"]').first().waitFor()
  })
})

test('New design keeps navigation and full catalog search beside a centered prompt', async () => {
  await withStudio(async ({ page, click }) => {
    const side = page.locator('#sidebar')
    await click('Choose model', page.locator('.cp-chat'))
    await click('Favorite · claude-opus-5-6', page.locator('.cp-chat .fp'))
    await page.keyboard.press('Escape')
    await click('New design', side)
    const form = page.getByRole('dialog', { name: 'New design' })
    const idea = form.getByLabel('Design idea')
    await idea.fill('A small coastal café')
    assert.equal(await form.getByTitle('Close', { exact: true }).count(), 0)
    await click('Toggle sidebar')
    await side.waitFor({ state: 'hidden' })
    await click('Toggle sidebar')
    await side.waitFor()
    assert.equal(await idea.inputValue(), 'A small coastal café')
    await click('Design model', form)
    const picker = form.locator('.fp')
    assert.equal(await picker.locator('.fp-tabs button').first().getAttribute('title'), 'Saved models')
    assert.equal(await picker.getByTitle('Saved models').getAttribute('aria-pressed'), 'true')
    await click('All models', picker)
    await picker.getByRole('searchbox').fill('sonnet')
    await picker.locator('[data-model*="sonnet"]').first().waitFor()
    await page.keyboard.press('Escape')
    await side.getByText('Forma', { exact: true }).first().click()
    await form.waitFor({ state: 'hidden' })
    await click('New design', side)
    assert.equal(await form.getByLabel('Design idea').inputValue(), 'A small coastal café')
  })
})

test('Live follow-up uses the active request and keeps queue available', async () => {
  await withStudio(async ({ page, click, turns, reply, saved }) => {
    await page.evaluate(() => {
      const fixture = window.studio.fixture
      fixture.pause = true
      window.studio.followUp = async (id, token, text) => {
        fixture.follow = { id, token, text }
        fixture.live(id, '')
        return true
      }
    })
    await reply({ answer: 'Updated the colors.', edits: [] })
    const message = page.getByLabel('Message', { exact: true })
    await message.fill('Change the background')
    await click('Send')
    await page.waitForFunction(() => window.studio.fixture.resume !== undefined)
    const [{ id }] = await turns()
    await message.fill('Use terracotta')
    await page.getByTitle('Queue message', { exact: true }).waitFor()
    await page.evaluate((id) => window.studio.fixture.live(id, 'live-token'), id)
    await page.getByTitle('Send follow-up now').waitFor()
    assert.ok(await page.getByTitle('Queue message', { exact: true }).isVisible())
    await click('Send follow-up now')
    await page.waitForFunction(() => !!window.studio.fixture.follow)
    assert.deepEqual(await page.evaluate(() => window.studio.fixture.follow), {
      id,
      token: 'live-token',
      text: 'Use terracotta',
    })
    await page.evaluate(() => window.studio.fixture.resume())
    await page.getByText('Updated the colors.', { exact: true }).waitFor()
    assert.equal((await turns()).length, 1)
    assert.equal(await message.inputValue(), '')
    assert.deepEqual(
      (await saved()).c.messages.slice(-3).map((item) => item.text),
      ['Change the background', 'Use terracotta', 'Updated the colors.'],
    )
  })
})

test('Dictation shows a live transcript and returns to a format-free composer', async () => {
  await withStudio(async ({ page, click }) => {
    await page.evaluate(() => {
      const studio = window.studio
      studio.dictate = (id) =>
        new Promise((resolve) => {
          studio.fixture.finish = resolve
          studio.fixture.partial(id, 'A coastal guide')
        })
      studio.endDictation = async (id, discard) => studio.fixture.finish(discard ? '' : 'A coastal guide')
    })
    await click('New design', page.locator('#sidebar'))
    const form = page.locator('.nd-root')
    assert.equal(await form.getByTitle(/^Format ·/).count(), 0)
    await click('Dictate', form)
    await form.getByText('A coastal guide').waitFor()
    await click('Finish dictation', form)
    assert.equal(await form.getByLabel('Design idea').inputValue(), 'A coastal guide')
    await click('Dictate', form)
    await click('Cancel dictation', form)
    assert.equal(await form.getByLabel('Design idea').inputValue(), 'A coastal guide')
    await page.keyboard.press('Escape')
    await click('Dictate', page.locator('.cp-chat'))
    await page.locator('.cp-transcript', { hasText: 'A coastal guide' }).waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.cp-voice').waitFor({ state: 'hidden' })
  })
})

test('New design moves the idea and attached files to the chosen project', async () => {
  await withStudio(async ({ page, click, saved, shot }) => {
    await click('New design', page.locator('#sidebar'))
    const form = page.getByRole('dialog', { name: 'New design' })
    const idea = form.getByLabel('Design idea')
    const artwork = await form.getAttribute('data-painting')
    await idea.fill('A café menu')
    await form
      .getByLabel('Choose files')
      .setInputFiles({ name: 'menu.txt', mimeType: 'text/plain', buffer: Buffer.from('Espresso') })
    const file = form.getByTitle('Remove · menu.txt')
    await file.waitFor()
    await click('Choose a folder', form)
    await shot('project-picker', form.locator('.nd-composer').locator('..'))
    await click('New folder', form)
    await form.getByLabel('Folder name').fill('Terrace')
    await form.getByRole('button', { name: 'Create', exact: true }).click()
    await form.getByTitle('Choose a folder').getByText('Terrace').waitFor()
    assert.equal(await form.getAttribute('data-painting'), artwork)
    assert.equal((await saved()).w.name, 'Terrace')
    assert.equal(await idea.inputValue(), 'A café menu')
    await file.waitFor()
    await page.evaluate(() => {
      window.studio.folder = async () => ({ name: 'cafe', path: '/tmp/cafe' })
    })
    await click('Choose a folder', form)
    await form.getByText('Open project…', { exact: true }).click()
    await form.getByTitle('Choose a folder').getByText('cafe').waitFor()
    await file.waitFor()
    await click('Choose a folder', form)
    await form.getByRole('button', { name: 'Terrace', exact: true }).click()
    await form.getByTitle('Choose a folder').getByText('Terrace').waitFor()
    assert.equal(await idea.inputValue(), 'A café menu')
    await file.waitFor()
    await click('Blank canvas', form)
    await form.waitFor({ state: 'hidden' })
    assert.equal((await saved()).w.name, 'Terrace')
  })
})

test('Explicit image requests start Codex automatically across chat providers', async () => {
  await withStudio(async ({ page, click, saved, turns, reply }) => {
    const { state, c } = await saved()
    const models = {
      Codex: 'gpt-6.3-astra',
      Claude: 'claude-sonnet-5-6',
      Gemini: 'gemini-4-neon-medium',
      Copilot: 'gpt-6.2-sol',
      OpenCode: 'openai/gpt-6.2-sol',
      'OpenAI API': 'gpt-6.2-sol',
      'Anthropic API': 'claude-sonnet-5-6',
      'Gemini API': 'gemini-3.8-flash',
    }
    for (const [provider, model] of Object.entries(models)) {
      Object.assign(c, { provider, model, messages: [], draft: '' })
      await page.evaluate((data) => window.studio.save(JSON.stringify(data)), state)
      await page.reload()
      await page.evaluate(() => {
        const ask = window.studio.ask
        window.studio.ask = (...args) => {
          window.instructions = args[2]
          return ask(...args)
        }
        window.studio.generateMedia = async (_id, request) => {
          window.approved = request
        }
      })
      const prompt = 'A blue sailboat at sunset'
      await reply({ answer: 'Review your image.', media: { kind: 'image', prompt } })
      const input = page.getByLabel('Message', { exact: true })
      await input.fill('Generate an image of a blue sailboat at sunset')
      await input.press('Enter')
      await page.waitForFunction(() => window.approved)
      assert.equal((await turns())[0].provider, provider)
      assert.match(await page.evaluate(() => window.instructions), /routes this to Codex/)
      const card = page.locator('.cp-media-card').last()
      assert.equal(await card.locator('.cp-media-prompt, textarea').count(), 0)
      assert.ok(!(await card.innerText()).includes(prompt))
      const request = await page.evaluate(() => window.approved)
      assert.equal(request.imageModel, 'codex')
      assert.equal(request.prompt, prompt)
      assert.equal((await saved()).c.provider, provider)
    }
  })
})

test('Model-written image follow-ups run once with the selected provider and respect explicit opt-outs', async () => {
  await withStudio(async ({ page, click, saved, reply }) => {
    await page.evaluate(() => {
      window.studio.generateMedia = async (_, request) => {
        sessionStorage.setItem(
          'generated',
          JSON.stringify([...JSON.parse(sessionStorage.getItem('generated') || '[]'), request]),
        )
      }
    })
    await click('Provider settings')
    await click('Connectors')
    await page.getByLabel('Image model').selectOption('gpt-image-2')
    await click('Done')
    const send = async (text) => {
      await reply({ answer: 'Painting', media: { kind: 'image', prompt: 'Blue paper sailboat' } })
      const input = page.getByLabel('Message', { exact: true })
      await input.fill(text)
      await input.press('Enter')
    }
    await send('Another one, this time in blue')
    await page.locator('.cp-media-card[data-stage="ready"]').waitFor()
    assert.equal(await page.getByTitle('Generate image', { exact: true }).count(), 0)
    assert.equal((await saved()).w.media[0].imageModel, 'gpt-image-2')
    await send('Do not generate an image.')
    await page.locator('.cp-media-card[data-stage="draft"]').waitFor()
    await send('Write an image prompt only')
    await page.locator('.cp-media-card[data-stage="draft"]').nth(1).waitFor()
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await send('Paint the same boat in red')
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await click('Provider settings')
    await click('Connectors')
    await page.getByRole('switch', { name: 'Generate images automatically' }).uncheck()
    await click('Done')
    await page.evaluate(() => window.studio.fixture.resume())
    await page.locator('.cp-media-card[data-stage="draft"]').nth(2).waitFor()
    await page.reload()
    await page.locator('.cp-media-card[data-stage="ready"]').waitFor()
    const requests = await page.evaluate(() => JSON.parse(sessionStorage.getItem('generated')))
    assert.equal(requests.length, 1)
    assert.equal(requests[0].prompt, 'Blue paper sailboat')
    assert.equal(requests[0].imageModel, 'gpt-image-2')
  })
})

test('Styles can start from the open design without applying changes or sending a prompt', async () => {
  await withStudio(async ({ page, saved, click, turns }) => {
    const { state, d, w } = await saved()
    delete w.data.brand
    d.kind = 'website'
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    await page.setViewportSize({ width: 1550, height: 860 })
    await click('Design menu')
    await click('Design system', page.locator('.design-popover'))
    await page.getByRole('button', { name: 'Use styles from this design' }).click()
    await page.getByLabel('System name', { exact: true }).waitFor()
    const after = await saved()
    assert.deepEqual(after.d.frames, d.frames)
    assert.equal(after.w.data.brand, undefined)
    assert.equal((await turns()).length, 0)
  })
})

test('Import shares the painted composer and the sidebar exposes Limits', async () => {
  await withStudio(async ({ page, click }) => {
    await click('New design', page.locator('.sidebar'))
    const idea = page.getByLabel('Design idea')
    await idea.fill('A new collection')
    const scene = page.locator('.nd-root')
    const painting = await scene.getAttribute('data-painting')
    await click('Import design', scene)
    await scene
      .locator('.import-drop')
      .locator('[role=status]')
      .filter({ hasText: 'Figma (.fig)' })
      .waitFor()
    assert.equal(await scene.getAttribute('data-painting'), painting)
    await click('Close', scene)
    assert.equal(await idea.inputValue(), 'A new collection')
    await page.keyboard.press('Escape')
    await page.locator('.sidebar-footer .usage-trigger').getByText('Limits').waitFor()
    assert.equal(await page.getByTitle('Switch workspace').count(), 0)
  })
})

test('Git implementation keeps the branch, preview and publication review together', async () => {
  await withStudio(async ({ page, click, saved }) => {
    await page.evaluate(() => {
      Object.assign(window.studio, {
        installedAgents: async () => ['Codex'],
        implementationFolder: async () => '/example',
        implementationRepo: async () => ({ sha: 'abc123456', base: 'main', repo: 'example/demo' }),
        implementationReview: async () => window.run,
        implementationReference: async (key, id, index) => window.run.frames[index],
        implementationAction: async (key, id, action, prompt) => {
          if (action === 'stop') {
            window.finishCheck()
            return window.run
          }
          if (action === 'prepare' && window.pauseCheck)
            await new Promise((resolve) => (window.finishCheck = resolve))
          if (action === 'prepare')
            return window.offline
              ? { ...window.run, cli: 'ready', remoteError: 'Could not reach GitHub.' }
              : { ...window.run, cli: window.rechecked ? 'ready' : 'missing', reviewId: 'one' }
          if (action !== 'follow-up') throw Error('Unexpected action')
          return (window.run = {
            ...window.run,
            requestDraft: {
              title: 'Adapt the gallery spacing',
              body: 'Adjusted the cover gap on narrow screens.',
            },
            turns: [
              ...window.run.turns,
              { prompt, started: Date.now(), activity: [], messages: ['Updated the spacing.'] },
            ],
          })
        },
        startImplementation: async (job) =>
          (window.run = {
            ...job,
            references: job.sizes,
            id: '1',
            sessionTitle: 'Responsive product gallery',
            requestDraft: {
              title: 'Build a responsive gallery',
              body: 'The gallery adapts to narrow screens.',
            },
            phase: 'ready',
            branch: 'codex/forma-12345678',
            path: '/tree',
            base: 'main',
            repo: 'example/demo',
            model: 'gpt-6-astra',
            turns: [
              {
                prompt: job.prompt,
                started: Date.now() - 84000,
                duration: 84000,
                activity: [
                  { kind: 'tool', id: '1', label: 'Edit file', state: 'done' },
                  { kind: 'tool', id: '2', label: 'Shell command', state: 'done' },
                ],
                messages: [
                  'I’ll check the existing components and layout first.',
                  'Updated the gallery in **Home.tsx**. The layout now adapts to smaller screens.\n\nAll 12 tests passed.',
                ],
              },
            ],
            files: ['src/Home.tsx', 'src/gallery.css'],
            images: [],
            diff: 'diff --git a/src/Home.tsx b/src/Home.tsx\n--- a/src/Home.tsx\n+++ b/src/Home.tsx\n@@ -12,3 +12,4 @@\n <Gallery\n-  columns={3}\n+  columns={isCompact ? 1 : 3}\n+  gap={isCompact ? 16 : 24}\n />\n@@ -30,2 +31,2 @@\n <Cover\n-  size={24} />\n+  size={32} />\ndiff --git a/src/gallery.css b/src/gallery.css\n--- a/src/gallery.css\n+++ b/src/gallery.css\n@@ -4,5 +4,6 @@\n .gallery {\n   display: grid;\n-  padding: 16px;\n+  padding: clamp(16px, 4vw, 48px);\n+  margin-inline: auto;\n   max-width: 1280px;\n }',
          }),
      })
    })
    await page.getByRole('button', { name: 'Implement in project', exact: true }).click()
    await page.locator('.sb-coding[data-highlight]').waitFor()
    await page.locator('.coding-tab.chosen').waitFor()
    await page.locator('.cp-chat .cp-composer .cp-box').waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
    await click('Choose project folder')
    assert.equal(await page.locator('.coding-options h3').innerText(), 'Forma')
    assert.match(await page.locator('.coding-hint').innerText(), /Uncommitted changes stay in your folder/)
    await page
      .getByLabel('Implementation prompt')
      .fill('Build the product gallery from these frames. Keep the existing navigation.')
    await page.locator('.tab:not(.coding-tab) button').first().click()
    await page.locator('.board iframe').first().waitFor()
    await click('Coding · Forma')
    await page.locator('.coding-project').waitFor()
    assert.equal(await page.locator('.coding-check[aria-checked=true]').count(), 6)
    await page.frameLocator('.impl-reference iframe').getByText('Forma', { exact: true }).first().waitFor()
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await page.screenshot({ path: 'output/coding-start.png' })
    await click('Run agent')
    await page.locator('.impl-stage').waitFor()
    assert.equal(await page.evaluate(() => window.run.fullAccess), false)
    await page.locator('.cp-chat .cp-feed .cp-activity-summary').click()
    await page.locator('.cp-chat .cp-feed').getByText('Edit file').waitFor()
    await click('Design reference')
    await page.frameLocator('.impl-reference iframe').getByText('Forma', { exact: true }).first().waitFor()
    await page.mouse.move(2, 2)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await page.screenshot({ path: 'output/implementation-review.png' })
    await click('Next reference')
    await page.getByText('2 / 6', { exact: true }).waitFor()
    assert.equal((await saved()).c.name, 'Responsive product gallery')
    await click('Review changes')
    await page.evaluate(() => {
      window.pauseCheck = true
    })
    await click('Open pull request')
    await page.getByTitle('Stop publication').waitFor()
    await click('Back to design chat')
    await click('Coding · Responsive product gallery')
    await page.getByTitle('Stop publication').waitFor()
    await page.evaluate(() => window.finishCheck())
    const firstTitle = page.getByLabel('Pull request title')
    const firstBody = page.getByLabel('Pull request description')
    assert.equal(await firstTitle.inputValue(), 'Build a responsive gallery')
    assert.equal(await firstBody.inputValue(), 'The gallery adapts to narrow screens.')
    await firstTitle.fill('My reviewed title')
    await click('Recheck GitHub sign-in')
    await click('Stop publication')
    await page.getByText('Publication cancelled.', { exact: true }).waitFor()
    assert.ok(await page.getByTitle('Push branch', { exact: true }).isDisabled())
    await page.evaluate(() => {
      window.pauseCheck = false
      window.offline = true
    })
    await click('Recheck GitHub sign-in')
    await page.getByRole('alert').getByText('Could not reach GitHub.').waitFor()
    assert.equal(await page.getByTitle('Push and create draft PR').count(), 0)
    await page.evaluate(() => {
      window.offline = false
      window.rechecked = true
    })
    await click('Retry repository check')
    await page.getByText('GitHub CLI connected').waitFor()
    assert.equal(await firstTitle.inputValue(), 'My reviewed title')
    await page.getByLabel('Follow up with agent').fill('Adjust the spacing')
    await click('Send follow-up')
    await page.getByText('Updated the spacing.', { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Push and create draft PR' }).count(), 0)
    await click('Review changes')
    await page.getByRole('button', { name: 'src/Home.tsx', exact: true }).waitFor()
    await page.mouse.move(2, 2)
    await page.screenshot({ path: 'output/coding-diff.png' })
    assert.equal(await page.locator('.wd-tools .wd-stats').textContent(), '+5−3')
    await click('Collapse all files')
    assert.equal(await page.locator('.wd-body').count(), 0)
    await page.getByLabel('Jump to file').selectOption({ label: 'src/gallery.css' })
    await page.locator('.wd-file').nth(1).locator('.wd-body').waitFor()
    assert.equal(await page.locator('.wd-body').count(), 1)
    await click('Expand all files')
    await click('Split diff')
    await page.mouse.move(2, 2)
    await page.screenshot({ path: 'output/coding-split.png' })
    assert.equal(await page.locator('.wd-split').count(), 2)
    assert.equal(await page.locator('.wd-add mark').getByText('32', { exact: true }).count(), 1)
    const fullSize = page.viewportSize()
    await page.setViewportSize({ width: 980, height: 740 })
    await page.screenshot({ path: 'output/coding-diff-compact.png' })
    assert.ok(
      await page
        .locator('.impl-patch,.wd-file')
        .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth)),
    )
    await page.setViewportSize(fullSize)
    await click('Unified diff')
    await click('Open pull request')
    await page.getByRole('button', { name: 'Push and create draft PR' }).waitFor()
    assert.equal(await firstTitle.inputValue(), 'My reviewed title')
    assert.equal(await firstBody.inputValue(), 'Adjusted the cover gap on narrow screens.')
    await click('Restore agent draft')
    assert.equal(await firstTitle.inputValue(), 'Adapt the gallery spacing')
    await page.getByLabel('Pull request title').fill('Implement responsive Forma gallery')
    await page
      .getByLabel('Pull request description')
      .fill('Adapt the gallery to smaller screens and match the cover typography.')
    await page.locator('.impl-pr strong').click()
    await page.screenshot({ path: 'output/coding-pr.png' })
    await page.getByLabel('Follow up with agent').fill('Keep this draft')
    await page.locator('.design-tabs .tab:not(.coding-tab) button').first().click()
    await page.locator('.board iframe').first().waitFor()
    await page.locator('.coding-tab').hover()
    await click('Close coding tab · Responsive product gallery')
    assert.equal(await page.locator('.coding-tab').count(), 0)
    await page.evaluate(() => {
      delete window.run.repo
      window.studio.implementationAction = async (_, id, action, data) => {
        if (action === 'connect' && data === 'https://github.com/example/demo')
          window.run.repo = 'example/demo'
        else if (action === 'prepare') return { ...window.run, cli: 'ready', reviewId: 'two' }
        else if (action === 'publish' && window.run.repo) {
          window.pr = JSON.parse(data)
          Object.assign(window.run, {
            phase: 'published',
            draft: true,
            host: 'GitHub',
            pushed: 'abcdef12',
            url: 'https://github.com/example/demo/pull/42',
            requestNumber: '42',
          })
        } else if (action === 'open') window.openedPR = window.run.url
        else throw Error('Unexpected action')
        return structuredClone(window.run)
      }
    })
    await page.locator('.sb-coding').click()
    await page.locator('.coding-tab.chosen').waitFor()
    await page.locator('.cp-chat .cp-feed').waitFor()
    assert.equal(await page.getByLabel('Follow up with agent').inputValue(), 'Keep this draft')
    await page
      .getByRole('group', { name: 'Review views' })
      .getByRole('button', { name: /Changes/, pressed: true })
      .waitFor()
    assert.equal(await page.getByLabel('Pull request title').count(), 0)
    await page.getByLabel('GitHub or GitLab repository URL').fill('https://github.com/example/demo')
    await click('Add origin')
    await click('Open pull request')
    assert.equal(
      await page.getByLabel('Pull request title').inputValue(),
      'Implement responsive Forma gallery',
    )
    await page.getByLabel('Pull request title').fill('Responsive gallery')
    await page.getByLabel('Pull request description').fill('Adjust cover spacing')
    await click('Push and create draft PR')
    await click('Open GitHub')
    assert.deepEqual(await page.evaluate(() => window.pr), {
      reviewId: 'two',
      title: 'Responsive gallery',
      body: 'Adjust cover spacing',
    })
    assert.equal(await page.evaluate(() => window.openedPR), 'https://github.com/example/demo/pull/42')
    const { c } = await saved()
    assert.deepEqual(c.coding.publication, { host: 'GitHub', repo: 'example/demo', requestNumber: '42' })
    assert.doesNotMatch(JSON.stringify(c.coding), /Adjust cover spacing|github.com|reviewId/)
    assert.equal(await page.getByRole('dialog').count(), 0)
  })
})

test('A coding session checks sign-in and offers GitLab draft review and retry', async () => {
  await withStudio(async ({ page, click, button, saved }) => {
    await page.evaluate(() => {
      const signedIn = {
        Codex: {
          available: true,
          models: ['gpt-6-astra'],
          status: 'Ready',
          setup: '',
          activeProfile: 'profile-one',
          profiles: [{ id: 'profile-one', name: 'Team' }],
        },
      }
      window.dispatchEvent(
        new CustomEvent('provider-info', {
          detail: { Codex: { available: false, status: 'Sign-in required', setup: '', models: [] } },
        }),
      )
      window.actions = []
      Object.assign(window.studio, {
        providers: async () => signedIn,
        installedAgents: async () => ['Codex'],
        implementationFolder: async () => '/example',
        implementationRepo: async () => ({
          sha: 'abc123456',
          base: 'main',
          host: 'GitLab',
          repo: 'example/apps/demo',
        }),
        implementationReference: async () => '<p>Gallery</p>',
        startImplementation: async (job) => {
          window.run = {
            ...job,
            id: 'gitlab',
            requestDraft: { title: 'Make the gallery responsive', body: 'Added flexible cover sizes.' },
            host: 'GitLab',
            repo: 'example/apps/demo',
            base: 'main',
            branch: 'sorolla/forma-aaaa1234',
            path: '/tree',
            phase: 'ready',
            references: job.sizes,
            turns: [{ prompt: job.prompt, activity: [], started: Date.now(), messages: ['Done'] }],
            files: ['a.txt'],
            diff: 'diff --git a/a.txt b/a.txt\n@@ -1 +1 @@\n-old\n+new',
            images: [],
          }
          return structuredClone(window.run)
        },
        implementationAction: async (key, id, action, data) => {
          window.actions.push(action)
          if (action === 'prepare')
            Object.assign(window.run, { reviewId: 'review', cli: window.cli || 'missing' })
          if (action === 'publish') {
            window.submission = JSON.parse(data)
            Object.assign(window.run, {
              phase: 'published',
              pushed: '1234567',
              url: 'https://gitlab.com/example/apps/demo/-/merge_requests/new',
            })
          }
          if (action === 'retry-draft')
            Object.assign(window.run, {
              requestNumber: '17',
              cli: 'ready',
              draft: true,
              url: 'https://gitlab.com/example/apps/demo/-/merge_requests/17',
            })
          return structuredClone(window.run)
        },
      })
    })
    await page.getByRole('button', { name: 'Implement in project', exact: true }).click()
    await click('Choose project folder')
    await page
      .locator('.cp-composer > .impl-readiness')
      .getByText(/Sign-in required/)
      .waitFor()
    assert.ok(await button('Run agent').isDisabled())
    await click('Refresh coding agents')
    await click('Coding model')
    await page.locator('.cp-actions .fp-popup').getByText('Codex · Team · Ready').waitFor()
    await page.keyboard.press('Escape')
    await click('Run agent')
    await click('Review changes')
    assert.equal(await page.evaluate(() => window.run.profile), 'profile-one')
    assert.equal(await button('Push branch').count(), 0)
    await click('Prepare merge request')
    await page.getByText(/Install glab/).waitFor()
    const title = page.getByLabel('Merge request title')
    assert.equal(await title.inputValue(), 'Make the gallery responsive')
    assert.equal(
      await page.getByLabel('Merge request description').inputValue(),
      'Added flexible cover sizes.',
    )
    await title.fill(' ')
    assert.ok(await button('Push branch').isDisabled())
    await title.fill('Gallery')
    await page.getByLabel('Merge request description').fill('Rebuild cover')
    assert.deepEqual(await page.evaluate(() => window.actions), ['prepare'])
    await page.evaluate(() => {
      window.cli = 'ready'
    })
    await click('Recheck GitLab sign-in')
    await button('Push and create draft MR').waitFor()
    await page.getByText('GitLab CLI connected').waitFor()
    assert.equal(await title.inputValue(), 'Gallery')
    await page.screenshot({ path: 'output/coding-gitlab-ready.png' })
    await click('Back to diff')
    await page.evaluate(() => {
      window.cli = 'missing'
    })
    await click('Prepare merge request')
    await page.getByText(/Install glab/).waitFor()
    assert.equal(await title.inputValue(), 'Gallery')
    await page.setViewportSize({ width: 980, height: 740 })
    await page.screenshot({ path: 'output/coding-gitlab.png' })
    await click('Push branch')
    await page.getByText('Branch pushed to GitLab').waitFor()
    const { c } = await saved()
    assert.deepEqual(c.coding.publication, { host: 'GitLab', repo: 'example/apps/demo' })
    assert.doesNotMatch(JSON.stringify(c.coding), /Rebuild cover|gitlab.com|reviewId/)
    assert.deepEqual(await page.evaluate(() => window.submission), {
      title: 'Gallery',
      body: 'Rebuild cover',
      reviewId: 'review',
    })
    assert.equal(await button('Push branch').count(), 0)
    await click('Retry draft creation')
    await page.getByText('Open MR !17').waitFor()
    await click('Open GitLab')
    assert.deepEqual(await page.evaluate(() => window.actions), [
      'prepare',
      'prepare',
      'prepare',
      'publish',
      'retry-draft',
      'open',
    ])
    const publication = { host: 'GitLab', repo: 'example/apps/demo', requestNumber: '17' }
    assert.deepEqual((await saved()).c.coding.publication, publication)
    await page.addInitScript(() => {
      if (window !== window.top) return
      window.archivedLinks = []
      window.studio.implementationReview = async () => undefined
      window.studio.implementationLink = async (publication, branch) =>
        window.archivedLinks.push([publication, branch || null])
    })
    await page.reload()
    await page.getByText('Session ended').waitFor()
    await click('Open branch on GitLab')
    await click('Open request on GitLab')
    assert.deepEqual(await page.evaluate(() => window.archivedLinks), [
      [publication, 'sorolla/forma-aaaa1234'],
      [publication, null],
    ])
    assert.ok((await button('Send follow-up').count()) === 0)
    await page.screenshot({ path: 'output/coding-archive.png' })
  })
})

async function previewRun({ page, click }, target, gallery = false) {
  const { readFileSync } = await import('node:fs')
  await page.evaluate(
    async ({ src, target, gallery }) => {
      const preview = new Image()
      preview.src = src
      await preview.decode()
      const result = document.createElement('canvas')
      result.width = 390
      result.height = 844
      const ctx = result.getContext('2d')
      ctx.fillStyle = '#ebe9e3'
      ctx.fillRect(0, 0, 390, 844)
      ctx.drawImage(preview, -325, 80, 1024, 576)
      ctx.font = '600 23px sans-serif'
      ctx.fillStyle = '#132325'
      ctx.fillText('Forma', 20, 49)
      ctx.fillText('Collection', 20, 710)
      ctx.font = '16px sans-serif'
      ctx.fillText('01 / 06', 20, 745)
      const phone = result.toDataURL()
      window.events = []
      window.devices = []
      Object.assign(window.studio, {
        installedAgents: async () => ['Codex'],
        implementationFolder: async () => '/example',
        implementationRepo: async () => ({ sha: 'abc123456', base: 'main', repo: 'example/demo' }),
        implementationReview: async (key) => {
          if (!window.run) return
          if (key === window.run.key) return structuredClone(window.run)
          if (key === 'child')
            return {
              ...structuredClone(window.run),
              key: 'child',
              id: 'child-run',
              branch: 'design/phone',
              repo: 'example/mobile',
              path: '/tree/2-mobile',
              images: [],
              imageSources: [],
              previewUrl: undefined,
              repositories: undefined,
              files: ['Gallery.swift'],
            }
        },
        implementationReference: async (key, id, index) => {
          if (key !== window.run.key || id !== window.run.id) throw Error('Expected primary reference')
          return window.run.frames[index]
        },
        implementationDevices: async (key, id, platform) => {
          if (key !== window.run.key || id !== window.run.id) throw Error('Expected primary devices')
          window.events.push(['list', platform])
          if (!window.devices) throw Error('Could not list devices.')
          return window.devices
        },
        startImplementation: async (job) => {
          window.run = {
            ...job,
            target,
            targets: gallery ? ['Web', 'iOS'] : [target],
            previewUrl: gallery ? 'http://localhost:3003/gallery' : undefined,
            imageSources: gallery ? ['Web', 'iOS'] : [],
            id: 'preview',
            references: job.sizes,
            phase: 'ready',
            branch: 'codex/forma-12345678',
            path: '/tree',
            repo: 'example/demo',
            turns: [
              { prompt: job.prompt, started: Date.now(), activity: [], messages: ['Updated the gallery.'] },
            ],
            files: ['Gallery.tsx'],
            images: gallery ? [src, phone] : [],
            diff: '',
          }
          if (gallery === 'multi')
            window.run.repositories = [
              {
                key: job.key,
                name: 'web',
                phase: 'ready',
                branch: window.run.branch,
                repo: 'example/demo',
                files: 1,
              },
              {
                key: 'child',
                name: 'mobile',
                phase: 'ready',
                branch: 'design/phone',
                repo: 'example/mobile',
                files: 1,
              },
            ]
          return structuredClone(window.run)
        },
        implementationAction: async (key, id, action, data) => {
          if (key !== window.run.key || id !== window.run.id) throw Error('Expected primary session')
          window.events.push([action, data])
          if (action === 'open-web') return structuredClone(window.run)
          if (action === 'follow-up') {
            if (window.failLaunch) throw Error('Cannot start a new agent turn.')
            const run = window.run
            run.turns.push({
              prompt: data,
              started: Date.now(),
              activity: [],
              messages: ['Ran the requested previews.'],
            })
            run.targets = data.startsWith('Run the suggested')
              ? ['Web', 'iOS']
              : data.startsWith('Run an iOS')
                ? ['iOS']
                : data.startsWith('Run an Android')
                  ? ['Android']
                  : ['Web']
            run.target = run.targets[0]
            run.images = run.targets.map((t) => (t === 'Web' ? src : phone))
            run.imageSources = run.targets
            return structuredClone(run)
          }
          if (action === 'simulator')
            window.devices = [
              { id: 'one', name: 'iPhone 17 · iOS 26.1' },
              { id: 'two', name: 'iPhone 17 Pro · iOS 26.1' },
            ]
          else if (action === 'capture') {
            if (window.failCapture) throw Error('Device unavailable. Refresh and retry.')
            if (window.pause)
              await new Promise((resolve) => {
                window.resumeCapture = resolve
              })
            window.run.images = [window.run.images.length ? phone : src, ...window.run.images.slice(0, 3)]
            window.run.imageSources = [
              'Manual · ' + JSON.parse(data).target,
              ...window.run.imageSources.slice(0, 3),
            ]
          } else throw Error('Unexpected action')
          return structuredClone(window.run)
        },
      })
    },
    { src: 'data:image/jpeg;base64,' + readFileSync('assets/forma.jpg', 'base64'), target, gallery },
  )
  await page.getByRole('button', { name: 'Implement in project', exact: true }).click()
  await click('Choose project folder')
  await click('Run agent')
  if (gallery) {
    await page.locator('.impl-shot img').waitFor()
    return
  }
  await page.locator('.impl-review .impl-reference iframe').waitFor()
  assert.deepEqual(await page.evaluate(() => window.events), [])
  await click('Preview', page.locator('.impl-review'))
}

test('Simulator preview selects a running device, recovers from errors and compares capture history', async () => {
  await withStudio(async (fixture) => {
    const { page, button, click } = fixture
    const shot = async (name) => {
      await page.mouse.move(2, 2)
      await page.screenshot({ path: 'output/' + name + '.png', caret: 'hide' })
    }
    await previewRun(fixture, 'iOS')
    const capture = button('Capture screenshot')
    const select = page.locator('select[aria-label="iOS Simulator"]')
    await page.getByText('Open an iOS simulator', { exact: true }).waitFor()
    assert.ok(await capture.isDisabled())
    await shot('coding-preview-empty')
    await page.evaluate(() => {
      window.devices = null
    })
    await click('Refresh devices')
    await page.getByText('Could not list devices.').waitFor()
    await click('Open Simulator')
    await page.getByText('Capture the app screen', { exact: true }).waitFor()
    assert.equal(await select.inputValue(), '')
    assert.ok(await capture.isDisabled())
    await select.selectOption('two')
    await page.evaluate(() => {
      window.failCapture = true
    })
    await capture.click()
    await page.getByText('Device unavailable. Refresh and retry.').waitFor()
    await page.evaluate(() => {
      window.failCapture = false
      window.pause = true
    })
    await capture.click()
    await page.getByText('Capturing preview…').waitFor()
    assert.ok(await capture.isDisabled())
    await page.evaluate(() => {
      window.pause = false
      window.resumeCapture()
    })
    await button('Latest capture').waitFor()
    await capture.click()
    await button('Earlier capture 1').waitFor()
    assert.deepEqual(
      await page.evaluate(() =>
        window.events.filter((e) => e[0] === 'capture').map((e) => JSON.parse(e[1])),
      ),
      Array(3).fill({ target: 'iOS', address: 'two' }),
    )
    await click('Compare with design')
    await page.getByText(/390 × 844/).waitFor()
    await page.frameLocator('.impl-reference iframe').getByText('Forma', { exact: true }).first().waitFor()
    await shot('coding-compare')
    await click('Next reference')
    await page.getByText('2 / 6', { exact: true }).waitFor()
    await click('Earlier capture 1')
    await page.getByText(/2560 × 1440/).waitFor()
    await click('View actual size')
    await page.locator('.impl-result.zoomed').waitFor()
    await click('Scale to fit')
    await click('Latest capture')
    await page.setViewportSize({ width: 980, height: 740 })
    await shot('coding-compare-compact')
    assert.ok(
      await page
        .locator(
          '.impl-toolbar,.impl-run-row,.impl-device-row,.impl-previews,.impl-preview-pane,.impl-history',
        )
        .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth)),
    )
    await click('Design reference')
    await page.getByText('2 / 6', { exact: true }).waitFor()
    await page.evaluate(() => {
      window.devices = [window.devices[0]]
    })
    await click('Preview', page.locator('.impl-review'))
    assert.equal(await select.inputValue(), '')
    assert.ok(await capture.isDisabled())
  })
})

test('Web preview matches a design or a chosen viewport and keeps the address while switching tabs', async () => {
  await withStudio(async (fixture) => {
    const { page, click } = fixture
    await previewRun(fixture, 'Web')
    await page.getByLabel('Development URL').fill('http://localhost:3000/home')
    await click('Capture screenshot')
    await click('Compare with design')
    await page.getByLabel('Capture size').selectOption('Phone')
    await click('Changes')
    await click('Preview', page.locator('.impl-review'))
    await click('Capture screenshot')
    await page.locator('.impl-thumbnails button').nth(1).waitFor()
    const { events, w, h } = await page.evaluate(() => ({
      events: window.events,
      w: window.run.sizes[0].w,
      h: window.run.sizes[0].h,
    }))
    assert.deepEqual(
      events.map(([action, data]) => {
        const { target, address } = JSON.parse(data)
        assert.equal(target, 'Web')
        return [action, JSON.parse(address)]
      }),
      [
        ['capture', { url: 'http://localhost:3000/home', width: w, height: h }],
        ['capture', { url: 'http://localhost:3000/home', width: 390, height: 844 }],
      ],
    )
  })
})

test('Agent preview gallery opens automatically, switches platforms and launches coding follow-ups', async () => {
  await withStudio(async (fixture) => {
    const { page, button, click } = fixture
    await previewRun(fixture, 'Web', true)
    const source = page.locator('.impl-source-label')
    const address = page.getByLabel('Development URL')
    assert.match(await source.textContent(), /^Agent · Web/)
    assert.equal(await address.inputValue(), 'http://localhost:3003/gallery')
    assert.equal(await page.locator('.impl-targets .impl-suggested').count(), 2)
    assert.deepEqual(await page.evaluate(() => window.events), [])
    await click('Open web app')
    assert.deepEqual(await page.evaluate(() => window.events), [
      ['open-web', 'http://localhost:3003/gallery'],
    ])
    await click('Preview iOS')
    await source.filter({ hasText: 'Agent · iOS' }).waitFor()
    assert.equal(await page.locator('.impl-shot img').getAttribute('alt'), 'iOS Simulator screenshot 2')
    await click('Preview Android')
    await page.getByText('Start an Android emulator').waitFor()
    assert.equal(await page.locator('.impl-shot img').count(), 0)
    assert.deepEqual(
      await page.evaluate(() => window.events.filter((e) => e[0] === 'list').map((e) => e[1])),
      ['iOS', 'Android'],
    )
    await click('Latest capture')
    await page.getByText(/2560 × 1440/).waitFor()
    await page.mouse.move(2, 2)
    await page.screenshot({ path: 'output/coding-agent-gallery.png' })
    await click('Capture screenshot')
    await source.filter({ hasText: 'Manual · Web' }).waitFor()
    await page.getByRole('button', { name: 'Agent · iOS, screenshot 3' }).click()
    await source.filter({ hasText: 'Agent · iOS' }).waitFor()
    await page.setViewportSize({ width: 980, height: 740 })
    await page.screenshot({ path: 'output/coding-agent-gallery-compact.png' })
    assert.ok(
      await page
        .locator('.impl-run-row,.impl-device-row,.impl-history')
        .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth)),
    )
    await click('Run both')
    await page.getByText('Ran the requested previews.', { exact: true }).first().waitFor()
    await click('Preview iOS')
    await page.evaluate(() => {
      window.failLaunch = true
    })
    await click('Run iOS')
    await page.getByText('Cannot start a new agent turn.').waitFor()
    assert.ok(await button('Run iOS').isEnabled())
    await page.evaluate(() => {
      window.failLaunch = false
    })
    await click('Run iOS')
    await source.filter({ hasText: 'Agent · iOS' }).waitFor()
    await click('Preview Web')
    await click('Run web')
    await source.filter({ hasText: 'Agent · Web' }).waitFor()
    const prompts = await page.evaluate(() => window.run.turns.slice(1).map((t) => t.prompt))
    assert.equal(prompts.length, 3)
    assert.match(prompts[0], /^Run the suggested previews for Web and iOS/)
    assert.match(prompts[1], /^Run an iOS preview/)
    assert.match(prompts[2], /^Run a Web preview/)
    assert.ok(prompts.every((p) => p.includes('screenshots')))
  })
})

test('Agent preview actions from another repository use the shared session and target the selected worktree', async () => {
  await withStudio(async (fixture) => {
    const { page, click } = fixture
    await previewRun(fixture, 'Web', 'multi')
    await click('Preview iOS')
    await click('Preview Web')
    await click('Review mobile', page.locator('.coding-repos'))
    await page.locator('.impl-repo').getByText('example/mobile').waitFor()
    const source = page.locator('.impl-source-label')
    await source.filter({ hasText: 'Agent · Web' }).waitFor()
    await click('Compare with design')
    await page.frameLocator('.impl-reference iframe').getByText('Forma', { exact: true }).first().waitFor()
    await click('Preview iOS')
    await page.getByRole('button', { name: 'Open Simulator' }).click()
    await page.locator('select[aria-label="iOS Simulator"]').selectOption('two')
    await click('Capture screenshot')
    await source.filter({ hasText: 'Manual · iOS' }).waitFor()
    await page.locator('.impl-repo').getByText('example/mobile').waitFor()
    await page.mouse.move(2, 2)
    await page.screenshot({ path: 'output/coding-multi-preview.png' })
    await click('Review web', page.locator('.coding-repos'))
    const web = (index) => page.getByRole('button', { name: 'Agent · Web, screenshot ' + index })
    await web(2).waitFor()
    assert.equal(await web(2).getAttribute('aria-pressed'), 'true')
    await click('Capture screenshot')
    await web(3).click()
    await click('Review mobile', page.locator('.coding-repos'))
    await source.filter({ hasText: 'Manual · iOS' }).waitFor()
    await click('Review web', page.locator('.coding-repos'))
    await page.locator('.impl-repo').getByText('example/demo').waitFor()
    assert.equal(await web(3).getAttribute('aria-pressed'), 'true')
    await click('Review mobile', page.locator('.coding-repos'))
    await click('Run iOS')
    await page.getByText('Ran the requested previews.', { exact: true }).waitFor()
    const prompt = await page.evaluate(() => window.run.turns.at(-1).prompt)
    assert.match(prompt, /^Run an iOS preview/)
    assert.match(prompt, /2-mobile/)
  })
})

test('A running coding chat stays in the sidebar while a second chat opens', async () => {
  await withStudio(async ({ page, click }) => {
    await page.evaluate(() => {
      window.jobs = {}
      Object.assign(window.studio, {
        installedAgents: async () => ['Codex'],
        implementationFolder: async () => '/example',
        implementationRepo: async () => ({ sha: 'abc123456', base: 'main', repo: 'example/demo' }),
        implementationReview: async (key) => window.jobs[key] && structuredClone(window.jobs[key]),
        implementationReference: async (key, id, index) => window.jobs[key].frames[index],
        startImplementation: async (job) => {
          const run = {
            ...job,
            references: job.sizes,
            id: job.key,
            phase: 'running',
            repo: 'example/demo',
            branch: 'codex/forma-' + job.key.slice(0, 6),
            base: 'main',
            files: [],
            diff: '',
            images: [],
            turns: [
              {
                prompt: job.prompt,
                started: Date.now() - 35000,
                activity: [
                  ...Array.from({ length: 6 }, (_, i) => ({
                    kind: 'tool',
                    id: 'cmd-' + i,
                    label: 'Shell command',
                    state: i === 1 || i === 4 ? 'error' : 'done',
                    detail: '0.2s',
                  })),
                  { kind: 'tool', id: 'read', label: 'Read file', state: 'done' },
                  {
                    kind: 'tool',
                    id: 'install',
                    label: 'Install dependencies',
                    state: 'done',
                    durationMs: 12000,
                  },
                  { kind: 'tool', id: 'write', label: 'Edit file', state: 'running' },
                ],
                messages: [
                  'I found the existing gallery component. I’ll reuse its navigation and update the layout for smaller screens.',
                ],
              },
            ],
          }
          window.jobs[job.key] = run
          return structuredClone(run)
        },
      })
    })
    await page.getByRole('button', { name: 'Implement in project', exact: true }).click()
    await click('Choose project folder')
    await page
      .getByLabel('Implementation prompt')
      .fill('Rebuild this gallery with the existing components and match the typography in the design.')
    await click('Run agent')
    await page.locator('.sb-coding .spin').waitFor()
    await page.frameLocator('.impl-reference iframe').getByText('Forma', { exact: true }).first().waitFor()
    const activity = page.locator('.cp-chat .cp-feed .cp-activity-summary')
    await activity.getByText('Edit file').waitFor()
    const group = page.locator('.cp-tool-group')
    const summary = group.locator('summary')
    assert.match(await summary.textContent(), /Shell command×6.*2 failed/)
    assert.equal(await group.locator('li:visible').count(), 0)
    await summary.click()
    assert.equal(await group.locator('li:visible').count(), 6)
    assert.equal(await group.locator('li[data-state=error]').count(), 2)
    await summary.click()
    await activity.click()
    assert.equal(await page.locator('.cp-chat .cp-feed').getByText('Read file').isVisible(), false)
    await activity.click()
    await page.locator('.cp-chat .cp-feed').getByText('Read file').waitFor()
    await page.mouse.move(3, 3)
    const stop = page.locator('.cp-actions .cp-send')
    const box = await stop.boundingBox()
    const icon = await stop.locator('svg').boundingBox()
    for (const [pos, size] of [
      ['x', 'width'],
      ['y', 'height'],
    ])
      assert.ok(Math.abs(box[pos] + box[size] / 2 - icon[pos] - icon[size] / 2) < 0.6)
    assert.ok(icon.width <= 13)
    assert.equal(
      await page.locator('.cp-chat').evaluate((el) => getComputedStyle(el).borderBottomRightRadius),
      '20px',
    )
    await page.screenshot({ path: 'output/coding-agent-live.png' })
    await page.locator('.cp-chat header button[title="New chat"]').click()
    await page.getByLabel('Implementation prompt').waitFor()
    assert.equal(await page.locator('.sb-coding').count(), 2)
    await click('Choose project folder')
    await click('Next reference')
    await click('Only this frame')
    const expected = await page.locator('.impl-reference iframe').getAttribute('srcdoc')
    const expectedSize = await page
      .locator('.impl-reference iframe')
      .evaluate((el) => [el.width, el.height])
    await click('Run agent')
    await page.locator('.cp-chat .cp-feed').waitFor()
    assert.ok(
      await page.evaluate(
        ({ expected, expectedSize }) => {
          const job = Object.values(window.jobs)[1]
          return (
            job.frames.length === 1 &&
            job.frames[0] === expected &&
            job.sizes.length === 1 &&
            job.sizes[0].w === Number(expectedSize[0]) &&
            job.sizes[0].h === Number(expectedSize[1])
          )
        },
        { expected, expectedSize },
      ),
    )
    assert.equal(await page.evaluate(() => Object.keys(window.jobs).length), 2)
    await page
      .locator('.sb-coding')
      .and(page.getByRole('treeitem', { name: 'Forma', exact: true }))
      .click()
    await page
      .getByText(
        'Rebuild this gallery with the existing components and match the typography in the design.',
        { exact: true },
      )
      .waitFor()
    await page.setViewportSize({ width: 980, height: 740 })
    await page.locator('.cp-chat .cp-composer').waitFor()
    assert.equal(
      await page.locator('.coding-workspace').evaluate((el) => el.scrollWidth > el.clientWidth),
      false,
    )
    await page.screenshot({ path: 'output/coding-compact.png' })
  })
})

test('Chat images hide the brief, retry the same request and show the result inline', async () => {
  await withStudio(async ({ page, click, reply, saved }) => {
    const prompt = 'Paper boat, soft diffused light, blue and cream watercolor'
    await page.evaluate(() => {
      window.images = []
      window.studio.generateMedia = async (_, request) => {
        window.images.push(request)
        if (window.images.length === 1)
          throw Error('Could not reach Codex. Check your connection and retry.')
      }
      window.studio.readMedia = async () =>
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    })
    await reply({ answer: prompt, media: { kind: 'image', prompt } })
    const panel = page.locator('.cp-chat')
    await panel.getByLabel('Message', { exact: true }).fill('Paint a blue paper boat')
    await click('Send', panel)
    const card = panel.locator('.cp-media-card')
    await card.getByTitle('Retry').waitFor()
    assert.ok(!(await panel.innerText()).includes(prompt))
    assert.equal(await card.getByTitle('Edit image').count(), 0)
    await click('Retry', card)
    await card.getByAltText('Generated image').waitFor()
    await card.getByTitle('Insert image').waitFor()
    assert.ok(!(await panel.innerText()).includes(prompt))
    const calls = await page.evaluate(() => window.images)
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[0], calls[1])
    assert.equal(calls[0].prompt, prompt)
    assert.equal((await saved()).w.media[0].stage, 'ready')
  })
})

test('No project keeps design conversations on this Mac across navigation and reload', async () => {
  await withStudio(async ({ page, click, saved, reply, turns }) => {
    const { state, w } = await saved()
    state.projects[0].path = '/private/linked'
    state.projects[0].name = 'Linked studio'
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    const sidebar = page.locator('#sidebar')
    await click('New design', sidebar)
    const form = page.getByRole('dialog', { name: 'New design' })
    const idea = form.getByLabel('Design idea')
    await idea.fill('Help me think about a poster')
    const pixel = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    await form.getByLabel('Choose files').setInputFiles({
      name: 'my-poster.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pixel, 'base64'),
    })
    await form.getByTitle('Remove · my-poster.png').waitFor()
    await click('Choose a folder', form)
    await click('No project', form)
    await form.getByTitle('Choose a folder').getByText('No project').waitFor()
    assert.equal(await idea.inputValue(), 'Help me think about a poster')
    await reply({ answer: 'What should the poster say?', title: 'Poster ideas' })
    await idea.press('Enter')
    await page.getByText('What should the poster say?', { exact: true }).waitFor()
    const stored = await saved()
    assert.equal(stored.w.unfiled, true)
    assert.notEqual(stored.w.id, w.id)
    assert.equal(stored.state.projects.find((p) => p.workspaces.includes(stored.w)).path, '')
    assert.equal((await turns())[0].payload.linkedProject, undefined)
    assert.equal((await turns())[0].payload.folderContext, undefined)
    assert.ok((await turns())[0].payload.assets.some((a) => a.name === 'my-poster.png'))
    await page.reload()
    await page.getByText('What should the poster say?', { exact: true }).waitFor()
    assert.equal(await sidebar.getByTitle('New conversation without a project').count(), 0)
    await click('New design', sidebar)
    await form.getByTitle('Choose a folder').getByText('No project').waitFor()
    await idea.fill('A different idea')
    await reply({ answer: 'What format would you like?' })
    await idea.press('Enter')
    await page.getByText('What format would you like?', { exact: true }).waitFor()
    const next = await saved()
    assert.equal(next.w.id, stored.w.id)
    assert.notEqual(next.c.id, stored.c.id)
    assert.ok(!(await turns()).at(-1).payload.assets.some((a) => a.name === 'my-poster.png'))
    await sidebar.screenshot({ path: 'output/no-project.png', animations: 'disabled' })
    assert.doesNotMatch(
      JSON.stringify((await turns())[0].payload.conversation),
      /What should the poster say/,
    )
    await sidebar.locator('[data-chat="' + stored.c.id + '"]').click()
    await page.getByText('What should the poster say?', { exact: true }).waitFor()
    await reply({
      answer: 'Here is the poster.',
      create: {
        kind: 'poster',
        name: 'Evening show',
        frames: [
          { name: 'Poster', w: 600, h: 800, html: '<html><body><h1>Evening show</h1></body></html>' },
        ],
      },
    })
    const message = page.getByLabel('Message', { exact: true })
    await message.fill('Create a poster for an evening show')
    await message.press('Enter')
    await page.locator('.board iframe').first().waitFor()
    const result = await saved()
    assert.equal(result.d.name, 'Evening show')
    assert.equal(result.c.id, stored.c.id)
    assert.ok((await turns()).at(-1).payload.assets.some((a) => a.name === 'my-poster.png'))
    assert.equal(result.w.unfiled, true)
    await sidebar.locator('[data-chat="' + next.c.id + '"]').click()
    await reply({ answer: 'We can brainstorm.' })
    await message.fill('What are my options?')
    await message.press('Enter')
    await page.getByText('We can brainstorm.').waitFor()
    assert.deepEqual((await turns()).at(-1).payload.designs, [])
  })
})
