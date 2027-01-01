// All geometry lives in design units. Only the magnetic radius and paint
// coordinates use the current zoom, so a four-pixel drag feels the same at 25%.
export type Box = { x: number; y: number; w: number; h: number }
type Axis = 'x' | 'y'
type Span = { start: number; end: number; low: number; high: number }
export type Guide = {
  axis: Axis
  at: number
  start: number
  end: number
  kind: 'align' | 'distance' | 'equal' | 'extension'
}
const axes = ['x', 'y'] as const
const other = (axis: Axis) => (axis === 'x' ? 'y' : 'x')
const span = (b: Box, axis: Axis): Span =>
  axis === 'x'
    ? { start: b.x, end: b.x + b.w, low: b.y, high: b.y + b.h }
    : { start: b.y, end: b.y + b.h, low: b.x, high: b.x + b.w }
const midpoint = (s: Span) => (s.start + s.end) / 2
const overlap = (a: Span, b: Span) => Math.min(a.high, b.high) - Math.max(a.low, b.low)
const round = (n: number) => Math.round(n * 100) / 100
const epsilon = 0.011

// Report insets for nested boxes and the true horizontal/vertical distances
// between disjoint boxes. Draw projection lines when the measurement spans air.
export function distances(a: Box, b: Box) {
  const result: Guide[] = []
  for (const axis of axes) {
    const first = span(a, axis),
      second = span(b, axis)
    const gap = (start: number, end: number, at: number) => {
      if (end - start > epsilon) result.push({ axis, at, start, end, kind: 'distance' })
    }
    const [left, right] = first.start < second.start ? [first, second] : [second, first]
    const common = (Math.max(first.low, second.low) + Math.min(first.high, second.high)) / 2
    if (left.end <= right.start) {
      const at = overlap(left, right) >= 0 ? common : (first.low + first.high) / 2
      gap(left.end, right.start, at)
      if (overlap(left, right) < 0) {
        const edge = first === left ? right.start : left.end
        const reach = first.high < second.low ? second.low : second.high
        result.push({
          axis: other(axis),
          at: edge,
          start: Math.min(at, reach),
          end: Math.max(at, reach),
          kind: 'extension',
        })
      }
    } else if (overlap(left, right) > 0) {
      gap(Math.min(first.start, second.start), Math.max(first.start, second.start), common)
      gap(Math.min(first.end, second.end), Math.max(first.end, second.end), common)
    }
  }
  return result
}

// Only the closest non-overlapping objects in a common row or column can
// contribute spacing. Widths, heights and center lines need not match.
function near(m: Span, peers: Span[]) {
  let left: Span | undefined, right: Span | undefined
  for (const p of peers) {
    if (overlap(m, p) <= 0) continue
    if (p.end <= m.start && (!left || p.end > left.end)) left = p
    if (p.start >= m.end && (!right || p.start < right.start)) right = p
  }
  return { left, right }
}

type GapMatch = { offset: number; lines: Guide[] }
function spacing(m: Span, peers: Span[], axis: Axis) {
  const { left, right } = near(m, peers)
  const choices: GapMatch[] = []
  function pair(a: Span, b: Span, c: Span, offset: number) {
    const low = Math.max(a.low, b.low, c.low)
    const high = Math.min(a.high, b.high, c.high)
    if (high <= low || b.start - a.end <= epsilon) return
    const at = (low + high) / 2
    choices.push({
      offset,
      lines: [
        { axis, at, start: a.end, end: b.start, kind: 'equal' },
        { axis, at, start: b.end, end: c.start, kind: 'equal' },
      ],
    })
  }
  const shift = (offset: number) => ({ ...m, start: m.start + offset, end: m.end + offset })
  if (left && right) {
    const offset = (right.start - m.end - (m.start - left.end)) / 2
    pair(left, shift(offset), right, offset)
  }
  if (left) {
    const previous = near(left, peers).left
    if (previous) {
      const offset = left.start - previous.end - (m.start - left.end)
      pair(previous, left, shift(offset), offset)
    }
  }
  if (right) {
    const next = near(right, peers).right
    if (next) {
      const offset = right.start - m.end - (next.start - right.end)
      pair(shift(offset), right, next, offset)
    }
  }
  return choices
}

function alignment(m: Span, targets: Span[], visit: (offset: number, at: number, t: Span) => void) {
  for (const t of targets) {
    // Match centers to centers and edges to either edge. A tiny icon should
    // not become stuck halfway over a neighboring element's edge.
    visit(midpoint(t) - midpoint(m), midpoint(t), t)
    for (const edge of [t.start, t.end]) {
      visit(edge - m.start, edge, t)
      visit(edge - m.end, edge, t)
    }
  }
}

export function snapMove(
  box: Box,
  delta: { x: number; y: number },
  peers: Box[],
  zoom: number,
  grid = 1,
  containers: Box[] = [],
) {
  const radius = Math.min(24, 4 / zoom)
  const move = { ...delta }
  const raw = { ...box, x: box.x + delta.x, y: box.y + delta.y }
  const lines: Guide[] = []
  const rows = {
    x: peers.map((p) => span(p, 'x')),
    y: peers.map((p) => span(p, 'y')),
  }
  const targetsByAxis = {
    x: containers.length ? rows.x.concat(containers.map((p) => span(p, 'x'))) : rows.x,
    y: containers.length ? rows.y.concat(containers.map((p) => span(p, 'y'))) : rows.y,
  }
  for (const axis of axes) {
    const m = span(raw, axis)
    const row = rows[axis]
    const targets = targetsByAxis[axis]
    let distance = Infinity
    let shift = Math.round(delta[axis] / grid) * grid
    function consider(offset: number) {
      const d = Math.abs(offset)
      // Do not perturb the stationary dimension of a one-axis drag.
      if (d > radius || d >= distance || (!delta[axis] && d > epsilon)) return
      distance = d
      shift = delta[axis] + offset
    }
    for (const candidate of spacing(m, row, axis)) consider(candidate.offset)
    alignment(m, targets, consider)
    move[axis] = round(shift)
  }
  // Draw only constraints actually satisfied after both axes have snapped.
  // Never show a guide for a discarded candidate or for a rounded grid preview.
  const final = { ...box, x: box.x + move.x, y: box.y + move.y }
  for (const axis of axes) {
    const m = span(final, axis)
    const row = rows[axis]
    const aligned = new Map<number, Guide>()
    alignment(m, targetsByAxis[axis], (offset, at, t) => {
      if (Math.abs(offset) > epsilon) return
      const value = round(at)
      const prev = aligned.get(value)
      aligned.set(value, {
        axis: other(axis),
        at: value,
        kind: 'align',
        start: Math.min(m.low, t.low, prev?.start ?? Infinity),
        end: Math.max(m.high, t.high, prev?.end ?? -Infinity),
      })
    })
    lines.push(...aligned.values())
    const pair = spacing(m, row, axis).find((c) => Math.abs(c.offset) <= epsilon)
    if (pair) lines.push(...pair.lines)
    else {
      const { left, right } = near(m, row)
      const gap = (a: Span, b: Span) => {
        if ((b.start - a.end) * zoom < 3) return
        lines.push({
          axis,
          kind: 'distance',
          at: (Math.max(a.low, b.low) + Math.min(a.high, b.high)) / 2,
          start: a.end,
          end: b.start,
        })
      }
      if (left && (!right || m.start - left.end <= right.start - m.end)) gap(left, m)
      else if (right) gap(m, right)
    }
  }
  return { move, lines }
}
