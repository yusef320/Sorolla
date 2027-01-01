import type { Board } from './model'

export type MeasuredBox = {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
}
type Axis = 'x' | 'y'
export type Move = { id: string; dx: number; dy: number }
export type GroupAction =
  'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'distribute-x' | 'distribute-y'
export type Gap = {
  from: string
  to: string
  axis: Axis
  value: number
  x1: number
  y1: number
  x2: number
  y2: number
}
export type Issue = Move & {
  /** Use all moves together if a fixed-end redistribution needs more than one edit. */
  moves?: Move[]
  kind: 'alignment' | 'spacing'
  axis: Axis
  related: string[]
  label: string
  message: string
  actual: number
  target: number
}
const tagLabels = new Map([
  ['img', 'Image'],
  ['button', 'Button'],
  ['p', 'Text'],
  ['span', 'Text'],
  ['a', 'Link'],
  ['svg', 'Graphic'],
  ['section', 'Section'],
  ['article', 'Article'],
  ['div', 'Block'],
])
export type Measurement = {
  selected: MeasuredBox
  neighbors: MeasuredBox[]
  row: MeasuredBox[]
  column: MeasuredBox[]
  gaps: Gap[]
  issues: Issue[]
  summary: string
}

const round = (n: number) => Math.round(n * 100) / 100 || 0
const cross = (axis: Axis) => (axis === 'x' ? 'y' : 'x')
const size = (b: MeasuredBox, axis: Axis) => (axis === 'x' ? b.width : b.height)
const end = (b: MeasuredBox, axis: Axis) => b[axis] + size(b, axis)
const overlap = (a: MeasuredBox, b: MeasuredBox, axis: Axis) =>
  Math.min(end(a, axis), end(b, axis)) - Math.max(a[axis], b[axis])
const move = (id: string, axis: Axis, delta: number): Move => ({
  id,
  dx: axis === 'x' ? round(delta) : 0,
  dy: axis === 'y' ? round(delta) : 0,
})

// Bounds are local to the artboard. Neither the editor's viewport transform
// nor the artboard's position belongs in these numbers.
function resolve(doc: Document, selected: string | Element) {
  const view = doc.defaultView
  if (!view?.frameElement?.isConnected || view.document !== doc) return null
  const el =
    typeof selected === 'string' ? doc.querySelector('[data-s="' + CSS.escape(selected) + '"]') : selected
  if (!el || el.ownerDocument !== doc || el === doc.body || !doc.body?.contains(el)) return null
  return el
}

function bounds(el: Element): MeasuredBox | null {
  const id = el.getAttribute('data-s')
  if (
    !id ||
    !/^[\w-]{1,60}$/.test(id) ||
    !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  )
    return null
  if (el.getClientRects().length !== 1) return null
  const { x, y, width, height } = el.getBoundingClientRect()
  if (![x, y, width, height].every(Number.isFinite) || width < 1 || height < 1) return null
  const tag = el.localName
  const label = /^h[1-6]$/.test(tag) ? 'Heading' : (tagLabels.get(tag) ?? 'Layer')
  return { id, label, x, y, width, height }
}

export function measureBox(doc: Document, selected: string | Element): MeasuredBox | null {
  const el = resolve(doc, selected)
  return el ? bounds(el) : null
}

// A translated element moves one design pixel per CSS pixel unless an
// ancestor changes the coordinate system. Never offer an inaccurate fix.
function stable(el: Element) {
  const style = el.ownerDocument.defaultView!.getComputedStyle(el)
  if (
    style.rotate !== 'none' ||
    style.scale !== 'none' ||
    Number(style.zoom) !== 1 ||
    style.perspective !== 'none'
  )
    return false
  if (style.transform !== 'none') {
    const m = new DOMMatrixReadOnly(style.transform)
    if (!m.is2D || m.a !== 1 || m.d !== 1 || m.b || m.c) return false
  }
  return !el.getAnimations().some((a) => a.playState === 'running')
}

