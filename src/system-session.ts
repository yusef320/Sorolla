import { useState, useLayoutEffect, useSyncExternalStore, type SetStateAction } from 'react'
import type { Brand, Project, Workspace, SystemEditor, SystemConversation } from './model'
import type { ActivityEvent, TurnRoute } from './provider-options'
import type { SystemFiles } from './system-files'
import { update } from './store'

type Scope = { w: Workspace; design?: string }
type Report = NonNullable<Awaited<ReturnType<typeof window.studio.extract>>>
export type Extra = { id: string; name: string } & (
  | { kind: 'image'; data: string; palette: string[]; path: string; value: string }
  | { kind: 'svg'; text: string; path: string; value: string }
  | { kind: 'text'; text: string }
  | { kind: 'code'; report: Report }
  | { kind: 'folder'; scope: Scope; summary: string; brand: Brand; frames: number }
)
export type Draft = { files: SystemFiles; name: string }

export type Turn = SystemConversation['turns'][number] & {
  before?: Draft
  after?: Draft
  events?: ActivityEvent[]
}
type Message = { id: string; text: string }
export type FollowUp = Message & {
  via: { route: TurnRoute; key: string; identity?: string }
  imageProfile: string
}
type Outbox = { items: FollowUp[]; paused?: string; priority?: string; recovered: Message[] }
type Thread = { turns: Turn[]; brief: string; extras: Extra[]; outbox: Outbox; retryExtras?: Extra[] }
type Editor = Thread & {
  draft: Draft
  follow: boolean
  past: Draft[]
  future: Draft[]
  threads: Thread[]
  route: TurnRoute
  request?: { id: string; started: number; extras: Extra[]; samples?: Extra[]; stopping?: boolean }
  painting: boolean
  saveRequest: string
}
type Owner = { id: string; project: boolean; saved?: SystemEditor }
type Initial = {
  original?: Brand
  draft: Draft
  follow: boolean
  route: TurnRoute
  extras: Extra[]
  brief: string
}

// A linked project shares its system across inheriting folders. Local folders
// and explicit overrides have independent files and conversations.
export function usesProjectSystem(project: Project, folder: Workspace) {
  return !!project.path && (folder.projectSystem ?? (!folder.systemEditor && !folder.data.brand))
}

// The local snapshot owns its live editor. Once the snapshot is replaced or
// removed, its undo stack, pending file attachments and activity can be collected.
const editors = new WeakMap<SystemEditor, ReturnType<typeof createSession>>()
export function systemWorking(snapshot?: SystemEditor) {
  return !!(snapshot && editors.get(snapshot)?.state.request)
}
function history({ turns, brief, outbox }: Thread): SystemConversation {
  // Avoid copying binary assets, repository scans and undo snapshots into every turn.
  const savedFollowUps = [...outbox.recovered, ...outbox.items].map(({ id, text }) => ({ id, text }))
  return {
    brief,
    turns: turns.map(({ before, after, events, ...message }) => message),
    ...(savedFollowUps.length && { savedFollowUps }),
  }
}
// Reloaded text has no live authorization to use an account or modify a system.
export function systemOutbox(saved?: SystemConversation): Outbox {
  const drafts = saved?.savedFollowUps
  return {
    items: [],
    recovered: Array.isArray(drafts)
      ? drafts.filter((d) => typeof d?.id === 'string' && typeof d.text === 'string')
      : [],
  }
}
function createSession(owner: Owner | undefined, initial: Initial) {
  const saved = owner?.saved
  const turns: Turn[] = [...(saved?.turns ?? [])]
  const last = turns.at(-1)
  // After a restart a pending request can be retried, never silently replayed.
  if (last?.role === 'user')
    turns.push({
      id: last.id + '-interrupted',
      role: 'assistant',
      problem: true,
      text: 'The reply was interrupted. Check any attachments before retrying.',
    })
  const state: Editor = {
    ...initial,
    draft: saved?.draft ?? initial.draft,
    follow: saved?.draft?.follow ?? initial.follow,
    route: saved?.route ?? initial.route,
    brief: saved?.brief ?? initial.brief,
    turns,
    outbox: systemOutbox(saved),
    threads: saved?.threads.map((t) => ({ ...t, extras: [], outbox: systemOutbox(t) })) ?? [],
    past: [],
    future: [],
    painting: false,
    saveRequest: '',
  }
  const listeners = new Set<() => void>()
  let revision = 0
  let scheduled = false
  let typing = false
  let savedSystem = false
  function persist() {
    scheduled = false
    if (!owner) return
    const dirty = !savedSystem && (state.draft !== initial.draft || state.follow !== initial.follow)
    const snapshot: SystemEditor = {
      ...history(state),
      threads: state.threads.map(history),
      route: state.route,
      draft: dirty ? { ...state.draft, follow: state.follow } : undefined,
    }
    if (!savedSystem) editors.set(snapshot, session)
    update(
      (db) => {
        const target = owner.project
          ? db.projects.find((p) => p.id === owner.id)
          : db.projects.flatMap((p) => p.workspaces).find((w) => w.id === owner.id)
        if (target) target.systemEditor = snapshot
      },
      typing &&
        !!state.brief &&
        !state.request &&
        !state.outbox.items.length &&
        !state.outbox.recovered.length,
    )
  }
  function change(briefOnly = false) {
    revision++
    // Removing the final message is a queue change even if another draft is open.
    typing = briefOnly && (!scheduled || typing)
    if (owner && !scheduled) {
      scheduled = true
      queueMicrotask(persist)
    }
    listeners.forEach((fn) => fn())
  }
  function field<K extends keyof Editor>(name: K): [Editor[K], (next: SetStateAction<Editor[K]>) => void] {
    return [
      state[name],
      (next) => {
        const value = typeof next === 'function' ? next(state[name]) : next
        if (value === state[name]) return
        state[name] = value
        change(name === 'brief')
      },
    ]
  }
  const session = {
    field,
    state,
    initial,
    live: { current: state.draft },
    pending: { current: '' },
    imageTask: { current: '' },
    attached: false,
    saved() {
      savedSystem = true
      change()
    },
    revision: () => revision,
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
  }
  return session
}
export function useSystemSession(owner: Owner | undefined, initialize: () => Initial) {
  const [session] = useState(
    () => (owner?.saved && editors.get(owner.saved)) ?? createSession(owner, initialize()),
  )
  useSyncExternalStore(session.subscribe, session.revision)
  useLayoutEffect(() => {
    session.attached = true
    return () => {
      session.attached = false
    }
  }, [session])
  return session
}
export type SystemSession = ReturnType<typeof useSystemSession>
