import { clearSamples } from './examples'
import { syncSources } from './claude-design/sync'
import { devicesAllowed } from './device-metrics'
import { produce, type Immutable } from 'immer'
import { serializeState } from './media-storage'
import { useSyncExternalStore } from 'react'
import {
  activateDesign,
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
let lastFailure = ''
let projectWarning = ''
export const saveError = () => lastFailure || projectWarning
let pending: Promise<boolean> | undefined
let lastSaveAt = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined
const RAPID_SAVE_COALESCE_MS = 180

export function save(): Promise<boolean> {
  clearTimeout(saveTimer)
  saveTimer = undefined
  return (pending ??= write().then((ok) => {
    pending = undefined
    // A change can land just after the last write was checked.
    return ok && saved !== revision ? save() : ok
  }))
}
async function write() {
  try {
    while (saved !== revision) {
      const next = revision
      lastSaveAt = performance.now()
      const warning = await window.studio.save(serializeState(db))
      if (projectWarning !== (warning || '')) {
        projectWarning = warning || ''
        window.dispatchEvent(new CustomEvent('save-error', { detail: projectWarning }))
      }
      saved = next
    }
    if (lastFailure) {
      lastFailure = ''
      window.dispatchEvent(new CustomEvent('save-error', { detail: projectWarning }))
    }
    return true
  } catch (e) {
    lastFailure = 'Could not save changes. ' + cleanError(e)
    window.dispatchEvent(new CustomEvent('save-error', { detail: lastFailure }))
    return false
  }
}
function set(state: State, draft = false, composerOnly = false) {
  if (state === db) return
  editorSnapshot = composerOnly ? (editorSnapshot ?? db) : undefined
  db = state
  refresh()
  revision++
  clearTimeout(saveTimer)
  if (draft) {
    saveTimer = setTimeout(() => void save(), 800)
    return
  }
  // Persist single edits immediately on leading edge, but coalesce rapid burst
  // mutations (e.g. arrow-key nudge or continuous slider drags) so large
  // libraries never stall the UI thread with back-to-back JSON.stringify calls.
  const since = performance.now() - lastSaveAt
  if (!pending && since >= RAPID_SAVE_COALESCE_MS) void save()
  else saveTimer = setTimeout(() => void save(), Math.max(40, RAPID_SAVE_COALESCE_MS - since))
}
export function writeChatDraft(id: string, value: string) {
  const { c } = current()
  if (c.id !== id) return
  const next = produce(db, (s) => {
    current(s).c.draft = value
  })
  // Entering or leaving an empty draft can change start-screen visibility.
  set(next, true, !!value.trim() === !!c.draft.trim())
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
    if (saved !== revision) {
      event.preventDefault()
      if (!lastFailure)
        void save().then(() => {
          if (saved === revision) window.close()
        })
      else notice('Changes could not be saved. Check free disk space and save again.')
    }
  })
}
