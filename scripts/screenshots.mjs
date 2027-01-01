import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { addDesign, openForma } from './library-fixture.mjs'
const dir = mkdtempSync(join(tmpdir(), 'sorolla-shots-'))
const repo = join(dir, 'Northwind')
mkdirSync(repo)
writeFileSync(
  join(repo, 'theme.css'),
  ':root{--accent:#0f806f;--foreground:#172d32;--background:#f7f6f1;--space:10px;--radius:12px;--secondary:#f3be3d;--ink:#131415;--hover:#0d534f;--border:#cccfe2;--link:#4d78db}body{font-family:"Helvetica Neue"} h1{font-family:Georgia}',
)
const app = await _electron.launch({
  ...(process.env.DEV
    ? {}
    : {
        executablePath: resolve((process.env.SOROLLA_BUNDLE || bundle) + '/Contents/MacOS/Sorolla'),
      }),
  args: [...(process.env.DEV ? ['.'] : []), '--user-data-dir=' + dir],
  env: { ...process.env, SOROLLA_TEST_HOME: dir },
})
try {
  const page = await app.firstWindow()
  page.on('pageerror', console.error)
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text().slice(0, 200))
  })
  page.setDefaultTimeout(5000)
  await openForma(page)
  const snap = async (name) => {
    console.log(name)
    await page.mouse.move(285, 117)
    await page.waitForTimeout(540)
    await page.screenshot({ path: 'screenshots/' + name + '.png', scale: 'css' })
  }
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('ask')
    ipcMain.handle('ask', async (e, id, provider, prompt) => {
      const brief = JSON.parse(prompt.split('\n').at(-1)).creationBrief
      if (brief) {
        const frames = ['Listening after dark', 'The programme'].map((name, i) => ({
          name,
          html:
            '<html><head><style>body{margin:0;background:#191b24;color:#fff4db;font-family:Helvetica Neue;overflow:hidden;padding:66px}img{position:absolute;height:720px;width:50%;right:0;top:0;object-fit:cover}h1{font-size:102px;font-weight:450;line-height:1;letter-spacing:-.04em;margin:135px 0 42px;width:520px}small{font-size:22px;color:#edcc93}p{font-size:32px}</style></head><body><img src="@asset(' +
            (i ? 'ridge' : 'florence') +
            ')"><small>FIRENZE &nbsp; / &nbsp; 0' +
            (i + 1) +
            '</small><h1>' +
            name +
            '</h1><p>' +
            (i ? 'Two performances, one evening.' : 'An evening in Florence.') +
            '</p></body></html>',
        }))
        return JSON.stringify({
          answer: 'I created two slides with large type and a quieter palette for the evening programme.',
          title: 'Evening concert',
          create: { kind: 'slides', name: 'Evening concert', frames },
        })
      }
      e.sender.send('activity', id, { kind: 'model', label: 'gpt-6-astra' })
      e.sender.send('activity', id, {
        kind: 'status',
        label: 'Generating a response',
        state: 'running',
        id: 'phase',
      })
      e.sender.send('activity', id, {
        kind: 'tool',
        id: 'example-tool',
        label: 'Inspect typography',
        state: 'done',
      })
      await new Promise((resolve) => setTimeout(resolve, 1500))
      e.sender.send('activity', id, {
        kind: 'status',
        label: 'Response received',
        state: 'done',
        id: 'phase',
      })
      e.sender.send('activity', id, { kind: 'usage', label: 'Usage', inputTokens: 1234, outputTokens: 49 })
      return JSON.stringify({
        title: 'Deck typography',
        answer:
          'Keep the large titles and use the same left margin on each slide. I’d give subtitles a little more room and reserve the smallest type for captions.',
        edits: [],
      })
    })
  })
  const btn = async (name) =>
    page.getByTitle(name, { exact: true }).filter({ visible: true }).first().click()
  await page.locator('.cp-chat').waitFor()
  await snap('app')
  await page.locator('.cp-composer').screenshot({ path: 'screenshots/composer-empty.png' })
  const normal = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 675))
  await snap('narrow')
  await snap('narrow-slides')
  await app.evaluate(
    ({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setBounds(bounds),
    normal,
  )

  await btn('New design')
  await page
    .getByLabel('Design idea')
    .fill('A six-slide pitch deck for a new listening room in Florence. Keep it warm and editorial.')
  await snap('new-design')
  await btn('Format · Slides')
  await snap('picker')
  await page.keyboard.press('Escape')
  if (await page.getByLabel('Design idea').isVisible()) await page.keyboard.press('Escape')
  await btn('Import design')
  await snap('import')
  await page.keyboard.press('Escape')
  await btn('Design systems')
  await page.getByRole('dialog', { name: 'Design systems', exact: true }).waitFor()
  await snap('design-systems')
  await page.keyboard.press('Escape')
  await page.locator('.sidebar .sb-heading').first().click({ button: 'right' })
  await btn('Folder settings')
  await page.getByRole('dialog', { name: 'Folder settings', exact: true }).waitFor()
  await snap('folder-settings')
  await page.keyboard.press('Escape')
  await btn('Design system')
  await snap('system')
  await page.keyboard.press('Escape')
  // Keep the installed account status and quota data, but strip identities
  // from the renderer's copy before it displays the Models settings.
  await page.evaluate(() => {
    window.addEventListener(
      'provider-info',
      (event) => {
        for (const route of Object.values(event.detail)) {
          delete route.identity
          route.profiles?.forEach((profile, index) => {
            delete profile.identity
            profile.name = profile.id ? 'Profile ' + (index + 1) : 'Default'
          })
        }
        if (!event.summaryOnly) document.documentElement.dataset.providerDetails = 'ready'
      },
      { capture: true },
    )
  })
  await btn('Settings')
  await snap('settings')
  await page.keyboard.press('Escape')
  await btn('Provider settings')
  await page
    .locator('[data-provider-details="ready"] button[title="Refresh providers"]:enabled')
    .waitFor({ timeout: 12000 })
  await snap('models')
  await page.keyboard.press('Escape')
  await btn('Choose model')
  const modelPicker = page.getByRole('dialog', { name: 'Choose model' })
  await modelPicker.getByRole('searchbox').fill('gpt-6-astra')
  await modelPicker.locator('button[data-provider="Codex"][data-model="gpt-6-astra"]').click()
  await btn('Choose model')
  await btn('Effort')
  await btn('High')
  await snap('options')
  await page.getByLabel('Message', { exact: true }).click()
  await page
    .getByLabel('Message', { exact: true })
    .fill('How can I keep the typography consistent throughout the deck?')
  await btn('Send')
  await snap('activity')
  await page.locator('article .cp-timeline time').waitFor()
  await page.waitForTimeout(1300)
  await page.locator('article .cp-timeline > summary').click()
  await snap('chat')
  await btn('Comment')
  const hero = await page.locator('.board').first().boundingBox()
  await page.mouse.click(hero.x + hero.width * 0.24, hero.y + hero.height * 0.37)
  await page.locator('textarea[aria-label="Comment"]').fill('Give the title a little more space.')
  await snap('comment')
  await btn('Save note')
  await btn('Show comments')
  await btn('Select all')
  await snap('comments')
  await page.keyboard.press('Escape')
  await btn('Toggle sidebar')
  await btn('Close chat')
  await snap('slides')
  await btn('Present')
  await page.waitForTimeout(1300)
  await page.mouse.move(400, 200)
  await snap('presentation')
  await page.keyboard.press('g')
  await snap('navigator')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('.preview').waitFor({ state: 'hidden' })
  await page.waitForTimeout(1000)
  await addDesign(page, 'website', 'Listening sessions')
  await btn('Close chat')
  await snap('editor')
  await btn('Toggle sidebar')
  await btn('Show chat')
  await btn('Recent')
  await snap('recent')
  await btn('Folders')
  if (!process.env.DEV) {
    await btn('Attach')
    await snap('attachments')
    await page.keyboard.press('Escape')
    await btn('Chat tools')
    await btn('Voice language')
    await btn('English (US)')
    const voiceFile = join(dir, 'voice.aiff')
    execFileSync('/usr/bin/say', [
      '-v',
      'Samantha',
      '-o',
      voiceFile,
      'Create a poster for a listening room in Florence.',
    ])
    await app.evaluate(({ dialog }, audio) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [audio] })
    }, voiceFile)
    await btn('Chat tools')
    await btn('Transcribe audio')
    const draft = page.getByLabel('Message', { exact: true })
    await page.waitForFunction(
      () => document.querySelector('.cp-box textarea')?.value?.trim().length > 0,
      undefined,
      { timeout: 20000 },
    )
    assert.match(await draft.inputValue(), /poster|listening|Florence/i)
    console.log('Packaged native audio file → editable draft verified')
    const brief = await PDFDocument.create()
    brief.addPage().drawText('A listening room in Florence.')
    const pdfPath = join(dir, 'Brief.pdf')
    writeFileSync(pdfPath, await brief.save())
    await page.locator('.cp-chat input[type=file]').setInputFiles([pdfPath, resolve('assets/florence.jpg')])
    await page.getByTitle('Remove · Brief.pdf').waitFor()
    await page.getByTitle('Remove · florence.jpg').waitFor()
    await snap('composer')
    await page.locator('.cp-composer').screenshot({ path: 'screenshots/composer-detail.png' })
    await btn('Remove · Brief.pdf')
    await btn('Remove · florence.jpg')
    await draft.fill('')
    await btn('New design')
    await page.getByLabel('Design idea').fill('Make a two-slide deck for an evening concert in Florence.')
    await page
      .locator('button[title="Design model"][data-model]:not([data-model=""])')
      .waitFor({ timeout: 15000 })
    await btn('Generate design')
    const slide = page.locator('.board').frameLocator('iframe')
    await slide.getByRole('heading', { name: 'Listening after dark' }).waitFor({ timeout: 12000 })
    await snap('draft')
    await page.locator('.rail').getByRole('button', { name: 'slide 2', exact: true }).click()
    await slide.getByRole('heading', { name: 'The programme' }).waitFor()
    await app.evaluate(({ dialog }, repo) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [repo] })
    }, repo)
    await btn('Open project')
    await btn('Design system')
    const system = page.getByRole('dialog', { name: 'Design system', exact: true })
    await system.getByRole('button', { name: /^Code / }).click()
    await system.getByText('Only style names and values are shared', { exact: false }).waitFor()
    await snap('extraction')
    await system.getByRole('button', { name: 'Set up by hand' }).click()
    await btn('Save system')
    await addDesign(page, 'slides', 'Northwind · Studio notes', { blank: true })
    await btn('Insert layout')
    await btn('Studio cover')
    await snap('branded-slides')
    const thread = page.locator('.sidebar .sb-design').first()
    await thread.click({ button: 'right' })
    await btn('Move to folder…')
    await snap('move-chat')
    await page.keyboard.press('Escape')
    const start = await thread.boundingBox()
    const end = await page.locator('.sb-heading').filter({ hasText: 'Studio' }).first().boundingBox()
    await page.mouse.move(start.x + 24, start.y + 15)
    await page.mouse.down()
    await page.mouse.move(end.x + 38, end.y + 15, { steps: 10 })
    await page.mouse.move(end.x + 45, end.y + 16)
    try {
      await page.locator('.drop-here').waitFor({ timeout: 2000 })
      await page.screenshot({ path: 'screenshots/drag-chat.png', scale: 'css' })
    } finally {
      await page.mouse.up()
    }
  }
  await btn('New design')
  await btn('Format · Auto')
  await btn('Video')
  await snap('new-video')
  await btn('Blank canvas')
  await page.getByRole('main', { name: 'Video project' }).locator('.mq-stage-empty').waitFor()
  await snap('video')
  console.log(
    'Captured editor, composer, activity fixtures, settings, design, presentation and video workflows',
  )
} finally {
  await app.close()
  rmSync(dir, { recursive: true, force: true })
}
