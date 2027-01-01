import { systemFor } from './brand'
import { activateDesign, attachChat, blank as isBlank, startChat } from './model'
import type { Chat, Design, Project, State, Workspace } from './model'
import { artifact } from './templates'

// Pure operations on the library tree. The sidebar owns undo and confirmation.
type Make = () => Design
const blank: Make = () => artifact('free', 'Untitled')

const owner = (space: Workspace, chat: Chat) => chat.designId ?? space.active

/** A placeholder nobody has talked to yet. Anything with a conversation stays reachable. */
export function isEmptySlot(space: Workspace, design: Design) {
  return (
    isBlank(design) &&
    !space.chats.some((c) => !c.creating && c.messages.length > 0 && owner(space, c) === design.id)
  )
}

export function folderContents(space: Workspace) {
  const designs = space.data.designs.filter((d) => !isEmptySlot(space, d))
  const existing = new Set(space.data.designs.map((d) => d.id))
  const chats = new Map<string, Chat[]>()
  const loose: Chat[] = []
  const drafts: Chat[] = []
  for (const chat of space.chats) {
    let id = owner(space, chat)
    if (!existing.has(id)) id = chat.designs?.findLast((made) => existing.has(made)) ?? id
    if (chat.creating) drafts.push(chat)
    else if (existing.has(id)) {
      const group = chats.get(id)
      if (group) group.push(chat)
      else chats.set(id, [chat])
    }
    // Its design was deleted. Undo may bring that back, so never relink it here.
    else if (chat.messages.length || chat.draft.trim()) loose.push(chat)
  }
  return { designs, drafts: drafts.reverse(), chats, loose }
}

/** Repositories say where a folder lives. A lone Main folder is just the repository. */
export function folderLabel(project: Project, space: Workspace, projects: readonly Project[]) {
  if (!project.path && projects.filter((p) => !p.path).length < 2) return { name: space.name }
  if (project.workspaces.length === 1 && space.name === 'Main') return { name: project.name }
  return { name: space.name, parent: project.name }
}

export function findFolder(state: State, id: string) {
  for (const project of state.projects) {
    const space = project.workspaces.find((w) => w.id === id)
    if (space) return { project, space }
  }
}

function leave(space: Workspace, id: string, index: number, make: Make) {
  const { designs } = space.data
  if (!designs.length) designs.push(make())
  space.hidden = space.hidden?.filter((item) => item !== id)
  if (space.active !== id) return
  // Prefer a neighbor with an open tab over reopening one the user closed.
  const near = [...designs.slice(index), ...designs.slice(0, index).reverse()]
  const next = near.find((d) => !space.hidden?.includes(d.id) && !isBlank(d)) ?? near[0]
  activateDesign(space, next.id)
}

/** Chats stay behind so that undo restores the whole conversation. */
export function removeDesign(space: Workspace, id: string, make = blank) {
  const index = space.data.designs.findIndex((d) => d.id === id)
  if (index < 0) return
  space.data.designs.splice(index, 1)
  leave(space, id, index, make)
}

export function removeChat(space: Workspace, id: string) {
  if (!space.chats.some((c) => c.id === id)) return
  for (const [design, thread] of Object.entries(space.designThreads ?? {}))
    if (thread === id) delete space.designThreads![design]
  if (space.thread === id) {
    const next = space.chats.find((c) => c.id !== id && !c.creating && owner(space, c) === space.active)
    if (next) attachChat(space, next.id)
    else startChat(space)
  }
  space.chats = space.chats.filter((c) => c.id !== id)
}

/** At least one folder always remains, and Personal never loses its last one. */
export function canRemoveFolder(projects: readonly Project[], id: string) {
  const project = projects.find((p) => p.workspaces.some((w) => w.id === id))
  if (!project || project.workspaces.find((w) => w.id === id)?.unfiled) return false
  if (project.workspaces.filter((w) => !w.unfiled).length > 1) return true
  // Keep the primary local project, but allow a recovered copy to be removed.
  if (!project.path && project === projects.find((p) => !p.path)) return false
  return projects.some((p) => p !== project && p.workspaces.length > 0)
}

export function removeFolder(state: State, id: string, projects: readonly Project[]) {
  const found = findFolder(state, id)
  if (!found || !canRemoveFolder(projects, id)) return false
  const { project, space } = found
  const index = project.workspaces.indexOf(space)
  project.workspaces.splice(index, 1)
  if (state.current === id) {
    const sibling = project.workspaces[index] ?? project.workspaces[index - 1]
    const other = projects.find((p) => p.id !== project.id && p.workspaces.length)
    state.current = (sibling ?? other!.workspaces[0]).id
  }
  if (!project.workspaces.length) state.projects.splice(state.projects.indexOf(project), 1)
  return true
}

