import { clearSamples } from './examples'
import { syncSources } from './claude-design/sync'
import { devicesAllowed } from './device-metrics'
import { produce, type Immutable } from 'immer'
import { serializeState } from './media-storage'
import { useSyncExternalStore } from 'react'
import {
  activateDesign,
  blank,
  migrate,
  initial,
  replacePlaceholder,
  dropStartChats,
  type State,
  type Workspace,
  type Design,
  type Board,
} from './model'
import {
  ensureAssets,
  namedVersion,
  previewVersion,
  recordChanges,
  restoredFrame,
  versionsFor,
  type Version,
} from './versions'
import { applyStep, forget, nextStep, overlaps, type Step } from './undo'
let db: State
// Typing in the composer must update the transcript and autosave immediately
// without asking the entire canvas to reconcile on every character.
let editorSnapshot: State | undefined
export function useEditorDB() {
  const state = useSyncExternalStore(subscribeStudio, () => editorSnapshot ?? db)
  return state
}
const subs = new Set<() => void>()
const past = new Map<string, Step[]>(),
  future = new Map<string, Step[]>()
function remember(stack: typeof past, id: string, step: Step) {
  stack.set(id, [...(stack.get(id) ?? []).slice(-49), step])
}
const refresh = () => subs.forEach((fn) => fn())
export function subscribeStudio(fn: () => void) {
  subs.add(fn)
  return () => {
    subs.delete(fn)
  }
}
export function useDB() {
  const state = useSyncExternalStore(subscribeStudio, () => db)
  return state
}
export function readWorkspace(id: string): Immutable<Workspace> | undefined {
  for (const project of db.projects) {
    const workspace = project.workspaces.find((item) => item.id === id)
    if (workspace) return workspace
  }
}
// Resolve a queued turn without switching the visible workspace or chat.
export function chatContext(folder: string, chat: string, design: string, state = db) {
  const project = state.projects.find((p) => p.workspaces.some((w) => w.id === folder))
  const space = project?.workspaces.find((w) => w.id === folder)
  const c = space?.chats.find((c) => c.id === chat)
  const d = space?.data.designs.find((d) => d.id === design)
  if (!project || !space || !c || !d) return
  const w = { ...space, active: design, thread: chat }
  return { project, w, d, c }
}
export function current(state = db) {
  const project = state.projects.find((p) => p.workspaces.some((w) => w.id === state.current))!
  const w = project.workspaces.find((w) => w.id === state.current)!
  const d = w.data.designs.find((d) => d.id === w.active) ?? w.data.designs[0]
  const c = w.chats.find((c) => c.id === w.thread)!
  return { project, w, d, c }
}
export function cleanError(e: unknown) {
  const message = String(e).replace(
    /^(?:Error: Error invoking remote method '[^']+': )?(?:[A-Z]\w*)?Error: /,
    '',
  )
  if (/safeStorage\.decryptString|decryption is not available/i.test(message))
    return 'Sorolla can’t read a saved key. Unlock Keychain or save the key again in Settings.'
  return message
}
export const notice = (message: string) =>
  window.dispatchEvent(new CustomEvent('notice', { detail: message }))
export const fail = (e: unknown) => notice(cleanError(e))
let revision = 0,
  saved = 0
export const hasUnsavedChanges = () => saved !== revision
let lastFailure = ''
let projectWarning = ''
export const saveError = () => lastFailure || projectWarning
let pending: Promise<boolean> | undefined
let lastSaveAt = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined
let libraryLength = 0
let editScheduled = false
const RAPID_SAVE_COALESCE_MS = 180

export function save(): Promise<boolean> {
  return flush(false)
}

