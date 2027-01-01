import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

async function begin({ page, reply }, response = { answer: 'First answer' }) {
  const box = page.getByLabel('Message', { exact: true })
  const send = async (value) => {
    await box.fill(value)
    await box.press('Enter')
  }
  await reply(response)
  await page.evaluate(() => {
    window.studio.fixture.pause = true
  })
  await send('First request')
  await page.waitForFunction(() => window.studio.fixture.resume)
  return { box, send, finish: () => page.evaluate(() => window.studio.fixture.resume()) }
}

async function attachFile(page, name, text) {
  await page
    .getByLabel('Choose attachments')
    .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
  await page.getByTitle('Remove · ' + name).waitFor()
}

test('Busy delivery actions share the Stop row only when there is a draft', async () => {
  await withStudio(async (studio) => {
    const { page } = studio
    const { box, finish } = await begin(studio)
    const chat = page.locator('.cp-chat')
    const controls = chat.getByRole('group', { name: 'Message controls' })
    const delivery = controls.getByRole('group', { name: 'Follow-up delivery' })
    const stop = controls.getByTitle('Stop', { exact: true })
    for (const width of [300, 350, 430, 520]) {
      await chat.evaluate((el, width) => (el.style.width = width + 'px'), width)
      await box.fill('   ')
      assert.equal(await delivery.count(), 0)
      const position = await stop.boundingBox()
      await box.fill('Use blue')
      assert.deepEqual(await stop.boundingBox(), position)
      assert.ok(await controls.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      for (const [title, shortcut] of [
        ['Queue message', 'Enter'],
        ['Interrupt & send', 'Meta+Enter Control+Enter'],
      ]) {
        const action = delivery.getByRole('button', { name: title })
        assert.ok(await action.isEnabled())
        assert.equal(await action.getAttribute('aria-keyshortcuts'), shortcut)
        const { y, height } = await action.boundingBox()
        assert.equal(y + height / 2, position.y + position.height / 2)
      }
    }
    await box.fill('')
    assert.equal(await delivery.count(), 0)
    await finish()
  })
})

test('Steering a waiting message keeps the composer open for more messages during delivery', async () => {
  await withStudio(async (studio) => {
    const { page, click, turns, reply, saved } = studio
    const { box, send, finish } = await begin(studio)
    const queue = page.getByTitle('Queue message', { exact: true })
    assert.equal(await queue.count(), 0)
    const [{ id }] = await turns()
    await page.evaluate((id) => {
      window.studio.fixture.live(id, 'live')
      window.steers = []
      window.studio.followUp = (_, token, text) => {
        window.steers.push([token, text])
        return new Promise((resolve) => {
          window.accept = () => resolve(true)
        })
      }
    }, id)
    await send('First in line')
    await box.fill('Steer this one')
    await queue.click()
    assert.equal(await queue.count(), 0)
    assert.ok(await box.evaluate((el) => el === document.activeElement))
    await box.fill('Keep writing')
    const waiting = page.getByLabel('Message queue')
    const promote = waiting.getByTitle('Send queued message now').last()
    assert.equal(await promote.innerText(), 'Steer')
    await promote.click()
    const pending = page.getByLabel('Sending follow-up', { exact: true })
    await pending.waitFor()
    assert.match(await pending.innerText(), /Steer this one/)
    assert.equal(await box.inputValue(), 'Keep writing')
    await box.press('Enter')
    await send('And one more')
    assert.deepEqual(await waiting.locator('.cq-text').allTextContents(), [
      'First in line',
      'Keep writing',
      'And one more',
    ])
    await page.evaluate(() => window.accept())
    await box.fill('Another steer')
    await click('Send follow-up now')
    await page.evaluate(() => window.accept())
    await pending.waitFor({ state: 'hidden' })
    const notes = page.locator('.cp-steer .cp-message-body')
    await notes.nth(1).waitFor()
    assert.equal(await page.locator('.cp-steer-label:visible').count(), 1)
    await page.locator('.cp-chat').evaluate((el) => (el.style.width = '300px'))
    await page.waitForFunction(() => {
      const feed = document.querySelector('.cp-feed')
      return feed.scrollHeight - feed.clientHeight - feed.scrollTop < 2
    })
    const inProgress = page.getByLabel('Response in progress')
    assert.ok((await inProgress.boundingBox()).y < (await notes.first().boundingBox()).y)
    assert.deepEqual(await notes.allTextContents(), ['Steer this one', 'Another steer'])
    assert.deepEqual(await page.evaluate(() => window.steers), [
      ['live', 'Steer this one'],
      ['live', 'Another steer'],
    ])
    await box.fill('New unsent draft')
    await reply({ answer: 'First queued response' })
    await reply({ answer: 'Second queued response' })
    await reply({ answer: 'Final queued response' })
    await finish()
    await page.getByText('Final queued response', { exact: true }).waitFor()
    assert.equal((await turns()).length, 4)
    assert.equal(await box.inputValue(), 'New unsent draft')
    assert.deepEqual(
      (await saved()).c.messages
        .filter((m) => m.role === 'user')
        .map((m) => m.text)
        .slice(-6),
      ['First request', 'Steer this one', 'Another steer', 'First in line', 'Keep writing', 'And one more'],
    )
    await page.reload()
    await notes.nth(1).waitFor()
    const history = await page.locator('.cp-feed .cp-message-body').allTextContents()
    const first = history.indexOf('First request')
    assert.deepEqual(history.slice(first, first + 5), [
      'First request',
      'First answer',
      'Steer this one',
      'Another steer',
      'First in line',
    ])
  })
})

test('Every turn gets its own files while later attachments stay private in the composer', async () => {
  await withStudio(async (studio) => {
    const { page, click, turns, reply, saved } = studio
    await attachFile(page, 'first.txt', 'FIRST_CONTENT')
    const { box, send, finish } = await begin(studio)
    const [{ id }] = await turns()
    await page.evaluate((id) => window.studio.fixture.live(id, 'live'), id)
    await attachFile(page, 'second.txt', 'SECOND_CONTENT')
    assert.ok(await page.getByTitle('Interrupt & send', { exact: true }).isEnabled())
    await send('Use the second file')
    await page
      .getByLabel('Message queue')
      .getByText(/second.txt/)
      .waitFor()
    await attachFile(page, 'third.txt', 'THIRD_CONTENT')
    await click('Queue message')
    await send('Finish without files')
    await attachFile(page, 'private.txt', 'PRIVATE_CONTENT')
    await box.fill('Private draft')
    await reply({ answer: 'Read second' })
    await reply({ answer: 'Read third' })
    await reply({ answer: 'All done' })
    await finish()
    await page.getByText('All done', { exact: true }).waitFor()
    const requests = await turns()
    assert.deepEqual(
      requests.map(({ payload }) => payload.attachments?.map((file) => file.text) ?? []),
      [['FIRST_CONTENT'], ['SECOND_CONTENT'], ['THIRD_CONTENT'], []],
    )
    assert.doesNotMatch(JSON.stringify(requests), /PRIVATE_CONTENT|Private draft|private.txt/)
    const { c } = await saved()
    assert.equal(c.draft, 'Private draft')
    assert.equal(c.attachments[0].name, 'private.txt')
    assert.equal(c.savedFollowUps, undefined)
  })
})

test('A failed file request and a new draft stay separate when adding to an idle paused queue', async () => {
  await withStudio(async ({ page, click, turns, reply }) => {
    const box = page.getByLabel('Message', { exact: true })
    await page.evaluate(() => {
      const ask = window.studio.ask
      window.studio.ask = () =>
        new Promise((_, reject) => {
          window.failFirst = () => {
            window.studio.ask = ask
            reject(Error('Offline'))
          }
        })
    })
    await attachFile(page, 'retry.txt', 'RETRY_CONTENT')
    await box.fill('Please retry me')
    await box.press('Enter')
    await attachFile(page, 'later.txt', 'LATER_CONTENT')
    await box.fill('Send this later')
    await page.evaluate(() => window.failFirst())
    await page.getByTitle('Resume messages').waitFor()
    assert.equal(await box.inputValue(), 'Send this later')
    await click('Queue message')
    assert.equal(await box.inputValue(), '')
    assert.equal((await turns()).length, 0)
    await reply({ answer: 'Recovered request' })
    await reply({ answer: 'Finished later' })
    await click('Resume messages')
    await page.getByText('Finished later', { exact: true }).waitFor()
    assert.deepEqual(
      (await turns()).map(({ payload }) => payload.attachments.map((file) => file.text)),
      [['RETRY_CONTENT'], ['LATER_CONTENT']],
    )
  })
})

test('Paused queue order survives reload as text only and never overwrites a newer draft', async () => {
  await withStudio(async (studio) => {
    const { page, click, saved, turns, reply } = studio
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.evaluate(() => {
      document.querySelector('.cp-chat').style.width = '300px'
    })
    const { box, send, finish } = await begin(studio)
    await send('Keep this private')
    await send('Review contrast')
    await send('Check spacing')
    const queue = page.getByLabel('Message queue')
    await click('Pause messages', queue)
    await queue.getByTitle('Move message up').nth(1).press('Enter')
    assert.deepEqual(await queue.locator('.cq-text').allTextContents(), [
      'Review contrast',
      'Keep this private',
      'Check spacing',
    ])
    await click('Clear messages', queue)
    await click('Cancel', queue)
    await queue.getByTitle('Remove from queue').last().click()
    await box.fill('Newer draft')
    await finish()
    await page.locator('.cp-chat').getByText('First answer', { exact: true }).waitFor()
    assert.equal((await turns()).length, 1)
    for (const action of ['Resume messages', 'Send queued message now']) {
      const button = queue.getByTitle(action, { exact: true }).first()
      await button.hover()
      assert.equal(await button.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)')
    }
    assert.equal(await queue.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
    const { c } = await saved()
    assert.deepEqual(
      c.savedFollowUps.map((d) => Object.keys(d).sort()),
      [
        ['id', 'text'],
        ['id', 'text'],
      ],
    )
    await page.reload()
    const recovered = page.getByLabel('Recovered drafts')
    await recovered.getByText('Review contrast').waitFor()
    assert.deepEqual(await recovered.locator('.cq-text').allTextContents(), [
      'Review contrast',
      'Keep this private',
    ])
    assert.equal(await box.inputValue(), 'Newer draft')
    assert.equal(await recovered.getByTitle('Restore to composer').first().isDisabled(), true)
    assert.equal((await turns()).length, 0)
    await box.clear()
    await click('Restore to composer', recovered)
    assert.equal(await box.inputValue(), 'Review contrast')
    assert.equal((await turns()).length, 0)
    await reply({ answer: 'Checked' })
    await box.press('Enter')
    await page.locator('.cp-chat').getByText('Checked', { exact: true }).waitFor()
    assert.equal(JSON.stringify(await turns()).includes('Keep this private'), false)
    await click('Discard recovered draft')
    assert.equal((await saved()).c.savedFollowUps, undefined)
  })
})

async function profileFixture(page) {
  await page.evaluate(async () => {
    const accounts = await window.studio.providers()
    window.profile = (activeProfile, provider = 'Codex') => {
      accounts[provider] = { ...accounts[provider], activeProfile }
      window.dispatchEvent(new CustomEvent('provider-info', { detail: { ...accounts } }))
    }
    window.profile('first')
    window.pauseSetup = () => {
      window.studio.hasElevenKey = () =>
        new Promise((ok) => {
          window.checked = ok
        })
    }
  })
}

async function switchDuringSetup(page, provider = 'Codex') {
  await page.waitForFunction(() => !!window.checked)
  await page.evaluate((provider) => {
    window.profile('second', provider)
    window.checked(false)
    delete window.checked
    window.studio.hasElevenKey = async () => false
  }, provider)
}

test('Switching the lead or worker profile during preparation keeps unsent messages private', async () => {
  await withStudio(async ({ page, turns, reply }) => {
    const box = page.getByLabel('Message', { exact: true })
    await profileFixture(page)
    await reply({ answer: 'Delivered' })
    for (const [provider, request] of [
      ['Codex', 'Private lead request'],
      ['Claude', '/agent Claude Private worker request'],
    ]) {
      await page.evaluate(() => window.pauseSetup())
      await box.fill(request)
      await box.press('Enter')
      await switchDuringSetup(page, provider)
      await page.getByTitle('Stop', { exact: true }).waitFor({ state: 'hidden' })
      assert.equal((await turns()).length, 0)
      assert.equal(await box.inputValue(), request)
    }
    await box.fill('New request')
    await box.press('Enter')
    await page.getByText('Delivered', { exact: true }).waitFor()
    const requests = await turns()
    assert.equal(requests.length, 1)
    assert.doesNotMatch(JSON.stringify(requests), /Private lead|Private worker/)
  })
})

test('A profile switch during asynchronous setup pauses delivery until the original account returns', async () => {
  await withStudio(async (studio) => {
    const { page, click, turns, reply } = studio
    await profileFixture(page)
    const { send, finish } = await begin(studio)
    await send('For the first account only')
    await page.evaluate(() => window.pauseSetup())
    await finish()
    await switchDuringSetup(page)
    await click('Resume messages')
    await page
      .getByLabel('Message queue')
      .getByText(/original model/)
      .waitFor()
    assert.equal((await turns()).length, 1)
    await page.evaluate(() => window.profile('first'))
    await reply({ answer: 'Retried on the right account' })
    await click('Resume messages')
    await page.getByText('Retried on the right account', { exact: true }).waitFor()
    assert.equal((await turns()).length, 2)
  })
})

test('A queued message with a pin can resume on the original design after a new design opens', async () => {
  await withStudio(async (studio) => {
    const { page, click, turns, reply, saved } = studio
    const { state, d } = await saved()
    d.frames[0].pins.push({ id: 'keep', target: '', body: 'Keep this title', x: 10, y: 30 })
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), state)
    await page.reload()
    const { send, finish } = await begin(studio, {
      answer: 'New design ready',
      create: {
        kind: 'poster',
        name: 'New poster',
        frames: [{ name: 'Cover', html: '<html><body><h1>Cover</h1></body></html>' }],
      },
    })
    await click('Attach')
    await click('From workspace')
    await click('Choose comments')
    await click('Attach all comments')
    await send('Review this pin')
    await finish()
    await page.getByTitle('Resume messages').waitFor()
    assert.equal((await turns()).length, 1)
    assert.equal((await saved()).d.name, 'New poster')
    await click(d.name, page.locator('.tab'))
    await reply({ answer: 'Reviewed the pin' })
    await click('Resume messages')
    await page.getByText('Reviewed the pin', { exact: true }).waitFor()
    const { payload } = (await turns())[1]
    assert.equal(payload.active, d.id)
    assert.equal(payload.comments[0].body, 'Keep this title')
  })
})

