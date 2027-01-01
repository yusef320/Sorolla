import {
  drain,
  moveWithinQueue,
  nextOrder,
  queuedMessages,
  registerComments,
  route,
  send,
  unavailable,
} from './dispatch'
import { commentTime, type MediaJob, type VideoComment } from './media-types'
import { codingQueues } from './coding-queue'
import type { Attachment, Pin } from './model'
import type { Provider, ProviderStatus, TurnRoute } from './provider-options'
import { chatContext, cleanError, current, notice, readWorkspace, subscribeStudio } from './store'

// Delivery intent and captured frames are session-only. The pin itself is
// saved in the design, so reopening a document can never initiate a turn.
// `via` is a model chosen for this comment alone, with the account it had.
type Via = { route: TurnRoute; key: string; identity?: string }
type Note = { via?: Via } & (
  | { kind: 'design'; frame: string; note: Pin }
  | { kind: 'video'; clip: string; note: VideoComment; files: Attachment[]; queuedAt: number }
)
type Item = Note & { order: number }
type Queue = {
  chat: string
  folder: string
  design: string
  route: string
  identity?: string
  items: Item[]
  sending: Item[]
  paused: boolean
  reason?: string
}
const queues = new Map<string, Queue>()
const listeners = new Set<() => void>()
let routes: Partial<Record<Provider, ProviderStatus>> = {}

