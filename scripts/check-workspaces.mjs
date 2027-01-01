import assert from 'node:assert/strict'
import { withStudio } from './studio-regression.mjs'
import { screenshots } from './bundle.mjs'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'

await withStudio(async ({ page, click, shot, saved, turns, addExample }) => {
  const sidebar = page.locator('#sidebar')
  const composer = page.getByLabel('Message', { exact: true })
  await shot('sidebar', sidebar)
  await page.setViewportSize({ width: 980, height: 700 })
  const rect = await sidebar.boundingBox()
  assert.equal(rect.y, 0)
  assert.equal(rect.height, 700)
  await shot('sidebar-narrow', sidebar)
  const create = sidebar.locator('.side-actions button').first()
  await create.hover()
  const gap = await create.evaluate((button) => {
    const heading = button.closest('#sidebar').querySelector('.side-heading')
    return button.getBoundingClientRect().top - heading.getBoundingClientRect().bottom
  })
  assert.ok(gap >= 8 && gap <= 15, 'New design must sit below the sidebar heading')
  await page.screenshot({
    path: join(screenshots, 'new-design-spacing.png'),
    clip: { x: 0, y: 0, width: rect.width, height: 268 },
    animations: 'disabled',
    scale: 'css',
    caret: 'hide',
  })
  await page.setViewportSize({ width: 1500, height: 948 })
  await page.evaluate(() => {
    const providerInfo = window.studio.providers
    window.studio.fixture.statusCalls = 0
    window.studio.providers = async (details) => {
      window.studio.fixture.statusCalls++
      const result = await providerInfo()
      if (!details) return result
      const now = Date.now()
      result.Codex.identity = 'ana@studio.example'
      result.Claude.identity = 'ana@example.test'
      result.Codex.quota = [
        { label: '5 hours', remaining: 76, resetAt: now + 7200000 },
        { label: 'Weekly', remaining: 52, resetAt: now + 3 * 86400000 },
      ]
      result.Claude.quota = [{ label: 'Current session', remaining: 31, resetAt: now + 4200000 }]
      for (const id of ['Gemini', 'Copilot', 'OpenCode', 'Vibe'])
        result[id] = {
          available: false,
          status: 'CLI missing',
          installed: false,
          canInstall: true,
          models: [],
          setup: '',
        }
      result['OpenAI API'] = { available: true, quota: [{ label: 'Not a plan', remaining: 33 }] }
      return result
    }
  })
  await click('AI limits')
  await click('Refresh limits')
  assert.equal(await sidebar.locator('.ws-menu').count(), 0)
  const meter = sidebar.getByRole('meter', { name: 'Codex 5 hours remaining' })
  await meter.waitFor()
  assert.equal(await meter.getAttribute('aria-valuenow'), '76')
  assert.equal(await sidebar.getByRole('meter').count(), 3)
  assert.equal(await sidebar.locator('.usage-account').count(), 2)
  await click('Refresh limits')
  await shot('ai-limits', sidebar)
  await click('Manage accounts')
  await page.locator('.preferences-sheet .pref-pane h2').getByText('Models', { exact: true }).waitFor()
  const settings = page.locator('.preferences-sheet')
  const checks = () => page.evaluate(() => window.studio.fixture.statusCalls)
  const count = await checks()
  await settings.locator('section[aria-label="Codex"][data-connection="connected"]').waitFor()
  await settings.locator('section[aria-label="Gemini"][data-connection="disconnected"]').waitFor()
  await settings.getByText('ana@studio.example', { exact: true }).waitFor()
  assert.equal(await settings.locator('section[data-connection="connected"]').count(), 2)
  await shot('connections', settings)
  await click('Done', settings)
  await click('Settings', sidebar)
  await settings.locator('section[aria-label="Codex"][data-connection="connected"]').waitFor()
  assert.equal(await checks(), count)
  await click('Refresh providers', settings)
  await page.waitForFunction((n) => window.studio.fixture.statusCalls === n + 1, count)
  await click('Manage Codex', settings)
  await shot('provider-details', settings)
  await click('Done', page.locator('.preferences-sheet'))
  assert.equal(await composer.inputValue(), '')
  const prompts = page.getByRole('group', { name: 'Suggested prompts' })
  await prompts.waitFor()
  assert.equal(await page.locator('.cp-chat .shore').count(), 0)
  assert.equal(await prompts.getByRole('button').count(), 3)
  await shot('empty-chat', page.locator('.cp-chat'))
  await page.setViewportSize({ width: 940, height: 560 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('html[data-theme="dark"]').waitFor()
  await shot('empty-chat-dark', page.locator('.cp-chat'))
  const feed = page.locator('.cp-feed')
  assert.ok(
    await feed.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
  )
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1500, height: 948 })
  for (const [label, words] of [
    ['Align slide titles', /footers across slides/],
    ['Tighten the copy', /original language/],
    ['Balance the colors', /palette/],
  ]) {
    const action = prompts.getByRole('button', { name: label, exact: true })
    const draft = await action.getAttribute('aria-description')
    await action.click()
    assert.equal(await composer.inputValue(), draft)
    assert.match(draft, words)
    assert.equal(await prompts.count(), 0)
    assert.ok(await composer.evaluate((el) => document.activeElement === el))
    await composer.press('End')
    await composer.press('!')
    assert.equal(await composer.inputValue(), draft + '!')
    assert.equal((await turns()).length, 0)
    await composer.fill('')
  }
  const personal = await saved()
  const draft = 'Personal rehearsal notes'
  await click('Design systems', sidebar)
  await click('Create design system')
  const editor = page.getByRole('dialog', { name: 'Design system', exact: true })
  await editor.getByRole('button', { name: 'Set up by hand' }).click()
  await editor.getByLabel('System name').fill('Rehearsal kit')
  await click('Save system', editor)
  const library = page.getByRole('dialog', { name: 'Design systems', exact: true })
  await library.getByText('Rehearsal kit', { exact: true }).first().waitFor()
  await click('Close', library)
  await composer.fill(draft)
  await page.waitForFunction(
    (draft) => JSON.parse(sessionStorage.studio).projects[0].workspaces[0].chats[0].draft === draft,
    draft,
  )
  await page.reload()
  assert.equal(await composer.inputValue(), draft)
  assert.equal((await saved()).c.id, personal.c.id)
  assert.equal(await page.getByTitle('Switch workspace').count(), 0)
  assert.equal(await prompts.count(), 0)
  const { state, d, c } = await saved()
  c.draft = ''
  d.frames[0].pins.push({ id: 'margin', target: '', x: 0.3, y: 0.5, body: 'Check the margin' })
  await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
  await page.reload()
  await prompts.waitFor()
  await click('Attach comments')
  await page.getByTitle('Remove comment · Check the margin').waitFor()
  assert.equal(await prompts.count(), 0)
  await click('Remove comment · Check the margin')
  await prompts.waitFor()

  await addExample('video', 'Studio loop', { blank: true })
  await prompts.getByRole('button', { name: 'Animate a title' }).click()
  assert.match(await composer.inputValue(), /Blue Hour/)
  await composer.fill('')
  const clip = 'assets/samples/sorolla-studio-loop.mp4'
  if (existsSync(clip)) {
    const bytes = readFileSync(clip)
    await page.evaluate(
      ({ data, size }) =>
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
        }),
      { data: bytes.toString('base64'), size: bytes.length },
    )
    await click('Import video or audio', page.getByRole('main', { name: 'Video project' }))
    await prompts.getByRole('button', { name: 'Trim the opening' }).click()
    assert.match(await composer.inputValue(), /Keep the picture and sound in sync/)
  }
  assert.equal((await turns()).length, 0)
  console.log('Sidebar, provider limits, design systems, contextual prompts and draft persistence passed.')
})
