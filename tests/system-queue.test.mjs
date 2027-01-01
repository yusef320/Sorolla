import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'
import { firstReply } from './fixtures/ember-system.mjs'

async function begin({ page, reply }, answer = firstReply) {
  const row = page.locator('.sb-system').first()
  await row.click()
  const editor = page.locator('.sw-file')
  const box = editor.locator('.sw-composer textarea')
  const queue = editor.getByLabel('Message queue')
  const send = async (prompt, key = 'Enter') => {
    await box.fill(prompt)
    await box.press(key)
  }
  await page.evaluate(() => {
    window.studio.fixture.pause = true
    window.studio.stop = async () => window.studio.fixture.resume()
  })
  await reply(answer)
  await send('Design the Ember system')
  await page.waitForFunction(() => !!window.studio.fixture.resume)
  const finish = () => page.evaluate(() => window.studio.fixture.resume())
  return { row, editor, box, queue, send, finish }
}
const prompts = (requests) => requests.map((r) => r.payload.conversation.at(-1).text)

test('System follow-ups drain in order against the latest files, without consuming the composer', async () => {
  await withStudio(async (studio) => {
    const { click, turns, reply, saved } = studio
    const { editor, box, queue, send, finish } = await begin(studio)
    await click('Save when ready', editor)
    const delivery = editor.getByLabel('Message controls').getByLabel('Follow-up delivery')
    assert.equal(await delivery.count(), 0)
    await box.fill('Inspect the palette')
    assert.ok(await delivery.getByTitle('Interrupt & send').isEnabled())
    await click('Queue message', delivery)
    assert.equal(await delivery.count(), 0)
    await editor.getByTitle('Save when ready').waitFor()
    await send('Check the buttons')
    await box.fill('Unsent')
    assert.equal((await turns()).length, 1)
    await reply({ answer: 'Palette OK.' })
    await reply({ answer: 'Buttons OK.' })
    await finish()
    await editor.getByText('Buttons OK.', { exact: true }).waitFor()
    assert.equal(await queue.count(), 0)
    assert.equal(await box.inputValue(), 'Unsent')
    const requests = await turns()
    assert.deepEqual(prompts(requests), [
      'Design the Ember system',
      'Inspect the palette',
      'Check the buttons',
    ])
    assert.equal(requests[1].payload.name, 'Ember')
    assert.ok(requests[1].payload.system.files['components/Button/preview.html'])
    assert.equal(requests[2].payload.conversation.at(-2).text, 'Palette OK.')
    const { w } = await saved()
    assert.equal(w.systemEditor.savedFollowUps, undefined)
    assert.equal(w.data.brand, undefined)
  })
})

