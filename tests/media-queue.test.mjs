import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, realpathSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { bundle } from '../scripts/bundle.mjs'
import { openForma } from '../scripts/library-fixture.mjs'

const shots = process.env.SOROLLA_MEDIA_SHOTS === '1'
const fixture = String.raw`
const fs=require('node:fs'),path=require('node:path')
const home=process.env.CODEX_HOME
if(process.argv[2]==='--version'){ console.log('codex-cli 0.179.0');process.exit() }
if(process.argv[2]==='login'){ console.error('Logged in using ChatGPT');process.exit() }
const prompt=JSON.parse(fs.readFileSync(0,'utf8'))
fs.appendFileSync(path.join(home,'briefs'),JSON.stringify(prompt)+'\\n')
const thread=require('node:crypto').randomUUID()
const dir=path.join(home,'generated_images',thread)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'call_test.png'),fs.readFileSync(path.join(home,'fixture.png')))
for(const event of [{type:'thread.started',thread_id:thread},{type:'turn.started'},{type:'item.started',item:{type:'tool_call',tool:'image_generation',id:'item_1'}},{type:'item.completed',item:{type:'tool_call',tool:'image_generation',id:'item_1'}},{type:'turn.completed'}]) console.log(JSON.stringify(event))
`
const videoPrompt =
  'A slow 3D orbit around a black vinyl record with a vermilion label. Warm studio light. A soft crackle as the needle drops.'