function flush(projectChanged: boolean): Promise<boolean> {
  clearTimeout(saveTimer)
  saveTimer = undefined
  editScheduled = false
  // Ordinary edits share one in-flight write. Submit a linked project switch
  // to the desktop FIFO now so subsequent file reads wait for the new path.
  if (pending && !projectChanged) return pending
  if (saved === revision) return Promise.resolve(true)
  const next = revision
  const request: Promise<boolean> = write().then(
    (warning) => complete(warning || '', ''),
    (error) => complete(projectWarning, 'Could not save changes. ' + cleanError(error)),
  )
  pending = request
  return request

  function complete(warning: string, failure: string): boolean | Promise<boolean> {
    if (pending !== request) return pending ?? saved === revision
    pending = undefined
    if (!failure) saved = next
    // Even when this write failed, a newer snapshot is still owed. Never
    // automatically retry the same revision or leave a close waiting on it.
    if (next !== revision) return save()
    if (failure !== lastFailure || warning !== projectWarning) {
      lastFailure = failure
      projectWarning = warning
      window.dispatchEvent(new CustomEvent('save-error', { detail: saveError() }))
    }
    return !failure
  }
}
async function write() {
  lastSaveAt = performance.now()
  const data = serializeState(db)
  libraryLength = data.length
  return window.studio.save(data)
}
function activePath(state: State) {
  return state.projects.find((p) => p.workspaces.some((w) => w.id === state.current))?.path
}
function set(state: State, draft = false, composerOnly = false) {
  if (state === db) return
  const projectChanged = (!draft || state.current !== db.current) && activePath(state) !== activePath(db)
  editorSnapshot = composerOnly ? (editorSnapshot ?? db) : undefined
  db = state
  revision++
  if (projectChanged) void flush(true)
  refresh()
  // Typing after an edit must not postpone that edit's scheduled save.
  if (pending || editScheduled) return
  clearTimeout(saveTimer)
  if (draft) {
    saveTimer = setTimeout(() => void save(), 800)
    return
  }
  // Leave the input task and a frame for painting before serializing a
  // large library. Explicit saves and beforeunload always flush immediately.
  const since = performance.now() - lastSaveAt
  const delay =
    since < RAPID_SAVE_COALESCE_MS
      ? Math.max(40, RAPID_SAVE_COALESCE_MS - since)
      : libraryLength >= 1024 * 1024
        ? 24
        : 0
  if (!delay) void save()
  else {
    editScheduled = true
    saveTimer = setTimeout(() => void save(), delay)
  }
}
export function writeChatDraft(id: string, value: string) {
  const { c, d } = current()
  if (c.id !== id) return
  const next = produce(db, (s) => {
    current(s).c.draft = value
  })
  // Only the start screen, unattached chats and coding queue recovery use
  // draft presence outside the composer. Isolate the first keystroke too.
  const affectsEditor = c.coding || blank(d) || c.designId !== d.id
  set(next, true, !affectsEditor || !!value.trim() === !!c.draft.trim())
}
export function update(fn: (state: State) => void, draft = false) {
  set(
    produce(db, (state) => {
      fn(state)
    }),
    draft,
  )
}
export function saveVersion(frame: Board, name: string) {
  const { w, d } = current()
  if (!d.frames.includes(frame)) throw Error('The frame changed. Reopen version history.')
  const log = namedVersion(w, d.id, frame, name)
  update((s) => {
    current(s).w.versions = log
  })
  return log.items[0].id
}
export function restoreVersion(frame: Board, version: Version, elementId?: string) {
  const { w, d } = current()
  const saved = versionsFor(w, d.id, frame.id).find((v) => v.id === version.id)
  if (!saved || !d.frames.includes(frame)) throw Error('The frame changed. Reopen version history.')
  const replacement = restoredFrame(frame, previewVersion(w, saved), elementId)
  ensureAssets(w.data, replacement)
  edit((design) => {
    const target = design.frames.find((f) => f.id === frame.id)!
    Object.assign(target, replacement)
    if (!devicesAllowed(design.kind)) delete target.device
  }, 'restore')
}
export function edit(fn: (d: Design, w: Workspace) => void, source: 'edit' | 'restore' = 'edit') {
  editFolder(
    current().w.id,
    (w) => fn(w.data.designs.find((d) => d.id === w.active) ?? w.data.designs[0], w),
    source,
  )
}

export function removeSketches(frame?: string, last = false) {
  edit((d) => {
    for (const b of d.frames) {
      if (!b.sketches || (frame && frame !== b.id)) continue
      if (last && b.sketches.length > 1) b.sketches.pop()
      else delete b.sketches
    }
  })
}

const sourceStore = {
  read: readWorkspace as (id: string) => Workspace | undefined,
  write: (id: string, fn: (w: Workspace) => void) =>
    update((state) => {
      const w = state.projects.flatMap((p) => p.workspaces).find((w) => w.id === id)
      if (w) fn(w)
    }),
  notice: (message: string) => requestAnimationFrame(() => notice(message)),
}

