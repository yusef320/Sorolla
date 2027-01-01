import { deviceMetrics, deviceSizes } from './device-metrics'
import type { Board, DeviceKind } from './model'
import type { Version } from './versions'

type Geometry = Pick<Board, 'x' | 'y' | 'w' | 'h'>
export type DeviceLayout = { original: Geometry; fitted: Geometry }

function geometry({ x, y, w, h }: Geometry): Geometry {
  return { x, y, w, h }
}

// Never restore HTML, comments or layers from a checkpoint. Only undo the
// size and automatic placement of the shell. A manual resize commits that
// geometry, while dragging a screen preserves the user's new position.
export function originalLayout(frame: Board): Geometry {
  const saved = frame.deviceLayout
  const current = geometry(frame)
  if (!saved || frame.w !== saved.fitted.w || frame.h !== saved.fitted.h) return current
  if (frame.x !== saved.fitted.x || frame.y !== saved.fitted.y)
    return { ...current, w: saved.original.w, h: saved.original.h }
  return geometry(saved.original)
}

// Old slide mockups could be removed without restoring the slide's size.
// Only use a matching hardware preset and this slide's own history. Stop at
// a manual resize after removal, even if an earlier phone had the same size.
export function legacySlideSize(frame: Board, history: Version[]) {
  let device = frame.device
  for (const prior of history) {
    if (!device || device === 'none') {
      if (frame.w !== prior.w || frame.h !== prior.h) return
      device = prior.device
      continue
    }
    if (prior.device && prior.device !== 'none') continue
    const preset = deviceSizes[device]
    if (!preset || (frame.w === prior.w && frame.h === prior.h)) return
    const [w, h] = preset
    if ((frame.w === w && frame.h === h) || (frame.w === h && frame.h === w))
      return { w: prior.w, h: prior.h }
    return
  }
}

export function setDevice(
  frame: Board,
  device: DeviceKind,
  others: Board[] = [],
  size?: { w: number; h: number } | 'keep',
) {
  const original = originalLayout(frame)
  frame.device = device
  if (device === 'none') {
    if (!size) Object.assign(frame, original)
    delete frame.deviceLayout
  }
  if (!size || size === 'keep' || (size.w === frame.w && size.h === frame.h)) return
  // Refit from the original position, so cycling through presets does not
  // push a screen further and further away from its neighbors.
  if (device !== 'none') Object.assign(frame, original)
  fitScreen(frame, others, size.w, size.h)
  frame.w = size.w
  frame.h = size.h
  if (device === 'none') return
  if (frame.w === original.w && frame.h === original.h) delete frame.deviceLayout
  else frame.deviceLayout = { original, fitted: geometry(frame) }
}

// Keep a row of prototype screens in reading order. Count the metal base
// and buttons in the gap, without touching neighboring frame positions.
function fitScreen(frame: Board, others: Board[], width: number, height: number) {
  const { x, y, w, h } = frame
  if (width <= w && height <= h) return
  const gap = 72
  const bounds = (f: Board) => {
    const rim = deviceMetrics(f)?.outset
    return {
      left: f.x - (rim?.left ?? 0),
      right: f.x + f.w + (rim?.right ?? 0),
      top: f.y - (rim?.top ?? 0),
      bottom: f.y + f.h + (rim?.bottom ?? 0),
    }
  }
  const peers = others.map(bounds)
  const target = bounds({ ...frame, w: width, h: height, x: 0, y: 0 })
  const free = (a: number, b: number, margin: number) =>
    peers.every(
      (p) =>
        a + target.right + margin <= p.left ||
        a + target.left - margin >= p.right ||
        b + target.bottom + margin <= p.top ||
        b + target.top - margin >= p.bottom,
    )
  if (free(x, y, 0)) return
  // Leave intentionally overlapping layouts alone.
  if (others.some((f) => x < f.x + f.w && x + w > f.x && y < f.y + f.h && y + h > f.y)) return

  const sameRow = others.filter((f) => Math.abs(f.y - y) < 2)
  const slots = peers.flatMap((p) => [
    [p.left - target.right - gap, y],
    [p.right - target.left + gap, y],
    [x, p.top - target.bottom - gap - 70],
    [x, p.bottom - target.top + gap + 70],
  ])
  const distance = ([a, b]: number[]) => Math.abs(a - x) + Math.abs(b - y)
  const candidates = slots.filter(([a, b]) => free(a, b, gap)).sort((a, b) => distance(a) - distance(b))
  const inRow =
    sameRow.length && candidates.find(([a, b]) => b === y && sameRow.every((f) => a < f.x === x < f.x))
  const position = inRow || candidates[0]
  if (position) [frame.x, frame.y] = position
}