test('Editing preserves the composer and slot while comment batches respect intervening messages', async () => {
  await withStudio(async (studio) => {
    const { page, click, turns, reply, saved } = studio
    const { box, send, finish } = await begin(studio)
    await send('Clear this')
    await send('And this')
    await click('Clear messages')
    await click('Confirm clear messages')
    assert.equal((await saved()).c.savedFollowUps, undefined)
    await page.locator('.toolbar [data-tool=comment]').click()
    const surface = page.locator('.board .surface').first()
    const note = page.getByRole('textbox', { name: 'Comment', exact: true })
    for (const [body, x] of [
      ['Heading', 0.2],
      ['Icon', 0.7],
      ['After message', 0.46],
    ]) {
      if (body === 'After message') await send('Earlier wording')
      const bounds = await surface.boundingBox()
      await page.mouse.click(bounds.x + bounds.width * x, bounds.y + bounds.height * 0.4)
      await note.fill(body)
      await note.press('Enter')
      await note.waitFor({ state: 'hidden' })
    }
    await page.getByTitle('Move comment down').first().click()
    await box.fill('Private composer')
    const editor = page.getByLabel('Queued message text')
    await click('Edit queued message')
    await editor.fill('Do not save')
    await editor.press('Escape')
    await click('Edit queued message')
    assert.equal(await editor.inputValue(), 'Earlier wording')
    await editor.fill('/agent Claude Change recipients')
    await click('Save queued message')
    await page.getByText('Use the composer to send to a different team.').waitFor()
    await editor.fill('Final wording')
    await editor.press('Meta+Enter')
    await click('Resume messages')
    await reply({ answer: 'Addressed both comments' })
    await reply({ answer: 'Processed the edited message' })
    await reply({ answer: 'Done with the last note' })
    await finish()
    await page.getByText('Done with the last note', { exact: true }).waitFor()
    const requests = await turns()
    assert.equal(requests.length, 4)
    assert.deepEqual(
      requests[1].payload.comments.map((p) => p.body),
      ['Icon', 'Heading'],
    )
    assert.match(JSON.stringify(requests[2].payload), /Final wording/)
    assert.deepEqual(
      requests[3].payload.comments.map((p) => p.body),
      ['After message'],
    )
    assert.doesNotMatch(JSON.stringify(requests), /Private composer|Earlier wording|Do not save/)
    assert.equal(await box.inputValue(), 'Private composer')
  })
})

