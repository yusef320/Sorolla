import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

test('Design files edits, previews, protects and attaches the exact workspace page in an offline browser', async () => {
  await withStudio(async ({ page, click, button, shot, saved, turns, reply }) => {
    const dialog = page.getByRole('dialog', { name: 'Design files' })
    const editor = dialog.getByLabel('HTML source')
    const tabs = dialog.getByRole('tab')
    const preview = dialog.locator('iframe')
    const initial = await saved()
    const cover = initial.d.frames[0]
    const open = async () => {
      await click('Design menu')
      await click('Design files')
      await editor.waitFor()
    }
    const choose = (name) => click(name, dialog)
    await open()
    assert.equal(await tabs.count(), initial.d.frames.length)
    assert.equal(await editor.inputValue(), cover.html)
    assert.equal(await preview.getAttribute('sandbox'), 'allow-same-origin')
    await page.waitForFunction(
      () =>
        document.querySelector('.design-files iframe')?.contentDocument?.querySelector('h1')
          ?.textContent === 'Forma',
    )
    if (process.env.SOROLLA_DESIGN_FILES_SHOT === '1') await shot('design-files')
    await tabs.first().press('ArrowDown')
    assert.equal(await editor.inputValue(), initial.d.frames[1].html)
    await tabs.nth(1).press('Home')
    assert.equal(await editor.inputValue(), cover.html)
    const filter = dialog.getByLabel('Search design files')
    await filter.fill('screen-6')
    assert.equal(await tabs.count(), 1)
    await filter.press('Enter')
    assert.equal(await editor.inputValue(), initial.d.frames.at(-1).html)
    await filter.fill('Cover')
    await tabs.first().click()
    await filter.fill('')
    await choose('Source')
    assert.equal(await preview.count(), 0)
    await choose('Preview')
    assert.equal(await editor.count(), 0)
    await page.keyboard.press('Meta+f')
    const find = dialog.getByLabel('Find in source')
    await find.fill('listening room')
    await find.press('Enter')
    assert.equal(
      await editor.evaluate((input) => input.value.slice(input.selectionStart, input.selectionEnd)),
      'listening room',
    )
    // The test browser blocks clipboard access. Verify manual selection of
    // both the path and the contents before installing an in-page sink.
    await choose('Copy file reference')
    await page.waitForFunction(() => window.getSelection().toString() === 'index.html')
    await choose('Copy file contents')
    await page.waitForFunction(() => {
      const e = document.activeElement
      return e instanceof HTMLTextAreaElement && e.selectionStart === 0 && e.selectionEnd === e.value.length
    })
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            window.copied = text
          },
        },
      })
    })
    await choose('Copy file reference')
    assert.equal(await page.evaluate(() => window.copied), 'index.html')
    await choose('Copy file contents')
    assert.equal(await page.evaluate(() => window.copied), cover.html)
    const label = 'Studio form'
    const draft = cover.html
      .replace('>Forma</h1>', '>' + label + '</h1>')
      .replace(
        '</body>',
        '<script>parent.untrustedCodeRan=true</script><img src="https://invalid.invalid/example.png" onerror="parent.untrustedCodeRan=true"></body>',
      )
    await editor.fill(draft)
    await page.waitForFunction(
      (label) =>
        document.querySelector('.design-files iframe')?.contentDocument?.querySelector('h1')
          ?.textContent === label,
      label,
    )
    assert.deepEqual(
      await preview.evaluate((f) => ({
        blocked: f.contentDocument.querySelectorAll('script,[onerror],[src^="https:"]').length,
        touched: !!window.untrustedCodeRan,
        csp: f.contentDocument
          .querySelector('meta[http-equiv="Content-Security-Policy"]')
          ?.content.includes("script-src 'none'"),
      })),
      { blocked: 0, touched: false, csp: true },
    )
    assert.equal((await saved()).d.frames[0].html, cover.html)
    await editor.press('Escape')
    await dialog.getByRole('button', { name: 'Keep editing' }).click()
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'HTML source')
    assert.equal(await editor.inputValue(), draft)
    await tabs.nth(1).click()
    await dialog.getByRole('button', { name: 'Keep editing' }).click()
    assert.equal(await editor.inputValue(), draft)
    await editor.press('Meta+s')
    const committed = await saved()
    const actual = committed.d.frames[0].html
    assert.match(actual, /Studio form/)
    assert.doesNotMatch(actual, /untrustedCodeRan|invalid\.invalid|onerror|<script/)
    assert.deepEqual(committed.d.frames.slice(1), initial.d.frames.slice(1))
    assert.ok(committed.w.versions.items.some((v) => v.frame === cover.id && v.source === 'edit'))
    assert.equal(await editor.inputValue(), actual)
    await choose('Close')
    await dialog.waitFor({ state: 'hidden' })
    await page.keyboard.press('Meta+z')
    assert.equal((await saved()).d.frames[0].html, cover.html)
    await page.keyboard.press('Meta+Shift+z')
    assert.equal((await saved()).d.frames[0].html, actual)

    // A model edit arriving while the HTML editor holds a dirty buffer
    // must not replace the draft or be overwritten by that stale buffer.
    const composer = page.locator('.cp-chat').getByLabel('Message', { exact: true })
    await reply({
      answer: 'Changed the heading.',
      edits: [{ frame: cover.id, id: 'headline', text: 'Latest cover' }],
    })
    await page.evaluate(() => {
      const fixture = window.studio.ask
      window.studio.ask = (...args) =>
        new Promise((resolve) => {
          window.releaseReply = () => {
            window.studio.ask = fixture
            resolve(fixture(...args))
          }
        })
    })
    await composer.fill('Change the heading on the first slide to Latest cover.')
    await click('Send', page.locator('.cp-chat'))
    await page.waitForFunction(() => !!window.releaseReply)
    await open()
    const next = actual.replace('Studio form', 'Unsaved local draft')
    await editor.fill(next)
    await page.evaluate(() => window.releaseReply())
    await button('Reload file', dialog).waitFor()
    assert.equal(await button('Save changes', dialog).isDisabled(), true)
    assert.equal(await editor.inputValue(), next)
    const latest = (await saved()).d.frames[0].html
    assert.match(latest, /Latest cover/)
    await choose('Reload file')
    await choose('Discard changes')
    assert.equal(await editor.inputValue(), latest)
    await tabs.nth(1).click()
    const second = initial.d.frames[1]
    await choose('Attach to chat')
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Message')
    assert.deepEqual((await saved()).c.attachments, [{ kind: 'frame', id: second.id, name: second.name }])
    assert.equal((await turns()).length, 1)
    await reply({ answer: 'The selected slide is ready for discussion.', edits: [] })
    await composer.fill('Which slide did I attach?')
    await click('Send', page.locator('.cp-chat'))
    await page.waitForFunction(() => window.studio.fixture.requests.length === 2)
    const [, request] = await turns()
    assert.deepEqual(request.payload.attachments, [{ kind: 'frame', id: second.id, name: second.name }])
    assert.equal(
      request.payload.designs.find((d) => d.id === initial.d.id).frames.find((f) => f.id === second.id)
        .partial,
      false,
    )
    await page
      .locator('.cp-chat .cp-assistant')
      .getByText('The selected slide is ready for discussion.')
      .waitFor()

    // Load only synthetic pins and locks into this browser's session store.
    const { state, d } = await saved()
    const active = state.projects.flatMap((p) => p.workspaces).find((w) => w.id === state.current)
    const pages = active.data.designs.find((design) => design.id === d.id).frames
    pages[0].pins = [{ id: 'p-test', target: 'headline', body: 'Test pin', x: 0.3, y: 0.4 }]
    pages[1].html = pages[1].html.replace('<body ', '<body data-s-locked="true" ')
    await page.addInitScript((data) => {
      if (window === window.top) sessionStorage.setItem('studio', JSON.stringify(data))
    }, state)
    await page.reload()
    await page.locator('.board iframe').first().waitFor()
    assert.deepEqual((await saved()).d.frames[0].pins, pages[0].pins)
    await open()
    await tabs.first().click()
    assert.equal(await editor.inputValue(), latest)
    await editor.fill(latest.replace('data-s="headline"', 'data-s="other"'))
    await choose('Save changes')
    assert.match(await dialog.locator('#df-message').innerText(), /Keep data-s="headline"/)
    assert.equal((await saved()).d.frames[0].html, latest)
    await tabs.nth(1).click()
    await choose('Discard changes')
    assert.equal(await editor.getAttribute('readonly'), '')
    assert.equal(await button('Save changes', dialog).isDisabled(), true)
    await page.setViewportSize({ width: 980, height: 690 })
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    assert.ok(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
    )
    if (process.env.SOROLLA_DESIGN_FILES_SHOT === '1') await shot('design-files-dark')
  })
})

