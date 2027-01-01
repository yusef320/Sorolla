import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'
import { firstReply, tokens } from './fixtures/ember-system.mjs'

// Run the actual editor in headless Chrome with synthetic data. No CLI, user
// library or external connection is available.
test('Design system library and folder workflows', async (t) => {
  await withStudio(async ({ page, click, shot, saved, reply, turns }) => {
    const sidebar = page.locator('#sidebar')
    const library = page.getByRole('dialog', { name: 'Design systems', exact: true })
    const editor = page.getByRole('dialog', { name: 'Design system', exact: true })
    const dialog = page.locator('.modal[role="dialog"]').last()
    const field = (name) => dialog.getByLabel(name, { exact: true })
    const message = editor.locator('.sw-composer textarea')
    const card = (name) =>
      library.locator('article').filter({ has: page.getByTitle(name, { exact: true }) })
    const menu = async (name, item) => {
      await click(name + ' options', card(name))
      await card(name).getByRole('button', { name: item, exact: true }).click()
    }
    const byHand = async (name, accent) => {
      await editor.getByRole('button', { name: 'Set up by hand' }).click()
      await editor.getByLabel('System name').fill(name)
      if (!accent) return
      await editor.getByLabel('accent value', { exact: true }).fill(accent)
      await editor.getByLabel('accent value', { exact: true }).press('Enter')
    }
    const state = async () => (await saved()).state
    const folder = async (name) =>
      (await state()).projects.flatMap((p) => p.workspaces).find((w) => w.name === name)
    const stored = async (name) => (await state()).systems.find((s) => s.brand.name === name)
    const openSettings = async (name) => {
      await sidebar
        .locator('.sb-heading')
        .filter({ has: page.getByText(name, { exact: true }) })
        .click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Folder settings' }).click()
      await field('Folder name').waitFor()
    }
    const original = (await folder('Studio')).data.designs

    await t.test('a library system is independent of every folder and design', async () => {
      await click('Design systems', sidebar)
      await library.waitFor()
      await library.getByRole('button', { name: 'Preview template Riviera' }).click()
      await click('Customize template')
      assert.equal(await editor.getByLabel('System name').inputValue(), 'Riviera')
      await click('Back to library', editor)
      await library.waitFor()
      assert.equal(await stored('Riviera'), undefined)
      await click('Create design system', library)
      await byHand('Nocturne', '#9B4133')
      assert.equal(await editor.getByTitle('Apply to design').count(), 0)
      await click('Save system', editor)
      await card('Nocturne').waitFor()
      await card('Nocturne').getByRole('button', { name: 'Preview Nocturne' }).click()
      const swatch = page.getByRole('button', { name: 'Copy accent color, #9B4133' }).locator('i')
      assert.ok((await swatch.boundingBox()).width > 30)
      await page.keyboard.press('Escape')
      await library.waitFor()
      assert.equal((await stored('Nocturne')).brand.accent, '#9B4133')
      assert.equal((await folder('Studio')).data.brand, undefined)
      assert.deepEqual((await folder('Studio')).data.designs, original)
    })

    await t.test('existing designs and code share only style values, once attached', async () => {
      await page.evaluate(() => {
        window.studio.extract = async () => ({
          source: 'Private repo',
          files: 2,
          spacing: [6],
          radii: [10],
          fonts: ['Georgia'],
          colors: [
            { name: 'primary', value: '#32843B', count: 6 },
            { name: 'text', value: '#151E29', count: 5 },
          ],
        })
      })
      await click('Create design system', library)
      await editor.getByRole('button', { name: 'Existing designs' }).click()
      const source = page.getByRole('dialog', { name: 'Use existing designs' })
      await source.getByLabel('Folder', { exact: true }).selectOption({ label: 'Studio' })
      assert.ok(await source.getByRole('radio', { name: 'Forma', exact: true }).isChecked())
      await source.getByText('6 frames sampled').waitFor()
      await click('Add to chat', source)
      await editor.getByText('Studio / Forma', { exact: true }).waitFor()
      await editor.getByRole('button', { name: 'Code folder' }).click()
      await editor.getByText('Private repo', { exact: true }).waitFor()
      assert.equal((await turns()).length, 0)
      await shot('system-sources')
      await reply({ answer: 'Who will be using it?' })
      await message.fill('Match these references.')
      await click('Send', editor)
      await editor.getByText('Who will be using it?').waitFor()
      const { payload, images } = (await turns()).at(-1)
      assert.equal(images, 0)
      assert.equal(payload.folderStyles.frames, 6)
      assert.equal(payload.codeStyles.colors[0].value, '#32843B')
      assert.doesNotMatch(JSON.stringify(payload), /private|forma|oltrarno|asset|speaker|<html|studio/i)
      // A question changes nothing. The next answer builds the system.
      assert.equal(await editor.getByLabel('System name').count(), 0)
      await reply({ ...firstReply, name: 'Atelier' })
      await message.fill('Students. Build it.')
      await click('Send', editor)
      await editor.getByLabel('System name').waitFor()
      const next = (await turns()).at(-1).payload
      assert.equal(next.conversation.length, 3)
      assert.equal(next.codeStyles, undefined)
      await click('Save system', editor)
      await card('Atelier').waitFor()
      assert.deepEqual((await folder('Studio')).data.designs, original)
    })

    await t.test('a repository name is never filled in as the system name', async () => {
      await click('Create design system', library)
      await editor.getByRole('button', { name: 'Code folder' }).click()
      await editor.getByText('Private repo', { exact: true }).waitFor()
      await editor.getByRole('button', { name: 'Set up by hand' }).click()
      assert.equal(await editor.getByLabel('System name').inputValue(), 'Untitled system')
      assert.equal(await editor.getByLabel('accent value', { exact: true }).inputValue(), '#32843B')
      await reply({ answer: 'Noted.' })
      await message.fill('Keep it simple')
      await click('Send', editor)
      await editor.getByText('Noted.', { exact: true }).waitFor()
      assert.doesNotMatch(JSON.stringify((await turns()).at(-1).payload), /private|repo/i)
      await click('Close', editor)
      await click('Close without saving')
    })

    await t.test('images reach the model, and a supplied logo is placed as it is', async () => {
      await click('Edit system', card('Atelier'))
      const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 40
        canvas.getContext('2d').fillRect(8, 8, 24, 24)
        return canvas.toDataURL('image/png').split(',')[1]
      })
      await editor.getByLabel('Choose attachments').setInputFiles({
        name: 'our logo.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
      })
      await editor.getByText('our logo.png').waitFor()
      // The identifier only exists once the request is sent, so use the name.
      await reply({ answer: 'Added your logo.', place: { 'assets/Logos/mark.png': 'our logo.png' } })
      await message.fill('Add our logo')
      await click('Send', editor)
      await editor.getByText('Added your logo.').waitFor()
      const turn = (await turns()).at(-1)
      assert.equal(turn.images, 1)
      assert.equal(turn.payload.attachments[0].name, 'our logo.png')
      await click('Save system', editor)
      await library.waitFor()
      assert.equal(
        (await stored('Atelier')).brand.kit.files['assets/Logos/mark.png'],
        'data:image/png;base64,' + png,
      )
      await click('Close', library)
    })

    await t.test('assign a system, and create a folder with another', async () => {
      await openSettings('Studio')
      await field('Design system').selectOption({ label: 'Nocturne' })
      await click('Save folder')
      assert.equal((await folder('Studio')).data.brand.name, 'Nocturne')
      await click('Design systems', sidebar)
      await menu('Atelier', 'New folder with system')
      await field('Name').fill('Campaign')
      assert.equal(await field('Design system').inputValue(), (await stored('Atelier')).id)
      await dialog.locator('button[type=submit]').click()
      await sidebar.getByText('Campaign', { exact: true }).first().waitFor()
      assert.equal((await folder('Campaign')).data.brand.name, 'Atelier')
      // A new folder starts on the prompt. Its first design follows the system.
      await click('Blank canvas')
      await page.locator('.board').first().waitFor()
      const { data } = await folder('Campaign')
      assert.equal(data.designs.length, 1)
      assert.equal(data.designs[0].useSystem, true)
      assert.match(data.designs[0].frames[0].html, /data-sorolla-brand/)
      assert.match(data.designs[0].frames[0].html, /--ember: ?#B8400E/i)
      assert.deepEqual((await folder('Studio')).data.designs, original)
    })

    await t.test('chat about a design receives the tokens and matching components', async () => {
      await reply({ answer: 'Noted.' })
      const composer = page.getByLabel('Message', { exact: true })
      await composer.fill('Where should the button go?')
      await composer.press('Enter')
      await page.getByText('Noted.', { exact: true }).waitFor()
      const { payload } = (await turns()).at(-1)
      const context = JSON.stringify(payload)
      assert.match(context, /--ember: #B8400E/)
      assert.match(context, /em-btn/)
    })

    await t.test('folder edit, copy and move keep independent values', async () => {
      await openSettings('Campaign')
      await click('Edit folder system')
      await editor.getByLabel('System name').fill('Campaign light')
      await editor.getByLabel('ember value', { exact: true }).fill('#A54213')
      await editor.getByLabel('ember value', { exact: true }).press('Enter')
      await click('Save system', editor)
      assert.equal((await folder('Campaign')).data.brand.accent, '#A54213')
      assert.equal((await stored('Atelier')).brand.accent, '#B8400E')
      await openSettings('Campaign')
      await click('Copy to folder', dialog)
      await field('Folder').selectOption({ label: 'Studio' })
      await click('Copy system')
      assert.equal((await folder('Studio')).data.brand.name, 'Campaign light')
      await openSettings('Studio')
      await click('Edit folder system')
      await editor.getByLabel('System name').fill('Campaign print')
      await click('Save system', editor)
      assert.equal((await folder('Campaign')).data.brand.name, 'Campaign light')
      await openSettings('Studio')
      await click('Move to folder', dialog)
      await field('Folder').selectOption({ label: 'Campaign' })
      await click('Move system')
      assert.equal((await folder('Studio')).data.brand, undefined)
      assert.equal((await folder('Campaign')).data.brand.name, 'Campaign print')
      assert.deepEqual((await folder('Studio')).data.designs, original)
    })

    await t.test('use, duplicate and delete leave folder copies intact after a restart', async () => {
      await click('Design systems', sidebar)
      await menu('Nocturne', 'Use in folder')
      await field('Folder').selectOption({ label: 'Studio' })
      await click('Use system')
      await click('Design systems', sidebar)
      await menu('Nocturne', 'Duplicate')
      await menu('Nocturne', 'Delete')
      await click('Delete system')
      await card('Nocturne copy').waitFor()
      assert.equal(await stored('Nocturne'), undefined)
      const before = await state()
      await page.reload()
      await page.locator('.board').first().waitFor()
      assert.deepEqual((await state()).systems, before.systems)
      assert.equal((await folder('Studio')).data.brand.name, 'Nocturne')
    })

    await t.test('create a system during new folder setup', async () => {
      await click('Add folder', sidebar)
      await page.getByRole('menuitem', { name: 'New folder', exact: true }).click()
      await field('Name').fill('Archive')
      await field('Design system').selectOption({ value: 'new' })
      await dialog.locator('button[type=submit]').click()
      await byHand('Archive palette')
      await click('Save system', editor)
      assert.equal((await folder('Archive')).data.brand.name, 'Archive palette')
      assert.ok(await stored('Archive palette'))
      assert.equal((await folder('Studio')).data.brand.name, 'Nocturne')
    })

    await t.test('stopping, failing and closing never change saved work', async () => {
      const before = await state()
      await click('Design systems', sidebar)
      await click('Create design system', library)
      await page.evaluate(() => {
        window.studio.stop = async () => window.studio.fixture.resume?.()
        window.studio.fixture.pause = true
      })
      await reply(firstReply)
      await message.fill('Wait for me')
      await click('Send', editor)
      await shot('system-waiting')
      await click('Save when ready', editor)
      await editor.getByTitle('Cancel queued save').waitFor()
      await click('Stop', editor)
      assert.equal(await message.inputValue(), 'Wait for me')
      assert.equal(await editor.getByLabel('System name').count(), 0)
      const ask = await page.evaluateHandle(() => window.studio.ask)
      await page.evaluate(() => {
        window.studio.ask = async () => {
          throw Error('Connection interrupted')
        }
      })
      await click('Send', editor)
      await editor.getByRole('alert').filter({ hasText: 'Connection interrupted' }).waitFor()
      assert.equal(await message.inputValue(), 'Wait for me')
      await page.evaluate((ask) => (window.studio.ask = ask), ask)
      await reply(firstReply)
      await click('Try again', editor)
      await editor.getByLabel('System name').waitFor()
      assert.equal(await message.inputValue(), '')
      await click('Close', editor)
      await click('Close without saving')
      await library.waitFor()
      assert.deepEqual((await state()).systems, before.systems)
      assert.deepEqual((await state()).projects, before.projects)
    })

    await t.test('save when ready stores the completed system once', async () => {
      await click('Create design system', library)
      await page.evaluate(() => {
        window.studio.fixture.pause = true
      })
      await reply({ ...firstReply, name: 'Seaside' })
      await message.fill('Build the coastal design system')
      await click('Send', editor)
      await click('Save when ready', editor)
      await click('Cancel queued save', editor)
      await message.press('Meta+s')
      await editor.getByTitle('Cancel queued save').waitFor()
      await page.evaluate(() => window.studio.fixture.resume())
      await card('Seaside').waitFor()
      assert.equal((await state()).systems.filter((s) => s.brand.name === 'Seaside').length, 1)
    })
  })
})