test('An ambiguous live-input failure requires a deliberate retry, even after reordering', async () => {
  await withStudio(async (studio) => {
    const { page, click, saved, turns, reply } = studio
    const { box, send, finish } = await begin(studio)
    const { c } = await saved()
    await page.evaluate((id) => {
      window.studio.fixture.live(id, 'live-token')
      window.studio.followUp = async () => {
        throw Error('Live input closed unexpectedly')
      }
    }, c.id)
    await send('A later message')
    await box.fill('Maybe delivered')
    await click('Send follow-up now')
    const retry = page.getByTitle('Retry uncertain delivery')
    await retry.waitFor()
    assert.equal(await retry.isDisabled(), true)
    await finish()
    await page.getByText('First answer', { exact: true }).waitFor()
    await page.getByTitle('Move message down').first().click()
    await reply({ answer: 'Completed later message' })
    await click('Resume messages')
    await page.getByText('Completed later message', { exact: true }).waitFor()
    await page.getByText(/Delivery is uncertain/).waitFor()
    assert.equal((await turns()).length, 2)
    await reply({ answer: 'Explicit retry' })
    await retry.click()
    await page.getByText('Explicit retry', { exact: true }).waitFor()
    assert.equal((await turns()).length, 3)
    assert.equal((await saved()).c.savedFollowUps, undefined)
  })
})

