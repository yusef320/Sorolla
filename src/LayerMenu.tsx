import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  History,
  ListVideo,
  ArrowDown,
  ArrowUp,
  BringToFront,
  Check,
  ChevronRight,
  Clipboard,
  Copy,
  CopyPlus,
  Group,
  Image,
  Layers2,
  LockKeyhole,
  LockKeyholeOpen,
  SendToBack,
  Shapes,
  Trash2,
  Type,
  Ungroup,
} from 'lucide-react'
import { clamp, inspectHTML, getElement, normalize, parse } from './html'
import { layerStatus, moveLayers, runLayerAction, type LayerAction } from './layers'
import type { Board } from './model'
import { current, edit, fail } from './store'
import './layer-menu.css'

export type LayerContext = { x: number; y: number; ids: string[]; frame: string }
type Props = {
  b: Board
  ids: string[]
  drill?: boolean
  select: (ids: string[], drill?: boolean) => void
  context?: LayerContext
  close: () => void
}
const commands = {
  copy: ['Copy', Copy, '⌘C'],
  paste: ['Paste', Clipboard, '⌘V'],
  duplicate: ['Duplicate', CopyPlus, '⌘D'],
  front: ['Bring to front', BringToFront, '⇧⌘]'],
  forward: ['Bring forward', ArrowUp, '⌘]'],
  backward: ['Send backward', ArrowDown, '⌘['],
  back: ['Send to back', SendToBack, '⇧⌘['],
  group: ['Group', Group, '⌘G'],
  ungroup: ['Ungroup', Ungroup, '⇧⌘G'],
  lock: ['Lock', LockKeyhole, '⇧⌘L'],
  unlock: ['Unlock', LockKeyholeOpen, '⇧⌘L'],
  delete: ['Delete', Trash2, '⌫'],
} as const
const excluded =
  'input,textarea,select,[contenteditable],[role=separator],.cp-chat,.sidebar,.tabs,.rail,.inspector'
const blocked = '.preview,.veil,dialog[open],.move-chat,.popover,.draft-stage'
function live(b: Board) {
  return (
    document.querySelector<HTMLIFrameElement>(
      '.canvas .board[data-frame="' + CSS.escape(b.id) + '"] iframe',
    )?.contentDocument ?? undefined
  )
}
function itemLabel(el: HTMLElement) {
  const shape = el.dataset.shape
  const label =
    el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('placeholder') || el.title
  const text = el.innerText?.trim().replace(/\s+/g, ' ')
  const name = shape
    ? shape[0].toUpperCase() + shape.slice(1)
    : el.localName === 'svg'
      ? 'Drawing'
      : el.localName === 'img'
        ? 'Image'
        : el.localName === 'div'
          ? 'Container'
          : el.localName[0].toUpperCase() + el.localName.slice(1)
  return (
    label ||
    (el.children.length && !el.matches('button,p,h1,h2,h3,h4,h5,h6,a') ? name : text) ||
    name
  ).slice(0, 80)
}
function allowed(action: LayerAction, status: ReturnType<typeof layerStatus>) {
  if (action === 'paste') return status.canPaste
  if (!status.count) return false
  if (action === 'copy') return true
  if (status.locked) return action === 'unlock'
  if (action === 'group') return status.canGroup
  if (action === 'ungroup') return status.grouped
  return action !== 'unlock'
}
function command(e: KeyboardEvent): LayerAction | 'toggle' | undefined {
  const cmd = e.metaKey || e.ctrlKey
  if (!cmd) return e.key === 'Backspace' || e.key === 'Delete' ? 'delete' : undefined
  if (e.altKey) return
  const key = e.key.toLowerCase()
  if (key === 'g') return e.shiftKey ? 'ungroup' : 'group'
  if (e.code === 'BracketRight' || key === ']') return e.shiftKey ? 'front' : 'forward'
  if (e.code === 'BracketLeft' || key === '[') return e.shiftKey ? 'back' : 'backward'
  if (e.shiftKey) return key === 'l' ? 'toggle' : undefined
  return key === 'c' ? 'copy' : key === 'v' ? 'paste' : key === 'd' ? 'duplicate' : undefined
}
const shifts: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

