import { useLayoutEffect, useRef, useState } from 'react'
import {
  Smartphone,
  Laptop,
  Tablet,
  Check,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Maximize,
  Minimize,
  X,
} from 'lucide-react'
import { Artwork, FrameView } from './Canvas'
import { LiveBoard } from './claude-design/LiveBoard'
import { Device } from './Device'
import { deviceMetrics, devicesAllowed, phoneViewport } from './device-metrics'
import type { Asset, Board, Design } from './model'
import { Btn } from './ui'
import { anchor } from './prototype'
import './present.css'

type Props = {
  d: Design
  b: Board
  assets: Asset[]
  close: () => void
  /** Optional for an external comparison viewer. The editor keeps its own selection. */
  select?: (id: string) => void
}

const interactive =
  'input,textarea,select,button,a[href],label,summary,audio,video,[contenteditable],[role=button],[data-go]'

// Keep the canvas at its original dimensions across the asynchronous macOS
// transition. Otherwise the editor fits the canvas again and loses pan/zoom.
function preserveEditor() {
  const root = document.getElementById('root')!
  const { innerWidth: w, innerHeight: h } = window
  const old = [root.style.width, root.style.height]
  root.style.width = w + 'px'
  root.style.height = h + 'px'
  return () => {
    const finish = () => {
      clearTimeout(timer)
      window.removeEventListener('resize', check)
      ;[root.style.width, root.style.height] = old
    }
    const check = () => {
      if (window.innerWidth === w && window.innerHeight === h) finish()
    }
    const timer = setTimeout(finish, 1800)
    window.addEventListener('resize', check)
    check()
  }
}

