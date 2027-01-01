import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  AlignHorizontalSpaceAround,
  AlignStartVertical,
  ChevronDown,
  ArrowRight,
  MessageSquarePlus,
  ListFilter,
  Check,
  CircleCheck,
  X,
} from 'lucide-react'
import { FrameView, linear } from './Canvas'
import { Btn } from './ui'
import { alignmentDraft, inspectAlignment, type Filter, type Report } from './AlignmentModel'
import type { Asset, Board, Design } from './model'
import './Alignment.css'

function pixelRange(values: number[]) {
  let min = Infinity,
    max = -Infinity
  for (const n of values) {
    min = Math.min(min, n)
    max = Math.max(max, n)
  }
  return (min === max ? min : min + '–' + max) + ' px'
}

type Sample = { board: Board; report: Report }
type Read = (board: Board, doc: Document) => void

// User-facing guides are peers of the iframe. Drawing in viewport pixels
// keeps dashes, ticks and labels crisp at every editor zoom level.
function Guides({
  board,
  report,
  zoom: z,
  filter,
}: {
  board: Board
  report: Report
  zoom: number
  filter: Filter
}) {
  const w = board.w * z,
    h = board.h * z
  const lines: ReactNode[] = [],
    labels: ReactNode[] = []
  const used: { x: number; y: number; width: number }[] = []
  const budget = Math.max(2, Math.min(12, Math.floor((w * h) / 22500)))
  const crowded = (x: number, y: number, width: number) =>
    used.some((l) => Math.abs(l.x - x) < (width + l.width) / 2 + 4 && Math.abs(l.y - y) < 20)
  function label(text: string, x: number, y: number, color: string) {
    const width = Math.ceil(text.length * 6.6) + 10
    if (used.length >= budget || h < 44 || w < width + 8) return
    x = Math.round(Math.max(width / 2 + 2, Math.min(w - width / 2 - 2, x)))
    y = Math.round(Math.max(10, Math.min(h - 10, y)))
    if (crowded(x, y, width)) return
    used.push({ x, y, width })
    labels.push(
      <g key={labels.length} transform={`translate(${x},${y})`} className={color}>
        <rect x={-width / 2} y="-8" width={width} height="16" rx="4" />
        <text y=".34em">{text}</text>
      </g>,
    )
  }
  const tracks: { v: boolean; at: number }[] = []
  if (filter !== 'gaps')
    for (const t of report.tracks) {
      if (tracks.length >= Math.min(18, budget + 4)) break
      const v = t.axis === 'x',
        at = Math.round(t.at * z) + 0.5
      if (tracks.some((other) => other.v === v && Math.abs(other.at - at) < 9)) continue
      tracks.push({ v, at })
      const boxes = [...t.matches, ...t.offsets.map((o) => o.box)]
      const lo = Math.max(0, Math.min(...boxes.map((b) => (v ? b.y : b.x))) * z - 6)
      const hi = Math.min(
        v ? h : w,
        Math.max(...boxes.map((b) => (v ? b.y + b.height : b.x + b.width))) * z + 6,
      )
      const path = v ? `M${at},${lo}V${hi}` : `M${lo},${at}H${hi}`
      lines.push(
        <path key={lines.length} data-align={t.anchor === 'center' ? 'center' : 'edge'} d={path} />,
      )
      for (const { box, delta } of t.offsets.slice(0, 3)) {
        const x = box.x * z,
          y = box.y * z,
          width = box.width * z,
          height = box.height * z
        lines.push(
          <rect data-align="offset" key={lines.length} x={x} y={y} width={width} height={height} rx="1" />,
        )
        const n = (delta > 0 ? '+' : '') + delta
        const pad = n.length * 3.3 + 10
        const outsideX = x >= pad * 2 ? x - pad : x + width + pad
        const outsideY = y >= 24 ? y - 13 : y + height + 13
        label(n, v ? outsideX : x + width / 2, v ? y + height / 2 : outsideY, 'offset')
      }
    }
  let count = 0
  if (filter !== 'lines')
    for (const run of report.runs) {
      if (count >= budget + 4) break
      for (const gap of run.gaps) {
        if (count++ >= budget + 4) break
        const { x1, y1, x2, y2, axis, value } = gap
        const a = x1 * z,
          b = y1 * z,
          c = x2 * z,
          d = y2 * z
        const ticks = axis === 'x' ? `M${a},${b - 4}v8M${c},${d - 4}v8` : `M${a - 4},${b}h8M${c - 4},${d}h8`
        const text = String(Math.round(value * 10) / 10)
        const midX = (a + c) / 2,
          midY = (b + d) / 2
        lines.push(
          <path
            key={lines.length}
            className={run.kind}
            data-gap={run.kind}
            d={`M${a},${b}L${c},${d}` + ticks}
          />,
        )
        const alongX = axis === 'x' && value * z < text.length * 7 + 18
        const alongY = axis === 'y' && value * z < 26
        label(
          text,
          midX + (alongY ? (midX < w / 2 ? 1 : -1) * (text.length * 3.3 + 12) : 0),
          midY + (alongX ? (midY > 32 ? -22 : 22) : 0),
          run.kind,
        )
      }
    }
  return (
    <svg className="alignment-guides" width={w} height={h} aria-hidden="true">
      {lines}
      {labels}
    </svg>
  )
}