test('A failed comment batch can be reviewed and retried once in the same order', async () => {
  await withStudio(async ({ page, click, saved, reply, turns }) => {
    const { d, state } = await saved()
    const label = 'Keep the title visible when the window is narrow. '.repeat(5).trim()
    d.frames[0].pins.push(
      { id: 'title', body: label, x: 10, y: 15, target: '' },
      { id: 'button', body: 'Adjust the action.', x: 18, y: 24, target: '' },
    )
    await page.evaluate((s) => window.studio.save(JSON.stringify(s)), state)
    await page.reload()
    await page.locator('.cp-chat').evaluate((el) => (el.style.width = '300px'))
    await click('Show comments')
    const panel = page.getByRole('dialog', { name: 'Comments', exact: true })
    await click('Select all', panel)
    await reply({ answer: 'Stale', edits: [{ frame: 'missing-frame', id: 'missing', text: 'Hi' }] })
    await click('Send selected', panel)
    const queue = page.getByLabel('Comment queue', { exact: true })
    await queue.getByTitle('Resume comments').waitFor()
    const preview = queue.locator('.cq-text').first()
    const compact = await preview.boundingBox()
    await preview.click()
    assert.ok((await preview.boundingBox()).height > compact.height)
    await preview.click()
    await click('Hide queued comments', queue)
    assert.equal(await preview.isVisible(), false)
    await click('Show queued comments', queue)
    await queue.getByTitle('Move comment down').first().press('Enter')
    assert.deepEqual(await queue.locator('.cq-text').allTextContents(), ['Adjust the action.', label])
    await reply({ answer: 'Both comments reviewed.' })
    await click('Resume comments', queue)
    await page.getByText('Both comments reviewed.', { exact: true }).waitFor()
    assert.equal(await queue.count(), 0)
    const requests = await turns()
    assert.equal(requests.length, 2)
    assert.deepEqual(
      requests[1].payload.comments.map((pin) => pin.body),
      ['Adjust the action.', label],
    )
  })
})
