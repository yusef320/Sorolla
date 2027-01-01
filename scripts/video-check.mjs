// node scripts/video-check.mjs /tmp/sorolla-studio-loop.mp4 /tmp/sorolla-video-shots
// Exercise the packaged app, its actual import helper and local persistence.
// The native picker returns only the named file. No account or network is used.
import { bundle } from './bundle.mjs'
import { _electron } from 'playwright-core'
import { createHash } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { openForma } from './library-fixture.mjs'

const source = realpathSync(process.argv[2] || '/tmp/sorolla-studio-loop.mp4')
const shots = resolve(process.argv[3] || '/tmp/sorolla-video-shots')
const executablePath = resolve(bundle, 'Contents/MacOS/Sorolla')
assert(existsSync(executablePath), 'Package Sorolla first.')
assert(/\.(mp4|mov|m4v)$/i.test(source) && statSync(source).isFile(), 'Choose a local movie.')
mkdirSync(shots, { recursive: true })
async function fingerprint() {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(source)) hash.update(chunk)
  const { size, mtimeMs, ino } = statSync(source)
  return [size, mtimeMs, ino, hash.digest('hex')]
}
const initial = await fingerprint()
const home = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-test-video-')))
const missing = join(home, 'no-cli')
const store = join(home, 'studio.json')
let app, page
async function start() {
  app = await _electron.launch({
    executablePath,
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
  assert.equal(await app.evaluate(({ app }) => app.isPackaged && app.getPath('userData')), home)
  await app.evaluate(({ ipcMain, dialog }, source) => {
    dialog.showOpenDialog = async (_, options) => {
      if (options.title !== 'Import video or audio') throw Error('Unexpected picker')
      return { canceled: false, filePaths: [source] }
    }
    globalThis.sends = 0
    for (const action of ['ask', 'media-generate', 'mcp-call', 'login', 'dictate']) {
      ipcMain.removeHandler(action)
      ipcMain.handle(action, () => {
        globalThis.sends++
        throw Error('Disabled during offline video QA')
      })
    }
  }, source)
  page = await app.firstWindow()
  page.setDefaultTimeout(9000)
  await page.context().setOffline(true)
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true),
  )
  await page.locator('.tabs').waitFor()
}
async function stop() {
  assert.equal(await app.evaluate(() => globalThis.sends), 0)
  await app.close()
  app = undefined
}
async function saved(predicate) {
  const until = Date.now() + 10000
  while (Date.now() < until) {
    if (existsSync(store)) {
      const db = JSON.parse(readFileSync(store, 'utf8'))
      const w = db.projects.flatMap((p) => p.workspaces).find((s) => s.id === db.current)
      const current = {
        w,
        d: w.data.designs.find((d) => d.id === w.active),
        c: w.chats.find((c) => c.id === w.thread),
      }
      if (predicate(current)) return current
    }
    await delay(80)
  }
  throw Error('The active design, video or chat was not saved as expected.')
}
const stage = () => page.locator('main.mq-video-stage')
const click = (name, root = stage()) =>
  root.getByTitle(name, { exact: true }).filter({ visible: true }).first().click()
