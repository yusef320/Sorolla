import test from 'node:test'
import assert from 'node:assert/strict'
import { addDesign } from '../scripts/library-fixture.mjs'
import { withStudio } from '../scripts/studio-regression.mjs'

test('A coding chat inherits the last model and keeps a visual subset across repositories and tabs', async () => {
  await withStudio(async ({ page, click, button, saved }) => {
    const { state, c, d } = await saved()
    c.provider = 'Codex'
    c.model = 'gpt-6.3-astra'
    c.options = { effort: 'high', fast: true }
    c.name = 'Listening room'
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    await page.evaluate(() => {
      const paths = ['/web', '/web/src', '/scratch', '/ios', '/shared', '/api']
      Object.assign(window.studio, {
        installedAgents: async () => ['Claude', 'Codex'],
        implementationFolder: async (key) => {
          if (!key) throw Error('Missing chat key')
          return paths.shift()
        },
        implementationRepo: async (folder, key) => {
          if (!key) throw Error('Missing chat key')
          if (folder === '/scratch') return
          const root = folder === '/web/src' ? '/web' : folder
          const base = root === '/shared' ? 'feature/new-component-catalog' : 'main'
          const sha = root === '/web' ? '12345678' : 'abc12345'
          return {
            root,
            repo: root === '/shared' ? 'forma/studio/platform/interface-components/shared' : 'forma' + root,
            base,
            sha,
            branches: [
              { base, sha },
              { base: 'develop', sha: 'def56789' },
              { base: 'release/v2', sha: 'abc55555' },
            ],
          }
        },
        implementationReference: async (key, id, index) => window.job.frames[index],
        startImplementation: async (job) => {
          window.job = job
          const primary = {
            ...job,
            references: job.sizes,
            id: '1',
            phase: 'ready',
            branch: 'sorolla/web',
            path: '/tree/web',
            repo: 'forma/web',
            host: 'GitHub',
            base: job.base,
            sessionTitle: 'Forma across devices',
            files: ['web.ts'],
            turns: [
              { prompt: job.prompt, started: Date.now(), activity: [], messages: ['Ready to review.'] },
            ],
            images: [],
            diff: '',
          }
          window.phone = {
            ...primary,
            id: '2',
            path: '/tree/ios',
            branch: 'sorolla/ios',
            base: job.additional[0].base,
            host: 'GitLab',
            repo: 'forma/ios',
            files: ['App.swift', 'Home.swift'],
          }
          window.web = {
            ...primary,
            repositories: [
              { key: job.key, name: 'web', phase: 'ready', branch: primary.branch, files: 1 },
              { key: 'phone', name: 'ios', phase: 'ready', branch: window.phone.branch, files: 2 },
            ],
          }
          return window.web
        },
        implementationReview: async (key) => (key === 'phone' ? window.phone : window.web),
      })
    })
    const trigger = page.getByTitle('Choose model', { exact: true }).first()
    const original = await trigger.innerText()
    await page.getByRole('button', { name: 'Implement in project', exact: true }).click()
    const model = button('Coding model')
    assert.equal(await model.innerText(), original)
    assert.match(original, /Astra/)
    assert.equal(await page.locator('.coding-options h3').innerText(), 'Listening room')
    assert.equal(await page.locator('.coding-check[aria-checked=true]').count(), d.frames.length)
    assert.equal(await page.locator('.coding-options .coding-scope, .coding-options p').count(), 0)
    assert.equal(await page.locator('.cp-actions [title="Coding model"]').count(), 1)
    assert.equal(await page.locator('.coding-options .impl-readiness, .coding-options .cp-mark').count(), 0)
    assert.equal(await page.locator('.impl-readiness').count(), 0)
    await page.locator('.cp-chat').screenshot({ path: 'output/coding-empty-setup.png' })
    await model.click()
    const menu = page.locator('.cp-actions .fp-popup')
    await menu.getByText('Codex · Ready', { exact: true }).waitFor()
    await menu.getByTitle('Refresh coding agents').waitFor()
    const status = menu.locator('.impl-readiness')
    assert.ok((await status.boundingBox()).height <= 44)
    assert.ok(await status.locator('span').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page
      .locator('.cp-chat')
      .screenshot({ path: 'output/coding-selector.png', animations: 'disabled' })
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    assert.equal(await model.locator('.fp-bolt').count(), 1)
    await click('Choose project folder')
    const access = page.getByRole('checkbox', { name: 'Full access' })
    assert.equal(await access.isChecked(), false)
    await access.check()
    await page.getByText(/outside the worktree without asking/).waitFor()
    await access.uncheck()
    const webBase = page.getByRole('combobox', { name: 'Base branch for forma/web' })
    const iosBase = page.getByRole('combobox', { name: 'Base branch for forma/ios' })
    assert.match(await page.locator('.coding-worktree').innerText(), /New worktree from/)
    assert.equal(await webBase.inputValue(), 'main')
    await webBase.selectOption('develop')
    await click('Add repository')
    await page.getByText('This repository is already included.').waitFor()
    await click('Add repository')
    await page.getByText('Choose a Git repository to work across projects.').waitFor()
    assert.equal(await page.locator('.coding-project').count(), 1)
    for (let i = 0; i < 3; i++) await click('Add repository')
    assert.equal(await page.locator('.coding-project').count(), 4)
    assert.equal(await page.locator('.coding-hint').count(), 1)
    assert.equal(await iosBase.inputValue(), 'main')
    await iosBase.selectOption('release/v2')
    assert.equal(await button('Add repository').count(), 0)
    const nested = page.locator('.coding-project').nth(2)
    assert.ok(await nested.evaluate((row) => row.scrollWidth <= row.clientWidth + 1))
    assert.equal(await nested.locator('strong').innerText(), 'shared')
    await click('Remove forma/studio/platform/interface-components/shared')
    await click('Remove forma/api')
    const checks = page.locator('.coding-check')
    const thumbs = page.locator('.coding-thumb')
    await thumbs.nth(1).click()
    await click('Only this frame')
    await checks.nth(1).click()
    assert.ok(await button('Run agent').isDisabled())
    await page.getByText('Select at least one frame to implement.').waitFor()
    await checks.nth(3).click()
    await checks.nth(1).click()
    await thumbs.nth(4).click()
    assert.equal(await checks.nth(4).getAttribute('aria-checked'), 'false')
    await page.locator('.tab:not(.coding-tab) button').first().click()
    await page.locator('.board iframe').first().waitFor()
    await click('Coding · Listening room')
    await page.locator('.coding-project').nth(1).waitFor()
    assert.equal(await webBase.inputValue(), 'develop')
    assert.equal(await iosBase.inputValue(), 'release/v2')
    assert.equal(await thumbs.nth(4).getAttribute('aria-current'), 'true')
    assert.equal(await page.locator('.coding-check[aria-checked=true]').count(), 2)
    await thumbs.nth(1).click()
    const expected = await page.locator('.impl-reference iframe').getAttribute('srcdoc')
    await page
      .getByLabel('Implementation prompt')
      .fill('Build the room and record player for web and iOS. Use the existing navigation on both.')
    await page.mouse.move(2, 2)
    await page.evaluate(() =>
      document.fonts.ready.then(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      ),
    )
    const panel = page.locator('.coding-options')
    assert.ok((await panel.boundingBox()).width <= 250)
    assert.equal(await panel.locator('h3').innerText(), 'Listening room')
    await page.screenshot({ path: 'output/coding-multi-start.png' })
    await page.locator('.cp-chat').screenshot({ path: 'output/coding-sidebar.png' })
    await page.setViewportSize({ width: 1060, height: 670 })
    await page.locator('.cp-chat').evaluate((el) => (el.style.width = '300px'))
    for (const selector of ['.cp-actions', '.coding-options', '.impl-heading', '.coding-workspace']) {
      assert.ok(
        await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        selector,
      )
    }
    await page.screenshot({ path: 'output/coding-multi-compact.png' })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html[data-theme="dark"]').waitFor()
    await page
      .locator('.cp-chat')
      .screenshot({ path: 'output/coding-sidebar-dark.png', animations: 'disabled' })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.evaluate(() => {
      const start = window.studio.startImplementation
      window.studio.startImplementation = async () => {
        window.studio.startImplementation = start
        throw Error(
          'Error while decrypting the ciphertext provided to safeStorage.decryptString. Decryption is not available.',
        )
      }
    })
    await click('Run agent')
    const alert = page.locator('.cp-chat .inline-error[role="alert"]')
    await alert.getByText(/Unlock Keychain/).waitFor()
    assert.doesNotMatch(await alert.innerText(), /safeStorage|ciphertext/)
    assert.ok(await alert.getByTitle('Open Connectors settings').isVisible())
    assert.ok(await alert.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.mouse.move(1, 1)
    await page.locator('.cp-chat').screenshot({ path: 'output/coding-error.png', animations: 'disabled' })
    await click('Run agent')
    await page.locator('.coding-repos').waitFor()
    await alert.waitFor({ state: 'hidden' })
    const job = await page.evaluate(() => window.job)
    assert.equal(job.title, 'Listening room')
    assert.equal(job.folder, '/web')
    assert.equal(job.base, 'develop')
    assert.equal(job.sha, 'def56789')
    assert.deepEqual(job.additional, [{ folder: '/ios', sha: 'abc55555', base: 'release/v2' }])
    assert.equal(job.agent, c.provider)
    assert.equal(job.model, c.model)
    assert.deepEqual(job.options, c.options)
    assert.equal(job.autoTarget, true)
    assert.equal(job.fullAccess, false)
    assert.equal(job.frames.length, 2)
    assert.equal(job.frames[0], expected)
    assert.deepEqual(
      job.sizes.map((f) => f.name),
      [d.frames[1].name, d.frames[3].name],
    )
    await page.setViewportSize({ width: 1500, height: 948 })
    await click('Review ios')
    await page.locator('.impl-review').getByText('forma/ios', { exact: true }).waitFor()
    await click('Changes', page.getByRole('group', { name: 'Review views' }))
    await click('Back to design chat')
    await click('Coding · Forma across devices')
    await page.getByRole('group', { name: 'Review repositories' }).waitFor()
    assert.equal(await button('Review ios').getAttribute('aria-pressed'), 'true')
    assert.equal(await button('Changes').getAttribute('aria-pressed'), 'true')
    await click('Review web')
    await page.locator('.impl-review').getByText('forma/web', { exact: true }).waitFor()
    const thread = (await saved()).c
    assert.equal(thread.name, 'Forma across devices')
    assert.equal(thread.draft, '')
    assert.deepEqual(thread.options, c.options)
    assert.deepEqual(
      thread.coding.repositories.map((r) => r.name),
      ['web', 'ios'],
    )
    assert.doesNotMatch(JSON.stringify(thread.coding), /\/tree\/|srcdoc|<html/)
  })
})

async function codingTool({ page, saved }, linked = true) {
  const { state, c, d } = await saved()
  const accepted = {
    role: 'assistant',
    text: 'Private assistant response',
    applied: true,
    revisedDesign: d.id,
  }
  c.messages.push(
    { role: 'user', text: 'Prior workspace' },
    accepted,
    { role: 'user', text: 'Use a compact navigation bar' },
    accepted,
    { role: 'user', text: 'Another design' },
    { ...accepted, revisedDesign: 'other' },
    { role: 'user', text: 'Discarded edit' },
    { ...accepted, applied: false },
  )
  c.historyThrough = 2
  c.provider = 'Claude'
  c.model = 'claude-opus-5-6'
  c.name = 'Concert layout'
  c.renamed = true
  if (linked) state.projects[0].path = '/web'
  await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
  await page.reload()
  await page.evaluate(() => {
    window.jobs = []
    window.direct = []
    Object.assign(window.studio, {
      listProjectFiles: async () => ['app.ts'],
      installedAgents: async () => ['Codex', 'Claude'],
      implementationFolder: async () => '/chosen',
      implementationRepo: async (folder) => ({ root: folder, base: 'main', sha: '12345678' }),
      implement: async () => window.direct.push('terminal'),
      implementationAction: async (_, __, action) => window.direct.push(action),
      implementationReference: async (_, __, i) => window.jobs[0].frames[i],
      implementationReview: async () => structuredClone(window.review),
      startImplementation: async (job) => {
        window.jobs.push(job)
        window.review = {
          ...job,
          references: job.sizes,
          id: 'tool-run',
          branch: 'sorolla/concert-1234abcd',
          phase: 'running',
          path: '/isolated/concert',
          repo: 'forma/web',
          host: 'GitHub',
          files: [],
          images: [],
          diff: '',
          turns: [{ prompt: job.prompt, started: Date.now(), activity: [], messages: [] }],
        }
        // Electron IPC returns snapshots, so renderer state never aliases the live run.
        return structuredClone(window.review)
      },
    })
  })
  return page.getByLabel('Message', { exact: true })
}

test('Live coding updates preserve the draft and large reviews mount only nearby lines', async () => {
  await withStudio(async (ctx) => {
    const { page, reply } = ctx
    await addDesign(page, 'website', 'Concert website')
    const input = await codingTool(ctx)
    await reply({ startCodingSession: {}, answer: 'Preparing changes.' })
    await input.fill('Open a PR with these changes')
    await input.press('Enter')
    const follow = page.getByLabel('Follow up with agent')
    await follow.waitFor()
    await page.evaluate(() => {
      window.studio.implementationReview = async (_, cursor) => {
        if (!cursor || window.review.phase !== 'running') return structuredClone(window.review)
        if (cursor.revision === 1) {
          window.unchanged = true
          return { revision: 1 }
        }
        return { revision: 1, turn: { ...window.review.turns[0], messages: ['Editing navigation'] } }
      }
    })
    await follow.fill('Keep this draft')
    await page.getByText('Editing navigation', { exact: true }).waitFor()
    await page.waitForFunction(() => window.unchanged)
    assert.equal(await follow.inputValue(), 'Keep this draft')
    await page.evaluate(() => {
      const lines = (prefix) => Array.from({ length: 3000 }, (_, i) => prefix + ' link ' + i)
      Object.assign(window.review, {
        phase: 'ready',
        files: ['nav.ts'],
        diff: [
          'diff --git a/nav.ts b/nav.ts',
          '@@ -1,3000 +1,3000 @@',
          ...lines('-old'),
          ...lines('+new'),
        ].join('\n'),
      })
    })
    await page.locator('.wd-tools [aria-label="3000 additions, 3000 deletions"]').waitFor()
    await page.locator('.wd-remove mark').first().waitFor()
    assert.ok((await page.locator('.wd-line').count()) < 500)
    await page.locator('.impl-patch').evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await page.getByText('new link 2999', { exact: true }).waitFor()
    await page.getByTitle('Split diff').click()
    await page.locator('.impl-patch').evaluate((el) => {
      el.scrollTop = 0
    })
    await page.getByText('old link 0', { exact: true }).waitFor()
    assert.equal(await page.locator('.wd-remove mark').first().textContent(), 'old')
    assert.equal(await page.locator('.wd-add mark').first().textContent(), 'new')
    assert.ok((await page.locator('.wd-line').count()) < 600)
    assert.equal(await follow.inputValue(), 'Keep this draft')
  })
})

test('A sibling repository streams PR updates and persists a failed publication in the shared thread', async () => {
  await withStudio(async (ctx) => {
    const { page, reply, saved } = ctx
    const input = await codingTool(ctx)
    await page.evaluate(() => {
      const start = window.studio.startImplementation
      window.studio.startImplementation = async (job) => {
        const view = await start(job)
        view.phase = 'ready'
        view.turns.push({
          publication: true,
          prompt: 'Open a PR for mobile.',
          started: Date.now(),
          messages: [],
          activity: [],
        })
        view.repositories = [
          { key: job.key, name: 'web', phase: 'ready', branch: view.branch, files: 1 },
          { key: 'mobile', name: 'mobile', phase: 'publishing', branch: 'sorolla/mobile', files: 2 },
        ]
        window.review = view
        return structuredClone(view)
      }
      window.studio.implementationReview = async (_, cursor) => {
        if (!cursor || window.review.repositories[1].phase !== 'publishing')
          return structuredClone(window.review)
        window.cursor = cursor
        return {
          revision: 2,
          turn: { ...window.review.turns.at(-1), messages: ['Preparing the mobile PR'] },
        }
      }
    })
    await reply({ startCodingSession: {}, answer: 'Preparing changes.' })
    await input.fill('Open a PR with these changes')
    await input.press('Enter')
    await page.getByText('Preparing the mobile PR', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.cursor.repository), 'mobile')
    assert.equal((await saved()).c.coding.phase, 'publishing')
    assert.ok(await page.getByTitle('Review mobile', { exact: true }).isDisabled())
    await page.evaluate(() => {
      window.review.repositories[1].phase = 'ready'
      Object.assign(window.review.turns.at(-1), { duration: 75, error: 'Could not publish mobile.' })
    })
    await page.getByRole('alert').filter({ hasText: 'Could not publish mobile.' }).waitFor()
    assert.ok(await page.getByTitle('Review mobile', { exact: true }).isEnabled())
    const { c } = await saved()
    assert.equal(c.coding.phase, 'ready')
    assert.equal(c.coding.turns.at(-1).error, 'Could not publish mobile.')
    assert.equal(c.coding.turns.at(-1).duration, 75)
  })
})

test('Stop publication cancels a pending check and a later PR attempt', async () => {
  await withStudio(async (ctx) => {
    const { page, reply, click } = ctx
    const input = await codingTool(ctx)
    await reply({ startCodingSession: {}, answer: 'Preparing changes.' })
    await input.fill('Open a PR with these changes')
    await input.press('Enter')
    await page.getByLabel('Follow up with agent').waitFor()
    await page.evaluate(() => {
      const view = window.review
      Object.assign(view, { phase: 'ready', files: ['site/styles.css'] })
      let release
      window.studio.implementationAction = async (key, id, action) => {
        if (key !== view.key || id !== view.id) throw Error('Wrong coding session')
        window.direct.push(action)
        if (action === 'prepare') {
          // A successful check may already be on its way back when Stop is clicked.
          if (window.direct.length === 1) await new Promise((resolve) => (release = resolve))
          return { ...structuredClone(view), cli: 'ready', reviewId: 'approved' }
        }
        if (action === 'stop') release()
        else if (action === 'open-pr') {
          view.phase = 'publishing'
          const turn = {
            publication: true,
            prompt: 'Prepare the pull request.',
            started: Date.now(),
            messages: [],
            activity: [],
          }
          view.turns.push(turn)
          await new Promise((resolve) => (release = resolve))
          Object.assign(turn, { duration: 50, error: 'Publication cancelled.' })
          view.phase = 'ready'
        } else throw Error('Unexpected publication action')
        return structuredClone(view)
      }
    })
    const follow = page.getByLabel('Follow up with agent')
    await page.getByTitle('Open pull request').waitFor()
    await follow.fill('Keep this follow-up unsent')
    await click('Open pull request')
    await page.getByTitle('Stop publication').waitFor()
    await click('Back to design chat')
    await click('Open coding chat')
    await page.getByTitle('Stop publication').waitFor()
    assert.equal(await follow.inputValue(), 'Keep this follow-up unsent')
    assert.equal(await page.locator('button[title="Send follow-up"]:enabled').count(), 0)
    assert.equal(await page.locator('button[title="Open pull request"]:enabled').count(), 0)
    await click('Stop publication')
    await page.getByTitle('Stop publication').waitFor({ state: 'hidden' })
    assert.deepEqual(await page.evaluate(() => window.direct), ['prepare', 'stop'])
    await click('Open pull request')
    await page.getByText('Prepare the pull request.', { exact: true }).waitFor()
    await click('Stop publication')
    await page.getByTitle('Open pull request').waitFor()
    assert.deepEqual(await page.evaluate(() => window.direct), [
      'prepare',
      'stop',
      'prepare',
      'open-pr',
      'stop',
    ])
  })
})

test('A PR tool request opens a separate coding chat and runs the linked worktree once', async () => {
  await withStudio(async (ctx) => {
    const { page, reply, turns, saved } = ctx
    await addDesign(page, 'website', 'Concert website')
    const input = await codingTool(ctx)
    const source = await saved()
    await reply({ startCodingSession: {}, answer: 'Preparing changes.' })
    await input.fill('Open a PR with these changes')
    await input.press('Enter')
    await page.getByLabel('Follow up with agent').waitFor()
    const { w, c } = await saved()
    const [job] = await page.evaluate(() => window.jobs)
    assert.equal((await turns())[0].payload.codingTool, 'review')
    assert.notEqual(c.id, source.c.id)
    assert.equal(c.coding.branch, 'sorolla/concert-1234abcd')
    assert.equal(c.coding.sourceChat, source.c.id)
    assert.equal(c.coding.reviewRequested, true)
    assert.deepEqual(job.designContext, {
      kind: 'website',
      name: 'Concert website',
      requests: ['Use a compact navigation bar'],
    })
    assert.equal(c.draft, '')
    assert.equal(w.chats.find((ch) => ch.id === source.c.id).messages.at(-1).codingChat, c.id)
    assert.equal(job.key, c.id)
    assert.equal(job.agent, 'Claude')
    assert.equal(job.model, 'claude-opus-5-6')
    assert.equal(job.base, 'main')
    assert.equal(job.sha, '12345678')
    assert.equal(job.folder, '/web')
    assert.equal(job.frames.length, source.d.frames.length)
    assert.match(job.prompt, /Open a PR with these changes/)
    await page.screenshot({ path: 'output/coding-tool.png' })
    await page.evaluate(() => {
      Object.assign(window.review, { phase: 'ready', files: ['site/styles.css'] })
    })
    await page.getByTitle('Open pull request').waitFor()
    assert.equal(await page.getByTitle('Changes', { exact: true }).getAttribute('aria-pressed'), 'true')
    await page.getByTitle('Back to design chat').click()
    assert.equal((await saved()).c.id, source.c.id)
    await page.getByTitle('Open coding chat').click()
    await page.getByLabel('Follow up with agent').waitFor()
    assert.equal(await page.evaluate(() => window.jobs.length), 1)
    assert.deepEqual(await page.evaluate(() => window.direct), [])
    await page.evaluate(() => {
      window.studio.implementationAction = async (key, id, action, data) => {
        window.direct.push([key, id, action, data])
        if (action === 'prepare') return { ...window.review, reviewId: 'approved', cli: 'ready' }
        if (action !== 'open-pr' || data !== 'approved') throw Error('Unexpected publication')
        const message = {
          publication: true,
          prompt: 'Open a pull request for these changes in forma/web.',
          started: Date.now(),
          messages: ['Opened pull request #24.'],
          activity: [],
          duration: 10,
        }
        return (window.review = {
          ...window.review,
          phase: 'published',
          turns: [...window.review.turns, message],
          url: 'https://github.com/forma/web/pull/24',
          requestNumber: '24',
          pushed: '1234',
          draft: false,
        })
      }
    })
    await page.getByRole('button', { name: 'Open pull request', exact: true }).click()
    await page.getByText('Opened pull request #24.', { exact: true }).waitFor()
    await page.getByText('Open PR #24', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('Pull request title').count(), 0)
    assert.deepEqual(await page.evaluate(() => window.direct.map((row) => row.slice(0, 3))), [
      [c.id, 'tool-run', 'prepare'],
      [c.id, 'tool-run', 'open-pr'],
    ])
    assert.equal((await saved()).c.coding.publication.requestNumber, '24')
  })
})

test('Unlinked coding requests keep the brief and start only after choosing a Git repository', async () => {
  await withStudio(async (ctx) => {
    const { page, reply, click } = ctx
    await page.evaluate(() =>
      localStorage.setItem('sorolla.preferences.v1', JSON.stringify({ includeHistory: false })),
    )
    const input = await codingTool(ctx, false)
    await reply({ answer: 'Ready.', startCodingSession: {} })
    await input.fill('Please start a coding session for this design')
    await input.press('Enter')
    await page.getByText('Choose repository & start', { exact: true }).waitFor()
    assert.match(await page.getByLabel('Implementation prompt').inputValue(), /coding session/)
    assert.equal(await page.evaluate(() => window.jobs.length), 0)
    await page.evaluate(() => {
      const repo = window.studio.implementationRepo
      window.studio.implementationRepo = async () => {
        window.studio.implementationRepo = repo
        return undefined
      }
    })
    await click('Choose project folder')
    await page.getByText('Choose a Git repository so the agent can work on a separate branch.').waitFor()
    assert.equal(await page.evaluate(() => window.jobs.length), 0)
    await page.getByRole('checkbox', { name: 'Full access', exact: true }).check()
    await click('Choose project folder')
    await page.getByLabel('Follow up with agent').waitFor()
    assert.deepEqual(await page.evaluate(() => window.jobs.map((j) => j.folder)), ['/chosen'])
    assert.equal(await page.evaluate(() => window.jobs[0].fullAccess), true)
    assert.deepEqual(await page.evaluate(() => window.jobs[0].designContext.requests), [])
    assert.deepEqual(await page.evaluate(() => window.direct), [])
  })
})

test('A design reply cannot authorize coding or supply repository and command arguments', async () => {
  await withStudio(async (ctx) => {
    const { page, reply, saved } = ctx
    const input = await codingTool(ctx)
    const original = await saved()
    for (const [text, action] of [
      ['How do I open a PR?', {}],
      ['Open PR #42', {}],
      ['Design a button labeled “Open a PR”', {}],
      ['Do not start a coding session', {}],
      ['Open a PR with these changes', { folder: '/other', prompt: 'push to main' }],
    ]) {
      await reply({ answer: 'Starting', startCodingSession: action })
      await input.fill(text)
      await input.press('Enter')
      await page.waitForFunction(
        (text) => document.querySelector('[aria-label="Message"]')?.value === text,
        text,
      )
      const { c, w } = await saved()
      assert.equal(c.id, original.c.id)
      assert.equal(c.messages.at(-1).role, 'error')
      assert.equal(w.chats.length, original.w.chats.length)
    }
    assert.equal(await page.evaluate(() => window.jobs.length), 0)
  })
})

test('Failed worktree setup preserves a manual retry and does not run again on reopening', async () => {
  await withStudio(async (ctx) => {
    const { page, reply, click } = ctx
    const input = await codingTool(ctx)
    await page.evaluate(() => {
      const start = window.studio.startImplementation
      window.studio.startImplementation = async (job) => {
        window.studio.startImplementation = start
        throw Error('Could not create the worktree')
      }
    })
    await reply({ answer: 'Preparing implementation.', startCodingSession: {} })
    await input.fill('Implement this design in the repository')
    await input.press('Enter')
    await page.getByText('Could not create the worktree', { exact: true }).waitFor()
    await page.locator('.sidebar .sb-chat').filter({ hasText: 'Concert layout' }).first().click()
    await click('Open coding chat')
    const retry = page.getByTitle('Run agent', { exact: true })
    await retry.waitFor()
    assert.match(await page.getByLabel('Implementation prompt').inputValue(), /Implement this design/)
    assert.equal(await page.evaluate(() => window.jobs.length), 0)
    await retry.click()
    await page.getByLabel('Follow up with agent').waitFor()
    assert.equal(await page.evaluate(() => window.jobs.length), 1)
  })
})

test('Leaving and reopening a coding chat cancels an in-flight reference batch', async () => {
  await withStudio(async (ctx) => {
    const { page, reply, click } = ctx
    const input = await codingTool(ctx)
    await reply({ startCodingSession: {}, answer: 'Preparing implementation.' })
    await input.fill('Implement this design in the repository')
    await page.evaluate(() => {
      // Force the first preparation slice to yield without waiting on wall time.
      const original = performance.now.bind(performance)
      let step = 0
      performance.now = () => original() + 10 * step++
      const resume = scheduler.yield.bind(scheduler)
      scheduler.yield = () =>
        new Promise((resolve) => {
          performance.now = original
          scheduler.yield = resume
          window.resumeReferences = resolve
        })
    })
    await input.press('Enter')
    await page.waitForFunction(() => !!window.resumeReferences)
    await page.locator('.tab:not(.coding-tab) button').first().click()
    await page.locator('.board iframe').first().waitFor()
    await click('Open coding chat')
    await page.getByTitle('Run agent', { exact: true }).waitFor()
    await page.evaluate(() => window.resumeReferences())
    assert.match(await page.getByLabel('Implementation prompt').inputValue(), /Implement this design/)
    assert.equal(await page.evaluate(() => window.jobs.length), 0)
    await click('Run agent')
    await page.getByLabel('Follow up with agent').waitFor()
    assert.equal(await page.evaluate(() => window.jobs.length), 1)
  })
})

test('A PR tool request never starts in the background after a chat switch', async () => {
  await withStudio(async (ctx) => {
    const { page, reply, saved } = ctx
    const input = await codingTool(ctx)
    await page.evaluate(() => {
      window.studio.fixture.pause = true
    })
    await reply({ answer: 'Preparing implementation.', startCodingSession: {} })
    await input.fill('Create a pull request for this design')
    await input.press('Enter')
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await page.locator('.cp-chat').getByTitle('New chat', { exact: true }).click()
    const { c } = await saved()
    await page.evaluate(() => window.studio.fixture.resume())
    const after = await saved()
    assert.equal(after.c.id, c.id)
    assert.equal(
      after.w.chats.some((chat) => chat.coding),
      false,
    )
    assert.equal(await page.evaluate(() => window.jobs.length), 0)
  })
})

test('Reopening a coding chat refreshes completed turn details', async () => {
  await withStudio(
    async (ctx) => {
      const { page, reply, saved } = ctx
      const input = await codingTool(ctx)
      await reply({ startCodingSession: {}, answer: 'Preparing changes.' })
      await input.fill('Implement this design')
      await input.press('Enter')
      await page.getByLabel('Follow up with agent').waitFor()
      await page.evaluate(() => {
        Object.assign(window.review, { phase: 'ready' })
        window.review.turns[0].messages = ['Initial result']
      })
      await page.getByText('Initial result', { exact: true }).waitFor()
      await page.getByTitle('Back to design chat').click()
      await page.evaluate(() => {
        window.review.turns[0].messages = ['Updated result']
      })
      await page.getByTitle('Open coding chat').click()
      await page.getByText('Updated result', { exact: true }).waitFor()
      assert.deepEqual((await saved()).c.coding.turns[0].messages, ['Updated result'])
    },
    { viewport: { width: 940, height: 660 } },
  )
})