test('utility-only code folders can generate a system without an existing palette', async () => {
  await withStudio(async ({ page, click, reply, turns }) => {
    await page.evaluate(() => {
      window.studio.extract = async () => ({
        source: 'Local project',
        files: 4,
        colors: [],
        fonts: [],
        radii: [],
        spacing: [],
        patterns: [{ role: 'button', count: 3, styles: ['px-4', 'bg-indigo-600', 'rounded-lg'] }],
      })
    })
    await click('Design systems', page.locator('#sidebar'))
    await click('Create design system')
    const editor = page.getByRole('dialog', { name: 'Design system', exact: true })
    await editor.getByRole('button', { name: 'Code folder' }).click()
    await editor.getByText('4 files scanned').waitFor()
    assert.equal((await turns()).length, 0)
    await reply(firstReply)
    await click('Send', editor)
    await editor.getByLabel('System name').waitFor()
    const [{ payload }] = await turns()
    assert.deepEqual(payload.codeStyles.patterns[0].styles, ['px-4', 'bg-indigo-600', 'rounded-lg'])
    assert.doesNotMatch(JSON.stringify(payload), /Local project/)
  })
})

test('Pick a design, preview its styles locally and edit without sending a message', async () => {
  await withStudio(async ({ page, click, saved, turns, shot }) => {
    const { state, w, d } = await saved()
    const second = structuredClone(d)
    second.id = 'second-design'
    second.name = 'Marina'
    second.frames = [
      {
        ...second.frames[0],
        id: 'blue',
        html: '<body style="--accent:#175E9F;background:#edf5ff;font-family:Georgia"><h1>Marina</h1></body>',
      },
    ]
    w.data.designs.push(second)
    const empty = structuredClone(w)
    empty.id = 'empty-folder'
    empty.name = 'Empty'
    empty.data.designs = [
      {
        ...second,
        id: 'blank',
        name: 'Untitled',
        kind: 'free',
        updatedAt: undefined,
        frames: [{ ...second.frames[0], html: '<body></body>', pins: [] }],
      },
    ]
    empty.active = 'blank'
    empty.chats = [{ ...w.chats[0], id: 'blank-chat', designId: 'blank' }]
    empty.thread = 'blank-chat'
    state.projects[0].workspaces.push(empty)
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    await click('Design systems', page.locator('#sidebar'))
    await click('Create design system', page.getByRole('dialog', { name: 'Design systems', exact: true }))
    const editor = page.locator('.sw-file')
    const message = editor.locator('.sw-composer textarea')
    const source = page.getByRole('dialog', { name: 'Use existing designs' })
    const open = () => editor.getByRole('button', { name: 'Existing designs', exact: true }).click()
    await message.fill('Keep the spacing')
    await open()
    await source.getByText('7 frames sampled').waitFor()
    assert.ok(await editor.locator('.sw-start').isVisible())
    await page.keyboard.press('Escape')
    await source.waitFor({ state: 'hidden' })
    assert.equal(await message.inputValue(), 'Keep the spacing')
    await open()
    await source.getByLabel('Folder', { exact: true }).selectOption({ label: 'Empty' })
    await source.getByText('No designs to sample').waitFor()
    assert.ok(await source.getByTitle('Set up by hand').isEnabled())
    assert.equal(await source.getByTitle('Add to chat').count(), 0)
    await source.getByLabel('Folder', { exact: true }).selectOption({ label: 'Studio' })
    await source.getByText('Marina', { exact: true }).click()
    await source.getByText('1 frame sampled').waitFor()
    assert.ok(await source.getByRole('radio', { name: 'Marina' }).isChecked())
    assert.ok(await source.getByTitle('#175E9F').isVisible())
    await shot('design-source', source)
    await click('Edit styles', source)
    const accent = editor.getByLabel('accent value', { exact: true })
    await accent.waitFor()
    assert.equal(await accent.inputValue(), '#175E9F')
    assert.equal(await message.inputValue(), 'Keep the spacing')
    assert.equal((await turns()).length, 0)
    assert.equal(await editor.getByLabel('System name').inputValue(), 'Untitled system')
    assert.equal((await saved()).w.data.brand, undefined)
    await click('Undo', editor)
    await editor.locator('.sw-start').waitFor()
  })
})

