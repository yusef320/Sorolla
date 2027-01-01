import { imageModels, type ImageModel } from './media-types'
import { useSyncExternalStore } from 'react'
import {
  isMetered,
  requiresModelChoice,
  validModel,
  type Provider,
  type TurnOptions,
} from './provider-options'

export type Favorite = {
  id: string
  name: string
  provider: Provider
  model: string
  options?: TurnOptions
}

export const instructionLimit = 1500

export interface Preferences {
  automaticImages: boolean
  imageModel: ImageModel
  defaultProvider: 'Codex' | 'Claude' | 'Gemini' | ''
  favorites: Favorite[]
  defaultFavorite: string
  customInstructions: string
  includeHistory: boolean
  relatedChats: boolean
  commandEnter: boolean
  projectFile: boolean
  automaticComments: boolean
  activity: boolean
  sidebarWidth?: number
  chatWidth: number
  chatFont: number
  guides: boolean
  grid: boolean
  snap: number
  showPins: boolean
  sidebar: boolean
  chatOpen: boolean
}

export const preferenceDefaults: Readonly<Preferences> = Object.freeze({
  automaticImages: true,
  imageModel: 'codex',
  defaultProvider: '',
  favorites: [],
  defaultFavorite: '',
  customInstructions: '',
  includeHistory: true,
  relatedChats: true,
  commandEnter: false,
  projectFile: false,
  automaticComments: true,
  activity: false,
  chatWidth: 350,
  chatFont: 14,
  guides: true,
  grid: false,
  snap: 1,
  showPins: true,
  sidebar: true,
  chatOpen: true,
})

const key = 'sorolla.preferences.v1'
const listeners = new Set<() => void>()

function readFavorites(value: unknown): Favorite[] {
  const result: Favorite[] = []
  const ids = new Set<string>()
  if (!Array.isArray(value)) return result
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const { id, name, model, provider, options } = entry
    if (
      typeof id !== 'string' ||
      !/^[\w-]{1,64}$/.test(id) ||
      ids.has(id) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 48 ||
      !validModel(provider, model)
    )
      continue
    // Keep an old effort level visible for repair if the CLI's capabilities change.
    // Unknown fields, including any client-specific credentials, never persist.
    const item: Favorite = { id, name: name.trim(), provider, model }
    if (options !== undefined) {
      if (!options || typeof options !== 'object' || Array.isArray(options)) continue
      const { effort, fast } = options
      if (effort !== undefined && (typeof effort !== 'string' || !/^[a-z]{0,16}$/.test(effort))) continue
      if (fast !== undefined && typeof fast !== 'boolean') continue
      item.options = Object.freeze({
        ...(effort !== undefined && { effort }),
        ...(fast !== undefined && { fast }),
      })
    }
    ids.add(id)
    result.push(Object.freeze(item))
  }
  return result
}

// Explicitly whitelist every persisted field. Account details and key material
// live outside this store, and a metered provider is never a startup default.
function validate(input: Partial<Preferences>): Preferences {
  const clean = { ...preferenceDefaults }
  if (typeof input.customInstructions === 'string') {
    clean.customInstructions = input.customInstructions.slice(0, instructionLimit)
  }
  if (typeof input.imageModel === 'string' && Object.hasOwn(imageModels, input.imageModel))
    clean.imageModel = input.imageModel
  clean.favorites = readFavorites(input.favorites)
  const selected = clean.favorites.find((f) => f.id === input.defaultFavorite)
  if (selected && !isMetered(selected.provider) && !requiresModelChoice(selected.provider, selected.model))
    clean.defaultFavorite = selected.id
  for (const k of [
    'includeHistory',
    'relatedChats',
    'commandEnter',
    'projectFile',
    'automaticComments',
    'automaticImages',
    'activity',
    'guides',
    'grid',
    'showPins',
    'sidebar',
    'chatOpen',
  ] as const) {
    if (typeof input[k] === 'boolean') clean[k] = input[k]
  }
  if (
    input.defaultProvider === 'Codex' ||
    input.defaultProvider === 'Claude' ||
    input.defaultProvider === 'Gemini'
  ) {
    clean.defaultProvider = input.defaultProvider
  }
  if (input.snap != null && [1, 4, 8, 16].includes(input.snap)) clean.snap = input.snap
  for (const [k, min, max] of [
    ['sidebarWidth', 220, 360],
    ['chatWidth', 300, 520],
    ['chatFont', 12, 20],
  ] as const) {
    const n = input[k]
    if (typeof n === 'number' && Number.isFinite(n)) clean[k] = Math.max(min, Math.min(max, Math.round(n)))
  }
  return Object.freeze(clean)
}

function load() {
  try {
    return validate(JSON.parse(localStorage.getItem(key) || '{}'))
  } catch {
    return preferenceDefaults
  }
}
let current = load()
export function preferences() {
  return current
}

export function setPreferences(patch: Partial<Preferences>) {
  current = validate({ ...current, ...patch })
  try {
    localStorage.setItem(key, JSON.stringify(current))
  } catch {
    // Keep the new settings active for this session, even on a full disk.
    if (typeof window !== 'undefined')
      window.dispatchEvent(
        new CustomEvent('notice', { detail: 'These settings will only last until you quit Sorolla.' }),
      )
  }
  listeners.forEach((f) => f())
}

function subscribe(update: () => void) {
  listeners.add(update)
  return () => listeners.delete(update)
}

export function usePreferences() {
  return useSyncExternalStore(subscribe, preferences)
}
