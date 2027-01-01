// Exercise Sorolla's packaged editor with a real local movie and a synthetic, offline model.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { bundle } from './bundle.mjs'
import { addDesign, openForma } from './library-fixture.mjs'

const source = realpathSync('assets/samples/sorolla-studio-loop.mp4')
const home = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-test-video-comments-')))
const missing = join(home, 'no-cli')
const store = join(home, 'studio.json')
const draft = 'Could the closing shot be wider?'
const file = 'Lighting notes.md'
const privateText = 'Keep the alternate ending for the second cut.'
const local = 'Leave a little more room for the final title.'
const question = 'Could we soften the reflection on this edge?'
const answer = 'Try a wider, softer light to keep the edge visible without the hard reflection.'
let app, page

async function saved(predicate) {
  const end = Date.now() + 10000
  while (Date.now() < end) {
    const db = JSON.parse(readFileSync(store, 'utf8'))
    const w = db.projects.flatMap((p) => p.workspaces).find((s) => s.id === db.current)
    const thread = w.chats.find((c) => c.id === w.thread)
    const video = w.media?.find((j) => j.design === w.active && j.kind === 'video')
    const state = { thread, video, notes: video?.comments ?? [], assets: w.data.assets }
    if (predicate(state)) return state
    await delay(80)
  }
  throw Error('Timed out waiting for the saved video, comments or draft')
}

const click = (name, root = page) =>
  root.getByTitle(name, { exact: true }).filter({ visible: true }).first().click()
const movie = () => page.locator('.mq-picture video')
const editor = () => page.locator('textarea[aria-label="Video comment"]')
const popover = () => page.locator('.vm-popover')
const marker = (id) => page.locator('.mq-comment-marker[data-comment-id="' + id + '"]')
const sends = () => app.evaluate(() => globalThis.requests)
const shot = async (name) => {
  await page.mouse.move(3, 10)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await delay(460)
  await page.screenshot({ path: 'screenshots/video-' + name + '.png', scale: 'css' })
}

async function at(seconds) {
  await page.waitForFunction((time) => {
    const v = document.querySelector('.mq-picture video')
    return v && v.paused && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - time) < 0.002
  }, seconds)
}
async function seek(seconds) {
  await movie().evaluate(async (v, time) => {
    v.pause()
    if (!v.seeking && v.currentTime === time) return
    const ready = new Promise((resolve) => v.addEventListener('seeked', resolve, { once: true }))
    v.currentTime = time
    await ready
  }, seconds)
  await at(seconds)
}
async function dismiss() {
  if (await popover().isVisible()) await click('Close comment', popover())
  await popover().waitFor({ state: 'hidden' })
}
async function place(seconds, x, y, text) {
  await dismiss()
  await seek(seconds)
  await click('Comment on video')
  const surface = page.locator('button.vm-place')
  await surface.waitFor()
  const b = await surface.boundingBox()
  await page.mouse.click(b.x + b.width * x, b.y + b.height * y)
  await editor().fill(text)
  await at(seconds)
}
function checkDraft(thread) {
  assert.equal(thread.draft, draft)
  assert.deepEqual(
    thread.attachments.map((a) => a.name),
    [file],
  )
  assert.equal(thread.attachments[0].text, privateText)
}

