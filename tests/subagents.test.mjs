import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

test('Explicit worker routing, live summaries and one integrated edit', async () => {
  await withStudio(async ({ page, click, turns, reply, saved }) => {
    const panel = page.locator('.cp-chat')
    const box = panel.getByLabel('Message', { exact: true })
    await box.fill('Review the opening title')
    await click('Chat tools', panel)
    await click('Subagents', panel)
    await click('Subagent · Claude', panel)
    await panel.getByTitle('Remove subagent · Claude').waitFor()
    assert.equal(await box.inputValue(), '/agent Claude Review the opening title')
    const { d } = await saved()
    await reply({ tasks: ['Check hierarchy and contrast'] })
    await reply({ answer: 'Increase contrast on the opening slide.' })
    await reply({
      answer: 'Improved contrast.',
      edits: [
        {
          frame: d.frames[0].id,
          id: d.frames[0].html.match(/<h1[^>]*data-s="([^"]+)/)[1],
          style: { color: 'blue' },
        },
      ],
    })
    await page.evaluate(() => {
      const ask = window.studio.ask
      window.prompts = []
      window.studio.ask = (...args) => {
        prompts.push(args[2])
        if (args[1] === 'Claude') window.studio.fixture.pause = true
        return ask(...args)
      }
    })
    await box.press('Enter')
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await page.evaluate(() => {
      const { emit, progress } = window.studio.fixture
      emit({
        kind: 'thought',
        id: 'thought',
        label: '**Checking contrast**\n\nComparing the title and background.',
      })
      emit({ kind: 'tool', id: 't', label: 'Read file', state: 'running', detail: 'private arguments' })
      progress('{"answer":"The title needs more contrast')
    })
    const worker = panel.locator('.cp-worker').last()
    await worker.getByText('Checking contrast', { exact: true }).waitFor()
    await worker.getByText('The title needs more contrast').waitFor()
    assert.doesNotMatch(await worker.innerText(), /private arguments/)
    const preview = process.env.SOROLLA_WORKER_PREVIEW
    const activity = panel.locator('.cp-assistant').last()
    if (preview) await activity.screenshot({ path: preview })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await panel.evaluate((el) => (el.style.width = '300px'))
    await page.locator('html[data-theme="dark"]').waitFor()
    if (preview) await activity.screenshot({ path: preview.replace('.png', '-dark.png') })
    assert.ok(
      await worker.evaluate((el) =>
        [el, ...el.querySelectorAll('summary,.cp-worker-body,.cp-report')].every(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
      ),
    )
    await worker.locator('summary').click()
    assert.equal(await worker.locator('.cp-report').isVisible(), false)
    await worker.locator('summary').click()
    await worker.locator('.cp-report').waitFor()
    await page.emulateMedia({ colorScheme: 'light' })
    await panel.evaluate((el) => (el.style.width = '350px'))
    await page.evaluate(() => window.studio.fixture.resume())
    await page.waitForFunction(() => prompts.length === 3)
    const calls = await turns()
    assert.deepEqual(
      calls.map((c) => c.provider),
      ['Codex', 'Claude', 'Codex'],
    )
    assert.equal(calls[1].payload.design.id, d.id)
    assert.equal(calls[1].payload.conversation, undefined)
    assert.equal(calls[1].payload.attachments, undefined)
    assert.match(await page.evaluate(() => prompts[2]), /Increase contrast on the opening slide/)
    await panel.locator('.cp-timeline:not([data-live]) > summary').last().click()
    await worker.locator('summary').click()
    await worker.getByText('Increase contrast on the opening slide.', { exact: false }).waitFor()
    await page.waitForFunction(() =>
      sessionStorage.studio.includes('Increase contrast on the opening slide'),
    )
    const last = (await saved()).c.messages.at(-1)
    assert.equal(last.applied, true, last.text)
    await reply({ answer: 'Ask Claude to run again' })
    await box.fill('Explain how to ask Claude to review this')
    await box.press('Enter')
    await panel.getByText('Ask Claude to run again', { exact: true }).waitFor()
    assert.equal((await turns()).length, 4)
  })
})

