import { preferences, setPreferences, type Favorite } from './preferences'
import { isMetered, optionIssue, requiresModelChoice, validModel, type Provider } from './provider-options'

export type { Favorite } from './preferences'
type Selection = Pick<Favorite, 'provider' | 'model' | 'options'>
type Status = { available: boolean; status: string; models: string[] }

// History is shared across chats, including providers that may have signed out.
export function connectedRecents(
  recent: Selection[],
  catalog: Map<Provider, string[]>,
  current: Selection,
  favorites: Favorite[],
) {
  const key = (item: Selection) => item.provider + '/' + item.model
  const seen = new Set([current, ...favorites].map(key))
  const items: Selection[] = []
  for (const item of recent) {
    if (!catalog.get(item.provider)?.includes(item.model) || seen.has(key(item))) continue
    seen.add(key(item))
    items.push(item)
  }
  return items
}

export function quickFavorite(item: Selection, label: string) {
  const saved = preferences().favorites
  const same = saved.find((f) => matchesFavorite(f, item))
  if (same) return same
  const base = label.trim().slice(0, 40)
  const used = new Set(saved.map((f) => f.name.toLowerCase()))
  let name = base
  for (let n = 2; used.has(name.toLowerCase()); n++) name = base + ' ' + n
  return saveFavorite({ provider: item.provider, model: item.model, options: item.options, name })
}

export function searchTokens(value: string) {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/(\d)[.-](?=\d)/g, '$1')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}
export function matchesSearch(text: string, tokens: string[]) {
  if (!tokens.length) return true
  const source = searchTokens(text).join('')
  return tokens.every((token) => source.includes(token))
}

// Only correct unambiguous words in a failed search. Version numbers, short
// IDs and provider routes must stay exact. Candidates come from the catalog.
function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const old = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + Number(a[i - 1] !== b[j - 1]))
      previous = old
    }
  }
  return row[b.length]
}
export function closestSearch(tokens: string[], catalog: string[]) {
  const words = new Set(catalog.flatMap(searchTokens))
  const corrected = tokens
    .filter((token) => token !== 'on' && token !== 'via')
    .map((token) => {
      if (words.has(token) || !/^[a-z]{4,24}$/.test(token)) return token
      // Dictation can abbreviate Fable. Only suggest a connected family.
      if (token === 'fibo' && words.has('fable')) return 'fable'
      let best = token.length < 5 ? 1 : 2
      let match = ''
      for (const word of words) {
        if (Math.abs(word.length - token.length) > best || !/^[a-z]{4,24}$/.test(word)) continue
        const score = distance(token, word)
        if (score > best) continue
        match = score === best && match ? token : word
        best = score
      }
      return match || token
    })
  return corrected.join(' ') !== tokens.join(' ') ? corrected : []
}

export function favoriteIssue(f: Selection, status?: Status): string | undefined {
  if (!f.model) return 'Choose a specific model to save.'
  if (!validModel(f.provider, f.model)) return 'Choose a valid model ID for this provider.'
  const issue = optionIssue(f.provider, f.model, f.options)
  if (issue) return issue
  if (status && !status.available) return status.status || 'Sign-in required'
  if (
    ['Copilot', 'OpenCode', 'Vibe'].includes(f.provider) &&
    status?.models.length &&
    !status.models.includes(f.model)
  )
    return 'This model is unavailable for this account.'
  if (f.provider === 'Gemini' && status?.models.length && !status.models.includes(f.model))
    return 'This model is unavailable on your Google account.'
}

export function matchesFavorite(f: Selection, selection: Selection) {
  return (
    f.provider === selection.provider &&
    f.model === selection.model &&
    (f.options?.effort || '') === (selection.options?.effort || '') &&
    !!f.options?.fast === !!selection.options?.fast
  )
}

export function defaultFavorite() {
  const { favorites, defaultFavorite } = preferences()
  return favorites.find((f) => f.id === defaultFavorite && !requiresModelChoice(f.provider, f.model))
}

export function setDefaultFavorite(id: string) {
  if (id) {
    const item = preferences().favorites.find((f) => f.id === id)
    if (!item) throw Error('This favorite no longer exists.')
    if (isMetered(item.provider) || requiresModelChoice(item.provider, item.model))
      throw Error('This model requires an explicit choice in each chat.')
    const issue = favoriteIssue(item)
    if (issue) throw Error(issue)
  }
  setPreferences({ defaultFavorite: id })
}

export function saveFavorite(input: Omit<Favorite, 'id'> & { id?: string }): Favorite {
  const { favorites } = preferences()
  const name = input.name.trim()
  const model = input.model.trim()
  if (!name || name.length > 48) throw Error('Enter a favorite name of up to 48 characters.')
  if (favorites.some((f) => f.id !== input.id && f.name.toLowerCase() === name.toLowerCase()))
    throw Error('A favorite already uses this name.')
  if (input.id && !favorites.some((f) => f.id === input.id)) throw Error('This favorite no longer exists.')
  const issue = favoriteIssue({ provider: input.provider, model, options: input.options })
  if (issue) throw Error(issue)
  const item: Favorite = { id: input.id || crypto.randomUUID(), name, provider: input.provider, model }
  if (input.options) item.options = { ...input.options }
  setPreferences({
    favorites: input.id ? favorites.map((f) => (f.id === input.id ? item : f)) : [...favorites, item],
  })
  return item
}

export function removeFavorite(id: string) {
  setPreferences({ favorites: preferences().favorites.filter((f) => f.id !== id) })
}
