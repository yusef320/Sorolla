import { removeSketches } from './store'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Bold,
  Check,
  ChevronDown,
  ChevronUp,
  createLucideIcon,
  Hand,
  ImagePlus,
  Italic,
  Minus,
  Pencil,
  StickyNote,
  Undo2,
  Trash2,
  Eraser,
  Plus,
  X,
} from 'lucide-react'
import { inline, type Tool } from './Canvas'
import { CommentGlyph } from './Feedback'
import { clamp, getElement, textOnly } from './html'
import { isLocked } from './layers'
import type { Board } from './model'
import { aspect, shapeClip } from './shapes'
import { Btn } from './ui'
import './palette.css'
import './comment-cursor.css'

export type Typography = { font: string; size: number; bold: boolean; italic: boolean }
export const defaultTypography: Typography = {
  font: 'Helvetica Neue',
  size: 32,
  bold: false,
  italic: false,
}
const glyph = (name: string, d: string) => createLucideIcon(name, [['path', { d, key: 'outline' }]])
const Arrow = glyph(
  'SelectLayer',
  'M4 5.2q-.68-1.85 1.15-1.05l14.6 6.35q1.42.62-.07 1.13l-5.31 1.85q-.87.3-1.2 1.16l-2 5.12q-.58 1.49-1.14 0Z',
)
const Frame = glyph('Frame', 'M7 2.5v19M17 2.5v19M2.5 7h19M2.5 17h19')
const Text = glyph('Type', 'M4.5 7V4.5h15V7M12 5v14.5M9 19.5h6')
const Figures = glyph(
  'Figures',
  'M8 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v3M21 15a6 6 0 1 1-12 0 6 6 0 1 1 12 0Z',
)
export const tools = [
  ['select', Arrow, 'Select', 'V'],
  ['pan', Hand, 'Pan', 'H'],
  ['frame', Frame, 'Frame', 'F'],
  ['text', Text, 'Text', 'T'],
  ['note', StickyNote, 'Note', 'N'],
  ['shape', Figures, 'Shape', 'R'],
  ['pencil', Pencil, 'Pencil', 'P'],
  ['comment', CommentGlyph, 'Comment', 'C'],
] as const
const shapes = ['Rectangle', 'Ellipse', 'Triangle', 'Diamond', 'Hexagon', 'Star']
export const swatches = [
  ['Ink', '#24262a'],
  ['Slate', '#747b86'],
  ['White', '#ffffff'],
  ['Rose', '#e34269'],
  ['Coral', '#fa684d'],
  ['Gold', '#efa520'],
  ['Lime', '#a1bd46'],
  ['Jade', '#1ca77f'],
  ['Sky', '#21a6cf'],
  ['Blue', '#2875ef'],
  ['Violet', '#955bdd'],
] as const
export const fonts = [
  'Helvetica Neue',
  'Georgia',
  'Avenir Next',
  'Futura',
  'Palatino',
  'Arial',
  'Baskerville',
  'Courier New',
  'Menlo',
  'Times New Roman',
  'Verdana',
]
type Panel = 'shape' | 'text' | 'pencil' | 'insert'
const labels = { shape: 'Shape options', text: 'Text options', pencil: 'Pencil options', insert: 'Insert' }
const anchor = (panel: Panel | undefined, paged: boolean) => {
  const name = panel === 'pencil' ? 'pencil-options' : panel === 'shape' && !paged ? 'insert' : panel
  return '[data-tool="' + name + '"]'
}
type Props = {
  tool: Tool
  setTool: (t: Tool) => void
  shape: string
  changeShape: (shape: string) => void
  color: string
  ink: (value: string) => void
  stroke: number
  setStroke: (value: number) => void
  typography: Typography
  setTypography: (value: Typography) => void
  b: Board
  id: string
  action: (name: string) => void
  paged: boolean
  comments: number
  review: () => void
}