const tabs = () => page.locator('.design-tabs')
const movie = () => stage().locator('.mq-result .mq-picture video')
const draft = () => page.locator('.cp-files .cp-clip-card img')
async function shot(name) {
  await page.mouse.move(3, 10)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.waitForTimeout(340)
  await page.screenshot({ path: join(shots, 'video-' + name + '.png'), scale: 'css' })
}
async function loaded() {
  const alert = stage().locator('[role=alert]')
  await movie().or(alert).first().waitFor({ timeout: 200_000 })
  if (await alert.first().isVisible()) throw Error(await alert.first().innerText())
  await stage().locator('.mq-timeline[data-wave="ready"]').waitFor({ timeout: 30_000 })
  assert.equal(await page.locator('.board:visible, [role=dialog]:visible').count(), 0)
  assert.equal(await stage().getByTitle('Insert as new layer').count(), 0)
  return movie().evaluate(async (el) => {
    await el.play()
    await new Promise((resolve) => setTimeout(resolve, 300))
    el.pause()
    if (!el.currentTime || !el.videoWidth || !el.videoHeight || !Number.isFinite(el.duration))
      throw Error('Playback failed')
    return { duration: el.duration, width: el.videoWidth, height: el.videoHeight }
  })
}
try {
  await start()
  await openForma(page)
  const first = await tabs().locator('.tab.chosen [aria-current=page]').getAttribute('title')
  await click('New design', tabs())
  const dialog = page.getByRole('dialog', { name: 'New design' })
  await click('Format · Auto', dialog)
  await click('Video', dialog)
  assert.equal(await dialog.getByLabel('Design idea').inputValue(), '')
  await shot('new')
  await click('Blank canvas', dialog)
  await stage().locator('.mq-stage-empty').waitFor()
  const { d, c } = await saved(({ d }) => d.kind === 'video')
  assert.equal(c.designId, d.id)
  assert.equal(c.messages.length, 0)
  assert.equal((c.attachments ?? []).length, 0)
  await shot('empty')
  await click('Generate video')
  const creator = stage().locator('.mq-stage-create')
  await creator.getByLabel('Media prompt').fill('A slow tracking shot across a sunlit worktable.')
  await creator.getByLabel('Video length').selectOption('6')
  await creator.getByLabel('ElevenLabs API key').waitFor()
  assert(await creator.getByTitle('Add to queue').isDisabled())
  await shot('generate')
  await click('Back to clips')
  await stage().locator('.mq-stage-empty').waitFor()
  await click('Import video or audio')
  const info = await loaded()
  const { duration } = info
  const { w } = await saved(({ w }) => w.media?.length === 1)
  const item = w.media[0]
  assert.equal(item.design, d.id)
  assert.equal(item.kind, 'video')
  assert.equal(item.stage, 'ready')
  assert.equal(item.local.name, basename(source))
  assert(Math.abs(item.duration - duration) < 0.25)
  console.log(
    'Offline video playback',
    JSON.stringify({ ...info, bytes: item.local.size, converted: item.local.converted }),
  )
  await click('Media queue')
  const clips = () => page.locator('.mq-item:visible')
  await clips().first().waitFor()
  assert.equal(await clips().count(), 1)
  assert.equal(await clips().first().getAttribute('aria-current'), 'true')
  await clips().first().click()
  await clips().first().waitFor({ state: 'hidden' })
  await click('Generate video')
  await click('Back to clips')
  await loaded()
  const track = await stage().locator('.mq-track').boundingBox()
  const long = duration > 100
  const startFraction = long ? 74 / duration : 0.24
  const endFraction = long ? 80 / duration : 0.7
  await page.mouse.move(track.x + track.width * startFraction, track.y + 16)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * endFraction, track.y + 16, { steps: 10 })
  await page.mouse.up()
  await stage().locator('.mq-selection').waitFor()
  await click('Mark a point')
  const pin = await stage().locator('.mq-pick-point').boundingBox()
  await page.mouse.click(
    pin.x + pin.width * (long ? 0.53 : 0.42),
    pin.y + pin.height * (long ? 0.61 : 0.52),
  )
  await stage().locator('.mq-point').waitFor()
  const note = long
    ? 'Slow the rotation here. Keep the narration in sync.'
    : 'Ease into this angle and soften the shadow here.'
  await stage().locator('#mq-note').fill(note)
  await shot('review')
  await click('Attach to chat')
  await draft().nth(2).waitFor({ timeout: 30000 })
  const { c: thread } = await saved(
    ({ c: active }) => active.id === c.id && active.attachments?.length === 4,
  )
  const files = thread.attachments
  assert(files.every((file) => !JSON.stringify(file).includes(basename(source))))
  assert.equal(files[0].kind, 'text')
  for (const text of [
    'Review for ' + d.name,
    'Selected interval',
    'from the left',
    'No audio is attached',
    'dBFS',
    note,
  ])
    assert(files[0].text.includes(text))
  assert(
    files
      .slice(1)
      .every((file) => file.kind === 'image' && /^data:image\/(jpeg|png);base64,/.test(file.data)),
  )
  assert.equal(new Set(files.slice(1).map((file) => file.data)).size, 3)
  assert.equal(thread.messages.length, 0)
  assert.equal(await stage().locator('#mq-note').inputValue(), '')
  assert(await movie().isVisible())
  await shot('context')
  console.log('Range, focus point, waveform, three draft stills and note verified. No sends.')
  await click(first, tabs())
  await page.locator('.board').first().waitFor()
  assert.equal(await stage().count(), 0)
  assert.equal(await draft().count(), 0)
  const previous = await saved(({ d: active }) => active.name === first)
  assert.notEqual(previous.c.id, c.id)
  assert(!previous.c.attachments?.length)
  await click(d.name, tabs())
  await loaded()
  await saved(({ d: active, c: chat }) => active.id === d.id && chat.id === c.id)
  await draft().nth(2).waitFor()
  await stop()
  await start()
  await loaded()
  await draft().nth(2).waitFor()
  const restored = await saved(({ d: active, c: chat }) => active.id === d.id && chat.id === c.id)
  assert.equal(restored.w.media.length, 1)
  assert.equal(restored.w.media[0].id, item.id)
  assert.deepEqual(
    restored.c.attachments.map((a) => a.id),
    files.map((a) => a.id),
  )
  assert.equal(restored.c.messages.length, 0)
  // With the small test fixture, exercise a genuinely different queue item
  // without reading any additional files or duplicating a user's large film.
  if (basename(source) === 'sorolla-studio-loop.mp4' && initial[0] < 4 * 1024 * 1024) {
    const noteInput = stage().locator('#mq-note')
    if (!(await noteInput.isVisible())) await click('Attach frame')
    await noteInput.fill('First cut')
    await click('Import video or audio')
    const second = await saved(({ w }) => w.media?.length === 2)
    assert.notEqual(second.w.media[0].id, item.id)
    await page.waitForFunction(() => document.getElementById('mq-note')?.value === '')
    await loaded()
    if (!(await noteInput.isVisible())) await click('Attach frame')
    await noteInput.fill('Second cut')
    for (const [index, label] of [
      [1, 'First cut'],
      [0, 'Second cut'],
    ]) {
      await click('Media queue')
      await clips().nth(index).click()
      await loaded()
      assert.equal(await noteInput.inputValue(), label)
    }
    console.log('Verified independent review notes when switching clips.')
    await click('Add text layer')
    await stage().getByLabel('Layer text').fill('Studio Sessions')
    await click('Text background')
    const level = stage().getByLabel('original audio volume')
    await level.press('End')
    await level.press('PageDown')
    await saved(
      ({ w }) => w.media[0].overlays?.[0]?.text === 'Studio Sessions' && w.media[0].sourceVolume < 1,
    )
    await shot('layers')
    const exportPath = join(home, 'Edited.mp4')
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async (_, options) => {
        if (options.title !== 'Export video') throw Error('Unexpected save panel')
        return { canceled: false, filePath: path }
      }
    }, exportPath)
    await click('Export video')
    await stage().locator('.mix-export:enabled').waitFor({ timeout: 30000 })
    assert(existsSync(exportPath), (await stage().locator('[role=alert]').allTextContents()).join(' '))
    assert.equal(readFileSync(exportPath).toString('latin1', 4, 8), 'ftyp')
    console.log('Verified timed title, volume control and packaged MP4 export.')
  }
  await stop()
  assert.deepEqual(await fingerprint(), initial)
  console.log('Verified the design switch, offline restart, draft isolation and unchanged source.')
  console.log('Screenshots', shots)
} catch (error) {
  if (page && !page.isClosed()) await shot('issue').catch(() => {})
  console.error(error.message.slice(0, 320))
  process.exitCode = 1
} finally {
  await app?.close()
  rmSync(home, { recursive: true, force: true, maxRetries: 3 })
}
