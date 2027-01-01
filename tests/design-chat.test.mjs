import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { withStudio } from '../scripts/studio-regression.mjs'
import { firstReply } from './fixtures/ember-system.mjs'

const photo = 'data:image/jpeg;base64,' + readFileSync('assets/forma.jpg', 'base64')
async function images(page) {
  await page.evaluate((photo) => {
    window.generations = []
    window.previews = []
    window.studio.generateMedia = async (id, job) => {
      window.generations.push({ id, job })
    }
    window.studio.readMedia = async () => photo
    window.studio.designPreview = async (frame) => {
      window.previews.push(frame.html.includes(photo))
      return photo
    }
    const ask = window.studio.ask
    window.studio.ask = async (...args) => {
      const result = await ask(...args)
      const context = JSON.parse(args[2].split('\n').at(-1))
      return result.replaceAll('GENERATED', context.latestChatImage)
    }
  }, photo)
}
async function poster({ page, saved }) {
  const { state, d, c } = await saved()
  d.kind = 'poster'
  d.name = 'Listening party'
  d.frames = d.frames.slice(0, 1)
  const f = d.frames[0]
  Object.assign(f, {
    w: 1080,
    h: 1520,
    name: d.name,
    html: '<html><body style="margin:0;background:#f9f4e9"><h1 data-s="headline" style="font: bold 130px sans-serif; margin:60px">Sound check</h1><img data-s="photo" style="width:100%;height:1000px;object-fit:cover" src="@asset(ridge)"></body></html>',
  })
  Object.assign(c, { model: 'claude-opus-5-6', provider: 'Claude' })
  await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
  await page.reload()
  await page.locator('.board iframe').first().waitFor()
  return f.id
}
test('Opus receives generated pixels and a frame preview, inserts artwork, then edits the same asset', async () => {
  await withStudio(async (ctx) => {
    const { page, reply, saved, turns } = ctx
    const frame = await poster(ctx)
    await images(page)
    const input = page.getByLabel('Message', { exact: true })
    for (const [index, text] of [
      'Generate a speaker image and put it on the poster',
      'Make the same speaker red and replace it',
    ].entries()) {
      await reply({
        answer: 'Working',
        media: {
          kind: 'image',
          prompt: 'An orange speaker',
          place: true,
          frame,
          ...(index ? { reference: 'latest' } : {}),
        },
      })
      await reply({ answer: 'Artwork fitted ' + index, edits: [{ frame, id: 'photo', src: 'GENERATED' }] })
      await input.fill(text)
      await input.press('Enter')
      await page.getByText('Artwork fitted ' + index, { exact: true }).waitFor()
      const { d, w } = await saved()
      assert.ok(d.frames[0].html.includes('@asset(media-' + w.media[0].id + ')'))
      assert.equal(w.media.length, index + 1)
      assert.equal(await page.locator('.cp-feed article.cp-assistant').count(), index + 1)
      assert.equal((await turns()).at(-1).images, 2)
      assert.equal((await turns()).at(-1).model, 'claude-opus-5-6')
      assert.equal(await page.getByText('In design', { exact: true }).count(), 1)
    }
    assert.deepEqual(await page.evaluate(() => window.previews), [false, true, true])
    assert.ok(
      await page.evaluate(() => window.generations[1].job.reference.startsWith('data:image/jpeg;base64,')),
    )
    assert.equal((await turns()).length, 4)
    await page.screenshot({ path: 'output/poster-images.png' })
  })
})

test('Poster tools explain coding and switch measurement views without dropping the layer', async () => {
  await withStudio(async (ctx) => {
    const { page, click, turns } = ctx
    await poster(ctx)
    const headline = page.locator('.board iframe').first().contentFrame().locator('h1')
    const box = await headline.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const bar = page.locator('main .top')
    await bar.getByTitle('Edit text').waitFor()
    assert.equal(await bar.getByTitle('Design system', { exact: true }).count(), 0)
    const branch = bar.getByRole('button', { name: 'Implement in project' })
    const hint = bar.getByRole('tooltip')
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme })
      const surface = await bar.locator(':scope > .menu').evaluate((el) => {
        const { backgroundColor, boxShadow, backdropFilter } = getComputedStyle(el)
        return [backgroundColor, boxShadow, backdropFilter]
      })
      assert.deepEqual(surface, ['rgba(0, 0, 0, 0)', 'none', 'none'])
      await branch.hover()
      await hint.waitFor()
      assert.match(await hint.innerText(), /coding chat.*draft pull request/s)
      await page.mouse.move(10, 10)
      await hint.waitFor({ state: 'hidden' })
    }
    await branch.focus()
    await hint.waitFor()
    await page.keyboard.press('Escape')
    await hint.waitFor({ state: 'hidden' })
    await click('Check alignment', bar)
    await page.locator('.alignment-review').waitFor()
    await click('Check spacing', bar)
    await page.locator('.spacing-review').waitFor()
    assert.equal(await page.locator('.alignment-review').count(), 0)
    assert.equal(await bar.getByTitle('Check spacing').getAttribute('aria-expanded'), 'true')
    assert.deepEqual(await turns(), [])
  })
})

