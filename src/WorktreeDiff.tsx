import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useThumbnail } from './thumbnail-visibility'
import {
  ChevronRight,
  ChevronDown,
  FileCode2,
  Columns2,
  Rows2,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react'
import { Btn } from './ui'

type Line = { text: string; kind: 'context' | 'add' | 'remove' | 'header'; before?: number; after?: number }

// Count the whole patch without allocating a line object for every change
// in a collapsed file. Git prefixes every line of a hunk, including context.
function parseFile(part: string, name: string) {
  const start = part.indexOf('\n@@ ')
  const metadata = (start < 0 ? part : part.slice(0, start))
    .split('\n')
    .slice(1)
    .filter(
      (line) => line && !line.startsWith('index ') && !line.startsWith('--- ') && !line.startsWith('+++ '),
    )
  const body = start < 0 ? '' : part.slice(start + 1)
  let added = 0,
    removed = 0,
    count = 0
  for (let i = 0; i < body.length;) {
    if (body[i] === '+') added++
    else if (body[i] === '-') removed++
    count++
    const end = body.indexOf('\n', i)
    if (end < 0) break
    i = end + 1
  }
  const status = metadata.some((line) => line.startsWith('new file mode'))
    ? 'Added'
    : metadata.some((line) => line.startsWith('deleted file mode'))
      ? 'Deleted'
      : metadata.some((line) => line.startsWith('rename from'))
        ? 'Renamed'
        : ''
  return { name, status, metadata, body, count, added, removed }
}

type Patch = ReturnType<typeof parseFile>

function parseLines(body: string) {
  let before = 0,
    after = 0
  const rows: Line[] = []
  const lines = body.split('\n')
  if (lines.at(-1) === '') lines.pop()
  for (const line of lines) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (header) {
      before = Number(header[1])
      after = Number(header[2])
      rows.push({ kind: 'header', text: line })
    } else if (line.startsWith('+')) {
      rows.push({ kind: 'add', after: after++, text: line.slice(1) })
    } else if (line.startsWith('-')) {
      rows.push({ kind: 'remove', before: before++, text: line.slice(1) })
    } else if (line.startsWith(' ')) {
      rows.push({ kind: 'context', before: before++, after: after++, text: line.slice(1) })
    } else rows.push({ kind: 'header', text: line })
  }
  return rows
}

function Stats({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="wd-stats" aria-label={added + ' additions, ' + removed + ' deletions'}>
      <span>+{added}</span>
      <span>−{removed}</span>
    </span>
  )
}

// Highlight the edit inside a replacement without splitting identifiers or emoji.
function highlight(text: string, other?: string) {
  if (!other || text.length > 2000 || other.length > 2000) return text
  const tokens = (s: string) => s.match(/\w+|\s+|./gu) ?? []
  const a = tokens(text),
    b = tokens(other)
  const length = Math.min(a.length, b.length)
  let start = 0,
    end = 0
  while (start < length && a[start] === b[start]) start++
  while (end < length - start && a.at(-1 - end) === b.at(-1 - end)) end++
  if ((!start && !end) || start + end === a.length) return text
  return (
    <>
      {a.slice(0, start).join('')}
      <mark>{a.slice(start, a.length - end).join('')}</mark>
      {a.slice(a.length - end).join('')}
    </>
  )
}

function cell(line: Line | undefined, side?: 'before' | 'after', pair?: Line) {
  if (!line) return <div className="wd-blank" />
  return (
    <div className={'wd-line wd-' + line.kind}>
      {side !== 'after' && <span>{line.before}</span>}
      {side !== 'before' && <span>{line.after}</span>}
      <i>{line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ''}</i>
      <code>{highlight(line.text, pair?.text)}</code>
    </div>
  )
}

type Row = { line?: Line; pair?: Line }

// Pair whole runs before dividing the patch for display. A long replacement
// may cross many viewport boundaries, including in the middle of a hunk.
function layoutRows(rows: Line[], split: boolean) {
  const result: Row[] = []
  for (let i = 0; i < rows.length;) {
    const line = rows[i]
    if (line.kind === 'header' || line.kind === 'context') {
      result.push({ line })
      i++
      continue
    }
    const left = i
    while (rows[i]?.kind === 'remove') i++
    const right = i
    while (rows[i]?.kind === 'add') i++
    const removed = right - left
    const added = i - right
    for (let j = 0; j < (split ? Math.max(removed, added) : removed); j++) {
      result.push({
        line: j < removed ? rows[left + j] : undefined,
        pair: j < added ? rows[right + j] : undefined,
      })
    }
    if (!split)
      for (let j = 0; j < added; j++)
        result.push({ line: rows[right + j], pair: j < removed ? rows[left + j] : undefined })
  }
  return result
}

