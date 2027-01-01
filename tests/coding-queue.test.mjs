import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

async function begin({ page, click }) {
  await page.evaluate(() => {
    const turn = (prompt) => ({ prompt, started: Date.now(), activity: [], messages: [] })
    const snapshot = () => structuredClone(window.run)
    window.attempts = []
    Object.assign(window.studio, {
      installedAgents: async () => ['Codex'],
      implementationFolder: async () => '/web',
      implementationRepo: async () => ({ root: '/web', base: 'main', sha: '12345678' }),
      startImplementation: async ({ key, agent, model, prompt, sizes, frames, chatScope }) => {
        window.scopes = [chatScope]
        window.studio.implementationReference = async (_key, _id, index) => frames[index]
        window.run = {
          key,
          agent,
          model,
          id: 'run',
          target: 'Web',
          title: 'Implement',
          references: sizes,
          base: 'main',
          phase: 'running',
          branch: 'sorolla/web',
          path: '/tree/web',
          files: [],
          images: [],
          diff: '',
          turns: [turn(prompt)],
        }
        return snapshot()
      },
      implementationReview: async () => snapshot(),
      implementationAction: async (key, id, action, prompt, chatScope) => {
        const run = window.run
        if (key !== run.key || id !== run.id) throw Error('Wrong session')
        if (action === 'stop') run.phase = 'stopped'
        else if (action === 'follow-up') {
          window.scopes.push(chatScope)
          window.attempts.push(prompt)
          if (run.phase === 'running') throw Error('Already running')
          if (window.reject) throw Error('Agent unavailable')
          run.phase = 'running'
          run.turns.push(turn(prompt))
        } else throw Error('Unexpected action')
        return snapshot()
      },
    })
  })
  await page.getByRole('button', { name: 'Implement in project', exact: true }).click()
  await click('Choose project folder')
  await click('Run agent')
  await page.getByTitle('Stop agent', { exact: true }).waitFor()
  const box = page.getByLabel('Follow up with agent', { exact: true })
  return {
    box,
    send: async (value) => {
      await box.fill(value)
      await box.press('Enter')
    },
    finish: (phase = 'ready') =>
      page.evaluate((phase) => {
        window.run.phase = phase
      }, phase),
    attempts: () => page.evaluate(() => window.attempts),
    wait: (n) => page.waitForFunction((n) => window.attempts.length >= n, n),
    queue: page.getByLabel('Message queue'),
  }
}

test('Coding launch, queued delivery and direct follow-ups offer on-demand search in the original folder', async () => {
  await withStudio(async (studio) => {
    const { page, saved } = studio
    const { state, w, c } = await saved()
    w.chats.push({
      ...c,
      id: 'sibling',
      name: 'Layout',
      messages: [
        { role: 'user', text: 'Forma navigation sizing?' },
        { role: 'assistant', text: 'Use a 36px toolbar.' },
        { role: 'user', text: 'Checkout.tsx hover state?' },
        { role: 'assistant', text: 'Highlight with mint.' },
      ],
    })
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    const { send, finish, wait } = await begin(studio)
    await send('Match the Checkout.tsx hover')
    await finish()
    await wait(1)
    await page.getByTitle('Stop agent', { exact: true }).waitFor()
    await finish()
    await page.locator('[data-phase=ready]').waitFor()
    await send('Use the navigation sizing')
    await wait(2)
    assert.deepEqual(await page.evaluate(() => window.scopes), [w.id, w.id, w.id])
    const [hover, sizing, missing] = await page.evaluate(() => {
      const [folder] = window.scopes
      const search = window.studio.fixture.searchChats
      return [
        search(folder, window.run.key, 'Checkout.tsx'),
        search(folder, window.run.key, 'navigation sizing'),
        search('wrong-folder', window.run.key, 'navigation'),
      ]
    })
    assert.deepEqual(
      hover.map((e) => e.reply),
      ['Highlight with mint.'],
    )
    assert.deepEqual(
      sizing.map((e) => e.reply),
      ['Use a 36px toolbar.'],
    )
    assert.deepEqual(missing, [])
    assert.doesNotMatch(JSON.stringify((await saved()).c), /Highlight with mint|36px toolbar/)
  })
})

test('Coding follow-ups keep order and a newer draft, even when another tab is open', async () => {
  await withStudio(async (studio) => {
    const { page, click, saved } = studio
    const { box, send, finish, attempts, wait, queue } = await begin(studio)
    const delivery = page.getByLabel('Message controls').getByLabel('Follow-up delivery')
    assert.equal(await delivery.count(), 0)
    await box.fill('First follow-up')
    assert.equal(await delivery.getByRole('button').count(), 1)
    await click('Queue message', delivery)
    assert.equal(await delivery.count(), 0)
    assert.ok(await box.evaluate((el) => el === document.activeElement))
    await send('Old text')
    await send('Remove me')
    await queue.getByTitle('Remove from queue').last().click()
    await queue.getByTitle('Edit queued message').last().click()
    await page.getByLabel('Queued message text').fill('Revised')
    await click('Save queued message')
    await queue.getByTitle('Move message up').last().click()
    await box.fill('Revised')
    await finish()
    await page.locator('[data-phase=ready]').waitFor()
    assert.deepEqual(await attempts(), [])
    await click('Resume messages')
    await wait(1)
    assert.equal(await box.inputValue(), 'Revised')
    assert.deepEqual(await attempts(), ['Revised'])
    await page.locator('.tab:not(.coding-tab) button').first().click()
    await page.locator('.board iframe').first().waitFor()
    await finish()
    await wait(2)
    assert.deepEqual(await attempts(), ['Revised', 'First follow-up'])
    const { w, c } = await saved()
    assert.ok(!c.coding)
    const thread = w.chats.find((c) => c.coding)
    assert.equal(thread.savedFollowUps, undefined)
    assert.equal(thread.draft, 'Revised')
  })
})