export function Adjust({
  label,
  value,
  commit,
  max,
}: {
  label: string
  value: number
  commit: (v: number) => void
  max: number
}) {
  return (
    <div className="palette-adjust">
      <Btn
        title={'Decrease ' + label.toLowerCase()}
        disabled={value <= 1}
        onClick={() => commit(value - 1)}
      >
        <Minus />
      </Btn>
      <input
        key={value}
        aria-label={label}
        type="number"
        min={1}
        max={max}
        defaultValue={value}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
        onBlur={(e) => {
          const el = e.currentTarget
          const n = el.value ? clamp(Math.round(Number(el.value)), 1, max) : value
          if (n !== value) commit(n)
          el.value = String(n)
        }}
      />
      <span>px</span>
      <Btn
        title={'Increase ' + label.toLowerCase()}
        disabled={value >= max}
        onClick={() => commit(value + 1)}
      >
        <Plus />
      </Btn>
    </div>
  )
}
export function isDark(value: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(value.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return r * 0.2126 + g * 0.7152 + b * 0.0722 < 0.18
}
export function Swatch({ value, picked }: { value: string; picked: boolean }) {
  const dark = isDark(value)
  return (
    <span style={{ backgroundColor: value, color: dark ? '#fff' : '#141519' }}>
      {picked && <Check aria-hidden="true" />}
    </span>
  )
}
function Colors({ color, apply }: { color: string; apply: (v: string) => void }) {
  const current = color.toLowerCase()
  const preset = swatches.some(([, hex]) => hex === current)
  const display = current.toUpperCase()
  return (
    <>
      <label className="palette-hex">
        Color
        <input
          key={display}
          type="text"
          spellCheck={false}
          autoComplete="off"
          aria-label="Hex color"
          defaultValue={display}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.blur()
            }
          }}
          onBlur={(e) => {
            const field = e.currentTarget
            const code = field.value.trim().replace(/^#/, '').toLowerCase()
            const full = code.length === 3 ? code.replace(/./g, '$&$&') : code
            if (/^[0-9a-f]{6}$/.test(full) && '#' + full !== current) apply('#' + full)
            field.value = display
          }}
        />
      </label>
      <div className="palette-colors" role="group" aria-label="Color">
        {swatches.map(([name, hex]) => (
          <Btn key={name} title={name} aria-pressed={hex === current} onClick={() => apply(hex)}>
            <Swatch value={hex} picked={hex === current} />
          </Btn>
        ))}
        <label title="Custom color" className={preset ? '' : 'picked'}>
          <input
            type="color"
            aria-label="Custom color"
            value={current}
            onChange={(e) => apply(e.currentTarget.value)}
          />
          {preset ? <span /> : <Swatch value={current} picked />}
        </label>
      </div>
    </>
  )
}
export function hex(rgb: string | undefined) {
  const channels = rgb?.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  return channels
    ? '#' +
        channels
          .slice(1)
          .map((n) => Number(n).toString(16).padStart(2, '0'))
          .join('')
    : undefined
}

