import { answered } from './model'
import { CanvasNotes } from './CanvasNotes'
import { drag } from './canvas-drag'
import { sample } from './sketches'
import { canvasAnnotations } from './claude-design/canvas-index'
import { preparePrototype, anchor, adaptViewport } from './prototype'
import { LiveBoard } from './claude-design/LiveBoard'
import { useThumbnail } from './thumbnail-visibility'
import { registerViewport } from './rendered-views'
import { extractBoardLod, nearbyPeers, planCanvasVisibility } from './canvas-virtualization'
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as Pointer,
} from 'react'
import {
  History,
  ArrowDownToLine,
  SlidersHorizontal,
  Copy,
  Maximize2,
  Play,
  Square,
  ArrowLeft,
  Trash2,
  ArrowUp,
  ArrowDown,
  Plus,
  Pause,
  RotateCcw,
  LockKeyhole,
} from 'lucide-react'
import { usePreferences } from './preferences'
import { distances, snapMove, type Box, type Guide } from './guides'
import { shapeBox, shapeClip } from './shapes'
import { groupIds, isLocked, moveLayers, prepareTranslate, runLayerAction, selectedIds } from './layers'
import { LayerMenu, type LayerContext } from './LayerMenu'
import { Device } from './Device'
import { devicesAllowed, deviceMetrics, phoneViewport } from './device-metrics'
import { unitName } from './design-tools'
import './layers.css'
export { translate } from './layers'
import './guides.css'
import './canvas-motion.css'
import { Btn, Field, Menu, Down } from './ui'
import { applyBrand, systemFor } from './brand'
import { edit, notice, fail } from './store'
import {
  clamp,
  registerStaticLayers,
  inspectHTML,
  getElement,
  modify,
  normalize,
  parse,
  renderHTML,
  size,
  textOnly,
  uid,
} from './html'
import type { Asset, Board, Design, Target } from './model'
import { board, layouts, slideBoard } from './templates'
export type Tool = 'select' | 'pan' | 'text' | 'frame' | 'comment' | 'pencil' | 'eraser' | 'shape' | 'note'
export type View = { x: number; y: number; z: number }
export type Point = { x: number; y: number }
export type TextRequest = { id: string; value: string; create?: Point }
export type CommentRequest = { id: string; x: number; y: number; pin?: string; at?: Point }
export const linear = (d: Design) => ['slides', 'document', 'brief', 'motion', 'animation'].includes(d.kind)
type Props = {
  d: Design
  b: Board
  assets: Asset[]
  tool: Tool
  selectTool: (tool: Tool) => void
  selection?: Target
  layers: string[]
  select: (id: string, node?: string, layers?: string[]) => void
  preview: (id: string) => void
  reset: number
  focus?: string
  action: (type: string, id: string) => void
  write: (t: TextRequest) => void
  comment: (t: CommentRequest) => void
  inspect: boolean
  color: string
  shape: string
  stroke?: number
}
function useSpace() {
  const ref = useRef<HTMLDivElement>(null)
  const [space, set] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current!
    const resize = () => {
      const w = el.clientWidth,
        h = el.clientHeight
      set((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, ...space }
}
function rect(el: Element) {
  const { x, y, width, height } = el.getBoundingClientRect()
  return { left: x, top: y, width, height }
}
function layerBox(el: Element): Box {
  const { x, y, width: w, height: h } = el.getBoundingClientRect()
  return { x, y, w, h }
}
function union(nodes: HTMLElement[]) {
  const boxes = nodes.map(layerBox)
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  }
}
function hitLayer(node?: Element | null) {
  return node?.closest<HTMLElement>('svg') ?? node?.closest<HTMLElement>('[data-s]')
}
// Capture the layout once per gesture, excluding invisible descendants, SVG
// internals and unrelated nested groups that would make every drag sticky.
function geometry(nodes: HTMLElement[], board: Board) {
  const el = nodes[0]
  const peers: Box[] = []
  const containers: Box[] = [{ x: 0, y: 0, w: board.w, h: board.h }]
  const parent = el.parentElement
  const excluded = new Set<Element>()
  for (const layer of nodes) {
    for (let child: Element | null = layer; child && child !== parent; child = child.parentElement) {
      if (excluded.has(child)) break
      excluded.add(child)
    }
  }
  if (parent && parent !== el.ownerDocument.body) containers.push(layerBox(parent))
  for (const node of parent?.children ?? []) {
    if (excluded.has(node) || !node.hasAttribute('data-s')) continue
    const box = layerBox(node)
    if (
      !box.w ||
      !box.h ||
      box.x >= board.w ||
      box.y >= board.h ||
      box.x + box.w <= 0 ||
      box.y + box.h <= 0
    )
      continue
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    peers.push(box)
  }
  return { peers, containers }
}

function Guides({ lines, view }: { lines: Guide[]; view: View }) {
  if (!lines.length) return null
  const pixel = (n: number) => Math.floor(n) + 0.5
  const labels: React.ReactNode[] = []
  const placed: { x: number; y: number; width: number }[] = []
  const paths = lines.map(({ kind, axis, at, start, end }, i) => {
    const horizontal = axis === 'x'
    const a = pixel(view[axis] + start * view.z),
      b = pixel(view[axis] + end * view.z)
    const fixed = pixel((horizontal ? view.y : view.x) + at * view.z)
    const point = (v: number, offset = 0) => (horizontal ? [v, fixed + offset] : [fixed + offset, v])
    let path = 'M' + point(a) + 'L' + point(b)
    if (kind !== 'extension') {
      for (const v of [a, b]) path += 'M' + point(v, -3) + 'L' + point(v, 3)
      if (kind !== 'align') {
        const label = String(Math.round((end - start) * 10) / 10)
        const width = label.length * 7 + 10
        // Alternate sides when two badges would overlap at low zoom.
        const offset = horizontal ? -14 : width / 2 + 6
        const candidates = [offset, -offset, offset * 2.6, -offset * 2.6]
        if (b - a > (horizontal ? width + 8 : 26)) candidates.unshift(0)
        const [x, y] =
          candidates
            .map((d) => point((a + b) / 2, d))
            .find(([x, y]) =>
              placed.every((p) => Math.abs(p.x - x) > (width + p.width) / 2 + 2 || Math.abs(p.y - y) > 20),
            ) ?? point((a + b) / 2, offset)
        placed.push({ x, y, width })
        labels.push(
          <g key={i} transform={'translate(' + x + ',' + y + ')'}>
            <rect x={-width / 2} y={-9} width={width} height={18} rx={4} />
            <text y={4}>{label}</text>
          </g>,
        )
      }
    }
    return (
      <g data-guide={kind} key={i}>
        <path d={path} />
      </g>
    )
  })
  return (
    <svg className="smart-guides" aria-hidden="true">
      {paths}
      {labels}
    </svg>
  )
}
export function inline(b: Board, id: string, fn: (el: HTMLElement) => void) {
  edit((d) =>
    modify(
      d.frames.find((f) => f.id === b.id)!,
      id,
      (node) => {
        if (isLocked(node)) return notice('Unlock this layer before editing it.')
        fn(node)
      },
    ),
  )
}
export function addLayer(b: Board, markup: string, at?: Point) {
  const doc = parse(b.html),
    id = uid()
  const temp = doc.createElement('template')
  temp.innerHTML = markup
  const element = temp.content.firstElementChild as HTMLElement
  element.dataset.s = id
  if (at)
    Object.assign(element.style, {
      position: 'absolute',
      left: Math.round(at.x) + 'px',
      top: Math.round(at.y) + 'px',
      zIndex: '10',
    })
  doc.body.append(element)
  b.html = doc.documentElement.outerHTML
  return id
}
function guidesEqual(a: Guide[], b: Guide[]) {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i],
      y = b[i]
    if (x.axis !== y.axis || x.kind !== y.kind || x.at !== y.at || x.start !== y.start || x.end !== y.end)
      return false
  }
  return true
}

const BoardLodCard = memo(function BoardLodCard({ b }: { b: Board }) {
  const meta = useMemo(() => extractBoardLod(b.html), [b.html])
  return (
    <div
      className="board-lod"
      style={{ background: meta.bg, color: meta.dark ? '#f4f5f7' : '#1b1d22' }}
      aria-hidden="true"
    >
      <div className="board-lod-accent" style={{ background: meta.accent }} />
      <div className="board-lod-title">{meta.heading || b.name}</div>
      <div className="board-lod-bars">
        <i style={{ width: '88%' }} />
        <i style={{ width: '72%' }} />
        <i style={{ width: '58%' }} />
      </div>
      <div className="board-lod-meta">
        {b.w} × {b.h}
      </div>
    </div>
  )
})

