// Test the shipped clip, chat adapter, native encoder, and persisted video editor.
// Only the CLI is synthetic. No network, visible window or real account is used.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { withPackage } from './packaged-fixture.mjs'

const change =
  'Change the orange casing to cobalt blue throughout. Leave the black drivers and silver dial alone.'
const followUp = 'Lower the original sound to 60% for the whole clip.'
const player = '.mq-picture video'
const frameTime = 2.6
const shell = [0.59, 0.46]
const dial = [0.53, 0.32]

async function ready(page) {
  await page.waitForFunction(() => {
    const video = document.querySelector('.mq-picture video')
    return video?.readyState >= 2 && !video.seeking
  })
  await page.locator('.mq-filmstrip[data-state="ready"]').waitFor({ timeout: 24000 })
  await page.locator('.st-block-audio .mq-envelope').first().waitFor()
}

async function seek(page, seconds) {
  await page.locator(player).evaluate((v, time) => {
    v.pause()
    v.currentTime = time
  }, seconds)
  await page.waitForFunction((time) => {
    const v = document.querySelector('.mq-picture video')
    return v && v.paused && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - time) < 0.001
  }, seconds)
}

// Compare decoded MP4 pixels, not the editor's visible overlays or a success toast.
async function colors(page) {
  return page.locator(player).evaluate(
    (v, points) => {
      const canvas = document.createElement('canvas')
      canvas.width = v.videoWidth
      canvas.height = v.videoHeight
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(v, 0, 0)
      return points.map(([x, y]) =>
        [...ctx.getImageData(x * canvas.width, y * canvas.height, 1, 1).data].slice(0, 3),
      )
    },
    [shell, dial, [0.45, 0.65], [0.14, 0.44]],
  )
}

async function place(page, [x, y], note) {
  const box = await page.locator(player).boundingBox()
  await page.mouse.click(box.x + x * box.width, box.y + y * box.height)
  const editor = page.getByLabel('Video comment', { exact: true })
  await editor.fill(note)
  assert.ok(await editor.evaluate((el) => document.activeElement === el))
  return editor
}

