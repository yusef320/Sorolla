import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

async function review({ page, click }, fileCount, lines, padding = '', local = false) {
  await page.evaluate(
    ({ fileCount, lines, padding, local }) => {
      const files = Array.from({ length: fileCount }, (_, i) => 'src/page-' + i + '.ts')
      const diff = files
        .map((name, file) =>
          [
            'diff --git a/' + name + ' b/' + name,
            '--- a/' + name,
            '+++ b/' + name,
            '@@ -1,' + lines + ' +1,' + lines + ' @@',
            ...['-old', '+new'].flatMap((prefix) =>
              Array.from({ length: lines }, (_, n) => prefix + padding + ' file ' + file + ' row ' + n),
            ),
          ].join('\n'),
        )
        .join('\n')
      Object.assign(window.studio, {
        installedAgents: async () => ['Codex'],
        implementationFolder: async () => '/example',
        implementationRepo: async () => ({ sha: 'abc123456', base: 'main', repo: 'example/demo' }),
        implementationReference: async (_, __, index) => window.run.frames[index],
        implementationReview: async () => window.run,
        startImplementation: async (job) =>
          (window.run = {
            ...job,
            references: job.sizes,
            id: '1',
            phase: 'ready',
            branch: 'codex/forma-12345678',
            path: '/tree',
            base: 'main',
            repo: local ? undefined : 'example/demo',
            files,
            diff,
            images: [],
            turns: [{ prompt: job.prompt, started: Date.now(), activity: [], messages: ['Updated.'] }],
          }),
      })
    },
    { fileCount, lines, padding, local },
  )
  await page.getByRole('button', { name: 'Implement in project', exact: true }).click()
  await click('Choose project folder')
  await page.getByLabel('Implementation prompt').fill('Review the list changes')
  await click('Run agent')
  await click('Review changes')
  await page.locator('.wd-line').first().waitFor()
}

test('Review keeps unsent fields, preview size and diff position across design tabs', async () => {
  await withStudio(async (ctx) => {
    const { page, click } = ctx
    await review(ctx, 10, 30, '', true)
    const origin = page.getByLabel('GitHub or GitLab repository URL')
    await origin.fill('https://github.com/example/tide-demo')
    await click('Split diff')
    await page.getByLabel('Jump to file').selectOption({ label: 'src/page-7.ts' })
    const file = page.getByTitle('src/page-7.ts', { exact: true })
    await page.getByText('new file 7 row 0', { exact: true }).waitFor()
    const pane = page.locator('.impl-patch')
    const before = await pane.evaluate((el) => el.scrollTop)
    assert.ok(before > 0)
    async function switchTabs() {
      await click('Back to design chat')
      await page.getByRole('button', { name: /^Coding · / }).click()
      await page.getByRole('group', { name: 'Review views' }).waitFor()
    }
    await switchTabs()
    assert.equal(await page.getByTitle('Changes', { exact: true }).getAttribute('aria-pressed'), 'true')
    assert.equal(await origin.inputValue(), 'https://github.com/example/tide-demo')
    assert.equal(await page.getByTitle('Split diff').getAttribute('aria-pressed'), 'true')
    assert.equal(await file.getAttribute('aria-expanded'), 'true')
    assert.ok(Math.abs((await pane.evaluate((el) => el.scrollTop)) - before) < 3)
    await click('Preview', page.getByRole('group', { name: 'Review views' }))
    const url = page.getByLabel('Development URL')
    const size = page.getByLabel('Capture size')
    await url.fill('http://localhost:3001/forecast')
    await size.selectOption('Phone')
    await switchTabs()
    assert.equal(await url.inputValue(), 'http://localhost:3001/forecast')
    assert.equal(await size.inputValue(), 'Phone')
  })
})