test('A two-page website saves and attaches only the chosen page without sending it', async () => {
  await withStudio(async ({ page, click, saved, turns }) => {
    const { state } = await saved()
    const active = state.projects.flatMap((p) => p.workspaces).find((w) => w.id === state.current)
    const site = active.data.designs.find((d) => d.id === active.active)
    site.kind = 'website'
    site.name = 'Firenze'
    site.frames = site.frames.slice(0, 2).map((f, i) => ({
      ...f,
      x: i * 1360,
      y: 0,
      name: i ? 'Reservations' : 'Home',
      html:
        '<html><head></head><body data-s="page"><h1 data-s="title">' +
        (i ? 'Book' : 'Visit') +
        '</h1></body></html>',
    }))
    await page.addInitScript((data) => {
      if (window === window.top && !sessionStorage.getItem('site-installed')) {
        sessionStorage.setItem('studio', JSON.stringify(data))
        sessionStorage.setItem('site-installed', '1')
      }
    }, state)
    await page.reload()
    await page.locator('.board iframe').first().waitFor()
    await click('Design menu')
    await click('Design files')
    const dialog = page.getByRole('dialog', { name: 'Design files' })
    await dialog.getByRole('tab', { name: /screen-2\.html/ }).click()
    const source = dialog.getByLabel('HTML source')
    await source.fill((await source.inputValue()).replace('Book', 'Reserve a seat'))
    await click('Save and attach to chat', dialog)
    await dialog.waitFor({ state: 'hidden' })
    const next = await saved()
    assert.equal(next.d.frames[0].html, site.frames[0].html)
    assert.match(next.d.frames[1].html, /Reserve a seat/)
    assert.deepEqual(next.c.attachments, [{ id: site.frames[1].id, name: 'Reservations', kind: 'frame' }])
    assert.equal((await turns()).length, 0)
    await page.reload()
    await page.locator('.board iframe').first().waitFor()
    const reopened = await saved()
    assert.equal(reopened.d.frames[1].html, next.d.frames[1].html)
    assert.deepEqual(reopened.c.attachments, next.c.attachments)
  })
})