function lane(selected: MeasuredBox, others: MeasuredBox[], axis: Axis) {
  const side = cross(axis)
  const peers = others.filter((b) => {
    const smaller = Math.min(size(selected, side), size(b, side))
    return (
      overlap(selected, b, side) >= smaller * 0.55 &&
      overlap(selected, b, axis) <= 0 &&
      Math.max(size(selected, side), size(b, side)) <= smaller * 3
    )
  })
  // Walk outwards. A large break, a stack of overlapping elements, or a
  // different baseline is a group boundary, not a missing spacing token.
  const group = [selected]
  for (const direction of [-1, 1]) {
    let prev = selected
    const candidates = peers
      .filter((b) => (b[axis] - selected[axis]) * direction > 0)
      .sort((a, b) => (direction > 0 ? a[axis] - b[axis] : end(b, axis) - end(a, axis)))
    for (const b of candidates.slice(0, 4)) {
      const gap = -overlap(prev, b, axis)
      if (
        gap < 0 ||
        gap > Math.max(96, Math.min(size(prev, axis), size(b, axis)) * 1.5) ||
        overlap(prev, b, side) <= 0
      )
        break
      if (direction > 0) group.push(b)
      else group.unshift(b)
      prev = b
    }
  }
  const start = Math.max(0, Math.min(group.indexOf(selected) - 2, group.length - 5))
  return group.slice(start, start + 5)
}

export function gapsIn(group: MeasuredBox[], axis: Axis): Gap[] {
  return group.slice(1).map((b, i) => {
    const a = group[i],
      side = cross(axis)
    const start = end(a, axis),
      stop = b[axis]
    const mid = Math.max(a[side], b[side]) + overlap(a, b, side) / 2
    const points =
      axis === 'x' ? { x1: start, y1: mid, x2: stop, y2: mid } : { x1: mid, y1: start, x2: mid, y2: stop }
    return { from: a.id, to: b.id, axis, value: round(stop - start), ...points }
  })
}

/** Align to the group's enclosing rectangle. Distribution fixes both ends,
 * takes unequal sizes into account and never introduces negative gaps. */