export function LayerMenu({ b, ids, select, context, close, drill = false }: Props) {
  const menu = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLButtonElement>(null)
  const [expanded, expand] = useState(false)
  const pendingFocus = useRef(false)
  const timeout = useRef<number>(0)
  const [outlined, outline] = useState('')
  const active = context?.frame === b.id ? context : undefined
  const status = active ? layerStatus(b, ids, drill) : undefined
  const lock = status?.locked ? 'unlock' : 'lock'
  const doc = active ? (live(b) ?? inspectHTML(b.html)) : undefined
  const layers =
    doc && active
      ? [...new Set(active.ids)].flatMap((id) => {
          const el = getElement(doc, id)
          if (!el || el === doc.body) return []
          const Icon =
            el.dataset.shape || el.localName === 'svg'
              ? Shapes
              : el.localName === 'img'
                ? Image
                : el.children.length
                  ? Layers2
                  : Type
          return [{ id, name: itemLabel(el), Icon }]
        })
      : []
  function dismiss() {
    clearTimeout(timeout.current)
    outline('')
    expand(false)
    close()
  }
  function openList(keyboard = false) {
    clearTimeout(timeout.current)
    if (keyboard && list.current) list.current.querySelector('button')?.focus()
    else pendingFocus.current = keyboard
    expand(true)
  }
  function previewBounds() {
    if (!doc || !outlined) return
    const frame = doc.defaultView?.frameElement
    const el = getElement(doc, outlined)
    if (!frame || !el) return
    const rect = el.getBoundingClientRect()
    const area = frame.getBoundingClientRect()
    const x = area.width / b.w,
      y = area.height / b.h
    return {
      left: area.left + rect.left * x,
      top: area.top + rect.top * y,
      width: rect.width * x,
      height: rect.height * y,
    }
  }
  function perform(action: LayerAction) {
    if (active) dismiss()
    if (!allowed(action, status ?? layerStatus(b, ids, drill))) return
    const next = runLayerAction(action, b, ids, live(b), drill)
    if (action !== 'copy') select(next, drill && next.length === 1 && next[0] === ids[0])
  }
  useLayoutEffect(() => {
    if (!active) return
    outline('')
    expand(false)
    const panel = menu.current!
    const position = () => {
      const x =
        active.x + panel.offsetWidth + 12 <= innerWidth ? active.x + 2 : active.x - panel.offsetWidth - 2
      panel.style.left = clamp(x, 8, innerWidth - panel.offsetWidth - 8) + 'px'
      panel.style.top = clamp(active.y, 49, innerHeight - panel.offsetHeight - 8) + 'px'
    }
    position()
    panel.focus({ preventScroll: true })
    window.addEventListener('resize', position)
    return () => {
      clearTimeout(timeout.current)
      window.removeEventListener('resize', position)
    }
  }, [active])
  useLayoutEffect(() => {
    if (!expanded || !list.current || !picker.current) return
    const box = list.current,
      anchor = picker.current
    const position = () => {
      const r = anchor.getBoundingClientRect()
      const x = r.right + box.offsetWidth + 14 < innerWidth ? r.right + 6 : r.left - box.offsetWidth - 6
      box.style.left = clamp(x, 8, innerWidth - box.offsetWidth - 8) + 'px'
      box.style.top = clamp(r.top - 5, 49, innerHeight - box.offsetHeight - 8) + 'px'
    }
    position()
    if (pendingFocus.current) {
      pendingFocus.current = false
      box.querySelector('button')?.focus()
    }
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [expanded, active])

  useEffect(() => {
    const inside = (target: EventTarget | null) =>
      target instanceof Element && !!target.closest('.layer-menu')
    const outside = (e: Event) => {
      if (!inside(e.target)) dismiss()
    }
    const safe = (target: EventTarget | null) =>
      !document.querySelector(blocked) && target instanceof Element && !target.closest(excluded)
    function keys(e: KeyboardEvent) {
      if (e.defaultPrevented || !safe(e.target)) return
      const btn = e.target as HTMLElement
      const stop = () => {
        e.stopPropagation()
        e.preventDefault()
      }
      if (active) {
        if (e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'Tab') {
          stop()
          if (expanded) {
            expand(false)
            picker.current?.focus()
          } else dismiss()
          return
        }
        if ((e.key === 'Enter' || e.key === ' ') && btn instanceof HTMLButtonElement) {
          stop()
          if (btn === picker.current) openList(true)
          else btn.click()
          return
        }
        if (e.key === 'ArrowRight' && btn === picker.current) {
          stop()
          openList(true)
          return
        }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
          stop()
          const root = list.current?.contains(btn) ? list.current : menu.current
          const rows = Array.from(root?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
          const i = rows.indexOf(btn as HTMLButtonElement)
          const next =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? rows.length - 1
                : e.key === 'ArrowDown'
                  ? (i + 1) % rows.length
                  : i < 1
                    ? rows.length - 1
                    : i - 1
          if (root === menu.current) expand(false)
          rows[next]?.focus()
          return
        }
      }
      const action = command(e)
      if (action && (ids.length || action === 'paste' || active)) {
        if (!active && action === 'copy' && !document.getSelection()?.isCollapsed) return
        if (!active && action === 'paste' && !layerStatus(b, ids, drill).canPaste) return
        stop()
        if (!e.repeat)
          perform(action === 'toggle' ? (layerStatus(b, ids, drill).locked ? 'unlock' : 'lock') : action)
        return
      }
      if (active) {
        if (e.metaKey || e.ctrlKey) dismiss()
        else e.stopPropagation()
        return
      }
      const delta = shifts[e.key]
      if (!ids.length || !delta || e.ctrlKey || e.metaKey || btn.closest('.toolbar')) return
      stop()
      if (layerStatus(b, ids, drill).locked) return
      try {
        const source = parse(b.html),
          n = e.shiftKey ? 10 : 1
        moveLayers(source, ids, delta[0] * n, delta[1] * n, live(b), drill)
        edit((d) => {
          const frame = d.frames.find((f) => f.id === b.id)
          if (frame && frame.html === b.html) frame.html = normalize(source.documentElement.outerHTML)
        })
      } catch (error) {
        fail(error)
      }
    }
    // macOS may route Cmd-C / Cmd-V through the native Edit menu.
    function clipboard(e: ClipboardEvent) {
      if (!safe(e.target) || e.defaultPrevented || !document.getSelection()?.isCollapsed) return
      const action = e.type === 'copy' ? 'copy' : 'paste'
      if (!allowed(action, layerStatus(b, ids, drill))) return
      e.preventDefault()
      perform(action)
    }
    document.addEventListener('keydown', keys, true)
    document.addEventListener('copy', clipboard, true)
    document.addEventListener('paste', clipboard, true)
    if (active) {
      document.addEventListener('pointerdown', outside, true)
      document.addEventListener('focusin', outside)
      document.addEventListener('wheel', outside, true)
      window.addEventListener('blur', dismiss)
    }
    return () => {
      document.removeEventListener('keydown', keys, true)
      document.removeEventListener('copy', clipboard, true)
      document.removeEventListener('paste', clipboard, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('wheel', outside, true)
      window.removeEventListener('blur', dismiss)
    }
  })
  if (!active || !status) return null
  const source = ids.length === 1 ? getElement(inspectHTML(b.html), ids[0])?.getAttribute('src') : null
  const created = source?.match(/^@asset\(media-([a-f0-9-]{36})\)$/)?.[1]
  const job = created && current().w.media?.find((j) => j.design === current().d.id && j.id === created)
  function item(action: LayerAction) {
    const [label, Icon, key] = commands[action]
    return (
      <button
        role="menuitem"
        type="button"
        aria-label={label}
        title={label}
        className={action === 'delete' ? 'destructive' : ''}
        disabled={!allowed(action, status!)}
        onPointerEnter={() => {
          clearTimeout(timeout.current)
          if (expanded) timeout.current = window.setTimeout(() => expand(false), 170)
        }}
        onClick={() => perform(action)}
      >
        <Icon />
        <span>{label}</span>
        <kbd>{key}</kbd>
      </button>
    )
  }
  const bounds = expanded && previewBounds()
  return createPortal(
    <>
      {bounds && <div aria-hidden="true" className="layer-hover" style={bounds} />}
      <div
        role="menu"
        aria-label="Layer actions"
        className="layer-menu"
        ref={menu}
        tabIndex={-1}
        onContextMenu={(e) => e.preventDefault()}
      >
        {item('copy')}
        {item('paste')}
        {item('duplicate')}
        {!!layers.length && (
          <button
            type="button"
            role="menuitem"
            ref={picker}
            aria-label="Select layer"
            title="Select layer"
            aria-haspopup="menu"
            aria-expanded={expanded}
            onPointerEnter={() => openList()}
            onClick={() => openList()}
          >
            <Layers2 />
            <span>Select layer</span>
            <ChevronRight />
          </button>
        )}
        <hr />
        {item('front')}
        {item('forward')}
        {item('backward')}
        {item('back')}
        <hr />
        {item('group')}
        {status.grouped && item('ungroup')}
        {item(lock)}
        <hr />
        {job && (
          <button
            type="button"
            role="menuitem"
            title="Review media"
            onClick={() => {
              dismiss()
              window.dispatchEvent(
                new CustomEvent('open-media', { detail: { jobId: job.id, frame: b.id, target: ids[0] } }),
              )
            }}
          >
            <ListVideo />
            <span>Review media</span>
          </button>
        )}
        <button
          type="button"
          role="menuitem"
          title="Version history"
          onClick={() => {
            dismiss()
            window.dispatchEvent(new CustomEvent('action', { detail: 'versions' }))
          }}
        >
          <History />
          <span>Version history</span>
        </button>
        {item('delete')}
      </div>
      {expanded && !!layers.length && (
        <div
          role="menu"
          aria-label="Select layer"
          className="layer-menu layer-choices"
          ref={list}
          onContextMenu={(e) => e.preventDefault()}
          onPointerEnter={() => clearTimeout(timeout.current)}
          onPointerLeave={() => outline('')}
        >
          {layers.map(({ id, name, Icon }) => (
            <button
              type="button"
              key={id}
              role="menuitem"
              title={name}
              aria-label={name}
              onPointerEnter={() => outline(id)}
              onFocus={() => outline(id)}
              onClick={() => {
                dismiss()
                select([id], true)
              }}
            >
              <Icon />
              <span>{name}</span>
              {ids.includes(id) && <Check />}
            </button>
          ))}
        </div>
      )}
    </>,
    document.body,
  )
}