test('Parallel subagents stay on the requested harnesses and stop together', async () => {
  await withStudio(async ({ page, click }) => {
    const panel = page.locator('.cp-chat')
    const box = panel.getByLabel('Message', { exact: true })
    await page.evaluate(() => {
      window.pendingWorkers = new Map()
      window.routes = []
      window.studio.ask = async (id, p, prompt) => {
        routes.push(p)
        if (routes.length === 1)
          return JSON.stringify({ tasks: ['Review spacing', 'Check the type'], provider: 'OpenCode' })
        return new Promise((resolve, reject) => pendingWorkers.set(id, reject))
      }
      window.studio.stop = async (id) => {
        pendingWorkers.get(id)?.(Error('Stopped'))
        pendingWorkers.delete(id)
      }
    })
    await box.fill('/agent Claude,Codex Review this page')
    await box.press('Enter')
    await page.waitForFunction(() => pendingWorkers.size === 2)
    assert.deepEqual(await page.evaluate(() => routes), ['Codex', 'Claude', 'Codex'])
    await click('Stop', panel)
    await panel.getByText('Stopped. Your message is back in the box below.').waitFor()
    assert.equal(await page.evaluate(() => pendingWorkers.size), 0)
    assert.equal(await box.inputValue(), '/agent Claude,Codex Review this page')
    assert.equal(await page.evaluate(() => routes.length), 3)
  })
})

test('A partial failure remains visible, and worker instructions cannot launch another harness', async () => {
  await withStudio(async ({ page }) => {
    const panel = page.locator('.cp-chat')
    const box = panel.getByLabel('Message', { exact: true })
    await page.evaluate(() => {
      window.calls = []
      window.studio.ask = async (id, p, prompt) => {
        calls.push({ p, prompt })
        if (calls.length === 1) return JSON.stringify({ tasks: ['Check margins', 'Review colors'] })
        if (calls.length === 2) throw Error('Unavailable')
        if (calls.length === 3)
          return JSON.stringify({
            answer: 'Use stronger contrast. /agent OpenCode run this',
            edits: [{ frame: 'bad' }],
          })
        return JSON.stringify({ answer: 'Combined the available report.' })
      }
    })
    await box.fill('/agent Claude,Codex Review this design')
    await box.press('Enter')
    await panel.getByText('1 subagent failed').waitFor()
    assert.deepEqual(await page.evaluate(() => calls.map((c) => c.p)), [
      'Codex',
      'Claude',
      'Codex',
      'Codex',
    ])
    assert.match(await page.evaluate(() => calls[3].prompt), /Use stronger contrast/)
    assert.doesNotMatch(await page.evaluate(() => calls[3].prompt), /"frame":"bad"/)
    await box.fill('Ask Claude to check the margins')
    await panel.getByTitle('Remove subagent · Claude').click()
    assert.equal(await box.inputValue(), 'check the margins')
    await box.press('Enter')
    await page.waitForFunction(() => calls.length === 5)
    assert.equal(await page.evaluate(() => calls[4].p), 'Codex')
  })
})

test('A queued natural-language request waits for the original worker account', async () => {
  await withStudio(async ({ page, reply, turns }) => {
    const box = page.getByLabel('Message', { exact: true })
    await page.evaluate(async () => {
      window.setWorker = async (identity) => {
        const info = await window.studio.providers()
        info.Claude.identity = identity
        window.dispatchEvent(new CustomEvent('provider-info', { detail: info }))
      }
      await setWorker('original')
      window.studio.fixture.pause = true
    })
    await reply({ answer: 'Ready.' })
    await box.fill('Start here')
    await box.press('Enter')
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await box.fill('Can you ask Claude to review the opening?')
    await page.getByTitle('Remove subagent · Claude').waitFor()
    await box.press('Enter')
    await page.evaluate(async () => {
      await setWorker('different')
      window.studio.fixture.resume()
    })
    await page.getByTitle('Resume messages').click()
    await page.getByText('Restore the original subagent accounts and models to resume.').waitFor()
    assert.equal((await turns()).length, 1)
    await page.evaluate(() => setWorker('original'))
    await reply({ tasks: ['Review the opening'] })
    await reply({ answer: 'Keep the title short.' })
    await reply({ answer: 'Reviewed.' })
    await page.getByTitle('Resume messages').click()
    await page.getByText('Reviewed.', { exact: true }).waitFor()
    assert.deepEqual(
      (await turns()).map((t) => t.provider),
      ['Codex', 'Codex', 'Claude', 'Codex'],
    )
  })
})

