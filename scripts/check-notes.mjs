// Offline Chrome, local app bundle in memory and deterministic provider fixtures.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { screenshots } from './bundle.mjs'
import { withStudio } from './studio-regression.mjs'

const output = screenshots
mkdirSync(output, { recursive: true })

async function hold(page) {
  await page.evaluate(() => {
    window.studio.fixture.resume = undefined
    window.studio.fixture.pause = true
  })
}
async function release(page) {
  await page.waitForFunction(() => !!window.studio.fixture.resume)
  await page.evaluate(() => window.studio.fixture.resume())
}
function canvas(page) {
  const comment = page.locator('.toolbar [data-tool=comment]')
  const surface = page.locator('.board .surface').first()
  const note = page.getByRole('textbox', { name: 'Comment', exact: true })
  return async (text, x, y) => {
    if ((await comment.getAttribute('aria-pressed')) !== 'true') await comment.click()
    const bounds = await surface.boundingBox()
    await page.mouse.click(bounds.x + bounds.width * x, bounds.y + bounds.height * y)
    await note.fill(text)
    await note.press('Enter')
    await note.waitFor({ state: 'hidden' })
    assert.equal(await comment.getAttribute('aria-pressed'), 'true', 'Comment mode remains active')
  }
}
async function shot(page, name) {
  assert.equal(await page.locator('.cp-feed').count(), 1)
  await page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled', caret: 'hide' })
}

await withStudio(async ({ page, saved, turns, reply, click }) => {
  const pin = canvas(page)
  const cp = page.locator('.cp-chat')
  const composer = cp.getByLabel('Message', { exact: true })
  const secret = 'Keep the speaker grille black.'
  await composer.fill(secret)
  const frame = (await saved()).d.frames[0].id
  const heading = await page
    .frameLocator('.board iframe')
    .first()
    .locator('h1')
    .first()
    .getAttribute('data-s')
  await hold(page)
  await reply({ answer: 'Updated the title.', edits: [{ frame, id: heading, text: 'Listen' }] })
  await pin('Rename Forma to Listen.', 0.23, 0.42)
  await page.waitForFunction(() => !!window.studio.fixture.resume)
  await pin('Use the accent here.', 0.78, 0.41)
  await pin('Reduce the left margin.', 0.14, 0.63)
  await pin('Remove this from the queue.', 0.76, 0.75)
  const items = cp.locator('.cq-item')
  assert.equal(await items.count(), 3)
  await click('Remove from queue', items.last())
  assert.equal(await items.count(), 2)
  assert.equal((await turns()).length, 1)
  await click('Pause comments', cp)
  await click('Resume comments', cp)
  await page.mouse.move(2, 2)
  await shot(page, 'comment-queue')
  await reply({ answer: 'Done with both.', edits: [] })
  await release(page)
  await cp.getByText('Done with both.').waitFor()
  const requests = await turns()
  assert.equal(requests.length, 2)
  assert.deepEqual(
    requests[1].payload.comments.map((p) => p.body),
    ['Use the accent here.', 'Reduce the left margin.'],
  )
  assert.match(requests[1].payload.designs[0].frames[0].html, />Listen</)
  assert.equal(JSON.stringify(requests).includes(secret), false)
  assert.equal(await composer.inputValue(), secret)
  assert.equal(await items.count(), 0)
  assert.equal(await page.locator('.toolbar [data-tool=comment]').getAttribute('aria-pressed'), 'true')
  assert.equal((await saved()).d.frames[0].pins.length, 4)
  // An ordinary request can also be followed by multiple canvas comments.
  await hold(page)
  const design = (await saved()).d
  await reply({
    answer: 'Renamed the cover.',
    revision: {
      design: design.id,
      frames: design.frames.map(({ id }, i) => (i ? { id } : { id, name: 'Revised cover' })),
    },
  })
  await composer.fill('Rename this slide to Revised cover.')
  await click('Send', cp)
  await page.waitForFunction(() => !!window.studio.fixture.resume)
  await pin('Left margin still needs work.', 0.48, 0.67)
  await pin('Resolve this note before the next request.', 0.34, 0.86)
  await click('Resolve this note before the next request.', page.locator('.board'))
  await click('Resolve', page.locator('dialog.feedback-shade'))
  assert.equal(await items.count(), 1)
  await click('Pause comments', cp)
  await release(page)
  await cp.getByText('Renamed the cover.').waitFor()
  await page.waitForFunction(() => sessionStorage.studio.includes('Renamed the cover.'))
  const revised = (await saved()).d.frames[0]
  assert.equal(revised.name, 'Revised cover')
  assert.equal(revised.pins.length, 5)
  assert.equal((await turns()).length, 3)
  await reply({ answer: 'Adjusted left margin.' })
  await click('Resume comments', cp)
  await cp.getByText('Adjusted left margin.').waitFor()
  assert.equal((await turns())[3].payload.comments.length, 1)
  console.log(
    'Comments stay active. Batched pins see the edited design, skip resolved and removed items, and preserve the private draft.',
  )
})