test('Coding failures, account changes and Stop pause pending follow-ups for explicit retry', async () => {
  await withStudio(async (studio) => {
    const { page, click } = studio
    const { send, finish, attempts, wait, queue } = await begin(studio)
    await page.evaluate(async () => {
      const info = await window.studio.providers()
      window.profile = (activeProfile) =>
        window.dispatchEvent(
          new CustomEvent('provider-info', {
            detail: { ...info, Codex: { ...info.Codex, activeProfile } },
          }),
        )
      window.profile('other')
    })
    await send('Later')
    await send('Last')
    await finish('failed')
    await queue.getByText(/agent failed/).waitFor()
    await click('Resume messages')
    await queue.getByText(/original coding account/).waitFor()
    assert.deepEqual(await attempts(), [])
    await page.evaluate(() => {
      window.profile()
      window.reject = true
    })
    await click('Resume messages')
    await queue.getByText('Agent unavailable').waitFor()
    assert.deepEqual(await queue.locator('.cq-text').allTextContents(), ['Later', 'Last'])
    await page.evaluate(() => {
      window.reject = false
    })
    await click('Resume messages')
    await wait(2)
    await click('Stop agent')
    await page.locator('[data-phase=stopped]').waitFor()
    await queue.getByText(/Agent stopped/).waitFor()
    assert.deepEqual(await attempts(), ['Later', 'Later'])
    await click('Resume messages')
    await wait(3)
    assert.deepEqual(await attempts(), ['Later', 'Later', 'Last'])
  })
})

test('A coding queue keeps the first identity reported for its original profile', async () => {
  await withStudio(async (studio) => {
    const { page, click } = studio
    await page.evaluate(async () => {
      const info = await window.studio.providers()
      window.account = (identity, activeProfile = 'main') =>
        window.dispatchEvent(
          new CustomEvent('provider-info', {
            detail: { ...info, Codex: { ...info.Codex, activeProfile, identity } },
          }),
        )
      window.account()
    })
    const { send, finish, attempts, wait, queue } = await begin(studio)
    await send('Only for A')
    await page.evaluate(() => {
      window.account('Unrelated', 'other')
      window.account('A')
      window.account('B')
    })
    await finish()
    await page.waitForFunction(() => window.attempts.length || document.querySelector('[data-phase=ready]'))
    assert.deepEqual(await attempts(), [])
    await queue.getByText(/original coding account/).waitFor()
    await page.evaluate(() => window.account('A'))
    await click('Resume messages')
    await wait(1)
    assert.deepEqual(await attempts(), ['Only for A'])
  })
})

test('Published repositories and restarts never run pending coding messages', async () => {
  await withStudio(async (studio) => {
    const { page, saved, click } = studio
    const { send, finish, attempts, queue } = await begin(studio)
    await send('Hold this')
    await page.evaluate(() => {
      window.run.repositories = [{ phase: 'published', pushed: 'sha', branch: 'app' }]
    })
    await finish()
    await queue.getByText(/Publishing has started/).waitFor()
    assert.deepEqual(await attempts(), [])
    assert.equal(await queue.getByTitle('Resume messages').count(), 0)
    const { c } = await saved()
    assert.deepEqual(Object.keys(c.savedFollowUps[0]).sort(), ['id', 'text'])
    await page.addInitScript(() => {
      if (window !== window.top) return
      window.studio.implementationReview = async () => undefined
      window.studio.implementationAction = async () => {
        window.sent = true
      }
    })
    await page.reload()
    await page.getByLabel('Recovered drafts').getByText('Hold this').waitFor()
    await click('Discard recovered draft')
    assert.equal((await saved()).c.savedFollowUps, undefined)
    assert.equal(await page.evaluate(() => window.sent), undefined)
  })
})

test('Send next respects the running coding turn and Send now leaves the other messages paused', async () => {
  await withStudio(async (studio) => {
    const { page, click } = studio
    const { box, send, finish, wait, queue, attempts } = await begin(studio)
    await send('First')
    await send('Second')
    await send('Third')
    await queue.getByTitle('Send next after this coding turn').last().click()
    await box.fill('Draft in progress')
    assert.deepEqual(await attempts(), [])
    await finish()
    await wait(1)
    assert.deepEqual(await attempts(), ['Third'])
    await click('Pause messages', queue)
    await finish()
    await page.locator('[data-phase=ready]').waitFor()
    await queue.getByTitle('Send queued message now').last().click()
    await wait(2)
    assert.deepEqual(await attempts(), ['Third', 'Second'])
    await finish()
    await page.locator('[data-phase=ready]').waitFor()
    assert.equal(await queue.getAttribute('data-state'), 'paused')
    assert.equal(await box.inputValue(), 'Draft in progress')
    assert.deepEqual(await attempts(), ['Third', 'Second'])
    await click('Resume messages', queue)
    await wait(3)
    assert.deepEqual(await attempts(), ['Third', 'Second', 'First'])
  })
})