test('Pausing, editing, moving and removing keep text in this system chat only after reload', async () => {
  await withStudio(async (studio) => {
    const { page, click, saved, turns } = studio
    const { row, editor, box, queue, send, finish } = await begin(studio, { answer: 'Ready.' })
    await editor.locator('.cp-chat').evaluate((el) => (el.style.width = '300px'))
    await send('Spacing')
    await send('Palette')
    await send('Remove me')
    await click('Edit queued message', queue)
    const edit = queue.getByLabel('Queued message text')
    await edit.fill('Spacing changed')
    await finish()
    await editor.getByText('Ready.', { exact: true }).waitFor()
    assert.equal(await edit.evaluate((el) => document.activeElement === el), true)
    await edit.press('Control+Enter')
    await queue.getByTitle('Move message up').nth(1).click()
    await queue.getByTitle('Remove from queue').last().click()
    await box.fill('Keep this draft')
    assert.ok(await queue.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    const { w } = await saved()
    assert.deepEqual(
      w.systemEditor.savedFollowUps.map((d) => d.text),
      ['Palette', 'Spacing changed'],
    )
    assert.deepEqual(Object.keys(w.systemEditor.savedFollowUps[0]).sort(), ['id', 'text'])
    assert.equal((await turns()).length, 1)
    await click('New chat', editor)
    assert.equal(await queue.count(), 0)
    await click('Switch chat', editor)
    await editor.locator('.menu .popover button').first().click()
    await queue.waitFor()
    await saved()
    await page.reload()
    await row.click()
    const recovered = editor.getByLabel('Recovered drafts')
    await recovered.getByText('Spacing changed').waitFor()
    assert.equal(await box.inputValue(), 'Keep this draft')
    assert.equal(await recovered.getByTitle('Restore to composer').first().isDisabled(), true)
    await box.clear()
    await click('Restore to composer', recovered)
    assert.equal(await box.inputValue(), 'Palette')
    await click('Discard recovered draft', recovered)
    assert.equal((await turns()).length, 0)
  })
})

test('A failed system turn pauses later messages and retry leaves a new draft untouched', async () => {
  await withStudio(async (studio) => {
    const { click, turns, reply } = studio
    const { editor, box, queue, send, finish } = await begin(studio, { broken: true })
    await send('Review contrast')
    await box.fill('Keep me')
    await finish()
    await queue.getByText(/reply failed/).waitFor()
    await reply({ answer: 'Retried.' })
    await click('Try again', editor)
    await editor.getByText('Retried.', { exact: true }).waitFor()
    assert.equal(await box.inputValue(), 'Keep me')
    assert.deepEqual(prompts(await turns()), ['Design the Ember system', 'Design the Ember system'])
    await reply({ answer: 'Reviewed.' })
    await click('Resume messages', queue)
    await editor.getByText('Reviewed.', { exact: true }).waitFor()
    assert.equal(await box.inputValue(), 'Keep me')
    assert.equal((await turns()).length, 3)
  })
})

test('Stopping pauses a system queue and interrupt sends only the selected replacement first', async () => {
  await withStudio(async (studio) => {
    const { click, turns, reply, page } = studio
    const { editor, box, queue, send } = await begin(studio)
    await send('Review later')
    await box.fill('Keep drafting')
    await click('Stop', editor)
    await queue.getByText('Reply stopped.').waitFor()
    assert.equal(await box.inputValue(), 'Keep drafting')
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await reply({ answer: 'Ignored' })
    await box.press('Enter')
    await editor.getByTitle('Stop', { exact: true }).waitFor()
    await reply({ answer: 'Replaced.' })
    await send('Do this now', 'Control+Enter')
    await editor.getByText('Replaced.', { exact: true }).waitFor()
    assert.equal(await editor.getByLabel('System name').count(), 0)
    assert.deepEqual(prompts(await turns()), ['Design the Ember system', 'Keep drafting', 'Do this now'])
    await reply({ answer: 'Finally.' })
    await click('Send queued message now', queue)
    await editor.getByText('Finally.', { exact: true }).waitFor()
    assert.equal(prompts(await turns()).at(-1), 'Review later')
  })
})

test('Switching systems cannot reroute follow-ups or send through another account', async () => {
  await withStudio(async (studio) => {
    const { page, saved, turns, reply, click } = studio
    const { state, w } = await saved()
    const other = structuredClone(w)
    other.id = 'other-system'
    other.name = 'Other system'
    other.chats[0].id = other.thread = 'other-chat'
    other.data.designs[0].id = other.active = 'other-design'
    state.projects[0].workspaces.push(other)
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    const { editor, queue, send, finish } = await begin(studio)
    await send('Only for Ember')
    const row = (id) => page.locator('[data-workspace="' + id + '"] .sb-system')
    await row(other.id).click()
    await editor.locator('.cp-empty').waitFor()
    await finish()
    await row(w.id).getByText('Draft').waitFor()
    assert.equal(await queue.count(), 0)
    assert.equal((await turns()).length, 1)
    const profile = (activeProfile) =>
      page.evaluate(async (activeProfile) => {
        const accounts = await window.studio.providers()
        accounts.Codex.activeProfile = activeProfile
        window.dispatchEvent(new CustomEvent('provider-info', { detail: accounts }))
      }, activeProfile)
    await profile('different')
    await row(w.id).click()
    await queue.getByText(/original model/).waitFor()
    await click('Resume messages', queue)
    assert.equal((await turns()).length, 1)
    await profile('')
    await reply({ answer: 'For Ember.' })
    await click('Resume messages', queue)
    await editor.getByText('For Ember.', { exact: true }).waitFor()
    const requests = await turns()
    assert.equal(requests.length, 2)
    assert.equal(requests[1].payload.name, 'Ember')
    assert.equal(requests[1].payload.conversation.at(-1).text, 'Only for Ember')
  })
})

test('Library system queue respects command-enter and prevents closing over pending text', async () => {
  await withStudio(async ({ page, click, turns, reply, saved }) => {
    await page.evaluate(() =>
      localStorage.setItem('sorolla.preferences.v1', JSON.stringify({ commandEnter: true })),
    )
    await page.reload()
    await click('Design systems', page.locator('#sidebar'))
    await click('Create design system')
    const editor = page.getByRole('dialog', { name: 'Design system', exact: true })
    const box = editor.locator('.sw-composer textarea')
    const queue = editor.getByLabel('Message queue')
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await reply(firstReply)
    await box.fill('Build Ember')
    await box.press('Meta+Enter')
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await click('Save when ready', editor)
    await box.fill('Follow up')
    await box.press('Enter')
    assert.equal(await box.inputValue(), 'Follow up\n')
    await box.press('Control+Enter')
    await click('Pause messages', queue)
    await page.evaluate(() => window.studio.fixture.resume())
    await editor.getByLabel('System name').waitFor()
    await box.fill('Later')
    await click('Queue message', editor)
    await click('Save system', editor)
    await editor.getByText(/Finish or clear the pending messages/).waitFor()
    assert.equal((await turns()).length, 1)
    await reply({ answer: 'First.' })
    await reply({ answer: 'Second.' })
    await click('Resume messages', queue)
    await editor.getByText('Second.', { exact: true }).waitFor()
    assert.deepEqual(prompts(await turns()), ['Build Ember', 'Follow up', 'Later'])
    await click('Save system', editor)
    await editor.waitFor({ state: 'hidden' })
    assert.equal((await saved()).state.systems.filter((s) => s.brand.name === 'Ember').length, 1)
  })
})

test('A system follow-up pins the first matching identity after a lightweight status', async () => {
  await withStudio(async (studio) => {
    const { click, turns, reply, page, saved } = studio
    const { row, editor, queue, send, finish } = await begin(studio, { answer: 'First reply.' })
    await send('For the original account')
    await click('Close', editor)
    await editor.waitFor({ state: 'hidden' })
    const identify = (...updates) =>
      page.evaluate(async (updates) => {
        const accounts = await window.studio.providers()
        for (const [identity, activeProfile = ''] of updates) {
          window.dispatchEvent(
            new CustomEvent('provider-info', {
              detail: { ...accounts, Codex: { ...accounts.Codex, identity, activeProfile } },
            }),
          )
        }
      }, updates)
    await identify(['unrelated', 'another-profile'], ['first-account'], ['second-account'])
    await finish()
    await row.click()
    await queue.getByText(/original model/).waitFor()
    await click('Resume messages', queue)
    assert.equal((await turns()).length, 1)
    assert.doesNotMatch(JSON.stringify((await saved()).w.systemEditor), /first-account|second-account/)
    await identify(['first-account'])
    await reply({ answer: 'Sent to the right account.' })
    await click('Resume messages', queue)
    await editor.getByText('Sent to the right account.', { exact: true }).waitFor()
    assert.equal((await turns()).length, 2)
  })
})

test('Switching system chats while editing leaves the other paused queue usable', async () => {
  await withStudio(async (studio) => {
    const { click, turns, reply, page } = studio
    const { editor, queue, send, finish } = await begin(studio, {
      title: 'Palette choices',
      answer: 'Ready A.',
    })
    await send('Review colors')
    await click('Pause messages', queue)
    await finish()
    await editor.getByText('Ready A.', { exact: true }).waitFor()
    await click('New chat', editor)
    await page.evaluate(() => {
      delete window.studio.fixture.resume
      window.studio.fixture.pause = true
    })
    await reply({ title: 'Type choices', answer: 'Ready B.' })
    await send('Check type')
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await send('Review headings')
    await click('Pause messages', queue)
    await finish()
    await editor.getByText('Ready B.', { exact: true }).waitFor()
    const switchTo = async (title) => {
      await click('Switch chat', editor)
      await editor.getByText(title, { exact: true }).click()
    }
    await switchTo('Palette choices')
    await click('Edit queued message', queue)
    await queue.getByLabel('Queued message text').fill('Uncommitted color edit')
    await switchTo('Type choices')
    await queue.getByTitle('Resume messages').waitFor()
    assert.equal(await queue.getByLabel('Queued message text').count(), 0)
    assert.deepEqual(await queue.locator('.cq-text').allTextContents(), ['Review headings'])
    await reply({ answer: 'Finished B.' })
    await click('Resume messages', queue)
    await editor.getByText('Finished B.', { exact: true }).waitFor()
    assert.deepEqual(prompts(await turns()), ['Design the Ember system', 'Check type', 'Review headings'])
    await switchTo('Palette choices')
    await queue.getByText('Review colors', { exact: true }).waitFor()
  })
})

test('A system starts with local evidence and previews model styles without applying unfinished files', async () => {
  await withStudio(async ({ page, click, reply, turns, saved, shot }) => {
    await page.locator('.sb-system').first().click()
    const editor = page.locator('.sw-file')
    const box = editor.locator('.sw-composer textarea')
    const preview = editor.locator('.sw-build')
    await page.evaluate(() => {
      window.studio.fixture.pause = true
      window.studio.extract = async () => ({
        source: 'Example',
        files: 32,
        colors: ['#F8F3EC', '#142E41', '#EF633D', '#FADEB5', '#16495C'].map((value, i) => ({
          value,
          name: 'brand-' + i,
          count: 2,
        })),
        fonts: ['Georgia', 'Avenir Next'],
        radii: [8],
        spacing: [4, 8, 16, 24, 32],
        patterns: [
          { role: 'Button', count: 10, styles: [] },
          { role: 'Field', count: 4, styles: [] },
        ],
      })
    })
    await click('Attach', editor)
    assert.equal(await editor.getByTitle('Chat actions').count(), 0)
    await editor
      .getByRole('group', { name: 'Message controls' })
      .getByRole('button', { name: 'Code folder' })
      .click()
    await editor.getByText('32 files scanned').waitFor()
    await reply(firstReply)
    await box.fill('Build the Ember system from this app')
    await click('Send', editor)
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await preview.getByText('From 32 files').waitFor()
    assert.equal(await preview.locator('.sw-build-palette i').count(), 5)
    assert.ok((await preview.locator('.sw-build-palette i').first().boundingBox()).width > 40)
    assert.ok((await preview.locator('.sw-build-type svg').boundingBox()).width > 50)
    assert.equal(await preview.getByText('Button', { exact: true }).count(), 1)
    await shot('building-source', editor)
    await page.evaluate(() => {
      const fixture = window.studio.fixture
      fixture.emit({ kind: 'status', id: 'phase', label: 'Processing request', state: 'running' })
      fixture.emit({ kind: 'thought', id: 'thought', label: 'Checking type contrast on warm surfaces.' })
      fixture.progress(
        JSON.stringify({
          preview: {
            name: 'Ember',
            colors: ['#E35F45', '#2B1D16'],
            fonts: ['Georgia'],
            update: 'Using terracotta for primary actions.',
          },
        }),
      )
    })
    await editor.locator('.cp-chat').getByText('Checking type contrast on warm surfaces.').waitFor()
    await editor.locator('.cp-chat').getByText('Read styles from 32 files').waitFor()
    await editor.locator('.cp-chat').getByText('Using terracotta for primary actions.').waitFor()
    assert.equal(await preview.locator('.sw-build-palette i').count(), 2)
    const update = (text) => page.evaluate((text) => window.studio.fixture.progress(text), text)
    await update('{"name":"Ember","tokens":{"color":')
    await preview.getByText('Building the palette').waitFor()
    assert.equal(await preview.locator('.sw-build-palette i').count(), 2)
    await update(
      '{"name":"Ember","tokens":{"color":{"tokens":[{"name":"paper","value":"#FEF2CA"},{"name":"ink","value":"#1',
    )
    await preview.getByText('#FEF2CA').waitFor()
    assert.equal(await preview.locator('.sw-build-palette i').count(), 1)
    await update(
      JSON.stringify({ name: 'Ember', tokens: firstReply.tokens }).slice(0, -1) +
        ',"files":{"components/Button/preview.html":"<script>UNTRUSTED',
    )
    await preview.getByText('Drafting Button').waitFor()
    assert.equal(await preview.getByText('Button', { exact: true }).count(), 1)
    assert.ok((await preview.locator('.sw-build-palette i').count()) >= 5)
    assert.doesNotMatch(await editor.innerText(), /UNTRUSTED|preview.html/)
    assert.equal(await editor.getByLabel('System name').count(), 0)
    assert.ok(!(await saved()).w.systemEditor?.draft)
    await shot('building-live', editor)
    await page.setViewportSize({ width: 960, height: 670 })
    await page.emulateMedia({ colorScheme: 'dark' })
    assert.ok(await preview.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shot('building-live-compact', editor)
    await page.evaluate(() => window.studio.fixture.resume())
    await editor.getByText(firstReply.answer).waitFor()
    assert.equal(await preview.count(), 0)
    assert.equal(await editor.getByLabel('System name').inputValue(), 'Ember')
    assert.equal((await turns()).length, 1)
  })
})
