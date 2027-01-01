import { constants, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function mediaFile(root: string, id: string) {
  if (typeof id !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(id))
    throw Error('Invalid media identifier.')
  return join(root, 'Media', id + '.asset')
}
export function readMediaFile(root: string, id: string) {
  const path = mediaFile(root, id)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.size > 80 * 1024 * 1024 + 128)
    throw Error('This media file is missing or unreadable on this Mac.')
  return readFileSync(path, { encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW })
}

export function hydrate(root: string, content: string, parsed?: unknown) {
  // Responsive CSS contains @media(...) throughout many boards. Only an
  // actual JSON pointer warrants walking the library and re-encoding it.
  if (!/"@media\([a-f\d-]{36}\)"/.test(content)) return content
  const state = parsed ?? JSON.parse(content)
  const media = new Map<string, string>()
  function visit(value: unknown) {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      for (const item of value) visit(item)
      return
    }
    for (const [key, child] of Object.entries(value)) {
      if (key === 'assets' && Array.isArray(child)) {
        for (const a of child) {
          if (a?.generated && a.id === 'media-' + a.generated && a.data === '@media(' + a.generated + ')') {
            try {
              a.data = media.get(a.generated) ?? readMediaFile(root, a.generated)
              media.set(a.generated, a.data)
            } catch {
              /* Keep the pointer intact for file recovery. */
            }
          }
        }
      }
      visit(child)
    }
  }
  visit(state)
  return media.size ? JSON.stringify(state) : content
}
