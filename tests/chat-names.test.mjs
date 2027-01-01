import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

test('A design chat takes the agent’s first title and preserves a rename during generation', async () => {
  await withStudio(async ({ page, saved, click, reply, turns }) => {
    const chat = page.locator('.cp-chat')
    const send = async (prompt, title, answer) => {
      await reply({ answer, title })
      await chat.getByLabel('Message', { exact: true }).fill(prompt)
      await click('Send', chat)
    }
    await send(
      '¿Cómo puedo presentar el proyecto con una frase corta?',
      'Apertura de la presentación',
      'Empieza con una pregunta.',
    )
    await chat.getByText('Empieza con una pregunta.', { exact: true }).waitFor()
    assert.equal((await saved()).c.name, 'Apertura de la presentación')
    await send('¿Y el cierre?', 'Cierre del proyecto', 'Vuelve a la pregunta inicial.')
    await chat.getByText('Vuelve a la pregunta inicial.', { exact: true }).waitFor()
    assert.equal((await saved()).c.name, 'Apertura de la presentación')

    await click('New chat', chat)
    await click('Toggle sidebar')
    await page.evaluate(() => (window.studio.fixture.pause = true))
    await send('Check the title slide', 'Opening slide review', 'It reads well.')
    await page.waitForFunction(() => !!window.studio.fixture.resume)
    await click('Switch chat', chat)
    await click('Rename chat', chat)
    const input = page.getByLabel('Name', { exact: true })
    await input.fill('My own title')
    await input.press('Enter')
    await page.evaluate(() => window.studio.fixture.resume())
    await chat.getByText('It reads well.', { exact: true }).waitFor()
    const { c } = await saved()
    assert.equal(c.renamed, true)
    assert.equal(c.name, 'My own title')
    assert.equal((await turns()).length, 3)
  })
})

test('System chat titles survive switching and restart without renaming the system', async () => {
  await withStudio(async ({ page, saved, click, reply, turns }) => {
    const row = page.locator('.sb-system').first()
    await row.click()
    const editor = page.locator('.sw-file')
    const message = editor.locator('.sw-composer textarea')
    const subject = 'Contraste de botones'
    const send = async (text, title, answer) => {
      await reply({ title, answer })
      await message.fill(text)
      await click('Send', editor)
      await editor.getByText(answer, { exact: true }).waitFor()
    }
    const before = (await saved()).w.data.brand?.name
    await send('¿Cómo mejorarías estos botones?', subject, 'Usaría un fondo más oscuro.')
    await send('¿Y las etiquetas?', 'Etiquetas', 'Usaría blanco.')
    const { w } = await saved()
    assert.equal(w.systemEditor.turns[1].title, subject)
    assert.equal(w.systemEditor.turns[3].title, undefined)
    assert.equal(w.data.brand?.name, before)
    await click('New chat', editor)
    await click('Switch chat', editor)
    await editor.getByText(subject, { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await message.fill('Saved draft')
    await saved()
    assert.equal((await turns()).length, 2)
    await page.reload()
    await row.click()
    await click('Switch chat', editor)
    await editor.getByText(subject, { exact: true }).click()
    await editor.getByText('Usaría blanco.', { exact: true }).waitFor()
    assert.equal((await turns()).length, 0)
  })
})

test('A custom coding title survives the agent’s suggestion in the narrow composer', async () => {
  await withStudio(async ({ page, click, saved }) => {
    await page.evaluate(() => {
      Object.assign(window.studio, {
        installedAgents: async () => ['Codex'],
        implementationFolder: async () => '/example',
        implementationRepo: async () => ({ sha: 'abc123456', base: 'main', repo: 'example/demo' }),
        implementationReference: async () => '<p>Demo</p>',
        startImplementation: async (job) => ({
          ...job,
          references: job.sizes,
          id: '1',
          phase: 'ready',
          branch: 'sorolla/demo-12345678',
          path: '/tree',
          base: 'main',
          repo: 'example/demo',
          model: 'gpt-6-astra',
          sessionTitle: 'Suggested session name',
          requestDraft: { title: 'Patch title', body: 'PR details' },
          turns: [{ prompt: job.prompt, started: Date.now(), activity: [], messages: ['Done'] }],
          files: ['app.txt'],
          diff: '',
          images: [],
        }),
      })
    })
    await page.getByRole('button', { name: 'Implement in project', exact: true }).click()
    await click('Choose project folder')
    assert.equal(await page.getByLabel('Session title').count(), 0)
    const chat = page.locator('.cp-chat')
    await click('Toggle sidebar')
    await click('Switch chat', chat)
    await click('Rename chat', chat)
    const title = page.getByLabel('Name', { exact: true })
    await title.fill('My exact manual title')
    await title.press('Enter')
    await chat.evaluate((el) => (el.style.width = '300px'))
    const action = chat.getByTitle('Run agent', { exact: true })
    assert.equal(await action.innerText(), '')
    assert.equal(await action.locator('svg').count(), 1)
    assert.ok(await chat.locator('.cp-actions').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await action.click()
    await page.locator('.impl-stage').waitFor()
    const { c } = await saved()
    assert.equal(c.name, 'My exact manual title')
    assert.equal(c.renamed, true)
    assert.doesNotMatch(JSON.stringify(c.coding), /PR details|Patch title/)
  })
})
