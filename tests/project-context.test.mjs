import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'
import { firstReply } from './fixtures/ember-system.mjs'

test('Open project, extract a reviewed system and inherit it in a new folder', async () => {
  await withStudio(
    async ({ page, click, saved, reply, turns }) => {
      await page.evaluate(() => {
        window.studio.folder = async () => ({ name: 'Private app', path: '/private/app' })
        window.studio.listProjectFiles = async (path) => (path === '/private/app' ? ['src/app.css'] : [])
        window.studio.extract = async (path) => {
          if (path !== '/private/app') throw Error('Wrong project')
          return {
            source: 'Private app',
            files: 3,
            colors: [{ name: 'primary', value: '#452199', count: 3 }],
            spacing: [8],
            radii: [6],
            fonts: ['Georgia'],
          }
        }
      })
      async function menu(name) {
        await click('Add folder', page.locator('#sidebar'))
        await page.getByRole('menuitem', { name, exact: true }).click()
      }
      await menu('Open project')
      await click('Extract design system from project code')
      const editor = page.locator('.sw-frame')
      await editor.getByText('3 files scanned').waitFor()
      assert.equal((await turns()).length, 0)
      await reply({ ...firstReply, name: 'Ember' })
      await click('Send', editor)
      await editor.getByLabel('System name').waitFor()
      const [{ payload }] = await turns()
      assert.equal(payload.codeStyles.colors[0].value, '#452199')
      assert.doesNotMatch(JSON.stringify(payload), /private app|private\/app/i)
      await click('Save system', editor)
      await page.getByTitle('Use Ember styles').waitFor()
      await menu('New folder')
      const choice = page.getByRole('combobox', { name: 'Design system', exact: true })
      assert.equal(await choice.inputValue(), 'project')
      await page.getByLabel('Name', { exact: true }).fill('Campaign')
      await page.getByRole('button', { name: 'Create folder', exact: true }).click()
      await page.getByTitle('Use Ember styles').waitFor()
      const { state, w } = await saved()
      assert.equal(w.name, 'Campaign')
      assert.equal(w.data.brand.name, 'Ember')
      assert.equal(state.projects[0].workspaces[0].data.brand, undefined)
      assert.equal(state.projects[1].workspaces[0].data.brand.name, 'Ember')
      await menu('New folder')
      await choice.selectOption('')
      await page.getByLabel('Name', { exact: true }).fill('Independent')
      await page.getByRole('button', { name: 'Create folder', exact: true }).click()
      const heading = (name) =>
        page.locator('#sidebar .sb-heading').filter({ has: page.getByText(name, { exact: true }) })
      await heading('Independent').click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Edit project system' }).click()
      await editor.getByLabel('System name').fill('Ember updated')
      await click('Save system', editor)
      await editor.waitFor({ state: 'hidden' })
      const updated = (await saved()).state.projects[1]
      assert.equal(updated.workspaces[0].data.brand.name, 'Ember updated')
      assert.equal(updated.workspaces[2].data.brand, undefined)
      await heading('Campaign').hover()
      await click('New design in Campaign')
      await page.getByLabel('Design idea').fill('Make a product page')
      await reply({ answer: 'Which product?' })
      await click('Generate design')
      await page.getByText('Which product?').first().waitFor()
      const brief = (await turns()).at(-1).payload
      assert.equal(brief.designSystem.name, 'Ember updated')
      assert.deepEqual(brief.linkedProject.files, ['src/app.css'])
    },
    { library: '' },
  )
})

