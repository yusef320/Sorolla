import { castDraft, original, current as snapshot, type Immutable } from 'immer'
import { useSyncExternalStore } from 'react'
import { running, hasBacklog } from './dispatch'
import { canRemoveFolder, findFolder, moveDesign, removeChat, removeDesign, removeFolder } from './library'
import { activateChat, activateDesign } from './model'
import type { Asset, Design, Project, State, Workspace } from './model'
import { isPlaceholder } from './start'
import { current, editFolder, moveHistory, notice, readWorkspace, update } from './store'

// One deletion can be taken back from the sidebar for a short while.
type Offer = { text: string; undo: () => void }
let offer: Offer | undefined
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
export function dismissOffer() {
  clearTimeout(timer)
  offer = undefined
  listeners.forEach((fn) => fn())
}
function propose(text: string, undo: () => void) {
  clearTimeout(timer)
  offer = { text, undo }
  timer = setTimeout(dismissOffer, 12000)
  listeners.forEach((fn) => fn())
  if (!listeners.size) notice(text + '. Open the sidebar to undo.')
}
export function useOffer() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    () => offer,
  )
}

const folderOf = (state: State, id: string) => findFolder(state, id)?.space
const active = (stage: string) => stage === 'queued' || stage === 'generating'
function busy(space: Immutable<Workspace>, design?: string) {
  const own = (id?: string) => !design || (id ?? space.active) === design
  if (
    space.chats.some(
      (c) =>
        (running.has(c.id) ||
          hasBacklog(c.id) ||
          c.coding?.phase === 'running' ||
          c.coding?.phase === 'publishing') &&
        own(c.designId),
    )
  )
    notice('Finish or clear pending messages first.')
  else if (space.media?.some((j) => active(j.stage) && own(j.design)))
    notice('Wait for the media in progress to finish first.')
  else return false
  return true
}

export function openDesign(folder: string, design: string, thread?: string) {
  update((s) => {
    const space = folderOf(s, folder)
    if (!space) return
    s.current = folder
    activateDesign(space, design, thread)
  })
}

export function deleteDesign(folder: string, id: string) {
  const space = readWorkspace(folder)
  const design = space?.data.designs.find((d) => d.id === id)
  if (!space || !design || busy(space, id)) return
  const index = space.data.designs.indexOf(design)
  const open = current().w.id === folder && space.active === id
  editFolder(folder, (w) => removeDesign(w, id))
  // The store dates every new design. A stand-in must stay untouched.
  const rest = readWorkspace(folder)!.data.designs
  const standIn = rest.length === 1 && !space.data.designs.includes(rest[0]) ? rest[0].id : ''
  if (standIn)
    update((s) => {
      delete folderOf(s, folder)!.data.designs[0].updatedAt
    })
  propose('Deleted “' + design.name + '”', () => {
    const now = readWorkspace(folder)
    if (!now) return
    if (!now.data.designs.some((d) => d.id === id)) {
      editFolder(folder, (w) => {
        w.data.designs = w.data.designs.filter((d) => d.id !== standIn || !isPlaceholder(d))
        w.data.designs.splice(index, 0, castDraft(design))
      })
      update((s) => {
        const back = folderOf(s, folder)!.data.designs.find((d) => d.id === id)!
        back.updatedAt = design.updatedAt
      })
    }
    if (open) openDesign(folder, id)
    else
      update((s) => {
        const w = folderOf(s, folder)!
        if (!w.data.designs.some((d) => d.id === w.active)) activateDesign(w, id)
        else if (space.hidden?.includes(id) && w.active !== id) w.hidden = [...(w.hidden ?? []), id]
      })
  })
}

export function deleteChat(folder: string, id: string) {
  const space = readWorkspace(folder)
  const index = space?.chats.findIndex((c) => c.id === id) ?? -1
  if (!space || index < 0) return
  const chat = space.chats[index]
  if (
    running.has(id) ||
    hasBacklog(id) ||
    chat.coding?.phase === 'running' ||
    chat.coding?.phase === 'publishing'
  )
    return notice('Finish or clear pending messages first.')
  update((s) => removeChat(folderOf(s, folder)!, id))
  const label = chat.name === 'New chat' ? 'Deleted chat' : 'Deleted “' + chat.name + '”'
  propose(label, () =>
    update((s) => {
      const w = folderOf(s, folder)
      if (!w || w.chats.some((c) => c.id === id)) return
      w.chats.splice(index, 0, castDraft(chat))
      if (space.thread === id && w.active === space.active) activateChat(w, id)
    }),
  )
}

export function deleteFolder(folder: string) {
  const space = readWorkspace(folder)
  if (!space || busy(space)) return
  let project: Project | undefined
  let position = 0
  update((s) => {
    const found = findFolder(s, folder)
    if (!found) return
    const copy = original(found.project)!
    position = s.projects.indexOf(found.project)
    if (removeFolder(s, folder, s.projects)) project = copy
  })
  if (!project) return
  const { workspaces, ...details } = project
  const index = workspaces.findIndex((w) => w.id === folder)
  propose('Deleted “' + space.name + '”', () =>
    update((s) => {
      if (findFolder(s, folder)) return
      let target = s.projects.find((p) => p.id === details.id)
      if (!target) {
        s.projects.splice(position, 0, { ...details, workspaces: [] })
        target = s.projects[position]
      }
      target.workspaces.splice(index, 0, castDraft(space) as Workspace)
    }),
  )
}

export function canDeleteFolder(state: State, id: string) {
  return canRemoveFolder(state.projects, id)
}

export function transferDesign(from: string, to: string, id: string) {
  const space = readWorkspace(from)
  if (!space || from === to || busy(space, id)) return
  let name = ''
  let moved: { design: Design; assets: Asset[] } | undefined
  update((s) => {
    const target = findFolder(s, to)
    const source = folderOf(s, from)
    if (!target || !source) return
    const result = moveDesign(source, target.space, id)
    if (!result) return
    s.current = to
    name = target.space.name
    moved = { design: snapshot(result.design), assets: result.assets }
  })
  if (!moved) return
  moveHistory(from, moved.design.id)
  requestAnimationFrame(() => notice('Moved to ' + name))
}

export function rename(folder: string, kind: 'folder' | 'design' | 'chat', id: string, value: string) {
  const name = value.trim()
  if (!name) return
  if (kind === 'design')
    return editFolder(folder, (w) => {
      const design = w.data.designs.find((d) => d.id === id)
      if (design) design.name = name
    })
  update((s) => {
    const space = folderOf(s, folder)
    if (!space) return
    if (kind === 'folder') space.name = name
    const chat = kind === 'chat' && space.chats.find((c) => c.id === id)
    if (chat) Object.assign(chat, { name, renamed: true })
  })
}
