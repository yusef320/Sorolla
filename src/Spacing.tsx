import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlignEndHorizontal,
  AlignCenterVertical,
  AlignCenterHorizontal,
  AlignStartVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  MessageSquareText,
  CircleCheck,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceBetween,
  Ruler,
  X,
} from 'lucide-react'
import { clamp, getElement, normalize, parse } from './html'
import { describeMove, groupMoves, measure, type Measurement, type Move } from './measure'
import type { Board } from './model'
import { edit, fail } from './store'
import { Btn } from './ui'
import './spacing.css'

type View = {
  board: HTMLElement
  doc: Document
  report: Measurement
  zoom: number
  side: 'left' | 'right'
  lower: boolean
}

const px = (value: number) => Math.round(value * 100) / 100

// Attach to the live board, never to a slide thumbnail, and stay outside
// the iframe so guides can't end up in the saved document or an export.
function useMeasurement(b: Board, id: string) {
  const [view, setView] = useState<View>()
  useLayoutEffect(() => {
    const board = document.querySelector<HTMLElement>(
      '.canvas .board[data-frame="' + CSS.escape(b.id) + '"]',
    )
    const iframe = board?.querySelector('iframe')
    const host = board?.parentElement
    if (!board || !iframe || !host) return
    let frame = 0
    let cleanup = () => {}
    const bind = () => {
      cleanup()
      const doc = iframe.contentDocument
      if (!doc?.body) return
      let active = true
      const read = () => {
        frame = 0
        if (!active) return
        const report = measure(doc, id, b)
        if (!report) return setView(undefined)
        const bounds = board.getBoundingClientRect()
        const canvas = host.getBoundingClientRect()
        const zoom = bounds.width / b.w
        const centerX = bounds.x - canvas.x + (report.selected.x + report.selected.width / 2) * zoom
        const centerY = bounds.y - canvas.y + (report.selected.y + report.selected.height / 2) * zoom
        const room = Math.max(centerX, canvas.width - centerX) - (report.selected.width * zoom) / 2
        setView({
          board,
          doc,
          report,
          zoom,
          side: centerX > canvas.width / 2 ? 'left' : 'right',
          lower: room < 320 && centerY < canvas.height / 2,
        })
      }
      function schedule() {
        if (active && !frame) frame = requestAnimationFrame(read)
      }
      const resize = new ResizeObserver(schedule)
      resize.observe(doc.body)
      resize.observe(board)
      resize.observe(host)
      const target = getElement(doc, id)
      const changes = new MutationObserver(schedule)
      changes.observe(board, { attributes: true, attributeFilter: ['style'] })
      if (target) {
        resize.observe(target)
        changes.observe(target, { attributes: true, attributeFilter: ['style'] })
      }
      doc.addEventListener('scroll', schedule, true)
      doc.fonts.ready.then(schedule)
      read()
      cleanup = () => {
        active = false
        cancelAnimationFrame(frame)
        frame = 0
        changes.disconnect()
        resize.disconnect()
        doc.removeEventListener('scroll', schedule, true)
      }
    }
    bind()
    iframe.addEventListener('load', bind)
    return () => {
      cleanup()
      iframe.removeEventListener('load', bind)
    }
  }, [b.id, b.w, b.h, id])
  return view
}

