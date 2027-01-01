import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUp, Check, CheckCircle2, ChevronDown, X } from 'lucide-react'
import { Btn, Menu } from './ui'
import { CommentGlyph } from './Feedback'
import { CommentModel, useCommentRoute } from './CommentModel'
import { queueVideoComment, queuedComments, subscribeComments } from './comment-queue'
import { videoCommentFiles } from './video-comment-frames'
import { current, update, cleanError } from './store'
import { usePreferences } from './preferences'
import { clamp, uid } from './html'
import { textOnly } from './provider-options'
import { commentTime, type MediaJob, type VideoComment, type MediaOpen } from './media-types'
import { retimePoint } from './film-timing'
import './video-comments.css'

// This session belongs to one open video design. A take can finish rendering
// while the user is still typing their next note. Keep that draft local.
export type VideoCommentSession = {
  placing: boolean
  pending?: { clip: string; chat: string; note: VideoComment }
}

type Props = {
  notebook?: VideoCommentSession
  job: MediaJob
  player: HTMLVideoElement
  currentTime: number
  request?: MediaOpen
  active?: string
  choose: (id?: string) => void
  prepare: () => void
  onChat: () => void
  capture: (name: string) => Promise<{ name: string; data: string }>
}

function changeNotes(job: MediaJob, change: (notes: VideoComment[]) => void) {
  update((state) => {
    const { w, d } = current(state)
    const clip = w.media?.find((j) => j.id === job.id && j.design === d.id && j.kind === 'video')
    if (!clip) throw Error('Open the original clip to comment.')
    change((clip.comments ??= []))
  })
}

function deliveryStatus(queue: ReturnType<typeof queuedComments>, clip: string, note?: VideoComment) {
  if (!note) return
  if (note.sent) return 'Sent'
  if (!queue) return
  const same = (item: (typeof queue.items)[number]) =>
    item.kind === 'video' && item.clip === clip && item.note.id === note.id && item.note.body === note.body
  if (queue.sending.some(same)) return 'Sending'
  if (queue.items.some(same)) return queue.paused ? 'Paused' : 'Queued'
}

// Keep the card against the chosen point while the player changes shape
// (portrait video, a resized chat, a new track, or a smaller window).
function useAnchor(player: HTMLVideoElement, note?: VideoComment) {
  const card = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = card.current,
      stage = player.closest('.mq-player')
    if (!node || !stage || !note) return
    function position() {
      const box = stage!.getBoundingClientRect(),
        picture = player.getBoundingClientRect()
      const x = picture.left - box.left + picture.width * note!.x,
        y = picture.top - box.top + picture.height * note!.y
      const w = node!.offsetWidth,
        h = node!.offsetHeight
      const side = x + w + 22 < box.width ? 1 : x - w - 22 >= 0 ? -1 : 0
      const left = side > 0 ? x + 16 : side < 0 ? x - w - 16 : x - w / 2
      const top = side ? y - 24 : y + h + 20 < box.height ? y + 16 : y - h - 16
      node!.style.left = clamp(left, 8, Math.max(8, box.width - w - 8)) + 'px'
      node!.style.top = clamp(top, 8, Math.max(8, box.height - h - 8)) + 'px'
    }
    const observer = new ResizeObserver(position)
    for (const el of [stage, player, node]) observer.observe(el)
    position()
    return () => observer.disconnect()
  }, [note?.id, player])
  return card
}

function resumedNote(job: MediaJob, chat: string, pending?: VideoCommentSession['pending']) {
  if (!pending || chat !== pending.chat) return
  const { clip, note } = pending
  if (job.id === clip) return note
  if (!job.filmEdit || job.parent !== clip) return
  const { keep } = job.filmEdit
  if (keep && !keep.some(({ start, end }) => note.at >= start && note.at < end)) return
  return { ...note, at: Math.min(retimePoint(note.at, keep), job.duration) }
}

