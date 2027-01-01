import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { isApi, providerNames, type Api, type Provider } from '../src/provider-options'

type Profile = { id: string; name: string }
type ProfileInfo = { profiles: Profile[]; activeProfile: string; autoSwitch?: boolean }
type Supported = Exclude<Provider, Api>
const subscriptions = providerNames.filter((name) => !isApi(name)) as string[]
const supported = (name: string): name is Supported => subscriptions.includes(name)
const defaults = (): ProfileInfo => ({ profiles: [{ id: '', name: 'Default' }], activeProfile: '' })
const validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const invalid = 'Could not verify the account profile. Check the Sorolla Accounts folder.'
let root: string | undefined

// Only main supplies this directory. Provider and profile IDs below are never
// taken directly from a renderer path or a user-entered display name.
export function setProfileRoot(path: string) {
  if (typeof path !== 'string' || !isAbsolute(path)) throw Error('Choose an absolute account directory.')
  root = resolve(path)
}

function directory(path: string, create: boolean) {
  if (create) mkdirSync(path, { recursive: true, mode: 0o700 })
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw Error(invalid)
  return !!stat
}

function profileName(raw: string) {
  if (typeof raw !== 'string' || /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(raw))
    throw Error('Enter a single-line profile name.')
  const name = raw.trim().normalize('NFC')
  if (!name || name.length > 48) throw Error('Enter a profile name of up to 48 characters.')
  return name
}

// Only the app's own index is read. CLI homes, including platform credential
// stores scoped to those homes, are managed exclusively by their own CLIs.
// A corrupt index must never silently switch a request to the Default account.
export function profileInfo(name: string): ProfileInfo {
  const info = defaults()
  if (!supported(name)) return { profiles: [], activeProfile: '' }
  if (!root || !directory(root, false) || !directory(join(root, name), false)) return info
  const path = join(root, name, 'profiles.json')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return info
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1048576) throw Error(invalid)
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    if (!Array.isArray(saved.profiles)) throw Error(invalid)
    const ids = new Set([''])
    const labels = new Set(['default'])
    for (const entry of saved.profiles) {
      const id = entry.id
      const label = profileName(entry.name)
      if (typeof id !== 'string' || !validId.test(id) || ids.has(id) || labels.has(label.toLowerCase()))
        throw Error(invalid)
      ids.add(id)
      labels.add(label.toLowerCase())
      info.profiles.push({ id, name: label })
    }
    if (!ids.has(saved.activeProfile)) throw Error(invalid)
    info.activeProfile = saved.activeProfile
    if (saved.autoSwitch !== undefined) {
      if (typeof saved.autoSwitch !== 'boolean') throw Error(invalid)
      info.autoSwitch = saved.autoSwitch
    }
    return info
  } catch {
    throw Error(invalid)
  }
}

// A probe or request can span several subprocesses. Pin their shared profile
// even if Settings changes the selection while a subprocess is finishing.
const current = new AsyncLocalStorage<{ name: string; profile: ProfileInfo }>()
export function withProfile<T>(name: string, work: (profile: ProfileInfo) => T): T {
  const active = current.getStore()
  if (active?.name === name) return work(active.profile)
  const profile = profileInfo(name)
  return current.run({ name, profile }, () => work(profile))
}

export function selectedProfile(name: string) {
  const active = current.getStore()
  return active?.name === name ? active.profile : profileInfo(name)
}

// Probe and use an alternative in its own async scope. A failed attempt must
// never change the selected account or the environment of a concurrent turn.
export function withAlternative<T>(name: string, id: string, work: () => T): T {
  const profile = selectedProfile(name)
  if (!profile.profiles.some((p) => p.id === id)) throw Error(invalid)
  return current.run({ name, profile: { ...profile, activeProfile: id } }, work)
}

type Connection = { available: boolean; identity?: string }

