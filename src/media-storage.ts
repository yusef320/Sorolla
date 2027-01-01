import type { State, Workspace, Design, Asset } from './model'

// Only write a pointer for IDs the desktop media reader can resolve.
const uuidPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/

// The actual file is written atomically by the main process before the queue
// marks it ready. Keep edits, drafts and version history cheap to persist.
export function mediaReplacer(this: unknown, key: string, value: unknown) {
  if (
    key === 'data' &&
    typeof value === 'string' &&
    value.startsWith('data:') &&
    this &&
    typeof this === 'object' &&
    'generated' in this &&
    typeof this.generated === 'string' &&
    'id' in this &&
    this.id === 'media-' + this.generated &&
    uuidPattern.test(this.generated)
  )
    return '@media(' + this.generated + ')'
  return value
}

// Most edits touch one frame or one chat. Encode large immutable leaves
// once, then assemble the same ordered JSON for the atomic library write.
// Only keep fragments from the most recent save, even across fifty undo
// steps. Mutable startup/migration data always goes through JSON.stringify.
let previous = new WeakMap<object, string>()
export function serializeState(state: State): string {
  const next = new WeakMap<object, string>()
  let budget = 24 * 1024 * 1024
  function leaf(value: object) {
    let encoded = previous.get(value)
    if (encoded === undefined) {
      if (budget < 512 || !Object.isFrozen(value)) return JSON.stringify(value)
      // Freezing a frame or chat leaves its nested pins or messages mutable.
      // Check descendants during encoding, once per new cache candidate.
      let immutable = true
      encoded = JSON.stringify(value, (_, child) => {
        if (child && typeof child === 'object' && !Object.isFrozen(child)) immutable = false
        return child
      })
      if (!immutable) return encoded
    }
    if (encoded.length >= 512 && encoded.length <= budget) {
      next.set(value, encoded)
      budget -= encoded.length
    }
    return encoded
  }

  // Walk only the known containers. Preserve optional and future fields
  // with the native encoder, including escaping, nulls and key order.
  function record<T extends object>(obj: T, fields: Partial<Record<keyof T, () => string>>) {
    let json = '{'
    for (const key of Object.keys(obj) as (keyof T & string)[]) {
      const field = Object.hasOwn(fields, key) ? fields[key] : undefined
      const text = field && obj[key] != null ? field() : JSON.stringify(obj[key])
      if (text !== undefined) json += (json.length > 1 ? ',' : '') + JSON.stringify(key) + ':' + text
    }
    return json + '}'
  }
  function list<T>(values: T[], encode: (item: T) => string) {
    let json = '['
    for (const value of values)
      json += (json.length > 1 ? ',' : '') + (value == null ? 'null' : encode(value))
    return json + ']'
  }
  function asset(a: Asset) {
    const data = mediaReplacer.call(a, 'data', a.data)
    return data === a.data ? leaf(a) : JSON.stringify({ ...a, data })
  }
  function design(d: Design) {
    return record(d, { frames: () => list(d.frames, leaf) })
  }
  function workspace(w: Workspace) {
    const { data, versions } = w
    return record(w, {
      data: () =>
        record(data, {
          designs: () => list(data.designs, design),
          assets: () => list(data.assets, asset),
        }),
      chats: () => list(w.chats, leaf),
      versions: versions && (() => record(versions, { items: () => list(versions.items, leaf) })),
    })
  }
  const json = record(state, {
    projects: () =>
      list(state.projects, (p) =>
        record(p, {
          workspaces: () => list(p.workspaces, workspace),
        }),
      ),
  })
  previous = next
  return json
}
