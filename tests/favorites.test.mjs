import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import electron from 'electron'
import { _electron } from 'playwright-core'
import { openForma } from '../scripts/library-fixture.mjs'

const astra = {
  name: 'Quick draft',
  provider: 'Codex',
  model: 'gpt-6.3-astra',
  options: { effort: 'high', fast: true },
}
const opus = { name: 'Review', provider: 'Claude', model: 'claude-opus-5-5', options: { effort: 'xhigh' } }
const neon = { name: 'Explore', provider: 'Gemini', model: 'gemini-4-neon-high', options: {} }
const api = {
  name: 'Flash API',
  provider: 'Gemini API',
  model: 'gemini-3.8-flash',
  options: { effort: 'medium' },
}

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-favorites-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('Favorites persist exact settings, validate provider capabilities and never silently opt into API billing', async (t) => {
  const dir = scratch(t)
  const file = join(dir, 'favorites.mjs')
  await build({
    stdin: {
      contents: `export * from './src/favorites'; export * from './src/model'; export * from './src/preferences'; export * from './src/provider-options'`,
      resolveDir: process.cwd(),
    },
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile: file,
    loader: { '.jpg': 'empty' },
    banner: {
      js: 'const localStorage = { getItem:key=>globalThis.storage.get(key), setItem:(key,value)=>globalThis.storage.set(key,value) }',
    },
  })
  const key = 'sorolla.preferences.v1'
  globalThis.storage = new Map([[key, JSON.stringify({ defaultProvider: 'Gemini', chatWidth: 419 })]])
  t.after(() => delete globalThis.storage)
  const load = (id) => import(pathToFileURL(file).href + '?session=' + id)
  const first = await load(1)
  assert.equal(first.chat().provider, 'Gemini')
  const one = first.saveFavorite(astra)
  const two = first.saveFavorite(opus)
  const google = first.saveFavorite(neon)
  const metered = first.saveFavorite(api)
  first.setDefaultFavorite(one.id)
  first.setPreferences({ grid: true })
  const restored = await load(2)
  assert.equal(restored.preferences().chatWidth, 419)
  assert.equal(restored.preferences().grid, true)
  assert.deepEqual(restored.preferences().favorites, [one, two, google, metered])
  assert.deepEqual(restored.defaultFavorite(), one)
  const design = { id: 'a' }
  const w = restored.workspace('Test', design)
  const prior = w.chats[0]
  assert.ok(restored.matchesFavorite(prior, astra))
  assert.equal(restored.matchesFavorite(prior, { ...astra, options: { effort: 'high' } }), false)
  const next = restored.startChat(w)
  assert.ok(restored.matchesFavorite(next, astra))
  assert.notEqual(next.options, prior.options)
  assert.notEqual(next.options, restored.defaultFavorite().options)
  assert.equal(restored.startChat(w, 'Claude', 'opus').model, 'opus')
  restored.saveFavorite({ ...one, ...opus, name: 'Revised' })
  assert.ok(restored.matchesFavorite(restored.startChat(w), opus))
  assert.ok(restored.matchesFavorite(prior, astra))
  assert.throws(() => restored.saveFavorite({ ...astra, name: '  REVIEW ' }), /name/)
  assert.throws(() => restored.saveFavorite({ ...astra, model: '' }), /specific model/)
  assert.throws(() => restored.saveFavorite({ ...astra, model: '-flag' }), /valid model/)
  assert.throws(() => restored.saveFavorite({ ...astra, provider: 'Claude' }), /valid model/)
  assert.throws(
    () => restored.saveFavorite({ ...opus, name: 'Wrong', options: { fast: true } }),
    /Fast mode/,
  )
  assert.throws(
    () => restored.saveFavorite({ ...neon, name: 'Wrong', options: { effort: 'low' } }),
    /thinking effort/,
  )
  assert.throws(() => restored.setDefaultFavorite(metered.id), /explicit choice/)
  assert.equal(restored.defaultFavorite().id, one.id)
  assert.equal(
    restored.favoriteIssue(two, { available: false, status: 'Sign-in required', models: [] }),
    'Sign-in required',
  )
  assert.match(
    restored.favoriteIssue(google, { available: true, status: 'Ready', models: ['gemini-4-neon-medium'] }),
    /unavailable/,
  )
  assert.equal(restored.favoriteIssue(google, { available: true, status: 'Ready', models: [] }), undefined)
  restored.removeFavorite(one.id)
  assert.equal(restored.defaultFavorite(), undefined)
  restored.setDefaultFavorite(google.id)
  restored.saveFavorite({ ...google, ...api, name: 'Explicit only' })
  assert.equal(restored.defaultFavorite(), undefined)
  restored.setPreferences({ defaultProvider: '', defaultFavorite: metered.id })
  assert.equal(restored.defaultFavorite(), undefined)
  for (const [provider, model, fallback] of [
    ['Gemini API', api.model, 'Gemini'],
    ['OpenAI API', 'gpt-6.3-astra', 'Codex'],
    ['Anthropic API', 'claude-sonnet-5-6', 'Claude'],
    ['Copilot', 'gpt-6.3-astra', 'Codex'],
    ['OpenCode', 'fixture/llm', 'Codex'],
    ['Vibe', 'custom:example', 'Codex'],
    ['Gemini', 'third-party-id', 'Gemini'],
  ]) {
    restored.startChat(w, provider, model)
    const safe = restored.startChat(w)
    assert.equal(safe.provider, fallback)
    assert.equal(safe.model, '')
  }
  const polluted = {
    ...restored.preferences(),
    defaultProvider: 'Gemini API',
    defaultFavorite: metered.id,
    favorites: [
      null,
      { ...metered, secret: 'ignored', options: { ...metered.options, key: 'ignored' } },
      one,
      { ...two, provider: 'Unknown' },
      one,
    ],
  }
  globalThis.storage.set(key, JSON.stringify(polluted))
  const clean = await load(3)
  assert.equal(clean.chat().provider, 'Codex')
  assert.equal(clean.defaultFavorite(), undefined)
  assert.deepEqual(clean.preferences().favorites, [metered, one])
})

