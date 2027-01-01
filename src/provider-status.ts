import { useEffect, useSyncExternalStore } from 'react'
import { providerNames, type Provider } from './provider-options'

type Status = Awaited<ReturnType<typeof window.studio.providers>>
// One renderer-session snapshot for the composer, Settings and AI limits.
// Never persist account metadata, submitted credentials, or raw IPC errors.
type Snapshot = { info: Status; pending: boolean; error: string }
let snapshot: Snapshot = { info: {}, pending: false, error: '' }
const listeners = new Set<() => void>()
let expires = 0,
  detailsUntil = 0,
  sequence = 0
let request: { details: boolean; task: Promise<void> } | undefined
let signingIn: { provider: Provider; until: number } | undefined

function subscribe(update: () => void) {
  listeners.add(update)
  return () => {
    listeners.delete(update)
  }
}
function publish(next: Snapshot) {
  snapshot = next
  listeners.forEach((update) => update())
}
function publicStatus(input: Status) {
  const info: Status = {}
  for (const name of providerNames) {
    const route = input[name]
    if (!route || typeof route.available !== 'boolean') continue
    // Copy only the display fields, even if a future adapter adds private data.
    info[name] = {
      available: route.available,
      status: route.status || '',
      setup: route.setup || '',
      models: [...(route.models || [])],
      canLogin: route.canLogin,
      installed: route.installed,
      canInstall: route.canInstall,
      outdated: route.outdated,
      disconnected: route.disconnected,
      identity: route.identity,
      activeProfile: route.activeProfile,
      autoSwitch: route.autoSwitch,
      profiles: route.profiles?.map(({ id, name, identity, available }) => ({
        id,
        name,
        identity,
        available,
      })),
      keySource:
        route.keySource === 'saved' || route.keySource === 'environment' ? route.keySource : undefined,
      quota: route.quota?.map(({ label, remaining, resetAt }) => ({ label, remaining, resetAt })),
    }
  }
  return info
}
function receive(event: Event) {
  const input = (event as CustomEvent<Status>).detail
  if (!input || typeof input !== 'object') return
  const summary = 'summaryOnly' in event && event.summaryOnly
  const info = publicStatus(input)
  const now = Date.now()
  let validUntil = now + 120_000
  for (const route of Object.values(info)) {
    for (const quota of route.quota ?? [])
      if (quota.resetAt && quota.resetAt > now) validUntil = Math.min(validUntil, quota.resetAt)
  }
  if (signingIn && info[signingIn.provider]?.available) signingIn = undefined
  expires = now + 120_000
  detailsUntil = summary ? 0 : validUntil
  // A full external snapshot also supersedes any older, outstanding summary.
  if (!summary || !request?.details) {
    sequence++
    request = undefined
  }
  publish({ info, pending: !!request, error: '' })
}

function check(details: boolean, force = false) {
  if (!force) {
    if (request && (!details || request.details)) return request.task
    if (Date.now() < (details ? detailsUntil : expires)) return Promise.resolve()
  }
  const id = ++sequence
  const task = Promise.resolve()
    .then(() => window.studio.providers(details))
    .then((detail) => {
      if (id !== sequence) return
      if (!detail || typeof detail !== 'object') throw new Error('Missing provider status')
      window.dispatchEvent(
        Object.assign(new CustomEvent('provider-info', { detail: publicStatus(detail) }), {
          summaryOnly: !details,
        }),
      )
    })
    .catch(() => {
      if (id !== sequence) return
      request = undefined
      const cached = Object.keys(snapshot.info).length > 0
      publish({
        info: snapshot.info,
        pending: false,
        error: cached
          ? 'Couldn’t refresh connections. Showing the last results.'
          : 'Couldn’t check connections. Try refreshing.',
      })
    })
  request = { details, task }
  publish({ info: snapshot.info, pending: true, error: '' })
  return task
}

// Drop the previous account's models and limits immediately, including for
// queued turns. The new account is unavailable until a fresh check succeeds.
export function profileChanged(
  name: Provider,
  profile: Awaited<ReturnType<typeof window.studio.accountProfile>>,
) {
  const previous = snapshot.info[name]
  if (!previous) return
  if (signingIn?.provider === name) signingIn = undefined
  const route = {
    ...profile,
    available: false,
    models: [],
    status: 'Sign-in required',
    setup: '',
    canInstall: previous.canInstall,
    installed: previous.installed,
    outdated: previous.outdated,
  }
  window.dispatchEvent(new CustomEvent('provider-info', { detail: { ...snapshot.info, [name]: route } }))
  expires = detailsUntil = 0
}

// Terminal sign-in is asynchronous. Refresh when returning to the app only
// after an explicit login, even if the original Settings sheet was closed.
export function watchSignIn(provider: Provider) {
  const login = { provider, until: Date.now() + 600_000 }
  signingIn = login
  return () => {
    if (signingIn === login) signingIn = undefined
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('provider-info', receive)
  window.studio?.onAccountSwitch?.((name, profile) => {
    profileChanged(name, profile)
    void check(true, true)
  })
  window.addEventListener('focus', () => {
    if (!signingIn) return
    if (signingIn.until < Date.now()) signingIn = undefined
    else void check(true, true)
  })
}

// Reads what has already been fetched. It never asks a provider.
export const useKnownProviders = () => useSyncExternalStore(subscribe, () => snapshot).info
export const knownProvider = (name: Provider) => snapshot.info[name]
export const codexProfile = () => snapshot.info.Codex?.activeProfile ?? ''

export function useProviderInfo(details = false) {
  const state = useSyncExternalStore(subscribe, () => snapshot)
  useEffect(() => {
    void check(details)
  }, [details])
  return { ...state, refresh: () => check(details, true) }
}