function LiveFrame({
  board,
  report,
  read,
  filter,
}: {
  board: Board
  report?: Report
  read: Read
  filter: Filter
}) {
  const [view, setView] = useState<{ target: HTMLElement; zoom: number }>()
  useLayoutEffect(() => {
    const target = document.querySelector<HTMLElement>(
      '.canvas .board[data-frame="' + CSS.escape(board.id) + '"]',
    )
    const iframe = target?.querySelector('iframe')
    if (!target || !iframe) return
    const resize = new ResizeObserver(() =>
      setView({ target, zoom: target.getBoundingClientRect().width / board.w }),
    )
    resize.observe(target)
    let detach = () => {}
    function bind() {
      detach()
      const doc = iframe?.contentDocument
      if (!doc?.body) return
      let pending = 0,
        active = true
      function queue() {
        if (!active || pending) return
        pending = requestAnimationFrame(() => {
          pending = 0
          if (active && doc && doc === iframe?.contentDocument) read(board, doc)
        })
      }
      const changes = new MutationObserver(queue)
      changes.observe(doc.body, { attributes: true, childList: true, subtree: true, characterData: true })
      const bounds = new ResizeObserver(queue)
      bounds.observe(doc.body)
      doc.addEventListener('scroll', queue, true)
      doc.addEventListener('load', queue, true)
      doc.fonts.ready.then(queue)
      queue()
      detach = () => {
        active = false
        cancelAnimationFrame(pending)
        changes.disconnect()
        bounds.disconnect()
        doc.removeEventListener('scroll', queue, true)
        doc.removeEventListener('load', queue, true)
      }
    }
    bind()
    iframe.addEventListener('load', bind)
    return () => {
      detach()
      resize.disconnect()
      iframe.removeEventListener('load', bind)
    }
  }, [board, read])
  return view && report
    ? createPortal(<Guides board={board} report={report} zoom={view.zoom} filter={filter} />, view.target)
    : null
}

