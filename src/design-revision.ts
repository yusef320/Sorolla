import { mergeEdits } from './merge-edits'
import { deviceMetrics, devicesAllowed } from './device-metrics'
import { getElement, normalize, parse, photos, uid } from './html'
import { checkNewFrame, inlineImages, validateMarkup } from './markup'
import type { Board, Design, Workspace } from './model'
import { ensureAssets } from './versions'
import { editSource, modelSource, newSource } from './claude-design/chat'

export const revisionRules = `For text changes, even across a whole deck, prefer element edits. For a structural whole-design rewrite, resize, insertion, deletion or reordering in the existing active design, use revision instead of edits or create:
{"answer":"A short description","revision":{"design":"active design ID","frames":[{"id":"retained frame ID"},{"name":"New page","w":1280,"h":720,"html":"<html><body>…</body></html>"},{"id":"changed frame ID","name":"New title","w":1280,"h":720,"html":"<html><body>…</body></html>"}],"remove":["explicitly deleted frame ID"]}}
frames is the complete final order. Include each existing ID exactly once, either in frames or in remove. Only remove a frame when the user requests its removal. Omit remove when empty. Use { "id": "…" } alone to keep a frame intact. Existing IDs must come from the active design. Never invent IDs. New frames omit id and require name and complete html. Optional revision.name renames the design. Omitted properties remain unchanged. Set frame w,h to whole pixels 100–4096. Keep all slides the same size. In non-paged canvases x,y are optional integer frame positions. Do not change device or pins. Rewritten pages must retain data-s anchors and each @inline(n) in its own frame. Keep locked or partial frames unchanged. Never remove commented frames. Use final one-based data-go destinations in new HTML. Existing links in retained pages are renumbered automatically. Use 1–32 frames (one for motion). No revision in creationBrief, videoStudio, measurements.spacingOnly or polish. Never combine with edits, media, timeline or create.`

// Only this module creates the snapshots. Neither snapshot is accepted as
// model input. They are transient and consumed inside the folder transaction.
export type DesignRevision = {
  workspace: string
  design: string
  before: Design
  after: Design
  summary: string[]
}

type FrameRequest = {
  id?: string
  name?: string
  html?: string
  source?: unknown
  path?: unknown
  w?: number
  h?: number
  x?: number
  y?: number
}
type SentFrame = Pick<Board, 'id' | 'w' | 'h' | 'x' | 'y' | 'name' | 'html'> & {
  partial: boolean
  source?: string
}
type SentContext = {
  active: string
  designs: { id: string; kind: string; frames: SentFrame[] }[]
  creationBrief?: unknown
  videoStudio?: boolean
  measurements?: { spacingOnly?: boolean }
  polish?: string
}

function fields(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    throw Error('Unsupported design revision. Ask for changes to the open design only.')
}
function label(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 150 || /[\r\n]/.test(value))
    throw Error('Use a design or frame name of 1–150 characters.')
  return value.trim()
}
function dimension(value: unknown, fallback: number, position = false) {
  if (value === undefined) return fallback
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    (position ? Math.abs(value) > 200000 : value < 100 || value > 4096)
  )
    throw Error('Use whole pixel positions and frame sizes between 100 and 4096 pixels.')
  return value
}
function snapshot(d: Design): Design {
  return { ...d, frames: d.frames.map((f) => ({ ...f, pins: f.pins.map((p) => ({ ...p })) })) }
}
function editable(frame: Board, sent: SentFrame) {
  const same = frame.dc
    ? sent.source === modelSource(frame.dc)
    : sent.html === inlineImages(frame.html).source
  if (sent.partial !== false || !same)
    throw Error('The whole page was not available. Select a layer and ask for a smaller change.')
  if (parse(frame.html).querySelector('[data-s-locked="true"]'))
    throw Error('Unlock the layers on this page or request a targeted edit.')
}