// A reply may arrive while another folder is in front. Keep its writes,
// undo stack and version history together in the originating folder.
export function editFolder(
  id: string,
  fn: (w: Workspace) => void,
  source: 'edit' | 'restore' | 'apply' = 'edit',
) {
  const folder = (s: State) => s.projects.flatMap((p) => p.workspaces).find((w) => w.id === id)
  const w = folder(db)
  if (!w) return
  const after = produce(db, (state) => {
    const space = folder(state)!
    fn(space)
    if (space.data.designs.length > 1) replacePlaceholder(space)
  })
  if (after === db) return
  const next = folder(after)!
  if (next.data === w.data) {
    set(after)
    return
  }
  const changedIds = new Set<string>()
  const prevDesigns = new Set(w.data.designs)
  for (const d of next.data.designs) if (!prevDesigns.has(d)) changedIds.add(d.id)
  const versions = recordChanges(w, next.data, source)
  // A Claude Design artboard keeps its source and its still in the same step.
  const sync = syncSources(w, next, sourceStore)
  const now = Date.now()
  set(
    !changedIds.size
      ? after
      : produce(after, (state) => {
          const space = folder(state)!
          if (versions) space.versions = versions.log
          sync?.apply(space)
          for (const d of space.data.designs) if (changedIds.has(d.id)) d.updatedAt = now
        }),
  )
  if (source !== 'restore' && [...changedIds].some((id) => !w.data.designs.some((old) => old.id === id)))
    void window.studio.support?.designAdded?.().catch(() => {})
  const step = { before: w.data, after: folder(db)!.data, from: w.active, to: next.active }
  remember(past, id, step)
  // Redo survives edits elsewhere, but not a new edit to the same design.
  future.set(
    id,
    (future.get(id) ?? []).filter((old) => !overlaps(old, step)),
  )
  void sync?.settle().catch(fail)
  if (versions?.omitted && current().w.id === id)
    notice('A large frame could not be kept in version history. Undo is still available.')
}
export function history(redo = false) {
  const { w } = current()
  const stack = (redo ? future : past).get(w.id) ?? []
  const index = nextStep(stack, w.data, w.active, redo)
  if (index < 0) return
  const [step] = stack.splice(index, 1)
  const data = applyStep(step, w.data, w.active, redo)
  const active = redo ? step.to : step.from
  const versions = recordChanges(w, data, redo ? 'redo' : 'undo')
  remember(redo ? past : future, w.id, step)
  update((state) => {
    const cur = current(state).w
    if (versions) cur.versions = versions.log
    // Folder settings stay independent of canvas history, including moves.
    cur.data = { ...data, brand: cur.data.brand }
    // Only switch if the current design disappeared or this step brings
    // the previously active design back. Ordinary edits preserve navigation.
    const returning = !w.data.designs.some((d) => d.id === active)
    if (returning || !data.designs.some((d) => d.id === cur.active))
      activateDesign(cur, data.designs.find((d) => d.id === active)?.id ?? data.designs[0].id)
    dropStartChats(cur, w.data.designs)
  })
  void syncSources(w, { ...w, data }, sourceStore, { follow: false })
    ?.settle()
    .catch(fail)
}
// A design that changes folders leaves its undo steps behind, so a later undo
// cannot bring a second copy back. Steps in its new folder never mention it.
export function moveHistory(from: string, design: string) {
  for (const stacks of [past, future])
    stacks.set(
      from,
      (stacks.get(from) ?? []).flatMap((step) => forget(step, design) ?? []),
    )
}
export async function boot() {
  const raw = await window.studio.load()
  libraryLength = raw?.length ?? 0
  editorSnapshot = undefined
  db = raw ? JSON.parse(raw) : initial()
  if (db.version !== 1 || !current().d || !current().c)
    throw Error('Unreadable studio data. The original was preserved.')
  let changed = !raw || migrate(db)
  if (db.samplesRemoved === undefined) {
    // Work on a copy, so a surprise in an old library leaves it as it was.
    const next = structuredClone(db)
    try {
      clearSamples(next)
      db = next
      changed = true
    } catch (e) {
      console.error('Kept the bundled samples.', e)
    }
  }
  if (changed) {
    revision++
    await save()
  }
  window.addEventListener('beforeunload', (event) => {
    if (hasUnsavedChanges()) {
      event.preventDefault()
      if (pending || !lastFailure)
        void save().then(() => {
          if (saved === revision) window.close()
        })
      else notice('Changes could not be saved. Check free disk space and save again.')
    }
  })
}
