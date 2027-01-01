import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

test('The start composer fits a small window and accepts a repeated submit once', async () => {
  await withStudio(
    async ({ page, reply, turns }) => {
      await page.setViewportSize({ width: 940, height: 660 })
      const idea = page.getByLabel('Design idea')
      await idea.fill('A quiet tea shop with a clear menu')
      for (const control of [idea, page.getByTitle('Generate design')]) {
        const box = await control.boundingBox()
        assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 940 && box.y + box.height <= 660)
      }
      await page.evaluate(() => (window.studio.fixture.pause = true))
      await reply({ answer: 'I can shape that into a calm, readable shop page.' })
      await page.getByTitle('Generate design').dblclick()
      await page.waitForFunction(() => window.studio.fixture.resume !== undefined)
      assert.equal((await turns()).length, 1)
      await page.evaluate(() => window.studio.fixture.resume())
      await page.getByText('I can shape that into a calm, readable shop page.').waitFor()
      assert.equal((await turns()).length, 1)
    },
    { library: '' },
  )
})

test('The start composer uses Enter to send and Shift+Enter to add a line', async () => {
  await withStudio(
    async ({ page, reply, turns }) => {
      const idea = page.getByLabel('Design idea')
      await idea.fill('A simple event page')
      await idea.press('Shift+Enter')
      assert.equal((await turns()).length, 0)
      assert.match(await idea.inputValue(), /\n/)
      await reply({ answer: 'The event page is ready to sketch.' })
      await idea.press('Enter')
      await page.getByText('The event page is ready to sketch.').waitFor()
      assert.equal((await turns()).length, 1)
    },
    { library: '' },
  )
})

for (const label of ['Design idea', 'Message']) {
  test(label + ' keeps both selected text replacement and a pasted attachment', async () => {
    await withStudio(
      async ({ page }) => {
        const field = page.getByLabel(label, { exact: true })
        await field.fill('before replace after')
        await field.evaluate((el) => {
          el.setSelectionRange(7, 14)
          const data = new DataTransfer()
          data.setData('text/plain', 'pasted text')
          data.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' }))
          el.dispatchEvent(
            new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
          )
        })
        await page.getByText('notes.txt', { exact: true }).waitFor()
        assert.equal(await field.inputValue(), 'before pasted text after')
        assert.equal(await field.evaluate((el) => el.selectionStart), 18)
      },
      { library: label === 'Message' ? 'forma' : '', viewport: { width: 940, height: 660 } },
    )
  })

  test(label + ' rejects a second file paste while reading the first', async () => {
    await withStudio(
      async ({ page }) => {
        const field = page.getByLabel(label, { exact: true })
        const paste = (name) =>
          field.evaluate((el, name) => {
            const data = new DataTransfer()
            data.setData('text/plain', name)
            data.items.add(new File(['hello'], name + '.txt', { type: 'text/plain' }))
            el.dispatchEvent(
              new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
            )
          }, name)
        await paste('ready')
        await page.getByText('ready.txt', { exact: true }).waitFor()
        await page.evaluate(() => {
          File.prototype.text = () => new Promise((resolve) => (window.finishRead = () => resolve('hello')))
        })
        await paste('loading')
        await page.waitForFunction(() => window.finishRead)
        if (label === 'Design idea') assert.ok(await page.getByTitle('Remove · ready.txt').isDisabled())
        const draft = await field.inputValue()
        await paste('extra')
        await page.getByText('Wait for files to finish loading, then try again.').waitFor()
        assert.equal(await field.inputValue(), draft)
        await page.evaluate(() => window.finishRead())
        await page.getByText('loading.txt', { exact: true }).waitFor()
        assert.equal(await page.getByText('extra.txt', { exact: true }).count(), 0)
        if (label === 'Design idea') assert.ok(await page.getByTitle('Remove · ready.txt').isEnabled())
      },
      { library: label === 'Message' ? 'forma' : '' },
    )
  })
}