export function subscribeComments(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function queuedComments(chat: string) {
  return queues.get(chat)
}
export function queueLabel(chat: string) {
  if (!queues.has(chat) && !queuedMessages.has(chat) && !codingQueues.has(chat)) return ''
  let paused = 0,
    pending = 0
  for (const q of [queues.get(chat), queuedMessages.get(chat), codingQueues.get(chat)]) {
    if (!q) continue
    if (q.paused) paused += q.items.length
    else pending += q.items.length
  }
  return [pending && pending + ' queued', paused && paused + ' paused'].filter(Boolean).join(' · ')
}
export function queueStatus() {
  const chats = new Set([...queues.keys(), ...queuedMessages.keys(), ...codingQueues.keys()])
  return [...chats].map((id) => id + ':' + queueLabel(id))
}
function commit(q: Queue) {
  if (!q.items.length && !q.sending.length) queues.delete(q.chat)
  else queues.set(q.chat, q)
  listeners.forEach((f) => f())
  window.dispatchEvent(new Event('turn'))
}
export function pauseComments(chat: string, reason?: string) {
  const q = queues.get(chat)
  if (q && !q.paused) commit({ ...q, paused: true, reason: blocked(q) || reason })
}
export function removeQueuedComment(chat: string, id: string) {
  const q = queues.get(chat)
  if (!q) return
  const items = q.items.filter((item) => item.note.id !== id)
  commit({ ...q, items, reason: q.items[0]?.note.id === id ? undefined : q.reason })
}
export function moveQueuedComment(chat: string, id: string, target: string) {
  const q = queues.get(chat)
  if (!q) return
  const index = (name: string) => q.items.findIndex((i) => i.note.id === name)
  const items = moveWithinQueue(q.items, index(id), index(target))
  const reason = blocked({ ...q, items })
  commit({ ...q, items, paused: q.paused || !!reason, reason: reason || q.reason })
}
export function resumeComments(chat: string) {
  const q = queues.get(chat)
  if (!q?.paused) return
  const reason = blocked(q)
  if (reason) {
    commit({ ...q, reason })
    return notice(reason)
  }
  commit({ ...q, paused: false, reason: undefined })
  drain(chat)
}

function blocked(q: Queue, item: Note | undefined = q.items[0]) {
  const ctx = chatContext(q.folder, q.chat, q.design)
  if (!ctx || ctx.c.creating || (ctx.c.designId && ctx.c.designId !== q.design))
    return 'Open the original chat to send these comments.'
  const { c, w, d } = ctx
  if (q.items.some((i) => i.kind === 'video') && current().c.id !== q.chat)
    return 'Open the original chat to send these comments.'
  const via = item?.via
  const identity = via ? via.identity : q.identity
  const provider = (via?.route ?? c).provider
  const account = routes[provider]
  if (unavailable(provider)) return 'Reconnect ' + provider + ' to send these comments.'
  if (identity && !account?.identity) return 'Refresh connections in Settings to confirm your account.'
  if (route(via?.route ?? c) !== (via?.key ?? q.route) || (identity && identity !== account?.identity))
    return 'Return to the original model and account to send these comments.'
  const clip = w.activeVideo?.[d.id]
  if (q.items.some((i) => i.kind === 'video' && i.clip !== clip))
    return 'Open the original clip to send these comments.'
}

// An edited MP4 is a new take. Only follow the explicit local edit whose
// input matches this clip. Stills and sampled colors belong to the old take.
function followEdit(item: Extract<Item, { kind: 'video' }>, next: MediaJob): Item | undefined {
  const note = next.comments?.find((n) => n.id === item.note.id)
  if (!note || note.body !== item.note.body || note.x !== item.note.x || note.y !== item.note.y) return
  const label = 'Video at ' + commentTime(note.at)
  return {
    kind: 'video',
    via: item.via,
    order: item.order,
    clip: next.id,
    queuedAt: next.created,
    note,
    files: [
      {
        kind: 'text',
        videoClip: next.id,
        id: crypto.randomUUID(),
        name: label,
        text: [
          label + ' of ' + commentTime(next.duration) + '.',
          'This queued comment follows an edit. Use the current timeline and updated timestamp.',
          'Focus at ' +
            (note.x * 100).toFixed(2) +
            '% from the left and ' +
            (note.y * 100).toFixed(2) +
            '% from the top.',
          'Earlier stills may be outdated. No new still or audio is attached.',
        ].join(' '),
      },
    ],
  }
}
function refresh(item: Item, { d, w, c } = current()): Item | undefined {
  const { note } = item
  if (item.kind === 'design') {
    const frame = d.frames.find((f) => f.id === item.frame)
    const pin = frame?.pins.find((p) => p.id === note.id)
    if (pin?.body === note.body && pin.target === item.note.target && pin.x === note.x && pin.y === note.y)
      return item
    return
  }
  const active = w.activeVideo?.[d.id]
  const clip = w.media?.find((j) => j.id === active && j.design === d.id && j.stage === 'ready')
  if (
    clip?.parent === item.clip &&
    clip.filmEdit?.id === item.clip &&
    clip.created >= item.queuedAt &&
    (!clip.origin || clip.origin.chat === c.id)
  )
    return followEdit(item, clip)
  const original = w.media?.find((j) => j.id === item.clip && j.design === d.id && j.stage === 'ready')
  const saved = original?.comments?.find((n) => n.id === note.id)
  if (saved?.body === note.body && saved.at === item.note.at && saved.x === note.x && saved.y === note.y)
    return item
}

function identify(item: Item): Item {
  const { via } = item
  const identity = via && routes[via.route.provider]?.identity
  if (!via || via.identity || !identity || route(via.route) !== via.key) return item
  return { ...item, via: { ...via, identity } }
}

function reconcile() {
  for (const q of queues.values()) {
    // Moved chats must not expose pending notes from their previous folder.
    if (!readWorkspace(q.folder)?.chats.some((chat) => chat.id === q.chat)) {
      commit({ ...q, sending: [], items: [] })
      continue
    }
    const ctx = chatContext(q.folder, q.chat, q.design)
    const head = q.items[0] ?? q.sending[0]
    if (!ctx || (!head?.via && route(ctx.c) !== q.route)) {
      pauseComments(q.chat)
      continue
    }
    const { c } = ctx
    const items = q.items
      .map((item) => refresh(item, ctx))
      .filter((i): i is Item => !!i)
      .map(identify)
    if (items.length < q.items.length && current().c.id === q.chat)
      notice('Removed a changed or missing comment from the queue.')
    // A provider can report its identity only on the detailed quota check.
    // Keep the first known account across lightweight status refreshes.
    const identity = q.identity ?? (route(c) === q.route ? routes[c.provider]?.identity : undefined)
    const reason = blocked({ ...q, items }) ?? q.reason
    const paused = q.paused || !!reason
    if (
      reason !== q.reason ||
      paused !== q.paused ||
      identity !== q.identity ||
      items.length !== q.items.length ||
      items.some((n, i) => n !== q.items[i])
    )
      commit({ ...q, items, paused, identity, reason })
  }
}

if (typeof window !== 'undefined') {
  subscribeStudio(() => {
    if (queues.size) reconcile()
  })
  window.addEventListener('provider-info', (e) => {
    routes = (e as CustomEvent).detail || {}
    if (queues.size) reconcile()
  })
  registerComments({
    has: (chat) => !!queues.get(chat)?.items.length,
    head: (chat) => {
      const q = queues.get(chat)
      return q?.paused ? undefined : q?.items[0]?.order
    },
    pause: pauseComments,
    flush,
  })
}
function flush(chat: string, before: number) {
  const q = queues.get(chat)
  if (!q?.items.length || q.paused || q.sending.length) return
  if (blocked(q)) {
    pauseComments(chat)
    return drain(chat)
  }
  // Design pins share a single live HTML snapshot. Video pins need distinct
  // timestamps and stills, so send those one at a time against the latest edit.
  // One turn has one model, so a comment for another model starts the next turn.
  const first = q.items[0]
  const sending = [first]
  if (first.kind === 'design') {
    for (const item of q.items.slice(1, 24)) {
      if (
        item.kind !== 'design' ||
        item.order >= before ||
        item.via?.key !== first.via?.key ||
        blocked(q, item)
      )
        break
      sending.push(item)
    }
  }
  commit({ ...q, items: q.items.slice(sending.length), sending })
  const destination = {
    ...q,
    validate: () => {
      const ctx = chatContext(q.folder, q.chat, q.design)
      const pending = queues.get(chat)
      if (!ctx || pending?.sending !== sending) return 'The chat changed before delivery.'
      for (const item of sending) {
        const reason = blocked({ ...pending, items: sending }, item)
        if (reason) return reason
        if (refresh(item, ctx) !== item) return 'A comment changed before delivery.'
      }
    },
  }
  const task =
    first.kind === 'video'
      ? send(
          undefined,
          [],
          {
            kind: 'video-comment',
            clip: first.clip,
            note: first.note,
            files: first.files,
            route: first.via?.route,
          },
          destination,
        )
      : send(
          undefined,
          sending.map((i) => i.note.id),
          { kind: 'comments', route: first.via?.route },
          destination,
        )
  void task.then(
    // A queued text turn may already have appended its user message by
    // the time this promise settles. Check this exact delivery instead.
    // The failed reply already explains the problem in the transcript.
    (delivered) => finished(chat, sending, !!delivered),
    (error) => finished(chat, sending, false, cleanError(error) || 'Resume to retry the comments.'),
  )
}
function finished(chat: string, sending: Item[], delivered: boolean, reason?: string) {
  const q = queues.get(chat)
  if (q?.sending !== sending) return
  const retry = delivered
    ? []
    : q.sending.filter((item) => !q.items.some((i) => i.note.id === item.note.id))
  commit({
    ...q,
    items: [...retry, ...q.items],
    sending: [],
    paused: !delivered || q.paused,
    reason: delivered ? q.reason : reason,
  })
  if (queues.has(chat)) {
    reconcile()
    drain(chat)
  }
}

function enqueue(additions: Note[]) {
  const { c, w, d } = current()
  const account = { route: route(c), identity: routes[c.provider]?.identity }
  const waiting = queues.get(c.id)
  if (waiting && (waiting.folder !== w.id || waiting.design !== d.id))
    throw Error('Finish or clear the comments for the original design first.')
  // Comments with their own model never relied on the chat's earlier one.
  const own = waiting && [...waiting.items, ...waiting.sending].every((i) => i.via)
  const q: Queue = (waiting && own ? { ...waiting, ...account } : waiting) ?? {
    chat: c.id,
    folder: w.id,
    design: d.id,
    ...account,
    items: [],
    sending: [],
    paused: false,
  }
  const items = [...q.items]
  for (const note of additions) {
    const item = { ...note, order: nextOrder() }
    if (!refresh(item)) throw Error('This note has changed. Open the comment to send it again.')
    const sent = q.sending.some(
      (i) => i.note.id === item.note.id && i.note.body === item.note.body && i.via?.key === item.via?.key,
    )
    if (sent) continue
    const index = items.findIndex((i) => i.note.id === item.note.id)
    if (index < 0) items.push(item)
    else items[index] = { ...item, order: items[index].order }
  }
  const next = { ...q, items }
  const reason = blocked(next) || (additions[0] && blocked(next, additions[0]))
  if (reason) throw Error(reason)
  // The full-resolution still is the largest part of an in-memory queue.
  let count = 0,
    bytes = 0
  for (const batch of new Map(queues).set(c.id, next).values()) {
    for (const i of [...batch.items, ...batch.sending]) {
      count++
      bytes += i.note.body.length * 2
      if (i.kind === 'video') for (const f of i.files) if (f.kind === 'image') bytes += f.data.length
    }
  }
  if (count > 64 || bytes > 24 * 1024 * 1024)
    throw Error('The comment queue is full. Your note is saved. Send it again when there is room.')
  commit(next)
  drain(c.id)
}
// Choosing the chat's own model is not an override.
function override(choice?: TurnRoute): Via | undefined {
  if (!choice) return
  const key = route(choice)
  if (key === route(current().c)) return
  return { route: choice, key, identity: routes[choice.provider]?.identity }
}
export function queueVideoComment(
  clip: string,
  note: VideoComment,
  files: Attachment[],
  choice?: TurnRoute,
) {
  enqueue([{ kind: 'video', via: override(choice), clip, note, files, queuedAt: Date.now() }])
}
export function queueDesignComments(ids: string[], choice?: TurnRoute) {
  const { d } = current()
  const via = override(choice)
  const pins = d.frames.flatMap((f) =>
    f.pins.map((note) => ({ kind: 'design' as const, via, frame: f.id, note })),
  )
  enqueue(
    [...new Set(ids)].map((id) => {
      const pin = pins.find((p) => p.note.id === id)
      if (!pin) throw Error('The comment was removed.')
      return pin
    }),
  )
}
