import { deviceMetrics } from './device-metrics'
import type { Board } from './model'

export type CanvasView = { x: number; y: number; z: number }

export const MAX_LIVE_IFRAMES = 16
export const MOUNT_MARGIN = 300
export const UNMOUNT_MARGIN = 420
const LOD_MIN_SCREEN_PX = 96

export type BoardLodMeta = {
  bg: string
  accent: string
  dark: boolean
  heading: string
}

const lodCache = new Map<string, BoardLodMeta>()
const MAX_LOD_CACHE = 600
const MAX_LOD_SOURCE = 64 * 1024

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '')
  if (clean.length !== 3 && clean.length !== 6) return false
  const full = clean.length === 3 ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2] : clean
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false
  return 0.299 * r + 0.587 * g + 0.114 * b < 110
}

// Fast regex-only visual summary for distant/zoomed-out LOD cards (zero DOMParser).
export function extractBoardLod(html: string): BoardLodMeta {
  // Avoid hashing and retaining hundreds of multi-megabyte documents in
  // the overview. A mounted card also memoizes its own summary.
  const cacheable = html.length <= MAX_LOD_SOURCE
  const cached = cacheable && lodCache.get(html)
  if (cached) return cached
  const headSlice = html.slice(0, 6000)
  const bgMatch =
    headSlice.match(
      /body[^{]*\{[^}]*background(?:-color)?\s*:\s*(#[0-9a-fA-F]{3,8}|rgb[a]?\([^)]+\)|hsl[a]?\([^)]+\))/i,
    ) ??
    headSlice.match(/--(?:bg|background|surface|canvas)\s*:\s*(#[0-9a-fA-F]{3,8})/i) ??
    headSlice.match(
      /<body[^>]*style=["'][^"']*background(?:-color)?\s*:\s*(#[0-9a-fA-F]{3,8}|rgb[a]?\([^)]+\))/i,
    )
  const accentMatch =
    headSlice.match(/--(?:accent|primary|brand)\s*:\s*(#[0-9a-fA-F]{3,8})/i) ??
    headSlice.match(/background(?:-color)?\s*:\s*(#[0-9a-fA-F]{6})\b/i)
  const headingMatch = html.slice(0, MAX_LOD_SOURCE).match(/<h[12][^>]*>([\s\S]{1,120}?)<\/h[12]>/i)
  const heading = headingMatch
    ? headingMatch[1]
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 48)
    : ''
  const bg = bgMatch?.[1] || '#ffffff'
  const accent = accentMatch?.[1] || '#2f6fed'
  const meta: BoardLodMeta = {
    bg,
    accent,
    dark: bg.startsWith('#') ? isDarkHex(bg) : false,
    heading,
  }
  if (!cacheable) return meta
  if (lodCache.size >= MAX_LOD_CACHE) {
    const first = lodCache.keys().next().value
    if (first !== undefined) lodCache.delete(first)
  }
  lodCache.set(html, meta)
  return meta
}

export function boardScreenBounds(frame: Board, view: CanvasView) {
  const outset = deviceMetrics(frame)?.outset
  const left = view.x + (frame.x - (outset?.left ?? 0)) * view.z
  const top = view.y + (frame.y - (outset?.top ?? 0)) * view.z
  const right = view.x + (frame.x + frame.w + (outset?.right ?? 0)) * view.z
  const bottom = view.y + (frame.y + frame.h + (outset?.bottom ?? 0)) * view.z
  return { left, top, right, bottom }
}

export function intersectsViewport(
  frame: Board,
  view: CanvasView,
  w: number,
  h: number,
  margin: number,
): boolean {
  if (!w || !h) return false
  const { left, top, right, bottom } = boardScreenBounds(frame, view)
  return left <= w + margin && top <= h + margin && right >= -margin && bottom >= -margin
}

export type CanvasVisibilityPlan = {
  eager: boolean
  mounted: Board[]
  liveIds: Set<string>
  visibleOrder: string[]
  zoomLimit: number
}

// Decide which boards stay in the DOM (with hysteresis) and which get live
// iframes within a strict concurrency budget so 100-500+ screens stay fluid.
export function planCanvasVisibility(
  all: readonly Board[],
  activeId: string,
  view: CanvasView,
  w: number,
  h: number,
  prevMounted: ReadonlySet<string>,
  prevLive: ReadonlySet<string>,
  pinnedId?: string,
  maxLive = MAX_LIVE_IFRAMES,
): CanvasVisibilityPlan {
  // Dense pages need both viewport culling and staggered iframe creation,
  // even when a design has only a handful of screens.
  if (all.length <= 8 && all.reduce((n, f) => n + f.html.length, 0) <= 256 * 1024) {
    const liveIds = new Set(all.map((f) => f.id))
    return { eager: true, mounted: [...all], liveIds, visibleOrder: all.map((f) => f.id), zoomLimit: 2 }
  }

  const mounted: Board[] = []
  const scored: { id: string; tiny: boolean; priority: number }[] = []
  let tinyOverviewCount = 0
  let largest = 0
  const cx = w / 2
  const cy = h / 2

  for (const frame of all) {
    const isActive = frame.id === activeId
    const isPinned = frame.id === pinnedId
    // The first pass has no measured viewport yet. Avoid calculating the
    // hardware outsets for every offscreen device at a provisional scale.
    if ((!w || !h) && !isActive && !isPinned) continue
    const margin = prevMounted.has(frame.id) ? UNMOUNT_MARGIN : MOUNT_MARGIN
    const bounds = boardScreenBounds(frame, view)
    const near =
      bounds.left <= w + margin &&
      bounds.top <= h + margin &&
      bounds.right >= -margin &&
      bounds.bottom >= -margin
    if (!isActive && !isPinned && !near) continue

    mounted.push(frame)
    const size = Math.max(frame.w, frame.h) * view.z
    largest = Math.max(largest, size)
    const small = size < LOD_MIN_SCREEN_PX
    if (small) tinyOverviewCount++
    const tiny = small && !isActive && !isPinned
    // Tiny cards only qualify for live previews when the whole set fits.
    if (tiny && mounted.length > maxLive) continue
    const onScreen = bounds.left <= w && bounds.top <= h && bounds.right >= 0 && bounds.bottom >= 0
    const fx = (bounds.left + bounds.right) / 2
    const fy = (bounds.top + bounds.bottom) / 2
    const dist = Math.hypot(fx - cx, fy - cy)

    // Lower priority number = mounted first as a live iframe.
    let priority = dist
    if (isActive) priority = -1e9
    else if (isPinned) priority = -5e8
    else if (tiny) priority = 1e9 + dist
    else {
      if (!onScreen) priority += 1e6
      if (prevLive.has(frame.id)) priority -= 120
    }
    scored.push({ id: frame.id, tiny, priority })
  }

  scored.sort((a, b) => a.priority - b.priority)

  // At overview zoom where many screens are tiny (<96px), cap live iframes tightly
  // so zooming out to fit 300 screens never mounts dozens of browsing contexts.
  const effectiveBudget =
    tinyOverviewCount > maxLive ? Math.min(4, maxLive) : Math.min(maxLive, scored.length)

  const liveIds = new Set<string>()
  const visibleOrder: string[] = []
  for (const item of scored) {
    const isActive = item.id === activeId
    const isPinned = item.id === pinnedId
    const allowLive =
      isActive || isPinned || (liveIds.size < effectiveBudget && (!item.tiny || mounted.length <= maxLive))
    if (allowLive) {
      liveIds.add(item.id)
      visibleOrder.push(item.id)
    }
  }

  // Avoid rescaling hundreds of tiny cards in React just as a pinch passes
  // 2×. Keep the compositor scale bounded, and refresh before any such card
  // gets larger than a regular thumbnail scaled by the usual 2× allowance.
  const zoomLimit =
    mounted.length > maxLive && largest < LOD_MIN_SCREEN_PX
      ? Math.min(4, (2 * LOD_MIN_SCREEN_PX) / largest)
      : 2
  return { eager: false, mounted, liveIds, visibleOrder, zoomLimit }
}

// Spatially filter peer frames for guide snapping when a design has hundreds of boards.
export function nearbyPeers(target: Board, all: readonly Board[], maxPeers = 48): Board[] {
  if (all.length <= maxPeers + 1) return all.filter((f) => f.id !== target.id)
  const cx = target.x + target.w / 2
  const cy = target.y + target.h / 2
  const candidates: { frame: Board; dist: number }[] = []
  for (const frame of all) {
    if (frame.id === target.id) continue
    const dx = frame.x + frame.w / 2 - cx
    const dy = frame.y + frame.h / 2 - cy
    candidates.push({ frame, dist: dx * dx + dy * dy })
  }
  candidates.sort((a, b) => a.dist - b.dist)
  return candidates.slice(0, maxPeers).map((c) => c.frame)
}