// Read the computed values in the live design, including styles inherited from
// the workspace. Commit only the changed field to the editable source.
function target(frame: HTMLIFrameElement | null, id: string, panel: Panel) {
  const doc = frame?.contentDocument
  const el = doc && id ? getElement(doc, id) : null
  if (!el || !doc?.defaultView || isLocked(el)) return
  const style = doc.defaultView.getComputedStyle(el)
  if (
    panel === 'text' &&
    ((textOnly(el) && el.textContent?.trim()) ||
      el.tagName === 'INPUT' ||
      el.matches('p,h1,h2,h3,h4,h5,h6,a,button,li,blockquote'))
  ) {
    return {
      typography: {
        font: style.fontFamily.split(',')[0].replaceAll('"', ''),
        size: Math.round(parseFloat(style.fontSize)),
        bold: parseInt(style.fontWeight) >= 600,
        italic: style.fontStyle === 'italic',
      },
      color: hex(style.color),
    }
  }
  if (
    panel === 'shape' &&
    (el.hasAttribute('data-shape') ||
      (el.tagName === 'DIV' &&
        !el.hasChildNodes() &&
        el.style.position === 'absolute' &&
        el.style.zIndex === '10' &&
        el.style.background))
  ) {
    return {
      shape: el.dataset.shape || (el.style.borderRadius === '50%' ? 'ellipse' : 'rectangle'),
      color: hex(style.backgroundColor),
    }
  }
}
function Options({
  p,
  panel,
  close,
  openShapes,
}: {
  p: Props
  panel: Panel
  close: () => void
  openShapes: () => void
}) {
  const { b, id } = p
  const el = useRef<HTMLDivElement>(null)
  const frame = document.querySelector<HTMLIFrameElement>(
    '.canvas .board[data-frame="' + CSS.escape(b.id) + '"] iframe',
  )
  const [, refresh] = useState(0)
  useLayoutEffect(() => {
    const redraw = () => refresh((n) => n + 1)
    frame?.addEventListener('load', redraw)
    return () => frame?.removeEventListener('load', redraw)
  }, [frame])
  useLayoutEffect(() => {
    const pop = el.current!,
      bar = pop.parentElement!,
      main = bar.closest('main')!
    const trigger = bar.querySelector<HTMLElement>(anchor(panel, p.paged))!
    const place = () => {
      const center = trigger.offsetLeft + trigger.offsetWidth / 2
      const inset = bar.getBoundingClientRect().left - main.getBoundingClientRect().left
      const left = clamp(
        center - pop.offsetWidth / 2,
        8 - inset,
        main.clientWidth - pop.offsetWidth - inset - 8,
      )
      pop.style.left = Math.round(left) + 'px'
      pop.style.transformOrigin = center - left + 'px bottom'
    }
    const observer = new ResizeObserver(place)
    observer.observe(main)
    observer.observe(bar)
    observer.observe(pop)
    place()
    return () => observer.disconnect()
  }, [panel, p.paged])
  const match = target(frame, id, panel)
  const [newLayer, setNewLayer] = useState(false)
  const selected = newLayer ? undefined : match
  const type = selected?.typography ?? p.typography
  const color = selected?.color ?? p.color
  const shape = selected?.shape ?? p.shape
  const stroke = p.stroke
  useLayoutEffect(() => {
    const list = el.current?.querySelector<HTMLElement>('.palette-fonts')
    const active = list?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!list || !active) return
    const top = active.offsetTop - list.offsetTop
    if (top < list.scrollTop || top + active.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = Math.max(0, top - (list.clientHeight - active.offsetHeight) / 2)
    }
  }, [type.font])
  function applyColor(c: string) {
    if (c === color.toLowerCase() && c === p.color.toLowerCase()) return
    p.ink(c)
    if (selected)
      inline(b, id, (node) => {
        if (panel === 'shape') node.style.backgroundColor = c
        if (panel === 'text') node.style.color = c
      })
  }
  function applyFont(patch: Partial<Typography>) {
    p.setTypography({ ...p.typography, ...patch })
    if (selected)
      inline(b, id, (node) => {
        if (patch.font) node.style.fontFamily = patch.font
        if (patch.size) node.style.fontSize = patch.size + 'px'
        if (patch.bold !== undefined) node.style.fontWeight = patch.bold ? '700' : '400'
        if (patch.italic !== undefined) node.style.fontStyle = patch.italic ? 'italic' : 'normal'
      })
  }
  function applyShape(name: string) {
    p.changeShape(name)
    if (selected)
      inline(b, id, (node) => {
        node.dataset.shape = name
        node.style.borderRadius = name === 'ellipse' ? '50%' : '0'
        node.style.clipPath = shapeClip[name]
      })
  }
  function applyStroke(n: number) {
    p.setStroke(n)
  }
  return (
    <div className={'palette-popup palette-' + panel} ref={el} role="dialog" aria-label={labels[panel]}>
      {panel === 'insert' ? (
        <>
          {!p.paged && (
            <Btn title="Shape" aria-keyshortcuts="R" onClick={openShapes}>
              <Figures />
              Shape
              <span className="grow" />
              <kbd>R</kbd>
            </Btn>
          )}
          <Btn
            title="Reference images"
            onClick={() => {
              close()
              p.action('assets')
            }}
          >
            <ImagePlus />
            Reference images
          </Btn>
          <Btn
            title="Add blank frame"
            onClick={() => {
              close()
              p.action('blank')
            }}
          >
            <Plus />
            Add blank frame
          </Btn>
        </>
      ) : (
        <>
          <header>
            <b>{panel === 'text' ? 'Text' : panel === 'shape' ? 'Shape' : 'Reference sketch'}</b>
            <div className="grow" />
            {match && (
              <div className="palette-apply">
                <Btn title="Style selection" aria-pressed={!newLayer} onClick={() => setNewLayer(false)}>
                  Selection
                </Btn>
                <Btn title="Style new objects" aria-pressed={newLayer} onClick={() => setNewLayer(true)}>
                  New
                </Btn>
              </div>
            )}
            <Btn title="Close options" onClick={close}>
              <X />
            </Btn>
          </header>
          {panel === 'text' && (
            <>
              <div className="palette-fonts" role="group" aria-label="Font family">
                {(fonts.includes(type.font) ? fonts : [type.font, ...fonts]).map((font) => (
                  <Btn
                    key={font}
                    title={font}
                    aria-pressed={font === type.font}
                    onClick={() => applyFont({ font })}
                  >
                    <span style={{ fontFamily: font }}>{font}</span>
                    {font === type.font && <Check />}
                  </Btn>
                ))}
              </div>
              <div className="palette-line">
                <Adjust
                  label="Font size"
                  value={type.size}
                  max={1024}
                  commit={(size) => applyFont({ size })}
                />
                <div className="grow" />
                <Btn title="Bold" aria-pressed={type.bold} onClick={() => applyFont({ bold: !type.bold })}>
                  <Bold />
                </Btn>
                <Btn
                  title="Italic"
                  aria-pressed={type.italic}
                  onClick={() => applyFont({ italic: !type.italic })}
                >
                  <Italic />
                </Btn>
              </div>
            </>
          )}
          {panel === 'shape' && (
            <>
              <div className="palette-shapes">
                {shapes.map((name) => {
                  const figure = name.toLowerCase()
                  return (
                    <Btn
                      key={name}
                      title={name}
                      aria-pressed={figure === shape}
                      onClick={() => applyShape(figure)}
                    >
                      <span
                        className="palette-figure"
                        style={{
                          aspectRatio: figure === 'rectangle' ? 4 / 3 : aspect(figure),
                          clipPath: shapeClip[figure],
                          borderRadius: figure === 'ellipse' ? '50%' : figure === 'rectangle' ? '2px' : 0,
                        }}
                      />
                      {name}
                    </Btn>
                  )
                })}
              </div>
              <div className="palette-hint">
                Hold <kbd>⇧ Shift</kbd> to keep proportions
              </div>
            </>
          )}
          {panel === 'pencil' && (
            <>
              <div className="palette-line">
                <span>Stroke</span>
                <div className="grow" />
                <Adjust label="Stroke width" value={stroke} max={128} commit={applyStroke} />
              </div>
              <div className="palette-strokes">
                {[1, 3, 5, 8, 12, 16].map((width) => (
                  <Btn
                    key={width}
                    title={width + ' px'}
                    aria-pressed={width === stroke}
                    onClick={() => applyStroke(width)}
                  >
                    <span style={{ backgroundColor: color, width, height: width }} />
                  </Btn>
                ))}
              </div>
            </>
          )}
          <Colors color={color} apply={applyColor} />
        </>
      )}
    </div>
  )
}