// normalize() repairs duplicate IDs on import. A revision cannot do that
// safely because the duplicate might steal a comment from another layer.
function layerIds(doc: Document) {
  const ids = new Set<string>()
  for (const layer of doc.querySelectorAll('[data-s]')) {
    const id = layer.getAttribute('data-s')!
    if (!doc.body.contains(layer) || !/^[\w-]{1,60}$/.test(id) || ids.has(id))
      throw Error('Use unique layer IDs inside the page body.')
    ids.add(id)
  }
  return ids
}

function checkAnchors(frame: Board, old: Document, next: Document) {
  if (!frame.pins.length) return
  const before = layerIds(old)
  const after = old === next ? before : layerIds(next)
  for (const pin of frame.pins) {
    if (!pin.id || !before.has(pin.target) || !after.has(pin.target))
      throw Error('The revision would remove a comment anchor. Keep the original layer IDs.')
  }
}

function replacement(input: string, frame: Board | undefined, assets: Set<string>, count: number) {
  // Validate a masked page before expanding any local bytes. A temporary
  // token is scoped to one frame and can only appear in an image or CSS URL.
  const images = frame ? inlineImages(frame.html).images : []
  const allowed = new Set(assets)
  const prefix = 'inline-' + uid() + '-'
  const used = new Set<number>()
  const source = input.replace(/@inline\((\d+)\)/g, (_, raw) => {
    const n = Number(raw)
    if (!images[n] || used.has(n)) throw Error('An embedded image reference was missing or repeated.')
    used.add(n)
    allowed.add(prefix + n)
    return '@asset(' + prefix + n + ')'
  })
  if (used.size !== images.length || /@inline\s*\(/i.test(source))
    throw Error('Preserve each embedded image in its original page.')
  checkNewFrame(source, allowed, count)
  layerIds(parse(source))
  const doc = parse(normalize(source))
  if (!doc.body.innerHTML.trim()) throw Error('An empty replacement page was proposed.')
  if (frame) {
    const old = parse(frame.html)
    const body = old.body.getAttribute('data-s')
    if (body && body !== doc.body.getAttribute('data-s')) {
      if (getElement(doc, body)) throw Error('Keep the original page ID on the body.')
      doc.body.setAttribute('data-s', body)
    }
    checkAnchors(frame, old, doc)
  }
  const markup = doc.documentElement.outerHTML
  validateMarkup(markup, allowed)
  const local = /url\(\s*['"]?(?:@asset\([\w-]+\)|#[\w-]+)['"]?\s*\)/gi
  const styles = [...doc.querySelectorAll('style,[style]')]
    .map((el) => (el.localName === 'style' ? el.textContent : el.getAttribute('style')))
    .join('\n')
  if (/url\s*\(|image-set\s*\(|@import\b|\\/i.test(styles.replace(local, '')))
    throw Error('Use only local styles and workspace assets.')
  if (!images.length) return markup
  const urls = styles.match(local) ?? []
  for (const n of used) {
    const token = '@asset(' + prefix + n + ')'
    if (
      !urls.some((url) => url.includes(token)) &&
      !doc.querySelector('img[src="' + token + '"], image[href="' + token + '"]')
    )
      throw Error('Keep embedded image references inside image sources or styles.')
  }
  return normalize(markup.replace(new RegExp('@asset\\(' + prefix + '(\\d+)\\)', 'g'), (_, n) => images[n]))
}

// Retained prototype links address the original destination, even when the
// model moves it. A removed destination needs an explicit new link or page.
function relink(frame: Board, before: Design, order: Map<string, number>, sent: SentFrame) {
  if (!frame.html.includes('data-go')) return frame.html
  const doc = parse(frame.html)
  let changed = false
  for (const el of doc.querySelectorAll('[data-go]')) {
    const old = Number(el.getAttribute('data-go'))
    const next = order.get(before.frames[old - 1]?.id)
    if (!next) throw Error('A screen still links to a removed page. Update that link too.')
    if (old === next) continue
    if (!changed) editable(frame, sent)
    changed = true
    el.setAttribute('data-go', String(next))
  }
  return changed ? doc.documentElement.outerHTML : frame.html
}

export function parseRevision(w: Workspace, value: unknown, sent?: SentContext): DesignRevision {
  fields(value, ['design', 'name', 'frames', 'remove'])
  const design = w.data.designs.find((d) => d.id === w.active)
  const source = sent?.designs?.find((d) => d.id === w.active)
  if (
    !design ||
    design.kind === 'video' ||
    !design.frames.length ||
    value.design !== w.active ||
    !sent ||
    sent.active !== w.active ||
    !source ||
    source.kind !== design.kind ||
    sent.creationBrief ||
    sent.videoStudio ||
    sent.measurements?.spacingOnly ||
    sent.polish
  )
    throw Error('A revision can only change the current editable design.')
  const list = value.frames
  const remove = value.remove === undefined ? [] : value.remove
  if (
    !Array.isArray(list) ||
    !list.length ||
    list.length > 32 ||
    !Array.isArray(remove) ||
    remove.length > 32 ||
    (['motion', 'animation'].includes(design.kind) && list.length !== 1)
  )
    throw Error('A revision requires 1–32 frames or a single motion scene.')

  const before = snapshot(design)
  const after = snapshot(design)
  const existing = new Map(before.frames.map((f) => [f.id, f]))
  const views = new Map(source.frames.map((f) => [f.id, f]))
  if (
    existing.size !== before.frames.length ||
    views.size !== existing.size ||
    source.frames.length !== existing.size ||
    before.frames.some((f, i) => {
      const v = source.frames[i]
      return (
        !v ||
        v.id !== f.id ||
        v.w !== f.w ||
        v.h !== f.h ||
        v.name !== f.name ||
        (v.x !== undefined && v.x !== f.x) ||
        (v.y !== undefined && v.y !== f.y)
      )
    })
  )
    throw Error('The page list changed. Ask again using the current design.')
  const remaining = new Set(existing.keys())
  for (const id of remove) {
    if (typeof id !== 'string' || !remaining.delete(id)) throw Error('Unknown or repeated removal.')
    const f = existing.get(id)!
    if (f.pins.length) throw Error('A page with comments cannot be removed automatically.')
    editable(f, views.get(id)!)
  }
  const order = new Map<string, number>()
  const entries = list.map((item, index): FrameRequest => {
    fields(item, ['id', 'name', 'w', 'h', 'x', 'y', 'html', 'source', 'path'])
    if (item.id !== undefined) {
      if (typeof item.id !== 'string' || !remaining.delete(item.id))
        throw Error('Unknown or repeated page ID in the revision.')
      order.set(item.id, index + 1)
    } else if (item.name === undefined || (item.html === undefined) === (item.source === undefined)) {
      throw Error('An added page needs a name and a complete layout.')
    }
    if (item.id !== undefined && item.html !== undefined && item.source !== undefined)
      throw Error('Send either html or source for a page.')
    if (item.html !== undefined && typeof item.html !== 'string') throw Error('Expected page content.')
    return item as FrameRequest
  })
  if (remaining.size) throw Error('The proposed page list was incomplete. No pages were deleted.')
  if (value.name !== undefined) after.name = label(value.name)
  const assets = new Set([...Object.keys(photos), ...w.data.assets.map((a) => a.id)])
  const paged = ['slides', 'document', 'brief', 'motion', 'animation'].includes(design.kind)
  const linksChanged = before.frames.some((f, i) => order.get(f.id) !== i + 1)
  const first = before.frames[0]
  const files = before.frames.flatMap((f) => f.dc?.path ?? [])
  let chars = 0,
    pixels = 0,
    images = 0,
    added = 0,
    rewritten = 0,
    resized = 0,
    moved = 0,
    renamed = 0
  let slideSize: [number, number] | undefined
  after.frames = entries.map((item) => {
    const old = item.id ? existing.get(item.id) : undefined
    const view = old ? views.get(old.id)! : undefined
    if (paged && (item.x !== undefined || item.y !== undefined))
      throw Error('Move pages by changing the order of the page list.')
    const width = dimension(item.w, old?.w ?? slideSize?.[0] ?? first.w)
    const height = dimension(item.h, old?.h ?? slideSize?.[1] ?? first.h)
    if (design.kind === 'slides') {
      slideSize ??= [width, height]
      if (width !== slideSize[0] || height !== slideSize[1])
        throw Error('All slides must have the same size.')
    }
    pixels += width * height
    chars += item.html?.length ?? 0
    images += item.html?.match(/@asset\(/g)?.length ?? 0
    if (chars > 750000 || (item.html?.length ?? 0) > 150000 || pixels > 100000000 || images > 128)
      throw Error('This revision is too large. Try fewer or smaller pages.')
    const name = item.name === undefined ? old!.name : label(item.name)
    const frame: Board = old
      ? { ...old, name, w: width, h: height, pins: old.pins.map((p) => ({ ...p })) }
      : { id: uid(), name, w: width, h: height, x: 0, y: 0, pins: [], html: '' }
    if (!old) {
      added++
      if (devicesAllowed(design.kind))
        frame.device = before.frames.find((f) => f.w === width && f.h === height)?.device
      if (!paged) frame.y = first.y
    }
    frame.x = dimension(item.x, frame.x, true)
    frame.y = dimension(item.y, frame.y, true)
    if (old && view) {
      const resize = old.w !== width || old.h !== height
      const move = old.x !== frame.x || old.y !== frame.y
      if (resize || move || old.name !== name || item.html !== undefined || item.source !== undefined)
        editable(old, view)
      if (resize) resized++
      if (move) moved++
      if (old.name !== name) renamed++
    }
    if (item.source !== undefined) {
      if (old) {
        frame.dc = editSource(old, item.source, assets, files)
        if (!old.dc) files.push(frame.dc.path)
        if (frame.dc.source !== old.dc?.source) rewritten++
      } else
        frame.dc = newSource(
          item.source,
          item.path,
          name,
          assets,
          files,
          before.frames.find((f) => f.dc && !f.dc.path.includes('/'))?.dc?.source,
        )
    } else if (item.html !== undefined) {
      frame.html = replacement(item.html, old, assets, entries.length)
      if (old && old.html !== frame.html) rewritten++
    } else if (old && view && linksChanged && !old.dc) {
      frame.html = relink(old, before, order, view)
    }
    return frame
  })
  if (!paged) {
    // Measure final positions first. A screen inserted before a resized or
    // moved board must not occupy the old board's space by mistake.
    const placed = (i: number) => entries[i].id !== undefined || entries[i].x !== undefined
    const edge = (f: Board) => f.x + f.w + (deviceMetrics(f)?.outset.right ?? 0)
    const anchors = after.frames.filter((_, i) => placed(i))
    let right = anchors.length ? Math.max(...anchors.map(edge)) : undefined
    after.frames.forEach((f, i) => {
      if (placed(i)) return
      f.x = right === undefined ? first.x : right + 80 + (deviceMetrics(f)?.outset.left ?? 0)
      right = edge(f)
    })
  }
  const priorOrder = before.frames.filter((f) => order.has(f.id))
  const reordered = after.frames.filter((f) => existing.has(f.id)).some((f, i) => priorOrder[i].id !== f.id)
  const summary: string[] = []
  if (before.name !== after.name) summary.push('Renamed design')
  if (reordered) summary.push('Reordered pages')
  for (const [action, count] of [
    ['Added', added],
    ['Removed', remove.length],
    ['Rewrote', rewritten],
    ['Resized', resized],
    ['Moved', moved],
    ['Renamed', renamed],
  ] as const) {
    if (count) summary.push(action + ' ' + count + (count === 1 ? ' page' : ' pages'))
  }
  if (!summary.length) throw Error('The proposed revision did not change any pages.')
  return { workspace: w.id, design: before.id, before, after, summary }
}

export function designRevisionMatches(w: Workspace, revision: DesignRevision, undo = false) {
  if (w.id !== revision.workspace || w.active !== revision.design) return false
  const live = w.data.designs.find((d) => d.id === revision.design)
  const from = undo ? revision.after : revision.before
  const to = undo ? revision.before : revision.after
  if (!live || live.kind === 'video' || to.id !== live.id || to.kind !== live.kind) return false
  // An image can be removed while a reply is in flight without changing the
  // original page. Never install a replacement with an unavailable reference.
  try {
    const originals = new Map(from.frames.map((f) => [f.id, f.html]))
    for (const f of to.frames) if (f.html !== originals.get(f.id)) ensureAssets(w.data, f)
    // More comments can arrive or be resolved while this turn is running.
    // Keep them on their original page and only accept an addressable target.
    const destinations = new Map(to.frames.map((f) => [f.id, f]))
    for (const frame of live.frames) {
      if (!frame.pins.length) continue
      const target = destinations.get(frame.id)
      if (!target) return false
      const old = parse(frame.html)
      checkAnchors(frame, old, target.html === frame.html ? old : parse(target.html))
    }
  } catch {
    return false
  }
  // Avoid allocating several serialized copies of embedded media just to
  // compare snapshots. editFolder stamps updatedAt after each transaction.
  return (
    live.id === from.id &&
    live.kind === from.kind &&
    live.name === from.name &&
    live.duration === from.duration &&
    live.useSystem === from.useSystem &&
    live.heading === from.heading &&
    live.frames.length === from.frames.length &&
    live.frames.every((f, index) => {
      const old = from.frames[index]
      return (
        f.id === old.id &&
        f.name === old.name &&
        f.device === old.device &&
        f.x === old.x &&
        f.y === old.y &&
        f.w === old.w &&
        f.h === old.h &&
        f.html === old.html &&
        f.dc?.source === old.dc?.source
      )
    })
  )
}

export function applyRevision(w: Workspace, revision: DesignRevision, undo = false) {
  if (!designRevisionMatches(w, revision, undo)) return false
  const index = w.data.designs.findIndex((d) => d.id === revision.design)
  const originals = new Map(w.data.designs[index].frames.map((f) => [f.id, f]))
  const next = snapshot(undo ? revision.before : revision.after)
  next.canvasNotes = w.data.designs[index].canvasNotes
  for (const frame of next.frames) {
    const original = originals.get(frame.id)
    frame.pins = (original?.pins ?? []).map((p) => ({ ...p }))
    if (original?.sketches) frame.sketches = original.sketches
    else delete frame.sketches
  }
  w.data.designs[index] = next
  return true
}

// A reply belongs to the design it read, even when another tab is visible.
// Rebase content only. Page order controls prototype links, so edits involving
// competing structural changes still require a fresh request.
export function applyIncomingRevision(w: Workspace, revision: DesignRevision) {
  const { before, after, design } = revision
  const live = w.data.designs.find((d) => d.id === design)
  if (!live || before.id !== design) return false
  const target = { ...w, active: design }
  const base = snapshot(before)
  const next = snapshot(after)
  const reordered = before.frames.some((f, i) => next.frames[i]?.id !== f.id)
  for (const [i, frame] of live.frames.entries()) {
    const old = base.frames[i]
    if (!old || old.id !== frame.id) return false
    if (frame.html === old.html) continue
    const proposed = next.frames[i]
    if (reordered || frame.dc || proposed.dc || old.dc || proposed.w !== old.w || proposed.h !== old.h)
      return false
    const merged = proposed.html === old.html ? frame.html : mergeEdits(old.html, proposed.html, frame.html)
    if (!merged) return false
    old.html = frame.html
    proposed.html = merged
  }
  return applyRevision(target, { ...revision, before: base, after: next })
}
