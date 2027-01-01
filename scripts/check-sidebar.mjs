// Exercise the sidebar as a person would, with a synthetic library.
import assert from 'node:assert/strict'
import { withStudio } from './studio-regression.mjs'

const kinds = ['website', 'slides', 'document', 'prototype', 'poster', 'social', 'motion', 'brief']
const names = [
  'Landing page',
  'Investor deck',
  'Brand guidelines for the autumn listening series in Florence',
  'Checkout flow',
  'Concert poster',
  'Launch tiles',
  'Logo reveal',
  'One-pager',
]
function library(state) {
  const base = state.projects[0].workspaces[0]
  const sample = base.data.designs[0]
  let n = 0
  const folder = (id, name, count) => {
    const chats = []
    const designs = Array.from({ length: count }, (_, i) => {
      const design = id + '-' + i
      for (const title of i === 1 ? ['Opening the presentation', 'Tighten the copy'] : ['Review'])
        chats.push({
          id: design + '-' + title.toLowerCase().replaceAll(' ', '-'),
          designId: design,
          name: title,
          provider: 'Codex',
          model: 'gpt-6.3-astra',
          messages: [{ role: 'user', text: title }],
          draft: '',
        })
      return {
        ...sample,
        id: design,
        name: names[i % names.length] + (i < names.length ? '' : ' ' + (1 + Math.floor(i / names.length))),
        kind: kinds[i % kinds.length],
        updatedAt: Date.now() - ++n * 40000000,
        frames: sample.frames.slice(0, 1).map((f) => ({ ...f, id: design + '-frame' })),
      }
    })
    return {
      ...base,
      id,
      name,
      data: { ...base.data, designs },
      active: designs[0].id,
      chats,
      thread: chats[0].id,
      designThreads: {},
      hidden: designs.slice(3).map((d) => d.id),
    }
  }
  const slot = folder('empty', 'Main', 1)
  Object.assign(slot.data.designs[0], { name: 'Untitled', kind: 'free' })
  Object.assign(slot.data.designs[0].frames[0], { pins: [], html: '<html><body></body></html>' })
  delete slot.data.designs[0].updatedAt
  slot.chats[0].messages = []
  state.projects[0].workspaces = [folder('studio', 'Studio', 16), folder('campaign', 'Autumn campaign', 9)]
  state.projects.push(
    { id: 'acme', path: '/demo/acme-web', name: 'acme-web', workspaces: [slot] },
    {
      id: 'mono',
      path: '/demo/northwind-monorepo',
      name: 'northwind-monorepo',
      workspaces: [folder('market', 'Marketing', 9), folder('product', 'Product', 6)],
    },
  )
  state.current = 'studio'
  return state
}

