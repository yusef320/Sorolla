import { gapsIn, measureBox, type Gap, type MeasuredBox as Box } from './measure'
import type { Board, Design } from './model'

type Axis = 'x' | 'y'
type Anchor = 'start' | 'center' | 'end'
export type Filter = 'both' | 'lines' | 'gaps'
type Track = {
  axis: Axis
  anchor: Anchor
  at: number
  matches: Box[]
  offsets: { box: Box; delta: number }[]
  frame: boolean
}
type Sequence = { boxes: Box[]; gaps: Gap[]; kind: 'even' | 'uneven' | 'gap' | 'margin' }
export type Report = { count: number; clipped: boolean; tracks: Track[]; runs: Sequence[] }
const axes = ['x', 'y'] as const
const anchors = ['start', 'center', 'end'] as const
const opposite = (axis: Axis) => (axis === 'x' ? 'y' : 'x')
const span = (b: Box, axis: Axis) => (axis === 'x' ? b.width : b.height)
const end = (b: Box, axis: Axis) => b[axis] + span(b, axis)
const pivot = (b: Box, axis: Axis, a: Anchor) =>
  b[axis] + span(b, axis) * (a === 'start' ? 0 : a === 'center' ? 0.5 : 1)
const round = (n: number) => Math.round(n * 100) / 100
const tolerance = 0.75

// Pick the most common anchor in each small cluster. Never accumulate
// tolerance across the group (e.g. 10, 15, 20 are not one shared edge).
function tracksFor(boxes: Box[], axis: Axis, anchor: Anchor, frameSize: number) {
  const tracks: Track[] = []
  const pending = boxes
    .map((box) => ({ box, pos: pivot(box, axis, anchor) }))
    .filter(({ pos }) => pos > 0 && pos < frameSize)
  const center = frameSize / 2
  while (pending.length) {
    const first = pending[0].pos
    const group = pending.filter((p) => Math.abs(p.pos - first) <= 6)
    let at = first,
      score = 0
    for (const entry of group) {
      const matches = group.filter((p) => Math.abs(p.pos - entry.pos) <= tolerance).length
      if (matches > score) {
        at = entry.pos
        score = matches
      }
    }
    const frame = anchor === 'center' && Math.abs(center - at) <= 6
    if (frame) at = center
    const matches: Box[] = []
    const offsets: Track['offsets'] = []
    for (let i = pending.length - 1; i >= 0; i--) {
      const { box, pos } = pending[i]
      const delta = pos - at
      if (Math.abs(delta) > 6) continue
      pending.splice(i, 1)
      if (Math.abs(delta) <= tolerance) matches.unshift(box)
      else if (
        frame ||
        !group.some(
          ({ box: peer, pos }) =>
            Math.abs(pos - at) <= tolerance &&
            anchors.some(
              (other) =>
                other !== anchor &&
                Math.abs(pivot(box, axis, other) - pivot(peer, axis, other)) <= tolerance,
            ),
        )
      )
        offsets.unshift({ box, delta: round(delta) })
    }
    if (frame || matches.length + offsets.length > 1)
      tracks.push({ axis, anchor, at, matches, offsets, frame })
  }
  return tracks
}

// Only adjacent, non-overlapping siblings share a ruler. A card spanning
// multiple rows must not create spurious gaps between the rows beneath it.
function sequences(boxes: Box[], axis: Axis) {
  const side = opposite(axis)
  const sorted = [...boxes].sort((a, b) => a[axis] - b[axis])
  const runs: Sequence[] = []
  const used = new Set<Box>()
  for (const first of sorted) {
    if (used.has(first)) continue
    const row = [first]
    let prev = first
    for (const next of sorted) {
      if (next[axis] < end(prev, axis) || used.has(next)) continue
      const shared = Math.min(end(next, side), end(prev, side)) - Math.max(next[side], prev[side])
      if (shared < Math.min(span(next, side), span(prev, side)) * 0.5) continue
      row.push(next)
      used.add(next)
      prev = next
    }
    if (row.length < 2) continue
    const gaps = gapsIn(row, axis)
    const values = gaps.map((g) => g.value)
    if (Math.max(...values) === 0) continue
    const kind =
      gaps.length === 1 ? 'gap' : Math.max(...values) - Math.min(...values) <= tolerance ? 'even' : 'uneven'
    runs.push({ boxes: row, gaps, kind })
  }
  return runs
}