function renderRows(rows: Row[], split: boolean) {
  return rows.map(({ line, pair }, i) =>
    line?.kind === 'header' ? (
      <div className="wd-header" key={i}>
        {line.text}
      </div>
    ) : (
      <div key={i}>
        {split ? (
          <>
            {cell(line, 'before', pair)}
            {cell(
              line?.kind === 'context' ? line : pair,
              'after',
              line?.kind === 'context' ? undefined : line,
            )}
          </>
        ) : (
          cell(line, undefined, pair)
        )}
      </div>
    ),
  )
}

// Keep only measurements across review visits. A saved pixel offset is
// meaningful only if offscreen wrapped blocks retain their measured heights.
type Heights = Map<string, number>
function DiffBlock({
  rows,
  split,
  heights,
  blockKey,
}: {
  rows: Row[]
  split: boolean
  heights: Heights
  blockKey: string
}) {
  const { box, visible } = useThumbnail<HTMLDivElement>()
  const [selected, hold] = useState(false)
  const mounted = visible || selected
  useLayoutEffect(() => {
    if (!mounted) return
    const block = box.current!
    // Dragging or scrolling beyond the overscan must not detach the
    // endpoints of a native selection before the reviewer can copy it.
    function selectionChanged() {
      const selection = document.getSelection()
      hold(!!selection && !selection.isCollapsed && selection.containsNode(block, true))
    }
    document.addEventListener('selectionchange', selectionChanged)
    const observer = new ResizeObserver(([entry]) => {
      heights.set(blockKey, entry.contentRect.height)
    })
    observer.observe(block)
    return () => {
      observer.disconnect()
      document.removeEventListener('selectionchange', selectionChanged)
    }
  }, [mounted, box, heights, blockKey])
  return (
    <div
      ref={box}
      className="wd-block"
      style={{ height: mounted ? undefined : (heights.get(blockKey) ?? rows.length * 22) }}
    >
      {mounted && renderRows(rows, split)}
    </div>
  )
}

const PatchLines = memo(function PatchLines({
  body,
  name,
  heights,
  split,
  defer,
}: {
  body: string
  name: string
  heights: Heights
  split: boolean
  defer: boolean
}) {
  const rows = useMemo(() => parseLines(body), [body])
  const layout = layoutRows(rows, split)
  if (!defer) return renderRows(layout, split)
  const blocks = []
  for (let i = 0; i < layout.length; i += 80) {
    const key = (split ? 's' : 'u') + i + ':' + name
    blocks.push(
      <DiffBlock key={key} blockKey={key} heights={heights} rows={layout.slice(i, i + 80)} split={split} />,
    )
  }
  return blocks
})

// Keep every file header in the keyboard order, even while its body is
// virtualized. Toggling one file leaves the other headers and rows intact.
const FileDiff = memo(function FileDiff({
  patch,
  heights,
  open,
  split,
  defer,
  toggle,
}: {
  patch: Patch
  heights: Heights
  open: boolean
  split: boolean
  defer: boolean
  toggle: (name: string) => void
}) {
  return (
    <div className="wd-file">
      <Btn className="wd-path" title={patch.name} aria-expanded={open} onClick={() => toggle(patch.name)}>
        <ChevronRight />
        <FileCode2 />
        <span className="wd-name">{patch.name}</span>
        {patch.status && <small>{patch.status}</small>}
        <div className="grow" />
        <Stats {...patch} />
      </Btn>
      {open && (
        <div className={'wd-body' + (split ? ' wd-split' : '')}>
          {patch.metadata.map((line, i) => (
            <div className="wd-header" key={i}>
              {line}
            </div>
          ))}
          <PatchLines name={patch.name} heights={heights} body={patch.body} split={split} defer={defer} />
        </div>
      )}
    </div>
  )
})