test('Manual editing keeps invalid colors in view and saves the focused field with the shortcut', async () => {
  await withStudio(async ({ page, click, saved, shot }) => {
    const library = page.getByRole('dialog', { name: 'Design systems', exact: true })
    await click('Design systems', page.locator('#sidebar'))
    await click('Create design system', library)
    const editor = page.locator('.sw-file')
    await editor.getByRole('button', { name: 'Set up by hand' }).click()
    const name = editor.getByLabel('System name')
    await name.waitFor()
    assert.ok(await name.evaluate((el) => el.selectionStart === 0 && el.selectionEnd === el.value.length))
    await name.fill('Wrong name')
    await name.press('Escape')
    assert.equal(await name.inputValue(), 'Untitled system')
    await name.fill('Marina')
    const value = editor.getByLabel('accent value', { exact: true })
    await value.fill('not a color')
    await click('Save system', editor)
    await editor.locator('.sd-error').filter({ hasText: /hex/ }).waitFor()
    assert.ok(await value.evaluate((el) => document.activeElement === el))
    await value.press('Escape')
    await value.fill('#175E9F')
    await value.press('Enter')
    await shot('design-system-edit', editor.locator('.sd'))
    await value.fill('#171E3C')
    await value.press('Meta+s')
    await library.waitFor()
    assert.equal(
      (await saved()).state.systems.find((s) => s.brand.name === 'Marina').brand.accent,
      '#171E3C',
    )
  })
})

