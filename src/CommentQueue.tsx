import { useId, useState, useSyncExternalStore } from 'react'
import {
  ChevronDown,
  ChevronUp,
  CornerUpRight,
  ListPlus,
  LoaderCircle,
  Pencil,
  RotateCcw,
  SendHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import {
  moveQueuedComment,
  pauseComments,
  queuedComments,
  removeQueuedComment,
  resumeComments,
  subscribeComments,
} from './comment-queue'
import { current, fail } from './store'
import {
  editMessage,
  queuedMode,
  moveMessage,
  promoteMessage,
  sessions,
  queuedMessages,
  pauseMessages,
  removeMessage,
  reviewDraft,
} from './dispatch'
import { commentTime } from './media-types'
import { modelLabel } from './FavoritePicker'
import { Btn } from './ui'
import './comment-queue.css'

export function FollowUpDelivery({
  busy,
  interrupt: mode,
  commandEnter,
  submit,
}: {
  busy: boolean
  interrupt?: ReturnType<typeof queuedMode>
  commandEnter: boolean
  submit: (delivery: 'now' | 'queue') => void
}) {
  const immediateLabel =
    mode === 'interrupt' ? 'Interrupt & send' : mode === 'pending' ? 'Sending…' : 'Steer'
  return (
    <div className="cq-choices" role="group" aria-label="Follow-up delivery" data-busy={busy}>
      {mode && mode !== 'idle' && (
        <Btn
          className="cq-now"
          title={mode === 'live' ? 'Send follow-up now' : immediateLabel}
          aria-description={mode === 'live' ? 'Steer the current reply without stopping it.' : undefined}
          aria-keyshortcuts={
            commandEnter ? 'Meta+Shift+Enter Control+Shift+Enter' : 'Meta+Enter Control+Enter'
          }
          disabled={mode === 'pending'}
          onClick={() => submit('now')}
        >
          {mode === 'pending' && <LoaderCircle aria-hidden="true" className="spin" />}
          {mode === 'interrupt' && <SendHorizontal aria-hidden="true" />}
          {mode === 'live' && <CornerUpRight aria-hidden="true" />}
          <span>{mode === 'interrupt' ? 'Interrupt' : immediateLabel}</span>
          {mode !== 'pending' && <kbd>{commandEnter ? '⇧⌘↵' : '⌘↵'}</kbd>}
        </Btn>
      )}
      <Btn
        className="cq-default"
        title="Queue message"
        aria-description={busy ? undefined : 'Add to paused queue'}
        aria-keyshortcuts={busy ? (commandEnter ? 'Meta+Enter Control+Enter' : 'Enter') : undefined}
        onClick={() => submit('queue')}
      >
        <ListPlus aria-hidden="true" />
        <span>{busy ? 'Queue' : 'Add to queue'}</span>
        {busy && <kbd>{commandEnter ? '⌘↵' : '↵'}</kbd>}
      </Btn>
    </div>
  )
}

export function ChatQueues({ chat }: { chat: string }) {
  const comments = useSyncExternalStore(subscribeComments, () => queuedComments(chat))
  const session = sessions.get(chat)
  const queue = queuedMessages.get(chat)
  const { c } = current()
  const composing = !!c.draft || !!c.attachments?.length
  const drafts =
    c.id === chat && !c.coding && Array.isArray(c.savedFollowUps)
      ? c.savedFollowUps.filter(
          (d) =>
            typeof d?.text === 'string' &&
            typeof d.id === 'string' &&
            !queue?.items.some((i) => i.id === d.id),
        )
      : []
  if (!queue && !comments?.items.length && !drafts.length) return null
  return (
    <div className="cq-stack">
      {!!drafts.length && (
        <QueueDock
          label="drafts"
          paused
          reason="Recovered text only. Review the model and context before sending."
          remove={(id) => reviewDraft(chat, id, true)}
          items={drafts.map(({ id, text }) => ({
            id,
            body: text,
            action: (
              <Btn
                className="cq-promote"
                title="Restore to composer"
                aria-description={composing ? 'Finish your current draft first.' : text}
                disabled={composing}
                onClick={() => reviewDraft(chat, id)}
              >
                <RotateCcw /> Restore
              </Btn>
            ),
          }))}
        />
      )}
      {queue && (
        <QueueDock
          label="messages"
          paused={queue.paused}
          reason={queue.reason}
          pause={() => pauseMessages(chat)}
          resume={queue.items[0]?.uncertain ? undefined : () => pauseMessages(chat, false)}
          remove={(id) => removeMessage(chat, id)}
          edit={(id, text) => editMessage(chat, id, text)}
          move={(id, target) => moveMessage(chat, id, target)}
          items={queue.items.map((item) => {
            const mode = queuedMode(item)
            const context = [
              ...item.pins.map((p) => p.body),
              ...(item.attachments ?? []).map((file) => file.name),
            ]
            const body = [item.text, ...context].join(' · ')
            const interrupt = mode === 'interrupt'
            return {
              id: item.id,
              body,
              text: item.uncertain ? undefined : item.text,
              pins: context,
              action: (
                <Btn
                  className="cq-promote"
                  title={
                    item.uncertain
                      ? 'Retry uncertain delivery'
                      : interrupt
                        ? 'Interrupt & send queued message'
                        : 'Send queued message now'
                  }
                  aria-description={mode === 'live' ? 'Steer the current reply with ' + body : body}
                  disabled={mode === 'pending' || (item.uncertain && mode !== 'idle')}
                  onClick={() => void promoteMessage(chat, item.id, mode, session).catch(fail)}
                >
                  {item.uncertain ? (
                    'Retry'
                  ) : interrupt ? (
                    <>
                      <SendHorizontal aria-hidden="true" />
                      <span>Interrupt &amp; send</span>
                    </>
                  ) : mode === 'live' || mode === 'pending' ? (
                    <>
                      <CornerUpRight aria-hidden="true" />
                      Steer
                    </>
                  ) : (
                    'Send now'
                  )}
                </Btn>
              ),
            }
          })}
        />
      )}
      {!!comments?.items.length && (
        <QueueDock
          label="comments"
          paused={comments.paused}
          reason={comments.reason}
          pause={() => pauseComments(chat)}
          resume={() => resumeComments(chat)}
          remove={(id) => removeQueuedComment(chat, id)}
          move={(id, target) => moveQueuedComment(chat, id, target)}
          items={comments.items.map((item) => ({
            id: item.note.id,
            body: item.note.body,
            time: item.kind === 'video' ? commentTime(item.note.at) : undefined,
            model: item.via && (modelLabel(item.via.route.model) || item.via.route.provider),
          }))}
        />
      )}
    </div>
  )
}

export function QueueDock({
  label,
  items,
  paused,
  reason,
  pause,
  resume,
  remove,
  edit,
  move,
}: {
  label: 'comments' | 'messages' | 'drafts'
  paused: boolean
  reason?: string
  pause?: () => void
  resume?: () => void
  remove: (id: string) => void
  edit?: (id: string, text: string) => string | undefined
  move?: (id: string, target: string) => void
  items: {
    id: string
    body: string
    text?: string
    pins?: string[]
    time?: string
    model?: string
    action?: React.ReactNode
  }[]
}) {
  const [collapsed, collapse] = useState(false)
  const [expanded, expand] = useState('')
  const [editId, startEdit] = useState('')
  // The pane can stay mounted when switching between paused conversations.
  const editing = edit && items.some((item) => item.id === editId && item.text !== undefined) ? editId : ''
  if (editId && !editing) startEdit('')
  const [confirm, setConfirm] = useState<string[]>()
  const list = useId()
  const singular = label.slice(0, -1)
  const recovered = label === 'drafts'
  const state = recovered ? 'recovered' : paused ? 'paused' : 'queued'
  const count = items.length + ' ' + (items.length === 1 ? singular : label)
  const summary = count + ' ' + state
  const confirming =
    confirm && confirm.length === items.length && items.every((i, index) => i.id === confirm[index])
  const group = recovered ? 'Recovered drafts' : label === 'comments' ? 'Comment queue' : 'Message queue'
  return (
    <section className="cq-dock" aria-label={group} data-state={state}>
      {editing ? (
        <div className="cq-bar cq-editing" role="status">
          <Pencil aria-hidden="true" />
          Editing message {items.findIndex((i) => i.id === editing) + 1} of {items.length}
          <span>Paused</span>
        </div>
      ) : (
        <div className="cq-bar">
          <Btn
            title={(collapsed ? 'Show ' : 'Hide ') + (recovered ? 'recovered ' : 'queued ') + label}
            onClick={() => collapse(!collapsed)}
            aria-expanded={!collapsed}
            aria-description={summary}
            aria-controls={list}
            className="cq-summary"
          >
            <ChevronDown aria-hidden="true" />
            <span role="status" className="cq-heading">
              {count} <span className="cq-state">{state}</span>
            </span>
          </Btn>
          {items.length > 1 && (
            <Btn
              className="cq-clear"
              title={'Clear ' + label}
              onClick={() => setConfirm(items.map((item) => item.id))}
            >
              <Trash2 />
            </Btn>
          )}
          {paused && resume ? (
            <Btn title={'Resume ' + label} onClick={resume} className="cq-resume">
              Resume
            </Btn>
          ) : (
            !paused &&
            pause && (
              <Btn title={'Pause ' + label} onClick={pause} className="cq-pause">
                Pause
              </Btn>
            )
          )}
        </div>
      )}
      {confirming && (
        <div
          className="cq-confirm"
          role="group"
          aria-label={'Clear ' + label + '?'}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setConfirm(undefined)
          }}
        >
          <span>
            Clear {items.length} {label}?
          </span>
          <Btn title="Cancel" autoFocus onClick={() => setConfirm(undefined)}>
            Cancel
          </Btn>
          <Btn title={'Confirm clear ' + label} onClick={() => confirm.forEach(remove)}>
            Clear
          </Btn>
        </div>
      )}
      {paused && reason && !collapsed && (
        <div className="cq-reason" role="status">
          {reason}
        </div>
      )}
      <ol className="cq-list" id={list} hidden={collapsed} data-editing={!!editing || undefined}>
        {items.map((item, index) =>
          editing === item.id && edit && item.text !== undefined ? (
            <li key={item.id}>
              <QueueEditor
                text={item.text}
                pins={item.pins}
                save={(text) => edit(item.id, text)}
                close={() => {
                  startEdit('')
                  requestAnimationFrame(() =>
                    document
                      .getElementById(list)
                      ?.querySelectorAll<HTMLButtonElement>('.cq-text')
                      [index]?.focus(),
                  )
                }}
              />
            </li>
          ) : (
            <li className="cq-item" key={item.id}>
              <span className="cq-index" aria-hidden="true">
                {index + 1}
              </span>
              {item.time && <time>{item.time}</time>}
              {edit && item.text !== undefined ? (
                <Btn
                  className="cq-text cq-edit"
                  title="Edit queued message"
                  dir="auto"
                  aria-description={item.body}
                  onClick={() => {
                    if (!paused) pause?.()
                    setConfirm(undefined)
                    startEdit(item.id)
                  }}
                >
                  <span>{item.body}</span>
                </Btn>
              ) : (
                <button
                  type="button"
                  className="cq-text"
                  dir="auto"
                  title={item.body}
                  aria-expanded={expanded === item.id}
                  onClick={() => expand(expanded === item.id ? '' : item.id)}
                >
                  <span>{item.body}</span>
                </button>
              )}
              {item.model && <small title={item.model}>{item.model}</small>}
              {move && items.length > 1 && (
                <div className="cq-order">
                  {([-1, 1] as const).map((delta) => {
                    const target = items[index + delta]
                    const Arrow = delta === 1 ? ChevronDown : ChevronUp
                    return (
                      <Btn
                        key={delta}
                        title={'Move ' + singular + (delta === 1 ? ' down' : ' up')}
                        aria-description={item.body}
                        aria-disabled={!target}
                        tabIndex={target ? 0 : -1}
                        onClick={() => target && move(item.id, target.id)}
                      >
                        <Arrow />
                      </Btn>
                    )
                  })}
                </div>
              )}
              <Btn
                className="cq-remove"
                title={recovered ? 'Discard recovered draft' : 'Remove from queue'}
                aria-description={item.body}
                onClick={() => remove(item.id)}
              >
                <X />
              </Btn>
              {item.action}
            </li>
          ),
        )}
      </ol>
    </section>
  )
}

function QueueEditor({
  text,
  pins,
  save,
  close,
}: {
  text: string
  pins?: string[]
  save: (text: string) => string | undefined
  close: () => void
}) {
  const [draft, write] = useState(text)
  const [error, report] = useState<string>()
  function submit() {
    const problem = save(draft)
    if (problem) report(problem)
    else close()
  }
  return (
    <div className="cq-editor">
      <textarea
        autoFocus
        aria-label="Queued message text"
        value={draft}
        onChange={(e) => {
          write(e.target.value)
          report(undefined)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Escape') close()
            else submit()
          }
        }}
      />
      {!!pins?.length && <div className="cq-reason">{pins.join(' · ')}</div>}
      {error && (
        <div className="cq-reason" role="alert">
          {error}
        </div>
      )}
      <div className="cq-confirm">
        <span>Resume when ready.</span>
        <Btn title="Cancel message edit" onClick={close}>
          Cancel
        </Btn>
        <Btn
          title="Save queued message"
          aria-keyshortcuts="Meta+Enter Control+Enter"
          disabled={!draft.trim()}
          onClick={submit}
        >
          Save
        </Btn>
      </div>
    </div>
  )
}
