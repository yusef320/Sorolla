import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'
import { verifyUnslop } from '../scripts/verify-unslop.mjs'

test('Unslop sends the bundled skill to the current model, keeps drafts private and supports undo', async () => {
  await withStudio(async ({ page, click, saved, turns, reply }) => {
    const { state, d, c } = await saved()
    const route = { provider: 'Claude', model: 'claude-opus-5-6', options: { effort: 'medium' } }
    Object.assign(c, route)
    c.messages = [{ role: 'user', text: 'Keep the speaker photo.' }]
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    await page.evaluate(() => {
      const ask = window.studio.ask
      window.studio.ask = (...args) => {
        window.instructions = args[2].split('\n').slice(0, -1).join('\n')
        window.nativeAgents = args[6]
        return ask(...args)
      }
    })
    const box = page.getByLabel('Message', { exact: true })
    await box.fill('Private draft')
    await page
      .getByLabel('Choose attachments')
      .setInputFiles({ name: 'private.txt', mimeType: 'text/plain', buffer: Buffer.from('PRIVATE_FILE') })
    await page.getByTitle('Remove · private.txt').waitFor()
    const frame = d.frames[0]
    await reply({
      answer: 'Tightened the headline.',
      edits: [{ frame: frame.id, id: 'headline', style: { 'letter-spacing': '-0.03em' } }],
    })
    await click('Unslop')
    await page.getByText('Tightened the headline.', { exact: true }).waitFor()
    const requests = await turns()
    assert.equal(requests.length, 1)
    const { provider, model, options, payload, images } = requests[0]
    assert.deepEqual({ provider, model, options }, route)
    const instructions = await page.evaluate(() => window.instructions)
    assert.match(instructions, /Apply Felipe Basurto's bundled unslop-ui skill/)
    assert.match(instructions, /skillReferences/)
    assert.match(instructions, /verdict and report in answer/)
    assert.equal(await page.evaluate(() => window.nativeAgents), false)
    verifyUnslop(payload)
    assert.equal(payload.active, d.id)
    assert.equal(payload.designs[0].frames[0].html, frame.html)
    assert.equal(payload.conversation.at(-2).text, 'Keep the speaker photo.')
    assert.equal(payload.conversation.at(-1).text, 'Unslop this design.')
    assert.equal(images, 0)
    assert.doesNotMatch(JSON.stringify(payload), /Private draft|private.txt|PRIVATE_FILE/)
    assert.equal(await box.inputValue(), 'Private draft')
    const after = await saved()
    assert.equal(after.c.attachments[0].name, 'private.txt')
    assert.ok(after.c.messages.at(-1).applied)
    assert.ok(after.c.messages.at(-1).activity.some((event) => event.label === 'Loaded Unslop UI 2.0.0'))
    assert.match(after.d.frames[0].html, /letter-spacing: -0.03em/)
    await click('Undo changes')
    assert.equal((await saved()).d.frames[0].html, frame.html)
  })
})

test('Unslop scopes API turns to the active design and rejects mixed edits and other actions', async () => {
  await withStudio(async ({ page, click, saved, turns, reply }) => {
    const { state, d, w, c } = await saved()
    const other = await page.evaluate(() => window.fixtures.artifact('website', 'Other design'))
    w.data.designs.push(other)
    c.provider = 'OpenAI API'
    c.model = 'gpt-6.2-sol'
    c.messages = [{ role: 'user', text: 'Previous request' }]
    await page.evaluate((s) => {
      localStorage.setItem('sorolla.preferences.v1', JSON.stringify({ includeHistory: false }))
      return window.studio.save(JSON.stringify(s))
    }, state)
    await page.reload()
    const edit = { id: 'headline', text: 'Should never appear' }
    for (const [i, action] of [
      {
        edits: [
          { ...edit, frame: d.frames[0].id },
          { ...edit, frame: other.frames[0].id },
        ],
      },
      { setupElevenLabs: true },
      { media: { kind: 'image', prompt: 'A new speaker' } },
    ].entries()) {
      await reply({ answer: 'Invalid action', ...action })
      await click('Unslop')
      await page
        .getByText(/Unslop can only edit this design/)
        .nth(i)
        .waitFor()
    }
    const [request] = await turns()
    assert.equal(request.provider, c.provider)
    assert.equal(request.model, c.model)
    const { payload } = request
    verifyUnslop(payload)
    assert.deepEqual(
      payload.designs.map((design) => design.id),
      [d.id],
    )
    assert.equal(payload.conversation.length, 1)
    assert.equal(payload.folderContext, undefined)
    assert.equal(payload.revisionInstructions, undefined)
    assert.equal(payload.motionInstructions, undefined)
    const after = await saved()
    assert.equal(after.d.frames[0].html, d.frames[0].html)
    assert.equal(after.w.data.designs[1].frames[0].html, other.frames[0].html)

    await reply({ answer: 'Normal reply' })
    const box = page.getByLabel('Message', { exact: true })
    await box.fill('Describe the layout')
    await box.press('Enter')
    await page.getByText('Normal reply', { exact: true }).waitFor()
    const normal = (await turns()).at(-1).payload
    assert.equal(normal.skill, undefined)
    assert.equal(normal.polish, undefined)
    assert.equal(normal.skillReferences, undefined)
  })
})
