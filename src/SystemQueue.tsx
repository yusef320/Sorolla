import { RotateCcw } from 'lucide-react'
import { QueueDock } from './CommentQueue'
import type { FollowUp, SystemSession } from './system-session'
import { Btn } from './ui'

export function SystemQueue({
  session,
  promote,
  restore,
}: {
  session: SystemSession
  promote: (item: FollowUp) => void
  restore: (text: string) => void
}) {
  const [outbox, set] = session.field('outbox')
  const { items, recovered, paused } = outbox
  const { request, brief, extras } = session.state
  if (!items.length && !recovered.length) return null
  const discard = (id: string) =>
    set((q) => ({ ...q, recovered: q.recovered.filter((item) => item.id !== id) }))
  return (
    <div className="cq-stack">
      {!!recovered.length && (
        <QueueDock
          label="drafts"
          paused
          reason="Recovered text only. Review the model and context before sending."
          remove={discard}
          items={recovered.map(({ id, text }) => ({
            id,
            body: text,
            action: (
              <Btn
                className="cq-promote"
                title="Restore to composer"
                disabled={!!brief || !!extras.length}
                onClick={() => {
                  restore(text)
                  discard(id)
                }}
              >
                <RotateCcw /> Restore
              </Btn>
            ),
          }))}
        />
      )}
      {!!items.length && (
        <QueueDock
          label="messages"
          paused={paused !== undefined}
          reason={paused}
          pause={() => set({ ...outbox, paused: '', priority: undefined })}
          resume={() => set({ ...outbox, paused: undefined })}
          remove={(id) =>
            set((q) => {
              const items = q.items.filter((item) => item.id !== id)
              return {
                ...q,
                items,
                paused: items.length ? q.paused : undefined,
                priority: q.priority === id ? undefined : q.priority,
              }
            })
          }
          move={(id, target) => {
            const next = items.slice()
            const from = items.findIndex((i) => i.id === id)
            const to = items.findIndex((i) => i.id === target)
            if (from < 0 || to < 0) return
            next.splice(to, 0, ...next.splice(from, 1))
            set({ ...outbox, items: next })
          }}
          edit={(id, raw) => {
            const text = raw.trim()
            if (!text || text.length > 8000) return 'Enter a message of up to 8,000 characters.'
            set({ ...outbox, items: items.map((i) => (i.id === id ? { ...i, text } : i)) })
          }}
          items={items.map((item) => ({
            id: item.id,
            body: item.text,
            text: item.text,
            action: (
              <Btn
                className="cq-promote"
                title={request ? 'Interrupt & send queued message' : 'Send queued message now'}
                aria-description={item.text}
                disabled={request?.stopping}
                onClick={() => promote(item)}
              >
                {request ? 'Interrupt & send' : 'Send now'}
              </Btn>
            ),
          }))}
        />
      )}
    </div>
  )
}