try {
  mkdirSync('screenshots', { recursive: true })
  app = await _electron.launch({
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
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), home)
  await app.evaluate(
    ({ BrowserWindow, dialog, ipcMain }, { source, answer }) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.setAudioMuted(true)
      dialog.showOpenDialog = async (_, options) => {
        if (options.title !== 'Import video or audio') throw Error('Unexpected file dialog')
        return { canceled: false, filePaths: [source] }
      }
      globalThis.requests = []
      globalThis.blocked = []
      for (const method of ['media-generate', 'mcp-call', 'login', 'dictate', 'api-key', 'media-key']) {
        ipcMain.removeHandler(method)
        ipcMain.handle(method, () => {
          globalThis.blocked.push(method)
          throw Error('Disabled during offline video QA')
        })
      }
      for (const method of ['providers', 'ask']) ipcMain.removeHandler(method)
      ipcMain.handle('providers', () => ({
        Codex: { available: true, status: 'Test fixture', models: ['gpt-6.3-astra'], setup: '' },
      }))
      ipcMain.handle('ask', (_, id, provider, prompt, model, images) => {
        globalThis.requests.push({ provider, model, prompt, images })
        return JSON.stringify({ answer, edits: [] })
      })
    },
    { source, answer },
  )
  page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(9000)
  await page.context().setOffline(true)
  await page.reload()
  await openForma(page)
  await addDesign(page, 'video', 'Untitled video')
  await click('Import video or audio')
  await page.locator('.mq-timeline[data-wave="ready"]').waitFor({ timeout: 30000 })
  const initial = await saved(({ video }) => video?.stage === 'ready')
  assert.equal(initial.video.local.name, basename(source))
  await place(3.25, 0.68, 0.39, local)
  await click('Save note')
  const first = await saved(({ notes }) => notes.length === 1 && notes[0].body === local)
  const note = first.notes[0]
  assert.equal(note.at, 3.25)
  assert(!note.sent)
  await marker(note.id).waitFor()
  assert.deepEqual(first.thread.messages, [])
  assert.equal((await sends()).length, 0)
  await dismiss()
  const chat = page.locator('.cp-chat')
  const message = chat.getByLabel('Message', { exact: true })
  await message.fill(draft)
  await chat
    .locator('input[type=file]')
    .setInputFiles({ name: file, mimeType: 'text/markdown', buffer: Buffer.from(privateText) })
  await chat.getByTitle('Remove · ' + file).waitFor()
  await saved(({ thread }) => thread.draft === draft && thread.attachments?.length === 1)
  await place(1.625, 0.42, 0.46, question)
  await shot('compose')
  assert.equal((await sends()).length, 0)
  await click('Send comment')
  await chat.getByText(answer, { exact: true }).waitFor()
  const state = await saved(
    ({ notes, thread }) => notes.some((n) => n.sent) && thread.messages.length === 2,
  )
  assert.equal(state.notes.length, 2)
  const pin = state.notes.find((n) => n.sent)
  assert.equal(pin.body, question)
  assert.equal(pin.at, 1.625)
  assert(Math.abs(pin.x - 0.42) < 0.01 && Math.abs(pin.y - 0.46) < 0.01)
  const expected = { clip: initial.video.id, id: pin.id, at: 1.625, x: pin.x, y: pin.y }
  assert.deepEqual(state.thread.messages[0].videoMoment, expected)
  assert.deepEqual(state.assets, initial.assets)
  checkDraft(state.thread)
  assert.equal(await message.inputValue(), draft)
  await chat.getByTitle('Remove · ' + file).waitFor()
  const requests = await sends()
  assert.equal(requests.length, 1)
  const [{ provider, model, prompt, images }] = requests
  assert.equal(provider, 'Codex')
  assert.equal(model, 'gpt-6.3-astra')
  for (const secret of [
    draft,
    file,
    privateText,
    local,
    basename(source),
    source,
    'data:image/',
    'data:video/',
    'data:audio/',
  ])
    assert(
      !prompt.includes(secret),
      'The direct comment must exclude local files, drafts, saved notes and inline media',
    )
  const payload = JSON.parse(prompt.trim().split('\n').at(-1))
  assert.equal(payload.videoStudio, true)
  const last = payload.conversation.at(-1)
  assert.equal(last.text, question)
  assert.deepEqual(last.videoMoment, expected)
  assert.equal(payload.attachments.length, 2)
  const metadata = payload.attachments.find((a) => a.kind === 'text')
  assert.notEqual(pin.id, note.id)
  assert.equal(metadata.videoClip, initial.video.id)
  assert.match(metadata.text, /Comment at 0:01\.625 of 0:05\.000/)
  assert(metadata.text.includes((pin.x * 100).toFixed(2) + '% from the left'))
  assert(metadata.text.includes((pin.y * 100).toFixed(2) + '% from the top'))
  assert.match(metadata.text, /One still .*No audio or movie is attached/)
  const still = payload.attachments.find((a) => a.kind === 'image')
  assert(still.preview && still.width > 0 && still.height > 0)
  assert.equal(images.length, 1)
  assert(/^data:image\/(jpeg|png);base64,/.test(images[0]))
  const size = await movie().evaluate(async (video, data) => {
    const image = new Image()
    image.src = data
    await image.decode()
    // Compare downsampled pixels to the actual paused frame, allowing for JPEG conversion.
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 36
    const ctx = canvas.getContext('2d')
    const pixels = (source) => {
      ctx.drawImage(source, 0, 0, 64, 36)
      return ctx.getImageData(0, 0, 64, 36).data
    }
    const sent = pixels(image),
      frame = pixels(video)
    const error = sent.reduce((sum, channel, i) => sum + Math.abs(channel - frame[i]), 0) / sent.length
    if (error > 8) throw Error('The still does not match the commented frame.')
    return [image.naturalWidth, image.naturalHeight]
  }, images[0])
  assert.deepEqual(size, [still.width, still.height])
  const stamp = chat.locator('button.cp-video-moment')
  assert.equal((await stamp.innerText()).trim(), '0:01.625')
  await dismiss()
  await seek(0.25)
  await marker(pin.id).click()
  await at(1.625)
  await popover().getByText(question, { exact: true }).waitFor()
  await shot('comment')
  await dismiss()
  await seek(4.125)
  await stamp.click()
  await at(1.625)
  await popover().getByText(question, { exact: true }).waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 675))
  await page.waitForFunction(() => window.innerWidth <= 960)
  await shot('comment-narrow')
  await page.reload()
  await page.locator('.mq-timeline[data-wave="ready"]').waitFor({ timeout: 30000 })
  await marker(note.id).waitFor()
  await marker(pin.id).waitFor()
  assert.equal(await message.inputValue(), draft)
  await chat.getByTitle('Remove · ' + file).waitFor()
  await marker(note.id).click()
  await at(3.25)
  await popover().getByText(local, { exact: true }).waitFor()
  await click('Resolve comment', popover())
  await marker(note.id).waitFor({ state: 'detached' })
  await stamp.click()
  await at(1.625)
  await click('Resolve comment', popover())
  await marker(pin.id).waitFor({ state: 'detached' })
  const final = await saved(({ notes }) => notes.length === 0)
  checkDraft(final.thread)
  assert.deepEqual(final.thread.messages, state.thread.messages)
  assert.equal((await sends()).length, 1)
  assert.deepEqual(await app.evaluate(() => globalThis.blocked), [])
  assert.deepEqual(errors, [])
  console.log(
    'Verified private saved note, one timestamped comment with one still, draft isolation, marker and chat navigation, reload and resolution offline.',
  )
} finally {
  await app?.close()
  rmSync(home, { recursive: true, force: true })
}