await withStudio(async ({ page, click, button, shot, saved, reply, turns }) => {
  const side = page.locator('#sidebar')
  const tree = side.getByRole('tree', { name: 'Designs' })
  const row = (id) => side.locator('[data-row="' + id + '"]')
  const folder = async (id) =>
    (await saved()).state.projects.flatMap((p) => p.workspaces).find((w) => w.id === id)
  const focused = () => page.evaluate(() => document.activeElement?.dataset.row)
  const more = async (id, item) => {
    await row(id).click({ button: 'right' })
    await side.getByRole('menuitem', { name: item, exact: true }).click()
  }
  const single = async (id) => {
    assert.equal(await tree.locator('[data-highlight]').count(), 1, 'one filled row')
    assert.equal(await tree.locator('[data-highlight]').getAttribute('data-row'), id)
  }

  // The folder includes its design system. Opening chat reveals its conversation.
  const initial = await saved()
  assert.deepEqual(await tree.getByRole('treeitem').evaluateAll((rows) => rows.map((r) => r.dataset.row)), [
    'workspace-' + initial.w.id,
    'system-' + initial.w.id,
    'design-' + initial.d.id,
    'chat-' + initial.c.id,
  ])
  assert.equal(await side.locator('.sb-chat-toggle').getAttribute('aria-expanded'), 'true')
  await single('chat-' + initial.c.id)
  await shot('sidebar-one', side)

  await page.evaluate(
    (make) => {
      const state = new Function('return ' + make)()(JSON.parse(sessionStorage.studio))
      sessionStorage.studio = JSON.stringify(state)
    },
    `(state) => { const kinds = ${JSON.stringify(kinds)}, names = ${JSON.stringify(names)}; return (${library})(state) }`,
  )
  await page.reload()
  await row('design-studio-0').waitFor()
  await single('chat-studio-0-review')
  await click('Hide chats for Landing page', row('design-studio-0'))
  await single('design-studio-0')
  assert.equal(await tree.getByText('Untitled', { exact: true }).count(), 0, 'placeholder is hidden')
  assert.equal(await side.evaluate((el) => getComputedStyle(el, '::before').backgroundImage), 'none')
  await row('workspace-empty').getByText('acme-web', { exact: true }).waitFor()
  await row('workspace-market').getByText('northwind-monorepo', { exact: true }).waitFor()
  await shot('sidebar-many', side)

  // Folders align with sidebar actions. Designs and chats step inward.
  const left = (locator) => locator.evaluate((el) => el.getBoundingClientRect().left)
  assert.equal(
    await left(row('workspace-studio').locator('svg').first()),
    await left(button('Import design').locator('svg')),
  )
  assert.equal(
    await left(row('workspace-studio').locator('.sb-name')),
    await left(button('Import design').locator('span')),
  )

  // Chats appear on request and stay individually reachable.
  assert.equal(await side.locator('[data-chat]').count(), 0)
  await click('Show chats for Investor deck')
  const designLeft = await left(row('design-studio-1').locator('.sb-name'))
  assert.ok(designLeft > (await left(row('workspace-studio').locator('.sb-name'))))
  assert.ok((await left(row('chat-studio-1-tighten-the-copy').locator('.sb-name'))) > designLeft)
  await row('chat-studio-1-tighten-the-copy').click()
  assert.equal((await saved()).c.name, 'Tighten the copy')
  await single('chat-studio-1-tighten-the-copy')
  assert.equal(await tree.locator('.sb-chat[aria-current=page]').count(), 1)

  // Even a lone chat can be shown, to rename or move it by itself.
  await more('design-studio-0', 'Show chats')
  await row('chat-studio-0-review').waitFor()
  await more('design-studio-0', 'Hide chats')
  await row('chat-studio-0-review').waitFor({ state: 'detached' })

  // Keyboard: arrows move, left folds, type jumps, F2 renames in place.
  await click('Close chat')
  await row('design-studio-1').focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await focused(), 'chat-studio-1-opening-the-presentation')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await side.locator('[data-chat]').count(), 0)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await single('design-studio-2')
  assert.equal(await focused(), 'design-studio-2', 'opening a design keeps the keyboard in the list')
  await page.keyboard.press('c')
  assert.equal(await focused(), 'design-studio-3')
  await page.keyboard.press('F2')
  await side.getByLabel('Name', { exact: true }).fill('Seat booking')
  await page.keyboard.press('Enter')
  assert.equal((await folder('studio')).data.designs[3].name, 'Seat booking')
  await page.waitForFunction(() => document.activeElement?.dataset.row === 'design-studio-3')
  await page.keyboard.press('F2')
  await side.getByLabel('Name', { exact: true }).fill('Discard this')
  await page.keyboard.press('Escape')
  assert.equal((await folder('studio')).data.designs[3].name, 'Seat booking')
  await page.waitForFunction(() => document.activeElement?.dataset.row === 'design-studio-3')
  await page.keyboard.press('Shift+F10')
  assert.equal(
    await page.evaluate(() => document.activeElement.textContent),
    'Rename',
    'menu takes the keyboard',
  )
  await page.keyboard.press('Escape')
  assert.equal(await focused(), 'design-studio-3')

  // Deleting can be undone from the sidebar, chats and position included.
  await row('design-studio-1').click()
  const before = await folder('studio')
  await more('design-studio-1', 'Delete')
  await row('design-studio-1').waitFor({ state: 'detached' })
  const after = await saved()
  assert.notEqual(after.d.id, 'studio-1')
  assert.equal(await row('loose-studio').count(), 1, 'its conversations stay reachable')
  await shot('sidebar-undo', side)
  await click('Undo delete')
  await row('design-studio-1').waitFor()
  const restored = await folder('studio')
  assert.deepEqual(restored.data.designs, before.data.designs)
  assert.deepEqual(
    restored.chats.map((c) => c.id),
    before.chats.map((c) => c.id),
  )
  await single('design-studio-1')
  assert.equal(await row('loose-studio').count(), 0)

  // The canvas undo works for the same deletion. Back skips what is gone.
  await row('design-studio-2').click()
  await row('design-studio-0').click()
  await more('design-studio-2', 'Delete')
  await click('Back')
  await single('design-studio-1')
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('action', { detail: 'undo' })))
  await row('design-studio-2').waitFor()

  // A design moves with its chats, by menu or by dragging.
  const cargo = (await folder('studio')).data.designs[4]
  await row('design-studio-4').dragTo(row('workspace-campaign'))
  await single('design-studio-4')
  let target = await folder('campaign')
  assert.deepEqual(target.data.designs.at(-1), cargo)
  assert.equal(target.chats.filter((c) => c.designId === 'studio-4').length, 1)
  assert.ok(!(await folder('studio')).data.designs.some((d) => d.id === 'studio-4'))
  await row('workspace-empty').scrollIntoViewIfNeeded()
  await more('design-studio-4', 'Move to folder…')
  await page.getByRole('dialog', { name: 'Move to folder' }).getByLabel('Find folder').fill('acme')
  await page.keyboard.press('Enter')
  await single('design-studio-4')
  target = await folder('empty')
  assert.deepEqual(
    target.data.designs.map((d) => d.id),
    ['studio-4'],
    'the placeholder gives way',
  )

  // The last design leaves a placeholder behind, never an empty folder.
  await more('design-studio-4', 'Delete')
  await row('empty-empty').waitFor()
  target = await folder('empty')
  assert.equal(target.data.designs.length, 1)
  assert.equal(target.data.designs[0].updatedAt, undefined)
  assert.equal(await page.locator('.tab').count(), 0)
  await shot('sidebar-empty-folder', side)
  await click('Undo delete')
  await single('design-studio-4')
  assert.equal((await folder('empty')).data.designs.length, 1)

  // Chats still move between folders by dragging.
  await row('workspace-studio').scrollIntoViewIfNeeded()
  if (!(await row('chat-studio-1-tighten-the-copy').count())) {
    await row('design-studio-1').hover()
    await click('Show chats for Investor deck')
  }
  await row('chat-studio-1-tighten-the-copy').dragTo(row('workspace-campaign'))
  assert.equal((await saved()).w.id, 'campaign')
  assert.equal((await saved()).c.id, 'studio-1-tighten-the-copy')

  // Folding the current folder moves the selection to its heading.
  await row('workspace-campaign').click()
  await single('workspace-campaign')
  await row('workspace-campaign').click()

  // Folder deletion asks first and can be undone.
  const campaign = await folder('campaign')
  await more('workspace-campaign', 'Delete folder')
  await click('Delete', page.getByRole('dialog', { name: 'Delete folder' }))
  await row('workspace-campaign').waitFor({ state: 'detached' })
  assert.notEqual((await saved()).w.id, 'campaign')
  await click('Undo delete')
  await row('workspace-campaign').waitFor()
  assert.deepEqual(await folder('campaign'), campaign)

  // Recent is the same list by date, without placeholders or folder headings.
  await click('Recent')
  assert.equal(await tree.locator('.sb-heading').count(), 0)
  assert.equal(await tree.getByText('Untitled', { exact: true }).count(), 0)
  await shot('sidebar-recent', side)
  await page.reload()
  await tree.waitFor()
  assert.equal(await button('Recent').getAttribute('aria-pressed'), 'true')
  await click('Folders')

  // A running reply shows on its design and blocks deletion.
  await row('design-studio-0').click()
  await reply({ answer: 'Done.', edits: [] })
  await page.evaluate(() => (window.studio.fixture.pause = true))
  await page.getByLabel('Message', { exact: true }).fill('Check the copy')
  await click('Send', page.locator('.cp-chat'))
  await row('design-studio-0').locator('.spin').waitFor()
  await row('design-studio-0').click({ button: 'right' })
  assert.ok(await side.getByRole('menuitem', { name: 'Delete' }).isDisabled())
  await page.keyboard.press('Escape')
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('sidebar-running-dark', side)
  await page.waitForFunction(() => !!window.studio.fixture.resume)
  await page.evaluate(() => window.studio.fixture.resume())
  await row('design-studio-0').locator('.spin').waitFor({ state: 'detached' })
  assert.equal((await turns()).length, 1)

  await page.setViewportSize({ width: 940, height: 660 })
  assert.equal(await side.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await shot('sidebar-compact', side)
  console.log('Sidebar list, keyboard, rename, delete, undo, move, history and recent passed.')
})