export const FrameView = memo(function FrameView({
  b,
  assets,
  load,
  preview = false,
}: {
  b: Board
  assets: Asset[]
  load?: (doc: Document) => void
  preview?: boolean
}) {
  const html = useMemo(() => renderHTML(b, assets), [b.html, assets])
  const displayed = useRef(b.id)
  const previous = useRef({ id: b.id, source: b.html, html })
  const frame = useRef<HTMLIFrameElement>(null)
  const scrolled = useRef({ top: 0, left: 0 })
  // An edit replaces srcdoc. The outgoing page is still here on commit, so
  // keep the reader's place in a long page instead of jumping to the top.
  useLayoutEffect(() => {
    const iframe = frame.current
    const page = iframe?.contentDocument?.documentElement
    scrolled.current =
      page && displayed.current === b.id
        ? { top: page.scrollTop, left: page.scrollLeft }
        : { top: 0, left: 0 }
    // Duplicated slides and edits stripped by sanitization can produce the
    // same srcdoc. React skips that write, leaving hit testing on the old
    // page identity. Keep the iframe but request the missing navigation.
    const last = previous.current
    if (iframe && last.html === html && (last.id !== b.id || last.source !== b.html)) iframe.srcdoc = html
    previous.current = { id: b.id, source: b.html, html }
  }, [html, b.id, b.html])
  return (
    <iframe
      ref={frame}
      referrerPolicy="no-referrer"
      sandbox="allow-same-origin"
      title={b.name}
      tabIndex={preview ? 0 : -1}
      width={b.w}
      height={b.h}
      srcDoc={html}
      onLoad={(e) => {
        const doc = e.currentTarget.contentDocument
        if (!doc) return
        registerViewport(doc, b)
        if (!preview) doc.documentElement.setAttribute('data-s-editing', '')
        else preparePrototype(doc)
        if (displayed.current !== b.id && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          // Keep the frame geometry and hit targets stationary, even mid-turn.
          e.currentTarget.getAnimations().forEach((a) => a.cancel())
          e.currentTarget.animate([{ opacity: 0.84 }, { opacity: 1 }], {
            duration: preview ? 135 : 95,
            easing: 'ease-out',
          })
        }
        displayed.current = b.id
        const { top, left } = scrolled.current
        if (top || left) doc.documentElement.scrollTo({ top, left, behavior: 'instant' })
        load?.(doc)
      }}
    />
  )
})
// Keep the full row and its accessible keyboard target in the document,
// but only allocate browsing contexts for thumbnails near the viewport.
export const LazyFrameView = memo(function LazyFrameView({ b, assets }: { b: Board; assets: Asset[] }) {
  const { box, visible } = useThumbnail<HTMLDivElement>()
  return (
    <div ref={box} style={{ width: b.w, height: b.h }}>
      {visible && <FrameView b={b} assets={assets} />}
    </div>
  )
})
// Scale the actual page, never the document viewport. Container units keep
// the miniature in sync during panel resizing without any React layout work.
export const Artwork = memo(function Artwork({ b, assets }: { b: Board; assets: Asset[] }) {
  return (
    <div className="artwork" aria-hidden="true">
      <div
        style={{
          width: b.w,
          height: b.h,
          transform: `translate(-50%, -50%) scale(min(100cqw / ${b.w}px, 100cqh / ${b.h}px))`,
        }}
      >
        <LazyFrameView b={b} assets={assets} />
      </div>
    </div>
  )
})
type Motion = { time: number; playing: boolean }
type BoardOptions = Omit<Props, 'b' | 'reset' | 'focus'> & { b?: Board }
type Gestures = { pan: (e: Pointer) => void; marquee: (e: Pointer, frame?: Board) => void }
const BoardView = memo(function BoardView({
  p,
  tool,
  b,
  view,
  liveViewRef,
  commitView,
  gestures,
  snap,
  showPins,
  guides,
  motion,
  pinOffset,
  positions,
  measuring,
  context,
  live,
  onPromote,
}: {
  p: BoardOptions
  tool: Tool
  b: Board
  view: View
  liveViewRef: MutableRefObject<View>
  commitView: () => void
  gestures: MutableRefObject<Gestures>
  snap: number
  showPins: boolean
  guides: boolean
  motion: Motion
  pinOffset: number
  positions: Map<string, Point>
  measuring: boolean
  context: (value: LayerContext) => void
  live: boolean
  onPromote: (id: string) => void
}) {
  const { d, assets, select, selection, action } = p
  const shape = Object.hasOwn(shapeClip, p.shape) ? p.shape : 'rectangle'
  const stroke = clamp(p.stroke ?? 5, 0.5, 128)
  const align = (n: number) => Math.round(n / snap) * snap
  const boardRef = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const [page, load] = useState<{ doc: Document; id: string; html: string }>(),
    [hover, setHover] = useState(''),
    [draggingBoard, setDraggingBoard] = useState(false),
    [lines, setLines] = useState<Guide[]>([]),
    [draw, setDraw] = useState<ReturnType<typeof shapeBox> | string>()
  const hoverRef = useRef('')
  const linesRef = useRef<Guide[]>([])
  const hoverRafRef = useRef(0)
  const setHoverSafe = useCallback((next: string) => {
    if (hoverRef.current === next) return
    hoverRef.current = next
    setHover(next)
  }, [])
  const setLinesSafe = useCallback((next: Guide[]) => {
    if (guidesEqual(linesRef.current, next)) return
    linesRef.current = next
    setLines(next)
  }, [])
  // Keep the same browsing context across slide changes. Never hit-test an
  // outgoing slide while Chromium is committing the new srcdoc.
  const doc = live && page && page.id === b.id && page.html === b.html ? page.doc : undefined
  useLayoutEffect(() => {
    setHoverSafe('')
    // A thumbnail can remain mounted long after its iframe is evicted.
    if (!live) load(undefined)
  }, [b.id, live, setHoverSafe])
  useEffect(
    () => () => {
      cancelAnimationFrame(hoverRafRef.current)
    },
    [],
  )
  const onLoad = useCallback(
    (doc: Document) => {
      const previous = positions.get(b.id)
      if (previous) {
        doc.documentElement.scrollTo({ left: previous.x, top: previous.y, behavior: 'instant' })
        positions.delete(b.id)
      }
      registerStaticLayers(doc)
      load({ doc, id: b.id, html: b.html })
    },
    [b.id, b.html, positions],
  )
  useLayoutEffect(() => {
    if (!doc || linear(d)) return
    return () => {
      if (!doc.defaultView) return
      const { scrollLeft: x, scrollTop: y } = doc.documentElement
      if (x || y) positions.set(b.id, { x, y })
    }
  }, [doc, b.id, positions, d.kind])
  const active = b.id === p.b?.id,
    selected = selection?.frame === b.id ? selection.id : ''
  const [trail, navigate] = useState<{ id: string; hash: string }[]>([])
  const step = trail.at(-1)
  const playing = active && step && tool === 'select' && !selected && d.frames.find((f) => f.id === step.id)
  const liveFrame = useMemo(
    () => (playing ? { ...playing, w: b.w, h: b.h } : undefined),
    [playing, b.w, b.h],
  )
  const stop = () => navigate([])
  const back = () => navigate((path) => path.slice(0, -1))
  const go = (index: number, hash = '') => {
    const next = d.frames[index]
    if (next) navigate((path) => [...path.slice(-63), { id: next.id, hash }])
  }
  useLayoutEffect(() => {
    if (!playing) {
      if (step) stop()
      return
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('.preview,.veil')) {
        event.preventDefault()
        stop()
      }
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [playing, step])
  const ids = useMemo(
    () => (selected ? (p.layers.includes(selected) ? p.layers : [selected]) : []),
    [selected, p.layers],
  )
  const choose = (next: string[]) => select(b.id, next[0], next)
  const { z } = view
  const [layoutTick, measure] = useState(0)
  useEffect(() => {
    if (!doc?.body || !doc.defaultView) return
    let cancelled = false
    const fn = () => {
      if (!cancelled) measure((n) => n + 1)
    }
    const ro = new ResizeObserver(fn)
    ro.observe(doc.body)
    doc.fonts.ready?.then(fn)
    doc.addEventListener('scroll', fn, true)
    return () => {
      cancelled = true
      ro.disconnect()
      doc.removeEventListener('scroll', fn, true)
    }
  }, [doc])
  useLayoutEffect(() => {
    if (!doc?.defaultView) return
    doc.documentElement.toggleAttribute(
      'data-s-editing',
      !['motion', 'animation'].includes(d.kind) || (!motion.playing && motion.time === 0),
    )
    if (['motion', 'animation'].includes(d.kind))
      for (const a of doc.getAnimations()) {
        if (a.id === 'sorolla-user-preview') continue
        a.pause()
        a.currentTime = motion.time * 1000
      }
  }, [doc, motion.playing, motion.time, d.kind])
  const target = useCallback((id: string) => (id && doc ? getElement(doc, id) : null), [doc])
  const hit = (e: React.MouseEvent | { clientX: number; clientY: number }, deep = false) => {
    const r = surface.current!.getBoundingClientRect()
    const currentZ = liveViewRef.current.z || z
    const x = (e.clientX - r.left) / currentZ,
      y = (e.clientY - r.top) / currentZ
    const node = hitLayer(doc?.elementFromPoint(x, y)) ?? doc?.body
    const group = node?.closest<HTMLElement>('[data-s-group]')
    const lock = node?.closest<HTMLElement>('[data-s-locked=true]')
    const el = tool === 'select' ? (lock ?? (deep ? node : (group ?? node))) : node
    return { x, y, el, id: el?.dataset.s, node }
  }
  const leaveSurface = () => {
    cancelAnimationFrame(hoverRafRef.current)
    setHoverSafe('')
  }
  const move = (e: Pointer) => {
    if (!live) {
      // Skip transient crossings on the way to another board. Clicks still
      // promote immediately in start(), even before the next paint.
      if (!e.buttons && tool !== 'pan') {
        cancelAnimationFrame(hoverRafRef.current)
        hoverRafRef.current = requestAnimationFrame(() => onPromote(b.id))
      }
      return
    }
    if (
      !doc ||
      tool === 'pan' ||
      tool === 'frame' ||
      tool === 'shape' ||
      tool === 'pencil' ||
      tool === 'eraser' ||
      e.buttons
    )
      return
    const clientX = e.clientX
    const clientY = e.clientY
    const metaKey = e.metaKey
    cancelAnimationFrame(hoverRafRef.current)
    hoverRafRef.current = requestAnimationFrame(() => {
      if (!surface.current) return
      const { id } = hit({ clientX, clientY }, metaKey)
      setHoverSafe(id || '')
    })
  }
  function contextMenu(e: React.MouseEvent) {
    e.preventDefault()
    e.stopPropagation()
    commitView()
    if (!live) onPromote(b.id)
    if (!doc) return
    const { x, y, el, id, node } = hit(e)
    // Keep the browser's paint order, then add non-hit-testable containers.
    const options = new Set<string>()
    for (const element of doc.elementsFromPoint(x, y)) {
      const layer = hitLayer(element)
      if (layer?.dataset.s && layer !== doc.body) options.add(layer.dataset.s)
    }
    for (
      let ancestor = node?.parentElement;
      ancestor && ancestor !== doc.body;
      ancestor = ancestor.parentElement
    )
      if (ancestor.dataset.s) options.add(ancestor.dataset.s)
    if (!el || el === doc.body || !id) choose([])
    else if (!ids.includes(id) && !ids.some((i) => target(i)?.contains(node ?? null)))
      choose(groupIds(doc, id))
    context({ frame: b.id, x: e.clientX, y: e.clientY, ids: [...options] })
  }
  // Use the same transform for drag previews and committed positions.
  // Switching to layout offsets on release rounds fractional zoom coordinates.
  const origin = linear(d) ? { x: 0, y: 0 } : b
  const placement = (zoom: number, dx = 0, dy = 0) =>
    `translate(${(origin.x + dx) * zoom}px, ${(origin.y + dy) * zoom}px)`
  function moveItem(e: Pointer, layers: string[] = [], collapse?: string[]) {
    commitView()
    const nodes = layers.map(target).filter((el): el is HTMLElement => !!el)
    if (layers.length && (!nodes.length || nodes.some(isLocked))) return
    const original = nodes.map((el) => el.getAttribute('style'))
    let place: ReturnType<typeof prepareTranslate>[] | undefined
    let previewing = false
    let scene: { peers: Box[]; containers: Box[] } | undefined
    let frameRaf = 0
    let latest: { dx: number; dy: number; free: boolean } | undefined
    const box = nodes.length ? union(nodes) : b
    const activeZ = liveViewRef.current.z || z
    setHoverSafe('')
    function position(x: number, y: number, free: boolean) {
      if (Math.abs(x) + Math.abs(y) < 3) return { move: { x: 0, y: 0 }, lines: [] as Guide[] }
      const integer = free ? Math.round : align
      if (!guides || free)
        return { move: { x: integer(x / activeZ), y: integer(y / activeZ) }, lines: [] as Guide[] }
      scene ??= nodes.length ? geometry(nodes, b) : { peers: nearbyPeers(b, d.frames), containers: [] }
      return snapMove(box, { x: x / activeZ, y: y / activeZ }, scene.peers, activeZ, snap, scene.containers)
    }
    function restore() {
      if (!previewing) return
      nodes.forEach((el, i) => {
        const style = original[i]
        if (style == null) el.removeAttribute('style')
        else el.setAttribute('style', style)
      })
      previewing = false
    }
    function clear() {
      cancelAnimationFrame(frameRaf)
      frameRaf = 0
      restore()
      if (!nodes.length && boardRef.current) {
        boardRef.current.style.transform = placement(activeZ)
        boardRef.current.style.willChange = ''
      }
      setLinesSafe([])
      setDraggingBoard(false)
    }
    const applyDragFrame = () => {
      frameRaf = 0
      if (!latest) return
      const { dx, dy, free } = latest
      const { move, lines } = position(dx, dy, free)
      setLinesSafe(lines)
      if (nodes.length && doc) {
        if (move.x || move.y) {
          place ??= nodes.map((el) => prepareTranslate(el))
          if (!previewing) for (const el of nodes) el.style.setProperty('transition', 'none', 'important')
          previewing = true
          for (const update of place) update(move.x, move.y)
        } else restore()
      } else if (boardRef.current) {
        if (move.x || move.y) {
          setDraggingBoard(true)
          boardRef.current.style.willChange = 'transform'
          boardRef.current.style.transform = placement(activeZ, move.x, move.y)
        } else {
          boardRef.current.style.transform = placement(activeZ)
        }
      }
    }
    drag(
      e,
      (dx, dy, free) => {
        latest = { dx, dy, free }
        if (!frameRaf) frameRaf = requestAnimationFrame(applyDragFrame)
      },
      (dx, dy, free) => {
        clear()
        const { move } = position(dx, dy, free)
        if (!move.x && !move.y) {
          if (collapse && Math.abs(dx) + Math.abs(dy) < 3) choose(collapse)
          return
        }
        try {
          edit((d) => {
            const frame = d.frames.find((f) => f.id === b.id)!
            if (nodes.length) {
              if (frame.html !== b.html) return
              const detached = parse(frame.html)
              moveLayers(detached, layers, move.x, move.y, doc, true)
              frame.html = normalize(detached.documentElement.outerHTML)
              // Retain the final positions while srcdoc commits the edit.
              nodes.forEach((el, i) => {
                el.style.setProperty('transition', 'none', 'important')
                place?.[i](move.x, move.y)
              })
            } else {
              frame.x += move.x
              frame.y += move.y
            }
          })
        } catch (error) {
          fail(error)
        }
      },
      clear,
    )
  }
  function start(e: Pointer) {
    if (tool === 'pan' || e.button === 1 || e.buttons === 4) return gestures.current.pan(e)
    if (e.button || tool === 'frame') return
    commitView()
    if (!live) {
      e.stopPropagation()
      onPromote(b.id)
      select(b.id)
      if (!linear(d) && tool === 'select') moveItem(e)
      return
    }
    if (!doc) return
    e.stopPropagation()
    if (e.ctrlKey || tool === 'eraser') return
    const { x, y, el, id, node } = hit(e, e.metaKey)
    if (!el || !id) return
    const scroll = doc.documentElement.scrollTop
    const root = el === doc.body
    if (tool === 'select') {
      if (root) {
        gestures.current.marquee(e, b)
        return
      }
      const next = e.metaKey ? [id] : groupIds(doc, id)
      if (e.shiftKey) {
        const picked = ids.includes(id)
          ? ids.filter((i) => !next.includes(i))
          : selectedIds(doc, [...ids, ...next])
        choose(picked)
        return
      }
      // A drag on an existing selection moves the entire set. A click
      // without movement reduces the set to the clicked layer or group.
      if (
        !e.metaKey &&
        ids.some((i) => i === id || target(i)?.contains(node ?? null) || i === node?.dataset.s)
      ) {
        moveItem(
          e,
          ids,
          ids.length > next.length || (ids.length === 1 && next.length === 1 && ids[0] !== id)
            ? next
            : undefined,
        )
      } else {
        choose(next)
        moveItem(e, next)
      }
      return
    }
    select(b.id, root || tool === 'pencil' || tool === 'shape' ? undefined : id)
    if (tool === 'comment') {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      p.comment({
        id,
        at: { x: e.clientX, y: e.clientY },
        x: (x - r.left) / Math.max(1, r.width),
        y: (y - r.top) / Math.max(1, r.height),
      })
      return
    }
    if (tool === 'text') {
      e.preventDefault()
      if (!root && !isLocked(el) && textOnly(el) && (el.textContent || el.tagName === 'INPUT')) {
        p.write({
          id,
          value:
            el.tagName === 'INPUT' ? el.getAttribute('value') || '' : (el.innerText ?? el.textContent!),
        })
        return
      }
      p.write({ id: '', value: '', create: { x, y: y + scroll } })
      return
    }
    if (tool === 'shape') {
      const currentZ = liveViewRef.current.z || z
      const bounds = (dx: number, dy: number, constrain: boolean) => {
        const box = shapeBox(shape, dx / currentZ, dy / currentZ, constrain)
        return { ...box, x: x + box.x, y: y + box.y }
      }
      let raf = 0
      let pendingShape: ReturnType<typeof bounds> | undefined
      drag(
        e,
        (dx, dy, _, constrain) => {
          pendingShape = bounds(dx, dy, constrain)
          if (!raf)
            raf = requestAnimationFrame(() => {
              raf = 0
              if (pendingShape) setDraw(pendingShape)
            })
        },
        (dx, dy, _, constrain) => {
          cancelAnimationFrame(raf)
          const box = bounds(dx, dy, constrain)
          const markup = `<div data-shape="${shape}" style="width:${box.width}px;height:${box.height}px;background:${p.color};border-radius:${shape === 'ellipse' ? '50%' : '0'};clip-path:${shapeClip[shape]}"></div>`
          let layer = ''
          edit((d) => {
            layer = addLayer(
              d.frames.find((f) => f.id === b.id)!,
              markup,
              {
                x: box.x,
                y: box.y + scroll,
              },
            )
          })
          setDraw(undefined)
          select(b.id, layer)
          p.selectTool('select')
        },
        () => {
          cancelAnimationFrame(raf)
          setDraw(undefined)
        },
      )
      return
    }
    if (tool === 'pencil') {
      // Round joins and a subpixel sample grid keep fine lines smooth when
      // editing at high zoom. A tap produces one round dot.
      const currentZ = liveViewRef.current.z || z
      const points: [number, number][] = []
      const scrollX = doc.documentElement.scrollLeft
      let preview = ''
      let raf = 0
      function append(dx: number, dy: number) {
        const px = Math.round((x + dx / currentZ) * 10) / 10
        const py = Math.round((y + dy / currentZ) * 10) / 10
        const last = points.at(-1)
        if (last && last[0] === px && last[1] === py) return
        points.push([px, py])
        preview += px + ',' + py + ' '
      }
      append(0, 0)
      setDraw(preview + preview)
      drag(
        e,
        (dx, dy) => {
          append(dx, dy)
          if (!raf)
            raf = requestAnimationFrame(() => {
              raf = 0
              setDraw(points.length === 1 ? preview + preview : preview)
            })
        },
        (dx, dy) => {
          cancelAnimationFrame(raf)
          append(dx, dy)
          if (points.length === 1) points.push(points[0])
          const center = (axis: 0 | 1) => {
            const values = sample(points, 128).map((point) => point[axis])
            return (Math.min(...values) + Math.max(...values)) / 2
          }
          const layers = new Set<string>()
          for (const [px, py] of [[center(0), center(1)], ...sample(points, 8)]) {
            const element = hitLayer(doc.elementFromPoint(px, py))
            if (element?.dataset.s && element !== doc.body) layers.add(element.dataset.s)
          }
          const path = sample(points, 2048).map(([px, py]): [number, number] => [px + scrollX, py + scroll])
          edit((d) => {
            const frame = d.frames.find((f) => f.id === b.id)
            if (frame)
              (frame.sketches ??= []).push({
                color: p.color,
                width: stroke,
                points: path,
                layers: [...layers],
              })
          })
          setDraw(undefined)
        },
        () => {
          cancelAnimationFrame(raf)
          setDraw(undefined)
        },
      )
      return
    }
  }
  function frame(e: Pointer) {
    // Let canvas panning start on captions too, without moving the board.
    if (tool === 'pan' || e.button || e.ctrlKey || (e.target as Element).closest('button,input')) return
    e.stopPropagation()
    onPromote(b.id)
    select(b.id)
    if (linear(d)) return
    moveItem(e)
  }
  const [resize, setResize] = useState<{ width: number; height: number }>()
  const chosen = useMemo(() => target(selected), [target, selected])
  const parts = useMemo(() => ids.map(target).filter((el): el is HTMLElement => !!el), [target, ids])
  const multiple = parts.length > 1
  const locked = parts.some(isLocked)
  const hovered = useMemo(() => target(hover), [target, hover])
  const over = hovered === doc?.body ? null : hovered
  // Measure iframe-local rects only when document/selection/hover/layout changes,
  // never on every canvas pan or zoom frame.
  const partRects = useMemo(
    () => (multiple ? parts.map((el) => ({ id: el.dataset.s!, rect: rect(el) })) : []),
    [multiple, parts, layoutTick],
  )
  const bounds = useMemo(() => {
    if (multiple && partRects.length) {
      const left = Math.min(...partRects.map((r) => r.rect.left))
      const top = Math.min(...partRects.map((r) => r.rect.top))
      const right = Math.max(...partRects.map((r) => r.rect.left + r.rect.width))
      const bottom = Math.max(...partRects.map((r) => r.rect.top + r.rect.height))
      return { left, top, width: right - left, height: bottom - top }
    }
    return chosen ? rect(chosen) : { left: 0, top: 0, width: b.w, height: b.h }
  }, [multiple, partRects, chosen, b.w, b.h, layoutTick])
  const overRect = useMemo(() => (over ? rect(over) : undefined), [over, layoutTick])
  const pinRects = useMemo(
    () =>
      showPins && !playing
        ? b.pins.map((pin) => {
            const el = target(pin.target)
            return el ? rect(el) : bounds
          })
        : [],
    [showPins, playing, b.pins, target, bounds, layoutTick],
  )
  const box = resize ? { ...bounds, ...resize } : bounds
  const location = {
    transform: placement(z),
    width: b.w * z,
    height: b.h * z,
  }
  function ruler() {
    if (!p.b || !measuring || !guides || tool !== 'select' || !hover || (!selection && !p.inspect))
      return []
    const world = (frame: Board, layer?: Element | null) => {
      const box = layer ? layerBox(layer) : { x: 0, y: 0, w: frame.w, h: frame.h }
      return linear(d) ? box : { ...box, x: frame.x + box.x, y: frame.y + box.y }
    }
    let from = chosen
    if (!active && selection) {
      const iframe = surface.current
        ?.closest('.canvas')
        ?.querySelector<HTMLIFrameElement>(
          '.board[data-frame="' + CSS.escape(selection.frame) + '"] iframe',
        )
      if (!iframe?.contentDocument) return []
      from = getElement(iframe.contentDocument, selection.id)
    }
    if (selection && !from) return []
    const to = over === from ? (from?.parentElement === doc?.body ? null : from?.parentElement) : over
    return distances(world(p.b, from), world(b, to))
  }
  return (
    <>
      <div
        ref={boardRef}
        data-frame={b.id}
        className={'board' + (draggingBoard ? ' moving' : '')}
        style={location}
      >
        <div
          className="frame-title"
          data-compact={
            !playing &&
            ((!!d.claude?.index && z < 0.35 && (!active || z < 0.1)) ||
              (!linear(d) && d.frames.length > 8 && location.width < 96))
          }
          onPointerDown={frame}
          onPointerMove={(e) => {
            if (!e.buttons) setHoverSafe('#frame')
          }}
          onPointerLeave={() => setHoverSafe('')}
        >
          <span key={b.id} title={b.name} onDoubleClick={() => action('frame-settings', b.id)}>
            {playing ? playing.name : b.name}
          </span>
          {playing && trail.length > 1 && (
            <Btn title="Back in prototype" onClick={back}>
              <ArrowLeft />
            </Btn>
          )}
          {!playing && location.width > 292 && (
            <Btn title="Version history" onClick={() => action('versions', b.id)}>
              <History />
            </Btn>
          )}
          {!playing && location.width > 248 && !['motion', 'animation'].includes(d.kind) && (
            <Btn title={'Duplicate ' + unitName(d.kind).toLowerCase()} onClick={() => action('copy', b.id)}>
              <Copy />
            </Btn>
          )}
          {!playing && location.width > 360 && (
            <Btn title="Export" onClick={() => action('export', b.id)}>
              <ArrowDownToLine />
            </Btn>
          )}
          {devicesAllowed(d.kind) && (playing || location.width >= 50) ? (
            <Btn
              title={playing ? 'Stop interacting' : 'Interact with design'}
              aria-pressed={!!playing}
              onClick={() => {
                if (playing) return stop()
                onPromote(b.id)
                action('interact', b.id)
                navigate([{ id: b.id, hash: '' }])
              }}
            >
              {playing ? <Square fill="currentColor" /> : <Play />}
            </Btn>
          ) : (
            location.width > 170 && (
              <Btn
                title={
                  d.kind === 'slides'
                    ? 'Present from this slide'
                    : 'Preview ' + unitName(d.kind).toLowerCase()
                }
                onClick={() => p.preview(b.id)}
              >
                <Play />
              </Btn>
            )
          )}
          {location.width > 130 && !linear(d) && (
            <Btn
              title={devicesAllowed(d.kind) ? 'Open prototype preview' : 'Focus frame'}
              onClick={() =>
                devicesAllowed(d.kind) ? p.preview(playing ? playing.id : b.id) : action('focus', b.id)
              }
            >
              <Maximize2 />
            </Btn>
          )}
          <Btn title={unitName(d.kind) + ' settings'} onClick={() => action('frame-settings', b.id)}>
            <SlidersHorizontal />
          </Btn>
        </div>
        <div className="paper" style={{ width: b.w, height: b.h, transform: 'scale(' + z + ')' }}>
          {playing && liveFrame ? (
            <div className="canvas-prototype">
              {playing.dc ? (
                <LiveBoard
                  key={playing.id}
                  design={d}
                  frame={liveFrame}
                  assets={assets}
                  go={go}
                  back={trail.length > 1 ? back : undefined}
                  hash={step.hash}
                  onKey={(key) => {
                    if (key === 'Escape') stop()
                  }}
                  onPointer={() => {}}
                />
              ) : (
                <FrameView
                  key={trail.length}
                  b={liveFrame}
                  assets={assets}
                  preview
                  load={(document) => {
                    adaptViewport(document, playing)
                    if (step.hash) anchor(document, step.hash)
                    document.addEventListener('keydown', (event) => {
                      if (event.key === 'Escape') stop()
                    })
                    document.addEventListener('click', (event) => {
                      const link = (event.target as Element).closest<HTMLElement>('[data-go],a[href]')
                      if (!link) return
                      event.preventDefault()
                      if (link.dataset.go) go(Number(link.dataset.go) - 1, link.dataset.goHash)
                      else anchor(document, link.getAttribute('href') || '')
                    })
                  }}
                />
              )}
            </div>
          ) : (
            <>
              {live ? <FrameView b={b} assets={assets} load={onLoad} /> : <BoardLodCard b={b} />}
              <div
                ref={surface}
                className="surface"
                onPointerMove={move}
                onPointerLeave={leaveSurface}
                onPointerDown={start}
                onContextMenu={contextMenu}
                onDoubleClick={(e) => {
                  if (tool !== 'select' || e.shiftKey) return
                  if (!live) {
                    onPromote(b.id)
                    return
                  }
                  const { el, id } = hit(e, true)
                  if (!el || !id || el === doc?.body || isLocked(el)) return
                  choose([id])
                  if (textOnly(el) && (el.textContent || el.tagName === 'INPUT'))
                    p.write({
                      id,
                      value:
                        el.tagName === 'INPUT'
                          ? el.getAttribute('value') || ''
                          : (el.innerText ?? el.textContent!),
                    })
                }}
              />
            </>
          )}
          {devicesAllowed(d.kind) && <Device frame={b} />}
          {multiple &&
            partRects.map(({ id, rect: r }) => (
              <div className="layer-part" key={id} style={{ ...r, outlineWidth: 1 / z }} />
            ))}
          {!playing &&
            overRect &&
            !draw &&
            tool !== 'pencil' &&
            tool !== 'shape' &&
            !ids.includes(hover) && (
              <div className="outline hover" style={{ ...overRect, outlineWidth: 1 / z }} />
            )}
          {draw && typeof draw !== 'string' && (
            <div
              className="drawing"
              style={{
                left: draw.x,
                top: draw.y,
                width: draw.width,
                height: draw.height,
                clipPath: shapeClip[shape],
                borderRadius: shape === 'ellipse' ? '50%' : 0,
                background: p.color,
              }}
            />
          )}
          {!playing && !motion.playing && !!b.sketches?.length && (
            <svg className="sketch-overlay" width={b.w} height={b.h} aria-hidden="true">
              <g
                transform={`translate(${-(doc?.documentElement.scrollLeft ?? 0)} ${-(doc?.documentElement.scrollTop ?? 0)})`}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {b.sketches.map((line, i) => (
                  <g key={i} className="sketch-line">
                    <polyline stroke={line.color} strokeWidth={line.width} points={line.points.join(' ')} />
                    {tool === 'eraser' && (
                      <polyline
                        className="sketch-hit"
                        points={line.points.join(' ')}
                        stroke="transparent"
                        strokeWidth={line.width + 12 / z}
                        onPointerDown={(event) => {
                          if (event.button !== 0) return
                          event.stopPropagation()
                          event.preventDefault()
                          select(b.id)
                          edit((design) => {
                            const frame = design.frames.find((f) => f.id === b.id)
                            if (!frame?.sketches) return
                            frame.sketches.splice(i, 1)
                            if (!frame.sketches.length) delete frame.sketches
                          })
                          if (b.sketches?.length === 1) p.selectTool('pencil')
                        }}
                      />
                    )}
                  </g>
                ))}
              </g>
            </svg>
          )}
          {typeof draw === 'string' && (
            <svg className="drawing" width={b.w} height={b.h}>
              <polyline
                stroke={p.color}
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
                points={draw}
              />
            </svg>
          )}
        </div>
        {!playing && active && tool === 'select' && (selected || p.inspect || resize) && (
          <div
            className={'outline' + (locked ? ' layer-locked' : '') + (multiple ? ' layer-multi' : '')}
            style={{ left: box.left * z, top: box.top * z, width: box.width * z, height: box.height * z }}
          >
            {locked ? (
              <Btn
                title="Unlock selection"
                className="layer-unlock"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => choose(runLayerAction('unlock', b, ids, doc))}
              >
                <LockKeyhole />
              </Btn>
            ) : (
              !multiple && (
                <div
                  className="handle"
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    if (e.button || e.ctrlKey) return
                    commitView()
                    const activeZ = liveViewRef.current.z || z
                    const dim = (dx: number, dy: number) => ({
                      width: Math.max(5, align(bounds.width + dx / activeZ)),
                      height: Math.max(5, align(bounds.height + dy / activeZ)),
                    })
                    let raf = 0
                    let nextDim: { width: number; height: number } | undefined
                    drag(
                      e,
                      (dx, dy) => {
                        nextDim = dim(dx, dy)
                        if (!raf)
                          raf = requestAnimationFrame(() => {
                            raf = 0
                            if (nextDim) setResize(nextDim)
                          })
                      },
                      (dx, dy) => {
                        cancelAnimationFrame(raf)
                        setResize(undefined)
                        // A click on the handle is not a resize.
                        if (Math.abs(dx) + Math.abs(dy) < 3) return
                        const { width, height } = dim(dx, dy)
                        if (chosen)
                          inline(b, selected, (el) =>
                            Object.assign(el.style, {
                              display: 'inline-block',
                              boxSizing: 'border-box',
                              width: width + 'px',
                              height: height + 'px',
                            }),
                          )
                        else
                          edit((d) => {
                            const f = d.frames.find((f) => f.id === b.id)!
                            f.w = size(width)
                            f.h = size(height)
                          })
                      },
                      () => {
                        cancelAnimationFrame(raf)
                        setResize(undefined)
                      },
                    )
                  }}
                />
              )
            )}
            {resize && (
              <span className="readout">
                {box.width} × {box.height}
              </span>
            )}
          </div>
        )}
        {!playing &&
          showPins &&
          b.pins.map((pin, index) => {
            const number = pinOffset + index + 1
            const r = pinRects[index] ?? bounds
            const y = r.top + r.height * pin.y
            if ((b.device === 'iphone' || b.device === 'notch') && (y < 0 || y > b.h)) return null
            return (
              <Btn
                key={pin.id}
                title={pin.body}
                className="pin"
                data-answered={answered(pin) || undefined}
                aria-description={
                  answered(pin) ? 'Answered · ' + pin.replies!.at(-1)!.answer.slice(0, 240) : undefined
                }
                style={{ left: (r.left + r.width * pin.x) * z, top: y * z }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  select(b.id, pin.target)
                  p.comment({
                    id: pin.target,
                    x: pin.x,
                    y: pin.y,
                    pin: pin.id,
                    at: { x: e.clientX, y: e.clientY },
                  })
                }}
              >
                {number}
                {answered(pin) && (
                  <span className="pin-preview" aria-hidden="true">
                    <strong>Answered</strong>
                    <span data-preview={pin.replies!.at(-1)!.answer.slice(0, 240)} />
                  </span>
                )}
              </Btn>
            )
          })}
      </div>
      <Guides
        lines={lines.length ? lines : ruler()}
        view={lines.length && !draggingBoard ? { x: origin.x * z, y: origin.y * z, z } : view}
      />
    </>
  )
})
// Where someone left each canvas. Fitted views are recomputed, not stored.
const MAX_PLACES = 64
type CanvasPlace = { view: View; w: number; h: number; minZoom: number }
const places = new Map<string, CanvasPlace>()
function rememberPlace(id: string, value: CanvasPlace) {
  places.delete(id)
  if (places.size >= MAX_PLACES) {
    const oldest = places.keys().next().value
    if (oldest !== undefined) places.delete(oldest)
  }
  places.set(id, value)
}