type Props = {
  design: Design
  active: Board
  assets: Asset[]
  draft: (text: string, details?: string) => void
  jump?: (id: string) => void
  close: () => void
}
export function Alignment({ design, active, assets, draft, close, jump }: Props) {
  const [samples, setSamples] = useState<Map<string, Sample>>(() => new Map())
  const [filter, setFilter] = useState<Filter>('both')
  const [focused, focus] = useState(false)
  const [current, setCurrent] = useState(false)
  const read = useCallback<Read>((board, doc) => {
    if (!doc.body || !doc.defaultView?.frameElement?.isConnected || doc.URL === 'about:blank') return
    const report = inspectAlignment(doc, board)
    setSamples((prev) => new Map(prev).set(board.id, { board, report }))
  }, [])
  const single = linear(design)
  const [mounted, setMounted] = useState<Set<string>>()
  useLayoutEffect(() => {
    const canvas = document.querySelector('.canvas')
    if (!canvas) return
    const sync = () => {
      const ids = new Set(
        Array.from(
          canvas.querySelectorAll('.board[data-frame] iframe'),
          (frame) => frame.closest<HTMLElement>('.board')!.dataset.frame!,
        ),
      )
      setMounted((old) => (old && old.size === ids.size && [...ids].every((id) => old.has(id)) ? old : ids))
    }
    const observer = new MutationObserver(sync)
    observer.observe(canvas, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-frame'],
    })
    sync()
    return () => observer.disconnect()
  }, [design.id])
  const visible = design.frames.filter((b) => mounted?.has(b.id))
  const asked = current ? [active] : design.frames
  const item = (b: Board) => {
    const sample = samples.get(b.id)
    return sample?.board.html === b.html && sample.board.w === b.w && sample.board.h === b.h
      ? { board: b, report: sample.report }
      : undefined
  }
  const next = mounted && asked.find((b) => !mounted.has(b.id) && !item(b))
  const ready = asked.flatMap((b) => item(b) ?? [])
  const complete = ready.length === asked.length
  const review = ready.map(({ board, report }) => ({
    board,
    report: {
      ...report,
      tracks: report.tracks.filter((t) => t.offsets.length),
      runs: report.runs.filter((r) => r.kind === 'uneven'),
    },
  }))
  const deltas = review.flatMap(({ report }) =>
    report.tracks.flatMap((track) => track.offsets.map(({ delta }) => Math.abs(delta))),
  )
  const runs = review.flatMap(({ report }) => report.runs)
  const offsets = filter === 'gaps' ? 0 : deltas.length
  const uneven = filter === 'lines' ? 0 : runs.length
  const differences = review.filter(
    ({ report }) =>
      (filter !== 'gaps' && report.tracks.length) || (filter !== 'lines' && report.runs.length),
  )
  const index = differences.findIndex(({ board }) => board.id === active.id)
  const destination = differences.length ? differences[(index + 1) % differences.length].board : undefined
  const included = focused ? review : ready
  const comparable = ready.some(
    ({ report: r }) => (filter !== 'lines' && r.runs.length) || (filter !== 'gaps' && r.tracks.length),
  )
  const measurements = focused ? differences.length > 0 : comparable
  const noun =
    design.kind === 'slides'
      ? 'slide'
      : ['motion', 'animation'].includes(design.kind)
        ? 'scene'
        : single
          ? 'page'
          : 'frame'
  // Keep at least one overlay visible. Switching the last one off
  // switches to the other measurement.
  const toggle = (choice: Exclude<Filter, 'both'>) => setFilter((old) => (old === choice ? 'both' : choice))
  const sequence = runs.every((run) => run.gaps[0].axis === 'x')
    ? 'row'
    : runs.every((run) => run.gaps[0].axis === 'y')
      ? 'column'
      : 'group'
  const status = !complete
    ? `Measuring ${ready.length} of ${asked.length}`
    : !comparable
      ? 'No comparable layers'
      : !differences.length
        ? 'No differences found'
        : [
            offsets ? offsets + (offsets === 1 ? ' offset' : ' offsets') : '',
            uneven ? uneven + ' uneven ' + sequence + (uneven === 1 ? '' : 's') : '',
          ]
            .filter(Boolean)
            .join(' · ')
  const hint = complete
    ? measurements
      ? 'Add measured ' +
        (filter === 'lines' ? 'alignment' : filter === 'gaps' ? 'gaps' : 'alignment and gaps') +
        ' to the chat draft'
      : 'No comparable layers in this view'
    : 'Measuring ' + ready.length + ' of ' + asked.length
  return (
    <>
      {visible.map((b) => (
        <LiveFrame
          key={b.id}
          board={b}
          read={read}
          report={included.find((r) => r.board.id === b.id)?.report}
          filter={filter}
        />
      ))}
      {/* Pages outside the canvas are measured one at a time in the same inert
        renderer. Nothing in the editor is selected or navigated to do this. */}
      {next && (
        <div className="alignment-sample" aria-hidden="true">
          <FrameView
            key={next.id}
            b={next}
            assets={assets}
            load={(doc) => {
              doc.fonts.ready.then(() => read(next, doc))
            }}
          />
        </div>
      )}
      <section id="alignment-review" className="alignment-review" aria-label="Alignment review">
        <header>
          <strong>Alignment &amp; spacing</strong>
          {design.frames.length > 1 && (
            <label className="alignment-scope" title="Choose which frames to check">
              <select
                aria-label="Alignment scope"
                value={current ? 'current' : 'all'}
                onChange={(e) => setCurrent(e.target.value === 'current')}
              >
                <option value="all">
                  All {noun}s ({design.frames.length})
                </option>
                <option value="current">This {noun}</option>
              </select>
              <ChevronDown />
            </label>
          )}
          <Btn title="Close alignment review" onClick={close}>
            <X />
          </Btn>
        </header>
        <div className="alignment-results">
          <span role="status" className="alignment-progress">
            {complete && comparable && !differences.length && <CircleCheck />}
            {status}
          </span>
          {jump &&
            destination &&
            !current &&
            complete &&
            (differences.length > 1 || destination.id !== active.id) && (
              <Btn title={'Focus ' + destination.name} onClick={() => jump(destination.id)}>
                {differences.length > 1 ? 'Next' : 'Locate'} <ArrowRight />
              </Btn>
            )}
        </div>
        <div className="alignment-measures">
          <Btn
            title="Solid lines show edges. Dashed lines show centers."
            aria-label="Alignment lines"
            aria-pressed={filter !== 'gaps'}
            onClick={() => toggle('gaps')}
          >
            <AlignStartVertical />
            Guides
            <span data-difference={complete && deltas.length > 0}>
              {complete && deltas.length > 0 ? pixelRange(deltas) + ' off' : 'Edges & centers'}
            </span>
            <Check />
          </Btn>
          <Btn
            title="Green marks equal gaps. Orange marks uneven gaps."
            aria-label="Gap measurements"
            aria-pressed={filter !== 'lines'}
            onClick={() => toggle('lines')}
          >
            <AlignHorizontalSpaceAround />
            Gaps
            <span data-difference={complete && runs.length > 0}>
              {complete && runs.length > 0
                ? pixelRange(runs.flatMap((run) => run.gaps.map((gap) => gap.value)))
                : 'Between layers'}
            </span>
            <Check />
          </Btn>
        </div>
        <footer>
          <Btn
            className="alignment-filter"
            title={focused ? 'Show all measurements' : 'Hide matching edges and equal gaps'}
            aria-label="Show only differences"
            aria-pressed={focused}
            onClick={() => focus(!focused)}
          >
            <ListFilter />
            <span>Only differences</span>
          </Btn>
          <Btn
            disabled={!complete || !measurements}
            title="Add alignment to chat"
            className="alignment-draft"
            onClick={() => {
              const { text, details } = alignmentDraft(design, included, filter)
              draft(text, details)
            }}
          >
            <MessageSquarePlus />
            <span>Add to chat</span>
          </Btn>
        </footer>
        <span className="alignment-hint" role="status">
          {hint}
        </span>
      </section>
    </>
  )
}