async function select(page, start, end) {
  const box = await page.getByRole('slider', { name: 'Timeline playhead' }).boundingBox()
  await page.mouse.move(box.x + start * box.width, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + end * box.width, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  await page.locator('.st-range-shade').waitFor()
  const range = await page
    .locator(player)
    .evaluate((v) => [Number(v.dataset.rangeStart) / v.duration, Number(v.dataset.rangeEnd) / v.duration])
  assert.ok(Math.abs(range[0] - start) < 0.005 && Math.abs(range[1] - end) < 0.005)
}

async function eventually(get, label) {
  const until = Date.now() + 40000
  while (Date.now() < until) {
    const value = get()
    if (value) return value
    await wait(60)
  }
  throw Error('Timed out waiting for ' + label)
}

function context({ body, images }, count) {
  assert.doesNotMatch(body, /data:(video|audio|image)\/|\/Users\/|\/var\/folders\//)
  const data = JSON.parse(body.trim().split('\n').at(-1))
  assert.equal(data.videoStudio, true)
  assert.equal(images.length, count)
  if (count) assert.ok(images[0] > 1000)
  return data
}

await withPackage(async ({ launch, folder, requests, reply, userData }) => {
  const asset = (id) => readFileSync(join(userData, 'Media', id + '.asset'), 'utf8')
  const active = () => {
    const w = folder()
    return w.media.find((j) => j.id === w.activeVideo?.[w.active])
  }
  let original, blue, cut, originalAsset, afterColors

  await launch(async ({ page, shot, click }) => {
    await page.locator('.tab').filter({ hasText: 'Studio loop' }).first().click()
    await ready(page)
    original = active()
    assert.equal(original.local.name, 'Studio loop.mp4')
    assert.equal(original.overlays[0].text, 'After hours')
    originalAsset = asset(original.id)
    assert.equal(await page.locator(player).evaluate((v) => v.controls), false)
    const transport = page.locator('.mq-video-stage button:is([title="Play"],[title="Pause"]):visible')
    assert.equal(await transport.count(), 1)
    assert.ok(Number(await page.locator('.mq-filmstrip').getAttribute('data-count')) >= 8)
    await click('Play')
    await page.waitForFunction(() => document.querySelector('.mq-picture video').currentTime > 0.3)
    await click('Pause')
    assert.equal(await transport.count(), 1)
    assert.ok(await page.locator(player).evaluate((v) => v.paused))
    await seek(page, frameTime)
    const before = await colors(page)
    const [r, g, b] = before[0]
    assert.ok(r > g && g > b && r - b > 110)
    await shot('film-editor')
    await seek(page, 0)
    const ruler = page.getByRole('slider', { name: 'Timeline playhead' })
    await ruler.press('i')
    await page.locator('.st-range-shade').waitFor()
    assert.equal(await page.locator(player).getAttribute('data-range-start'), '0')
    await click('Clear range')
    await page.locator('.st-range-shade').waitFor({ state: 'detached' })
    await seek(page, frameTime)
    await ruler.press('i')
    assert.equal(await page.locator(player).getAttribute('data-range-start'), String(frameTime))
    await seek(page, 4)
    await ruler.press('o')
    assert.equal(await page.locator(player).getAttribute('data-range-end'), '4')
    await page.getByTitle('Keep only selected range').waitFor()
    await click('Clear range')
    await seek(page, frameTime)

    reply(
      {
        answer: 'Changed the orange to blue.',
        filmEdit: { clip: '$activeClip', recolor: [{ from: '#fe5525', to: '#2050d8' }] },
      },
      { answer: 'Lowered the sound to 60%.', timeline: { clip: '$activeClip', sourceVolume: 0.6 } },
    )
    await click('Comment on video')
    const note = await place(page, shell, change)
    await page.locator('.vm-popover time').filter({ hasText: '0:02.600' }).waitFor()
    await shot('film-comment')
    assert.equal(requests().length, 0)
    await note.press('Enter')
    await page.locator('.vm-place').waitFor()
    const first = context(await eventually(() => requests()[0], 'first comment at the CLI'), 1)
    const message = first.conversation.at(-1)
    assert.equal(message.text, change)
    assert.equal(first.videoTimeline.clip, original.id)
    assert.equal(message.videoMoment.clip, original.id)
    assert.equal(message.videoMoment.at, frameTime)
    assert.ok(Math.abs(message.videoMoment.x - shell[0]) < 0.01)
    assert.ok(Math.abs(message.videoMoment.y - shell[1]) < 0.01)
    const reference = first.attachments.find((a) => a.kind === 'text')
    assert.equal(reference.videoClip, original.id)
    assert.match(reference.text, /0:02\.600/)
    assert.match(reference.text, /#[\da-f]{6}/i)

    // A second comment while the first turn is still running must follow its
    // edited take, never a parallel reply that overwrites the first.
    await seek(page, 3.125)
    const next = await place(page, dial, followUp)
    await next.press('Enter')
    await page.locator('.vm-place').waitFor()
    await page.getByRole('region', { name: 'Comment queue' }).filter({ hasText: followUp }).waitFor()
    assert.equal(requests().length, 1)
    await shot('film-queue')
    // A render can finish in the middle of typing another comment.
    const unsent = 'One more detail. Still typing.'
    await place(page, shell, unsent)
    blue = await eventually(() => {
      const job = active()
      return job?.parent === original.id && job.stage === 'ready' && job
    }, 'saved blue take')
    // A pin follows its new timestamp but must never reuse the pre-edit still.
    const second = context(await eventually(() => requests()[1], 'follow-up on the edited take'), 0)
    assert.equal(second.videoTimeline.clip, blue.id)
    assert.equal(second.conversation.at(-1).videoMoment.clip, blue.id)
    assert.equal(second.conversation.at(-1).videoMoment.at, 3.125)
    assert.equal(second.conversation.at(-1).text, followUp)
    await eventually(() => active().sourceVolume === 0.6, 'volume change on the correct take')
    await ready(page)
    assert.match(asset(blue.id), /^data:video\/mp4;base64,/)
    assert.ok(asset(original.id) === originalAsset, 'The edit must preserve the source bytes')
    assert.deepEqual(blue.overlays, original.overlays)
    assert.ok(Math.abs(blue.duration - original.duration) < 0.08)
    const pending = page.getByLabel('Video comment', { exact: true })
    assert.equal(await pending.inputValue(), unsent)
    await click('Close comment')
    await page.locator('.vm-place').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.vm-place').waitFor({ state: 'detached' })
    await seek(page, frameTime)
    afterColors = await colors(page)
    assert.ok(afterColors[0][2] > afterColors[0][0] + 70, 'Casing should now be blue')
    for (let i = 1; i < before.length; i++) {
      assert.ok(
        before[i].every((v, k) => Math.abs(v - afterColors[i][k]) < 28),
        'Neutral pixels should be preserved',
      )
    }
    await shot('film-blue')
    console.log('Recolored MP4 at 2.600s (RGB), source → edited:', before, afterColors)
    assert.equal(await page.locator('.st-comment-dot').count(), 2)
    await seek(page, 0.5)
    await page.locator('.st-comment-dot').first().click()
    await page.locator('.vm-popover .vm-body').filter({ hasText: change }).waitFor()
    assert.equal(await page.locator(player).evaluate((v) => v.currentTime), frameTime)
    await click('Close comment')
    await select(page, 0.2, 0.4)
    await shot('film-selection')
    await click('Cut both video and audio')
    cut = await eventually(() => {
      const job = active()
      return job?.parent === blue.id && job.stage === 'ready' && job
    }, 'shorter MP4')
    await ready(page)
    assert.ok(Math.abs(cut.duration - 4) < 0.08)
    assert.equal(cut.sourceVolume, 0.6)
    assert.ok(Math.abs(cut.overlays[0].end - 1.5) < 0.03)
    assert.ok(Math.abs(cut.comments[0].at - 1.6) < 0.03)
    assert.ok(Math.abs((await page.locator(player).evaluate((v) => v.duration)) - 4) < 0.08)
    await shot('film-cut')
    await click('Undo video edit')
    await eventually(() => active()?.id === blue.id, 'restored source of cut')
    assert.equal(requests().length, 2)
    console.log('Verified single transport, frame previews, waveform, queued pins, retimed cut and undo.')
  })

  await launch(async ({ page }) => {
    await ready(page)
    assert.equal(active().id, blue.id)
    assert.equal(active().sourceVolume, 0.6)
    assert.equal(folder().media.length, 3)
    assert.ok(asset(original.id) === originalAsset, 'The restart must preserve the source bytes')
    assert.equal(folder().media.find((j) => j.id === cut.id).duration, cut.duration)
    await seek(page, frameTime)
    assert.deepEqual(await colors(page), afterColors)
    assert.equal(requests().length, 2)
    console.log('Verified edited playback, retained source and no replayed requests after restart.')
  })
})