export function Palette(p: Props) {
  const { tool, setTool, paged, action, comments } = p
  const drawing = tools.filter(([name]) => name !== 'comment' && name !== (paged ? 'note' : 'shape'))
  const [panel, show] = useState<Panel>()
  const bar = useRef<HTMLDivElement>(null)
  // The playback controls and the drawing palette live in separate layers.
  // Keep their edges aligned as the canvas or comment count changes size.
  useLayoutEffect(() => {
    const palette = bar.current!
    const main = palette.closest('main')!
    const measure = () => {
      main.style.setProperty('--palette-width', palette.offsetWidth + 'px')
      main.style.setProperty('--palette-height', palette.offsetHeight + 'px')
    }
    const observer = new ResizeObserver(measure)
    observer.observe(palette)
    measure()
    return () => {
      observer.disconnect()
      main.style.removeProperty('--palette-width')
      main.style.removeProperty('--palette-height')
    }
  }, [])
  function close() {
    bar.current?.querySelector<HTMLButtonElement>(anchor(panel, paged))?.focus({ preventScroll: true })
    show(undefined)
  }
  function activate(next: Tool | 'insert', keyboard = false, options = false) {
    const pop = next === 'shape' || next === 'text' || (next === 'pencil' && options) || next === 'insert'
    show(pop && panel !== next ? next : undefined)
    if (keyboard && pop && panel !== next)
      requestAnimationFrame(() => {
        const opened = bar.current?.querySelector('.palette-' + next)
        const initial =
          opened?.querySelector<HTMLButtonElement>(
            ':is(.palette-fonts,.palette-shapes,.palette-strokes) [aria-pressed=true]',
          ) ?? opened?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        initial?.focus({ preventScroll: true })
      })
    if (next === 'insert') return
    if (next === 'frame' && paged) action('blank')
    else setTool(next)
  }
  useEffect(() => {
    if (panel && panel !== 'insert' && tool !== panel) show(undefined)
  }, [tool, panel])
  useEffect(() => {
    function outside(e: Event) {
      if (!panel || bar.current?.contains(e.target as Node)) return
      const active = document.activeElement
      if (active instanceof HTMLInputElement && bar.current?.contains(active)) active.blur()
      show(undefined)
    }
    function key(e: KeyboardEvent) {
      if (
        document.querySelector(
          '.veil,dialog[open],.preview,.feedback-shade,.move-chat,.popover,.layer-menu',
        )
      )
        return
      const input = (e.target as Element).closest?.('input,textarea,select,[contenteditable]')
      if (panel && e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (input instanceof HTMLInputElement) input.value = input.defaultValue
        close()
        return
      }
      if (input || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const next = tools.find((t) => t[3] === e.key.toUpperCase())?.[0]
      if (next === 'text' || next === 'shape' || next === 'pencil' || (next === 'note' && !paged)) {
        e.preventDefault()
        e.stopPropagation()
        activate(next, true, e.shiftKey)
      }
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', key, true)
    }
  }, [panel, tool, paged])
  return (
    <div
      ref={bar}
      className="toolbar palette"
      role="toolbar"
      aria-label="Drawing tools"
      onKeyDown={(e) => {
        if (e.key === ' ') e.stopPropagation()
        if (
          (e.target as Element).closest('input') ||
          !(e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End')
        )
          return
        e.preventDefault()
        e.stopPropagation()
        const grid = (e.target as Element).closest('.palette-shapes, .palette-colors')
        const area = grid ?? (e.target as Element).closest('.palette-popup') ?? bar.current!
        const colors = grid?.classList.contains('palette-colors')
        const buttons = Array.from(
          area.querySelectorAll<HTMLElement>(
            area === bar.current ? ':scope > button' : colors ? 'button, input' : 'button:not(:disabled)',
          ),
        )
        const index = buttons.indexOf(e.target as HTMLElement)
        const columns = colors ? 6 : 3
        const distance = grid && (e.key === 'ArrowUp' || e.key === 'ArrowDown') ? columns : 1
        const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -distance : distance
        buttons[
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? buttons.length - 1
              : (index + step + buttons.length) % buttons.length
        ]?.focus()
      }}
    >
      {drawing.map(([name, Icon, label, key], i) => {
        const popup = name === 'shape' || name === 'text'
        return (
          <Fragment key={name}>
            <Btn
              title={label}
              aria-keyshortcuts={key}
              aria-pressed={tool === name}
              aria-expanded={popup ? panel === name : undefined}
              aria-haspopup={popup ? 'dialog' : undefined}
              data-tip={
                (name === 'pencil' ? 'Draw a reference' : name === 'frame' && paged ? 'Add page' : label) +
                '  ' +
                key
              }
              data-tool={name}
              className={(tool === name ? 'active ' : '') + (i === 2 ? 'divider' : '')}
              onClick={(e) =>
                activate(name === 'note' && tool === 'note' ? 'select' : name, e.detail === 0)
              }
            >
              <Icon size={20} fill={tool === name && name === 'select' ? 'currentColor' : 'none'} />
            </Btn>
            {name === 'pencil' && (
              <Btn
                title="Pencil options"
                aria-description={'Ink ' + p.color.toUpperCase() + ', ' + p.stroke + ' pixels'}
                data-tool="pencil-options"
                data-tip="Ink & width  ⇧P"
                aria-keyshortcuts="Shift+P"
                aria-haspopup="dialog"
                aria-expanded={panel === 'pencil'}
                onClick={(e) => activate('pencil', e.detail === 0, true)}
              >
                <span className="palette-ink" style={{ background: p.color }} />
                <ChevronDown aria-hidden="true" />
              </Btn>
            )}
          </Fragment>
        )
      })}
      <Btn
        title="Insert"
        data-tool="insert"
        aria-haspopup="dialog"
        aria-expanded={panel === 'insert' || (panel === 'shape' && !paged)}
        className={tool === 'shape' && !paged ? 'active' : undefined}
        onClick={(e) => activate('insert', e.detail === 0)}
      >
        {tool === 'shape' && !paged ? <Figures /> : <Plus />}
      </Btn>
      <Btn
        title="Place comment"
        data-tool="comment"
        aria-keyshortcuts="C"
        data-tip={tool === 'comment' ? 'Exit comment mode  Esc' : 'Place comment  C'}
        aria-pressed={tool === 'comment'}
        className={'palette-comments divider' + (tool === 'comment' ? ' active' : '')}
        onClick={() => activate(tool === 'comment' ? 'select' : 'comment')}
      >
        <CommentGlyph />
        <span>Comments</span>
      </Btn>
      <Btn
        title="Show comments"
        className="palette-comments palette-review"
        aria-description={comments + ' open ' + (comments === 1 ? 'comment' : 'comments')}
        aria-haspopup="dialog"
        onClick={() => {
          show(undefined)
          p.review()
        }}
      >
        {comments > 0 && <strong>{comments}</strong>}
        <ChevronUp aria-hidden="true" />
      </Btn>
      {tool === 'note' && !panel && (
        <div className="comment-placement" role="status">
          Click or drag to place a note <kbd>Esc</kbd>
        </div>
      )}
      {tool === 'comment' && !panel && (
        <div className="comment-placement" role="status">
          Click to place a comment <kbd>Esc</kbd>
        </div>
      )}
      {(tool === 'pencil' || tool === 'eraser') && !panel && (
        <div className="sketch-tools" role="group" aria-label="Reference sketch">
          <span>{tool === 'eraser' ? 'Erase strokes' : 'Sketch for AI'}</span>
          {(tool === 'eraser' || !!p.b.sketches?.length) && (
            <Btn
              title="Eraser"
              aria-pressed={tool === 'eraser'}
              onClick={() => setTool(tool === 'eraser' ? 'pencil' : 'eraser')}
            >
              <Eraser />
            </Btn>
          )}
          {!!p.b.sketches?.length && (
            <>
              <Btn
                title="Remove last stroke"
                aria-keyshortcuts="Backspace Delete"
                onClick={() => removeSketches(p.b.id, true)}
              >
                <Undo2 />
              </Btn>
              <Btn title="Clear sketch on this frame" onClick={() => removeSketches(p.b.id)}>
                <Trash2 />
                Clear
              </Btn>
            </>
          )}
        </div>
      )}
      {panel && (
        <Options
          p={p}
          panel={panel}
          close={close}
          openShapes={() => activate('shape', true)}
          key={panel + p.b.id + p.id}
        />
      )}
    </div>
  )
}
