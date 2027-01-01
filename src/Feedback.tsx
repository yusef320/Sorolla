import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  ArrowUp,
  CheckCircle2,
  ChevronRight,
  CornerDownLeft,
  createLucideIcon,
  Locate,
  Plus,
  X,
} from 'lucide-react'
import { Btn } from './ui'
import { CommentModel, useCommentRoute } from './CommentModel'
import type { TurnRoute } from './provider-options'
import { answered, type Board, type Pin } from './model'
import { Mark } from './HarnessMark'
import { modelLabel } from './FavoritePicker'
import { queuedComments, subscribeComments } from './comment-queue'
import { clamp, getElement, parse } from './html'
import { edit, current } from './store'
import { usePreferences } from './preferences'
import type { CommentRequest } from './Canvas'
import './feedback.css'

type Row = Pin & { name: string; frame: string }

export const CommentGlyph = createLucideIcon('CommentGlyph', [
  [
    'path',
    {
      d: 'M4.6 16.8 3.25 21l4.8-1.55a11 11 0 0 0 4 .75c5.16 0 9.15-3.68 9.15-8.5s-4-8.5-9.15-8.5S2.8 6.87 2.8 11.7A8.1 8.1 0 0 0 4.6 16.8Z',
      key: 'outline',
    },
  ],
  ['path', { d: 'M12 8.5v6.2M8.9 11.6h6.2', key: 'add' }],
])

function resolve(frame: string, id: string) {
  edit((d) => {
    const b = d.frames.find((f) => f.id === frame)
    if (b) b.pins = b.pins.filter((pin) => pin.id !== id)
  })
}

export function targetName(el?: Element | null) {
  if (!el) return ''
  const tag = el.localName
  if (/^h[1-6]$/.test(tag)) return 'Heading'
  if (['button', 'a', 'input', 'nav', 'header', 'section', 'footer'].includes(tag))
    return tag === 'a' ? 'Link' : tag.charAt(0).toUpperCase() + tag.slice(1)
  if (['img', 'picture'].includes(tag)) return 'Image'
  if (['svg', 'path', 'rect'].includes(tag)) return 'Graphic'
  if (tag === 'p' || (el.textContent?.trim() && !el.children.length)) return 'Text'
  return ''
}

// Keep the marker and popover attached to the element as the canvas refits.
// Read the transformed frame size rather than relying on a stale pointer event.
function anchor(frame: Board, comment: CommentRequest) {
  const iframe = document.querySelector<HTMLIFrameElement>(
    '.board[data-frame="' + CSS.escape(frame.id) + '"] iframe',
  )
  const doc = iframe?.contentDocument
  const el = doc && getElement(doc, comment.id)
  if (!el || !iframe) return comment.at && { ...comment.at, bounds: null }
  const page = iframe.getBoundingClientRect()
  const box = el.getBoundingClientRect()
  const scaleX = page.width / frame.w
  const scaleY = page.height / frame.h
  const bounds = new DOMRect(
    page.left + box.left * scaleX,
    page.top + box.top * scaleY,
    box.width * scaleX,
    box.height * scaleY,
  )
  return {
    x: bounds.left + comment.x * bounds.width,
    y: bounds.top + comment.y * bounds.height,
    bounds,
  }
}