test('An answered pin previews the reply and sends a follow-up with its own thread', async () => {
  await withStudio(async (ctx) => {
    const { page, click, reply, turns, saved } = ctx
    const frame = await poster(ctx)
    const box = await page.locator('.board iframe').first().contentFrame().locator('h1').boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.getByTitle('Edit text', { exact: true }).waitFor()
    await page.screenshot({ path: 'output/poster-toolbar.png' })
    await page.keyboard.press('c')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const note = page.locator('.feedback.note')
    await note.getByRole('textbox').fill('Make it red')
    await reply({
      answer: 'I made the headline red.',
      edits: [{ frame, id: 'headline', style: { color: '#bb2411' } }],
    })
    await click('Send comment', note)
    await page.locator('.pin[data-answered]').click()
    await note.getByText('I made the headline red.').waitFor()
    assert.equal(await note.getByRole('textbox').inputValue(), '')
    await note.getByRole('textbox').fill('Can you make it darker?')
    await page.screenshot({ path: 'output/poster-reply.png' })
    await reply({ answer: 'I used a deeper red.' })
    await click('Send reply', note)
    await page.getByText('I used a deeper red.', { exact: true }).first().waitFor()
    assert.equal((await turns())[1].payload.comments[0].thread[0].body, 'Make it red')
    assert.equal((await saved()).d.frames[0].pins[0].replies.length, 2)
    await page.reload()
    await click('Show comments', page.locator('.toolbar'))
    await page.getByTitle('View reply to comment 1').waitFor()
    await page.screenshot({ path: 'output/poster-comments.png' })
  })
})

test('Design system changes expand by section and collapse back to a single row', async () => {
  await withStudio(async ({ page, click, reply }) => {
    await click('Design systems', page.locator('#sidebar'))
    await click('Create design system')
    const editor = page.getByRole('dialog', { name: 'Design system', exact: true })
    await reply(firstReply)
    await editor.locator('.sw-composer textarea').fill('Build a warm palette and its controls')
    await click('Send', editor)
    await click('Show every change', editor)
    assert.ok((await editor.locator('.sw-change-list section').count()) > 1)
    assert.ok((await editor.locator('.sw-change-color').count()) > 0)
    await editor.locator('.cp-chat').screenshot({ path: 'output/system-changes.png' })
    await click('Show fewer changes', editor)
    assert.equal(await editor.locator('.sw-change-list').count(), 0)
  })
})

test('Draft and sent attachments keep thumbnails and file details without copying file contents to messages', async () => {
  await withStudio(async ({ page, reply, saved }) => {
    const panel = page.locator('.cp-chat')
    await panel.locator('input[type=file]').setInputFiles([
      {
        name: 'Creative brief.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from('Original project reference'),
      },
      { name: 'Speaker.jpg', mimeType: 'image/jpeg', buffer: readFileSync('assets/forma.jpg') },
    ])
    await panel.getByTitle('Remove · Speaker.jpg').waitFor()
    await reply({ answer: 'The references are ready.' })
    const input = panel.getByLabel('Message', { exact: true })
    await input.fill('Use the speaker as a visual reference.')
    await input.press('Enter')
    await panel.locator('.cp-sent-files img').waitFor()
    await panel.getByText('The references are ready.').waitFor()
    assert.equal(await panel.locator('.cp-sent-files .cp-file-chip').count(), 2)
    assert.doesNotMatch(JSON.stringify((await saved()).c.messages[0]), /base64|Original project reference/)
    await panel.screenshot({ path: 'output/chat-attachments.png' })
  })
})

for (const change of ['comment', 'headline'])
  test(
    'Editing a ' + change + ' during a poster video request keeps the original render and its source',
    async () => {
      await withStudio(async (ctx) => {
        const { page, reply, turns, saved, click } = ctx
        const frame = await poster(ctx)
        await page.evaluate(() => {
          window.studio.fixture.pause = true
          window.studio.renderMotion = async () => {
            window.renders = (window.renders || 0) + 1
            await new Promise(() => {})
          }
        })
        await reply({
          answer: 'I animated the title.',
          motion: {
            name: 'Sound check',
            duration: 6,
            score: false,
            html: '<html><head><style>@keyframes move{to{transform:translateY(-28px)}}body{margin:0;background:#f6eee1}img{position:absolute;width:100%;height:100%;object-fit:cover}h1{position:absolute;top:15%;left:8%;color:#142526;font:700 126px/1 sans-serif;animation:move 2s alternate infinite}</style></head><body><img src="@asset(forma)"><h1>Sound<br>check</h1></body></html>',
          },
        })
        const input = page.getByLabel('Message', { exact: true })
        await input.fill('Make a short video based on “Listening party”.')
        await input.press('Enter')
        await page.waitForFunction(() => !!window.studio.fixture.resume)
        const box = await page.locator('.board iframe').first().contentFrame().locator('h1').boundingBox()
        await page.keyboard.press('Escape')
        if (change === 'headline') {
          await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
          const editor = page.getByRole('dialog', { name: 'Edit text' })
          await editor.locator('textarea').fill('Revised headline')
          await click('Save', editor)
        } else {
          await page.getByTitle('Show comments', { exact: true }).click()
          await click('Add comment', page.locator('.feedback'))
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
          await page.locator('.feedback.note textarea').fill('Revisit type')
          await click('Save note')
        }
        await page.evaluate(() => window.studio.fixture.resume())
        await page.waitForFunction(() => window.renders === 1)
        const { d, w } = await saved()
        assert.equal(d.kind, 'video')
        assert.equal(w.media[0].earlierSource, change === 'headline' ? 'Listening party' : undefined)
        if (change === 'headline')
          assert.match(
            w.data.designs.find((d) => d.frames[0].id === frame).frames[0].html,
            /Revised headline/,
          )
        else
          assert.equal(
            w.data.designs.find((d) => d.frames[0].id === frame).frames[0].pins[0].body,
            'Revisit type',
          )
        assert.equal((await turns()).length, 1)
        await page.locator('.cp-chat').screenshot({ path: 'output/poster-video-' + change + '.png' })
      })
    },
  )