test('Draft and editor chats read the active project without attaching files or saving the index', async () => {
  await withStudio(async ({ page, click, saved, reply, turns }) => {
    const sidebar = page.locator('#sidebar')
    const box = page.getByLabel('Message', { exact: true })
    await page.evaluate(() => {
      window.studio.folder = async () => ({ name: 'Sorolla', path: '/private/Sorolla' })
      window.scans = []
      window.reads = []
      window.studio.listProjectFiles = async (path) => {
        const state = JSON.parse(await window.studio.load())
        const active = state.projects.find((p) => p.workspaces.some((w) => w.id === state.current))
        window.scans.push([path, active.path])
        return ['src/app.ts', 'docs/guide.md', 'art/logo.png']
      }
      window.studio.readProjectFiles = async (path, files) => {
        window.reads.push([path, files])
        const canvas = document.createElement('canvas')
        canvas.width = 7
        canvas.height = 9
        const image = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), (b) => b.charCodeAt(0))
        return files.map((path) =>
          path.endsWith('.png')
            ? { path, image }
            : { path, text: 'PROJECT CONTENT ' + path, truncated: false },
        )
      }
    })
    await click('Add folder', sidebar)
    await page.getByRole('menuitem', { name: 'Open project', exact: true }).click()
    await click('New design', sidebar)
    await page.getByLabel('Design idea').fill('What can you see in this folder?')
    await reply({ answer: 'I found the guide and the logo.' })
    await click('Generate design')
    await page.getByText('I found the guide and the logo.').first().waitFor()
    await reply({
      readProject: ['docs/guide.md', '../outside', 'docs/guide.md', '/etc/hosts', 'art/logo.png'],
    })
    await reply({ readProject: ['src/app.ts'] })
    await reply({ answer: 'The guide matches the code.' })
    await box.fill('Compare the brand guide and logo with the implementation')
    await box.press('Enter')
    await page.getByText('The guide matches the code.').first().waitFor()
    const [brief, initial, read, final] = await turns()
    assert.ok(brief.payload.creationBrief && initial.payload.creationBrief)
    assert.equal(brief.payload.linkedProject.name, 'Sorolla')
    assert.deepEqual(brief.payload.linkedProject.folders, ['src', 'docs', 'art'])
    assert.ok(brief.payload.assets.find((asset) => asset.id === 'forma').builtIn)
    assert.deepEqual(brief.payload.linkedProject.files, ['src/app.ts', 'docs/guide.md', 'art/logo.png'])
    assert.deepEqual(initial.payload.linkedProject, brief.payload.linkedProject)
    assert.equal(initial.payload.linkedProject.excerpts, undefined)
    assert.equal(read.payload.linkedProject.excerpts[0].text, 'PROJECT CONTENT docs/guide.md')
    assert.equal(read.images, 1)
    assert.equal(final.images, 1)
    assert.deepEqual(final.payload.linkedProject.images, [
      { path: 'art/logo.png', width: 7, height: 9, preview: true, palette: [] },
    ])
    assert.equal(final.payload.linkedProject.excerpts[1].text, 'PROJECT CONTENT src/app.ts')
    assert.deepEqual(final.payload.conversation, initial.payload.conversation)
    assert.doesNotMatch(JSON.stringify(await turns()), /private\/Sorolla|outside|etc\/hosts|base64/)
    const project = '/private/Sorolla'
    assert.deepEqual(await page.evaluate(() => window.reads), [
      [project, ['docs/guide.md', 'art/logo.png']],
      [project, ['src/app.ts']],
    ])
    assert.equal((await saved()).c.messages.length, 4)
    assert.doesNotMatch(
      JSON.stringify((await saved()).state),
      /PROJECT CONTENT|docs\/guide\.md|art\/logo\.png/,
    )

    await click('New design', sidebar)
    await click('Blank canvas', page.getByRole('dialog', { name: 'New design' }))
    await page.evaluate(() => {
      window.studio.listProjectFiles = async (path) => {
        window.scans.push([path])
        return ['README.md']
      }
    })
    await reply({ answer: 'Here is the latest list.' })
    await box.fill('And files wise?')
    await box.press('Enter')
    await page.getByText('Here is the latest list.').first().waitFor()
    const editor = (await turns()).at(-1).payload
    assert.equal(editor.creationBrief, undefined)
    assert.deepEqual(editor.linkedProject.files, ['README.md'])
    assert.deepEqual(await page.evaluate(() => window.scans), [
      [project, project],
      [project, project],
      [project],
    ])
    await page.evaluate(() => {
      window.studio.listProjectFiles = async () => {
        throw Error('Disconnected /private/Sorolla')
      }
    })
    await reply({ answer: 'The canvas is empty.' })
    await box.fill('What is on this canvas?')
    await box.press('Enter')
    await page.getByText('The canvas is empty.').first().waitFor()
    const disconnected = (await turns()).at(-1).payload
    assert.equal(disconnected.linkedProject, undefined)
    assert.doesNotMatch(JSON.stringify(disconnected), /private\/Sorolla|README\.md|PROJECT CONTENT/)
  })
})