// Only accept a single address from a provider's account field. Diagnostics,
// credential-shaped values and control characters must stay out of the UI.
export function accountEmail(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 254 || /^(?:sk-|gh[pousr]_|github_pat_)/i.test(value))
    return
  if (/^[\p{L}\p{M}\d_+.'%-]{1,64}@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+$/u.test(value)) return value
}

// Keep display identities in the status response only. Never switch the saved
// selection or share an inactive profile's environment with another request.
export async function describeProfiles(
  name: string,
  active: Connection,
  inspect?: (signal: AbortSignal) => Promise<Connection>,
) {
  const profile = selectedProfile(name)
  const rows: (Profile & Partial<Connection>)[] = profile.profiles.map((item) => ({ ...item }))
  const pending = rows.values()
  const signal = AbortSignal.timeout(6000)
  async function check() {
    for (const row of pending) {
      let info: Connection | undefined
      if (row.id === profile.activeProfile) info = active
      else {
        if (signal.aborted) continue
        try {
          info = await withAlternative(name, row.id, () => {
            if (isDisconnected(name)) return { available: false }
            if (!inspect) return
            profileEnv(name)
            return inspect(signal)
          })
          if (!info) continue
        } catch {
          // A missing folder or failed status check must not hide other accounts.
          continue
        }
      }
      row.available = info.available
      if (info.available && info.identity) row.identity = info.identity
    }
  }
  // Bound concurrent CLI launches, even for an unusually large profile list.
  await Promise.all([check(), check()])
  return rows
}

export function profileEnv(name: string): Record<string, string> {
  if (!root || !supported(name)) return {}
  const { activeProfile } = selectedProfile(name)
  if (!activeProfile) return {}
  const path = join(root, name, activeProfile)
  if (!directory(path, false))
    throw Error('This profile folder is missing. Choose another profile in Settings.')
  switch (name) {
    case 'Codex':
      return { CODEX_HOME: path }
    case 'Claude':
      return { CLAUDE_CONFIG_DIR: path }
    case 'Gemini':
      // HOME alone can still use the machine-wide Antigravity Keychain item.
      if (directory(join(path, '.gemini'), false))
        directory(join(path, '.gemini', 'antigravity-cli'), false)
      return { HOME: path, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1' }
    case 'OpenCode':
      if (directory(join(path, 'data'), false)) directory(join(path, 'data', 'opencode'), false)
      return { HOME: path, XDG_DATA_HOME: join(path, 'data') }
    case 'Copilot':
      directory(join(path, '.copilot'), false)
      return { HOME: path, COPILOT_HOME: join(path, '.copilot') }
    case 'Vibe':
      // Vibe's OIDC store and API keyring are independent. Never fall
      // through to the Mac sign-in when a named account is signed out.
      directory(join(path, '.vibe'), false)
      return {
        HOME: path,
        VIBE_HOME: join(path, '.vibe'),
        VIBE_TOKEN_STORE: 'file',
        VIBE_TEST_DISABLE_KEYRING: '1',
        VIBE_EXPERIMENTAL_SHARED_APP_SERVER: 'false',
      }
  }
}

export function accountProfile(
  name: string,
  action: 'create' | 'select' | 'remove' | 'auto-switch',
  value: string,
): void {
  if (!supported(name)) throw Error('Choose a CLI provider to add or switch accounts.')
  if (action === 'remove')
    throw Error('Removing profiles is unavailable. Switch profiles to keep your sign-ins intact.')
  if (action !== 'create' && action !== 'select' && action !== 'auto-switch')
    throw Error('Choose an account profile action.')
  if (!root) throw Error('The account directory is unavailable.')
  const info = profileInfo(name)
  if (action === 'auto-switch') {
    if (!['Claude', 'Codex', 'Gemini'].includes(name) || !['on', 'off'].includes(value))
      throw Error('Choose a subscription provider and a switching preference.')
    info.autoSwitch = value === 'on'
  } else if (action === 'create') {
    const taken = new Set(info.profiles.map((p) => p.name.toLowerCase()))
    // Older indexes may already contain a user-chosen label such as Account 2.
    let number = info.profiles.length + 1
    while (taken.has('account ' + number)) number++
    const label = value === '' ? 'Account ' + number : profileName(value)
    if (label.toLowerCase() === 'mac sign-in' || taken.has(label.toLowerCase()))
      throw Error('A profile already uses this name.')
    const id = randomUUID()
    info.profiles.push({ id, name: label })
    info.activeProfile = id
  } else {
    if (!info.profiles.some((p) => p.id === value)) throw Error('Choose an existing account profile.')
    info.activeProfile = value
  }
  const base = join(root, name)
  if (action === 'select' && value && !directory(join(base, value), false))
    throw Error('This profile folder is missing. Choose another profile in Settings.')
  const contents = JSON.stringify({ ...info, profiles: info.profiles.slice(1) })
  if (Buffer.byteLength(contents) > 1048576) throw Error('The profile list is full.')
  try {
    directory(root, true)
    directory(base, true)
    if (action === 'create') mkdirSync(join(base, info.activeProfile), { mode: 0o700 })
    const temp = join(base, randomUUID() + '.tmp')
    writeFileSync(temp, contents, { mode: 0o600, flag: 'wx', flush: true })
    renameSync(temp, join(base, 'profiles.json'))
  } catch {
    throw Error(
      'Could not save your profile. Check disk space and permissions in the Sorolla Accounts folder.',
    )
  }
}

// Disconnecting only stops Sorolla from using an account. Signing out through
// the CLI would also sign the person out of Terminal and every other app.
const connections = () => join(root!, 'disconnected.json')

function disconnectedNames(): string[] {
  if (!root || !directory(root, false)) return []
  const stat = lstatSync(connections(), { throwIfNoEntry: false })
  if (!stat) return []
  try {
    if (!stat.isFile() || stat.size > 1048576) throw Error(invalid)
    const saved = JSON.parse(readFileSync(connections(), 'utf8'))
    if (!Array.isArray(saved) || !saved.every((item) => typeof item === 'string')) throw Error(invalid)
    return saved
  } catch {
    // An unreadable choice must not send a request the person turned off.
    return subscriptions
  }
}
export function isDisconnected(name: string) {
  const names = disconnectedNames()
  return names.includes(name) || names.includes(name + '/' + selectedProfile(name).activeProfile)
}

export function setConnected(name: string, connected: boolean) {
  if (!subscriptions.includes(name)) throw Error('Choose a subscription provider.')
  if (!root) throw Error('The account directory is unavailable.')
  if (isDisconnected(name) !== connected) return
  const { profiles, activeProfile } = selectedProfile(name)
  const id = name + '/' + activeProfile
  const saved = disconnectedNames()
  const names = new Set(saved)
  // Older releases disconnected an entire harness. Reconnecting just one
  // account must leave the other previously disabled accounts untouched.
  if (names.delete(name)) for (const profile of profiles) names.add(name + '/' + profile.id)
  if (connected) names.delete(id)
  else names.add(id)
  directory(root, true)
  const temp = join(root, randomUUID() + '.tmp')
  writeFileSync(temp, JSON.stringify([...names]), { mode: 0o600, flag: 'wx', flush: true })
  renameSync(temp, connections())
}