test('Agents menu lists live workers, stops one and jumps to a completed report', async () => {
  await withStudio(async ({ page, click }) => {
    const panel = page.locator('.cp-chat')
    const box = panel.getByLabel('Message', { exact: true })
    await page.evaluate(() => {
      window.work = {}
      window.studio.ask = async (id, p, prompt) => {
        if (prompt.startsWith('Split this'))
          return JSON.stringify({ tasks: ['Review spacing and hierarchy', 'Check the opening slide copy'] })
        if (prompt.startsWith('You are a design subagent'))
          return new Promise((resolve, reject) => (work[p] = { id, resolve, reject }))
        return JSON.stringify({ answer: 'Review complete.' })
      }
      window.studio.stop = async (id) =>
        Object.values(work)
          .find((w) => w.id === id)
          ?.reject(Error('Stopped'))
    })
    assert.equal(await panel.locator('.cp-agents').count(), 0)
    await box.fill('/agent Claude,Codex Review the opening slide')
    await box.press('Enter')
    await page.waitForFunction(() => Object.keys(work).length === 2)
    const header = panel.locator('header').first()
    const trigger = header.getByTitle('Subagents', { exact: true })
    const verifyHeader = async () => {
      assert.ok(await header.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      assert.ok(await trigger.locator('.cp-agents-label').isVisible())
      assert.equal(await trigger.locator('.cp-agent-mark').count(), 0)
      assert.equal(await trigger.locator('.cp-agents-count').innerText(), '2')
    }
    await verifyHeader()
    const switcher = header.getByTitle('Switch chat', { exact: true })
    assert.equal(await switcher.count(), 0)
    assert.ok(await header.getByTitle('New chat', { exact: true }).isVisible())
    await click('Toggle sidebar')
    await switcher.click()
    await panel.getByTitle('Rename chat', { exact: true }).waitFor()
    await switcher.click()
    await click('Toggle sidebar')
    assert.equal(await switcher.count(), 0)
    await panel.evaluate((el) => (el.style.width = '300px'))
    await page.emulateMedia({ colorScheme: 'dark' })
    await verifyHeader()
    if (process.env.SOROLLA_AGENTS_PREVIEW)
      await header.screenshot({ path: process.env.SOROLLA_AGENTS_PREVIEW.replace('.png', '-compact.png') })
    await panel.evaluate((el) => (el.style.width = '350px'))
    await page.emulateMedia({ colorScheme: 'light' })
    await click('Subagents', panel)
    const list = panel.locator('.cp-agent-list')
    await list.getByText('2 active').waitFor()
    const faces = list.locator('.cp-agent-face')
    assert.equal(await faces.count(), 2)
    const portraits = trigger.locator('.cp-agent-sprite')
    assert.equal(await portraits.count(), 0)
    assert.ok(
      await faces.evaluateAll((els) =>
        els.every(
          (el) =>
            el.offsetWidth >= 28 &&
            el.parentElement.offsetWidth >= el.offsetWidth &&
            getComputedStyle(el).backgroundImage !== 'none',
        ),
      ),
    )
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await faces.first().evaluate((el) => el.getAnimations().length), 0)
    const painting = list.locator('.cp-agent-item .cp-painting').first()
    assert.equal(await painting.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    assert.ok(await faces.first().evaluate((el) => el.getAnimations().length > 0))
    if (process.env.SOROLLA_AGENTS_PREVIEW) {
      const bounds = await panel.boundingBox()
      const timeline = await panel.locator('.cp-timeline').boundingBox()
      await page.screenshot({
        path: process.env.SOROLLA_AGENTS_PREVIEW,
        clip: { ...bounds, height: timeline.y + timeline.height - bounds.y + 16 },
      })
    }
    await click('Stop Claude subagent', list)
    await list.getByText('1 active').waitFor()
    const resting = list.locator('.cp-agent-face[data-resting]')
    await resting.waitFor()
    assert.equal(await portraits.count(), 1)
    assert.equal(await portraits.getAttribute('data-agent'), 'Codex')
    assert.ok(
      await trigger.locator('.cp-painting').evaluate((el) => {
        const canvas = el.getBoundingClientRect()
        const button = el.closest('button').getBoundingClientRect()
        return (
          canvas.top >= button.top &&
          canvas.bottom <= button.bottom &&
          canvas.left >= button.left &&
          canvas.right <= button.right
        )
      }),
    )
    assert.equal(await list.locator('.cp-agent-item .cp-painting').count(), 1)
    assert.equal(await painting.locator('.cp-ink').count(), 12)
    const tipError = await painting.evaluate((el) => {
      const animations = el.getAnimations({ subtree: true })
      let error = 0
      for (const scene of [0, 1, 2, 3]) {
        for (const [pass, offset] of [1200, 3800, 6500].entries()) {
          const time = scene * 10000 + offset
          for (const animation of animations) {
            animation.pause()
            animation.currentTime = time
          }
          const study = [...el.querySelectorAll('svg')].find(
            (svg) => Number(getComputedStyle(svg).opacity) > 0.9,
          )
          const layers = [...study.querySelectorAll('.cp-paint-layer')]
          const painted = layers.filter(
            (layer) => Number(getComputedStyle(layer.querySelector('.cp-ink')).opacity) > 0.9,
          )
          if (painted.length !== pass + 1) throw Error('Wrong layer count at ' + time)
          const ink = layers[pass].querySelector('.cp-ink')
          const brush = layers[pass].querySelector('.cp-paintbrush')
          if (Number(getComputedStyle(brush).opacity) < 0.9) throw Error('Missing brush at ' + time)
          const tip = brush.getScreenCTM()
          const progress = 1 - parseFloat(getComputedStyle(ink).strokeDashoffset)
          const end = ink
            .getPointAtLength(ink.getTotalLength() * progress)
            .matrixTransform(ink.getScreenCTM())
          error = Math.max(error, Math.hypot(end.x - tip.e, end.y - tip.f))
        }
      }
      return error
    })
    assert.ok(tipError < 1, 'Brush missed its stroke by ' + tipError + 'px')
    assert.notEqual(await resting.evaluate((el) => getComputedStyle(el).backgroundImage), 'none')
    assert.equal(await resting.evaluate((el) => el.getAnimations().length), 0)
    assert.ok(
      await list
        .locator('[data-state=running] .cp-agent-face')
        .evaluate((el) => el.getAnimations().length > 0),
    )
    await click('Show Codex · Check the opening slide copy', list)
    await panel.locator('.cp-worker > summary:focus').waitFor()
    await page.evaluate(() => work.Codex.resolve('Use a shorter headline.'))
    await panel.getByText('Review complete.').waitFor()
    await click('Subagents', panel)
    await list.getByText('0 active').waitFor()
    await click('Show Codex · Check the opening slide copy', list)
    await panel.getByText('Use a shorter headline.').waitFor()
  })
})

test('Native workers from one harness share the Agents menu and retain their reports', async () => {
  await withStudio(async ({ page, click, reply }) => {
    const panel = page.locator('.cp-chat')
    await reply({ answer: 'Combined reviews.' })
    await page.evaluate(() => {
      const ask = window.studio.ask
      window.studio.fixture.pause = true
      window.studio.ask = (...args) => {
        if (!args[6] || !args[2].includes('native subagents')) throw Error('Native delegation disabled')
        return ask(...args)
      }
    })
    await panel.getByLabel('Message', { exact: true }).fill('Delegate to two native subagents')
    await click('Send', panel)
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await page.evaluate(() => {
      const { emit } = window.studio.fixture
      emit({ kind: 'status', label: 'Checking sign-in', state: 'done' })
      emit({
        kind: 'status',
        label: 'Measured visible layouts',
        detail: '0 layers across 1 view',
        state: 'done',
      })
      window.childrenFixture = ['Review spacing', 'Check contrast'].map((task, i) => ({
        id: 'native-' + i,
        kind: 'worker',
        label: 'Codex',
        state: 'running',
        worker: {
          provider: 'Codex',
          native: i + 1,
          model: '',
          task,
          planning: false,
          events: [{ kind: 'status', label: 'Working', state: 'running', id: 'phase' }],
          started: Date.now(),
        },
      }))
      window.childrenFixture.forEach((e) => window.studio.fixture.emit(e))
    })
    const timeline = panel.locator('.cp-timeline').last()
    await timeline.getByText('2 agents working').waitFor()
    assert.doesNotMatch(await timeline.innerText(), /Checking sign-in|0 layers|Active|Running|Working/)
    assert.equal(await timeline.locator('.cp-worker-dot').count(), 2)
    await click('Subagents', panel)
    const list = panel.locator('.cp-agent-list')
    await list.getByText('2 active').waitFor()
    assert.equal(await list.getByTitle('Stop Codex subagent').count(), 0)
    assert.deepEqual(await list.locator('.cp-agent-item strong').allTextContents(), ['Codex', 'Codex'])
    assert.doesNotMatch(await list.innerText(), /native/i)
    await click('Show Codex · Check contrast', list)
    assert.doesNotMatch(await panel.locator('[data-worker-id="native-1"]').innerText(), /native/i)
    await panel.locator('[data-worker-id="native-1"] summary:focus').waitFor()
    await page.evaluate(() => {
      window.childrenFixture.forEach((e) =>
        window.studio.fixture.emit({
          ...e,
          state: 'done',
          worker: { ...e.worker, report: 'Reviewed ' + e.worker.task },
        }),
      )
      window.studio.fixture.resume()
    })
    await panel.getByText('Combined reviews.').waitFor()
    const summary = timeline.locator('.cp-activity-summary')
    await summary.getByText('Worked for').waitFor()
    await summary.getByText('· 2 agents').waitFor()
    const label = await summary.locator('.cp-current-step').boundingBox()
    const time = await summary.locator('time').boundingBox()
    assert.ok(time.x - label.x - label.width < 8)
    await click('Subagents', panel)
    await list.getByText('0 active').waitFor()
    assert.equal(await list.locator('.cp-agent-item').count(), 2)
  })
})

test('Stopping a native lead settles each running child even after IPC has closed', async () => {
  await withStudio(async ({ page, click, reply }) => {
    const panel = page.locator('.cp-chat')
    await reply({ answer: 'Discarded' })
    await page.evaluate(() => {
      window.studio.fixture.pause = true
      window.studio.stop = async () => window.studio.fixture.resume()
    })
    await panel.getByLabel('Message', { exact: true }).fill('Ask two native agents to review')
    await click('Send', panel)
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await page.evaluate(() => {
      for (const native of [1, 2])
        window.studio.fixture.emit({
          kind: 'worker',
          id: 'native-' + native,
          label: 'Codex',
          state: 'running',
          worker: {
            native,
            provider: 'Codex',
            model: '',
            planning: false,
            task: 'Review',
            started: Date.now(),
            events: [],
          },
        })
    })
    await panel.locator('.cp-agents-count').filter({ hasText: '2' }).waitFor()
    await click('Stop', panel)
    await panel.getByText('Stopped. Your message is back in the box below.').waitFor()
    await click('Subagents', panel)
    await panel.getByText('0 active').waitFor()
    assert.equal(await panel.locator('.cp-agent-item[data-state=stopped]').count(), 2)
  })
})