test('Design systems opens beside the sidebar and returns to the current chat or new design draft', async () => {
  await withStudio(async ({ page, click, shot, saved }) => {
    const sidebar = page.locator('#sidebar')
    const library = page.getByRole('dialog', { name: 'Design systems', exact: true })
    const nav = page.getByRole('group', { name: 'Navigation' })
    const chat = page.locator('.cp-chat')
    const message = chat.getByLabel('Message', { exact: true })
    const current = await saved()
    await message.fill('Continue refining the palette')
    await click('Design systems', sidebar)
    await library.waitFor()
    assert.equal(
      await sidebar.getByTitle('Design systems', { exact: true }).getAttribute('aria-current'),
      'page',
    )
    assert.equal(await chat.isVisible(), false)
    assert.equal(await page.locator('.veil').count(), 0)
    const panel = await library.boundingBox()
    assert.equal(panel.y, 0)
    assert.equal(panel.height, page.viewportSize().height)
    assert.equal(panel.x + panel.width, page.viewportSize().width)
    assert.ok(panel.x > 0)
    const covers = library.locator('.sl-templates .sl-open')
    assert.equal(await covers.count(), 10)
    for (const cover of await covers.all()) {
      await cover.scrollIntoViewIfNeeded()
      const frame = cover.locator('iframe')
      await frame.waitFor()
      assert.ok(
        await cover.evaluate((el) => {
          const art = el.querySelector('iframe').getBoundingClientRect()
          return art.width >= el.clientWidth - 1 && art.height >= el.clientHeight - 1
        }),
        'Template covers fill their cards at the gallery size',
      )
    }
    await shot('design-systems-gallery')
    // Ten covers are taller than the window. Show them all in one picture.
    const size = page.viewportSize()
    await page.setViewportSize({ width: size.width, height: 1700 })
    await shot('template-lineup', library.locator('.sl-templates'))
    await page.setViewportSize(size)
    await library.getByRole('button', { name: 'Preview template Orbit' }).click()
    await page.getByRole('dialog', { name: 'System preview' }).waitFor()
    await page.keyboard.press('Escape')
    await library.waitFor()
    await click('Create design system', library)
    const prompt = page.locator('.sw-composer textarea')
    await prompt.fill('Try a warmer palette')
    await click('Back', nav)
    await page.getByRole('dialog', { name: 'Discard this draft?' }).waitFor()
    await click('Keep working')
    assert.equal(await prompt.inputValue(), 'Try a warmer palette')
    await prompt.fill('')
    await click('Back', nav)
    await library.waitFor()
    await click('Back', nav)
    await message.waitFor()
    assert.equal(await message.inputValue(), 'Continue refining the palette')
    assert.equal((await saved()).c.id, current.c.id)
    await click('New design', sidebar)
    const idea = page.locator('.nd-root').getByLabel('Design idea')
    await idea.fill('Coastal palette for the spring collection')
    await click('Design systems', sidebar)
    await library.waitFor()
    assert.equal(await idea.isVisible(), false)
    await click('Toggle sidebar', nav)
    await sidebar.waitFor({ state: 'hidden' })
    assert.equal((await library.boundingBox()).x, 0)
    await click('Toggle sidebar', nav)
    await sidebar.waitFor()
    await click('Close', library)
    await idea.waitFor()
    assert.equal(await idea.inputValue(), 'Coastal palette for the spring collection')
    await click('Design systems', sidebar)
    await sidebar.getByText('Forma', { exact: true }).first().click()
    await library.waitFor({ state: 'hidden' })
    await message.waitFor()
    assert.equal(await message.inputValue(), 'Continue refining the palette')
  })
})

