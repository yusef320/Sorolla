import { getElement, normalize, parse, photos, uid } from './html'
import type { Board, DesignState, Workspace } from './model'

// Stored beside the editable design state, never in the undo stack or exports.
// Split long data URLs into references so typing near an image or embedded font
// doesn't duplicate its bytes in every revision.
type Part = string | { media: string }
export type VersionSource = 'edit' | 'apply' | 'undo' | 'redo' | 'restore' | 'manual'
export type Version = Pick<Board, 'name' | 'device' | 'deviceLayout' | 'x' | 'y' | 'w' | 'h' | 'dc'> & {
  id: string
  design: string
  frame: string
  number: number
  time: number
  source: VersionSource
  label?: string
  html: string | Part[]
  typing?: { cursor: number; last: number }
}
export type VersionLog = { items: Version[]; media: Record<string, string> }
const perFrame = 32
const total = 240
const budget = 12 * 1024 * 1024
// Saved versions are immutable. Measuring up to 12 MB again on every nudge
// and keystroke made long-lived designs progressively slower to edit.
const lengths = new WeakMap<Version, number>()
function length(value: Version) {
  let size = lengths.get(value)
  if (size === undefined) lengths.set(value, (size = JSON.stringify(value).length))
  return size
}
const dimensions = (b: Board | Version) => ({
  x: b.x,
  y: b.y,
  w: b.w,
  h: b.h,
  name: b.name,
  device: b.device,
  deviceLayout: b.deviceLayout,
  // The component source a still was drawn from restores with it.
  ...(b.dc && { dc: b.dc }),
})
const sameFrame = (a: Board | Version, b: Board) =>
  a.device === b.device && a.w === b.w && a.h === b.h && a.x === b.x && a.y === b.y && a.name === b.name

export function versionsFor(w: Workspace, design: string, frame: string) {
  return w.versions?.items.filter((v) => v.design === design && v.frame === frame) ?? []
}

function unpack(v: Version, media: VersionLog['media']) {
  if (typeof v.html === 'string') return v.html
  return v.html
    .map((part) => {
      if (typeof part === 'string') return part
      const value = media[part.media]
      if (typeof value !== 'string') throw Error('An embedded asset is missing from this version.')
      return value
    })
    .join('')
}

export function previewVersion(w: Workspace, version: Version): Board {
  return {
    ...dimensions(version),
    id: version.frame,
    html: unpack(version, w.versions?.media ?? {}),
    pins: [],
  }
}

function pack(html: string, media: VersionLog['media'], known: Map<string, string>) {
  const parts: Part[] = []
  let pos = 0
  for (const match of html.matchAll(/data:[\w.+/-]+(?:;[\w=.-]+)*;base64,[\w+/=]{512,}/gi)) {
    const value = match[0]
    let key = known.get(value)
    if (!key) {
      key = uid()
      known.set(value, key)
      media[key] = value
    }
    parts.push(html.slice(pos, match.index), { media: key })
    pos = match.index + value.length
  }
  if (!pos) return html
  parts.push(html.slice(pos))
  return parts
}

// Only adjacent single-character changes within the same text run count as
// typing. A move, a second text layer or an approved proposal starts a version.
function keystroke(before: string, after: string) {
  if (Math.abs(before.length - after.length) !== 1) return
  let i = 0
  while (i < before.length && before[i] === after[i]) i++
  const [long, short] = before.length > after.length ? [before, after] : [after, before]
  if (long[i] === '<' || long[i] === '>' || long.slice(i + 1) !== short.slice(i)) return
  if (short.lastIndexOf('>', i - 1) < short.lastIndexOf('<', i - 1)) return
  return before.length > after.length ? i : i + 1
}

function trim(additions: Version[], retained: Version[], media: VersionLog['media']): VersionLog {
  const count = new Map<string, number>()
  const kept: VersionLog = { items: [], media: {} }
  // Keep the new checkpoints first. Reserve some older slots for versions
  // the user named so a run of small nudges won't erase a milestone.
  const named = new Set<Version>()
  for (const item of retained) {
    if (named.size >= 48) break
    if (!item.label) continue
    const key = item.design + ':' + item.frame
    const n = count.get(key) ?? 0
    if (n >= 8) continue
    named.add(item)
    count.set(key, n + 1)
  }
  count.clear()
  let available = budget - 32
  const accepted = new Set<Version>()
  for (const item of [...additions, ...named, ...retained]) {
    if (accepted.has(item)) continue
    if (accepted.size >= total) break
    const key = item.design + ':' + item.frame
    const n = count.get(key) ?? 0
    if (n >= perFrame) continue
    const refs = new Set<string>()
    if (Array.isArray(item.html))
      for (const p of item.html) if (typeof p !== 'string' && !kept.media[p.media]) refs.add(p.media)
    let size = length(item) + 1
    for (const ref of refs) size += (media[ref]?.length ?? Infinity) + ref.length + 7
    if (size > available) continue
    available -= size
    count.set(key, n + 1)
    accepted.add(item)
    for (const ref of refs) kept.media[ref] = media[ref]
  }
  kept.items = [...additions, ...retained].filter((item) => accepted.has(item))
  return kept
}

