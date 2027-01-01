import { useLayoutEffect, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'
import { Check, Copy, Heading1, Pencil, StickyNote, Trash2 } from 'lucide-react'
import type { Tool, View } from './Canvas'
import type { CanvasNote } from './model'
import { drag } from './canvas-drag'
import { clamp, uid } from './html'
import { edit } from './store'
import { Btn } from './ui'
import './canvas-notes.css'

const papers = [
  ['orange', 'Peach'],
  ['yellow', 'Butter'],
  ['green', 'Mint'],
  ['blue', 'Sky'],
  ['pink', 'Rose'],
] as const

type Props = {
  design: string
  notes: CanvasNote[]
  layer: RefObject<HTMLDivElement | null>
  view: View
  live: RefObject<View>
  width: number
  height: number
  tool: Tool
  activate: () => void
  reveal: (note: CanvasNote) => void
}

export function CanvasNotes({
  design,
  notes,
  layer,
  view,
  live,
  width,
  height,
  tool,
  activate,
  reveal,
}: Props) {
  // Drafts and drag previews are transient. Each finished gesture or editing
  // session becomes one undo step, regardless of the number of keystrokes.
  const [draft, setDraft] = useState<CanvasNote>()
  const [preview, setPreview] = useState<CanvasNote>()
  const [selected, select] = useState('')
  const active = preview ?? draft ?? notes.find((n) => n.id === selected)
  const visible = active && !notes.some((n) => n.id === active.id) ? [...notes, active] : notes

  // A keyboard tool switch doesn't move focus like a toolbar click does.
  useLayoutEffect(() => {
    if (tool !== 'select') layer.current?.querySelector<HTMLElement>(':focus')?.blur()
  }, [tool, layer])

  function begin(n: CanvasNote) {
    reveal(n)
    setDraft(n)
  }

  function save(note: CanvasNote, remove = false) {
    edit((d) => {
      if (d.id !== design) return
      const list = d.canvasNotes ?? notes
      const i = list.findIndex((n) => n.id === note.id)
      if (remove) d.canvasNotes = list.filter((n) => n.id !== note.id)
      else if (i === -1) d.canvasNotes = [...list, note]
      else d.canvasNotes = list.map((n) => (n.id === note.id ? note : n))
    })
  }

  function finish(cancel = false) {
    if (draft && !cancel && draft.text.trim() && !notes.includes(draft)) save(draft)
    setDraft(undefined)
    select('')
  }

  function place(e: PointerEvent<HTMLDivElement>) {
    if (e.button || e.ctrlKey) return
    e.stopPropagation()
    e.preventDefault()
    const area = e.currentTarget.closest('.canvas')!.getBoundingClientRect()
    const start = e.clientX - area.left
    const top = e.clientY - area.top
    const { x, y, z } = live.current
    const id = uid()
    const bounds = (dx: number, dy: number): CanvasNote => {
      const pixels = clamp(Math.abs(dx) > 8 ? Math.abs(dx) : 292, 156, width - 24)
      const left = clamp(start + (dx < -8 ? dx : 0), 12, width - pixels - 12)
      return {
        id,
        text: '',
        fill: 'orange',
        title: false,
        w: Math.round(pixels / z),
        x: Math.round((left - x) / z),
        y: Math.round((clamp(top + Math.min(0, dy), 98, height - 172) - y) / z),
        size: 14 / z,
      }
    }
    drag(
      e,
      (dx, dy) => setPreview(bounds(dx, dy)),
      (dx, dy) => {
        activate()
        setPreview(undefined)
        select(id)
        setDraft(bounds(dx, dy))
      },
      () => setPreview(undefined),
    )
  }

  function move(e: PointerEvent, n: CanvasNote, resize = false) {
    if (e.button || e.ctrlKey) return
    e.stopPropagation()
    e.preventDefault()
    if (!resize) (e.currentTarget as HTMLElement).focus({ preventScroll: true })
    const z = live.current.z
    const change = (dx: number, dy: number) =>
      resize
        ? { ...n, w: Math.max(Math.round(8 * n.size), Math.round(n.w + dx / z)) }
        : { ...n, x: Math.round(n.x + dx / z), y: Math.round(n.y + dy / z) }
    drag(
      e,
      (dx, dy) => setPreview(change(dx, dy)),
      (dx, dy) => {
        setPreview(undefined)
        if (Math.abs(dx) + Math.abs(dy) < 3) return
        const next = change(dx, dy)
        if (draft?.id === n.id) setDraft(next)
        else save(next)
      },
      () => setPreview(undefined),
    )
  }

  function patch(n: CanvasNote, fields: Partial<CanvasNote>) {
    const next = { ...n, ...fields }
    if (draft) setDraft(next)
    else save(next)
  }

  function duplicate(n: CanvasNote) {
    const offset = Math.round(24 / view.z)
    const id = uid()
    save({ ...n, source: undefined, id, x: n.x + offset, y: n.y + offset })
    requestAnimationFrame(() => {
      layer.current?.querySelector<HTMLElement>(`[data-annotation="${id}"]`)?.focus({ preventScroll: true })
    })
  }

  return (
    <>
      {tool === 'note' && <div className="canvas-note-placement" onPointerDown={place} />}
      <div
        className="canvas-annotations"
        ref={layer}
        style={
          {
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`,
            '--note-stroke': 1.5 / view.z + 'px',
          } as CSSProperties
        }
      >
        {visible.map((original) => {
          const n = active?.id === original.id ? active : original
          const editing = n.id === draft?.id
          const current = selected === n.id
          const start = n.text.indexOf('\n')
          const left = view.x + n.x * view.z
          const top = view.y + n.y * view.z
          return (
            <div
              key={n.id}
              className={n.title ? 'canvas-heading' : 'canvas-note'}
              data-annotation={n.id}
              data-fill={n.title ? undefined : n.fill}
              data-selected={current}
              role="group"
              aria-label={n.title ? 'Canvas heading' : 'Canvas note'}
              tabIndex={tool === 'select' ? 0 : -1}
              style={{
                left: n.x,
                top: n.y,
                width: n.title && !editing ? 'max-content' : n.w,
                maxWidth: n.w,
                fontSize: n.size,
              }}
              onFocus={(e) => {
                if (e.currentTarget.contains(e.relatedTarget)) return
                activate()
                select(n.id)
              }}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) finish()
              }}
              onPointerDown={(e) => {
                if (editing) e.stopPropagation()
                else move(e, n)
              }}
              onDoubleClick={() => {
                if (!editing) begin(n)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  e.preventDefault()
                  finish(true)
                  if (!editing) e.currentTarget.blur()
                } else if (editing) {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault()
                    finish()
                  }
                  e.stopPropagation()
                } else if (e.target === e.currentTarget) {
                  if (e.key === 'Enter') begin(n)
                  else if (e.key === 'Backspace' || e.key === 'Delete') {
                    select('')
                    save(n, true)
                  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') duplicate(n)
                  else return
                  e.preventDefault()
                  e.stopPropagation()
                }
              }}
            >
              {editing ? (
                <textarea
                  autoFocus
                  aria-label={n.title ? 'Heading text' : 'Note text'}
                  placeholder={n.title ? 'Heading' : 'Write a note…'}
                  value={n.text}
                  onChange={(e) => setDraft({ ...n, text: e.target.value })}
                  style={{
                    maxHeight: Math.max(
                      60 / view.z,
                      (height - top - 110) / view.z - (n.title ? 0 : n.size * 2.2),
                    ),
                  }}
                />
              ) : start > 0 && !n.title ? (
                <>
                  <strong>{n.text.slice(0, start)}</strong>
                  {n.text.slice(start)}
                </>
              ) : (
                n.text
              )}
              {current && (
                <>
                  <div
                    className="canvas-note-tools"
                    role="group"
                    aria-label="Note tools"
                    style={{
                      left: (clamp(left, 8, width - 260) - left) / view.z,
                      bottom: `calc(100% + ${Math.min(8, top - 86) / view.z}px)`,
                      transform: `scale(${1 / view.z})`,
                    }}
                    onPointerDown={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    {!n.title &&
                      papers.map(([fill, label]) => (
                        <Btn
                          key={fill}
                          title={label + ' note'}
                          aria-pressed={fill === n.fill}
                          onClick={() => patch(n, { fill })}
                        >
                          <span data-fill={fill}>{fill === n.fill && <Check />}</span>
                        </Btn>
                      ))}
                    <Btn
                      title={n.title ? 'Turn into note' : 'Turn into heading'}
                      onClick={() =>
                        patch(n, {
                          title: !n.title,
                          size: n.title ? n.size / 2.5 : n.size * 2.5,
                          fill: n.fill || 'orange',
                        })
                      }
                    >
                      {n.title ? <StickyNote /> : <Heading1 />}
                    </Btn>
                    {!editing && (
                      <Btn title="Duplicate note" onClick={() => duplicate(n)}>
                        <Copy />
                      </Btn>
                    )}
                    <Btn
                      title="Delete note"
                      onClick={() => {
                        if (notes.some((item) => item.id === n.id)) save(n, true)
                        finish(true)
                      }}
                    >
                      <Trash2 />
                    </Btn>
                    {editing ? (
                      <Btn title="Save note" className="active" onClick={() => finish()}>
                        <Check />
                      </Btn>
                    ) : (
                      <Btn title="Edit note" onClick={() => begin(n)}>
                        <Pencil />
                      </Btn>
                    )}
                  </div>
                  <div
                    className="canvas-note-width"
                    role="separator"
                    aria-label="Resize note"
                    aria-orientation="vertical"
                    style={{ transform: `translate(50%, -50%) scale(${1 / view.z})` }}
                    onPointerDown={(e) => move(e, n, true)}
                  />
                </>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