test('Preview wraps colors, copies the active value and displays themed components and local assets', async () => {
  await withStudio(async ({ page, saved, click, shot, turns }) => {
    const { state } = await saved()
    const files = {
      ...firstReply.files,
      'tokens.json': JSON.stringify(tokens),
      'assets/Icons/bean.svg':
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 42"><ellipse cx="21" cy="21" rx="14" ry="19" fill="#B8400E"/></svg>',
    }
    const brand = {
      name: 'Ember',
      background: '#FBF6EF',
      foreground: '#2B1D16',
      accent: '#B8400E',
      font: 'Avenir Next',
      heading: 'Georgia',
      spacing: 8,
      radius: 12,
      follow: true,
      kit: { items: [], files },
    }
    state.systems = [{ id: 'ember', brand }]
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
    await page.reload()
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (value) => (window.copied = value) },
      }),
    )
    await click('Design systems', page.locator('#sidebar'))
    const library = page.getByRole('dialog', { name: 'Design systems', exact: true })
    await library.getByRole('button', { name: 'Preview Ember' }).click()
    const panel = page.getByRole('dialog', { name: 'System preview' })
    await panel.waitFor()
    const palette = panel.getByRole('region', { name: 'Colors' })
    assert.equal(await palette.getByRole('button').count(), 9)
    for (const width of [1220, 980, 810]) {
      await page.setViewportSize({ width, height: 790 })
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
      assert.ok(
        await palette
          .locator('i')
          .evaluateAll((nodes) =>
            nodes.every(
              (el) =>
                el.offsetWidth >= 70 &&
                el.getBoundingClientRect().right <= el.closest('section').getBoundingClientRect().right + 1,
            ),
          ),
      )
    }
    await page.setViewportSize({ width: 1220, height: 840 })
    const part = panel.getByTitle('Button preview').contentFrame()
    await part.getByText('Add to basket').waitFor()
    await panel.getByLabel('Preview theme').selectOption('dark')
    await panel.getByRole('button', { name: 'Copy ember color, #FF9A62' }).click()
    assert.equal(await page.evaluate(() => window.copied), '#FF9A62')
    assert.equal(await part.locator('html').getAttribute('data-theme'), 'dark')
    // Components load as the gallery approaches the viewport.
    await panel.getByRole('region', { name: 'Components' }).scrollIntoViewIfNeeded()
    await panel.getByTitle('ProductCard preview').contentFrame().getByText('Marina blend').waitFor()
    assert.equal(await panel.locator('.sl-component iframe').count(), 3)
    assert.equal(await panel.getByTitle('Button preview').getAttribute('sandbox'), 'allow-same-origin')
    const button = panel.getByTitle('Button preview')
    const before = (await button.boundingBox()).width
    await click('Expand Button', panel)
    await page.waitForFunction(
      (width) => document.querySelector('[title="Button preview"]').getBoundingClientRect().width > width,
      before,
    )
    await click('Shrink Button', panel)
    await panel.getByRole('button', { name: 'Type scale' }).click()
    await panel.getByRole('textbox', { name: 'Type sample' }).fill('Morning light')
    assert.ok((await panel.getByText('Morning light', { exact: true }).count()) > 1)
    await panel.getByRole('button', { name: 'Type scale' }).click()
    await panel.getByText('bean.svg').scrollIntoViewIfNeeded()
    await page.waitForFunction(() => document.querySelector('.sl-assets img').naturalWidth > 0)
    await shot('preview-components', panel)
    await click('Back to library', panel)
    await library.waitFor()
    assert.equal((await turns()).length, 0)
    assert.equal((await saved()).state.systems[0].brand.kit.files['tokens.json'], files['tokens.json'])
  })
})