export function restoreFolder(state: State, before: Project, id: string, position: number) {
  if (findFolder(state, id)) return
  const index = before.workspaces.findIndex((w) => w.id === id)
  if (index < 0) return
  const space = before.workspaces[index]
  const target = state.projects.find((p) => p.id === before.id)
  if (target) {
    target.workspaces.splice(index, 0, space)
    return
  }
  // The folder picker can reopen the same checkout during the undo window.
  // Keep the prior project's private chats and settings without giving two
  // copies permission to replace one another's designs.
  const restored = { ...before, workspaces: [space] }
  if (
    before.path &&
    state.projects.some(
      (p) => p.path === before.path && (p.areaId ?? 'personal') === (before.areaId ?? 'personal'),
    )
  ) {
    restored.path = ''
    restored.storage = 'local'
    restored.name += ' (restored)'
    delete restored.areaId
    state.projects.push(restored)
    return 'local'
  }
  state.projects.splice(position, 0, restored)
}

export const assetRefs = (text: string) => Array.from(text.matchAll(/@asset\(([\w-]+)\)/g), (m) => m[1])

/** Move a design with everything that belongs to it: chats, images, media and versions. */
export function moveDesign(from: Workspace, to: Workspace, id: string, make = blank) {
  const index = from.data.designs.findIndex((d) => d.id === id)
  if (index < 0 || from.id === to.id || to.data.designs.some((d) => d.id === id)) return
  const [design] = from.data.designs.splice(index, 1)

  const mine = (c: Chat) => !c.creating && owner(from, c) === id
  const chats = from.chats.filter(mine)
  const versions = from.versions?.items.filter((v) => v.design === id) ?? []
  const media = from.media?.filter((j) => j.design === id) ?? []

  // Copy images, because other designs in the old folder may share them.
  const used = new Set(assetRefs(JSON.stringify([design, versions, media])))
  for (const file of Object.values(design.claude?.files ?? {})) if (file.asset) used.add(file.asset)
  for (const chat of chats)
    for (const a of chat.attachments ?? []) if (a.kind === 'image' && a.linked) used.add(a.id)
  const assets = from.data.assets.filter(
    (a) => used.has(a.id) && !to.data.assets.some((item) => item.id === a.id),
  )
  to.data.assets.push(...assets.map((a) => ({ ...a })))

  // The markup keeps its look. It must not start following another folder's system.
  const before = systemFor(design, from.data.brand)
  const after = systemFor(design, to.data.brand)
  if (JSON.stringify(before) !== JSON.stringify(after)) design.useSystem = false

  const slots = new Set(to.data.designs.filter((d) => isEmptySlot(to, d)).map((d) => d.id))
  to.chats = to.chats.filter(
    (c) => c.creating || !slots.has(owner(to, c)) || c.draft.trim() || c.attachments?.length,
  )
  to.data.designs = to.data.designs.filter((d) => !slots.has(d.id))
  to.data.designs.push(design)

  if (versions.length) {
    const parts = from.versions!.media
    const log = (to.versions ??= { items: [], media: {} })
    for (const v of versions)
      if (Array.isArray(v.html))
        for (const p of v.html) if (typeof p !== 'string') log.media[p.media] = parts[p.media]
    log.items = [...versions, ...log.items].sort((a, b) => b.time - a.time)
    from.versions!.items = from.versions!.items.filter((v) => v.design !== id)
  }
  if (media.length) {
    to.media = [...media, ...(to.media ?? [])]
    from.media = from.media!.filter((j) => j.design !== id)
  }
  if (from.activeVideo?.[id]) {
    to.activeVideo = { ...to.activeVideo, [id]: from.activeVideo[id] }
    delete from.activeVideo[id]
  }

  const thread = from.designThreads?.[id] ?? (mine(currentChat(from)) ? from.thread : undefined)
  const frames = new Set(design.frames.map((f) => f.id))
  for (const chat of chats) {
    chat.designId = id
    delete chat.designs
    delete chat.referenceDesign
    // A reference to another design's frame means nothing in the new folder.
    chat.attachments = chat.attachments?.filter((a) => a.kind !== 'frame' || frames.has(a.id))
  }
  from.chats = from.chats.filter((c) => !chats.includes(c))
  for (const chat of from.chats) if (chat.referenceDesign === id) delete chat.referenceDesign
  if (from.designThreads) delete from.designThreads[id]
  to.chats = [...chats, ...to.chats]

  const draft = from.chats.find((c) => c.id === from.thread)
  leave(from, id, index, make)
  if (draft?.creating) attachChat(from, draft.id)
  activateDesign(to, id, thread)
  return { design, assets }
}

function currentChat(space: Workspace) {
  return space.chats.find((c) => c.id === space.thread) ?? space.chats[0]
}