export type DiffPosition = { split: boolean; closed: Set<string>; scrollTop: number; heights: Heights }
function ReviewDiff({
  diff,
  files,
  position,
}: {
  diff: string
  files: string[]
  position: RefObject<DiffPosition | undefined>
}) {
  const { patches, total } = useMemo(() => {
    const patches = diff
      .split(/^diff --git /m)
      .slice(1)
      .map((part, i) => parseFile(part, files[i] || part.split('\n', 1)[0]))
    const total = { added: 0, removed: 0, count: 0 }
    for (const patch of patches) {
      total.added += patch.added
      total.removed += patch.removed
      total.count += patch.count
    }
    return { patches, total }
  }, [diff, files])
  const [split, setSplit] = useState(() => position.current?.split ?? false)
  const [heights] = useState<Heights>(() => position.current?.heights ?? new Map())
  const review = useRef<HTMLDivElement>(null)
  const restore = useRef<() => void>(undefined)
  // An unchanged scrollTop can land many files away when the rows are
  // paired. Preserve the file below the sticky toolbar and the relative
  // position inside it, even when its rows haven't mounted yet.
  function changeLayout(next: boolean) {
    if (split === next) return
    const pane = review.current?.closest('.impl-patch')
    const tools = review.current?.querySelector('.wd-tools')
    if (pane?.scrollTop && tools) {
      const { left, width, bottom } = tools.getBoundingClientRect()
      // Look past the gap between two file cards.
      const file = document.elementFromPoint(left + width / 2, bottom + 14)?.closest('.wd-file')
      if (file && pane.contains(file)) {
        const { top, height } = file.getBoundingClientRect()
        const offset = bottom - top
        restore.current = () => {
          const moved = file.getBoundingClientRect()
          const position = offset > 0 ? (offset / height) * moved.height : offset
          pane.scrollTop += moved.top + position - tools.getBoundingClientRect().bottom
        }
      }
    }
    setSplit(next)
  }
  useLayoutEffect(() => {
    restore.current?.()
    restore.current = undefined
  }, [split])
  const [closed, setClosed] = useState(
    () => position.current?.closed ?? new Set(patches.slice(3).map((p) => p.name)),
  )
  useLayoutEffect(() => {
    const pane = review.current?.closest('.impl-patch')
    if (pane && position.current) pane.scrollTop = position.current.scrollTop
  }, [position])
  useLayoutEffect(() => {
    const pane = review.current?.closest('.impl-patch')
    return () => {
      position.current = { split, closed, heights, scrollTop: pane?.scrollTop ?? 0 }
    }
  }, [position, split, closed, heights])
  const toggle = useCallback((name: string) => {
    setClosed((previous) => {
      const next = new Set(previous)
      if (!next.delete(name)) next.add(name)
      return next
    })
  }, [])
  function jumpTo(index: number) {
    const file = patches[index]
    if (!file) return
    const next = new Set(closed)
    next.delete(file.name)
    setClosed(next)
    requestAnimationFrame(() => {
      const button = review.current?.querySelectorAll<HTMLButtonElement>('.wd-path')[index]
      button?.focus({ preventScroll: true })
      button?.scrollIntoView({ block: 'start' })
    })
  }
  // The mount budget applies to the whole review. Hundreds of short files
  // can otherwise produce more DOM nodes than a single very large patch.
  const defer = total.count > 240
  // End can land on placeholders. Keep the final line in view when
  // wrapped code is measured, until the reader scrolls away or changes
  // the set of open files.
  useLayoutEffect(() => {
    const root = review.current!
    const pane = root.closest('.impl-patch')
    if (!defer || !pane) return
    let atEnd = false
    const scroll = () => {
      atEnd = pane.scrollTop > 0 && pane.scrollHeight - pane.clientHeight - pane.scrollTop < 1
    }
    const observer = new ResizeObserver(() => {
      if (atEnd) pane.scrollTop = pane.scrollHeight
    })
    pane.addEventListener('scroll', scroll)
    observer.observe(root)
    return () => {
      pane.removeEventListener('scroll', scroll)
      observer.disconnect()
    }
  }, [defer, closed, split])
  return (
    <div className="wd-review" ref={review}>
      <div className="wd-tools">
        <strong className="wd-picker">
          {patches.length} {patches.length === 1 ? 'file' : 'files'} changed
          {patches.length > 1 && (
            <>
              <ChevronDown />
              <select
                title="Jump to file"
                aria-label="Jump to file"
                value=""
                onChange={(event) => jumpTo(Number(event.target.value))}
              >
                <option value="" disabled>
                  Jump to file
                </option>
                {patches.map((p, i) => (
                  <option key={p.name} value={i}>
                    {p.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </strong>
        <Stats {...total} />
        <div className="grow" />
        <div className="wd-switch">
          <Btn title="Unified diff" aria-pressed={!split} onClick={() => changeLayout(false)}>
            <Rows2 />
            <span>Unified</span>
          </Btn>
          <Btn title="Split diff" aria-pressed={split} onClick={() => changeLayout(true)}>
            <Columns2 />
            <span>Split</span>
          </Btn>
        </div>
        <Btn
          title={closed.size ? 'Expand all files' : 'Collapse all files'}
          onClick={() => setClosed(new Set(closed.size ? [] : patches.map((p) => p.name)))}
        >
          {closed.size ? <ChevronsUpDown /> : <ChevronsDownUp />}
        </Btn>
      </div>
      {patches.map((p) => (
        <FileDiff
          key={p.name}
          patch={p}
          heights={heights}
          open={!closed.has(p.name)}
          split={split}
          defer={defer}
          toggle={toggle}
        />
      ))}
    </div>
  )
}
export const WorktreeDiff = memo(
  ReviewDiff,
  (a, b) =>
    a.position === b.position &&
    a.diff === b.diff &&
    a.files.length === b.files.length &&
    a.files.every((path, i) => path === b.files[i]),
)