test('No project can generate artwork before creating the first poster', async () => {
  await withStudio(async ({ page, click, reply, saved, turns }) => {
    await images(page)
    await click('New design', page.locator('#sidebar'))
    const form = page.getByRole('dialog', { name: 'New design' })
    await click('Choose a folder', form)
    await click('No project', form)
    await reply({
      answer: 'Generating the artwork',
      media: { kind: 'image', place: true, prompt: 'Orange speaker' },
    })
    await reply({
      answer: 'I made the poster.',
      create: {
        kind: 'poster',
        name: 'Listen',
        frames: [
          {
            name: 'Show',
            w: 1080,
            h: 1520,
            html: '<html><body><img src="GENERATED" alt="Speaker"><h1>Listen</h1></body></html>',
          },
        ],
      },
    })
    await form.getByLabel('Design idea').fill('Design a poster with an original speaker image')
    await click('Generate design', form)
    await page.getByText('I made the poster.', { exact: true }).waitFor()
    const { w, d } = await saved()
    assert.equal(d.kind, 'poster')
    assert.equal(w.unfiled, true)
    assert.equal(w.media[0].design, d.id)
    assert.equal((await turns()).length, 2)
  })
})

test('Misspelled creation and edit actions fail visibly and leave the request ready to retry', async () => {
  await withStudio(async ({ page, click, saved, reply }) => {
    const chat = page.locator('.cp-chat')
    const composer = chat.getByLabel('Message', { exact: true })
    const errors = chat.getByText(/unsupported action/)
    const idea = 'Design a website for Tide'
    const create = {
      kind: 'website',
      name: 'Tide',
      frames: [{ name: 'Home', w: 1440, h: 900, html: '<body><h1>Tide</h1></body>' }],
    }
    await click('New design', page.locator('#sidebar'))
    const form = page.getByRole('dialog', { name: 'New design' })
    await click('Choose a folder', form)
    await click('No project', form)
    await reply({ answer: 'Created Tide.', creation: create })
    await form.getByLabel('Design idea').fill(idea)
    await click('Generate design', form)
    await errors.first().waitFor()
    assert.equal(await composer.inputValue(), idea)
    assert.ok((await saved()).c.creating)

    await reply({ answer: 'Tide is ready.', title: 'Tide website', create })
    await click('Send', chat)
    await chat.getByText('Tide is ready.', { exact: true }).waitFor()
    const { d } = await saved()
    const frame = d.frames[0]
    const id = frame.html.match(/<h1[^>]*data-s="([^"]+)"/)[1]
    const edit = { frame: frame.id, id, text: 'Surf today' }
    const request = 'Change the heading to Surf today'
    await reply({ answer: 'Updated the heading.', edit })
    await composer.fill(request)
    await click('Send', chat)
    await errors.nth(1).waitFor()
    assert.equal(await composer.inputValue(), request)
    assert.deepEqual((await saved()).d.frames, d.frames)
    await reply({ answer: 'Heading applied.', edits: [edit] })
    await click('Send', chat)
    await chat.getByText('Heading applied.', { exact: true }).waitFor()
    assert.match((await saved()).d.frames[0].html, />Surf today<\/h1>/)
  })
})

test('A cut-off response leaves the design and original message ready to retry', async () => {
  await withStudio(async ({ page, click, saved, reply }) => {
    const chat = page.locator('.cp-chat')
    const composer = chat.getByLabel('Message', { exact: true })
    const before = (await saved()).d
    await page.evaluate(() => {
      const ask = window.studio.ask
      window.studio.ask = async () => {
        window.studio.ask = ask
        return '{"answer":"Half done","edits":[{"frame":'
      }
    })
    await composer.fill('Update the lead paragraph.')
    await click('Send', chat)
    await chat.getByText(/The reply was cut off/).waitFor()
    assert.equal(await composer.inputValue(), 'Update the lead paragraph.')
    assert.deepEqual((await saved()).d.frames, before.frames)
    await reply({ answer: 'Ready to retry.' })
    await click('Send', chat)
    await chat.getByText('Ready to retry.', { exact: true }).waitFor()
  })
})