function capture(
  w: Workspace,
  changes: { design: string; before: Board; after?: Board }[],
  source: VersionSource,
  label?: string,
) {
  const { items = [], media = {} } = w.versions ?? {}
  const copies = { ...media }
  const known = new Map(Object.entries(media).map(([k, v]) => [v, k]))
  const additions: Version[] = []
  const retained = items.slice()
  const latestIndex = new Map<string, number>()
  for (let i = 0; i < items.length; i++) {
    const key = items[i].design + '\0' + items[i].frame
    if (!latestIndex.has(key)) latestIndex.set(key, i)
  }
  const now = Date.now()
  for (const { design, before, after } of changes) {
    const index = latestIndex.get(design + '\0' + before.id) ?? -1
    const previous = index >= 0 ? items[index] : undefined
    const cursor =
      source === 'edit' && after && sameFrame(before, after)
        ? keystroke(before.html, after.html)
        : undefined
    if (
      cursor !== undefined &&
      previous?.typing &&
      now - previous.typing.last < 950 &&
      now - previous.time < 10000 &&
      Math.abs(cursor - previous.typing.cursor) <= 1
    ) {
      retained[index] = { ...previous, typing: { cursor, last: now } }
      continue
    }
    if (
      source !== 'manual' &&
      previous &&
      sameFrame(previous, before) &&
      unpack(previous, media) === before.html
    )
      continue
    additions.push({
      ...dimensions(before),
      id: uid(),
      design,
      frame: before.id,
      number: (previous?.number ?? 0) + 1,
      time: now,
      source,
      label,
      html: pack(before.html, copies, known),
      typing: cursor === undefined ? undefined : { cursor, last: now },
    })
  }
  const log = trim(additions, retained, copies)
  const saved = new Set(log.items.map((v) => v.id))
  const omitted = additions.some((v) => !saved.has(v.id))
  return { log, omitted }
}

export function recordChanges(w: Workspace, next: DesignState, source: VersionSource) {
  const changes = []
  const oldDesigns = new Map(w.data.designs.map((item) => [item.id, item]))
  for (const d of next.designs) {
    const old = oldDesigns.get(d.id)
    if (!old || old === d) continue
    const oldFrames = new Map(old.frames.map((item) => [item.id, item]))
    for (const frame of d.frames) {
      const before = oldFrames.get(frame.id)
      if (!before || before === frame || (sameFrame(before, frame) && before.html === frame.html)) continue
      changes.push({ design: d.id, before, after: frame })
    }
  }
  return changes.length ? capture(w, changes, source) : undefined
}

export function namedVersion(w: Workspace, design: string, b: Board, name: string) {
  const label = name.trim().slice(0, 80)
  if (!label) throw Error('Name this version first.')
  const { log, omitted } = capture(w, [{ design, before: b }], 'manual', label)
  if (omitted) throw Error('This frame is too large to keep in version history. Export a copy instead.')
  return log
}

// Restoring a layer swaps only its subtree. Keep the current parent, other
// layers, frame metadata, all comments and the rest of the design intact.
export function restoredFrame(frame: Board, saved: Board, element?: string): Board {
  if (frame.id !== saved.id) throw Error('This version belongs to a different frame.')
  if (!element) return { ...frame, ...dimensions(saved), html: normalize(saved.html) }
  const doc = parse(frame.html)
  const current = getElement(doc, element)
  const previous = getElement(parse(saved.html), element)
  if (!current || !previous || current === doc.body || previous.tagName === 'BODY')
    throw Error('This element isn’t present in both versions.')
  const locked = '[data-s-locked="true"]'
  if (current.closest(locked) || current.querySelector(locked))
    throw Error('Unlock this layer before restoring it.')
  for (const node of previous.querySelectorAll('[data-s]')) {
    const existing = getElement(doc, node.getAttribute('data-s')!)
    if (existing && !current.contains(existing))
      throw Error('A child of this element moved to another layer. Restore the whole frame to include it.')
  }
  current.replaceWith(previous)
  return { ...frame, html: normalize(doc.documentElement.outerHTML) }
}

export function ensureAssets(data: DesignState, b: Board) {
  for (const [, id] of b.html.matchAll(/@asset\(([\w-]+)\)/g)) {
    if (!Object.hasOwn(photos, id) && !data.assets.some((a) => a.id === id))
      throw Error('A reference image used by this version is no longer available.')
  }
}