function Sheet({
  close,
  dirty,
  children,
  target,
}: {
  close: () => void
  dirty?: boolean
  children: ReactNode
  target?: { frame: Board; comment: CommentRequest; number: number }
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const panel = useRef<HTMLElement>(null)
  const badge = useRef<HTMLSpanElement>(null)
  // The list opens beside whichever Comments button was used.
  const [below] = useState(() => !!document.activeElement?.closest('.palette-comments'))
  const { frame, comment } = target || {}
  useLayoutEffect(() => {
    const root = dialog.current!
    const sheet = panel.current!
    root.showModal()
    sheet.querySelector('textarea')?.focus()
    const position = () => {
      const { width, height } = sheet.getBoundingClientRect()
      const left = (x: number) => clamp(x, 12, innerWidth - width - 12) + 'px'
      const top = (y: number) => clamp(y, 50, innerHeight - height - 12) + 'px'
      if (frame && comment) {
        const pt = anchor(frame, comment)
        const x = pt?.x ?? innerWidth / 2
        const y = pt?.y ?? innerHeight / 2
        // Keep short targets (headings, buttons) readable while writing.
        let px = pt ? (x + width + 34 <= innerWidth ? x + 22 : x - width - 22) : x - width / 2
        let py = y - (pt ? 26 : height / 2)
        const box = pt?.bounds
        if (box && box.height < 124 && box.right > px && box.left < px + width) {
          const below = Math.max(y + 22, box.bottom + 12)
          const above = Math.min(y - 22, box.top - 12) - height
          if (below + height + 12 <= innerHeight || above >= 50) {
            px = x - 34
            py = below + height + 12 <= innerHeight ? below : above
          }
        }
        sheet.style.left = left(px)
        sheet.style.top = top(py)
        if (badge.current) {
          badge.current.hidden = !pt
          badge.current.style.left = x + 'px'
          badge.current.style.top = y + 'px'
        }
      } else {
        const button = document
          .querySelector(below ? '.palette-comments' : '.workspace-controls [aria-label="Comments"]')
          ?.getBoundingClientRect()
        sheet.style.left = left(
          !button
            ? innerWidth - width - 14
            : below
              ? button.right - width
              : button.left + (button.width - width) / 2,
        )
        sheet.style.top = top(below && button ? button.top - height - 12 : (button?.bottom ?? 88) + 10)
      }
    }
    const observer = new ResizeObserver(position)
    observer.observe(root)
    observer.observe(sheet)
    // The editor fits the board after the window itself has already resized.
    // Its position can change even when its dimensions stay fixed.
    const board = frame && document.querySelector('.board[data-frame="' + CSS.escape(frame.id) + '"]')
    const changes = new MutationObserver(position)
    if (board) changes.observe(board, { attributes: true, attributeFilter: ['style'] })
    // Review can switch to a different slide, whose iframe loads after the dialog.
    const iframe = board?.querySelector('iframe')
    iframe?.addEventListener('load', position)
    position()
    return () => {
      iframe?.removeEventListener('load', position)
      observer.disconnect()
      changes.disconnect()
      root.close()
    }
  }, [frame, comment])
  return (
    <dialog
      ref={dialog}
      className="feedback-shade"
      aria-label={target ? 'Comment' : 'Comments'}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={close}
      onMouseDown={(e) => {
        if (!dirty && e.target === e.currentTarget) close()
      }}
    >
      {target && (
        <span ref={badge} aria-hidden="true" className="feedback-anchor">
          {target.number}
        </span>
      )}
      <section ref={panel} className={'feedback' + (target ? ' note' : '')}>
        {children}
      </section>
    </dialog>
  )
}

function usePendingComments() {
  const { c } = current()
  const queue = useSyncExternalStore(subscribeComments, () => queuedComments(c.id))
  return (id: string) =>
    queue?.sending.some((i) => i.note.id === id)
      ? 'Replying…'
      : queue?.items.some((i) => i.note.id === id)
        ? queue.paused
          ? 'Paused'
          : 'Queued'
        : ''
}

export function Feedback({
  pins,
  queued,
  setPins,
  close,
  send,
  jump,
  add,
}: {
  pins: Row[]
  queued: string[]
  setPins: (ids: string[]) => void
  close: () => void
  send: (direct: boolean, ids: string[], route?: TurnRoute) => void
  jump: (id: string, target: string, pinID?: string) => void
  add: () => void
}) {
  const { d } = current()
  const route = useCommentRoute()
  const pending = usePendingComments()
  // Closing review must never stage additional comments for a later send.
  const [picked, pick] = useState(queued)
  const selected = pins.filter((p) => picked.includes(p.id)).map((p) => p.id)
  const all = pins.length === selected.length
  const targets = useMemo(() => {
    const names = new Map<string, string>()
    for (const frame of d.frames) {
      if (!frame.pins.length) continue
      const doc = parse(frame.html)
      for (const p of frame.pins) names.set(p.id, targetName(getElement(doc, p.target)))
    }
    return names
  }, [d.frames])
  return (
    <Sheet close={close}>
      <header>
        <b>Comments</b>
        <span className="feedback-count">{pins.length}</span>
        <div className="grow" />
        <Btn title="Add comment" onClick={add}>
          <Plus />
        </Btn>
        <Btn title="Close" onClick={close}>
          <X />
        </Btn>
      </header>
      {!pins.length ? (
        <div className="no-comments">
          <CommentGlyph size={20} />
          <p>Click a spot on your design to leave the first comment.</p>
          <Btn title="Add a note" onClick={add}>
            Add a comment
          </Btn>
        </div>
      ) : (
        <>
          <div className="review-summary">
            <span role="status">
              {selected.length ? selected.length + ' selected' : 'Select comments to send'}
            </span>
            <Btn
              title={all ? 'Clear selection' : 'Select all'}
              onClick={() => pick(all ? [] : pins.map((p) => p.id))}
            >
              {all ? 'Clear selection' : 'Select all'}
            </Btn>
          </div>
          <div className="review-list">
            {pins.map((p, i) => {
              const active = selected.includes(p.id)
              const last = p.replies?.at(-1)
              const status = pending(p.id)
              return (
                <article key={p.id} className={active ? 'chosen' : ''}>
                  <div className="review-head">
                    <Btn
                      title={'Open comment ' + (i + 1) + ' on ' + p.name}
                      className="review-open"
                      onClick={() => jump(p.frame, p.target, p.id)}
                    >
                      <span className="feedback-number">{i + 1}</span>
                      <strong>{p.name}</strong>
                      {targets.get(p.id) && (
                        <small>
                          <ChevronRight />
                          {targets.get(p.id)}
                        </small>
                      )}
                    </Btn>
                    <input
                      type="checkbox"
                      id={'select-pin-' + p.id}
                      aria-label={'Select comment ' + (i + 1) + ' on ' + p.name}
                      checked={active}
                      onChange={() =>
                        pick(active ? selected.filter((id) => id !== p.id) : [...selected, p.id])
                      }
                    />
                  </div>
                  <label htmlFor={'select-pin-' + p.id} className="review-text">
                    {p.body}
                  </label>
                  {status ? (
                    <small className="reply-status">{status}</small>
                  ) : (
                    last &&
                    answered(p) && (
                      <Btn
                        className="reply-preview"
                        title={'View reply to comment ' + (i + 1)}
                        onClick={() => jump(p.frame, p.target, p.id)}
                      >
                        <Mark name={last.provider} />
                        <span>
                          <strong>{modelLabel(last.model) || last.provider} · Answered</strong>
                          <span>{last.answer}</span>
                        </span>
                      </Btn>
                    )
                  )}
                  <div className="row">
                    <Btn title="Locate element" onClick={() => jump(p.frame, p.target)}>
                      <Locate /> Locate
                    </Btn>
                    <Btn title="Resolve comment" onClick={() => resolve(p.frame, p.id)}>
                      <CheckCircle2 /> Resolve
                    </Btn>
                  </div>
                </article>
              )
            })}
          </div>
          <footer>
            <CommentModel route={route} />
            <Btn
              title="Add to chat"
              disabled={!selected.length}
              onClick={() => {
                setPins(selected)
                send(false, selected)
              }}
            >
              Add to chat
            </Btn>
            <Btn
              title="Send selected"
              disabled={!selected.length}
              className="primary"
              onClick={() => send(true, selected, route.chosen)}
            >
              Send <ArrowUp />
            </Btn>
          </footer>
        </>
      )}
    </Sheet>
  )
}

export function Note({
  frame,
  comment,
  field,
  value,
  close,
  save,
}: {
  frame: Board
  comment: CommentRequest
  field: string
  value: (value: string) => void
  close: () => void
  save: (send: boolean, route?: TurnRoute) => void
}) {
  const { d } = current()
  const route = useCommentRoute()
  const pending = usePendingComments()
  const { automaticComments } = usePreferences()
  const pin = frame.pins.find((p) => p.id === comment.pin)
  const thread = pin?.replies
  const replying = !!pin && answered(pin)
  const status = pin && pending(pin.id)
  const automatic = automaticComments && (!pin || replying)
  const history = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight
    // A reply may arrive while the user is looking at the pending note.
    if (replying && field === pin?.body) value('')
  }, [thread?.length])
  const label = useMemo(
    () => targetName(getElement(parse(frame.html), comment.id)),
    [frame.html, comment.id],
  )
  const index = d.frames.indexOf(frame)
  const number =
    d.frames.slice(0, index).reduce((n, b) => n + b.pins.length, 0) +
    (pin ? frame.pins.indexOf(pin) : frame.pins.length) +
    1
  const saveLabel = pin ? 'Save' : automaticComments ? 'Save note' : 'Save to draft'
  return (
    <Sheet
      close={close}
      target={{ frame, comment, number }}
      dirty={field.trim() !== (replying ? '' : (pin?.body ?? ''))}
    >
      <header>
        <b title={frame.name}>{frame.name}</b>
        {label && (
          <small>
            <ChevronRight />
            {label}
          </small>
        )}
        <div className="grow" />
        {pin && (
          <Btn
            title="Resolve"
            onClick={() => {
              resolve(frame.id, pin.id)
              close()
            }}
          >
            <CheckCircle2 />
          </Btn>
        )}
        <Btn title="Close" onClick={close}>
          <X />
        </Btn>
      </header>
      {!!thread?.length && (
        <div ref={history} className="pin-thread" aria-label="Comment thread">
          {thread.map((item, i) => (
            <div key={i}>
              <div className="pin-question">{item.body}</div>
              <div className="pin-answer">
                <strong>
                  <Mark name={item.provider} />
                  {modelLabel(item.model) || item.provider}
                </strong>
                <div>{item.answer}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {status && (
        <small className="reply-status" role="status">
          {status}
        </small>
      )}
      <textarea
        aria-label="Comment"
        placeholder={replying ? 'Reply to this comment…' : 'What would you like to change?'}
        value={field}
        onChange={(e) => value(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (field.trim() && !e.repeat) save(automatic, route.chosen)
          }
        }}
      />
      <footer>
        <CommentModel route={route} />
        {[!automatic, automatic].map((direct) => (
          <Btn
            key={String(direct)}
            title={direct ? (replying ? 'Send reply' : 'Send comment') : saveLabel}
            className={direct === automatic ? 'primary' : ''}
            disabled={!field.trim()}
            onClick={() => save(direct, route.chosen)}
          >
            {direct ? (replying ? 'Reply' : 'Send') : replying ? 'Save draft' : 'Save'}
            {direct === automatic && <CornerDownLeft />}
          </Btn>
        ))}
      </footer>
    </Sheet>
  )
}
