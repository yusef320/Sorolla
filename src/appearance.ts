import { useSyncExternalStore } from 'react'

export type Appearance = 'system' | 'light' | 'dark'

const key = 'sorolla.appearance.v1'
const listeners = new Set<() => void>()
let preference: Appearance = 'system'
let system: MediaQueryList | undefined

function renderAppearance() {
  const resolved = preference === 'system' ? (system?.matches ? 'dark' : 'light') : preference
  document.documentElement.dataset.theme = resolved
}

export function initAppearance() {
  if (system) return
  system = window.matchMedia('(prefers-color-scheme: dark)')
  system.addEventListener('change', renderAppearance)
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'dark' || saved === 'light') preference = saved
  } catch {
    // Follow macOS when local storage is unavailable.
  }
  renderAppearance()
}

export function setAppearance(value: Appearance) {
  preference = value
  renderAppearance()
  try {
    localStorage.setItem(key, value)
  } catch {
    window.dispatchEvent(
      new CustomEvent('notice', { detail: 'This appearance will only last until you quit Sorolla.' }),
    )
  }
  listeners.forEach((update) => update())
}

function subscribe(update: () => void) {
  listeners.add(update)
  return () => listeners.delete(update)
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => preference)
}
