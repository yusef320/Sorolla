import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Columns2, Minus, Plus, ScanSearch, X } from 'lucide-react'
import { FrameView } from './Canvas'
import type { Asset, Board } from './model'
import { Btn } from './ui'
import { differences } from './revision-diff'

export function RevisionView({
  name,
  versions,
  assets,
  close,
}: {
  name: string
  versions: (Board & { id: 'before' | 'after' })[]
  assets: Asset[]
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState('split')
  const [fit, setFit] = useState(1)
  const [zoom, setZoom] = useState<number>()
  const scale = zoom ?? fit
  const [spot, toggle] = useState(false)
  const [changes, setChanges] = useState<ReturnType<typeof differences>>()
  const [index, select] = useState(0)
  const change = changes?.[index]
  const { w, h } = versions[0]
  const panes = () => Array.from(ref.current!.querySelectorAll<HTMLElement>('.revision-scroll'))
  const pending = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useLayoutEffect(() => {
    const pane = panes()[0]
    const resize = () =>
      setFit(Math.max(0.01, Math.min((pane.clientWidth - 24) / w, (pane.clientHeight - 24) / h)))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [mode, w, h])
  function magnify(
    value?: number,
    event?: { clientX: number; clientY: number; target: EventTarget | null },
  ) {
    const pane = (event?.target as Element)?.closest<HTMLElement>('.revision-scroll') ?? panes()[0]
    const area = pane.getBoundingClientRect(),
      paper = pane.firstElementChild!.getBoundingClientRect()
    const x = event?.clientX ?? area.left + area.width / 2,
      y = event?.clientY ?? area.top + area.height / 2
    pending.current = {
      x: (x - paper.left) / scale,
      y: (y - paper.top) / scale,
      dx: x - area.left,
      dy: y - area.top,
    }
    setZoom(
      value === undefined ? undefined : Math.min(Math.max(8, fit * 4), Math.max(Math.min(fit, 0.1), value)),
    )
  }
  useLayoutEffect(() => {
    const point = pending.current
    if (point) for (const p of panes()) p.scrollTo(point.x * scale - point.dx, point.y * scale - point.dy)
    pending.current = null
  }, [scale, mode])
  useLayoutEffect(() => {
    const dialog = ref.current!
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      magnify(scale * Math.exp(-e.deltaY * 0.01), e)
    }
    dialog.addEventListener('wheel', wheel, { passive: false })
    return () => dialog.removeEventListener('wheel', wheel)
  })
  useLayoutEffect(() => {
    if (!spot) return
    let active = true
    const frames = Array.from(ref.current!.querySelectorAll('iframe'))
    async function scan() {
      const [a, b] = frames.map((f) => f.contentDocument)
      if (
        !a?.body ||
        !b?.body ||
        a.readyState !== 'complete' ||
        b.readyState !== 'complete' ||
        a.URL === 'about:blank' ||
        b.URL === 'about:blank'
      )
        return
      await Promise.all([a.fonts.ready, b.fonts.ready])
      if (active && a.defaultView && b.defaultView) {
        setChanges(differences(a, b))
        select(0)
      }
    }
    frames.forEach((f) => f.addEventListener('load', scan))
    void scan()
    return () => {
      active = false
      frames.forEach((f) => f.removeEventListener('load', scan))
    }
  }, [spot, mode])
  useLayoutEffect(() => {
    if (!spot || !change) return
    const r = (change.after || change.before)!
    for (const p of panes())
      p.scrollTo(
        (r.x + r.width / 2) * scale - p.clientWidth / 2,
        (r.y + r.height / 2) * scale - p.clientHeight / 2,
      )
  }, [spot, change])
  return (
    <dialog
      ref={ref}
      className="cp-creation-preview revision-view"
      aria-label="Compare changes"
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          toggle(false)
          setMode(e.key === 'ArrowRight' ? 'after' : 'before')
        } else if (e.key === '+' || e.key === '=') magnify(scale * 1.5)
        else if (e.key === '-') magnify(scale / 1.5)
        else if (e.key === '0') magnify()
        else return
        e.preventDefault()
      }}
    >
      <header>
        <strong>{name}</strong>
        <div className="revision-modes">
          {versions.map((f) => (
            <Btn
              key={f.id}
              title={f.name}
              aria-pressed={mode === f.id}
              onClick={() => {
                magnify(zoom)
                toggle(false)
                setMode(f.id)
              }}
            >
              {f.name}
            </Btn>
          ))}
          <Btn
            title="Side by side"
            aria-pressed={mode === 'split'}
            onClick={() => {
              magnify(zoom)
              setMode('split')
            }}
          >
            <Columns2 />
            Side by side
          </Btn>
        </div>
        <Btn
          title="Spot differences"
          aria-pressed={spot}
          onClick={() => {
            if (!spot) {
              setChanges(undefined)
              setMode('split')
            }
            toggle(!spot)
          }}
        >
          <ScanSearch />
          Spot differences
        </Btn>
        <Btn title="Close comparison" onClick={close}>
          <X />
        </Btn>
      </header>
      <div className="revision-panes">
        {versions
          .filter((f) => mode === 'split' || mode === f.id)
          .map((f) => (
            <section key={f.id}>
              <b>{f.name}</b>
              <div
                className="revision-scroll"
                onDoubleClick={(e) => magnify(scale > fit * 1.1 ? undefined : fit * 2.5, e)}
                onPointerDown={(e) => {
                  if (e.button) return
                  const p = e.currentTarget
                  p.setPointerCapture(e.pointerId)
                  drag.current = { x: e.clientX + p.scrollLeft, y: e.clientY + p.scrollTop }
                }}
                onLostPointerCapture={() => (drag.current = null)}
                onPointerMove={(e) => {
                  const d = drag.current
                  if (d && e.currentTarget.hasPointerCapture(e.pointerId))
                    e.currentTarget.scrollTo(d.x - e.clientX, d.y - e.clientY)
                }}
                onScroll={(e) => {
                  const p = e.currentTarget
                  if (p.offsetWidth)
                    for (const other of panes()) if (other !== p) other.scrollTo(p.scrollLeft, p.scrollTop)
                }}
              >
                <div className="revision-paper" style={{ width: w * scale, height: h * scale }}>
                  <div
                    style={{
                      transform: 'scale(' + scale + ')',
                      transformOrigin: '0 0',
                      width: w,
                      height: h,
                    }}
                  >
                    <FrameView b={f} assets={assets} />
                  </div>
                  {spot && change?.[f.id] && (
                    <i
                      style={{
                        left: change[f.id]!.x * scale,
                        top: change[f.id]!.y * scale,
                        width: change[f.id]!.width * scale,
                        height: change[f.id]!.height * scale,
                      }}
                    />
                  )}
                </div>
              </div>
            </section>
          ))}
      </div>
      <footer>
        {spot ? (
          <>
            {changes?.length ? (
              <>
                <Btn
                  title="Previous difference"
                  onClick={() => select((index + changes.length - 1) % changes.length)}
                >
                  <ChevronLeft />
                </Btn>
                {index + 1} / {changes.length}
                <Btn title="Next difference" onClick={() => select((index + 1) % changes.length)}>
                  <ChevronRight />
                </Btn>
                <span aria-live="polite" title={change?.label}>
                  {change?.label}
                </span>
              </>
            ) : (
              <span>{changes ? 'No layer changes detected' : 'Comparing layers…'}</span>
            )}
          </>
        ) : (
          <span>Double-click to zoom · Drag to pan</span>
        )}
        <Btn title="Zoom out" onClick={() => magnify(scale / 1.5)}>
          <Minus />
        </Btn>
        <Btn title="Actual size" onClick={() => magnify(1)}>
          {Math.round(scale * 100)}%
        </Btn>
        <Btn title="Zoom in" onClick={() => magnify(scale * 1.5)}>
          <Plus />
        </Btn>
        <Btn title="Fit to window" onClick={() => magnify()}>
          Fit
        </Btn>
      </footer>
    </dialog>
  )
}