// Keep fractional design pixels and existing stylesheet translations (including
// percentages). A group edit goes through the workspace history exactly once.
function apply(b: Board, view: View, moves: Move[]) {
  try {
    const { doc, report } = view
    const latest = measure(doc, report.selected.id, b)
    if (!latest || JSON.stringify(latest) !== JSON.stringify(report)) {
      throw Error('The layout changed. Review the updated measurements and try again.')
    }
    const source = parse(b.html)
    for (const { id, dx, dy } of moves) {
      const current = getElement(doc, id)
      const el = getElement(source, id)
      if (!current || !el) throw Error('The selection changed. Select the layer again.')
      if (el.closest('[data-s-locked="true"]'))
        throw Error('Unlock the affected layer to change its spacing.')
      const style = getComputedStyle(current)
      const [x, y, z] = style.translate === 'none' ? [] : style.translate.split(/\s+(?![^()]*\))/)
      const shift = (base = '0px', offset: number) =>
        base.endsWith('px') && Number.isFinite(parseFloat(base))
          ? px(parseFloat(base) + offset) + 'px'
          : 'calc(' + base + ' + ' + px(offset) + 'px)'
      const value = [shift(x, dx), shift(y, dy), z].filter(Boolean).join(' ')
      if (!CSS.supports('translate', value))
        throw Error('This layer uses a custom transform. Edit its position manually.')
      el.style.setProperty('translate', value, el.style.getPropertyPriority('translate'))
      if (style.display === 'inline' && !(el instanceof SVGElement)) el.style.display = 'inline-block'
    }
    edit((design) => {
      const target = design.frames.find((f) => f.id === b.id)
      if (!target || target.html !== b.html) throw Error('The frame changed. Check spacing again.')
      target.html = normalize(source.documentElement.outerHTML)
    })
  } catch (error) {
    fail(error)
  }
}

function Guides({ view, moves }: { view: View; moves: Move[] }) {
  const { zoom: z, board, report } = view
  const boxes = [report.selected, ...report.neighbors]
  const labels: { x: number; y: number; w: number }[] = []
  return createPortal(
    <div className="spacing-guides" aria-hidden="true">
      <svg width="100%" height="100%">
        {report.neighbors.map((n) => (
          <rect
            key={n.id}
            className="spacing-neighbor"
            x={n.x * z}
            y={n.y * z}
            width={n.width * z}
            height={n.height * z}
          />
        ))}
        {report.issues.map((issue) => {
          if (issue.kind !== 'alignment') return null
          const group = boxes.filter((box) => issue.related.includes(box.id) || issue.id === box.id)
          const axis = issue.axis === 'x' ? 'y' : 'x'
          const start = Math.min(...group.map((box) => box[axis])) * z - 6
          const end =
            Math.max(...group.map((box) => box[axis] + (axis === 'x' ? box.width : box.height))) * z + 6
          const at = issue.target * z
          return (
            <path
              key={issue.id + issue.axis}
              className="spacing-align"
              d={axis === 'x' ? 'M' + start + ' ' + at + 'H' + end : 'M' + at + ' ' + start + 'V' + end}
            />
          )
        })}
        {report.gaps.map((g) => {
          const key = g.from + ':' + g.to
          const x = g.x1 * z,
            y = g.y1 * z,
            x2 = g.x2 * z,
            y2 = g.y2 * z
          const [a, b] = g.axis === 'x' ? [0, 4] : [4, 0]
          return (
            <g key={key} className="spacing-line">
              <line x1={x} y1={y} x2={x2} y2={y2} />
              <line x1={x - a} y1={y - b} x2={x + a} y2={y + b} />
              <line x1={x2 - a} y1={y2 - b} x2={x2 + a} y2={y2 + b} />
            </g>
          )
        })}
        {moves.map(({ id, dx, dy }) => {
          const box = boxes.find((n) => n.id === id)
          return (
            box && (
              <rect
                className="spacing-preview"
                key={id}
                x={(box.x + dx) * z}
                y={(box.y + dy) * z}
                width={box.width * z}
                height={box.height * z}
              />
            )
          )
        })}
      </svg>
      {report.gaps.map((g) => {
        const value = px(g.value)
        const w = 12 + String(value).length * 6
        const x = ((g.x1 + g.x2) * z) / 2,
          y = ((g.y1 + g.y2) * z) / 2
        const horizontal = g.axis === 'x'
        const offsets = Math.abs(g.value * z) > (horizontal ? w + 4 : 22) ? [0, -1, 1] : [-1, 1, -2, 2]
        for (const offset of offsets) {
          const left = clamp(x + (horizontal ? 0 : offset * (w / 2 + 6)), w / 2, board.clientWidth - w / 2)
          const top = clamp(y + (horizontal ? offset * 16 : 0), 9, board.clientHeight - 9)
          if (labels.some((l) => Math.abs(l.x - left) < (l.w + w) / 2 + 2 && Math.abs(l.y - top) < 19))
            continue
          labels.push({ x: left, y: top, w })
          return (
            <span className="spacing-gap" key={g.from + ':' + g.to} style={{ left, top }}>
              {value}
            </span>
          )
        }
        return null
      })}
    </div>,
    board,
  )
}

