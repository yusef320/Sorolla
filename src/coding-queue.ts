import { useSyncExternalStore } from 'react'
import type { Review } from '../desktop/worktree'
import { knownProvider } from './provider-status'
import { preferences } from './preferences'
import { folderChatSearch } from './related-chats'
import { chatContext, cleanError, current, readWorkspace, update } from './store'

// The coding tool never gets a transcript or a choice of folders. Resolve
// the pinned coding chat again on each call, including after a tab switch.
if (typeof window !== 'undefined')
  window.studio?.onChatSearch?.((folder, key, query) => {
    const w = readWorkspace(folder)
    const chat = w?.chats.find((c) => c.id === key)
    if (!w || !chat?.coding) return []
    return folderChatSearch(w, chat, preferences())?.(query) ?? []
  })

type Message = { id: string; text: string }
type Account = { activeProfile?: string; identity?: string }
type Owner = Account & { agent: Review['agent'] }
const owners = new Map<string, Owner>()
// A lightweight status check can omit identity. Bind the first confirmed
// identity for the launch profile, including updates before a message is queued.
function confirmIdentity(owner: Owner) {
  const account = knownProvider(owner.agent)
  if (
    !owner.identity &&
    account?.available &&
    account.activeProfile === owner.activeProfile &&
    account.identity
  )
    owner.identity = account.identity
}
if (typeof window !== 'undefined')
  window.addEventListener('provider-info', () => owners.forEach(confirmIdentity))
export function pinCodingAccount({ id, agent }: Review, account?: Account) {
  const owner = { agent, activeProfile: account?.activeProfile, identity: account?.identity }
  confirmIdentity(owner)
  owners.set(id, owner)
  return owner
}
type Queue = {
  key: string
  session: string
  folder: string
  design: string
  owner: Owner
  items: Message[]
  sending?: Message
  paused: boolean
  reason?: string
}

// Only the text is recoverable. A stored draft never authorizes an agent run.
export const codingQueues = new Map<string, Queue>()
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useCodingQueue(key: string) {
  return useSyncExternalStore(subscribe, () => codingQueues.get(key))
}
function commit(q: Queue, submitted?: string) {
  const prior = codingQueues.get(q.key)
  if (q.items.length || q.sending) codingQueues.set(q.key, q)
  else codingQueues.delete(q.key)
  if (prior?.items !== q.items || prior?.sending !== q.sending) {
    update((s) => {
      const c = chatContext(q.folder, q.key, q.design, s)?.c
      if (!c?.coding) return
      const recovered = (c.savedFollowUps ?? []).filter(
        (d) => d.id !== prior?.sending?.id && !prior?.items.some((item) => item.id === d.id),
      )
      const drafts = [...recovered, ...(q.sending ? [q.sending] : []), ...q.items]
      if (drafts.length) c.savedFollowUps = drafts
      else delete c.savedFollowUps
      if (submitted && c.draft.trim() === submitted) c.draft = ''
    })
  }
  listeners.forEach((fn) => fn())
  window.dispatchEvent(new Event('turn'))
}

export function queueCodingMessage(key: string, run: Review, text: string) {
  const { w, c, d } = current()
  if (c.id !== key || !c.coding || !text || c.draft.trim() !== text) return
  if (text.length > 8000 || text.includes('\0')) throw Error('Enter a prompt of up to 8,000 characters.')
  if ((codingQueues.get(key)?.items.length ?? 0) >= 24)
    throw Error('Finish or remove a queued message first.')
  // The account may have changed between launching and typing the first follow-up.
  const q = codingQueues.get(key) ?? {
    key,
    session: run.id,
    folder: w.id,
    design: d.id,
    owner: owners.get(run.id) ?? pinCodingAccount(run, knownProvider(run.agent)),
    paused: false,
    items: [],
  }
  if (q.session !== run.id) return
  commit({ ...q, items: [...q.items, { id: crypto.randomUUID(), text }] }, text)
}

