import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('StudioTimeline splits audio independently, adjusts volume and contrast, and renders cleanly', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-studio-timeline-'))
  let app
  t.after(async () => {
    const proc = app?.process?.()
    await Promise.race([app?.close(), new Promise((r) => setTimeout(r, 2000))])
    try {
      proc?.kill('SIGKILL')
    } catch {}
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const sampleVideo = readFileSync('assets/samples/sorolla-studio-loop.mp4').toString('base64')
  const sampleAudio = readFileSync('assets/samples/sorolla-studio-loop.wav').toString('base64')
  const main = join(dir, 'main.cjs')
  writeFileSync(join(dir, 'fixture.html'), '<!DOCTYPE html><div id="root"></div>')
  writeFileSync(
    main,
    `
    const { app, BrowserWindow } = require('electron')
    app.whenReady().then(() => {
      global.win = new BrowserWindow({
        width: 1120,
        height: 760,
        show: false,
        webPreferences: { sandbox: true, backgroundThrottling: false },
      })
      global.win.loadFile(__dirname + '/fixture.html')
    })
  `,
  )
  const fixture = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import { createRoot } from 'react-dom/client'
      import './src/style.css'
      import './src/appearance.css'
      import { VideoStage } from './src/MediaPanel'
      import { boot, current, update } from './src/store'
      import { artifact } from './src/templates'
      const root = createRoot(document.querySelector('#root'))
      export { current, update }
      export const exports = []
      const mediaData = {}
      export function setMedia(id, data) { mediaData[id] = data }
      window.studio = {
        load: async () => null,
        save: async () => undefined,
        providers: async () => ({}),
        hasElevenKey: async () => true,
        elevenKeySource: async () => 'saved',
        readMedia: async (id) => mediaData[id],
        exportVideo: async (req) => { exports.push(req); return { name: 'Coast.gif', size: 2400000 } },
        onVideoExport: () => () => {},
        showVideoExport: async () => { exports.shown = true },
        onMediaTicket: () => {},
        onDictation: () => () => {},
        mcp: { list: async () => [] },
      }
      export async function start(videoId, audioId) {
        await boot()
        update((s) => {
          const { w } = current(s)
          const film = artifact('video', 'Sorolla Coast')
          w.data.designs.push(film)
          w.active = film.id
          w.media = [
            {
              id: videoId,
              design: film.id,
              frame: film.frames[0].id,
              kind: 'video',
              stage: 'ready',
              duration: 12,
              created: Date.now(),
              prompt: 'Sailboat along the Valencia coast',
              local: { name: 'Coastline.mp4', size: 1200000, converted: false },
              overlays: [
                {
                  id: 'cap-1',
                  text: 'Valencia Coast',
                  x: 0.5,
                  y: 0.82,
                  start: 1,
                  end: 4.5,
                  color: '#ffffff',
                  size: 6,
                  bold: true,
                  align: 'center',
                  background: true,
                },
              ],
            },
            {
              id: audioId,
              design: film.id,
              frame: film.frames[0].id,
              kind: 'speech',
              stage: 'ready',
              duration: 5,
              created: Date.now(),
              prompt: 'Warm voiceover narration',
            },
          ]
          w.activeVideo = { [film.id]: videoId }
        })
        root.render(
          <div style={{ height: '100vh', display: 'flex' }}>
            <VideoStage open={{}} onChat={() => {}} onOpen={() => {}} />
          </div>
        )
      }
    `,
    },
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    outfile: 'fixture.js',
    globalName: 'fixture',
    write: false,
    loader: { '.jpg': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
  })

  app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.waitForURL('**/fixture.html')
  await page.addStyleTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.js')).text })

  const videoId = '11111111-1111-4111-8111-111111111111'
  const audioId = '22222222-2222-4222-8222-222222222222'
  await page.evaluate(
    ([vid, aid, vData, aData]) => {
      fixture.setMedia(vid, 'data:video/mp4;base64,' + vData)
      fixture.setMedia(aid, 'data:audio/wav;base64,' + aData)
      return fixture.start(vid, aid)
    },
    [videoId, audioId, sampleVideo, sampleAudio],
  )
  await page.locator('.studio-timeline').waitFor()
  await page.locator('.st-block-video').waitFor()
  await page.locator('.st-block-audio').waitFor()

  // Seek to ~3.5s, select ONLY the audio block, split it, and lower its volume!
  await page.locator('video[data-clip]').evaluate((el) => {
    el.currentTime = Math.min(2.5, el.duration * 0.45)
  })
  await page.locator('.st-block-audio').first().click()
  await page.getByTitle('Split audio block').waitFor()
  await page.getByTitle('Split audio block').click()
  assert.equal(await page.locator('.st-block-audio').count(), 2)
  assert.equal(await page.locator('.st-block-video').count(), 1)

  // Lower volume on the second audio block to 35%
  await page.getByLabel('Audio block volume').fill('35')
  await page.getByLabel('Audio block volume').dispatchEvent('change')
  await page.locator('.st-context').getByText('35%').waitFor()

  // Add the voiceover audio track from project audio
  await page.getByTitle('Add audio track').click()
  await page.getByTitle('Warm voiceover narration').click()
  await page.locator('.st-block-mix').waitFor()

  // Adjust contrast & saturation via the Look popover
  await page.getByTitle('Look and color adjustments').click()
  await page.getByLabel('Contrast').fill('1.25')
  await page.getByLabel('Contrast').dispatchEvent('change')
  const filter = await page.locator('video[data-clip]').evaluate((el) => el.style.filter)
  assert.match(filter, /contrast\(1\.250?\)/)
  await page.keyboard.press('Escape')

  // Capture light & dark screenshots for visual inspection if requested
  if (process.env.SOROLLA_VIDEO_SHOTS) {
    await page.locator('.st-block-audio').nth(1).click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(process.env.SOROLLA_VIDEO_SHOTS, 'video-timeline-light.png') })
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    await page.waitForTimeout(250)
    await page.screenshot({ path: join(process.env.SOROLLA_VIDEO_SHOTS, 'video-timeline-dark.png') })
    await page.evaluate(() => {
      delete document.documentElement.dataset.theme
    })
  }

  // Now cut ONLY the selected audio block and confirm video stays completely intact!
  await page.locator('.st-block-audio').nth(1).click()
  await page.getByTitle('Cut audio block').click()
  assert.equal(await page.locator('.st-block-audio').count(), 1)
  assert.equal(await page.locator('.st-block-video').count(), 1)

  // The sheet offers each format its own options and keeps the edits
  await page.getByTitle('Export video').click()
  const sheet = page.getByRole('dialog', { name: 'Export video' })
  await sheet.getByLabel('Encoding').selectOption('hevc')
  await sheet.getByLabel('Quality').selectOption('low')
  await sheet.getByRole('button', { name: 'Audio' }).click()
  assert.equal(await sheet.getByLabel('Resolution').count(), 0)
  await sheet.getByRole('button', { name: 'MP4' }).click()
  assert.equal(await sheet.getByLabel('Encoding').inputValue(), 'hevc')
  await sheet.getByRole('button', { name: 'GIF' }).click()
  await sheet.getByLabel('Size').selectOption('360')
  await sheet.getByTitle('Choose where to save').click()
  await page.waitForFunction(() => fixture.exports.length === 1)
  const exported = await page.evaluate(() => fixture.exports[0])
  assert.equal(exported.sourceAudio.length, 1)
  assert.equal(exported.mix.length, 1)
  assert.equal(exported.adjust.contrast, 1.25)
  assert.deepEqual(exported.output, { format: 'gif', side: 360, fps: 15 })
  await sheet.getByText('Coast.gif').waitFor()
  await sheet.getByTitle('Show in Finder').click()
  assert.equal(await page.evaluate(() => fixture.exports.shown), true)
  await sheet.getByTitle('Done').click()
  await sheet.waitFor({ state: 'detached' })

  assert.deepEqual(errors, [])
})