test('Expanding many short files bounds the mounted rows and keeps file jumps keyboard accessible', async () => {
  await withStudio(async (ctx) => {
    const { page, click } = ctx
    await review(ctx, 100, 60)
    assert.equal(await page.locator('.wd-tools .wd-stats').textContent(), '+6000−6000')
    await click('Expand all files')
    assert.equal(await page.locator('.wd-path[aria-expanded=true]').count(), 100)
    assert.ok((await page.locator('.wd-line').count()) < 600)
    await click('Split diff')
    await page.getByLabel('Jump to file').selectOption({ label: 'src/page-89.ts' })
    const target = page.getByTitle('src/page-89.ts', { exact: true })
    await page.getByText('new file 89 row 0', { exact: true }).waitFor()
    assert.ok(
      await target.evaluate(
        (el) =>
          document.activeElement === el &&
          el.getBoundingClientRect().top >=
            document.querySelector('.wd-tools').getBoundingClientRect().bottom,
      ),
    )
    await page.keyboard.press('Enter')
    assert.equal(await target.getAttribute('aria-expanded'), 'false')
    await page.keyboard.press('Enter')
    await page.getByText('old file 89 row 0', { exact: true }).waitFor()
    assert.ok((await page.locator('.wd-line').count()) < 600)
    await click('Unified diff')
    assert.ok(
      await target.evaluate((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        return (
          top >= document.querySelector('.wd-tools').getBoundingClientRect().bottom &&
          bottom <= el.closest('.impl-patch').getBoundingClientRect().bottom
        )
      }),
      'changing modes should keep the selected file in view',
    )
  })
})

test('Scrolling a long diff retains selected text until the selection is cleared', async () => {
  await withStudio(async (ctx) => {
    const { page } = ctx
    await review(ctx, 1, 1500)
    const first = page.getByText('old file 0 row 0', { exact: true })
    await first.evaluate((el) => {
      window.getSelection().selectAllChildren(el)
      const root = el.closest('.impl-patch')
      root.scrollTop = root.scrollHeight
    })
    await page.getByText('new file 0 row 1499', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.getSelection().toString()), 'old file 0 row 0')
    await page.evaluate(() => window.getSelection().removeAllRanges())
    await first.waitFor({ state: 'detached' })
    assert.ok((await page.locator('.wd-line').count()) < 500)
  })
})

test('Jumping to the end of wrapped code reveals the final line after measurement', async () => {
  await withStudio(async (ctx) => {
    const { page } = ctx
    await review(ctx, 1, 1450, ' long expression'.repeat(20))
    const pane = page.locator('.impl-patch')
    await pane.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await page.waitForFunction(() => {
      const el = document.querySelector('.impl-patch')
      const last = el.querySelector('.wd-block:last-child .wd-line')
      return last && el.scrollHeight - el.scrollTop - el.clientHeight < 1
    })
    assert.match(await page.locator('.wd-line code').last().textContent(), /row 1449$/)
    await pane.evaluate((el) => {
      el.scrollTop = 0
    })
    await page.locator('.wd-block:first-child .wd-line').first().waitFor()
    assert.equal(await pane.evaluate((el) => el.scrollTop), 0)
  })
})

test('Returning to a wrapped diff preserves the visible row beneath the toolbar', async () => {
  await withStudio(async (ctx) => {
    const { page, click } = ctx
    await review(ctx, 1, 1450, ' long expression'.repeat(20))
    const pane = page.locator('.impl-patch')
    await pane.evaluate((el) => {
      el.scrollTop = el.querySelector('.wd-block').offsetHeight + 1200
    })
    const visibleRow = () =>
      pane.evaluate((el) => {
        const top = el.querySelector('.wd-tools').getBoundingClientRect().bottom
        return [...el.querySelectorAll('.wd-line')].find((line) => line.getBoundingClientRect().top >= top)
          ?.textContent
      })
    await page.locator('.wd-block:nth-child(2) .wd-line').first().waitFor()
    const before = await visibleRow()
    assert.ok(before)
    await click('Back to design chat')
    await page.getByRole('button', { name: /^Coding · / }).click()
    await page.locator('.wd-line').first().waitFor()
    assert.equal(await visibleRow(), before)
  })
})
