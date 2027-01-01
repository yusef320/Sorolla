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
  const cached = lodCache.get(html)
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
  const headingMatch = html.match(/<h[12][^>]*>([\s\S]{1,120}?)<\/h[12]>/i)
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
  mounted: Board[]
  liveIds: Set<string>
  visibleOrder: string[]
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
  if (all.length <= 8) {
    const liveIds = new Set(all.map((f) => f.id))
    return { mounted: [...all], liveIds, visibleOrder: all.map((f) => f.id) }
  }

  const mounted: Board[] = []
  const scored: { board: Board; dist: number; onScreen: boolean; priority: number }[] = []
  const cx = w / 2
  const cy = h / 2

  for (const frame of all) {
    const isActive = frame.id === activeId
    const isPinned = frame.id === pinnedId
    const margin = prevMounted.has(frame.id) ? UNMOUNT_MARGIN : MOUNT_MARGIN
    const near = intersectsViewport(frame, view, w, h, margin)
    if (!isActive && !isPinned && !near) continue

    mounted.push(frame)
    const bounds = boardScreenBounds(frame, view)
    const onScreen = bounds.left <= w && bounds.top <= h && bounds.right >= 0 && bounds.bottom >= 0
    const fx = (bounds.left + bounds.right) / 2
    const fy = (bounds.top + bounds.bottom) / 2
    const dist = Math.hypot(fx - cx, fy - cy)
    const screenSize = Math.max(frame.w, frame.h) * view.z
    const tiny = screenSize < LOD_MIN_SCREEN_PX && !isActive && !isPinned

    // Lower priority number = mounted first as a live iframe.
    let priority = dist
    if (isActive) priority = -1e9
    else if (isPinned) priority = -5e8
    else if (tiny) priority = 1e9 + dist
    else {
      if (!onScreen) priority += 1e6
      if (prevLive.has(frame.id)) priority -= 120
    }
    scored.push({ board: frame, dist, onScreen, priority })
  }

  scored.sort((a, b) => a.priority - b.priority)

  // At overview zoom where many screens are tiny (<96px), cap live iframes tightly
  // so zooming out to fit 300 screens never mounts dozens of browsing contexts.
  const tinyOverviewCount = scored.reduce(
    (n, item) => n + (Math.max(item.board.w, item.board.h) * view.z < LOD_MIN_SCREEN_PX ? 1 : 0),
    0,
  )
  const effectiveBudget =
    tinyOverviewCount > maxLive ? Math.min(4, maxLive) : Math.min(maxLive, scored.length)

  const liveIds = new Set<string>()
  const visibleOrder: string[] = []
  for (const item of scored) {
    const isActive = item.board.id === activeId
    const isPinned = item.board.id === pinnedId
    const screenSize = Math.max(item.board.w, item.board.h) * view.z
    const allowLive =
      isActive ||
      isPinned ||
      (liveIds.size < effectiveBudget && (screenSize >= LOD_MIN_SCREEN_PX || scored.length <= maxLive))
    if (allowLive) {
      liveIds.add(item.board.id)
      visibleOrder.push(item.board.id)
    }
  }

  return { mounted, liveIds, visibleOrder }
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
