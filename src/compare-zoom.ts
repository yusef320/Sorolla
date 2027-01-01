import { useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react'

const maxZoom = 4
type Point = { x: number; y: number }

// Track a point inside the nearest device. Labels, minimum column widths and
// gutters stay in UI pixels, so scaling the stage's scroll offset would drift.
function anchor(stage: HTMLElement, point?: Point) {
  const box = stage.getBoundingClientRect()
  const { x, y } = point ?? { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  let nearest = Infinity
  let slot = stage
  for (const el of stage.querySelectorAll<HTMLElement>('.cmp-view:not(.cmp-hidden) .cmp-slot')) {
    const r = el.getBoundingClientRect()
    const distance = Math.hypot(Math.max(0, r.left - x, x - r.right), Math.max(0, r.top - y, y - r.bottom))
    if (distance < nearest) {
      nearest = distance
      slot = el
    }
  }
  const rect = slot.getBoundingClientRect()
  const u = (x - rect.left) / rect.width
  const v = (y - rect.top) / rect.height
  return (center: number) => {
    const r = slot.getBoundingClientRect()
    const left = stage.scrollLeft + r.left + u * r.width - x
    const top = stage.scrollTop + r.top + v * r.height - y
    stage.scrollTo(
      left + ((stage.scrollWidth - stage.clientWidth) / 2 - left) * center,
      top + ((stage.scrollHeight - stage.clientHeight) / 2 - top) * center,
    )
  }
}

export function useCompareZoom(
  stage: RefObject<HTMLDivElement | null>,
  fit: number,
  focused: number | undefined,
  showAll: () => void,
) {
  const [zoom, setZoom] = useState<{ scale: number; place?: () => void }>()
  const scale = zoom?.scale ?? fit
  const minZoom = Math.min(0.05, fit / 2)
  const frame = useRef(0)
  const target = useRef<{ scale: number; wheel: boolean }>(undefined)
  function stop() {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    target.current = undefined
  }
  function reset() {
    stop()
    setZoom(undefined)
    stage.current?.scrollTo(0, 0)
  }
  useLayoutEffect(() => stop, [])
  useLayoutEffect(() => {
    zoom?.place?.()
  }, [zoom])

  function adjust(factor: number, point?: Point) {
    // Accumulate rapid steps of the same kind. A pinch interrupting a
    // button animation must instead start at the scale currently on screen.
    const from = target.current?.wheel === !!point ? target.current.scale : scale
    const to = factor === 0 ? 1 : Math.max(minZoom, Math.min(maxZoom, from * factor))
    stop()
    if (to === scale) return
    target.current = { scale: to, wheel: !!point }
    if (point) {
      frame.current = requestAnimationFrame(() => {
        const place = anchor(stage.current!, point)
        setZoom({ scale: to, place: () => place(0) })
      })
    } else animate(to)
  }
  function animate(to: number, fitting = false) {
    const place = zoom?.place || to > fit ? anchor(stage.current!) : undefined
    const start = performance.now()
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const tick = (time: number) => {
      const t = reduced ? 1 : Math.min(1, Math.max(0, (time - start) / 180))
      if (t === 1 && fitting) return reset()
      if (t === 1 && to <= fit) return setZoom({ scale: to })
      const progress = 1 - (1 - t) ** 3
      setZoom({
        scale: t === 1 ? to : scale * (to / scale) ** progress,
        place: place && (() => place(to <= fit ? progress : 0)),
      })
      if (t < 1) frame.current = requestAnimationFrame(tick)
    }
    tick(start)
  }
  function fitAll() {
    stop()
    if (focused !== undefined) showAll()
    else if (zoom) animate(fit, true)
  }
  const wheel = useEffectEvent((e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(stage.current!.clientHeight, 400) : 1
    const dy = Math.max(-140, Math.min(140, e.deltaY * unit))
    if (!dy) return
    const iframe =
      e.currentTarget && 'defaultView' in e.currentTarget
        ? (e.currentTarget as Document).defaultView?.frameElement
        : null
    let x = e.clientX
    let y = e.clientY
    if (iframe) {
      const r = iframe.getBoundingClientRect()
      x = r.x + (x * r.width) / iframe.clientWidth
      y = r.y + (y * r.height) / iframe.clientHeight
    }
    adjust(Math.exp(-dy * 0.008), { x, y })
  })
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (
      e.defaultPrevented ||
      e.altKey ||
      e.isComposing ||
      (e.target as Element).closest?.(
        'input,textarea,select,[contenteditable],.cp-chat,.sidebar,.popover',
      ) ||
      document.querySelector('.veil,.preview')
    )
      return
    if (e.key === '0' && (e.metaKey || e.ctrlKey)) fitAll()
    else if (e.key === '+' || e.key === '=') adjust(1.25)
    else if (e.key === '-') adjust(0.8)
    else return
    e.preventDefault()
  })
  useLayoutEffect(() => {
    const el = stage.current!
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key)
    return () => {
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key)
    }
  }, [])
  return {
    scale,
    fitted: !zoom,
    pannable: !!zoom?.place || scale > fit,
    minZoom,
    maxZoom,
    reset,
    fitAll,
    adjust,
    wheel,
    key,
  }
}
