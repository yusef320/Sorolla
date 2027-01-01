import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  CodeXml,
  Columns2,
  Copy,
  Eye,
  FileCode2,
  Link2,
  LockKeyhole,
  LocateFixed,
  Paperclip,
  Search,
  X,
} from 'lucide-react'
import { FrameView } from './Canvas'
import { attach } from './attachments'
import { screenPath } from './bundle-files'
import { running } from './dispatch'
import { getElement, normalize, parse, photos } from './html'
import type { Asset, Board, Design } from './model'
import { checkSource } from './claude-design/chat'
import { renderStill } from './claude-design/render'
import { realign } from './claude-design/source'
import { cleanError, current, edit, useDB } from './store'
import { Btn } from './ui'
import './design-files.css'

type Props = { close: () => void; select: (frame: string) => void; initialFrame?: string }
type Mode = 'Source' | 'Split' | 'Preview'
type Destination = 'close' | 'canvas' | 'reload' | { id: string }

// A Claude Design artboard shows its component. Other frames show their HTML.
const sourceText = (frame?: Board) => frame?.dc?.source ?? frame?.html ?? ''
const filePath = (frame: Board | undefined, index: number) => frame?.dc?.path ?? screenPath(index)

function snapshot(id?: string) {
  const { w, d } = current()
  const index = Math.max(
    0,
    d.frames.findIndex((f) => f.id === id),
  )
  return { workspace: w.id, design: d, index, frame: d.frames[index], assets: w.data.assets }
}

// The editable file is workspace HTML. Asset tokens stay local and the same
// sandboxed frame renderer as the canvas owns every preview.
function FilePreview({
  design,
  frame,
  source,
  assets,
}: {
  design: Design
  frame: Board
  source: string
  assets: Asset[]
}) {
  const area = useRef<HTMLDivElement>(null)
  const [scale, resize] = useState(0)
  const [sample, preview] = useState(source)
  useEffect(() => {
    const timer = setTimeout(() => preview(source), 180)
    return () => clearTimeout(timer)
  }, [source])
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      resize(Math.max(0, Math.min(1, width / frame.w, height / frame.h)))
    })
    observer.observe(area.current!)
    return () => observer.disconnect()
  }, [frame.w, frame.h])
  const [still, draw] = useState(frame.html)
  useEffect(() => {
    if (!frame.dc) return
    let live = true
    const next = { ...frame, dc: { ...frame.dc, ...realign(frame.dc, sample) } }
    const frames = design.frames.map((f) => (f.id === frame.id ? next : f))
    void renderStill({ ...design, frames }, next, assets).then(
      ({ html }) => live && draw(html),
      () => {},
    )
    return () => {
      live = false
    }
  }, [sample, frame, design, assets])
  const html = frame.dc ? still : sample
  const board = useMemo(() => ({ ...frame, html }), [html, frame])
  return (
    <div className="df-preview" role="region" aria-label="Live preview" ref={area}>
      <div style={{ width: frame.w * scale, height: frame.h * scale }} inert>
        <div style={{ transform: 'scale(' + scale + ')', width: frame.w, height: frame.h }}>
          <FrameView b={board} assets={assets} preview />
        </div>
      </div>
    </div>
  )
}

function protectedSource(frame: Board, source: string) {
  if (!source.trim()) throw Error('Enter HTML before saving.')
  const before = parse(frame.html)
  if (before.querySelector('[data-s-locked="true"]'))
    throw Error('Unlock the layers on the canvas before editing this file.')
  if (frame.dc) {
    const known = new Set([...Object.keys(photos), ...current().w.data.assets.map((a) => a.id)])
    if (source !== frame.dc.source) checkSource(source, known, frame.dc.source)
    const next = { ...frame.dc, ...realign(frame.dc, source) }
    for (const { target } of frame.pins) {
      const id = target.split('--')[0]
      if (frame.dc.ids.includes(id) && !next.ids.includes(id))
        throw Error('Keep the element that has a comment.')
    }
    return { dc: next }
  }
  const html = normalize(source)
  const after = parse(html)
  if (!after.body.innerHTML.trim() && before.body.innerHTML.trim())
    throw Error('The saved page would be empty. Keep some content in the body.')
  for (const { target } of frame.pins) {
    if (target && getElement(before, target) && !getElement(after, target))
      throw Error('Keep data-s="' + target + '" on the layer with a comment.')
  }
  return { html }
}