const horizontal = [
  ['top', 'Align top', AlignStartHorizontal],
  ['middle', 'Align vertical centers', AlignCenterHorizontal],
  ['bottom', 'Align bottom', AlignEndHorizontal],
  ['distribute-x', 'Distribute horizontally', AlignHorizontalSpaceBetween],
] as const
const vertical = [
  ['left', 'Align left', AlignStartVertical],
  ['center', 'Align horizontal centers', AlignCenterVertical],
  ['right', 'Align right', AlignEndVertical],
  ['distribute-y', 'Distribute vertically', AlignVerticalSpaceBetween],
] as const

export function Spacing({
  b,
  id,
  close,
  ask,
}: {
  b: Board
  id: string
  close: () => void
  ask: (report: Measurement) => void
}) {
  const view = useMeasurement(b, id)
  const report = view?.report
  const [preview, setPreview] = useState<{ report: Measurement; moves: Move[] }>()
  function action(moves: Move[]) {
    const show = () => report && setPreview({ report, moves })
    const hide = () => setPreview(undefined)
    return {
      disabled: !moves.length,
      onMouseEnter: show,
      onFocus: show,
      onMouseLeave: hide,
      onBlur: hide,
      onClick: () => {
        hide()
        if (view) apply(b, view, moves)
      },
    }
  }
  return (
    <section
      id="spacing-review"
      className={'spacing-review ' + (view?.side ?? 'right') + (view?.lower ? ' lower' : '')}
      aria-label="Spacing review"
    >
      <header>
        <Ruler size={16} />
        <strong>Spacing</strong>
        <Btn title="Close spacing review" onClick={close}>
          <X size={14} />
        </Btn>
      </header>
      {view && report ? (
        <>
          <Guides view={view} moves={preview?.report === report ? preview.moves : []} />
          <div className="spacing-selection">
            <span title={report.selected.label}>{report.selected.label}</span>
            <span>
              {px(report.selected.width)} × {px(report.selected.height)} px
            </span>
          </div>
          {(['row', 'column'] as const).map((name) => {
            const boxes = report[name]
            if (boxes.length < 2) return null
            const row = name === 'row'
            const gaps = report.gaps.filter((g) => g.axis === (row ? 'x' : 'y'))
            return (
              <div key={name} className="spacing-group">
                <div>
                  <span>
                    {row ? 'Row' : 'Column'} of {boxes.length}
                  </span>
                  <span>{gaps.map((g) => px(g.value)).join(' · ')} px</span>
                </div>
                <div>
                  {(row ? horizontal : vertical).map(([name, title, Icon]) => (
                    <Btn key={name} title={title} {...action(groupMoves(boxes, name))}>
                      <Icon size={16} />
                    </Btn>
                  ))}
                </div>
              </div>
            )
          })}
          {!report.neighbors.length ? (
            <p>Select an item in a row or column to compare gaps.</p>
          ) : !report.issues.length ? (
            <p>
              <CircleCheck size={15} /> No small offsets or uneven gaps found
            </p>
          ) : (
            report.issues.map((issue) => (
              <div className="spacing-issue" key={issue.id + issue.kind + issue.axis}>
                <div>
                  <strong>
                    {issue.label}
                    {issue.kind === 'spacing' && ' · ' + px(issue.target) + ' px'}
                  </strong>
                  <span>
                    {issue.moves ? 'Distribute ' + issue.moves.length + ' layers' : describeMove(issue)}
                  </span>
                </div>
                <Btn
                  title={'Fix ' + issue.kind}
                  aria-description={issue.message}
                  {...action(issue.moves ?? [issue])}
                >
                  Fix
                </Btn>
              </div>
            ))
          )}
          <Btn className="spacing-ask" title="Ask about spacing" onClick={() => ask(report)}>
            <MessageSquareText size={15} /> Ask about spacing
          </Btn>
        </>
      ) : (
        <p>Select a visible layer to measure its spacing.</p>
      )}
    </section>
  )
}
