import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('ElevenLabs generation widgets and video previews render and work in light and dark themes', async (t) => {
  let app
  let proc
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-media-widgets-'))
  t.after(async () => {
    try {
      await Promise.race([app?.close(), new Promise((r) => setTimeout(r, 2000))])
    } catch {}
    try {
      proc?.kill('SIGKILL')
    } catch {}
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })

  const videoBase64 = readFileSync(join(process.cwd(), 'assets/samples/sorolla-studio-loop.mp4')).toString(
    'base64',
  )
  const audioBase64 = readFileSync(join(process.cwd(), 'assets/samples/sorolla-studio-loop.wav')).toString(
    'base64',
  )

  const main = join(dir, 'main.cjs')
  writeFileSync(
    join(dir, 'fixture.html'),
    '<!DOCTYPE html><html><body style="margin:0;overflow:hidden"><div id="root"></div></body></html>',
  )
  writeFileSync(
    main,
    `
    const {app,BrowserWindow}=require("electron")
    app.whenReady().then(()=>{
      global.win=new BrowserWindow({
        width:1180,
        height:1420,
        show:false,
        webPreferences:{sandbox:true,backgroundThrottling:false}
      })
      global.win.loadFile(__dirname+'/fixture.html')
    })
  `,
  )

  const fixture = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import './src/style.css'
      import './src/appearance.css'
      import {ChatPanel} from './src/ChatPanel'
      import {AudioTake, GeneratingStage, InlineVideoPreview} from './src/MediaWidgets'
      import {boot,current,update} from './src/store'
      import {setPreferences} from './src/preferences'

      export const opened = []
      window.addEventListener('open-media', e => opened.push(e.detail))

      const mediaMap = new Map()
      export function setSampleMedia(videoUrl, audioUrl) {
        mediaMap.set('job-audio-ready', audioUrl)
        mediaMap.set('job-video-ready', videoUrl)
        mediaMap.set('job-render-ready', videoUrl)
      }

      let connected = true
      window.studio = {
        onDictation: () => () => {},
        providers: async () => ({}),
        load: async () => null,
        save: async () => {},
        hasElevenKey: async () => connected,
        elevenKeySource: async () => connected ? 'saved' : '',
        elevenKey: async v => { connected = !!v },
        readMedia: async id => mediaMap.get(id) || mediaMap.get('job-audio-ready'),
        downloadMedia: async id => { window.savedTake = id; return true },
        ask: async () => '',
        generateMedia: async (id, request) => { window.generated = {id, request} },
      }

      export async function start(mode) {
        await boot()
        setPreferences({ chatWidth: 400 })
        update(s => {
          const { w, d, c } = current(s)
          d.kind = 'video'
          d.name = 'Mediterranean Launch Film'
          const frame = d.frames[0].id
          if (mode === 'generating') {
            w.media = [
              {
                id: 'job-audio-gen',
                design: d.id,
                frame,
                kind: 'music',
                prompt: 'Warm Mediterranean acoustic guitar with soft Rhodes chords and subtle ocean air',
                duration: 18,
                created: Date.now() - 4000,
                stage: 'generating',
                origin: { chat: c.id, message: 1 },
              },
              {
                id: 'job-video-gen',
                design: d.id,
                frame,
                kind: 'video',
                prompt: 'Golden-hour drone glide over terracotta rooftops toward a sunlit harbour, 35mm cinema lens',
                duration: 6,
                aspectRatio: '16:9',
                resolution: '1080p',
                created: Date.now() - 3000,
                stage: 'generating',
                origin: { chat: c.id, message: 2 },
              },
            ]
            c.messages = [
              {
                role: 'assistant',
                provider: 'Claude',
                model: 'claude-sonnet-4-6',
                text: 'Here is a voiceover draft ready to generate with ElevenLabs:',
                media: {
                  kind: 'speech',
                  prompt: 'Crafted by the sea. Designed to move as fast as your ideas.',
                  voice: 'Eldrin',
                  frame,
                },
              },
              {
                role: 'assistant',
                provider: 'Claude',
                model: 'claude-sonnet-4-6',
                text: 'Composing your background score now:',
                media: {
                  kind: 'music',
                  prompt: 'Warm Mediterranean acoustic guitar with soft Rhodes chords and subtle ocean air',
                  duration: 18,
                  frame,
                },
              },
              {
                role: 'assistant',
                provider: 'Claude',
                model: 'claude-sonnet-4-6',
                text: 'Generating your Veo 3.1 establishing shot:',
                media: {
                  kind: 'video',
                  prompt: 'Golden-hour drone glide over terracotta rooftops toward a sunlit harbour, 35mm cinema lens',
                  duration: 6,
                  aspectRatio: '16:9',
                  resolution: '1080p',
                  frame,
                },
              },
            ]
          } else {
            w.media = [
              {
                id: 'job-audio-ready',
                design: d.id,
                frame,
                kind: 'speech',
                voice: 'Eldrin',
                prompt: 'Welcome to Valencia at golden hour — light, craft, and motion in one studio.',
                duration: 6,
                created: Date.now() - 2000,
                stage: 'ready',
                origin: { chat: c.id, message: 0 },
              },
              {
                id: 'job-video-ready',
                design: d.id,
                frame,
                kind: 'video',
                prompt: 'Sunlit sailboat cutting smoothly across turquoise Mediterranean water at dawn',
                duration: 6,
                aspectRatio: '16:9',
                resolution: '1080p',
                created: Date.now() - 1000,
                stage: 'ready',
                origin: { chat: c.id, message: 1 },
              },
              {
                id: 'job-render-ready',
                design: d.id,
                frame,
                kind: 'video',
                prompt: 'Hero title reveal',
                duration: 6,
                created: Date.now() - 500,
                stage: 'ready',
                motion: { name: 'Blue Hour Title Reveal', html: '<div data-sorolla-3d></div>', provider: 'Sorolla' },
              },
            ]
            w.activeVideo = { [d.id]: 'job-video-ready' }
            c.messages = [
              {
                role: 'assistant',
                provider: 'Claude',
                model: 'claude-sonnet-4-6',
                text: 'Your narration track is ready to preview or drop onto the timeline:',
                media: {
                  kind: 'speech',
                  prompt: 'Welcome to Valencia at golden hour — light, craft, and motion in one studio.',
                  voice: 'Eldrin',
                  frame,
                },
              },
              {
                role: 'assistant',
                provider: 'Claude',
                model: 'claude-sonnet-4-6',
                text: 'Your ElevenLabs Veo 3.1 clip is ready:',
                media: {
                  kind: 'video',
                  prompt: 'Sunlit sailboat cutting smoothly across turquoise Mediterranean water at dawn',
                  duration: 6,
                  aspectRatio: '16:9',
                  resolution: '1080p',
                  frame,
                },
              },
              {
                role: 'assistant',
                provider: 'Claude',
                model: 'claude-sonnet-4-6',
                text: 'Rendered your native 3D scene clip:',
                renderId: 'job-render-ready',
              },
            ]
          }
        })

        const noop = () => {}
        const root = document.querySelector('#root')
        if (!window.__root) window.__root = createRoot(root)
        window.__root.render(
          <div
            className="showcase-wrap"
            style={{
              display: 'inline-flex',
              width: 432,
              height: 1360,
              background: 'var(--ui-bg, #f4f5f7)',
              padding: 16,
              boxSizing: 'border-box',
            }}
          >
            <div
              className="showcase-panel"
              style={{
                width: 400,
                height: '100%',
                borderRadius: 14,
                overflow: 'hidden',
                border: '1px solid var(--ui-border, #e2e4e8)',
                boxShadow: '0 10px 32px #00000018',
                display: 'flex',
              }}
            >
              <ChatPanel
                waitingForDesign={false}
                chatOnly={false}
                openArtifact={(...args) => opened.push({ artifact: args })}
                pins={[]}
                setPins={noop}
                clearSelection={noop}
                close={noop}
                settings={noop}
                rename={noop}
              />
            </div>
          </div>
        )
      }
      export function longFeed() {
        window.reads = []
        window.decodes = 0
        const read = window.studio.readMedia
        window.studio.readMedia = (id) => {
          window.reads.push(id)
          return read(id)
        }
        const decode = OfflineAudioContext.prototype.decodeAudioData
        OfflineAudioContext.prototype.decodeAudioData = function(...args) {
          window.decodes++
          return decode.apply(this, args)
        }
        window.__root.render(
          <div className="cp-chat" style={{width:380,height:270}}>
            <div className="cp-feed" style={{display:'block',padding:0,overflow:'auto',height:270}}>
              {Array.from({ length: 60 }, (_, i) =>
                <div key={i} style={{height:160}}>
                  <AudioTake job={{id:'long-'+i, duration:5}} selected={false} select={() => {}} />
                  <GeneratingStage stage="generating" kind="speech" />
                </div>
              )}
            </div>
          </div>
        )
      }
      export function manyVideos() {
        window.reads = []
        window.__root.render(
          <div className="cp-chat" style={{width:380,height:270}}>
            <div className="cp-feed" style={{display:'block',padding:0,overflow:'auto',height:270}}>
              {Array.from({ length: 30 }, (_, i) =>
                <div key={'video-'+i} style={{height:250}}>
                  <InlineVideoPreview job={{id:'job-video-ready'}} onOpen={() => {}} />
                </div>
              )}
            </div>
          </div>
        )
      }
      export function setTheme(theme) {
        document.documentElement.dataset.theme = theme
      }
      export function scrollFeed(top) {
        const feed = document.querySelector('.cp-feed')
        if (feed) feed.scrollTop = top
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
  proc = app.process()
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  await page.waitForURL('**/fixture.html')
  await page.addStyleTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.js')).text })
  await page.evaluate(
    ([v, a]) => fixture.setSampleMedia('data:video/mp4;base64,' + v, 'data:audio/wav;base64,' + a),
    [videoBase64, audioBase64],
  )

  const contextDir = join(process.cwd(), '.context')
  mkdirSync(contextDir, { recursive: true })

  // 1) Generating & Draft states
  await page.evaluate(() => fixture.start('generating'))
  await page.locator('.mw-stage-audio').waitFor()
  await page.locator('.mw-stage-video').waitFor()
  await page.evaluate(() => fixture.scrollFeed(0))
  await page.waitForTimeout(300)

  const wrap = page.locator('.showcase-wrap')
  await page.evaluate(() => fixture.setTheme('light'))
  await page.waitForTimeout(150)
  await wrap.screenshot({ path: join(contextDir, 'elevenlabs-generating-light.png') })

  await page.evaluate(() => fixture.setTheme('dark'))
  await page.waitForTimeout(150)
  await wrap.screenshot({ path: join(contextDir, 'elevenlabs-generating-dark.png') })

  assert.equal(await page.locator('.mw-stage-audio').count(), 1)
  assert.equal(await page.locator('.mw-stage-video').count(), 1)

  // 2) Ready Audio & Video Previews
  await page.evaluate(() => fixture.start('previews'))
  await page.locator('.mw-audio').waitFor()
  await page.locator('.mw-video video').waitFor()
  await page.locator('.cp-clip-preview canvas').waitFor()

  await page.waitForFunction(() => {
    const v = document.querySelector('.mw-video video')
    const a = document.querySelector('.mw-audio audio')
    const c = document.querySelector('.cp-clip-preview canvas')
    return v && v.readyState >= 2 && a && a.readyState >= 1 && c && c.width > 0
  })
  await page.waitForTimeout(400)

  // Verify interactive inline audio player controls
  const playAudio = page.locator('.mw-audio-play')
  await playAudio.click()
  await page.waitForFunction(() => document.querySelector('.mw-audio')?.dataset.playing === 'true')
  await playAudio.click()
  await page.waitForFunction(() => !document.querySelector('.mw-audio')?.dataset.playing)

  // Verify interactive inline video preview play/pause
  const playVideo = page.locator('.mw-video-play')
  await playVideo.click()
  await page.waitForFunction(() => document.querySelector('.mw-video')?.dataset.playing === 'true')
  await page.locator('.mw-video-mute').waitFor()
  await playVideo.click()
  await page.waitForFunction(() => !document.querySelector('.mw-video')?.dataset.playing)

  await page.evaluate(() => fixture.scrollFeed(0))
  await page.waitForTimeout(200)

  await page.evaluate(() => fixture.setTheme('light'))
  await page.waitForTimeout(150)
  await wrap.screenshot({ path: join(contextDir, 'elevenlabs-previews-light.png') })

  await page.evaluate(() => fixture.setTheme('dark'))
  await page.waitForTimeout(150)
  await wrap.screenshot({ path: join(contextDir, 'elevenlabs-previews-dark.png') })

  assert.equal(await page.locator('.mw-audio').count(), 1)
  assert.equal(await page.locator('.mw-video').count(), 1)
  assert.equal(await page.locator('.cp-render .cp-clip-tag').innerText(), '3D Scene')
  await page.getByTitle('Regenerate audio').click()
  const takes = page.locator('.mw-audio')
  await takes.nth(1).waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.mw-audio audio').length === 2)
  const { id, request } = await page.evaluate(() => window.generated)
  assert.equal(request.voice, 'Eldrin')
  assert.match(request.prompt, /Welcome to Valencia/)
  assert.equal(await takes.first().getAttribute('data-selected'), 'true')
  await takes.first().getByTitle('Save file').click()
  assert.equal(await page.evaluate(() => window.savedTake), id)
  await takes.nth(1).getByTitle('Play audio').click()
  assert.equal(await takes.nth(1).getAttribute('data-selected'), 'true')
  await takes.first().getByTitle('Play audio').click()
  await page.waitForFunction(() => document.querySelectorAll('.mw-audio[data-playing]').length === 1)
  assert.ok(
    await takes
      .nth(1)
      .locator('audio')
      .evaluate((a) => a.paused),
  )
  await takes.first().getByTitle('Pause audio').click()
  await takes.nth(1).getByRole('slider').press('ArrowRight')
  assert.ok(Number(await takes.nth(1).getByRole('slider').getAttribute('aria-valuenow')) >= 1)
  await page.getByTitle('Open in queue').click()
  assert.equal(await page.evaluate(() => fixture.opened.at(-1).jobId), 'job-audio-ready')
  await page
    .locator('[data-kind="speech"]')
    .screenshot({ path: join(contextDir, 'elevenlabs-takes-dark.png') })

  // The feed plus its prefetch margin only reaches three of sixty players.
  // Visiting the other end should release untouched players. Scrolling back
  // should not trigger another disk read or repeat the audio analysis.
  await page.evaluate(() => fixture.longFeed())
  const rows = page.locator('.cp-feed > div')
  const measured = (index) => rows.nth(index).locator('.mw-audio-wave svg:first-child path')
  async function ready(index) {
    await rows.nth(index).locator('.mw-stage[data-animated]').waitFor()
    await page.waitForFunction((i) => {
      const row = document.querySelectorAll('.cp-feed > div')[i]
      return row?.querySelector('.mw-audio-wave path')?.getBBox().height > 10
    }, index)
  }
  await Promise.all([0, 1, 2].map(ready))
  assert.equal(await page.locator('.mw-audio audio').count(), 3)
  assert.equal(await page.locator('.mw-stage[data-animated]').count(), 3)
  assert.deepEqual(await page.evaluate(() => [window.reads.length, window.decodes]), [3, 3])
  assert.equal(await rows.first().locator('.mw-audio-wave svg > *').count(), 2)
  const firstWave = await measured(0).getAttribute('d')
  await page.evaluate(() => fixture.scrollFeed(1e6))
  await Promise.all([57, 58, 59].map(ready))
  await measured(0).waitFor({ state: 'detached' })
  assert.equal(await page.locator('.mw-audio audio').count(), 3)
  const afterJump = await page.evaluate(() => [window.reads.length, window.decodes])
  assert.deepEqual(afterJump, [6, 6])
  await page.evaluate(() => fixture.scrollFeed(0))
  await Promise.all([0, 1, 2].map(ready))
  assert.equal(await measured(0).getAttribute('d'), firstWave)
  assert.deepEqual(await page.evaluate(() => [window.reads.length, window.decodes]), afterJump)
  await rows.first().getByTitle('Play audio').click()
  await rows.first().getByTitle('Pause audio').waitFor()
  await page.evaluate(() => fixture.scrollFeed(1e6))
  await measured(2).waitFor({ state: 'detached' })
  assert.ok(
    await rows
      .first()
      .locator('audio')
      .evaluate((a) => !a.paused),
  )
  await page.evaluate(() => fixture.scrollFeed(0))
  await rows.first().getByTitle('Pause audio').click()

  // Unplayed videos release their decoder on scroll. A playing one stays.
  await page.evaluate(() => fixture.manyVideos())
  await rows.nth(1).locator('video').waitFor()
  assert.equal(await page.locator('.mw-video video').count(), 2)
  assert.equal(await page.evaluate(() => window.reads.length), 2)
  await rows.first().getByTitle('Play preview').click()
  await rows.first().getByTitle('Pause preview').waitFor()
  await page.evaluate(() => fixture.scrollFeed(1e6))
  await rows.last().locator('video').waitFor()
  await rows.nth(1).locator('video').waitFor({ state: 'detached' })
  assert.ok(
    await rows
      .first()
      .locator('video')
      .evaluate((v) => !v.paused),
  )
  assert.equal(await page.locator('.mw-video video').count(), 3)
  assert.equal(await page.evaluate(() => window.reads.length), 4)
})