test('Closing New design during a file read cancels delivery and preserves a newer draft', async () => {
  await withStudio(async ({ page, click, saved, turns, reply }) => {
    const before = (await saved()).d.id
    const open = () => click('New design', page.locator('#sidebar'))
    await open()
    const field = page.getByLabel('Design idea')
    await field.fill('Review these changes')
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer
      File.prototype.arrayBuffer = async function () {
        const bytes = await read.call(this)
        await new Promise((resolve) => (window.finishRead = resolve))
        return bytes
      }
    })
    await page.getByLabel('Choose files').setInputFiles({
      name: 'Page.html',
      mimeType: 'text/html',
      buffer: Buffer.from('<body><h1>Draft</h1></body>'),
    })
    await page.getByTitle('Remove · Page.html').waitFor()
    await reply({ answer: 'This request should have been cancelled.' })
    await field.press('Enter')
    await page.waitForFunction(() => window.finishRead)
    await page.keyboard.press('Escape')
    await field.waitFor({ state: 'hidden' })
    await open()
    await field.fill('Keep this new draft')
    await page.evaluate(async () => {
      window.finishRead()
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    })
    assert.equal((await saved()).d.id, before)
    assert.equal((await turns()).length, 0)
    await page.keyboard.press('Escape')
    await open()
    assert.equal(await field.inputValue(), 'Keep this new draft')
  })
})

test('A pending attachment follows its chat to another folder', async () => {
  await withStudio(async ({ page, click, saved }) => {
    const { c } = await saved()
    await page.getByLabel('Message', { exact: true }).fill('First draft')
    await page.evaluate(() => {
      File.prototype.text = () => new Promise((resolve) => (window.finishRead = () => resolve('Notes')))
    })
    await page.getByLabel('Choose attachments').setInputFiles({
      name: 'first.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Notes'),
    })
    await page.waitForFunction(() => window.finishRead)
    await click('Add folder', page.locator('.sidebar'))
    await page.getByRole('menuitem', { name: 'New folder', exact: true }).click()
    await page.getByLabel('Name', { exact: true }).fill('Campaign')
    await page.getByRole('button', { name: 'Create folder', exact: true }).click()
    await click('Show chats for Forma')
    await page.locator('[data-chat="' + c.id + '"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Move to folder…' }).click()
    await page.getByLabel('Find folder').fill('Campaign')
    await page.getByLabel('Find folder').press('Enter')
    assert.equal((await saved()).w.name, 'Campaign')
    await page.evaluate(() => window.finishRead())
    await page.getByTitle('Remove · first.txt').waitFor()
    const moved = (await saved()).c
    assert.equal(moved.id, c.id)
    assert.equal(moved.draft, 'First draft')
    assert.deepEqual(
      moved.attachments.map((file) => file.name),
      ['first.txt'],
    )
  })
})

test('A background reply and file read stay with their draft while another chat attaches a file', async () => {
  await withStudio(async ({ page, click, reply, turns }) => {
    const panel = page.locator('.cp-chat')
    const field = panel.getByLabel('Message', { exact: true })
    const attach = (name) =>
      panel.getByLabel('Choose attachments').setInputFiles({
        name,
        mimeType: 'text/plain',
        buffer: Buffer.from('Notes'),
      })
    await page.evaluate(() => {
      window.studio.fixture.pause = true
      const read = File.prototype.text
      File.prototype.text = function () {
        if (this.name !== 'first.txt') return read.call(this)
        return new Promise((resolve) => (window.finishRead = () => resolve('First notes')))
      }
    })
    await reply({ answer: 'The heading is clear.', title: 'Heading review' })
    await field.fill('Review this heading')
    await field.press('Enter')
    await page.waitForFunction(() => window.studio.fixture.resume)
    await field.fill('First follow-up')
    await attach('first.txt')
    await page.waitForFunction(() => window.finishRead)
    await click('New chat', panel)
    await field.fill('Second draft')
    await attach('second.txt')
    await panel.getByTitle('Remove · second.txt').waitFor()
    await page.evaluate(() => {
      window.finishRead()
      window.studio.fixture.resume()
    })
    await click('Toggle sidebar')
    await click('Switch chat', panel)
    await panel.getByTitle('Heading review', { exact: true }).waitFor()
    assert.equal(await field.inputValue(), 'Second draft')
    assert.deepEqual(await panel.locator('.cp-files strong').allTextContents(), ['second.txt'])
    await click('Heading review', panel)
    await panel.getByText('The heading is clear.', { exact: true }).waitFor()
    assert.equal(await field.inputValue(), 'First follow-up')
    assert.deepEqual(await panel.locator('.cp-files strong').allTextContents(), ['first.txt'])
    assert.equal((await turns()).length, 1)
  })
})
