import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import { realpathSync, mkdtempSync, rmSync, readFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, basename } from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { openForma } from './library-fixture.mjs'
const media = resolve(process.argv[2])
const out = resolve(process.argv[3])
const mode = process.argv[4] || 'video'
assert(existsSync(media) && out)
mkdirSync(out, { recursive: true })
const sha = () => createHash('sha256').update(readFileSync(media)).digest('hex')
const initial = sha()
const home = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-test-clip-')))
const missing = join(home, 'no-cli')
const state = () => JSON.parse(readFileSync(join(home, 'studio.json'), 'utf8')).projects[0].workspaces[0]
let app, page
async function start() {
  app = await _electron.launch({
    executablePath: resolve(bundle, 'Contents/MacOS/Sorolla'),
    args: ['--user-data-dir=' + home],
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
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), home)
  await app.evaluate(({ ipcMain, dialog }, source) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] })
    globalThis.sent = 0
    for (const action of ['ask', 'media-generate', 'mcp-call']) {
      ipcMain.removeHandler(action)
      ipcMain.handle(action, () => {
        globalThis.sent++
        throw Error('Network disabled in clip test')
      })
    }
  }, media)
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  await page.context().setOffline(true)
  await openForma(page)
}
const click = (name) => page.getByTitle(name, { exact: true }).filter({ visible: true }).first().click()
const shot = async (label) => {
  await page.waitForTimeout(430)
  await page.screenshot({ path: join(out, label + '.png'), scale: 'css' })
}
try {
  await start()
  await click('Media queue')
  await click('Import video or audio')
  const element = page.locator('.mq-picture ' + mode)
  await element.waitFor({ timeout: 95000 })
  await page.locator('.mq-timeline[data-wave="ready"]').waitFor({ timeout: 18000 })
  const [duration, width, height] = await element.evaluate(async (el) => {
    el.muted = true
    await el.play()
    await new Promise((resolve) => setTimeout(resolve, 300))
    el.pause()
    if (el.currentTime <= 0) throw Error('Playback failed')
    return [el.duration, el.videoWidth, el.videoHeight]
  })
  const long = duration > 100
  const info = state().media[0]
  assert.equal(info.local.name, basename(media))
  console.log(
    'Offline import and playback',
    JSON.stringify({ duration, width, height, converted: info.local.converted, bytes: info.local.size }),
  )
  if (long) {
    assert(width < height)
    assert(Math.abs(duration - 113) < 0.2)
  }
  const track = await page.locator('.mq-track').boundingBox()
  await page.mouse.move(track.x + track.width * (long ? 74 / duration : 0.24), track.y + 16)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * (long ? 80 / duration : 0.7), track.y + 16, { steps: 10 })
  await page.mouse.up()
  await page.locator('.mq-selection').waitFor()
  await page.waitForTimeout(410)
  if (mode === 'video') {
    await click('Mark a point')
    const bounds = await page.locator('.mq-pick-point').boundingBox()
    await page.mouse.click(
      bounds.x + bounds.width * (long ? 0.53 : 0.42),
      bounds.y + bounds.height * (long ? 0.61 : 0.52),
    )
    await page.locator('.mq-point').waitFor()
  }
  await page
    .locator('#mq-note')
    .fill(
      long
        ? 'Slow the globe as it turns here. Keep the narration in sync.'
        : mode === 'audio'
          ? 'Bring down the bass just before this beat.'
          : 'Ease into this angle and soften the shadow here.',
    )
  await page.mouse.move(15, 100)
  await shot(mode === 'audio' ? 'waveform' : long ? 'film-review' : 'product-review')
  await click('Attach to chat')
  await page.locator('.mq-panel').waitFor({ state: 'hidden', timeout: 24000 })
  await page.waitForTimeout(850)
  const files = state().chats[0].attachments || []
  assert.equal(files.length, mode === 'video' ? 4 : 1)
  assert(files.every((file) => !JSON.stringify(file).includes(basename(media))))
  assert(files[0].text.includes('Selected interval'))
  assert.match(files[0].text, /dBFS/)
  if (mode === 'video') {
    assert(files[0].text.includes('from the left'))
    assert.equal(new Set(files.slice(1).map((f) => f.data)).size, 3)
  }
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await shot(mode === 'audio' ? 'audio-context' : long ? 'film-context' : 'product-context')
  assert.equal(await app.evaluate(() => globalThis.sent), 0)
  console.log(
    'Checked waveform, range, local measurements and ' + files.length + ' draft attachments. No sends.',
  )
  await app.close()
  await start()
  await click('Media queue')
  await page.locator('.mq-timeline[data-wave="ready"]').waitFor({ timeout: 16000 })
  assert.equal(state().media.length, 1)
  if (info.local.size < 30 * 1024 * 1024) {
    await click('Insert as new layer')
    await page.locator('.board').first().frameLocator('iframe').locator(mode).waitFor({ timeout: 15000 })
    await click('Undo')
    await page
      .locator('.board')
      .first()
      .frameLocator('iframe')
      .locator(mode)
      .waitFor({ state: 'detached', timeout: 15000 })
    console.log('Verified placement and undo.')
  }
  assert.equal(await app.evaluate(() => globalThis.sent), 0)
  assert.equal(initial, sha())
  console.log('Verified offline restart and source unchanged.')
} catch (error) {
  console.error(error.message.slice(0, 300))
  if (page && !page.isClosed()) {
    await shot('review-issue')
    console.log(
      (await page.locator('.mq-panel [role="alert"]').allInnerTexts()).map((s) => s.slice(0, 120)),
    )
  }
  process.exitCode = 1
} finally {
  await app?.close()
  rmSync(home, { recursive: true, force: true })
}
