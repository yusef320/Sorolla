import { memo, useMemo, useRef, useState } from 'react'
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

function parseFile(part: string, name: string) {
  const lines = part.split('\n').slice(1)
  if (lines.at(-1) === '') lines.pop()
  const start = lines.findIndex((line) => line.startsWith('@@ '))
  const metadata = lines.slice(0, start < 0 ? undefined : start)
  const status = metadata.some((line) => line.startsWith('new file mode'))
    ? 'Added'
    : metadata.some((line) => line.startsWith('deleted file mode'))
      ? 'Deleted'
      : metadata.some((line) => line.startsWith('rename from'))
        ? 'Renamed'
        : ''
  let before = 0,
    after = 0,
    added = 0,
    removed = 0
  const rows: Line[] = []
  for (const line of lines.slice(start < 0 ? lines.length : start)) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (header) {
      before = Number(header[1])
      after = Number(header[2])
      rows.push({ kind: 'header', text: line })
    } else if (line.startsWith('+')) {
      added++
      rows.push({ kind: 'add', after: after++, text: line.slice(1) })
    } else if (line.startsWith('-')) {
      removed++
      rows.push({ kind: 'remove', before: before++, text: line.slice(1) })
    } else if (line.startsWith(' ')) {
      rows.push({ kind: 'context', before: before++, after: after++, text: line.slice(1) })
    } else rows.push({ kind: 'header', text: line })
  }
  return { name, status, metadata, rows, added, removed }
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

function renderLines(rows: Line[], split: boolean) {
  const output = []
  for (let i = 0; i < rows.length;) {
    const row = rows[i]
    if (row.kind === 'header') {
      output.push(
        <div className="wd-header" key={i++}>
          {row.text}
        </div>,
      )
    } else if (row.kind === 'context') {
      output.push(
        <div key={i++}>
          {split ? (
            <>
              {cell(row, 'before')}
              {cell(row, 'after')}
            </>
          ) : (
            cell(row)
          )}
        </div>,
      )
    } else {
      // Pair adjacent deletion and insertion runs without crossing a hunk boundary.
      const left = i
      while (rows[i]?.kind === 'remove') i++
      const right = i
      while (rows[i]?.kind === 'add') i++
      const additions = []
      for (let j = 0; j < Math.max(right - left, i - right); j++) {
        const oldLine = left + j < right ? rows[left + j] : undefined
        const newLine = right + j < i ? rows[right + j] : undefined
        if (split)
          output.push(
            <div key={left + j}>
              {cell(oldLine, 'before', newLine)}
              {cell(newLine, 'after', oldLine)}
            </div>,
          )
        else {
          if (oldLine) output.push(<div key={left + j}>{cell(oldLine, undefined, newLine)}</div>)
          if (newLine) additions.push(<div key={right + j}>{cell(newLine, undefined, oldLine)}</div>)
        }
      }
      for (const row of additions) output.push(row)
    }
  }
  return output
}

export const WorktreeDiff = memo(function WorktreeDiff({ diff, files }: { diff: string; files: string[] }) {
  const patches = useMemo(
    () =>
      diff
        .split(/^diff --git /m)
        .slice(1)
        .map((part, i) => parseFile(part, files[i] || part.split('\n')[0])),
    [diff, files],
  )
  const [split, setSplit] = useState(false)
  const review = useRef<HTMLDivElement>(null)
  const [closed, setClosed] = useState(() => new Set(patches.slice(3).map((p) => p.name)))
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
  const total = patches.reduce(
    (sum, p) => ({ added: sum.added + p.added, removed: sum.removed + p.removed }),
    { added: 0, removed: 0 },
  )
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
          <Btn title="Unified diff" aria-pressed={!split} onClick={() => setSplit(false)}>
            <Rows2 />
            <span>Unified</span>
          </Btn>
          <Btn title="Split diff" aria-pressed={split} onClick={() => setSplit(true)}>
            <Columns2 />
            <span>Split</span>
          </Btn>
        </div>
        <Btn
          title={closed.size ? 'Expand all files' : 'Collapse all files'}
          onClick={() => setClosed(new Set(closed.size ? [] : files))}
        >
          {closed.size ? <ChevronsUpDown /> : <ChevronsDownUp />}
        </Btn>
      </div>
      {patches.map((p) => {
        const open = !closed.has(p.name)
        return (
          <div className="wd-file" key={p.name}>
            <Btn
              className="wd-path"
              title={p.name}
              aria-expanded={open}
              onClick={() => {
                const next = new Set(closed)
                if (open) next.add(p.name)
                else next.delete(p.name)
                setClosed(next)
              }}
            >
              <ChevronRight />
              <FileCode2 />
              <span className="wd-name">{p.name}</span>
              {p.status && <small>{p.status}</small>}
              <div className="grow" />
              <Stats {...p} />
            </Btn>
            {open && (
              <div className={'wd-body' + (split ? ' wd-split' : '')}>
                {p.metadata
                  .filter(
                    (line) =>
                      !line.startsWith('index ') && !line.startsWith('--- ') && !line.startsWith('+++ '),
                  )
                  .map((line, i) => (
                    <div className="wd-header" key={i}>
                      {line}
                    </div>
                  ))}
                {renderLines(p.rows, split)}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
})