// Exercise the real renderer and preload with a private Electron profile.
// Only provider discovery and model requests are replaced with local IPC fixtures.
test('Model picker creates, edits, uses and removes favorites across providers and restarts', async (t) => {
  let app, panel, page
  const errors = []
  t.after(async () => {
    await app?.close()
    assert.deepEqual(errors, [])
  })
  const dir = scratch(t)
  for (const name of ['main', 'preload'])
    await build({
      entryPoints: ['desktop/' + name + '.ts'],
      platform: 'node',
      external: ['electron'],
      bundle: true,
      outfile: join(dir, name + '.cjs'),
    })
  await build({
    entryPoints: ['src/index.tsx'],
    bundle: true,
    minify: true,
    outfile: join(dir, 'app.js'),
    loader: { '.jpg': 'dataurl', '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
  })
  copyFileSync('src/index.html', join(dir, 'index.html'))
  const start = join(dir, 'run.cjs')
  writeFileSync(
    start,
    `
    const {app,ipcMain}=require('electron')
    app.on('browser-window-created',(_,win)=>{win.webContents.setBackgroundThrottling(false);win.hide()})
    const handle=ipcMain.handle.bind(ipcMain)
    globalThis.calls=[]
    ipcMain.handle=(name,fn)=>{
      if(name==='providers')return handle(name,()=>Object.fromEntries(['Claude','Codex','Gemini','Gemini API','OpenAI API','Anthropic API','Copilot','OpenCode'].map(provider=>[provider,{
        available:true,status:'Synthetic fixture',setup:'',models:provider==='Gemini'?['gemini-4-neon-medium','gemini-4-neon-high']:[]
      }])))
      if(name==='ask')return handle(name,(_,id,provider,prompt,model,images,options)=>{
        globalThis.calls.push({provider,model,options})
        return JSON.stringify({answer:'Local reply '+globalThis.calls.length,edits:[]})
      })
      if(name==='key'||name==='login')return handle(name,()=>{throw Error('No credentials in tests')})
      return handle(name,fn)
    }
    require('./main.cjs')
  `,
  )
  async function launch() {
    const profile = join(dir, 'profile')
    app = await _electron.launch({
      executablePath: electron,
      args: [start, '--user-data-dir=' + profile],
      env: { HOME: dir, PATH: '/usr/bin:/bin', TMPDIR: dir, SOROLLA_TEST_HOME: profile },
    })
    page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    page.on('pageerror', (err) => errors.push(String(err)))
    await openForma(page)
    panel = page.getByLabel('Design chat')
    await panel.waitFor()
  }
  const button = (title) => panel.getByTitle(title, { exact: true }).and(panel.locator('button'))
  const click = (title) => button(title).click()
  const field = (label) => panel.getByLabel(label, { exact: true })
  async function save(item, preferred = false) {
    await click('Choose model')
    await click('All models')
    await panel
      .locator(`.fp-row:has([data-provider="${item.provider}"][data-model="${item.model}"]) .fp-star`)
      .click()
    await click('Edit')
    await panel
      .locator('.fp-row button[data-model="' + item.model + '"]')
      .first()
      .click()
    await field('Favorite name').fill(item.name)
    await field('Favorite provider').selectOption(item.provider)
    await field('Favorite model').selectOption(item.model)
    if (item.options.effort) await field('Thinking effort').selectOption(item.options.effort)
    if (item.options.fast) await field('Fast mode').check()
    if (preferred) await field('Use for new chats').check()
    if (item.provider === 'Gemini API') assert.equal(await field('Use for new chats').count(), 0)
    await click('Save favorite')
  }
  async function send(item, n) {
    const box = field('Message')
    await box.click()
    await box.fill('Local test ' + n)
    await box.press('Enter')
    await panel.getByText('Local reply ' + n, { exact: true }).waitFor()
    const calls = await app.evaluate(() => globalThis.calls)
    const { provider, model, options } = item
    assert.deepEqual(calls[n - 1], { provider, model, options })
  }
  await launch()
  await click('Choose model')
  const search = () => panel.getByRole('searchbox')
  await button(astra.model).first().waitFor()
  const compact = panel.locator('.fp-catalog [data-choice]')
  assert.ok((await compact.count()) > 6)
  assert.ok(await panel.locator('.fp-scroll').evaluate((el) => el.scrollHeight > el.clientHeight))
  await compact.last().scrollIntoViewIfNeeded()
  assert.ok(await panel.locator('.fp-scroll').evaluate((el) => el.scrollTop > 0))
  assert.equal(await button(opus.model).count(), 1)
  await search().fill('5.5 OPUS')
  await button(opus.model).waitFor()
  assert.equal(await button('claude-opus-5-6').count(), 0)
  await click('Clear search')
  assert.equal(await search().inputValue(), '')
  assert.equal(await button(opus.model).count(), 1)
  await page.keyboard.press('Escape')
  await save(astra, true)
  await click('Choose model')
  assert.equal(await button('Saved models').getAttribute('aria-pressed'), 'true')
  await click('All models')
  await search().fill('opus 5.5 Claude')
  await click('Favorite · ' + opus.model)
  await click('Clear search')
  await click('Edit')
  await panel
    .locator('.fp-row button[data-model="' + opus.model + '"]')
    .first()
    .click()
  assert.equal(await field('Favorite provider').inputValue(), opus.provider)
  assert.equal(await field('Favorite model').inputValue(), opus.model)
  await field('Favorite name').fill(opus.name)
  await field('Thinking effort').selectOption(opus.options.effort)
  await click('Save favorite')
  await save(neon)
  await save(api)
  const favorites = () =>
    panel
      .locator('.fp-row[data-id] button[data-choice]')
      .evaluateAll((buttons) => buttons.map((b) => b.title.replace(/^(Use|Edit) favorite · /, '')))
  const ordered = [neon.name, astra.name, opus.name, api.name]
  await click('Choose model')
  assert.equal(await panel.locator('.fp input[type=search]').count(), 1)
  await click('Edit')
  await button('Reorder favorite · ' + neon.name).dragTo(button('Edit favorite · ' + opus.name))
  assert.deepEqual(await favorites(), [astra.name, neon.name, opus.name, api.name])
  await button('Reorder favorite · ' + astra.name).press('ArrowDown')
  assert.deepEqual(await favorites(), ordered)
  await app.close()
  app = null
  await launch()
  await click('Choose model')
  assert.deepEqual(await favorites(), ordered)
  await page.keyboard.press('Escape')
  await click('Provider settings')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const saved = settings.getByLabel('Default provider')
  await saved.locator('optgroup[label="Favorites"] option').first().waitFor({ state: 'attached' })
  assert.equal(await saved.locator('option:checked').innerText(), astra.name)
  assert.equal(await saved.locator('optgroup[label="Favorites"] option').count(), 3)
  await saved.selectOption('Gemini')
  assert.equal(await saved.inputValue(), 'Gemini')
  await saved.selectOption({ label: astra.name })
  await settings.getByTitle('Done', { exact: true }).click()
  await page.getByTitle('New design', { exact: true }).and(page.locator('button')).first().click()
  const draft = page.getByRole('dialog', { name: 'New design' })
  const designButton = draft.getByTitle('Design model', { exact: true })
  const effort = draft.getByTitle('Thinking effort', { exact: true })
  await draft.locator('button[title="Design model"][data-model="' + astra.model + '"]').waitFor()
  assert.equal(await designButton.getAttribute('data-provider'), astra.provider)
  await designButton.click()
  assert.match(await effort.innerText(), /High/)
  await effort.click()
  assert.ok(await draft.getByLabel('Fast mode').isChecked())
  await draft.getByTitle('Back to models').click()
  await draft.getByTitle('Use favorite · ' + opus.name, { exact: true }).click()
  assert.equal(await designButton.getAttribute('data-model'), opus.model)
  assert.equal(await designButton.getAttribute('data-provider'), opus.provider)
  await designButton.click()
  assert.match(await effort.innerText(), /Extra high/)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await click('New chat')
  await send(astra, 1)
  await click('Choose model')
  assert.ok(await field('Fast mode').isChecked())
  await page.keyboard.press('Control+Meta+e')
  assert.equal(await field('Fast mode').isChecked(), false)
  await page.keyboard.press('Meta+Shift+Slash')
  assert.match(await button('Effort').innerText(), /Extra high/)
  await click('Effort')
  await click('Medium')
  assert.match(await button('Effort').innerText(), /Medium/)
  await page.keyboard.press('Control+Meta+1')
  await click('Switch model')
  await click('Choose model')
  assert.equal(await button('Use favorite · ' + neon.name).getAttribute('aria-pressed'), 'true')
  assert.equal(await field('Fast mode').count(), 0)
  await click('Effort')
  await click('Medium')
  assert.match(await button('Effort').innerText(), /Medium/)
  await page.keyboard.press('Control+Meta+4')
  await click('Cancel')
  await click('All models')
  await search().fill('opus')
  await search().press('Enter')
  await click('Switch model')
  assert.equal(await panel.locator('.fp').count(), 0)
  await click('Choose model')
  await click('Use favorite · ' + opus.name)
  await click('Switch model')
  await send(opus, 2)
  await click('Choose model')
  await click('Use favorite · ' + neon.name)
  await click('Switch model')
  await send(neon, 3)
  await click('Choose model')
  await click('Use favorite · ' + api.name)
  await button('Use API provider').waitFor()
  assert.match(await panel.locator('.fp-confirm').innerText(), /Charges apply/)
  await click('Cancel')
  await send(neon, 4)
  await click('Choose model')
  await click('Edit')
  await click('Edit favorite · ' + astra.name)
  await field('Favorite name').fill('Careful')
  await field('Thinking effort').selectOption('max')
  await field('Fast mode').uncheck()
  await click('Save favorite')
  await click('New chat')
  await send({ ...astra, options: { effort: 'max' } }, 5)
  await click('Choose model')
  await click('Edit')
  await click('Edit favorite · Careful')
  await click('Remove favorite')
  await click('Confirm removal')
  await click('Choose model')
  assert.equal(await button('Use favorite · Careful').count(), 0)
  assert.equal(await button('Use favorite · ' + opus.name).count(), 1)
  await page.keyboard.press('Escape')
  // The search field accepts catalog models only, with effort specific to the selected model.
  await click('Choose model')
  await click('All models')
  await search().fill('unlisted-model-999')
  await search().press('Enter')
  assert.equal(await panel.locator('.fp [data-choice]').count(), 0)
  await search().fill('gpt-6-astra')
  await search().press('Enter')
  await click('Switch model')
  await click('Choose model')
  await click('Effort')
  await click('High')
  await field('Fast mode').check()
  await send({ ...astra, model: 'gpt-6-astra' }, 6)
  await page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent('provider-info', {
        detail: {
          Codex: { available: true, status: 'Ready', models: [] },
          Claude: { available: false, status: 'Sign-in required', models: [] },
          Gemini: { available: true, status: 'Ready', models: ['gemini-4-neon-medium'] },
        },
      }),
    )
  })
  await click('Choose model')
  assert.equal(await button('Use favorite · ' + opus.name).count(), 0)
  assert.equal(await button('Use favorite · ' + neon.name).count(), 0)
  assert.equal(await panel.locator('.fp [data-provider="Claude"]').count(), 0)
  assert.equal(await panel.locator('.fp [data-provider="Gemini"]').count(), 1)
  assert.equal(await button(opus.model).count(), 0)
  assert.equal(await button(neon.model).count(), 0)
  assert.equal(await button('gemini-4-neon-medium').count(), 1)
  await click('Manage providers')
  await settings.waitFor()
  assert.equal(await app.evaluate(() => globalThis.calls.length), 6)
})