export function VideoComments({
  job,
  notebook,
  player,
  currentTime,
  request,
  active,
  choose,
  prepare,
  onChat,
  capture,
}: Props) {
  const { c } = current()
  const route = useCommentRoute()
  const { automaticComments } = usePreferences()
  const notes = job.comments ?? []
  const saved = notes.find((n) => n.id === active)
  const queue = useSyncExternalStore(subscribeComments, () => queuedComments(c.id))
  const status = deliveryStatus(queue, job.id, saved)
  const [draft, setDraft] = useState<VideoComment | undefined>(() =>
    resumedNote(job, c.id, notebook?.pending),
  )
  const [placing, place] = useState(notebook?.placing ?? false)
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [editing, edit] = useState(false)
  const [body, write] = useState(draft?.body ?? '')
  useLayoutEffect(() => {
    if (!notebook) return
    notebook.placing = placing
    notebook.pending = draft ? { clip: job.id, chat: c.id, note: { ...draft, body } } : undefined
  }, [notebook, placing, job.id, c.id, draft, body])
  useLayoutEffect(() => {
    if (draft && Math.abs(player.currentTime - draft.at) > 0.001) player.currentTime = draft.at
  }, [player])
  const placeButton = useRef<HTMLButtonElement>(null)
  const anchor = draft ?? saved
  const card = useAnchor(player, anchor)
  const stage = player.closest<HTMLElement>('.mq-player')!
  const picture = player.parentElement!
  const disabled = busy || !body.trim()
  const changed = !!draft || editing
  const action = automaticComments && !!draft
  const session = useRef(0)
  const activeSend = useRef(false)
  function dismiss() {
    session.current++
    route.choose(undefined)
    choose()
    setDraft(undefined)
    edit(false)
    warn('')
  }
  function close() {
    dismiss()
    place(false)
  }
  function jump(id: string) {
    const note = notes.find((n) => n.id === id)
    if (!note) return
    dismiss()
    prepare()
    player.pause()
    player.currentTime = note.at
    choose(id)
    write(note.body)
  }
  function begin() {
    if (placing) {
      close()
      return
    }
    dismiss()
    prepare()
    player.pause()
    place(true)
  }
  function startAt(x: number, y: number) {
    if (activeSend.current || !Number.isFinite(player.currentTime)) return
    dismiss()
    prepare()
    player.pause()
    place(true)
    write('')
    setDraft({ id: uid(), at: player.currentTime, x: clamp(x, 0, 1), y: clamp(y, 0, 1), body: '' })
  }
  useLayoutEffect(() => {
    if (request?.jobId === job.id && request.commentId) jump(request.commentId)
  }, [request, job.id])
  useLayoutEffect(() => {
    if (active && saved) {
      setDraft(undefined)
      player.pause()
      if (Math.abs(player.currentTime - saved.at) > 0.0005) player.currentTime = saved.at
      write(saved.body)
      edit(false)
      warn('')
      prepare()
    }
  }, [active])
  useLayoutEffect(() => {
    if (saved && !changed) card.current?.focus({ preventScroll: true })
  }, [saved?.id, changed])
  useLayoutEffect(() => {
    if (placing && !anchor && !document.activeElement?.closest('input,textarea,[contenteditable=true]'))
      placeButton.current?.focus({ preventScroll: true })
  }, [placing, anchor?.id])
  useLayoutEffect(() => {
    const clear = () => {
      session.current++
    }
    return clear
  }, [player, c.id])
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (
      e.defaultPrevented ||
      document.fullscreenElement ||
      document.querySelector('.veil,.popover,.fp-floating,.layer-menu')
    )
      return
    if (e.key === 'Escape' && (placing || anchor)) {
      if ((e.target as Element).closest?.('.cp-chat textarea,.cp-chat input,.sidebar input')) return
      e.preventDefault()
      close()
      return
    }
    if (
      e.key.toLowerCase() !== 'c' ||
      e.repeat ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey ||
      (e.target as Element).closest?.(
        'input,textarea,select,[contenteditable],.cp-chat,.sidebar,[role=dialog]',
      )
    )
      return
    e.preventDefault()
    begin()
  })
  const clickFrame = useEffectEvent((e: MouseEvent) => {
    if (document.fullscreenElement || activeSend.current || (e.target as Element).closest('button')) return
    e.preventDefault()
    const rect = player.getBoundingClientRect()
    if (!rect.width || !rect.height || !player.videoWidth || !player.videoHeight) return
    startAt((e.clientX - rect.x) / rect.width, (e.clientY - rect.y) / rect.height)
  })
  const moved = useEffectEvent(() => {
    if (anchor && (!player.paused || Math.abs(player.currentTime - anchor.at) > 0.001)) dismiss()
  })
  useEffect(() => {
    // Pause on pointer-down so the pin belongs to the frame the user saw,
    // even if they hold the button a while before letting go.
    function pauseAtPress(e: PointerEvent) {
      if (!document.fullscreenElement && e.isPrimary && e.button === 0) player.pause()
    }
    window.addEventListener('keydown', key)
    player.addEventListener('pointerdown', pauseAtPress)
    player.addEventListener('click', clickFrame)
    picture.addEventListener('contextmenu', clickFrame)
    player.addEventListener('play', moved)
    player.addEventListener('seeking', moved)
    return () => {
      window.removeEventListener('keydown', key)
      player.removeEventListener('pointerdown', pauseAtPress)
      player.removeEventListener('click', clickFrame)
      picture.removeEventListener('contextmenu', clickFrame)
      player.removeEventListener('play', moved)
      player.removeEventListener('seeking', moved)
    }
  }, [player, picture])
  async function commit(direct: boolean) {
    if (!anchor || disabled || activeSend.current) return
    const note = { ...anchor, body: body.trim(), sent: false }
    const token = session.current
    working(true)
    activeSend.current = true
    warn('')
    try {
      const files = direct ? await videoCommentFiles(player, note, job.id, route.provider, capture) : []
      const now = current()
      if (token !== session.current || now.c.id !== c.id || !player.isConnected) return
      if (
        (!route.chosen && (now.c.provider !== c.provider || now.c.model !== c.model)) ||
        now.w.activeVideo?.[now.d.id] !== job.id
      )
        throw Error('The active model or clip changed. Review your comment before sending.')
      changeNotes(job, (notes) => {
        const i = notes.findIndex((n) => n.id === note.id)
        if (i < 0) notes.push(note)
        else notes[i] = note
        notes.sort((a, b) => a.at - b.at)
      })
      if (direct) {
        queueVideoComment(job.id, note, files, route.chosen)
        // Keep focus on the film when adding several notes. Only reveal the
        // chat when it is hidden. No pending composer text is sent.
        if (!document.getElementById('design-chat')) {
          onChat()
          requestAnimationFrame(() => placeButton.current?.focus({ preventScroll: true }))
        }
      }
      dismiss()
    } catch (e) {
      if (token === session.current) warn(cleanError(e))
    } finally {
      activeSend.current = false
      working(false)
    }
  }
  const timestamp = anchor ? commentTime(anchor.at) : ''
  const sendButton = (
    <Btn
      title="Send comment"
      className={'vm-send ' + (action || !changed ? 'primary' : '')}
      disabled={disabled}
      onClick={() => void commit(true)}
    >
      Send <ArrowUp size={13} />
    </Btn>
  )
  const saveButton = (
    <Btn
      title="Save note"
      className={!action ? 'primary' : ''}
      disabled={disabled}
      onClick={() => void commit(false)}
    >
      Save
    </Btn>
  )
  const pins = anchor
    ? [anchor]
    : notes.filter((n) => Math.abs(n.at - currentTime) <= (player.paused ? 0.022 : 0.5))
  return (
    <>
      <div className="vm-actions">
        <Btn title="Comment on video" aria-keyshortcuts="C" aria-pressed={placing} onClick={begin}>
          <CommentGlyph size={16} />
          <span>Comment</span>
        </Btn>
        {notes.length > 0 && (
          <Menu
            title="Video comments"
            trigger={
              <>
                {notes.length}
                <ChevronDown size={12} />
              </>
            }
            up
            align="right"
          >
            {(hide) => (
              <div className="vm-list">
                {notes.map((n) => (
                  <Btn
                    key={n.id}
                    title={commentTime(n.at) + ' · ' + n.body}
                    onClick={() => {
                      hide()
                      jump(n.id)
                    }}
                  >
                    <time>{commentTime(n.at)}</time>
                    <span>{n.body}</span>
                  </Btn>
                ))}
              </div>
            )}
          </Menu>
        )}
      </div>
      {createPortal(
        <>
          {placing && !anchor && (
            <button
              ref={placeButton}
              type="button"
              className="vm-place"
              aria-label="Place comment on video"
              onPointerDown={(e) => {
                if (e.isPrimary && e.button === 0) player.pause()
              }}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                startAt(
                  e.detail ? (e.clientX - r.left) / r.width : 0.5,
                  e.detail ? (e.clientY - r.top) / r.height : 0.5,
                )
              }}
            >
              {player.paused && (
                <span>
                  Click to comment <kbd>Esc</kbd>
                </span>
              )}
            </button>
          )}
          {pins.map((n) => (
            <button
              type="button"
              key={n.id}
              className="vm-pin"
              title={commentTime(n.at) + ' · ' + (n.body || 'New comment')}
              aria-label={'Open comment at ' + commentTime(n.at)}
              aria-pressed={anchor?.id === n.id}
              style={{ left: n.x * 100 + '%', top: n.y * 100 + '%' }}
              onClick={() => (anchor ? dismiss() : jump(n.id))}
            >
              <span />
            </button>
          ))}
        </>,
        picture,
      )}
      {anchor &&
        createPortal(
          <>
            <div className="vm-away" onClick={dismiss} />
            <div
              key={anchor.id}
              ref={card}
              role="dialog"
              tabIndex={-1}
              aria-label={'Comment at ' + timestamp}
              className="vm-popover"
            >
              <div className="vm-head">
                <CommentGlyph size={15} />
                <time>{timestamp}</time>
                <div className="grow" />
                {saved && (
                  <Btn
                    title="Resolve comment"
                    onClick={() => {
                      changeNotes(job, (list) => {
                        const i = list.findIndex((n) => n.id === saved.id)
                        if (i !== -1) list.splice(i, 1)
                      })
                      close()
                    }}
                  >
                    <CheckCircle2 size={15} />
                  </Btn>
                )}
                <Btn title="Close comment" onClick={dismiss}>
                  <X size={15} />
                </Btn>
              </div>
              {changed ? (
                <textarea
                  autoFocus
                  aria-label="Video comment"
                  maxLength={4000}
                  value={body}
                  placeholder="What should change here?"
                  onChange={(e) => write(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      if (!e.repeat) void commit(action)
                    }
                  }}
                />
              ) : (
                <div className="vm-body">{saved?.body}</div>
              )}
              {error && <div role="alert">{error}</div>}
              <div className="vm-foot">
                {status && !changed ? (
                  <span className="vm-sent" role="status">
                    {saved?.sent && <Check size={14} />}
                    {status}
                  </span>
                ) : (
                  <div
                    className="vm-route"
                    title={
                      textOnly(route.provider)
                        ? 'Sends the comment, time, position and sampled color'
                        : 'Sends the comment, time, position, sampled color and one frame'
                    }
                  >
                    <CommentModel route={route} disabled={busy} />
                  </div>
                )}
                <div className="grow" />
                {changed ? (
                  <>
                    {action ? saveButton : sendButton}
                    {action ? sendButton : saveButton}
                  </>
                ) : (
                  <>
                    <Btn title="Edit comment" onClick={() => edit(true)}>
                      Edit
                    </Btn>
                    {!status && sendButton}
                  </>
                )}
              </div>
            </div>
          </>,
          stage,
        )}
    </>
  )
}
