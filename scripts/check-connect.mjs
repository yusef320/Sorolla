import assert from 'node:assert/strict'
import { withStudio } from './studio-regression.mjs'

// Every step is a stand-in. No CLI, browser or account is touched.
await withStudio(async ({ page, click, shot }) => {
  await page.evaluate(() => {
    const { providers } = window.studio
    const state = (window.connections = {
      outdated: true,
      signedIn: false,
      off: false,
      log: [],
      installed: false,
      selected: { profiles: [{ id: '', name: 'Default' }], activeProfile: '' },
      connected: [],
    })
    window.studio.providers = async (...args) => {
      const all = await providers(...args)
      const { outdated, signedIn, off } = state
      const available = !off && !outdated && signedIn
      all.Codex = {
        ...all.Codex,
        available: signedIn,
        installed: true,
        identity: signedIn ? 'Ana Lima' : undefined,
        status: signedIn ? 'ChatGPT sign-in' : 'Sign-in required',
      }
      all.Claude = {
        ...all.Claude,
        available,
        outdated: !off && outdated,
        disconnected: off,
        installed: !outdated,
        canInstall: true,
        canLogin: true,
        identity: available ? 'ana@example.test' : undefined,
        status: available
          ? 'Claude account sign-in'
          : off
            ? 'Disconnected in Sorolla'
            : outdated
              ? 'CLI missing'
              : 'Sign-in required',
        profiles: [{ id: '', name: 'Default' }],
        activeProfile: '',
      }
      const profiles = state.selected.profiles.map((item) => {
        const available = state.connected.includes(item.id)
        const email = item.id ? 'ana@studio.example' : 'ana@example.test'
        return { ...item, available, identity: available ? email : undefined }
      })
      const current = profiles.find((item) => item.id === state.selected.activeProfile)
      all.Gemini = {
        ...state.selected,
        profiles,
        available: current.available,
        identity: current.identity,
        installed: state.installed,
        canInstall: true,
        status: !state.installed
          ? 'CLI missing'
          : current.available
            ? 'Google sign-in'
            : 'Sign-in required',
        setup: '',
        models: [],
      }
      all.Vibe = {
        available: false,
        installed: false,
        canInstall: false,
        status: 'CLI missing',
        setup: '',
        models: [],
      }
      for (const name of ['OpenCode', 'Copilot'])
        all[name] = {
          available: false,
          installed: true,
          canInstall: true,
          status: 'Sign-in required',
          setup: '',
          models: [],
        }
      return all
    }
    window.studio.accountProfile = async (name, action, value) => {
      state.log.push([name, action, value].join(' '))
      if (action === 'create') state.selected.profiles.push({ id: 'team', name: value || 'Account 2' })
      state.selected.activeProfile = action === 'create' ? 'team' : value
      return state.selected
    }
    window.studio.onLoginProgress = (cb) => {
      ;(state.progress ||= []).push(cb)
      return () => {}
    }
    window.studio.login = (name) =>
      new Promise((resolve, reject) => {
        state.log.push('login ' + name)
        if (name === 'Gemini') {
          state.installed = true
          return resolve('terminal')
        }
        state.finish = () => {
          Object.assign(state, { outdated: false, signedIn: true, off: false })
          resolve('connected')
        }
        state.fail = reject
        if (state.signedIn) state.finish()
      })
    window.studio.cancelLogin = async () => state.fail(Error('Sign-in canceled.'))
    window.studio.disconnect = async () => {
      state.off = true
    }
    window.studio.installPage = async (name) => {
      state.log.push('install ' + name)
    }
  })
  await click('Settings', page.locator('#sidebar'))
  const settings = page.locator('.preferences-sheet')
  await click('Refresh providers', settings)
  const claude = settings.locator('section[aria-label="Claude"]')
  const connect = claude.getByTitle('Connect Claude', { exact: true })
  await connect.waitFor()
  const addActions = settings.getByRole('button', { name: /^Add account for/ })
  assert.equal(await addActions.count(), 0)
  assert.equal(await settings.locator('.cp-account svg.lucide-plus').count(), 0)
  await shot('connect-before', settings)

  await connect.click()
  await claude.getByRole('status').getByText('Setting up Claude Code', { exact: false }).waitFor()
  await page.evaluate(() => window.connections.progress.forEach((cb) => cb('Claude', 42)))
  await claude.getByRole('status').getByText('42%', { exact: false }).waitFor()
  assert.equal(await addActions.count(), 0)
  await shot('connect-waiting', settings)
  await click('Cancel Claude sign-in', claude)
  await connect.waitFor()
  assert.equal(await claude.getByRole('alert').count(), 0, 'canceling is not an error')

  await connect.click()
  await page.evaluate(() => window.connections.progress.forEach((cb) => cb('Claude', 100)))
  await claude.getByRole('status').getByText('Approve the sign-in', { exact: false }).waitFor()
  await page.evaluate(() => window.connections.finish())
  await settings.locator('section[aria-label="Claude"][data-connection="connected"]').waitFor()
  await claude.getByText('ana@example.test').waitFor()
  await settings.getByText('Ana Lima').waitFor()
  // Connected rows stay quiet and equal in height until someone opens one.
  assert.equal(await addActions.count(), 0)
  const heights = await settings
    .locator('.cp-account')
    .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height))
  assert.equal(new Set(heights).size, 1)
  await click('Manage Claude', claude)
  assert.equal(await addActions.count(), 1)
  const picked = (section) => section.locator('.account-pick[aria-pressed="true"] span')
  const names = (section) => section.locator('.account-pick span').allTextContents()
  assert.equal(await picked(claude).innerText(), 'ana@example.test')
  await shot('connect-connected', settings)

  await click('Disconnect Claude', claude)
  await claude.getByText('You are still signed in to Claude Code itself', { exact: false }).waitFor()
  assert.equal(await claude.getAttribute('data-connection'), 'disconnected')
  assert.equal(await claude.locator('.account-add').count(), 0)
  assert.equal(await claude.getByText('ana@example.test').count(), 0)
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await shot('connect-off-dark', settings)
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
  await click('Connect Claude', claude)
  await settings.locator('section[aria-label="Claude"][data-connection="connected"]').waitFor()

  const google = settings.locator('section[aria-label="Gemini"]')
  await google.getByText('Install & sign in').waitFor()
  await click('Connect Gemini', google)
  await google.getByText('Choose Google in Terminal', { exact: false }).waitFor()
  await page.evaluate(() => {
    window.connections.connected.push('')
    window.dispatchEvent(new Event('focus'))
  })
  await google.locator('.account-summary[aria-expanded="false"]').getByText('ana@example.test').waitFor()
  await click('Manage Gemini', google)
  await google.getByTitle('Disconnect Gemini').waitFor()
  await google.getByRole('button', { name: 'Add account for Antigravity' }).click()
  await google.getByText('Choose Google in Terminal', { exact: false }).waitFor()
  const accounts = google.getByRole('group', { name: 'Antigravity accounts' })
  assert.equal(await google.locator('input').count(), 0)
  assert.equal(await google.locator('.account-add').count(), 0)
  assert.equal(await google.getAttribute('data-connection'), 'disconnected')
  assert.equal(await picked(accounts).innerText(), 'Account 2')
  await page.evaluate(() => window.connections.connected.push('team'))
  await click('Check Gemini sign-in', google)
  await google.getByTitle('Disconnect Gemini').waitFor()
  assert.deepEqual(await names(accounts), ['ana@example.test', 'ana@studio.example'])
  assert.equal(await google.getByRole('switch', { name: /Switch Antigravity accounts/ }).isChecked(), true)
  await shot('connect-add-account', settings)
  await click('Switch to ana@example.test', accounts)
  await google.getByTitle('Disconnect Gemini').waitFor()
  assert.equal(await picked(accounts).innerText(), 'ana@example.test')
  const missing = settings.locator('section[aria-label="Vibe"]')
  await click('Install Vibe', missing)
  await missing.getByText('from the page that opened', { exact: false }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.connections.log), [
    'login Claude',
    'login Claude',
    'login Claude',
    'login Gemini',
    'Gemini create ',
    'login Gemini',
    'Gemini select ',
    'install Vibe',
  ])
  await page.setViewportSize({ width: 940, height: 660 })
  await shot('connect-narrow', settings)
  assert.ok(await settings.evaluate((el) => el.scrollWidth <= el.clientWidth))

  // A canceled or failed second sign-in must leave both a retry and a way back.
  await page.evaluate(() => {
    const { providers } = window.studio
    const profiles = [{ id: '', name: 'Default', identity: 'Ana Lima', available: true }]
    let activeProfile = ''
    window.studio.providers = async (...args) => {
      const all = await providers(...args)
      const current = profiles.find((item) => item.id === activeProfile)
      all.Codex = {
        ...all.Codex,
        profiles,
        activeProfile,
        identity: current.identity,
        available: current.available,
        status: current.available ? 'ChatGPT sign-in' : 'Sign-in required',
      }
      return all
    }
    window.studio.accountProfile = async (name, action, value) => {
      if (action === 'create') profiles.push({ id: 'other', name: 'Account 2', available: false })
      activeProfile = action === 'create' ? 'other' : value
      return { profiles, activeProfile }
    }
    window.studio.login = () =>
      new Promise((_, reject) => {
        window.connections.fail = reject
      })
  })
  const codex = settings.locator('section[aria-label="Codex"]')
  await click('Manage Codex', codex)
  await click('Add Codex account', codex)
  await click('Cancel Codex sign-in', codex)
  await codex.getByTitle('Connect Codex', { exact: true }).waitFor()
  const switcher = codex.getByRole('group', { name: 'Codex accounts' })
  assert.equal(await picked(switcher).innerText(), 'Account 2')
  assert.equal(await codex.getByRole('alert').count(), 0)
  assert.equal(await codex.locator('.account-add').count(), 0)
  await shot('connect-retry', settings)
  await click('Connect Codex', codex)
  await page.evaluate(() => window.connections.fail(Error('Could not sign in.')))
  await codex.getByRole('alert').waitFor()
  await click('Switch to Ana Lima', switcher)
  await codex.getByTitle('Disconnect Codex').waitFor()
  assert.equal(await picked(switcher).innerText(), 'Ana Lima')
  assert.equal(await codex.getByRole('alert').count(), 0)
  assert.equal(await switcher.locator('.account-pick').count(), 2)
})