export function inspectAlignment(doc: Document, b: Board): Report {
  const groups = new Map<Element, Box[]>()
  const containers = new Set<Element>([doc.body])
  const tracks: Track[] = []
  const runs: Sequence[] = []
  let count = 0,
    scanned = 0,
    clipped = false
  for (const el of doc.body.querySelectorAll('[data-s]')) {
    if (++scanned > 1500 || count >= 160) {
      clipped = true
      break
    }
    if (el.parentElement?.closest('svg')) continue
    const box = measureBox(doc, el)
    if (
      !box ||
      box.width < 5 ||
      box.height < 5 ||
      box.x < -0.5 ||
      box.y < -0.5 ||
      end(box, 'x') > b.w + 0.5 ||
      end(box, 'y') > b.h + 0.5 ||
      (box.width >= b.w - 0.5 && box.height >= b.h - 0.5)
    )
      continue
    // A display:contents wrapper (or a full-bleed layout wrapper) should
    // not split a visible row into several one-child sibling groups.
    let parent = el.parentElement!
    while (!containers.has(parent) && parent.parentElement) parent = parent.parentElement
    containers.add(el)
    if (!groups.has(parent)) groups.set(parent, [])
    groups.get(parent)!.push(box)
    count++
  }
  for (const boxes of groups.values()) {
    for (const axis of axes) {
      for (const anchor of anchors) tracks.push(...tracksFor(boxes, axis, anchor, axis === 'x' ? b.w : b.h))
      runs.push(...sequences(boxes, axis))
    }
  }
  // Recover the common left/top guides across separate containers, e.g.
  // titles and content in distinct sections. Ignore redundant wrapped boxes.
  if (groups.size > 1)
    for (const axis of axes) {
      const all = [...groups.values()].flat()
      const leaves = all.filter(
        (box) =>
          !all.some(
            (other) =>
              other !== box &&
              other.x >= box.x &&
              other.y >= box.y &&
              end(other, 'x') <= end(box, 'x') &&
              end(other, 'y') <= end(box, 'y'),
          ),
      )
      tracks.push(...tracksFor(leaves, axis, 'start', axis === 'x' ? b.w : b.h))
    }
  // A single object or sparse design still has useful frame margins.
  if (count && !runs.length) {
    const box = [...groups.values()][0][0]
    for (const axis of axes) {
      const far = axis === 'x' ? b.w : b.h
      const edge = {
        ...box,
        id: 'frame',
        label: 'Frame',
        width: axis === 'x' ? 0 : box.width,
        height: axis === 'y' ? 0 : box.height,
      }
      const gaps = gapsIn([{ ...edge, [axis]: 0 }, box, { ...edge, [axis]: far }], axis).filter(
        (g) => g.value > 0,
      )
      if (gaps.length) runs.push({ boxes: [box], gaps, kind: 'margin' })
    }
  }
  const score = (t: Track) => (t.offsets.length ? 2 : 0) + t.matches.length + (t.frame ? 1 : 0)
  tracks.sort((a, b) => score(b) - score(a))
  const distinct = tracks.filter(
    (t, i) =>
      !tracks.slice(0, i).some((other) => other.axis === t.axis && Math.abs(other.at - t.at) <= tolerance),
  )
  // Translating a card moves its start, midpoint and end equally. Annotate
  // that difference once, retaining the shared guides across its neighbors.
  const seen = new Set<string>()
  const unique = distinct.filter((t) => {
    t.offsets = t.offsets.filter(({ box, delta }) => {
      const key = [box.id, t.axis, delta].join('.')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    return t.frame || t.matches.length + t.offsets.length > 1
  })
  runs.sort((a, b) => b.gaps.length - a.gaps.length)
  return { count, clipped, tracks: unique, runs }
}

const clean = (value: string) => value.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 80)
const name = (b: Box) => b.label + ' [' + b.id + ']'
export function alignmentDraft(design: Design, items: { board: Board; report: Report }[], filter: Filter) {
  const topic = filter === 'lines' ? 'alignment' : filter === 'gaps' ? 'spacing' : 'alignment and spacing'
  const noun =
    design.kind === 'slides'
      ? 'slide'
      : ['document', 'brief'].includes(design.kind)
        ? 'page'
        : ['motion', 'animation'].includes(design.kind)
          ? 'scene'
          : 'frame'
  const scope =
    items.length === 1
      ? 'on ' +
        noun +
        ' ' +
        (design.frames.findIndex((b) => b.id === items[0].board.id) + 1) +
        ' “' +
        clean(items[0].board.name) +
        '”'
      : 'across all ' + items.length + ' ' + noun + 's in “' + clean(design.name) + '”'
  const text =
    'Check ' + topic + ' ' + scope + '. Suggest precise fixes while preserving intentional offsets.'
  const out = [
    'Measured ' +
      topic +
      ' · ' +
      clean(design.name) +
      ' [' +
      design.id +
      ']\nSnapshot in design pixels. Offsets are signed differences from the guide. Uneven gaps can be intentional. Verify against the current layout before proposing changes.',
  ]
  const budget = Math.max(200, Math.min(2200, Math.floor(24000 / items.length)))
  let total = 0
  for (const { board, report } of items) {
    if (total > 34000) {
      out.push('Additional frames omitted.')
      break
    }
    const lines: string[] = []
    if (filter !== 'gaps')
      for (const t of report.tracks) {
        const side =
          t.anchor === 'center'
            ? t.frame
              ? 'frame center'
              : 'center'
            : t.axis === 'x'
              ? t.anchor === 'start'
                ? 'left'
                : 'right'
              : t.anchor === 'start'
                ? 'top'
                : 'bottom'
        lines.push(
          side +
            ' ' +
            t.axis +
            '=' +
            round(t.at) +
            ' · ' +
            [
              ...t.offsets.map((o) => name(o.box) + ' (' + (o.delta > 0 ? '+' : '') + o.delta + ' px)'),
              ...t.matches.map(name),
            ]
              .slice(0, 6)
              .join(', ') +
            (t.offsets.length + t.matches.length > 6 ? ' …' : ''),
        )
      }
    const gaps =
      filter === 'lines'
        ? []
        : report.runs.map((r) => {
            const axis = r.gaps[0].axis
            const labels = r.boxes.slice(0, 6).map(name).join(' → ')
            const kind = r.kind === 'margin' ? 'frame margins' : r.kind === 'gap' ? 'gap' : r.kind + ' gaps'
            return (
              (axis === 'x' ? 'Horizontal ' : 'Vertical ') +
              kind +
              ' ' +
              r.gaps
                .slice(0, 5)
                .map((g) => g.value)
                .join(' / ') +
              ' px · ' +
              labels +
              (r.boxes.length > 6 ? ' …' : '')
            )
          })
    // Interleave to keep both kinds of evidence in a long deck.
    const all = Array.from({ length: Math.max(lines.length, gaps.length) }, (_, i) => [lines[i], gaps[i]])
      .flat()
      .filter(Boolean)
    const notes = [clean(board.name) + ' [' + board.id + '] · ' + board.w + ' × ' + board.h]
    if (!all.length) notes.push('No comparable ' + topic + ' found.')
    let size = 0
    for (const line of all) {
      if (size && size + line.length > budget) {
        notes.push('More measurements omitted.')
        break
      }
      notes.push(line)
      size += line.length
    }
    if (report.clipped) notes.push('Sampled visible layers only.')
    const block = notes.join('\n')
    out.push(block)
    total += block.length
  }
  return { text, details: out.join('\n\n') }
}