const photoPrompt = 'A black vinyl record with a red center label on ivory paper.'
// Render a test clip from scratch. No library media or live provider access.
async function createFixtures() {
  const c = document.createElement('canvas')
  c.width = 800
  c.height = 450
  const p = c.getContext('2d')
  const stream = c.captureStream(24)
  const recorder = new MediaRecorder(stream, { mimeType: 'video/mp4;codecs="avc1.42E01E"' })
  const done = new Promise((res, rej) => {
    recorder.ondataavailable = (e) => res(e.data)
    recorder.onerror = rej
  })
  recorder.start()
  for (let n = 0; n < 21; n++) {
    p.fillStyle = '#efe5d2'
    p.fillRect(0, 0, c.width, c.height)
    p.save()
    p.translate(400, 220)
    p.scale(1, 0.82)
    p.rotate(n * 0.05)
    p.beginPath()
    p.arc(0, 0, 226, 0, 7)
    p.fillStyle = '#171612'
    p.shadowOffsetY = 14
    p.shadowBlur = 18
    p.shadowColor = '#43332477'
    p.fill()
    p.shadowColor = 'transparent'
    for (let i = 220; i > 90; i -= 4) {
      p.beginPath()
      p.arc(0, 0, i, 0, 7)
      p.strokeStyle = '#ffffff22'
      p.lineWidth = 1
      p.stroke()
    }
    p.fillStyle = '#ff4813'
    p.beginPath()
    p.arc(0, 0, 82, 0, 7)
    p.fill()
    p.fillStyle = '#1b1715'
    p.font = 'bold 27px Helvetica'
    p.textAlign = 'center'
    p.fillText('Forma', 0, -32)
    p.beginPath()
    p.arc(0, 0, 7, 0, 7)
    p.fill()
    p.restore()
    await new Promise((resolve) => setTimeout(resolve, 52))
  }
  recorder.stop()
  const blob = await done
  stream.getTracks().forEach((t) => t.stop())
  const video = await new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.readAsDataURL(blob)
  })
  return [c.toDataURL(), video]
}
test('packaged-compatible media queue, chat review, approvals, cancellation, placement and offline restart', async (t) => {
  const profile = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-media-queue-')))
  const cli = join(profile, 'codex')
  writeFileSync(cli, '#!' + process.execPath + '\n' + fixture, { mode: 0o700 })
  let app, page
  const errors = []
  t.after(async () => {
    await app?.close()
    rmSync(profile, { recursive: true, force: true })
  })
  const btn = (name) => page.getByTitle(name, { exact: true }).first()
  const click = (name) => btn(name).click()
  const dialog = () => page.locator('.mq-panel')
  const shot = async (name) => {
    if (!shots) return
    await page.mouse.move(380, 99)
    await page.waitForTimeout(360)
    await page.screenshot({ path: 'screenshots/' + name + '.png', scale: 'css' })
  }
  const state = () =>
    JSON.parse(readFileSync(join(profile, 'studio.json'), 'utf8')).projects[0].workspaces[0]
  // The renderer coalesces writes. Assert the committed file before stopping
  // a remotely accepted job or modifying a newly inserted layer.
  async function persisted(ready) {
    const until = Date.now() + 7500
    while (!ready(state()) && Date.now() < until) await delay(50)
    assert.ok(ready(state()), 'Timed out waiting for the saved media state')
  }
  async function launch() {
    app = await _electron.launch({
      ...(shots ? { executablePath: resolve(bundle, 'Contents/MacOS/Sorolla') } : {}),
      args: [...(shots ? [] : ['.']), '--user-data-dir=' + profile],
      env: {
        SOROLLA_TEST_HOME: profile,
        PATH: '/usr/bin:/bin',
        HOME: profile,
        CODEX_HOME: profile,
        SOROLLA_CODEX: cli,
        SOROLLA_GEMINI: cli + '-missing',
        SOROLLA_CLAUDE: cli + '-missing',
        SOROLLA_COPILOT: cli + '-missing',
        SOROLLA_OPENCODE: cli + '-missing',
        SOROLLA_VIBE: cli + '-missing',
        ELEVENLABS_API_KEY: 'synthetic-fixture',
      },
    })
    page = await app.firstWindow()
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => errors.push(e.message))
    await app.evaluate(
      ({ app, ipcMain, dialog, BrowserWindow }, args) => {
        if (app.getPath('userData') !== args.profile) throw Error('Isolation failed')
        const w = BrowserWindow.getAllWindows()[0]
        w.webContents.setBackgroundThrottling(false)
        if (!args.shots) w.hide()
        ipcMain.removeHandler('ask')
        ipcMain.handle('ask', async (_e, _id, _name, prompt) => {
          if (prompt.includes('data:image') || prompt.includes('data:video'))
            throw Error('Unexpected raw media')
          return JSON.stringify({
            answer:
              'I prepared a six-second product shot. Review the camera movement and sound before generating.',
            media: { kind: 'video', prompt: args.prompt, duration: 6 },
          })
        })
        globalThis.events = []
        globalThis.fetch = async (url, options) => {
          const u = new URL(url)
          globalThis.events.push([u.pathname, options.method])
          if (u.hostname === 'storage.googleapis.com')
            return new Response(Buffer.from(globalThis.clip, 'base64'), {
              headers: { 'content-type': 'video/mp4' },
            })
          if (u.hostname !== 'api.elevenlabs.io') throw Error('Unexpected request')
          if (u.pathname === '/v1/flows/video')
            return Response.json({ status: 'pending', id: 'fixture-video' })
          if (u.pathname === '/v1/flows/video/fixture-video')
            return Response.json({
              status: 'completed',
              id: 'fixture-video',
              content_mime_type: 'video/mp4',
              content_url: 'https://storage.googleapis.com/test-bucket/clip.mp4?signature=synthetic',
            })
          if (u.pathname.startsWith('/v1/text-to-speech/'))
            return new Response(
              Buffer.concat(
                Array(70).fill(Buffer.concat([Buffer.from([255, 251, 144, 192]), Buffer.alloc(413)])),
              ),
              { headers: { 'content-type': 'audio/mpeg' } },
            )
          throw Error('Unsupported request')
        }
        dialog.showSaveDialog = async () => ({ filePath: args.profile + '/saved.mp4', canceled: false })
      },
      { profile, shots, prompt: videoPrompt },
    )
    await openForma(page)
    await page.locator('.board iframe').first().waitFor()
  }
  await launch()
  // Unreadable saved keys must not throw, leak raw Electron errors, or
  // silently charge the environment account instead.
  await app.evaluate(({ safeStorage }) => {
    globalThis.restoreDecrypt = safeStorage.decryptString
    safeStorage.decryptString = () => {
      throw Error('safeStorage.decryptString failed')
    }
  })
  writeFileSync(join(profile, 'eleven.enc'), 'unreadable')
  assert.equal(await page.evaluate(() => window.studio.hasElevenKey()), false)
  assert.equal(await page.evaluate(() => window.studio.elevenKeySource()), 'locked')
  assert.equal(readFileSync(join(profile, 'eleven.enc'), 'utf8'), 'unreadable')
  await page.evaluate(() => window.studio.elevenKey(''))
  await app.evaluate(({ safeStorage }) => {
    safeStorage.decryptString = globalThis.restoreDecrypt
  })
  assert.equal(await page.evaluate(() => window.studio.elevenKeySource()), 'environment')
  const [image, video] = await page.evaluate(createFixtures)
  writeFileSync(join(profile, 'fixture.png'), image.split(',')[1], 'base64')
  await app.evaluate((_, clip) => {
    globalThis.clip = clip
  }, video.split(',')[1])
  await shot('studio')
  await page
    .getByLabel('Message', { exact: true })
    .fill('Generate a 3D video of a record turning with Veo, with a little surface noise.')
  await page.getByLabel('Message', { exact: true }).press('Enter')
  await btn('Review video options').waitFor()
  await shot('media-chat')
  await click('Review video options')
  assert.equal(await dialog().getByLabel('Media prompt').inputValue(), videoPrompt)
  assert.equal(await dialog().getByLabel('Video length').inputValue(), '6')
  assert.deepEqual(await app.evaluate(() => globalThis.events), [])
  await shot('media-create')
  await dialog().getByTitle('Generate with ElevenLabs', { exact: true }).click()
  await persisted((workspace) => workspace.media?.[0]?.remoteId === 'fixture-video')
  assert.equal(state().media[0].remoteId, 'fixture-video')
  await click('Create media')
  await dialog().getByLabel('Media prompt').fill('Alternative sleeve artwork')
  await click('Add to queue')
  await dialog().getByText('Queued', { exact: true }).waitFor()
  await click('Stop job')
  assert.equal(existsSync(join(profile, 'briefs')), false)
  await click(videoPrompt)
  await click('Stop job')
  await click('Check video status')
  await dialog().locator('video').waitFor()
  const events = await app.evaluate(() => globalThis.events)
  assert.equal(events.filter((x) => x[1] === 'POST').length, 1)
  await dialog()
    .locator('video')
    .evaluate(async (el) => {
      el.muted = true
      await el.play()
      el.pause()
      el.currentTime = 0.5
    })
  await dialog().getByText('at 0:00.5').waitFor()
  await dialog().getByLabel('Changes', { exact: false }).fill('Hold the camera a little longer here.')
  await shot('media-video')
  await click('Save original')
  await page.waitForTimeout(120)
  assert.equal(readFileSync(join(profile, 'saved.mp4')).toString('base64'), video.split(',')[1])
  await click('Attach frame for a variation in chat')
  await dialog().waitFor({ state: 'hidden' })
  await persisted((workspace) => workspace.chats[0].attachments?.length === 2)
  assert.match(state().chats[0].attachments[0].text, /Hold the camera/)
  assert.equal(state().chats[0].messages.length, 2)
  await click('View video')
  await click('Insert as new layer')
  await page.locator('.board').first().frameLocator('iframe').locator('video').waitFor()
  await persisted((workspace) => workspace.data.assets.at(-1)?.data?.startsWith('@media('))
  assert.match(state().data.assets.at(-1).data, /^@media\(/)
  await click('Undo')
  await page
    .locator('.board')
    .first()
    .frameLocator('iframe')
    .locator('video')
    .waitFor({ state: 'detached' })
  await click('Redo')
  await page.locator('.board').first().frameLocator('iframe').locator('video').waitFor()
  await page.getByTitle('Chat tools', { exact: true }).click()
  await page.getByTitle('Generate media').click()
  await dialog().getByLabel('Media prompt').fill(photoPrompt)
  await click('Add to queue')
  await dialog()
    .locator('.mq-player img')
    .waitFor()
    .catch(async (e) => {
      console.error(await dialog().innerText())
      throw e
    })
  assert.match(readFileSync(join(profile, 'briefs'), 'utf8'), /black vinyl record/)
  await click('Create variation')
  await btn('Remove reference').waitFor()
  await click('Add to queue')
  await dialog()
    .locator('.mq-player img')
    .waitFor()
    .catch(async (e) => {
      console.error(await dialog().innerText())
      throw e
    })
  assert.match(readFileSync(join(profile, 'briefs'), 'utf8'), /"referenceAttached":true/)
  await click('Insert as new layer')
  await page
    .locator('.board')
    .first()
    .frameLocator('iframe')
    .locator('img[alt="Generated image"]')
    .waitFor()
  const preview = page
    .locator('.board')
    .first()
    .frameLocator('iframe')
    .locator('img[alt="Generated image"]')
  const box = await preview.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await click('Review media')
  await dialog().locator('.mq-player img').waitFor()
  await page.keyboard.press('Escape')
  await click('Version history')
  await btn('Preview version 4').waitFor()
  await click('Preview version 1')
  await click('Compare with current')
  await shot('versions-comparison')
  await page.keyboard.press('Escape')
  await app.close()
  await launch()
  await page.locator('.sidebar-footer .usage-trigger').waitFor()
  await page.locator('.board').first().frameLocator('iframe').locator('video').waitFor()
  await page
    .locator('.board')
    .first()
    .frameLocator('iframe')
    .locator('img[alt="Generated image"]')
    .waitFor()
  await page.getByTitle('Chat tools', { exact: true }).click()
  await page.getByTitle('Media queue').click()
  await page.getByTitle(photoPrompt).first().click()
  await dialog()
    .locator('.mq-player img')
    .waitFor()
    .catch(async (e) => {
      console.error(await dialog().innerText())
      throw e
    })
  assert.equal(state().media.length, 4)
  assert.deepEqual(await app.evaluate(() => globalThis.events), [])
  assert.deepEqual(errors, [])
})