test('A template can be used in a folder without opening the editor', async () => {
  await withStudio(async ({ page, click, saved }) => {
    await click('Design systems', page.locator('#sidebar'))
    const dialog = page.getByRole('dialog', { name: 'Use in folder' })
    await click('Use Ledger in a folder')
    await click('Back', dialog)
    assert.equal((await saved()).state.systems?.length ?? 0, 0)
    await click('Use Ledger in a folder')
    await click('Use system', dialog)
    await dialog.waitFor({ state: 'hidden' })
    const { state, w } = await saved()
    assert.equal(w.data.brand.name, 'Ledger')
    assert.equal(w.data.brand.purpose, undefined)
    assert.equal(state.systems.length, 1)
    const files = w.data.brand.kit.files
    for (const name of ['Cover', 'Landing', 'Dashboard', 'Table', 'Pricing', 'Settings', 'Button'])
      assert.ok(files['components/' + name + '/preview.html'], name)
    assert.ok(files['assets/Icons/wallet.svg'])
    assert.equal(JSON.parse(files['tokens.json']).color.themes.length, 2)
  })
})

test('Starter previews show interactive examples without editing the system', async () => {
  await withStudio(async ({ page, click, shot, saved }) => {
    await page.setViewportSize({ width: 1182, height: 860 })
    await click('Design systems', page.locator('#sidebar'))
    await page.getByRole('button', { name: 'Preview template Grove', exact: true }).press('Space')
    const panel = page.getByRole('dialog', { name: 'System preview' })
    // Components load as the gallery approaches the viewport.
    await panel.getByRole('region', { name: 'Components' }).scrollIntoViewIfNeeded()
    await panel.getByTitle('Landing preview').contentFrame().locator('.ds-page').waitFor()
    await panel.evaluate((el) => el.scrollTo(0, 0))
    await panel.getByText('Examples using these styles').waitFor()
    await shot('preview-template', panel)
    const collection = panel.locator('.sl-collection')
    await collection.scrollIntoViewIfNeeded()
    await collection.locator('img').evaluateAll((images) => Promise.all(images.map((img) => img.decode())))
    const bookmark = collection.getByRole('button', { name: 'Bookmark The terrace' })
    await bookmark.click()
    await panel.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await shot('preview-examples', panel)
    await collection.getByRole('button', { name: 'List view' }).click()
    assert.equal(await bookmark.getAttribute('aria-pressed'), 'true')
    assert.equal(
      await collection.getByRole('button', { name: 'List view' }).getAttribute('aria-pressed'),
      'true',
    )
    assert.ok(
      await collection
        .locator('img')
        .evaluateAll(
          ([first, second]) => first.getBoundingClientRect().bottom <= second.getBoundingClientRect().top,
        ),
    )
    const search = collection.getByRole('searchbox', { name: 'Search paintings' })
    const filter = collection.getByRole('button', { name: /^Saved / })
    const reset = collection.getByRole('button', { name: 'Show all paintings' })
    const images = collection.locator('img')
    await filter.click()
    assert.equal(await images.count(), 1)
    assert.equal(await bookmark.getAttribute('aria-pressed'), 'true')
    await search.fill('walk')
    await collection.getByText('No matching paintings').waitFor()
    assert.equal(await images.count(), 0)
    await search.press('Escape')
    assert.equal(await search.inputValue(), '')
    assert.equal(await images.count(), 1)
    await bookmark.press('Space')
    await collection.getByText('No saved paintings yet').waitFor()
    assert.ok(await filter.evaluate((button) => button === document.activeElement))
    await reset.click()
    assert.ok(await search.evaluate((input) => input === document.activeElement))
    assert.equal(await filter.getAttribute('aria-pressed'), 'false')
    assert.equal(await bookmark.getAttribute('aria-pressed'), 'false')
    await search.fill('  WALK ')
    assert.equal(await images.count(), 1)
    await collection.getByText('Beach walk').waitFor()
    await search.fill('missing')
    await reset.click()
    assert.equal(await search.inputValue(), '')
    assert.equal(await images.count(), 3)

    await page.setViewportSize({ width: 640, height: 830 })
    await collection.getByRole('button', { name: 'Grid view' }).click()
    assert.ok(await collection.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shot('preview-examples-narrow', collection)
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    assert.equal((await saved()).state.systems?.length ?? 0, 0)
  })
})

test('A folder brief shares style counts, previews the system and supports undo before saving', async () => {
  await withStudio(async ({ page, click, reply, turns, saved }) => {
    const start = await saved()
    await click('Design menu')
    await click('Design system', page.locator('.design-popover'))
    const dialog = page.getByRole('dialog', { name: 'Design system' })
    const accent = dialog.getByLabel('accent value', { exact: true })
    const ask = async (text) => {
      await reply({
        answer: 'A sea-blue accent for the display face.',
        name: 'Tide',
        tokens: {
          color: {
            tokens: [
              { name: 'background', value: '#FFFAF3' },
              { name: 'foreground', value: '#151927' },
              { name: 'accent', value: '#195BD0' },
            ],
          },
          type: { families: { heading: 'Georgia, serif', body: '"Helvetica Neue", sans-serif' } },
          radius: { tokens: [{ name: 'radius', value: '8px' }] },
          spacing: { tokens: [{ name: 'space', value: '10px' }] },
        },
      })
      await dialog.locator('.sw-composer textarea').fill(text)
      await click('Send', dialog)
      await accent.waitFor()
      assert.equal(await accent.inputValue(), '#195BD0')
    }
    const request = 'Try an ocean blue palette and a classic serif.'
    await ask(request)
    assert.deepEqual((await saved()).w.data, start.w.data)
    const [first] = await turns()
    const { folderStyles, ...brief } = first.payload
    assert.deepEqual(brief, {
      purpose: 'design-system',
      conversation: [{ role: 'user', text: request }],
      attachments: [],
    })
    assert.equal(folderStyles.frames, start.d.frames.length)
    assert.doesNotMatch(JSON.stringify(folderStyles), /Forma|<html|data-s=/i)
    assert.equal(first.provider, start.c.provider)
    assert.equal(first.images, 0)
    await click('Undo this change', dialog)
    await accent.waitFor({ state: 'detached' })
    await ask('Bring back the blue palette.')
    await click('Save system', dialog)
    const { w, d, c } = await saved()
    assert.equal(w.data.brand.name, 'Tide')
    assert.equal(w.data.brand.heading, 'Georgia')
    assert.equal(w.data.brand.accent, '#195BD0')
    assert.deepEqual(d, start.d)
    assert.deepEqual(c.messages, [])
    assert.equal((await turns())[1].payload.conversation.length, 3)
  })
})
