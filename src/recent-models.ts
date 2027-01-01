import { type Provider, validModel } from './provider-options'

type Model = { provider: Provider; model: string }
const limit = 6

// Record successful chat use, never search text, drafts or account details.
const key = 'sorolla.recent-models.v1.personal'
export function recentModels(): Model[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(saved)) return []
    return saved
      .slice(0, limit)
      .flatMap((entry) =>
        entry && validModel(entry.provider, entry.model)
          ? [{ provider: entry.provider, model: entry.model }]
          : [],
      )
  } catch {
    return []
  }
}

export function rememberModel(provider: Provider, model: string) {
  if (!validModel(provider, model)) return
  const rest = recentModels().filter((item) => item.provider !== provider || item.model !== model)
  try {
    localStorage.setItem(key, JSON.stringify([{ provider, model }, ...rest].slice(0, limit)))
  } catch {
    // Recency is optional. Storage pressure must never discard a model reply.
  }
}
