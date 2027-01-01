import { codingFixture, checkPackagedCoding } from './check-packaged-coding.mjs'
import { figmaSample } from '../tests/fixtures/figma.mjs'
import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import {
  realpathSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { addDesign } from './library-fixture.mjs'
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-verify-')))
const root = resolve(process.env.SOROLLA_BUNDLE || bundle)
const icon = join(root, 'Contents/Resources/Sorolla.icns')
const movie = join(root, 'Contents/Resources/sorolla-studio-loop.mp4')
const appPath = join(root, 'Contents/MacOS/Sorolla')
const run = (bin, args) => execFileSync(bin, args, { encoding: 'utf8' }).trim()

const button = (scope, name) => scope.getByTitle(name, { exact: true })
const activeBoard = (page) => page.locator('.board[data-frame]').first()
const studioData = (profile) => JSON.parse(readFileSync(join(profile, 'studio.json'), 'utf8'))

async function launch(profile, check, previewHome) {
  // Test the production binary, with disposable application data and no
  // provider binaries available even if a CLI is installed on this Mac.
  writeFileSync(join(profile, 'support.json'), JSON.stringify({ automatic: false, reports: false }))
  const missing = join(profile, 'no-cli')
  const app = await _electron.launch({
    executablePath: previewHome ? resolve('scripts/preview.command') : appPath,
    args: previewHome ? [] : ['--user-data-dir=' + profile],
    env: {
      HOME: previewHome || profile,
      TMPDIR: profile,
      PATH: '/usr/bin:/bin',
      SOROLLA_CLAUDE: missing,
      SOROLLA_CODEX: previewHome ? codingFixture(profile) : missing,
      SOROLLA_GEMINI: missing,
      SOROLLA_COPILOT: missing,
      SOROLLA_OPENCODE: missing,
      SOROLLA_VIBE: missing,
    },
    timeout: 20000,
  })
  try {
    const page = await app.firstWindow({ timeout: 15000 })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const info = await app.evaluate(({ app }) => [app.isPackaged, app.getPath('userData'), app.getName()])
    assert.deepEqual(info, [true, realpathSync(profile), 'Sorolla'])
    const menu = (accelerator) =>
      app.evaluate(({ Menu }, shortcut) => {
        const item = Menu.getApplicationMenu()
          .items.flatMap((section) => section.submenu?.items ?? [])
          .find((item) => item.accelerator === shortcut)
        if (!item?.enabled) throw Error('Missing or disabled native menu action ' + shortcut)
        item.click()
      }, accelerator)
    await page.locator('.start, .board iframe').first().waitFor({ state: 'attached' })
    await page.locator('#launch').waitFor({ state: 'detached' })
    const window = await app.browserWindow(page)
    assert.ok(await window.evaluate((w) => w.isVisible()), 'The workspace window appeared after launch')
    if (check === editDeck) {
      await app.evaluate(({ Menu }) => {
        Menu.getApplicationMenu()
          .items.flatMap((section) => section.submenu?.items ?? [])
          .find((item) => item.label === 'Updates & feedback…')
          .click()
      })
      const form = page.locator('form.support-group')
      const state = await page.evaluate(() => window.studio.support.state())
      assert.equal(state.reports, false)
      assert.equal(await form.getByRole('button', { name: /Save feedback|Save a copy/ }).count(), 0)
      const send = form.getByRole('button', { name: 'Send feedback' })
      assert.ok(await send.isDisabled())
      await form.locator('textarea').fill('Test feedback')
      assert.equal(await send.isEnabled(), state.configured)
      if (state.configured) {
        assert.equal(await form.getByRole('status', { includeHidden: true }).textContent(), '')
        assert.equal(await form.locator('small:visible').count(), 0)
        // Exercise validation without sending a test report to the live inbox.
        await form.getByLabel('Contact email').fill('invalid')
        await send.click()
        await form.getByText('Enter a valid email address or leave it blank.').waitFor()
        assert.equal(await form.locator('textarea').inputValue(), 'Test feedback')
      }
      await page.getByRole('button', { name: 'About Sorolla' }).click()
      await page.getByRole('button', { name: /Terms of Service/ }).waitFor()
      await page.getByRole('button', { name: 'Privacy Policy' }).waitFor()
      for (const name of ['Source code on GitHub', 'Apache 2.0 license', 'Name & logo policy'])
        await page.getByRole('button', { name, exact: true }).waitFor()
      await page.getByText(/Your work is yours/).waitFor()
      await page.getByRole('button', { name: 'Help & contact', exact: true }).waitFor()
      assert.equal(await page.locator('.about-link small').count(), 0)
      await page
        .locator('.about-heading')
        .getByText(/\d+\.\d+\.\d+/)
        .waitFor()
      for (const invalid of ['constructor', 'https://example.com/', '../LICENSE'])
        assert.ok(
          await page.evaluate(async (key) => {
            try {
              await window.studio.support.open(key)
              return false
            } catch (e) {
              return e.message.includes('Unknown Sorolla link')
            }
          }, invalid),
        )
      await page.locator('.pref-done').click()
    }
    await check(page, menu, profile)
    if (previewHome) {
      // Only replace the OS file panel. Exercise the real packaged preload,
      // base64 transfer and native DEFLATE/Zstandard decompression over IPC.
      const path = join(profile, 'Marina.fig')
      writeFileSync(path, Buffer.from(await figmaSample(), 'base64'))
      await app.evaluate(({ dialog }, path) => {
        const original = dialog.showOpenDialog
        dialog.showOpenDialog = async (_window, options) => {
          dialog.showOpenDialog = original
          if (!options.filters.some((f) => f.extensions.includes('fig')))
            throw Error('Missing Figma filter')
          return { canceled: false, filePaths: [path] }
        }
      }, path)
      await button(page.locator('.start'), 'Import design').click()
      await button(page.locator('.import-drop'), 'Choose file').click()
      await activeBoard(page).frameLocator('iframe').getByText('Puerto & Sol', { exact: true }).waitFor()
      assert.equal(await page.locator('.board[data-frame]').count(), 2)
      console.log('Verified native Figma import through the packaged file picker and renderer.')
      await checkPackagedCoding(app, page, profile)
    }
    assert.deepEqual(errors, [], 'Uncaught renderer errors')
  } finally {
    await app.close()
  }
}

async function verifyDemo(page) {
  assert.equal(await page.locator('.side-heading img').count(), 0)
  const wordmark = page.locator('.side-heading h1')
  assert.equal(await wordmark.getAttribute('aria-label'), 'Sorolla')
  await wordmark.waitFor({ state: 'visible' })
  assert.equal(await wordmark.innerText(), 'Sorolla')
  assert.match(await wordmark.evaluate((el) => getComputedStyle(el).fontFamily), /Iowan Old Style/)
  assert.equal(await page.locator('.side-actions [title="New chat"]').count(), 0)
  await page.locator('.tab.chosen').filter({ hasText: 'Forma' }).waitFor()
  await page.locator('.rail .thumb').nth(5).waitFor()
  assert.equal(await page.locator('.rail .thumb').count(), 6)
  assert.equal(await button(page, 'Choose device').count(), 0, 'Slides have no device frame')
  const cover = activeBoard(page).frameLocator('iframe')
  await cover.getByRole('heading', { name: 'Forma', exact: true }).waitFor()
  await cover.getByText('A listening room', { exact: true }).waitFor()
  const photo = await cover.locator('img.hero').evaluate(async (image) => {
    await image.decode()
    return [image.naturalWidth, image.naturalHeight, image.src.startsWith('data:image/')]
  })
  assert.deepEqual(photo, [2560, 1440, true], 'Packaged speaker artwork')
}

const sample = 'Packaged sample'
const revised = 'Sound study'
function verifyExamples(profile, folder, extra = []) {
  const { designs } = folder.data
  assert.deepEqual(
    designs.map((d) => [d.kind, d.name]),
    [
      ['slides', 'Forma'],
      ['prototype', 'Sessions'],
      ['website', 'Website'],
      ['motion', 'Motion'],
      ['video', 'Studio loop'],
      ...extra,
    ],
  )
  const [deck, sessions, website, , video] = designs
  assert.equal(deck.frames.length, 6)
  assert.ok(deck.frames.every((f) => !f.device))
  assert.ok(sessions.frames.every((f) => f.device === 'none'))
  assert.equal(website.frames[0].device, 'macbook')
  assert.equal(website.frames[1].device, 'notch')
  assert.equal(folder.media.length, 1)
  const [clip] = folder.media
  assert.equal(clip.stage, 'ready')
  assert.equal(clip.design, video.id)
  assert.equal(folder.activeVideo[video.id], clip.id)
  assert.equal(clip.overlays[0].text, 'After hours')
  const bytes = readFileSync(movie)
  assert.equal(clip.local.size, bytes.length)
  assert.match(clip.id, /^[a-f0-9-]{36}$/)
  const asset = readFileSync(join(profile, 'Media', clip.id + '.asset'), 'utf8')
  assert.ok(asset === 'data:video/mp4;base64,' + bytes.toString('base64'), 'Installed example clip')
}

function verifyStartup(profile, edited = false) {
  const state = studioData(profile)
  assert.equal(state.examplesVersion, 1)
  const { workspaces } = state.projects[0]
  assert.deepEqual(
    workspaces.map((w) => w.name),
    ['Studio', 'Samples'],
  )
  const [, samples] = workspaces
  assert.equal(state.current, samples.id)
  verifyExamples(profile, samples, edited ? [['slides', sample]] : [])
  assert.equal(samples.data.designs.find((d) => d.id === samples.active)?.name, edited ? sample : 'Forma')
}

async function verifyStart(page) {
  await page.locator('.start').getByRole('heading', { name: 'What do you want to make?' }).waitFor()
  assert.equal(await page.getByText('Forma', { exact: true }).count(), 0, 'No samples unless asked')
}

async function editDeck(page, menu, profile) {
  await verifyStart(page)
  await button(page, 'Add sample designs').click()
  await activeBoard(page).locator('iframe').waitFor()
  await verifyDemo(page)
  const prompts = page.getByRole('group', { name: 'Suggested prompts' })
  await prompts.waitFor()
  assert.equal(await prompts.getByRole('button').count(), 3)
  assert.equal(await page.locator('.cp-chat .shore, .cp-empty img').count(), 0)
  console.log('Verified the packaged side chat shows three prompts without artwork.')
  // The renderer shows the sample before the coalesced library write completes.
  const deadline = Date.now() + 5000
  while (
    !studioData(profile).projects[0].workspaces.some((w) => w.name === 'Samples') &&
    Date.now() < deadline
  )
    await delay(50)
  verifyStartup(profile)
  for (const [selector, shortcut] of [
    ['#sidebar', 'Cmd+B'],
    ['.cp-chat', 'Cmd+J'],
  ]) {
    const panel = page.locator(selector)
    await panel.waitFor()
    await menu(shortcut)
    await panel.waitFor({ state: 'hidden' })
    await page.evaluate(() => document.activeViewTransition?.finished)
    await menu(shortcut)
    await panel.waitFor()
    await page.evaluate(() => document.activeViewTransition?.finished)
  }
  await menu('Cmd+N')
  const dialog = page.getByRole('dialog', { name: 'New design' })
  await dialog.getByLabel('Design idea').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await addDesign(page, 'slides', sample)
  await page.locator('.tab.chosen').filter({ hasText: sample }).waitFor()
  const rail = page.locator('.rail')
  assert.equal(await rail.locator('.thumb').count(), 3)
  await button(rail, 'Add slide').click()
  await rail.locator('.thumb').nth(3).waitFor()
  const board = activeBoard(page)
  await board.frameLocator('iframe').getByRole('heading', { name: 'Slide title' }).waitFor()
  // The canvas hit surface sits over the iframe. Use the actual scaled heading.
  const [x, y] = await board.locator('iframe').evaluate((iframe) => {
    const rect = iframe.getBoundingClientRect()
    const title = iframe.contentDocument.querySelector('h1').getBoundingClientRect()
    return [
      rect.left + ((title.left + title.width * 0.15) * rect.width) / iframe.offsetWidth,
      rect.top + ((title.top + title.height * 0.5) * rect.height) / iframe.offsetHeight,
    ]
  })
  await page.mouse.dblclick(x, y)
  const edit = page.getByRole('dialog', { name: 'Edit text' })
  await edit.getByRole('textbox', { name: 'Edit text' }).fill(revised)
  await edit.getByRole('button', { name: 'Save', exact: true }).click()
  await board.frameLocator('iframe').getByRole('heading', { name: revised }).waitFor()
  await menu('Cmd+S')
  await page.locator('.toast').filter({ hasText: 'Saved on this Mac' }).waitFor()
}

async function presentSavedDeck(page, _menu, profile) {
  verifyStartup(profile, true)
  await page.locator('.tab.chosen').filter({ hasText: sample }).waitFor()
  assert.equal(await page.locator('.rail .thumb').count(), 4)
  await page.locator('.rail').getByRole('button', { name: 'slide 1', exact: true }).click()
  await button(page, 'Present').click()
  const stage = page.locator('.preview')
  const heading = (name) =>
    stage.frameLocator('iframe').getByRole('heading', { name, exact: true }).waitFor()
  await heading('Forma')
  await page.keyboard.press('ArrowRight')
  await heading(revised)
  await page.keyboard.press('End')
  await heading('Three materials')
  await page.keyboard.press('Escape')
  await stage.waitFor({ state: 'hidden' })
}

async function verifyMigration() {
  const profile = mkdtempSync(join(dir, 'legacy-'))
  const frame = {
    id: 'legacy-cover',
    name: 'Custom title',
    w: 1024,
    h: 768,
    x: 0,
    y: 0,
    pins: [],
    html: '<html><head></head><body data-s="content"><h1 data-s="title">Preserved work</h1></body></html>',
  }
  const study = {
    id: 'legacy-study',
    kind: 'website',
    name: 'Starter · Plan the whole trip',
    duration: 4,
    heading: '',
    frames: [frame],
  }
  const thread = {
    id: 'legacy-thread',
    name: 'Curator notes',
    draft: 'Next revision',
    provider: 'Codex',
    model: '',
    messages: [{ role: 'user', text: 'Keep the original cover' }],
  }
  const workspace = {
    id: 'legacy-space',
    name: 'Travel studio',
    active: study.id,
    thread: thread.id,
    chats: [thread],
    data: { designs: [study], assets: [], styles: [] },
  }
  const legacy = {
    version: 1,
    current: workspace.id,
    projects: [{ id: 'local', path: '', name: 'On this Mac', workspaces: [workspace] }],
  }
  writeFileSync(join(profile, 'studio.json'), JSON.stringify(legacy))
  await launch(profile, async (page) => {
    await verifyStart(page)
    const state = studioData(profile)
    const spaces = state.projects[0].workspaces
    assert.equal(state.projects[0].name, 'Local')
    assert.equal(state.examplesVersion, 1)
    assert.deepEqual(
      spaces.map((w) => w.name),
      ['Studio', 'Previous work'],
    )
    assert.equal(spaces.find((w) => w.id === state.current)?.name, 'Studio')
    const previous = spaces.find((w) => w.id === workspace.id)
    assert.equal(previous.name, 'Previous work')
    assert.deepEqual(previous.data.designs, [{ ...study, name: 'Website study' }])
    assert.deepEqual(
      previous.chats.map(({ id, name, draft, messages }) => ({ id, name, draft, messages })),
      [{ id: thread.id, name: thread.name, draft: thread.draft, messages: thread.messages }],
    )
    await page
      .locator('[data-workspace="' + workspace.id + '"]')
      .getByRole('treeitem', { name: 'Website study', exact: true })
      .click()
    await activeBoard(page)
      .frameLocator('iframe')
      .getByRole('heading', { name: 'Preserved work' })
      .waitFor()
    assert.equal(await page.getByLabel('Message', { exact: true }).inputValue(), thread.draft)
  })
}

try {
  run('codesign', ['--verify', '--deep', '--strict', root])
  assert.deepEqual(
    readFileSync(join(root, 'Contents/Resources/SOROLLA-LICENSE.txt')),
    readFileSync('licenses/Sorolla.txt'),
  )
  for (const [source, file] of [
    ['LICENSE', 'SOROLLA-APACHE-2.0.txt'],
    ['NOTICE', 'SOROLLA-NOTICE.txt'],
    ['BRAND.md', 'SOROLLA-BRAND.md'],
  ])
    assert.deepEqual(readFileSync(join(root, 'Contents/Resources', file)), readFileSync(source))
  for (const helper of [
    'SorollaDictate',
    'SorollaPDF',
    'SorollaImportMedia',
    'SorollaExportVideo',
    'SorollaMotion',
  ]) {
    run('codesign', ['--verify', '--strict', join(root, 'Contents/MacOS', helper)])
  }
  assert.match(
    run('plutil', ['-extract', 'NSMicrophoneUsageDescription', 'raw', join(root, 'Contents/Info.plist')]),
    /dictate/i,
  )
  assert.equal(
    run('plutil', ['-extract', 'CFBundleIconFile', 'raw', join(root, 'Contents/Info.plist')]),
    'Sorolla.icns',
  )
  assert.deepEqual(readFileSync(icon), readFileSync('assets/Sorolla.icns'))
  assert.ok(
    readFileSync(movie).equals(readFileSync('assets/samples/sorolla-studio-loop.mp4')),
    'Bundled example clip',
  )
  run('iconutil', ['-c', 'iconset', icon, '-o', join(dir, 'check.iconset')])
  assert.equal(readdirSync(join(dir, 'check.iconset')).length, 10)
  run('swift', ['scripts/verify-icon.swift', 'dist/Sorolla.iconset', join(dir, 'check.iconset')])
  run('sips', ['--resampleWidth', '64', 'assets/Sorolla-art.png', '--out', join(dir, 'mini.png')])
  for (const [source, dest] of [
    [join(dir, 'mini.png'), 'reference'],
    ['assets/Sorolla-mini.png', 'mini'],
  ])
    run('sips', ['-s', 'format', 'bmp', source, '--out', join(dir, dest + '.bmp')])
  assert.deepEqual(readFileSync(join(dir, 'reference.bmp')), readFileSync(join(dir, 'mini.bmp')))
  assert.equal(readdirSync(join(root, 'Contents/Resources')).filter((s) => s.endsWith('.icns')).length, 1)
  const profile = mkdtempSync(join(dir, 'startup-'))
  await launch(profile, editDeck)
  await launch(profile, presentSavedDeck)
  await verifyMigration()
  // The preview launcher targets this checkout's build and must choose a
  // separate library itself. An explicit bundle override tests a different app.
  if (!process.env.SOROLLA_BUNDLE) {
    const home = mkdtempSync(join(dir, 'preview home-'))
    const preview = join(home, 'Library/Application Support/Sorolla Preview')
    mkdirSync(preview, { recursive: true, mode: 0o700 })
    await launch(
      preview,
      async (page) => {
        await verifyStart(page)
        await page.locator('.start[data-painting] h1 em').waitFor()
        assert.equal(await page.locator('.cp-suggestions, .design-ideas').count(), 0)
        await button(page.locator('#sidebar'), 'Design systems').click()
        await page.getByRole('button', { name: 'Preview template Grove', exact: true }).click()
        const preview = page.getByRole('dialog', { name: 'System preview' })
        const collection = preview.locator('.sl-collection')
        await collection.scrollIntoViewIfNeeded()
        const art = collection.locator('img')
        assert.equal(await art.count(), 3)
        await art.evaluateAll((images) => Promise.all(images.map((image) => image.decode())))
        await collection.getByRole('button', { name: 'List view' }).click()
        await page.keyboard.press('Escape')
        await preview.waitFor({ state: 'hidden' })
        await button(page.getByRole('dialog', { name: 'Design systems', exact: true }), 'Close').click()
        await verifyStart(page)
        console.log('Verified the packaged design system gallery, artwork and return to new chat.')
      },
      home,
    )
    console.log(
      'Verified the preview launcher uses its own library and shows the painted full-screen composer.',
    )
  }
  console.log(
    'Verified signatures, wordmark, ten icon sizes, bundled examples, native menus, slide editing, relaunch, presentation and migration preserving Previous work.',
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