export function Preview({ d, b, assets, close, select }: Props) {
  const stage = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const navigator = useRef<HTMLDivElement>(null)
  const destination = useRef('')
  const [target, setTarget] = useState('')
  const [id, setId] = useState(b.id)
  const [doc, loaded] = useState<Document>()
  const [list, setList] = useState(false)
  const [alreadyFull] = useState(
    () =>
      window.innerWidth === window.screen.width &&
      (window.innerHeight === window.screen.height ||
        window.innerHeight + window.screenY === window.screen.height),
  )
  const [windowed, setWindowed] = useState(!alreadyFull)
  const keepPreview = useRef(false)
  const readyAt = useRef(0)
  const pendingToggle = useRef<number | undefined>(undefined)
  const advance = useRef<number | undefined>(undefined)
  const [hidden, hide] = useState(false)
  const [jump, setJump] = useState('')
  const timer = useRef<number | undefined>(undefined)
  const slides = d.kind === 'slides'
  const unit = slides ? 'slide' : ['document', 'brief'].includes(d.kind) ? 'page' : 'frame'
  const frames = d.frames
  const count = frames.length
  const index = Math.max(
    0,
    frames.findIndex((f) => f.id === id),
  )
  const original = frames[index]
  const [device, setDevice] = useState(true)
  const app = devicesAllowed(d.kind)
  const staged = (windowed || alreadyFull) && (d.kind === 'prototype' || (app && !!original.dc))
  const phone = app && original.h / original.w >= 1.65 && original.w <= 540
  const trail = useRef<number[]>([])
  const screen = phoneViewport({
    ...original,
    device: app ? original.device : undefined,
  })
  const frame = device ? screen : original
  const metrics = deviceMetrics(screen)
  const framed = !!metrics && device
  const inset = framed ? metrics!.outset : { left: 0, right: 0, top: 0, bottom: 0 }
  const caseWidth = inset.left + inset.right
  const caseHeight = inset.top + inset.bottom
  const offsetY = (inset.top - inset.bottom) / 2

  function reveal() {
    hide(false)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      if (!controls.current?.matches(':hover') && !controls.current?.querySelector(':focus-visible'))
        hide(true)
    }, 2400)
  }
  function fullscreen() {
    readyAt.current = performance.now() + 740
    keepPreview.current = false
    stage.current!.requestFullscreen({ navigationUI: 'hide' }).then(
      () => setWindowed(false),
      () => setWindowed(true),
    )
  }
  function toggleFullscreen() {
    clearTimeout(advance.current)
    reveal()
    if (alreadyFull) {
      // Preserve the user's fullscreen editor. Window the slide within that
      // Space rather than forcing the app to leave and recreate its Space.
      setWindowed((value) => !value)
      return
    }
    // Chromium reports fullscreen before the macOS Space transition ends.
    // Reversing it mid-animation can leave the HTML exit promise pending.
    clearTimeout(pendingToggle.current)
    const remaining = readyAt.current - performance.now()
    if (remaining > 0) {
      pendingToggle.current = window.setTimeout(toggleFullscreen, Math.ceil(remaining))
      return
    }
    if (document.fullscreenElement !== stage.current) {
      fullscreen()
      return
    }
    // A deliberate toggle leaves the viewer open, unlike Escape or a
    // system-initiated exit. The current slide and media stay mounted.
    readyAt.current = performance.now() + 740
    keepPreview.current = true
    void document.exitFullscreen().catch(() => {
      keepPreview.current = false
    })
  }
  function clickSlide(detail: number) {
    clearTimeout(advance.current)
    // Keep the first frame alive long enough to receive a second click.
    if (detail <= 1) advance.current = window.setTimeout(() => go(index + 1), 360)
  }
  function showList(open: boolean) {
    clearTimeout(advance.current)
    setJump('')
    setList(open)
    if (!open) stage.current?.focus({ preventScroll: true })
    reveal()
  }
  function go(position: number, hash = '', remember = true) {
    clearTimeout(advance.current)
    const next = frames[position]
    if (!next) return
    if (list) showList(false)
    if (index === position) {
      if (doc && hash) anchor(doc, hash)
      return
    }
    if (remember) trail.current = [...trail.current.slice(-63), index]
    destination.current = hash
    setTarget(hash)
    setId(next.id)
    select?.(next.id)
    if (
      stage.current?.contains(document.activeElement) &&
      !controls.current?.contains(document.activeElement)
    )
      stage.current.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    const el = stage.current!
    const restore = preserveEditor()
    const previous = (
      document.activeElement === document.body
        ? document.querySelector<HTMLElement>('button:hover')
        : document.activeElement
    ) as HTMLElement | null
    const siblings: HTMLElement[] = []
    // In-window fallback and keyboard tabbing must not expose the editor.
    for (let node: HTMLElement = el; node.parentElement; node = node.parentElement) {
      for (const other of node.parentElement.children)
        if (other !== node && other instanceof HTMLElement && !other.inert && other.tagName !== 'SCRIPT') {
          siblings.push(other)
          other.inert = true
        }
      if (node.parentElement === document.body) break
    }
    const changed = () => {
      if (document.fullscreenElement === el) setWindowed(false)
      else if (keepPreview.current) {
        keepPreview.current = false
        setWindowed(true)
      } else close()
    }
    const blockAction = (e: Event) => e.stopImmediatePropagation()
    window.addEventListener('action', blockAction, true)
    document.addEventListener('fullscreenchange', changed)
    el.focus({ preventScroll: true })
    reveal()
    // Preserve a window that's already covering the display, including
    // macOS simple full screen, without nesting an HTML fullscreen request.
    if (!alreadyFull && !app) fullscreen()
    return () => {
      clearTimeout(timer.current)
      clearTimeout(pendingToggle.current)
      clearTimeout(advance.current)
      window.removeEventListener('action', blockAction, true)
      document.removeEventListener('fullscreenchange', changed)
      if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => {})
      for (const other of siblings) other.inert = false
      restore()
      // The fullscreen top layer is still inert to elements behind it until
      // Chromium finishes the exit, even after the DOM attributes are cleared.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) previous?.focus({ preventScroll: true })
      })
    }
  }, [])

  useLayoutEffect(() => {
    const el = stage.current!
    const resize = () => {
      const z =
        framed || phone || staged
          ? Math.max(
              0.01,
              Math.min(
                (el.clientWidth - 64) / (frame.w + caseWidth),
                (el.clientHeight - 148) / (frame.h + caseHeight),
              ),
            )
          : Math.min(el.clientWidth / frame.w, el.clientHeight / frame.h)
      el.style.setProperty('--stage-scale', String(z))
      el.style.setProperty('--case-offset', offsetY * z + 'px')
      const margin = (el.clientHeight - (frame.h + caseHeight) * z) / 2
      el.style.setProperty('--stage-bottom', margin >= 60 ? Math.round((margin - 45) / 2) + 'px' : '20px')
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [frame.w, frame.h, staged, phone, framed, caseWidth, caseHeight, offsetY])

  useLayoutEffect(() => {
    if (!list) return
    const active = navigator.current?.querySelector<HTMLElement>('[aria-current=true]')
    active?.focus({ preventScroll: true })
    active?.scrollIntoView({ block: 'center' })
  }, [list])

  useLayoutEffect(() => {
    if (!jump) return
    const clear = window.setTimeout(() => setJump(''), 3500)
    return () => clearTimeout(clear)
  }, [jump])

  useLayoutEffect(() => {
    return () => {
      for (const media of doc?.querySelectorAll<HTMLMediaElement>('audio,video') ?? []) media.pause()
    }
  }, [doc])

  useLayoutEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented) return
      const target = e.target as HTMLElement
      const k = e.key
      if (k === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (list || jump) showList(false)
        else close()
        return
      }
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        target.closest('input,textarea,select,audio,video,[contenteditable]')
      )
        return
      if (k === 'Tab') {
        reveal()
        return
      }
      if (slides && (k === 'f' || k === 'F')) {
        if (!e.repeat) toggleFullscreen()
      } else if (count > 1 && (k === 'g' || k === 'G')) {
        showList(!list)
      } else if (count > 1 && /^\d$/.test(k)) {
        const value = Number(jump + k)
        setJump(String(value > count ? k : value))
        reveal()
      } else if (jump && k === 'Enter') {
        if (frames[Number(jump) - 1]) go(Number(jump) - 1)
        setJump('')
      } else if (list) {
        const rows = Array.from(navigator.current!.querySelectorAll('button'))
        const start = rows.indexOf(document.activeElement as HTMLButtonElement)
        if (k === 'Home') rows[0].focus()
        else if (k === 'End') rows.at(-1)?.focus()
        else if (k === 'ArrowRight') rows[start + 1]?.focus()
        else if (k === 'ArrowLeft') rows[start - 1]?.focus()
        else if (k === 'ArrowDown' || k === 'ArrowUp') {
          const columns = getComputedStyle(rows[0].parentElement!).gridTemplateColumns.split(' ').length
          rows[start + (k === 'ArrowDown' ? columns : -columns)]?.focus()
        } else return
      } else if (target.closest(interactive) && (k === ' ' || k === 'Enter')) {
        if (!target.matches('[data-go]:not(button, a[href])')) return
        target.click()
      } else if (
        !slides &&
        ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' ', 'Home', 'End'].includes(k) &&
        doc &&
        doc.documentElement.scrollHeight > doc.documentElement.clientHeight
      ) {
        if (target.ownerDocument === doc) return
        const root = doc.documentElement
        if (k === 'Home' || k === 'End') root.scrollTop = k === 'Home' ? 0 : root.scrollHeight
        else
          root.scrollBy(
            0,
            (k === 'ArrowUp' || k === 'PageUp' || (k === ' ' && e.shiftKey) ? -1 : 1) *
              (k.startsWith('Arrow') ? 48 : root.clientHeight * 0.9),
          )
      } else if (k === 'Home') go(0)
      else if (k === 'End') go(count - 1)
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(k) || (k === ' ' && e.shiftKey)) go(index - 1)
      else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) go(index + 1)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    function secondPress(e: MouseEvent) {
      if (e.detail >= 2) clearTimeout(advance.current)
    }
    function doubleClick(e: MouseEvent) {
      if (!slides || list || e.defaultPrevented || (e.target as Element).closest(interactive)) return
      e.preventDefault()
      doc?.getSelection()?.removeAllRanges()
      toggleFullscreen()
    }
    function click(e: MouseEvent) {
      clearTimeout(advance.current)
      if (list) {
        e.preventDefault()
        showList(false)
        return
      }
      const target = e.target as HTMLElement
      // Native playback controls are retargeted to the enclosing media element.
      if (target.closest('audio,video')) return
      const link = target.closest<HTMLElement>('[data-go]')
      const href = target.closest('a')?.getAttribute('href')
      if (link) {
        e.preventDefault()
        go(Number(link.dataset.go) - 1, link.dataset.goHash)
      } else if (href?.startsWith('#') && doc) {
        e.preventDefault()
        anchor(doc, href)
      } else if (slides && !target.closest(interactive) && !doc?.getSelection()?.toString()) {
        clickSlide(e.detail)
      }
    }
    window.addEventListener('keydown', key, true)
    doc?.addEventListener('keydown', key)
    doc?.addEventListener('mousedown', secondPress)
    doc?.addEventListener('click', click)
    doc?.addEventListener('dblclick', doubleClick)
    doc?.addEventListener('pointermove', reveal)
    return () => {
      window.removeEventListener('keydown', key, true)
      doc?.removeEventListener('keydown', key)
      doc?.removeEventListener('mousedown', secondPress)
      doc?.removeEventListener('click', click)
      doc?.removeEventListener('dblclick', doubleClick)
      doc?.removeEventListener('pointermove', reveal)
    }
  })

  const idle = hidden && !list && !jump && !phone
  useLayoutEffect(() => {
    if (!doc || !slides || !idle) return
    const cursor = doc.createElement('style')
    cursor.textContent = '* { cursor: none !important }'
    doc.head.append(cursor)
    return () => cursor.remove()
  }, [doc, slides, idle])
  return (
    <div
      ref={stage}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={d.name}
      className={
        'preview sr-stage' +
        (framed ? ' sr-phone' : '') +
        (phone || framed || staged ? ' sr-app' : '') +
        (idle ? ' sr-idle' : '') +
        (alreadyFull && windowed ? ' sr-inset' : '')
      }
      onPointerMove={reveal}
      onMouseDown={(e) => {
        if (e.detail >= 2) clearTimeout(advance.current)
      }}
      onDoubleClick={(e) => {
        if (slides && !list && e.target === stage.current) toggleFullscreen()
      }}
      onClick={(e) => {
        if (e.target !== stage.current) return
        if (list) showList(false)
        else if (slides) clickSlide(e.detail)
      }}
    >
      <div className="sr-projection" style={{ width: frame.w, height: frame.h }}>
        {frame.dc ? (
          <LiveBoard
            key={frame.id}
            design={d}
            frame={frame}
            assets={assets}
            hash={target}
            go={go}
            back={
              trail.current.length
                ? () => {
                    go(trail.current.pop()!, '', false)
                  }
                : undefined
            }
            onKey={(key) =>
              stage.current?.dispatchEvent(
                new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
              )
            }
            onPointer={reveal}
          />
        ) : (
          <FrameView
            key={slides ? d.id : frame.id}
            b={frame}
            assets={assets}
            preview
            load={(document) => {
              if (destination.current) anchor(document, destination.current)
              destination.current = ''
              loaded(document)
            }}
          />
        )}
        {framed && <Device frame={screen} />}
      </div>
      <div className="sr-dock" ref={controls} onFocus={reveal} onPointerLeave={reveal}>
        {jump && (
          <div className="sr-jump" role="status">
            Go to {unit} {jump} <kbd>↵</kbd>
          </div>
        )}
        {list && (
          <div className="sr-navigator" ref={navigator} aria-label={'Browse ' + unit + 's'}>
            <div className="sr-label">
              <strong>{d.name}</strong>
              <span>
                {count} {unit}s
              </span>
            </div>
            <div className="sr-rows">
              {frames.map((board, i) => (
                <button key={board.id} aria-current={i === index} onClick={() => go(i)}>
                  <Artwork b={board} assets={assets} />
                  <div className="sr-caption">
                    <span>{i + 1}</span>
                    <strong>{board.name}</strong>
                    {i === index && <Check />}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="sr-strip">
          {count > 1 && (
            <>
              <Btn
                title="Previous"
                aria-keyshortcuts="ArrowLeft"
                disabled={!index}
                onClick={() => go(index - 1)}
              >
                <ChevronLeft />
              </Btn>
              <Btn
                title={'Browse ' + unit + 's'}
                aria-expanded={list}
                aria-keyshortcuts="G"
                onClick={() => showList(!list)}
              >
                <LayoutGrid />
                <span aria-live="polite" aria-atomic="true" className="sr-position">
                  {index + 1} <span>/</span> {count}
                </span>
              </Btn>
              <Btn
                title="Next"
                aria-keyshortcuts="ArrowRight"
                disabled={index === count - 1}
                onClick={() => go(index + 1)}
              >
                <ChevronRight />
              </Btn>
              <i />
            </>
          )}
          {metrics && (
            <Btn title="Device frame" aria-pressed={device} onClick={() => setDevice(!device)}>
              {metrics.device === 'macbook' ? (
                <Laptop />
              ) : metrics.device === 'ipad' ? (
                <Tablet />
              ) : (
                <Smartphone />
              )}
            </Btn>
          )}
          {(windowed || slides || document.fullscreenElement) && (
            <Btn
              title={windowed ? 'Enter full screen' : 'Exit full screen'}
              aria-description={slides ? 'Double-click the slide or press F' : undefined}
              aria-keyshortcuts={slides ? 'F' : undefined}
              onClick={toggleFullscreen}
            >
              {windowed ? <Maximize /> : <Minimize />}
            </Btn>
          )}
          <Btn title="Exit preview" aria-keyshortcuts="Escape" onClick={close}>
            <X /> Exit <kbd>esc</kbd>
          </Btn>
        </div>
      </div>
    </div>
  )
}