export function DesignFiles({ close, select, initialFrame }: Props) {
  const { d, w, c } = current(useDB())
  const dialog = useRef<HTMLDialogElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const referenceLabel = useRef<HTMLSpanElement>(null)
  const find = useRef<HTMLInputElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  const [file, setFile] = useState(() => snapshot(initialFrame))
  const { frame, index, design } = file
  const path = filePath(frame, index)
  const [source, setSource] = useState(sourceText(frame))
  const [filter, setFilter] = useState('')
  const [query, setQuery] = useState('')
  const [mode, show] = useState<Mode>('Split')
  const [pending, confirm] = useState<Destination>()
  const [error, warn] = useState('')
  const [status, report] = useState('')
  const dirty = source !== sourceText(frame)
  const sameDesign = file.workspace === w.id && d.id === design.id
  const stale = !sameDesign || frame !== d.frames[index] || file.assets !== w.data.assets
  const locked = useMemo(
    () => !!frame && !!parse(frame.html).querySelector('[data-s-locked="true"]'),
    [frame],
  )
  const list = sameDesign ? d.frames : design.frames
  const pages = list
    .map((item, i) => ({ frame: item, path: filePath(item, i) }))
    .filter((item) =>
      (item.path + ' ' + item.frame.name).toLowerCase().includes(filter.trim().toLowerCase()),
    )
  const attached = c.attachments?.some((item) => item.kind === 'frame' && item.id === frame?.id)
  const changed = 'This file changed elsewhere. Copy your draft or reload the current version.'

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    node.querySelector<HTMLElement>('[aria-selected=true]')?.focus()
    return () => node.close()
  }, [])
  useEffect(() => {
    if (pending) keep.current?.focus()
  }, [pending])
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => report(''), 2600)
    return () => clearTimeout(timer)
  }, [status])

  function load(id: string) {
    const next = snapshot(id)
    setFile(next)
    setSource(sourceText(next.frame))
    warn('')
    report('')
    setQuery('')
  }
  function navigate(destination: Destination) {
    confirm(undefined)
    if (destination === 'close') return close()
    if (destination === 'reload') return load(frame.id)
    if (destination === 'canvas') {
      if (!current().d.frames.includes(frame)) return warn(changed)
      select(frame.id)
      return close()
    }
    load(destination.id)
  }
  function request(destination: Destination) {
    if (dirty) confirm(destination)
    else navigate(destination)
  }
  function resume() {
    confirm(undefined)
    requestAnimationFrame(() =>
      (editor.current ?? dialog.current?.querySelector<HTMLElement>('[aria-selected=true]'))?.focus(),
    )
  }
  function requireFresh() {
    const latest = current()
    if (
      latest.w.id !== file.workspace ||
      latest.d.id !== design.id ||
      latest.d.frames[index] !== frame ||
      latest.w.data.assets !== file.assets
    )
      throw Error(changed)
  }
  function apply() {
    try {
      requireFresh()
      const next = protectedSource(frame, source)
      const same = next.dc ? next.dc.source === frame.dc?.source : next.html === frame.html
      if (!same) {
        edit((active, folder) => {
          const target = active.frames[index]
          if (
            folder.id !== file.workspace ||
            active.id !== design.id ||
            target?.id !== frame.id ||
            target.html !== frame.html
          )
            throw Error(changed)
          Object.assign(target, next)
        })
      }
      load(frame.id)
      report(same ? 'No changes after cleanup' : 'Changes applied')
      return true
    } catch (reason) {
      warn(cleanError(reason))
      return false
    }
  }
  function attachToChat() {
    try {
      requireFresh()
      if (current().c.id !== c.id || c.creating) throw Error('Open a chat for this design first.')
      if (running.has(c.id)) throw Error('Wait for the current response before attaching a file.')
      if (dirty && !apply()) return
      attach(c.id, [{ kind: 'frame', id: frame.id, name: frame.name }])
      select(frame.id)
      close()
      window.dispatchEvent(new Event('focus-chat'))
    } catch (reason) {
      warn(cleanError(reason))
    }
  }
  async function copy(reference: boolean) {
    warn('')
    try {
      await navigator.clipboard.writeText(reference ? path : source)
      report(reference ? 'File reference copied' : 'HTML copied')
    } catch {
      // Some browser policies disable clipboard writes. Leave exactly the
      // requested text selected for the native Copy command instead.
      if (reference) {
        const label = referenceLabel.current
        if (!label || label.textContent !== path) return
        const selection = window.getSelection()
        const range = document.createRange()
        range.selectNodeContents(label)
        selection?.removeAllRanges()
        selection?.addRange(range)
      } else {
        if (!editor.current) show('Split')
        requestAnimationFrame(() => {
          if (editor.current?.value === source) editor.current.select()
        })
      }
      report('Press ⌘C to copy the selection.')
    }
  }
  function search(back = false) {
    const input = editor.current
    if (!input || !query) return
    const text = input.value.toLowerCase(),
      term = query.toLowerCase()
    let pos = back
      ? input.selectionStart
        ? text.lastIndexOf(term, input.selectionStart - 1)
        : -1
      : text.indexOf(term, input.selectionEnd)
    if (pos === -1) pos = back ? text.lastIndexOf(term) : text.indexOf(term)
    if (pos === -1) return report('No match in this file')
    input.focus()
    input.setSelectionRange(pos, pos + query.length)
  }
  function focusSearch() {
    if (mode === 'Preview') show('Split')
    requestAnimationFrame(() => {
      find.current?.focus()
      find.current?.select()
    })
  }

  return (
    <dialog
      className="design-files"
      ref={dialog}
      aria-label="Design files"
      onCancel={(event) => {
        event.preventDefault()
        if (pending) resume()
        else request('close')
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape') {
          event.preventDefault()
          if (pending) resume()
          else request('close')
          return
        }
        if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || pending) return
        const key = event.key.toLowerCase()
        if (key === 's' || event.key === 'Enter') {
          event.preventDefault()
          if (dirty && !locked && !stale) apply()
        } else if (key === 'f' || key === 'g') {
          event.preventDefault()
          if (key === 'f' || !query || mode === 'Preview') focusSearch()
          else search(event.shiftKey)
        }
      }}
    >
      <header className="df-title">
        <h2>Design files</h2>
        <ChevronRight size={14} />
        <span title={design.name}>{design.name}</span>
        <Btn title="Close" onClick={() => request('close')}>
          <X />
        </Btn>
      </header>
      {frame && design.kind !== 'video' ? (
        <>
          <div className="df-workspace" inert={!!pending}>
            <div className="df-sidebar">
              <label className="df-search">
                <Search size={14} />
                <input
                  aria-label="Search design files"
                  type="search"
                  placeholder="Search files"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && pages[0] && pages[0].frame.id !== frame.id)
                      request({ id: pages[0].frame.id })
                  }}
                />
              </label>
              <div className="df-tabs" role="tablist" aria-label="Design pages" aria-orientation="vertical">
                {pages.map(({ frame: page, path: name }, i) => {
                  const active = frame.id === page.id
                  return (
                    <button
                      type="button"
                      key={page.id}
                      role="tab"
                      id={'df-tab-' + page.id}
                      aria-controls="df-current"
                      aria-selected={active}
                      disabled={!sameDesign}
                      tabIndex={active || (i === 0 && !pages.some((p) => p.frame.id === frame.id)) ? 0 : -1}
                      title={page.name + ' · ' + name}
                      onKeyDown={(e) => {
                        const n = pages.length
                        const moves: Record<string, number> = {
                          ArrowDown: (i + 1) % n,
                          ArrowUp: (i + n - 1) % n,
                          ArrowRight: (i + 1) % n,
                          ArrowLeft: (i + n - 1) % n,
                          Home: 0,
                          End: n - 1,
                        }
                        const next = moves[e.key]
                        if (typeof next !== 'number') return
                        e.preventDefault()
                        document.getElementById('df-tab-' + pages[next].frame.id)?.focus()
                        if (!dirty) request({ id: pages[next].frame.id })
                      }}
                      onClick={() => !active && request({ id: page.id })}
                    >
                      <FileCode2 size={17} />
                      <span>
                        <strong>{name}</strong>
                        <small>{page.name}</small>
                      </span>
                      {active && dirty && <i aria-label="Unsaved changes" />}
                    </button>
                  )
                })}
                {!pages.length && <p>No matching files</p>}
              </div>
            </div>
            <div className="df-panel" id="df-current" role="tabpanel" aria-label={path}>
              <div className="df-toolbar">
                <div role="group" aria-label="View" className="df-mode">
                  {(
                    [
                      ['Source', CodeXml],
                      ['Split', Columns2],
                      ['Preview', Eye],
                    ] as const
                  ).map(([name, Icon]) => (
                    <Btn key={name} title={name} aria-pressed={mode === name} onClick={() => show(name)}>
                      <Icon />
                      <span>{name}</span>
                    </Btn>
                  ))}
                </div>
                <span className="df-path" ref={referenceLabel}>
                  {path}
                </span>
                <Btn title="Copy file reference" onClick={() => copy(true)}>
                  <Link2 />
                </Btn>
                <Btn title="Copy file contents" onClick={() => copy(false)}>
                  <Copy />
                </Btn>
                <Btn title="Show on canvas" disabled={stale} onClick={() => request('canvas')}>
                  <LocateFixed />
                </Btn>
              </div>
              <div className="df-panes" data-mode={mode}>
                {mode !== 'Preview' && (
                  <section className="df-source">
                    <div className="df-find">
                      <Search size={13} />
                      <input
                        type="search"
                        aria-label="Find in source"
                        placeholder="Find in source"
                        ref={find}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            search(e.shiftKey)
                          }
                        }}
                      />
                      <Btn title="Previous match" disabled={!query} onClick={() => search(true)}>
                        <ArrowUp />
                      </Btn>
                      <Btn title="Next match" disabled={!query} onClick={() => search()}>
                        <ArrowDown />
                      </Btn>
                    </div>
                    <textarea
                      key={frame.id}
                      ref={editor}
                      spellCheck={false}
                      autoCapitalize="off"
                      autoCorrect="off"
                      aria-label="HTML source"
                      aria-describedby="df-message"
                      value={source}
                      readOnly={locked || stale}
                      wrap="soft"
                      onChange={(event) => {
                        setSource(event.target.value)
                        warn('')
                        report('')
                      }}
                    />
                  </section>
                )}
                {mode !== 'Source' && (
                  <section className="df-render">
                    <div className="df-preview-title">
                      Live preview{' '}
                      <span>
                        {frame.w} × {frame.h}
                      </span>
                    </div>
                    <FilePreview
                      key={frame.id}
                      design={design}
                      frame={frame}
                      assets={file.assets}
                      source={source}
                    />
                  </section>
                )}
              </div>
            </div>
          </div>
          <footer className="df-footer">
            {pending ? (
              <>
                <span role="alert">
                  {stale ? 'Discard the draft for ' : 'Save changes to '}
                  {path}?
                </span>
                <button type="button" ref={keep} onClick={resume}>
                  Keep editing
                </button>
                <Btn title="Discard changes" className="df-discard" onClick={() => navigate(pending)}>
                  Discard changes
                </Btn>
                {!stale && (
                  <Btn
                    title="Save and continue"
                    className="df-action"
                    onClick={() => {
                      if (apply()) {
                        if (pending === 'canvas') {
                          select(frame.id)
                          close()
                        } else navigate(pending)
                      } else confirm(undefined)
                    }}
                  >
                    Save and continue
                  </Btn>
                )}
              </>
            ) : (
              <>
                <span
                  id="df-message"
                  role={error || stale ? 'alert' : 'status'}
                  className={error || stale ? 'df-warning' : ''}
                >
                  {locked && <LockKeyhole size={14} />}
                  {error ||
                    status ||
                    (stale
                      ? changed
                      : locked
                        ? 'Unlock layers on the canvas to edit this file.'
                        : dirty
                          ? frame.dc
                            ? 'Unsaved changes'
                            : 'Unsaved changes. Keep data-s attributes for comments.'
                          : frame.dc
                            ? 'Claude Design source · Its script only runs in a sandbox.'
                            : 'Workspace HTML · Scripts and external resources are blocked.')}
                </span>
                {stale && sameDesign && (
                  <Btn title="Reload file" onClick={() => request('reload')}>
                    Reload file
                  </Btn>
                )}
                <Btn
                  title={dirty ? 'Save and attach to chat' : 'Attach to chat'}
                  disabled={stale || !!c.creating}
                  onClick={attachToChat}
                >
                  {attached ? <Check /> : <Paperclip />}
                  {dirty ? 'Save and attach' : attached ? 'Open chat' : 'Attach to chat'}
                </Btn>
                <Btn
                  className="df-action"
                  title="Save changes"
                  aria-keyshortcuts="Meta+S Control+S"
                  disabled={stale || locked || !dirty}
                  onClick={apply}
                >
                  Save changes
                </Btn>
              </>
            )}
          </footer>
        </>
      ) : (
        <p>This design has no HTML files.</p>
      )}
    </dialog>
  )
}