export function pauseCodingQueue(key: string, reason?: string) {
  const q = codingQueues.get(key)
  if (q && !q.paused) commit({ ...q, paused: true, reason })
}
export function removeCodingMessage(key: string, id: string) {
  const q = codingQueues.get(key)
  if (q) commit({ ...q, items: q.items.filter((item) => item.id !== id) })
}
export function editCodingMessage(key: string, id: string, text: string) {
  const q = codingQueues.get(key)
  if (!q?.paused || !q.items.some((i) => i.id === id)) return 'Check the queue before editing.'
  text = text.trim()
  if (!text || text.length > 8000 || text.includes('\0')) return 'Enter a prompt of up to 8,000 characters.'
  commit({ ...q, items: q.items.map((item) => (item.id === id ? { id, text } : item)) })
}
export function moveCodingMessage(key: string, id: string, target: string) {
  const q = codingQueues.get(key)
  if (!q) return
  const items = [...q.items]
  const from = items.findIndex((i) => i.id === id)
  const to = items.findIndex((i) => i.id === target)
  if (from < 0 || to < 0) return
  items.splice(to, 0, ...items.splice(from, 1))
  commit({ ...q, items })
}

export const publishing = (run: Review) =>
  [run, ...(run.repositories ?? [])].some(
    (r) => !!r.pushed || r.phase === 'publishing' || r.phase === 'published',
  )

export async function advanceCodingQueue(
  key: string,
  run: Review,
  receive: (key: string, value: Review) => void,
  intent: 'automatic' | 'resume' | { send: string } = 'automatic',
) {
  const q = codingQueues.get(key)
  const resume = intent !== 'automatic'
  if (!q || !q.items.length || q.sending || (q.paused && !resume)) return
  const context = chatContext(q.folder, key, q.design)
  const c = context?.c
  const account = knownProvider(run.agent)
  const interrupted = [run, ...(run.repositories ?? [])].find(
    (r) => r.phase === 'stopped' || r.phase === 'failed',
  )
  let reason: string | undefined
  if (q.session !== run.id || !c?.coding || c.designId !== q.design || c.coding.branch !== run.branch)
    reason = 'Reopen the original coding session to continue.'
  else if (publishing(run)) reason = 'Publishing has started. Follow-ups are paused.'
  else if (!resume && interrupted)
    reason = 'The agent ' + interrupted.phase + '. Review the changes before resuming.'
  else if (
    !account?.available ||
    q.owner.agent !== run.agent ||
    q.owner.activeProfile !== account.activeProfile ||
    (q.owner.identity && q.owner.identity !== account.identity)
  )
    reason = 'Reconnect the original coding account to resume.'
  if (reason) return commit({ ...q, paused: true, reason })
  const ready = { ...q, paused: false, reason: undefined }
  if (run.phase === 'running' || run.repositories?.some((repo) => repo.phase === 'running')) {
    if (intent === 'resume') commit(ready)
    return
  }
  // An explicit send on a paused queue releases just that message.
  const single = typeof intent === 'object'
  const sending = single ? q.items.find((item) => item.id === intent.send) : q.items[0]
  if (!sending) return
  const items = q.items.filter((item) => item.id !== sending.id)
  commit({ ...ready, paused: single && q.paused, items, sending })
  let result: Review
  try {
    const chatScope =
      context && folderChatSearch(context.w, context.c, preferences()) ? q.folder : undefined
    result = await window.studio.implementationAction(key, q.session, 'follow-up', sending.text, chatScope)
    if (
      result.id !== q.session ||
      result.turns.length !== run.turns.length + 1 ||
      result.turns.at(-1)?.prompt !== sending.text
    )
      throw Error('Couldn’t confirm delivery. Check the conversation before retrying.')
  } catch (e) {
    const next = codingQueues.get(key)
    if (next?.sending === sending)
      commit({
        ...next,
        sending: undefined,
        items: [sending, ...next.items],
        paused: true,
        reason: cleanError(e),
      })
    return
  }
  const next = codingQueues.get(key)
  if (next?.sending !== sending) return
  commit({ ...next, sending: undefined })
  receive(key, result)
}
