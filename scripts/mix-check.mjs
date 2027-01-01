// Exercise the packaged UI with only our synthetic fixtures, offline.
import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import { mkdtempSync, readFileSync, rmSync, realpathSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { addDesign, openForma } from './library-fixture.mjs'
const home = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-test-mix-')))
const missing = join(home, 'no-cli')
const app = await _electron.launch({
  executablePath: resolve(bundle, 'Contents/MacOS/Sorolla'),
  args: ['--user-data-dir=' + home, '--disable-background-networking'],
  env: {
    HOME: home,
    TMPDIR: home,
    PATH: '/usr/bin:/bin',
    SOROLLA_CLAUDE: missing,
    SOROLLA_CODEX: missing,
    SOROLLA_GEMINI: missing,
    SOROLLA_OPENCODE: missing,
    SOROLLA_COPILOT: missing,
  },
})
let page
try {
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), home)
  await app.evaluate(
    ({ dialog, ipcMain }, args) => {
      let index = 0
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [args.files[index++]] })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: args.destination })
      for (const method of ['providers', 'ask']) ipcMain.removeHandler(method)
      ipcMain.handle('providers', () => ({
        Codex: { available: true, status: 'Test fixture', models: ['gpt-6.3-astra'], setup: '' },
      }))
      ipcMain.handle('ask', (_, id, provider, prompt) => {
        const context = JSON.parse(prompt.split('\n').at(-1))
        const tl = context.videoTimeline
        if (
          !context.videoStudio ||
          tl?.audio?.length !== 1 ||
          !tl.availableAudio.some((x) => x.id === tl.audio[0].source) ||
          prompt.includes('sorolla-studio-loop') ||
          prompt.includes('data:audio')
        )
          throw Error('Incorrect timeline context')
        return JSON.stringify({
          answer: 'The title runs for three seconds. The extra track plays at 35% volume.',
          title: 'Opening title and mix',
          timeline: {
            clip: tl.clip,
            captions: [
              { text: 'A listening room', start: 0, end: 3, x: 0.5, y: 0.79, bold: true, background: true },
            ],
            audio: [{ id: tl.audio[0].id, start: 0.3, trim: 0.1, duration: 3.2, volume: 0.35 }],
          },
        })
      })
    },
    {
      files: ['mp4', 'wav'].map((ext) => resolve('assets/samples/sorolla-studio-loop.' + ext)),
      destination: join(home, 'sample.mp4'),
    },
  )
  page = await app.firstWindow()
  await page.context().setOffline(true)
  page.setDefaultTimeout(7500)
  await page.reload()
  const click = async (name, root = page) =>
    root.getByTitle(name, { exact: true }).filter({ visible: true }).first().click()
  const shot = async (n) => {
    await page.waitForTimeout(460)
    await page.screenshot({ path: 'screenshots/' + n + '.png', scale: 'css' })
  }
  const state = () =>
    JSON.parse(readFileSync(join(home, 'studio.json'), 'utf8')).projects[0].workspaces[0].media.find(
      (x) => x.kind === 'video',
    )
  await openForma(page)
  await addDesign(page, 'video', 'Untitled video')
  await click('Import video or audio')
  await page.locator('.mq-timeline[data-wave="ready"]').waitFor()
  await click('Add audio track')
  await click('Import audio track')
  await page.getByTitle('Remove audio track').waitFor()
  await page
    .getByLabel('Message', { exact: true })
    .fill('Title the first three seconds “A listening room” and turn the second track down to 35%.')
  await click('Send', page.locator('.cp-chat'))
  await page.getByTitle('Undo timeline edits').waitFor()
  await shot('timeline-proposal')
  assert.equal(state().overlays[0].text, 'A listening room')
  assert.equal(state().mix[0].volume, 0.35)
  await click('Undo timeline edits')
  await page.getByTitle('Redo timeline edits').waitFor()
  assert.equal(state().overlays.length, 0)
  await click('Redo timeline edits')
  await page.waitForTimeout(600)
  await page.reload()
  await page.getByTitle('Undo timeline edits').waitFor()
  await page.locator('.mq-timeline[data-wave="ready"]').waitFor()
  await page.locator('.mq-picture video').evaluate((el) => (el.currentTime = 1.5))
  await page.waitForFunction(() => {
    const v = document.querySelector('.mq-picture video')
    return !v.seeking && v.readyState >= 2
  })
  await page.waitForTimeout(1400)
  await click('Preview video full screen')
  await page.locator('.mq-player:fullscreen .vc-stage canvas').waitFor()
  await page.waitForTimeout(1050)
  await shot('film-screen')
  await click('Exit video full screen')
  await page.waitForFunction(() => !document.fullscreenElement)
  await page.waitForTimeout(1200)
  await shot('timeline-edit')
  await click('Export video')
  await page.getByText('Exported MP4 with your edits.', { exact: true }).waitFor({ timeout: 30000 })
  assert.equal(readFileSync(join(home, 'sample.mp4')).toString('ascii', 4, 8), 'ftyp')
  copyFileSync(join(home, 'sample.mp4'), 'screenshots/studio-edit.mp4')
  console.log(
    'Verified local video, separate audio import, model edit proposal, apply/undo/reapply, reload and MP4 export in the production package. Model response simulated, zero network.',
  )
} catch (error) {
  if (page) await page.screenshot({ path: '/tmp/sor-mix-error.png' })
  throw error
} finally {
  await app.close()
  rmSync(home, { recursive: true, force: true })
}