test('Large folders support path searches and continued reads within the prompt limit', async () => {
  await withStudio(async ({ page, click, saved, reply, turns }) => {
    const sidebar = page.locator('#sidebar')
    await page.evaluate(() => {
      window.studio.folder = async () => ({ name: 'Large', path: '/private/Large' })
      window.studio.listProjectFiles = async () => [
        ...Array.from({ length: 4000 }, (_, i) => 'ui/components/button-' + i + '.tsx'),
        'docs/identity.md',
      ]
      const ask = window.studio.ask
      window.sizes = []
      window.studio.ask = (...args) => {
        window.sizes.push(args[2].length)
        return ask(...args)
      }
      window.offsets = []
      window.studio.readProjectFiles = async (_, [path], [offset]) => {
        window.offsets.push(offset)
        return [{ path, text: offset ? 'final' : 'intro', truncated: !offset }]
      }
    })
    await click('Add folder', sidebar)
    await page.getByRole('menuitem', { name: 'Open project', exact: true }).click()
    await click('New design', sidebar)
    await page.getByLabel('Design idea').fill('Read the identity guide')
    await reply({ findProject: 'identity' })
    await reply({ readProject: ['docs/identity.md'] })
    await reply({ readProject: ['docs/identity.md'] })
    await reply({ answer: 'I read the whole guide.' })
    await click('Generate design')
    await page.getByText('I read the whole guide.').first().waitFor()
    const [initial, search, partial, final] = await turns()
    assert.ok(initial.payload.linkedProject.omitted > 0)
    assert.deepEqual(initial.payload.linkedProject.folders, ['ui', 'docs'])
    assert.ok(!initial.payload.linkedProject.files.includes('docs/identity.md'))
    assert.deepEqual(search.payload.linkedProject.files, ['docs/identity.md'])
    assert.ok(partial.payload.linkedProject.excerpts[0].truncated)
    assert.equal(final.payload.linkedProject.excerpts[0].text, 'introfinal')
    assert.deepEqual(await page.evaluate(() => window.offsets), [0, 5])
    assert.ok(await page.evaluate(() => window.sizes.every((n) => n <= 400000)))
    assert.equal((await saved()).c.messages.length, 2)
  })
})

test('A pending read cannot follow the user into a different project', async () => {
  await withStudio(async ({ page, click, reply, turns }) => {
    const sidebar = page.locator('#sidebar')
    await page.evaluate(() => {
      window.studio.folder = async () => ({ name: 'Sorolla', path: '/private/Sorolla' })
      window.studio.listProjectFiles = async () => ['docs/guide.md']
      window.studio.fixture.pause = true
    })
    await click('Add folder', sidebar)
    await page.getByRole('menuitem', { name: 'Open project', exact: true }).click()
    await click('New design', sidebar)
    await page.getByLabel('Design idea').fill('What does the guide say?')
    await reply({ readProject: ['docs/guide.md'] })
    await reply({ answer: 'The guide is unavailable.' })
    await click('Generate design')
    await page.waitForFunction(() => window.studio.fixture.resume)
    await sidebar.getByText('Forma', { exact: true }).first().click()
    await page.locator('.board iframe').first().waitFor()
    await page.evaluate(() => window.studio.fixture.resume())
    await page.waitForFunction(() => window.studio.fixture.requests.length === 2)
    await reply({ answer: 'Here is the slide.' })
    const box = page.getByLabel('Message', { exact: true })
    await box.fill('What is here?')
    await box.press('Enter')
    await page.getByText('Here is the slide.').first().waitFor()
    const [initial, background, local] = await turns()
    assert.deepEqual(initial.payload.linkedProject.files, ['docs/guide.md'])
    assert.equal(background.id, initial.id)
    assert.equal(background.payload.linkedProject, undefined)
    assert.notEqual(local.id, initial.id)
    assert.equal(local.payload.linkedProject, undefined)
    assert.doesNotMatch(JSON.stringify(local), /docs\/guide|Sorolla|guide say/)
  })
})

