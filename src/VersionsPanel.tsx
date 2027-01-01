import { useThumbnail } from './thumbnail-visibility'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, Check, Columns2, History, MousePointer2, RotateCcw, X } from 'lucide-react'
import { FrameView } from './Canvas'
import { getElement, parse } from './html'
import type { Asset, Board, Target, Workspace } from './model'
import { current, cleanError, notice, restoreVersion, saveVersion, useDB } from './store'
import { Btn } from './ui'
import { previewVersion, versionsFor, type Version } from './versions'
import './versions.css'

const reasons = {
  edit: 'Before edit',
  apply: 'Before AI edit',
  restore: 'Before restore',
  undo: 'Before undo',
  redo: 'Before redo',
  manual: 'Saved version',
}
const timestamp = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const title = (v: Version) => v.label || 'Version ' + v.number

// Keep thumbnail rendering limited to the visible portion of the history.
function Thumbnail({ w, frame, v }: { w: Workspace; frame: Board; v?: Version }) {
  const { box: area, visible } = useThumbnail<HTMLSpanElement>()
  const b = useMemo(
    () => (!visible ? undefined : v ? previewVersion(w, v) : frame),
    [visible, v, frame, w.versions],
  )
  const z = b ? Math.min(64 / b.w, 44 / b.h) : 1
  return (
    <span ref={area} className="vh-thumbnail" aria-hidden="true">
      {b && (
        <span style={{ width: b.w * z, height: b.h * z }}>
          <span style={{ transform: 'scale(' + z + ')' }}>
            <FrameView b={b} assets={w.data.assets} />
          </span>
        </span>
      )}
    </span>
  )
}

function Preview({
  frame,
  assets,
  element,
  label,
}: {
  frame: Board
  assets: Asset[]
  element?: string
  label: string
}) {
  const area = useRef<HTMLDivElement>(null)
  const [scale, zoom] = useState(0)
  const [doc, load] = useState<Document>()
  const [highlight, show] = useState<DOMRect>()
  useLayoutEffect(() => {
    const box = area.current!
    const resize = () => zoom(Math.min(box.clientWidth / frame.w, box.clientHeight / frame.h))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(box)
    return () => observer.disconnect()
  }, [frame.w, frame.h])
  useLayoutEffect(() => {
    show(undefined)
    if (!doc || !element) return
    const node = getElement(doc, element)
    if (!node) return
    let cancelled = false
    void doc.fonts.ready.then(() => {
      if (cancelled || !node.isConnected) return
      const rect = node.getBoundingClientRect()
      if (rect.top > frame.h || rect.bottom < 0)
        doc.defaultView?.scrollTo(0, rect.y - frame.h / 2 + rect.height / 2)
      show(node.getBoundingClientRect())
    })
    return () => {
      cancelled = true
    }
  }, [element, doc])
  return (
    <figure className="vh-preview">
      <figcaption>
        {label}
        <span>
          {frame.w} × {frame.h}
        </span>
      </figcaption>
      <div className="vh-viewport" ref={area}>
        <div className="vh-paper" style={{ width: frame.w * scale, height: frame.h * scale }}>
          <div style={{ transform: 'scale(' + scale + ')' }}>
            <FrameView b={frame} assets={assets} load={load} />
          </div>
          {highlight && (
            <div
              className="vh-highlight"
              style={{
                left: highlight.x * scale,
                top: highlight.y * scale,
                width: highlight.width * scale,
                height: highlight.height * scale,
              }}
            />
          )}
        </div>
      </div>
    </figure>
  )
}