await withStudio(async ({ page, saved, turns, reply, click }) => {
  const pin = canvas(page)
  const cp = page.locator('.cp-chat')
  const account = (identity) =>
    page.evaluate(async (identity) => {
      const detail = await window.studio.providers()
      detail.Codex.identity = identity
      window.dispatchEvent(new CustomEvent('provider-info', { detail }))
    }, identity)
  await account('first@example.invalid')
  await hold(page)
  await reply({ answer: 'First answer.', title: 'Cover notes' })
  await pin('Check the cover.', 0.23, 0.44)
  await page.waitForFunction(() => !!window.studio.fixture.resume)
  await pin('Keep this in the original chat.', 0.67, 0.65)
  const id = (await saved()).c.id
  await click('New chat', cp)
  await page.waitForFunction((id) => {
    const state = JSON.parse(sessionStorage.studio)
    return state.projects.flatMap((p) => p.workspaces).find((w) => w.id === state.current).thread !== id
  }, id)
  assert.notEqual((await saved()).c.id, id)
  assert.equal(await cp.locator('.cq-dock').count(), 0)
  await account('second@example.invalid')
  await release(page)
  await page.waitForFunction(() => sessionStorage.studio.includes('First answer.'))
  await click('Toggle sidebar')
  await click('Switch chat', cp)
  await click('Cover notes', cp)
  await cp.locator('.cq-dock').waitFor()
  assert.equal((await turns()).length, 1)
  await click('Resume comments', cp)
  assert.equal((await turns()).length, 1, 'No queued messages reach a new account')
  await account('first@example.invalid')
  await reply({ invalid: true })
  await click('Resume comments', cp)
  await cp.locator('.cp-error').waitFor()
  await cp.getByTitle('Resume comments').waitFor()
  assert.equal((await turns()).length, 2)
  await page.reload()
  await cp.getByLabel('Message', { exact: true }).waitFor()
  assert.equal((await turns()).length, 0)
  assert.equal(await cp.locator('.cq-dock').count(), 0)
  assert.equal((await saved()).d.frames[0].pins.length, 2)
  console.log(
    'Switching accounts and a rejected reply pause the queue. Relaunch restores pins without resending.',
  )
})

await withStudio(async ({ page, saved, turns, reply, click, addExample }) => {
  await addExample('video', 'Video notes')
  const cp = page.locator('.cp-chat')
  const bytes = readFileSync('assets/samples/sorolla-studio-loop.mp4')
  await page.evaluate(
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
  const stage = page.getByRole('main', { name: 'Video project' })
  await click('Import video or audio', stage)
  await page.waitForFunction(() => document.querySelector('.mq-picture video')?.readyState >= 2)
  const video = stage.locator('.mq-picture video')
  const add = async (at, text, x) => {
    await video.evaluate((v, at) => {
      v.pause()
      v.currentTime = at
    }, at)
    await page.waitForFunction((at) => {
      const v = document.querySelector('.mq-picture video')
      return !v.seeking && v.currentTime === at
    }, at)
    const box = await video.boundingBox()
    await page.mouse.click(box.x + box.width * x, box.y + box.height * 0.51)
    const note = page.getByLabel('Video comment', { exact: true })
    await note.fill(text)
    await note.press('Enter')
    await note.waitFor({ state: 'hidden' })
  }
  await hold(page)
  await reply({ answer: 'First note received.' })
  await click('Comment on video', stage)
  await add(0.875, 'Soften the highlight.', 0.71)
  await page.waitForFunction(() => !!window.studio.fixture.resume)
  await add(2.875, 'Make the cabinet cobalt blue.', 0.64)
  assert.equal((await turns()).length, 1)
  await cp.getByText('0:02.875', { exact: true }).waitFor()
  await stage.locator('.mq-filmstrip[data-state="ready"]').waitFor()
  await page.mouse.move(2, 2)
  await shot(page, 'video-comment-queue')
  await reply({ answer: 'Second note received.' })
  await release(page)
  await cp.getByText('Second note received.').waitFor()
  const requests = await turns()
  assert.equal(requests.length, 2)
  assert.deepEqual(
    requests.map((r) => r.payload.conversation.at(-1).videoMoment.at),
    [0.875, 2.875],
  )
  assert.deepEqual(
    requests.map((r) => r.images),
    [1, 1],
  )
  await page.waitForFunction(() => sessionStorage.studio.includes('Second note received.'))
  assert.ok((await saved()).w.media[0].comments.every((n) => n.sent))
  console.log(
    'Queued video comments reach the original chat one at a time with the correct still and timestamp.',
  )
})