export const Canvas = memo(function Canvas(p: Props) {
  const { grid, snap, showPins, guides } = usePreferences()
  const { ref, w, h } = useSpace()
  const { d, b, tool, select, reset, focus } = p
  const [view, setView] = useState<View>({ x: 0, y: 0, z: 0.5 })
  // Pan the whole layer at once. Board geometry and guides stay in scaled
  // world coordinates, so a pan need only render newly visible boards.
  const boardView = useMemo(() => ({ x: 0, y: 0, z: view.z }), [view.z])
  const [space, hold] = useState(false),
    [measuring, setMeasuring] = useState(false),
    [drawing, setDrawing] = useState<React.CSSProperties>(),
    [pinnedBoard, setPinnedBoard] = useState('')
  const [motion, setMotion] = useState<Motion>({ playing: false, time: 0 })
  const started = useRef(0)
  const [context, setContext] = useState<LayerContext>()

  const worldRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const lassoRef = useRef<HTMLDivElement>(null)
  const sizeRef = useRef({ w, h })
  sizeRef.current = { w, h }
  const liveViewRef = useRef<View>(view)
  const committedViewRef = useRef<View>(view)
  const coverage = useRef({ complete: false, zoomLimit: 2 })
  const cameraRafRef = useRef(0)
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastZoomPercentRef = useRef<number>(undefined)

  const applyCameraTransform = useCallback((lv: View) => {
    const gridEl = gridRef.current
    if (gridEl) {
      const gx = ((lv.x % 16) + 16) % 16
      const gy = ((lv.y % 16) + 16) % 16
      gridEl.style.transform = `translate3d(${gx}px, ${gy}px, 0)`
    }
    const world = worldRef.current
    if (!world) return
    const cv = committedViewRef.current
    const s = cv.z ? lv.z / cv.z : 1
    const tx = lv.x - cv.x * s
    const ty = lv.y - cv.y * s
    if (Math.abs(s - 1) < 1e-6 && Math.abs(tx) < 0.01 && Math.abs(ty) < 0.01) {
      if (world.style.transform) world.style.transform = ''
      if (world.style.willChange) world.style.willChange = ''
      return
    }
    world.style.willChange = 'transform'
    world.style.transform =
      Math.abs(s - 1) < 1e-6
        ? `translate3d(${tx}px, ${ty}px, 0)`
        : `translate3d(${tx}px, ${ty}px, 0) scale(${s})`
  }, [])

  const commitLiveView = useCallback(() => {
    clearTimeout(settleTimerRef.current)
    settleTimerRef.current = undefined
    const lv = liveViewRef.current
    // Consecutive zoom commands can cancel each other before React paints.
    // Compare with the last queued camera, not just the last painted one.
    setView((prev) => (lv.x === prev.x && lv.y === prev.y && lv.z === prev.z ? prev : lv))
  }, [])

  const publishZoom = useCallback((z: number) => {
    const pct = z < 0.01 ? Number((z * 100).toPrecision(2)) : Math.round(z * 100)
    if (pct === lastZoomPercentRef.current) return
    lastZoomPercentRef.current = pct
    window.dispatchEvent(new CustomEvent('canvas-zoom-changed', { detail: pct }))
  }, [])

  const scheduleCamera = useCallback(
    (next: View, immediateCommit = false) => {
      liveViewRef.current = next
      if (immediateCommit) {
        applyCameraTransform(next)
        publishZoom(next.z)
        commitLiveView()
        return
      }
      clearTimeout(settleTimerRef.current)
      settleTimerRef.current = setTimeout(commitLiveView, 90)
      if (cameraRafRef.current) return
      cameraRafRef.current = requestAnimationFrame(() => {
        cameraRafRef.current = 0
        const current = liveViewRef.current
        applyCameraTransform(current)
        publishZoom(current.z)
        // A pinch around the pointer moves the origin even if every newly
        // visible pixel was already mounted. Reconcile only as we approach
        // the edge of the mounted area, or need a sharper level of detail.
        const prev = committedViewRef.current
        const ratio = current.z / prev.z
        const left = current.x - prev.x * ratio
        const top = current.y - prev.y * ratio
        const { w, h } = sizeRef.current
        const exposed = Math.max(left, top, w * (1 - ratio) - left, h * (1 - ratio) - top)
        const { complete, zoomLimit } = coverage.current
        if ((!complete && exposed > 220 * ratio) || ratio > zoomLimit || ratio < 0.5) commitLiveView()
      })
    },
    [applyCameraTransform, commitLiveView, publishZoom],
  )

  useLayoutEffect(() => {
    committedViewRef.current = view
    applyCameraTransform(liveViewRef.current)
  }, [view, applyCameraTransform])

  useEffect(
    () => () => {
      cancelAnimationFrame(cameraRafRef.current)
      clearTimeout(settleTimerRef.current)
    },
    [],
  )

  const ids = useMemo(
    () =>
      p.selection?.frame === b.id ? (p.layers.includes(p.selection.id) ? p.layers : [p.selection.id]) : [],
    [p.selection, b.id, p.layers],
  )
  const layerSelect = useCallback((next: string[]) => select(b.id, next[0], next), [select, b.id])
  // Group selections contain every member. A lone grouped id is the
  // explicit single-layer selection from a double click or layer picker.
  const only = ids.length === 1 ? ids[0] : ''
  const drilled = useMemo(
    () =>
      !!only &&
      b.html.includes('data-s-group') &&
      !!getElement(inspectHTML(b.html), only)?.closest('[data-s-group]'),
    [only, b.html],
  )

  const positions = useRef(new Map<string, Point>())
  useEffect(() => {
    if (positions.current.size <= d.frames.length) return
    const valid = new Set(d.frames.map((f) => f.id))
    for (const id of positions.current.keys()) if (!valid.has(id)) positions.current.delete(id)
  }, [d.frames])

  const offsets = useMemo(() => {
    let count = 0
    const map = new Map<string, number>()
    for (const frame of d.frames) {
      map.set(frame.id, count)
      count += frame.pins.length
    }
    return map
  }, [d.frames])
  const single = linear(d)
  const source = single ? b : d.frames
  const all = useMemo(() => {
    const frames = Array.isArray(source) ? source : [source]
    return devicesAllowed(d.kind) ? frames.map(phoneViewport) : frames
  }, [source, d.kind])
  const notes = useMemo(
    () => (single ? [] : (d.canvasNotes ?? canvasAnnotations(d.claude?.index))),
    [single, d.canvasNotes, d.claude?.index],
  )
  const noteLayer = useRef<HTMLDivElement>(null)
  const minZoom = d.claude?.index ? 0.01 : 0.05
  const zoomFloor = useRef<number>(minZoom)
  const devices = useMemo(
    () =>
      all
        .filter((f) => f.device && f.device !== 'none')
        .map((f) => [f.device, f.w, f.h].join(':'))
        .join('|'),
    [all],
  )
  // Set once someone pans or zooms. Until then the canvas stays fitted.
  const moved = useRef(false)
  const placed = useRef<{ w: number; h: number; key: string }>(undefined)
  const toolRef = useRef(tool)
  toolRef.current = tool
  const spaceRef = useRef(space)
  spaceRef.current = space

  const scale = useCallback(
    (factor: number, x?: number, y?: number, immediate = false) => {
      moved.current = true
      const v = liveViewRef.current
      const cx = x ?? sizeRef.current.w / 2
      const cy = y ?? sizeRef.current.h / 2
      const z = clamp(factor * v.z, zoomFloor.current, 4)
      scheduleCamera({ z, x: cx + ((v.x - cx) * z) / v.z, y: cy + ((v.y - cy) * z) / v.z }, immediate)
    },
    [scheduleCamera],
  )

  // Capture the live camera on departure, including a gesture that has not
  // settled. The first render of the returning tab still has zero dimensions
  // and must not clear its saved position before the canvas is measured.
  useLayoutEffect(() => {
    return () => {
      const size = placed.current
      if (!size) return
      if (moved.current)
        rememberPlace(d.id, { view: liveViewRef.current, w: size.w, h: size.h, minZoom: zoomFloor.current })
      else places.delete(d.id)
    }
  }, [d.id])

  useLayoutEffect(() => {
    if (!w || !h) return
    const key = [reset, focus, d.kind, devices, single ? b.w : 0, single ? b.h : 0].join('/')
    const saved = !placed.current && !reset && !focus ? places.get(d.id) : undefined
    const last = saved ?? (moved.current && placed.current?.key === key ? placed.current : undefined)
    placed.current = { w, h, key }
    const applyImmediate = (next: View) => {
      clearTimeout(settleTimerRef.current)
      liveViewRef.current = next
      committedViewRef.current = next
      setView(next)
      publishZoom(next.z)
    }
    if (last) {
      // Opening a panel or resizing the window keeps the zoom and the center.
      moved.current = true
      if (saved) zoomFloor.current = saved.minZoom
      const from = saved?.view ?? liveViewRef.current
      applyImmediate({ z: from.z, x: from.x + (w - last.w) / 2, y: from.y + (h - last.h) / 2 })
      return
    }
    moved.current = false
    zoomFloor.current = minZoom
    const targeted = focus && all.find((f) => f.id === focus)
    // Reserve room for the selection controls and the frame caption even
    // before selection. Picking a layer must not cause the canvas to jump.
    const top = 120
    const bottom = ['motion', 'animation'].includes(d.kind) ? 140 : 88
    if (!targeted && !notes.length && d.kind === 'website' && d.heading && !reset && !devices) {
      const z = Math.min(w / 2860, h / 1700, 0.64)
      applyImmediate({
        x: Math.round(w * 0.075),
        y: Math.round(Math.max(top, Math.min(h - 900 * z - 122, (h - 900 * z) * 0.49))),
        z,
      })
      return
    }
    // Fit the visible device as well as its screen without changing the
    // document's own pixel dimensions, layer coordinates or exported HTML.
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity
    const targetList = targeted ? [targeted] : all
    for (const f of targetList) {
      const bounds = devicesAllowed(d.kind) ? deviceMetrics(f)?.outset : undefined
      const bx = (single ? 0 : f.x) - (bounds?.left ?? 0)
      const by = (single ? 0 : f.y) - (bounds?.top ?? 0)
      const bw = f.w + (bounds?.left ?? 0) + (bounds?.right ?? 0)
      const bh = f.h + (bounds?.top ?? 0) + (bounds?.bottom ?? 0)
      if (bx < minX) minX = bx
      if (by < minY) minY = by
      if (bx + bw > maxX) maxX = bx + bw
      if (by + bh > maxY) maxY = by + bh
    }
    if (!targeted)
      notes.forEach(({ x, y }, i) => {
        const element = noteLayer.current?.children[i] as HTMLElement | undefined
        if (!element) return
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x + element.offsetWidth)
        maxY = Math.max(maxY, y + element.offsetHeight)
      })
    const width = Math.max(1, maxX - minX),
      height = Math.max(1, maxY - minY)
    const margins = Math.min(120, w * 0.12)
    // A wide grid or distant notes may need less than 5%. Keep that scale
    // reachable by wheel and keyboard after zooming into the overview.
    const z = Math.min((w - margins) / width, Math.max(1, h - top - bottom) / height, 1.35)
    zoomFloor.current = Math.min(minZoom, z)
    applyImmediate({
      x: (w - width * z) / 2 - minX * z,
      y: top + (h - top - bottom - height * z) / 2 - minY * z,
      z,
    })
  }, [
    w,
    h,
    reset,
    focus,
    notes,
    minZoom,
    d.id,
    d.kind,
    d.heading,
    devices,
    single,
    single ? b.w : 0,
    single ? b.h : 0,
  ])

  useEffect(() => {
    const el = ref.current!
    const wheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('button,input,textarea,.popover')) return
      e.preventDefault()
      // Normalize mouse wheel line/page units alongside trackpad pixel deltas.
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(sizeRef.current.h, 400) : 1
      const dx = e.deltaX * unit
      const dy = e.deltaY * unit
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect()
        const clamped = clamp(dy, -140, 140)
        scale(Math.exp(-clamped * 0.008), e.clientX - r.x, e.clientY - r.y)
      } else {
        const surface = (e.target as Element).closest('.surface')
        const frame = surface?.previousElementSibling as HTMLIFrameElement | null
        const root = frame?.contentDocument?.documentElement
        const lv = liveViewRef.current
        if (
          root &&
          root.scrollHeight > root.clientHeight + 1 &&
          toolRef.current === 'select' &&
          !e.shiftKey &&
          !spaceRef.current
        ) {
          const old = root.scrollTop
          root.scrollTop += dy / lv.z
          if (old !== root.scrollTop) {
            if (Math.abs(dx) > 0.5) {
              moved.current = true
              scheduleCamera({ ...lv, x: lv.x - dx })
            }
            return
          }
        }
        moved.current = true
        scheduleCamera({
          ...lv,
          // Some devices already translate Shift+wheel to a horizontal delta.
          x: lv.x - (e.shiftKey ? dx || dy : dx),
          y: lv.y - (e.shiftKey ? 0 : dy),
        })
      }
    }
    function key(e: KeyboardEvent) {
      // Focus can leave the canvas while Space is down. Always release pan,
      // but let the browser activate a focused button on keyup.
      if (e.code === 'Space' && e.type === 'keyup') hold(false)
      if (e.key === 'Alt') setMeasuring(e.type === 'keydown')
      if (
        e.defaultPrevented ||
        (e.target as Element).closest(
          'input,textarea,select,button,[contenteditable],.motion,.toolbar,.selected-tools,.popover,#system-host',
        ) ||
        document.querySelector('.veil,.preview')
      )
        return
      if (e.code === 'Space' && e.type === 'keydown') {
        hold(true)
        e.preventDefault()
      }
      if (e.type === 'keydown' && ['+', '=', '-'].includes(e.key)) {
        scale(e.key === '-' ? 0.8 : 1.25, undefined, undefined, true)
        e.preventDefault()
      }
    }
    const zoom = (e: Event) =>
      scale((e as CustomEvent).detail || 1 / liveViewRef.current.z, undefined, undefined, true)
    const release = () => {
      hold(false)
      setMeasuring(false)
    }
    window.addEventListener('blur', release)
    window.addEventListener('zoom', zoom)
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    return () => {
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('blur', release)
      window.removeEventListener('zoom', zoom)
    }
  }, [scale, scheduleCamera])

  useEffect(() => {
    if (motion.time > d.duration) setMotion((m) => ({ ...m, time: d.duration }))
  }, [d.duration])
  useEffect(() => {
    if (!motion.playing) return
    let id = 0
    started.current = performance.now() - motion.time * 1000
    const tick = (n: number) => {
      setMotion({ playing: true, time: (Math.max(0, n - started.current) / 1000) % d.duration })
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [motion.playing, d.duration])

  const prevMountedRef = useRef<Set<string>>(new Set())
  const prevLiveRef = useRef<Set<string>>(new Set())
  const visibility = useMemo(() => {
    // Wait for the first fit calculation before mounting neighbouring
    // previews. The initial 50% camera is only a placeholder.
    return planCanvasVisibility(
      all,
      b.id,
      view,
      placed.current ? w : 0,
      placed.current ? h : 0,
      prevMountedRef.current,
      prevLiveRef.current,
      pinnedBoard || undefined,
      // Keep medium Claude canvases recognizable at fit zoom. Hydration below
      // still mounts just two new previews per animation frame.
      d.claude?.index && all.length <= 40 ? all.length : undefined,
    )
  }, [all, b.id, view, w, h, pinnedBoard, d.claude?.index])
  useLayoutEffect(() => {
    // Only committed mounts should influence the next visibility plan.
    prevMountedRef.current = new Set(visibility.mounted.map((f) => f.id))
    prevLiveRef.current = visibility.liveIds
    coverage.current = {
      complete: visibility.mounted.length === all.length,
      zoomLimit: visibility.zoomLimit,
    }
  }, [visibility, all.length])

  // Stagger mounting new live iframes (2 per frame in a transition) so rapid
  // panning across hundreds of screens never stalls the main thread.
  const [hydratedIds, setHydratedIds] = useState<Set<string>>(() => new Set([b.id]))
  useEffect(() => {
    const desired = visibility.liveIds
    let raf = 0
    const step = () => {
      raf = 0
      startTransition(() => {
        setHydratedIds((prev) => {
          let changed = false
          const next = new Set<string>()
          for (const id of prev) {
            if (desired.has(id)) next.add(id)
            else changed = true
          }
          let added = 0
          for (const id of visibility.visibleOrder) {
            if (next.has(id)) continue
            if (id === b.id || id === pinnedBoard || added < 2) {
              next.add(id)
              changed = true
              if (id !== b.id && id !== pinnedBoard) added++
            }
          }
          return changed ? next : prev
        })
      })
    }
    // Check if there is anything to remove or hydrate.
    if (visibility.eager) return
    let needsWork = false
    for (const id of visibility.visibleOrder)
      if (!hydratedIds.has(id)) {
        needsWork = true
        break
      }
    if (!needsWork) {
      for (const id of hydratedIds)
        if (!desired.has(id)) {
          needsWork = true
          break
        }
    }
    if (needsWork) raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [visibility, hydratedIds, b.id, pinnedBoard])

  const promoteBoard = useCallback((id: string) => {
    setPinnedBoard((prev) => (prev === id ? prev : id))
  }, [])

  const marquee = useCallback(
    (e: Pointer, frame?: Board) => {
      commitLiveView()
      const canvas = ref.current!.getBoundingClientRect()
      const area = (dx: number, dy: number) => ({
        left: e.clientX + Math.min(0, dx),
        top: e.clientY + Math.min(0, dy),
        width: Math.abs(dx),
        height: Math.abs(dy),
      })
      const hideLasso = () => {
        const el = lassoRef.current
        if (el) el.style.display = 'none'
      }
      let raf = 0
      let pendingBox: { left: number; top: number; width: number; height: number } | undefined
      drag(
        e,
        (dx, dy) => {
          pendingBox = area(dx, dy)
          if (!raf) {
            raf = requestAnimationFrame(() => {
              raf = 0
              const el = lassoRef.current
              if (!el || !pendingBox) return
              el.style.display = 'block'
              el.style.left = pendingBox.left - canvas.left + 'px'
              el.style.top = pendingBox.top - canvas.top + 'px'
              el.style.width = pendingBox.width + 'px'
              el.style.height = pendingBox.height + 'px'
            })
          }
        },
        (dx, dy) => {
          cancelAnimationFrame(raf)
          hideLasso()
          if (Math.abs(dx) + Math.abs(dy) < 4) {
            if (!e.shiftKey) select(frame?.id ?? '')
            return
          }
          const r = area(dx, dy)
          const z = liveViewRef.current.z
          // When starting a marquee on empty canvas, target whichever mounted board
          // actually intersects the marquee box (falling back to the active board).
          let targetBoard = frame
          if (!targetBoard) {
            for (const boardEl of ref.current!.querySelectorAll<HTMLElement>('.board[data-frame]')) {
              const br = boardEl.getBoundingClientRect()
              if (
                br.right >= r.left &&
                br.left <= r.left + r.width &&
                br.bottom >= r.top &&
                br.top <= r.top + r.height
              ) {
                targetBoard = all.find((f) => f.id === boardEl.dataset.frame)
                break
              }
            }
          }
          const board = targetBoard ?? b
          const source = ref.current!.querySelector<HTMLIFrameElement>(
            '.board[data-frame="' + CSS.escape(board.id) + '"] iframe',
          )
          const doc = source?.contentDocument
          if (!source || !doc) return
          const origin = source.getBoundingClientRect()
          const x = (r.left - origin.x) / z,
            y = (r.top - origin.y) / z
          const found = e.shiftKey && board.id === b.id ? [...ids] : []
          for (const node of doc.body.querySelectorAll<HTMLElement>('[data-s]')) {
            if (node.parentElement?.closest('svg') || isLocked(node)) continue
            const rect = layerBox(node)
            if (
              !rect.w ||
              !rect.h ||
              rect.x < x ||
              rect.y < y ||
              rect.x + rect.w > x + r.width / z ||
              rect.y + rect.h > y + r.height / z
            )
              continue
            if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
            const layer = node.closest<HTMLElement>('[data-s-group]') ?? node
            if (layer.dataset.s) found.push(layer.dataset.s)
          }
          const next = selectedIds(doc, found)
          select(board.id, next[0], next)
        },
        () => {
          cancelAnimationFrame(raf)
          hideLasso()
        },
      )
    },
    [all, b, commitLiveView, ids, select],
  )

  const pan = useCallback(
    (e: Pointer) => {
      if (e.button === 2 || e.ctrlKey || (e.target as Element).closest('button,input,.motion,.popover'))
        return
      e.stopPropagation()
      if (!spaceRef.current && toolRef.current !== 'pan' && e.button !== 1) {
        if (toolRef.current === 'frame') {
          commitLiveView()
          const r = ref.current!.getBoundingClientRect(),
            x = e.clientX - r.left,
            y = e.clientY - r.top
          const pos = (dx: number, dy: number) => ({
            left: x + Math.min(dx, 0),
            top: y + Math.min(dy, 0),
            width: Math.abs(dx),
            height: Math.abs(dy),
          })
          drag(
            e,
            (dx, dy) => setDrawing(pos(dx, dy)),
            (dx, dy) => {
              const box = pos(dx, dy)
              const lv = liveViewRef.current
              const f = board(
                unitName(d.kind) + ' ' + (d.frames.length + 1),
                box.width < 10 ? b.w : size(box.width / lv.z),
                box.height < 10 ? b.h : size(box.height / lv.z),
                undefined,
                Math.round((box.left - lv.x) / lv.z),
                Math.round((box.top - lv.y) / lv.z),
              )
              edit((d, w) => {
                const system = systemFor(d, w.data.brand)
                if (system) applyBrand({ frames: [f] }, system)
                d.frames.push(f)
              })
              setDrawing(undefined)
              select(f.id)
              p.selectTool('select')
            },
            () => setDrawing(undefined),
          )
          return
        }
        if (toolRef.current === 'select') return marquee(e)
        select('')
        notice('Choose a point inside a frame.')
        return
      }
      const startView = liveViewRef.current
      drag(
        e,
        (dx, dy) => {
          moved.current = true
          scheduleCamera({ ...startView, x: startView.x + dx, y: startView.y + dy })
        },
        () => commitLiveView(),
        () => commitLiveView(),
      )
    },
    [b.h, b.w, commitLiveView, d.frames.length, d.kind, marquee, p.selectTool, scheduleCamera, select],
  )

  const effectiveTool: Tool = space ? 'pan' : tool
  // A layer selection changes the active board. Other boards only need
  // that selection while measuring distances across frames with Alt.
  const { assets, selectTool, preview, action, write, comment, color, shape, stroke } = p
  const inactive = useMemo<BoardOptions>(
    () => ({
      d,
      assets,
      select,
      selectTool,
      tool,
      preview,
      action,
      write,
      comment,
      color,
      shape,
      stroke,
      layers: [],
      inspect: false,
    }),
    [d, assets, select, selectTool, tool, preview, action, write, comment, color, shape, stroke],
  )
  const gestures = useRef({ pan, marquee })
  useLayoutEffect(() => {
    gestures.current = { pan, marquee }
  }, [pan, marquee])

  return (
    <>
      <LayerMenu
        b={b}
        ids={ids}
        select={layerSelect}
        context={context?.frame === b.id ? context : undefined}
        close={() => setContext(undefined)}
        drill={drilled}
      />
      <div
        className={'canvas ' + effectiveTool}
        ref={ref}
        onPointerDown={pan}
        onContextMenu={(e) => {
          if (e.target !== e.currentTarget) return
          e.preventDefault()
          setContext({ frame: b.id, x: e.clientX, y: e.clientY, ids: [] })
        }}
      >
        {grid && (
          <div
            ref={gridRef}
            className="canvas-grid"
            aria-hidden="true"
            style={{
              transform: `translate3d(${((view.x % 16) + 16) % 16}px, ${((view.y % 16) + 16) % 16}px, 0)`,
            }}
          />
        )}
        <div className="canvas-world" ref={worldRef}>
          <div className="canvas-boards" style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0)` }}>
            {visibility.mounted.map((f) => {
              const isLive =
                visibility.eager ||
                f.id === b.id ||
                f.id === pinnedBoard ||
                (visibility.liveIds.has(f.id) && hydratedIds.has(f.id))
              return (
                <BoardView
                  key={single ? d.id : f.id}
                  p={measuring || f.id === b.id ? p : inactive}
                  tool={effectiveTool}
                  b={f}
                  view={boardView}
                  liveViewRef={liveViewRef}
                  commitView={commitLiveView}
                  gestures={gestures}
                  snap={snap}
                  showPins={showPins}
                  guides={guides}
                  motion={motion}
                  pinOffset={offsets.get(f.id) ?? 0}
                  positions={positions.current}
                  measuring={measuring}
                  context={setContext}
                  live={isLive}
                  onPromote={promoteBoard}
                />
              )
            })}
          </div>
          {!single && (
            <CanvasNotes
              design={d.id}
              notes={notes}
              layer={noteLayer}
              view={view}
              live={liveViewRef}
              width={w}
              height={h}
              tool={effectiveTool}
              activate={() => {
                commitLiveView()
                moved.current = true
                select('')
                p.selectTool('select')
              }}
              reveal={(note) => {
                // Keep the first line and the controls in reach when editing a
                // note from a zoomed-out overview or the edge of the viewport.
                const v = liveViewRef.current
                const readable = (note.title ? 26 : 13) / note.size
                const z = clamp(Math.min(Math.max(v.z, readable), (w - 24) / note.w), zoomFloor.current, 4)
                const left = clamp(v.x + note.x * v.z, 12, w - note.w * z - 12)
                const top = clamp(v.y + note.y * v.z, 98, h - 205)
                scheduleCamera({ x: left - note.x * z, y: top - note.y * z, z }, true)
              }}
            />
          )}
          {d.heading && (
            <h2
              className="section-title"
              style={{ left: view.x, top: view.y + view.z * 1120, fontSize: 68 * view.z }}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={() => p.action('heading', b.id)}
            >
              {d.heading}
            </h2>
          )}
        </div>
        {drawing && <div className="rubber" style={drawing} />}
        <div ref={lassoRef} className="layer-marquee" style={{ display: 'none' }} />
        {['motion', 'animation'].includes(d.kind) && (
          <div
            className="motion"
            role="group"
            aria-label="Animation playback"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Btn
              className="motion-play"
              title={motion.playing ? 'Pause' : 'Play'}
              onClick={() => setMotion({ ...motion, playing: !motion.playing })}
            >
              {motion.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
            </Btn>
            <Btn
              title="Restart"
              onClick={() => {
                started.current = performance.now()
                setMotion({ playing: true, time: 0 })
              }}
            >
              <RotateCcw />
            </Btn>
            <input
              aria-label="Timeline"
              aria-valuetext={motion.time.toFixed(2) + ' seconds of ' + d.duration}
              style={
                {
                  '--progress': clamp((100 * motion.time) / d.duration, 0, 100) + '%',
                } as React.CSSProperties
              }
              type="range"
              min={0}
              step={0.01}
              max={d.duration}
              value={motion.time}
              onChange={(e) => setMotion({ playing: false, time: +e.target.value })}
            />
            <output className="motion-elapsed" aria-live="off">
              {motion.time.toFixed(2)}
            </output>
            <span aria-hidden="true">/</span>
            <label className="motion-length" title="Loop duration in seconds">
              <Field
                label="Loop duration in seconds"
                type="number"
                value={d.duration}
                onChange={(v) =>
                  edit((d) => {
                    d.duration = clamp(Math.round(+v * 100) / 100, 1, 20)
                  })
                }
              />
              s
            </label>
          </div>
        )}
      </div>
    </>
  )
})

const ThumbRow = memo(function ThumbRow({
  f,
  index,
  total,
  title,
  slide,
  assets,
  onLift,
  onSelect,
  onPreview,
  onKeyMove,
}: {
  f: Board
  index: number
  total: number
  title: string
  slide: boolean
  assets: Asset[]
  onLift: (e: Pointer<HTMLDivElement>, index: number) => void
  onSelect: (id: string, detail: number) => void
  onPreview: (id: string) => void
  onKeyMove: (index: number, key: string, altKey: boolean, target: HTMLElement) => void
}) {
  const z = Math.min(137 / f.w, 185 / f.h)
  return (
    <div
      onPointerDown={(e) => onLift(e, index)}
      className="thumb"
      role="button"
      tabIndex={0}
      aria-current="false"
      aria-label={title + ' ' + (index + 1)}
      title={f.name + (slide ? ' · Double-click to present from this slide' : '')}
      onClick={(e) => onSelect(f.id, e.detail)}
      onDoubleClick={slide ? () => onPreview(f.id) : undefined}
      onKeyDown={(e) => {
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
          e.preventDefault()
          e.stopPropagation()
          if (total > 0) onKeyMove(index, e.key, e.altKey, e.currentTarget)
          return
        }
        if (e.key !== ' ' && e.key !== 'Enter') return
        e.stopPropagation()
        e.preventDefault()
        if (e.repeat) return
        if (slide && e.key === 'Enter') onPreview(f.id)
        else onSelect(f.id, 0)
      }}
    >
      <span>{index + 1}</span>
      <div style={{ width: f.w * z, height: f.h * z }}>
        <div style={{ transform: 'scale(' + z + ')', transformOrigin: '0 0' }}>
          <LazyFrameView b={f} assets={assets} />
        </div>
      </div>
    </div>
  )
})

export function Rail({
  d,
  b,
  select,
  preview,
  action,
  assets,
}: {
  d: Design
  b: Board
  select: (id: string) => void
  preview: (id: string) => void
  action: (type: string, id: string) => void
  assets: Asset[]
}) {
  const slide = d.kind === 'slides',
    title = slide ? 'slide' : 'page'
  const index = d.frames.indexOf(b)
  const insert = (i: number) => {
    let id = ''
    edit((d, w) => {
      const system = systemFor(d, w.data.brand)
      const n = slideBoard(i, b.w, b.h, system?.name)
      id = n.id
      if (!slide) n.name = 'Page ' + (d.frames.length + 1)
      if (system) applyBrand({ frames: [n] }, system)
      d.frames.splice(index + 1, 0, n)
    })
    select(id)
  }
  const strip = useRef<HTMLDivElement>(null)
  const suppressClick = useRef(false)
  const framesRef = useRef(d.frames)
  framesRef.current = d.frames
  const reorder = useCallback(
    (from: number, to: number) => {
      const currentFrames = framesRef.current
      if (from === to || !currentFrames[to]) return
      const expectedId = currentFrames[from]?.id
      edit((draft) => {
        if (draft.id !== d.id || draft.frames[from]?.id !== expectedId || !draft.frames[to]) return
        draft.frames.splice(to, 0, ...draft.frames.splice(from, 1))
      })
    },
    [d.id],
  )
  const lift = useCallback(
    (e: Pointer<HTMLDivElement>, from: number) => {
      if (e.button || !e.isPrimary || e.ctrlKey) return
      const list = strip.current!,
        row = e.currentTarget
      suppressClick.current = false
      const rows = Array.from(list.querySelectorAll<HTMLElement>('.thumb'))
      const rects = rows.map((r) => r.getBoundingClientRect())
      const zoom = parseFloat(getComputedStyle(row).zoom) || 1
      const bounds = list.getBoundingClientRect()
      const offset = list.scrollTop
      // Translated thumbnails can temporarily enlarge scrollHeight. Stop at
      // the real end of the list even when the pointer leaves the rail.
      const scrollLimit = Math.max(0, list.scrollHeight - list.clientHeight)
      let to = from,
        dy = 0,
        raf = 0
      const step = rects[from].height + (rects[1] ? rects[1].top - rects[0].bottom : 0)
      const update = () => {
        const travel = dy + list.scrollTop - offset
        row.style.translate = '0 ' + travel / zoom + 'px'
        const center = rects[from].top + rects[from].height / 2 + travel
        const next = rects.reduce(
          (n, r, i) =>
            n +
            Number(
              i !== from &&
                (i < from ? center >= r.top + r.height / 2 + 5 : center >= r.top + r.height / 2 - 5),
            ),
          0,
        )
        if (next === to) return
        to = next
        rows.forEach((r, i) => {
          if (i !== from)
            r.style.translate =
              '0 ' + (from < i && i <= to ? -step : to <= i && i < from ? step : 0) / zoom + 'px'
        })
      }
      const scroll = () => {
        const y = e.clientY + dy
        const speed = clamp(y - clamp(y, bounds.top + 34, bounds.bottom - 34), -18, 18)
        const before = list.scrollTop
        if (speed) list.scrollTop = clamp(before + speed * 0.6, 0, scrollLimit)
        if (before !== list.scrollTop) update()
        raf = requestAnimationFrame(scroll)
      }
      const clear = () => {
        cancelAnimationFrame(raf)
        list.classList.remove('ordering')
        row.classList.remove('lifted')
        rows.forEach((r) => r.style.removeProperty('translate'))
      }
      drag(
        e,
        (_, y) => {
          if (!raf) {
            if (Math.abs(y) < 4 || !row.isConnected) return
            suppressClick.current = true
            row.setPointerCapture(e.pointerId)
            list.classList.add('ordering')
            row.classList.add('lifted')
            raf = requestAnimationFrame(scroll)
          }
          dy = y
          update()
        },
        (_, y) => {
          if (raf) {
            dy = y
            update()
          }
          clear()
          if (to !== from && row.isConnected) {
            const movedId = framesRef.current[from]?.id
            reorder(from, to)
            if (movedId) select(movedId)
          }
        },
        clear,
      )
    },
    [reorder, select],
  )
  const onThumbSelect = useCallback(
    (id: string, detail: number) => {
      if (!detail || !suppressClick.current) select(id)
    },
    [select],
  )
  const onThumbPreview = useCallback(
    (id: string) => {
      if (!suppressClick.current) preview(id)
    },
    [preview],
  )
  const onThumbKeyMove = useCallback(
    (i: number, key: string, altKey: boolean, target: HTMLElement) => {
      const list = framesRef.current
      const dest = key === 'Home' ? 0 : key === 'End' ? list.length - 1 : i + (key === 'ArrowDown' ? 1 : -1)
      if (!list[dest]) return
      if (altKey) {
        reorder(i, dest)
        select(list[i].id)
        target.focus({ preventScroll: true })
      } else {
        select(list[dest].id)
        strip.current?.children[dest]?.scrollIntoView({ block: 'nearest' })
        ;(strip.current?.children[dest] as HTMLElement)?.focus({ preventScroll: true })
      }
    },
    [reorder, select],
  )
  // Memoized rows ensure editing one frame only reconciles that single row.
  const thumbnails = useMemo(
    () => (
      <div className="thumbs" ref={strip}>
        {d.frames.map((f, i) => (
          <ThumbRow
            key={f.id}
            f={f}
            index={i}
            total={d.frames.length}
            title={title}
            slide={slide}
            assets={assets}
            onLift={lift}
            onSelect={onThumbSelect}
            onPreview={onThumbPreview}
            onKeyMove={onThumbKeyMove}
          />
        ))}
      </div>
    ),
    [d.frames, title, slide, assets, lift, onThumbSelect, onThumbPreview, onThumbKeyMove],
  )
  useLayoutEffect(() => {
    const row = strip.current?.children[index]
    if (!row) return
    row.classList.add('current')
    row.setAttribute('aria-current', 'true')
    row.scrollIntoView({ block: 'nearest' })
    return () => {
      row.classList.remove('current')
      row.setAttribute('aria-current', 'false')
    }
  }, [b.id, index])
  return (
    <aside className="rail">
      <div className="rail-title">
        <b>{slide ? 'Slides' : 'Pages'}</b>
        <span>{d.frames.length}</span>
        <div className="grow" />
        <Btn title={'Add ' + title} onClick={() => insert(slide ? 3 : 4)}>
          <Plus />
        </Btn>
        <Menu title="Insert layout" trigger={<Down />} align="right">
          {(close) => (
            <>
              {layouts.map((label, i) => (
                <Btn
                  title={label}
                  key={label}
                  onClick={() => {
                    insert(i)
                    close()
                  }}
                >
                  {label}
                </Btn>
              ))}
            </>
          )}
        </Menu>
      </div>
      {thumbnails}
      <footer>
        <Btn title={'Duplicate ' + title} onClick={() => action('copy', b.id)}>
          <Copy />
        </Btn>
        <Btn title="Move up" disabled={!index} onClick={() => reorder(index, index - 1)}>
          <ArrowUp />
        </Btn>
        <Btn
          title="Move down"
          disabled={index === d.frames.length - 1}
          onClick={() => reorder(index, index + 1)}
        >
          <ArrowDown />
        </Btn>
        <Btn
          title={'Delete ' + title}
          disabled={d.frames.length === 1}
          onClick={() => action('delete', b.id)}
        >
          <Trash2 />
        </Btn>
      </footer>
    </aside>
  )
}
export { Preview } from './Present'