export function groupMoves(boxes: readonly MeasuredBox[], action: GroupAction): Move[] {
  if (
    boxes.length < 2 ||
    new Set(boxes.map((b) => b.id)).size !== boxes.length ||
    boxes.some(
      (b) => ![b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0,
    )
  )
    return []
  const axis =
    action === 'left' || action === 'center' || action === 'right' || action === 'distribute-x' ? 'x' : 'y'
  const group = [...boxes].sort((a, b) => a[axis] - b[axis])
  const first = group[0][axis]
  const last = Math.max(...group.map((b) => end(b, axis)))
  const result: Move[] = []
  if (action === 'distribute-x' || action === 'distribute-y') {
    if (group.length < 3 || end(group.at(-1)!, axis) !== last) return []
    const step = (last - first - group.reduce((n, b) => n + size(b, axis), 0)) / (group.length - 1)
    if (step < 0) return []
    let pos = first
    for (const b of group) {
      result.push(move(b.id, axis, pos - b[axis]))
      pos += size(b, axis) + step
    }
  } else {
    const factor =
      action === 'left' || action === 'top' ? 0 : action === 'right' || action === 'bottom' ? 1 : 0.5
    for (const b of group)
      result.push(move(b.id, axis, first + factor * (last - first - size(b, axis)) - b[axis]))
  }
  // Chromium quantizes layout to 1/64 px. A perfectly distributed row can
  // therefore round to alternating 20.66 and 20.67 px in the inspector.
  return result.filter((m) => Math.abs(m.dx || m.dy) >= 0.02)
}

export const describeMove = (m: Move) => {
  const direction = m.dx ? (m.dx > 0 ? 'right' : 'left') : m.dy > 0 ? 'down' : 'up'
  return 'Move ' + Math.abs(m.dx || m.dy) + ' px ' + direction + '.'
}

// A wrapped card, icon beside text, and deliberately staggered items should
// still be measurable. Recommend changes only to a repeated, regular series.
function alignment(group: MeasuredBox[], selected: MeasuredBox, axis: Axis): Issue | undefined {
  const labels =
    axis === 'x'
      ? ['Left edges', 'Horizontal centers', 'Right edges']
      : ['Top edges', 'Vertical centers', 'Bottom edges']
  let best: Issue | undefined
  for (const [index, factor] of [0, 0.5, 1].entries()) {
    const points = group.map((b) => b[axis] + size(b, axis) * factor)
    if (Math.max(...points) - Math.min(...points) < 0.75) return
    for (const [i, b] of group.entries()) {
      if (group.length === 2 && b !== selected) continue
      const rest = points.filter((_, k) => k !== i)
      if (Math.max(...rest) - Math.min(...rest) > 0.5) continue
      const target = round(rest.reduce((a, v) => a + v, 0) / rest.length)
      const delta = round(target - points[i])
      if (
        Math.abs(delta) < 0.75 ||
        Math.abs(delta) > Math.min(group.length === 2 ? 3 : 6, size(b, axis) * 0.25)
      )
        continue
      if (best && Math.abs(best.dx || best.dy) <= Math.abs(delta)) continue
      const m = move(b.id, axis, delta)
      best = {
        ...m,
        kind: 'alignment',
        axis,
        related: group.filter((x) => x !== b).map((x) => x.id),
        actual: round(points[i]),
        target,
        label: labels[index],
        message: labels[index] + ' differ by ' + Math.abs(delta) + ' px. ' + describeMove(m),
      }
    }
  }
  return best
}

function spacing(group: MeasuredBox[], gaps: Gap[], axis: Axis): Issue | undefined {
  if (gaps.length < 2) return
  const values = gaps.map((g) => g.value)
  const low = Math.min(...values),
    high = Math.max(...values)
  if (low < 2 || high - low < 1.5 || high - low > Math.min(10, Math.max(4, low * 0.5))) return
  // Prefer one move that reconciles both adjacent gaps. With four or more
  // layers, allow an endpoint adjustment only when the other gaps agree.
  const indexes = [...group.slice(1, -1).keys()].map((i) => i + 1)
  if (gaps.length >= 3) indexes.push(0, group.length - 1)
  for (const i of indexes) {
    const before = values[i - 1],
      after = values[i]
    const others = values.filter((_, k) => k !== i - 1 && k !== i)
    const middle = i > 0 && i < group.length - 1
    const target = round(middle ? (before + after) / 2 : others.reduce((a, b) => a + b, 0) / others.length)
    if (others.some((v) => Math.abs(v - target) > 0.5)) continue
    const delta = round(i === 0 ? after - target : target - before)
    if (Math.abs(delta) < 0.75 || Math.abs(delta) > 6) continue
    const m = move(group[i].id, axis, delta)
    const nearby = group.slice(Math.max(0, Math.min(i - 1, group.length - 3))).slice(0, 3)
    const pair = middle ? before + ' and ' + after : (before ?? after) + ' and ' + target
    return {
      ...m,
      axis,
      kind: 'spacing',
      related: nearby.filter((b) => b !== group[i]).map((b) => b.id),
      actual: before ?? after,
      target,
      label: 'Equal gaps',
      message: pair + ' px gaps. ' + describeMove(m) + ' Use ' + target + ' px gaps.',
    }
  }
  // An uneven middle gap in an otherwise regular row of four cards cannot
  // be fixed by moving just one layer. Keep the two outside edges fixed.
  const moves = groupMoves(group, axis === 'x' ? 'distribute-x' : 'distribute-y')
  if (moves.length < 2 || moves.some((m) => Math.abs(m.dx || m.dy) > 6)) return
  const target = round(values.reduce((sum, n) => sum + n, 0) / values.length)
  const first = moves[0]
  return {
    ...first,
    moves,
    axis,
    kind: 'spacing',
    related: group.filter((b) => b.id !== first.id).map((b) => b.id),
    actual: values[group.findIndex((b) => b.id === first.id) - 1],
    target,
    label: 'Equal gaps',
    message: 'Gaps range from ' + low + ' to ' + high + ' px. Distribute at ' + target + ' px.',
  }
}

function inspect(group: MeasuredBox[], selected: MeasuredBox, axis: Axis, gaps: Gap[], issues: Issue[]) {
  if (group.length < 2) return
  const distances = gapsIn(group, axis)
  gaps.push(...distances)
  const similar = (dim: Axis, factor: number) => {
    const sizes = group.map((b) => size(b, dim))
    return Math.max(...sizes) <= Math.min(...sizes) * factor
  }
  if (
    !similar(cross(axis), 1.5) ||
    (!similar(axis, 1.8) && !group.every((b) => b.label === selected.label))
  )
    return
  const align = alignment(group, selected, cross(axis))
  if (align) issues.push(align)
  const space = spacing(group, distances, axis)
  if (space) issues.push(space)
}

// Include no HTML, text, file paths or classes in the context. IDs are the
// same restricted data-s handles used for edits throughout the editor.
function report(selected: MeasuredBox, neighbors: MeasuredBox[], gaps: Gap[], issues: Issue[]) {
  const dims = (b: MeasuredBox) => b.id + ' (' + [b.x, b.y, b.width, b.height].map(round).join(', ') + ')'
  return [
    'Design pixels (x, y, width, height). Selected ' + dims(selected) + '.',
    neighbors.length ? 'Nearby layers ' + neighbors.map(dims).join(', ') + '.' : '',
    ...gaps.map(
      (g) =>
        g.from +
        ' → ' +
        g.to +
        ' ' +
        (g.axis === 'x' ? 'horizontal' : 'vertical') +
        ' gap ' +
        g.value +
        ' px.',
    ),
    ...issues.map(
      (issue) =>
        issue.id +
        ' · ' +
        issue.kind +
        '. ' +
        issue.message +
        (issue.moves?.map((m) => ' ' + m.id + ' ' + describeMove(m)).join('') ?? ''),
    ),
  ]
    .filter(Boolean)
    .join('\n')
}

export function measure(
  doc: Document,
  selected: string | Element,
  board?: Pick<Board, 'w' | 'h'>,
): Measurement | null {
  const el = resolve(doc, selected)
  if (!el?.parentElement) return null
  const box = bounds(el)
  const width = board?.w ?? doc.defaultView!.innerWidth,
    height = board?.h ?? doc.defaultView!.innerHeight
  const inside = (b: MeasuredBox) =>
    b.x >= -0.5 && b.y >= -0.5 && end(b, 'x') <= width + 0.5 && end(b, 'y') <= height + 0.5
  if (!box || !inside(box)) return null
  const siblings: MeasuredBox[] = []
  // Cap layout reads for imported lists. Sampling a subset could omit
  // intervening siblings and falsely label distant items as neighbors.
  let comparable = el.parentElement.childElementCount <= 256
  for (let a: Element | null = el; a && comparable; a = a.parentElement) comparable = stable(a)
  if (comparable) {
    for (const sibling of el.parentElement.children) {
      if (sibling === el) continue
      const b = bounds(sibling)
      if (b && inside(b) && stable(sibling)) siblings.push(b)
    }
  }
  const row = lane(box, siblings, 'x')
  const column = lane(box, siblings, 'y')
  const neighbors = [...row, ...column].filter((b) => b !== box)
  const gaps: Gap[] = [],
    candidates: Issue[] = []
  inspect(row, box, 'x', gaps, candidates)
  inspect(column, box, 'y', gaps, candidates)
  const all = [box, ...siblings]
  const issues = candidates.filter((issue) =>
    (issue.moves ?? [issue]).every((m) => {
      const b = all.find((layer) => layer.id === m.id)!
      if (!inside({ ...b, x: b.x + m.dx, y: b.y + m.dy })) return false
      // A row in a grid can have uneven gaps by design. Never recommend
      // moving one cell away from an already aligned perpendicular track.
      if (issue.kind !== 'spacing') return true
      const axis = issue.axis
      const perpendicular = lane(b, all, cross(axis))
      return !perpendicular.some(
        (peer) =>
          peer !== b &&
          [0, 0.5, 1].some(
            (factor) => Math.abs(peer[axis] - b[axis] + factor * (size(peer, axis) - size(b, axis))) <= 0.5,
          ),
      )
    }),
  )
  return {
    selected: box,
    row,
    column,
    neighbors,
    gaps,
    issues,
    summary: report(box, neighbors, gaps, issues),
  }
}