type Props = { frame: Board; target?: Target; close: () => void }
export function Versions({ frame, target, close }: Props) {
  const { w, d } = current(useDB())
  const [initial] = useState(frame)
  const stale = initial !== frame || !d.frames.includes(frame)
  const list = useMemo(() => versionsFor(w, d.id, frame.id), [w.versions, d.id, frame.id])
  const element = target?.frame === frame.id && (target.ids?.length ?? 0) < 2 ? target.id : undefined
  const unit = d.kind === 'slides' ? 'slide' : ['document', 'brief'].includes(d.kind) ? 'page' : 'frame'
  const [chosen, select] = useState<string>()
  const version = chosen === undefined ? list[0] : list.find((v) => v.id === chosen)
  const [compare, toggle] = useState(false)
  const [naming, start] = useState(false)
  const [name, rename] = useState('')
  const [error, warn] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  const saved = useMemo(() => (version ? previewVersion(w, version) : frame), [frame, w.versions, version])
  const different = (['html', 'x', 'y', 'w', 'h', 'name'] as const).some((key) => saved[key] !== frame[key])
  const comparing = compare && different && !!version
  const missingAnchor = frame.pins.some((pin) => !saved.html.includes('data-s="' + pin.target + '"'))
  const layer = useMemo(() => {
    if (!element) return
    const current = getElement(parse(frame.html), element)
    const previous = getElement(parse(saved.html), element)
    if (!previous || !current || current.tagName === 'BODY')
      return 'The selected element isn’t present in both versions.'
    if (current.closest('[data-s-locked="true"]') || current.querySelector('[data-s-locked="true"]'))
      return 'Unlock the selection to restore just this element.'
    if (current.outerHTML === previous.outerHTML) return 'The selected element is unchanged.'
    return ''
  }, [frame.html, saved.html, element])
  function choose(id: string) {
    warn('')
    select(id)
    if (!id) toggle(false)
  }
  function save() {
    try {
      choose(saveVersion(initial, name))
      rename('')
      start(false)
    } catch (error) {
      warn(cleanError(error))
    }
  }
  function restore(id?: string) {
    if (!version || stale) return
    try {
      restoreVersion(initial, version, id)
      close()
      notice('Restored ' + (id ? 'element' : unit) + ' · ⌘Z to undo')
    } catch (error) {
      warn(cleanError(error))
    }
  }
  const problem = stale ? 'This frame changed. Reopen version history to review the latest edits.' : error
  return (
    <dialog
      ref={dialog}
      className="version-history"
      aria-label="Version history"
      onCancel={close}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="vh-shell">
        <header className="vh-header">
          <History size={18} />
          <h2>Version history</h2>
          <span className="vh-separator" />
          <span className="vh-title">{frame.name}</span>
          <div className="grow" />
          <Btn
            title="Compare with current"
            disabled={!version || !different}
            aria-pressed={comparing}
            onClick={() => toggle(!compare)}
          >
            <Columns2 />
            Compare
          </Btn>
          <Btn title="Close" onClick={close}>
            <X />
          </Btn>
        </header>
        <div className="vh-body">
          <aside className="vh-history">
            {naming ? (
              <form
                className="vh-name"
                onSubmit={(e) => {
                  e.preventDefault()
                  save()
                }}
              >
                <input
                  autoFocus
                  aria-label="Version name"
                  placeholder="Version name"
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                  maxLength={80}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      e.stopPropagation()
                      start(false)
                    }
                  }}
                />
                <Btn title="Cancel naming" onClick={() => start(false)}>
                  <X />
                </Btn>
                <button
                  type="submit"
                  className="primary"
                  aria-label="Save"
                  title="Save"
                  disabled={!name.trim() || stale}
                >
                  <Check />
                </button>
              </form>
            ) : (
              <Btn title="Save version" className="vh-save" disabled={stale} onClick={() => start(true)}>
                <Bookmark />
                Save version
              </Btn>
            )}
            <div className="vh-items" aria-label="Saved versions">
              <Btn
                title="Current version"
                className="vh-version"
                aria-pressed={!version}
                onClick={() => choose('')}
              >
                <Thumbnail w={w} frame={frame} />
                <span>
                  <b>Current</b>
                  <small>On canvas</small>
                </span>
              </Btn>
              {list.map((v) => (
                <Btn
                  key={v.id}
                  title={'Preview version ' + v.number}
                  className="vh-version"
                  aria-pressed={version?.id === v.id}
                  onClick={() => choose(v.id)}
                >
                  <Thumbnail v={v} w={w} frame={frame} />
                  <span>
                    <b>
                      {v.label && <Bookmark size={12} />} {title(v)}
                    </b>
                    <small>{v.label ? 'Version ' + v.number : reasons[v.source]}</small>
                    <time dateTime={new Date(v.time).toISOString()}>{timestamp.format(v.time)}</time>
                  </span>
                </Btn>
              ))}
              {!list.length && (
                <p className="vh-empty">Earlier versions will appear here as you edit this {unit}.</p>
              )}
            </div>
            <div
              className="vh-limit"
              title="Older versions expire when this workspace reaches its history limit."
            >
              Up to 32 versions on this Mac
            </div>
          </aside>
          <section className={'vh-stage' + (comparing ? ' comparing' : '')}>
            <Preview
              frame={saved}
              assets={w.data.assets}
              label={version ? title(version) : 'Current'}
              element={element}
              key={version?.id || 'now'}
            />
            {comparing && (
              <Preview frame={frame} assets={w.data.assets} label="Current" element={element} />
            )}
          </section>
        </div>
        <footer className="vh-footer">
          <span role={problem ? 'alert' : 'status'}>
            {problem ||
              (!version
                ? 'Save a version to mark this point.'
                : !different
                  ? 'This version matches the canvas.'
                  : missingAnchor
                    ? 'Some comment anchors are missing here. Their notes will stay on the frame.'
                    : layer || 'Comments stay in place. You can undo a restore.')}
          </span>
          {element && (
            <Btn
              title="Restore element"
              className={layer ? '' : 'primary'}
              disabled={!!layer || !version || stale}
              onClick={() => restore(element)}
            >
              <MousePointer2 />
              Restore element
            </Btn>
          )}
          <Btn
            title={'Restore ' + unit}
            className={element && !layer ? '' : 'primary'}
            disabled={!version || !different || stale}
            onClick={() => restore()}
          >
            <RotateCcw />
            Restore {unit}
          </Btn>
        </footer>
      </div>
    </dialog>
  )
}