test('Folder chat scans the linked project, reads requested content and never silently picks another folder', async () => {
  await withStudio(async ({ page, click, saved, reply, turns }) => {
    const sidebar = page.locator('#sidebar')
    const editor = page.locator('.sw-file')
    await page.evaluate(() => {
      window.studio.folder = async () => ({ name: 'Sorolla', path: '/private/Sorolla' })
      window.scans = []
      window.studio.extract = async (path) => {
        window.scans.push(path)
        return {
          source: path ? 'Sorolla' : 'Other',
          files: 2,
          colors: [{ name: 'Accent', value: path ? '#13579b' : '#abcdef', count: 4 }],
          spacing: [8],
          radii: [10],
          fonts: ['Georgia'],
          projectFiles: path ? ['src/app.css', 'docs/brand.md'] : undefined,
        }
      }
      window.studio.readProjectFiles = async (path, files) => {
        window.read = { path, files }
        return [{ path: files[0], text: 'Use small caps for wayfinding.', truncated: false }]
      }
    })
    await click('Add folder', sidebar)
    await page.getByRole('menuitem', { name: 'Open project', exact: true }).click()
    await sidebar.locator('.sb-folder').filter({ hasText: 'Sorolla' }).locator('.sb-system').click()
    const message = editor.locator('.sw-composer textarea')
    const folderNotice = editor.getByText(/The model can read files in|Only style values, names/)
    await message.waitFor()
    assert.equal(await folderNotice.count(), 0)
    await reply({ readProject: ['docs/brand.md', '../outside', 'docs/brand.md'] })
    await reply({ answer: 'I found the brand guide.' })
    await message.fill('Extract the design system from this folder, including the brand guide')
    await click('Send', editor)
    await editor.getByText('I found the brand guide.').waitFor()
    const [initial, final] = await turns()
    assert.equal(initial.payload.codeStyles.colors[0].value, '#13579b')
    assert.deepEqual(initial.payload.linkedProject.files, ['src/app.css', 'docs/brand.md'])
    assert.deepEqual(await page.evaluate(() => window.read), {
      path: '/private/Sorolla',
      files: ['docs/brand.md'],
    })
    assert.match(final.payload.linkedProject.excerpts[0].text, /small caps/)
    assert.equal(final.payload.conversation.length, 1)
    assert.doesNotMatch(JSON.stringify(final.payload), /private\/Sorolla|outside/)
    assert.doesNotMatch(JSON.stringify((await saved()).state), /small caps|docs\/brand\.md/)
    await reply({ answer: 'The type is Georgia.' })
    await message.fill('Which font?')
    await click('Send', editor)
    await editor.getByText('The type is Georgia.').waitFor()
    assert.equal((await turns()).at(-1).payload.codeStyles.fonts[0], 'Georgia')
    const code = editor.getByRole('button', { name: 'Code folder', exact: true })
    const scan = editor.getByRole('status')
    await code.click()
    await scan.getByText('2 files scanned').waitFor()
    assert.equal(await folderNotice.count(), 0)
    await click('Remove Sorolla', editor)
    await click('Attach', editor)
    await editor.locator('.sw-composer').getByRole('button', { name: 'Code folder' }).click()
    await scan.getByText('2 files scanned').waitFor()
    assert.deepEqual(await page.evaluate(() => window.scans), Array(4).fill('/private/Sorolla'))
    await click('Attach', editor)
    await editor.locator('.sw-composer').getByText('Choose another folder…').click()
    await editor.getByTitle('Remove Other').waitFor()
    await editor.getByText(/Only style values, names/).waitFor()
    await reply({ answer: 'Other styles.' })
    await click('Send', editor)
    await editor.getByText('Other styles.').waitFor()
    const other = (await turns()).at(-1).payload
    assert.equal(other.codeStyles.colors[0].value, '#abcdef')
    assert.equal(other.linkedProject, undefined)
    assert.equal(await page.evaluate(() => window.scans.length), 5)
    await page.evaluate(() => {
      window.studio.extract = async (path) =>
        path && {
          source: 'Sorolla',
          files: 0,
          colors: [],
          fonts: [],
          radii: [],
          spacing: [],
          projectFiles: ['docs/brand.md'],
        }
    })
    await code.click()
    await scan.getByText('1 file found').waitFor()
    await reply({ readProject: ['docs/brand.md'] })
    await reply({ answer: 'The guide specifies small caps.' })
    await message.fill('What does the brand guide say?')
    await click('Send', editor)
    await editor.getByText('The guide specifies small caps.').waitFor()
    const docs = (await turns()).at(-1).payload
    assert.equal(docs.codeStyles, undefined)
    assert.match(docs.linkedProject.excerpts[0].text, /small caps/)
  })
})

test('Settings floats over the current system, its draft and the system library', async () => {
  await withStudio(async ({ page, click }) => {
    const sidebar = page.locator('#sidebar')
    const editor = page.locator('.sw-file')
    await sidebar.locator('.sb-system').first().click()
    const message = editor.locator('.sw-composer textarea')
    await message.fill('My unfinished request')
    await message.evaluate((node) => (window.originalComposer = node))
    for (const [button, root] of [
      ['Settings', sidebar],
      ['Provider settings', editor],
    ]) {
      await click(button, root)
      await page.locator('dialog.pref-overlay:modal').waitFor()
      assert.equal(await editor.locator('.sw-start').isVisible(), true)
      assert.equal(await message.evaluate((node) => node === window.originalComposer), true)
      assert.equal(await message.inputValue(), 'My unfinished request')
      await page.keyboard.press('Escape')
      await page.locator('.preferences-sheet').waitFor({ state: 'detached' })
      assert.ok(await editor.isVisible())
    }
    await click('Design systems', sidebar)
    const library = page.locator('.sl-space')
    await library.waitFor()
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('action', { detail: 'settings' })))
    await page.locator('dialog.pref-overlay:modal').waitFor()
    assert.ok(await library.isVisible())
    await click('Done')
    assert.ok(await library.isVisible())
  })
})
