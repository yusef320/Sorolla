// The same offline browser and local clip as studio-regression. No desktop or provider.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { withStudio } from './studio-regression.mjs'

const desktop = { width: 1500, height: 960 }
const compact = { width: 940, height: 660 } // Minimum desktop window size.

async function closeTabs(page) {
  assert.equal(await page.getByTitle('Close preview', { exact: true }).count(), 0)
  const tabs = page.locator('.scrolltabs .tab')
  for (let count = await tabs.count(); count > 0; count--) {
    await page.locator('.scrolltabs .chosen .close-tab').click()
    if (count > 1) assert.equal(await tabs.count(), count - 1)
  }
  await page.locator('.chat-only').waitFor()
}

await withStudio(async ({ page, click, shot, saved, turns, reply }) => {
  const bytes = readFileSync('assets/samples/sorolla-studio-loop.mp4')
  const loadClip = () =>
    page.evaluate(
      ({ data, size }) => {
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
        })
      },
      { data: bytes.toString('base64'), size: bytes.length },
    )
  await loadClip()
  // Standalone imports in the media sheet share the player too.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('open-media')))
  const sheet = page.getByRole('dialog', { name: 'Media queue' })
  await click('Import video or audio', sheet)
  await click('Preview video full screen', sheet)
  await page.getByRole('dialog', { name: 'Full screen video' }).waitFor()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.fullscreenElement && !document.querySelector('.mq-cinema'))
  assert.ok(await sheet.isVisible())
  await click('Close', sheet)
  const initial = await saved()
  initial.d.kind = 'video'
  initial.w.media = []
  await page.evaluate((state) => window.studio.save(JSON.stringify(state)), initial.state)
  await page.reload()
  await loadClip()
  const stage = page.getByRole('main', { name: 'Video project' })
  await click('Import video or audio', stage)
  const video = stage.locator('.mq-picture video')
  await stage.locator('.mq-filmstrip[data-state="ready"]').waitFor({ timeout: 20000 })
  await stage.locator('.st-block-audio .mq-envelope').first().waitFor()
  await video.evaluate((v) => v.pause())
  await click('Play', stage)
  await stage.getByTitle('Pause', { exact: true }).waitFor()
  await click('Pause', stage)
  await stage.getByTitle('Play', { exact: true }).waitFor()
  await video.evaluate(async (v) => {
    v.pause()
    const sought = new Promise((done) => v.addEventListener('seeked', done, { once: true }))
    v.currentTime = 2.625
    await sought
  })

  const failures = []
  async function check(label) {
    await stage.locator('.mq-filmstrip[data-state="ready"]').waitFor({ timeout: 20000 })
    assert.equal(await stage.locator('.st-bar').count(), 1)
    assert.equal(await stage.locator('button:is([title="Play"],[title="Pause"]):visible').count(), 1)
    assert.equal(await video.evaluate((v) => v.controls), false)
    const problems = await stage.evaluate(async (root) => {
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const errors = []
      const outer = root.getBoundingClientRect()
      const rect = (selector) => root.querySelector(selector).getBoundingClientRect()
      const mid = (box) => box.x + box.width / 2
      const play = rect('.st-play')
      if (Math.abs(mid(play) - mid(rect('.mq-picture video'))) > 1)
        errors.push('Play should stay centered under the video')
      if (Math.abs(mid(play) - mid(rect('.st-grid'))) > 1)
        errors.push('Play and timeline centers do not match')
      if (play.width < 32 || Math.abs(play.width - play.height) > 1)
        errors.push('Play target too small or distorted')
      const left = play.left - rect('.st-playback button:first-child').right
      const right = rect('.st-playback button:last-child').left - play.right
      if (Math.abs(left - right) > 1 || Math.min(left, right) < 2)
        errors.push('Insufficient or uneven spacing around Play')
      const regions = '.mq-film-bar,.mq-picture video,.st-bar,.st-grid,.st-edit,.st-caption-panel'
      const tools =
        ':is(.mq-film-bar,.st-bar,.st-edit,.st-caption-panel) :is(button,input,textarea,select),.ft-time'
      // Inspect regions and their individual controls separately. Leave the playhead
      // and the caption on top of the picture out of overlap comparisons.
      for (const selector of [regions, tools]) {
        const seen = []
        for (const el of root.querySelectorAll(selector)) {
          const box = el.getBoundingClientRect()
          if (!box.width || !box.height || !el.checkVisibility()) continue
          const name = el.title || el.getAttribute('aria-label') || el.className || el.tagName
          if (
            box.left < outer.left - 1 ||
            box.right > outer.right + 1 ||
            box.top < outer.top - 1 ||
            box.bottom > outer.bottom + 1
          )
            errors.push(name + ' outside editor')
          if (
            el.matches('button,input,textarea,select') &&
            !el.disabled &&
            !el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
          )
            errors.push(name + ' obscured')
          for (const [other, r] of seen) {
            if (
              box.left < r.right - 1 &&
              box.right > r.left + 1 &&
              box.top < r.bottom - 1 &&
              box.bottom > r.top + 1
            )
              errors.push(name + ' overlaps ' + other)
          }
          seen.push([name, box])
        }
      }
      for (const element of [root, root.querySelector('.mq-content')]) {
        if (element.scrollWidth > element.clientWidth + 1)
          errors.push('horizontal overflow ' + (element.scrollWidth - element.clientWidth) + 'px')
      }
      return errors
    })
    if (problems.length) {
      console.error(label, problems)
      failures.push(label)
    }
  }

  await page.setViewportSize(desktop)
  await check('desktop')
  await shot('editor-video')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('html[data-theme="dark"]').waitFor()
  await check('dark')
  await shot('editor-video-dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await click('Add text layer', stage)
  const caption = 'After hours'
  await stage.getByLabel('Layer text').fill(caption)
  await click('Align text left', stage)
  const layer = stage.getByRole('button', { name: 'Move text: ' + caption })
  await layer.waitFor()
  const source = await layer.boundingBox()
  const picture = await video.boundingBox()
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
  await page.mouse.down()
  await page.mouse.move(picture.x + 0.18 * picture.width, picture.y + 0.15 * picture.height, { steps: 6 })
  await page.mouse.up()
  await check('text settings')
  await shot('editor-video-captions')
  await page.setViewportSize(compact)
  await check('compact text settings')
  await click('Done editing text', stage)
  await click('Comment on video', stage)
  const place = stage.locator('.vm-place')
  const size = await place.boundingBox()
  await place.click({ position: { x: size.width * 0.68, y: size.height * 0.4 } })
  const note = 'Soften this reflection.'
  await stage.getByLabel('Video comment').fill(note)
  await click('Save note', stage)
  await stage.locator('.st-comment-dot').waitFor()
  await page.keyboard.press('Escape')
  await check('compact')
  await shot('editor-video-narrow')
  await stage.locator('.st-comment-dot').click()
  assert.equal(await stage.locator('.vm-body').textContent(), note)
  await click('Close comment', stage)
  for (const track of ['audio', 'video']) {
    const block = stage.locator('.st-block-' + track)
    await block.click()
    assert.equal(await block.getAttribute('aria-pressed'), 'true')
    await stage.getByTitle('Split ' + track + ' block', { exact: true }).waitFor()
    if (track === 'audio') await stage.getByLabel('Audio block volume').waitFor()
    await check(track + ' block')
    await click('Clear selection', stage)
  }
  // Drag across the ruler to select a range on both tracks.
  const ruler = stage.getByRole('slider', { name: 'Timeline playhead' })
  const box = await ruler.boundingBox()
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + 0.2 * box.width, y)
  await page.mouse.down()
  await page.mouse.move(box.x + 0.7 * box.width, y, { steps: 10 })
  await page.mouse.up()
  const selection = stage.locator('.st-range-shade')
  await selection.waitFor()
  for (const action of [
    'Cut audio only (keep video)',
    'Cut video only (keep audio)',
    'Cut both video and audio',
    'Keep only selected range',
  ]) {
    await stage.getByTitle(action, { exact: true }).waitFor()
  }
  for (const width of [940, 980, 1024, 1082, 1112, 1196, 1220, 1246, 1262, 1280, 1360, 1440]) {
    await page.setViewportSize({ width, height: 720 })
    await check('trim at ' + width)
    const bounds = await selection.boundingBox()
    for (const track of ['video', 'audio']) {
      const lane = await stage.locator('.st-row-' + track + ' .st-lane').boundingBox()
      assert(Math.abs(bounds.x - lane.x - lane.width * 0.2) < 3)
      assert(Math.abs(bounds.width - lane.width * 0.5) < 3)
      assert(bounds.y <= lane.y && bounds.y + bounds.height >= lane.y + lane.height)
    }
  }
  await shot('editor-video-trim')
  // Play from outside the selection should begin at the selected start.
  await ruler.click({ position: { x: 1, y: 8 } })
  await click('Play', stage)
  await stage.getByTitle('Pause', { exact: true }).waitFor()
  const previewTime = await video.evaluate((v) => v.currentTime)
  assert(previewTime > 0.95 && previewTime < 1.6)
  await click('Pause', stage)
  await click('Attach range', stage)
  const card = page.locator('.cp-files .cp-clip-card')
  await card.locator('img').nth(2).waitFor()
  await shot('video-reference', card)
  await click('Remove video reference', card)
  await card.waitFor({ state: 'detached' })
  assert.equal(await page.locator('.cp-files').count(), 0)
  const composer = page.getByLabel('Message', { exact: true })
  await composer.fill('soft drums')
  await click('Add audio track', stage)
  await click('Generate audio')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Message')
  assert.match(await composer.inputValue(), /^Audio for this clip at .+–.+ — soft drums$/)
  assert.equal((await turns()).length, 0)
  await composer.fill('')
  await click('Clear range', stage)
  await ruler.click({ position: { x: 1, y: 8 } })
  const clip = (await saved()).w.media[0]
  // Reuse the shipped fixture's AAC stream as an extra mixer layer.
  await page.evaluate(async (id) => {
    const readMedia = window.studio.readMedia
    const video = await readMedia(id)
    const data = video.replace('data:video/mp4', 'data:audio/mp4')
    // Keep the original video available when the single-file fixture switches to audio.
    window.studio.readMedia = async (key) => (key === id ? video : readMedia(key))
    window.studio.fixture.video({
      info: {
        id: crypto.randomUUID(),
        kind: 'speech',
        name: 'Second track.m4a',
        duration: 5,
        size: data.length,
        converted: false,
      },
      data,
    })
  }, clip.id)
  await click('Add audio track', stage)
  await click('Import audio track', stage)
  await page.waitForFunction(() => document.querySelector('.st-row-mix audio')?.readyState >= 2)
  const cinema = page.getByRole('dialog', { name: 'Full screen video' })
  await click('Preview video full screen', stage)
  await cinema.waitFor()
  await page.waitForFunction(
    () => !!document.fullscreenElement || !!document.querySelector('.mq-cinema:popover-open'),
  )
  await cinema.getByTitle('Pause', { exact: true }).waitFor()
  await page.waitForFunction(() => !document.querySelector('.st-row-mix audio').paused)
  await page.keyboard.press('Space')
  await cinema.getByTitle('Play', { exact: true }).waitFor()
  await video.evaluate((v) => {
    v.currentTime = 2.625
  })
  await page.waitForFunction(() => !document.querySelector('.mq-picture video').seeking)
  assert.ok(await stage.locator('.mq-cinema .vc-stage canvas').isVisible())
  assert.equal(await stage.locator('.mq-cinema .vc-hit:visible').count(), 0)
  await page.keyboard.press('Shift+ArrowLeft')
  assert.ok(Math.abs((await video.evaluate((v) => v.currentTime)) - 1.625) < 0.02)
  await page.keyboard.press('m')
  await page.waitForFunction(
    () =>
      document.querySelector('.mq-picture video').volume === 0 &&
      document.querySelector('.st-row-mix audio').volume === 0,
  )
  await page.keyboard.press('Escape')
  await cinema.waitFor({ state: 'detached' })
  await page.waitForFunction(
    () => !document.fullscreenElement && document.querySelector('.mq-picture video').volume === 1,
  )
  const mixed = (await saved()).w.media.find((item) => item.id === clip.id)
  assert.equal(mixed.sourceVolume, clip.sourceVolume)
  assert.equal(mixed.mix[0].volume, 1)
  assert.equal(await page.locator('.st-row-mix audio').evaluate((el) => el.volume), 1)
  // Simulate native fullscreen denial after a delayed load from a chat card.
  await page.evaluate((jobId) => {
    HTMLElement.prototype.requestFullscreen = async () => {
      throw Error('Unavailable')
    }
    window.dispatchEvent(new CustomEvent('open-media', { detail: { jobId, fullscreen: true } }))
  }, clip.id)
  await cinema.waitFor()
  await page.locator('.mq-cinema:popover-open').waitFor()
  assert.deepEqual(await cinema.boundingBox(), { x: 0, y: 0, width: 1440, height: 720 })
  await page.keyboard.press('Tab')
  await page.waitForFunction(() => document.activeElement?.title === 'Exit video full screen')
  await click('Exit video full screen', cinema)
  await cinema.waitFor({ state: 'detached' })
  await check('after cinema')
  assert.equal(clip.overlays[0].text, caption)
  assert.equal(clip.overlays[0].align, 'left')
  assert.ok(clip.overlays[0].x < 0.25 && clip.overlays[0].y < 0.25)
  assert.equal(clip.comments[0].at, 2.625)
  assert.equal((await turns()).length, 0)
  // The actual chat card must reopen a finished take even in chat-only mode.
  await page.evaluate(
    (data) => {
      window.studio.renderMotion = async (id) => {
        window.studio.fixture.video({ info: { id }, data })
      }
    },
    'data:video/mp4;base64,' + bytes.toString('base64'),
  )
  await reply({
    answer: 'Ready',
    motion: {
      name: 'Loop',
      duration: 5,
      html: '<html><head><style>@keyframes slide{to{left:100%}}i{animation:slide 5s}</style></head><body><i>Loop</i></body></html>',
    },
  })
  await composer.fill('Make a new video')
  await composer.press('Enter')
  await page.getByTitle('Open clip', { exact: true }).waitFor()
  await closeTabs(page)
  await click('Open clip')
  await cinema.waitFor()
  await page.keyboard.press('Escape')
  await cinema.waitFor({ state: 'detached' })
  assert.deepEqual(failures, [])
  console.log(
    'Video controls, filmstrip, waveform, captions and timed comments passed across desktop, compact and dark layouts.',
  )
})
