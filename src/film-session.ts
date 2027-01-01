import { useSyncExternalStore } from 'react'
import { current, save, update } from './store'
import { keptDuration, editLabel } from './film-plan'
import { retimeLayers, retimePoint } from './film-timing'
import { validateEdit } from './validate-film'
import type { LocalMedia, MediaJob, VideoEditRequest } from './media-types'
import type { Workspace } from './model'

// A film edit renders into a new asset. The visible take is only switched
// once the asset exists, its source is still selected, and its layers fit.
const editing = new Map<string, { chat?: string; cancelled: boolean }>()
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function notify() {
  for (const fn of listeners) fn()
}
export function useFilmBusy(clip: string) {
  return useSyncExternalStore(subscribe, () => editing.has(clip))
}
export function stopFilmEdit(clip: string) {
  const work = editing.get(clip)
  if (work) work.cancelled = true
  return window.studio.stop(clip)
}
export function stopChatTurn(chat: string) {
  const clip = [...editing.entries()].find(([, edit]) => edit.chat === chat)?.[0]
  return clip ? stopFilmEdit(clip) : window.studio.stop(chat)
}
function source(w: Workspace, id: string) {
  return w.media?.find(
    (j) =>
      j.id === id &&
      j.design === w.active &&
      j.kind === 'video' &&
      j.stage === 'ready' &&
      w.activeVideo?.[j.design] === id,
  )
}

export async function renderFilmEdit(w: Workspace, plan: VideoEditRequest, chat?: string) {
  const job = source(w, plan.id)
  if (!job) throw Error('Select the original clip to edit it.')
  validateEdit(plan, job.duration)
  retimeLayers(job, plan.track ? undefined : plan.keep, keptDuration(plan, job.duration))
  const live = current()
  if (live.w.id !== w.id || live.d.id !== w.active || !source(live.w, plan.id))
    throw Error('The clip changed. Send the edit again on the current video.')
  if (editing.size) throw Error('A video edit is rendering. Wait for it to finish.')
  const work = { chat, cancelled: false }
  editing.set(plan.id, work)
  notify()
  try {
    if (!(await save())) throw Error('Save the current clip before editing.')
    if (work.cancelled) throw Error('Video edit stopped.')
    const result = await window.studio.renderVideoEdit(plan)
    if (work.cancelled) throw Error('Video edit stopped.')
    if (
      !result ||
      result.kind !== 'video' ||
      !result.id ||
      result.id === job.id ||
      result.duration <= 0 ||
      !Number.isFinite(result.duration) ||
      Math.abs(result.duration - keptDuration(plan, job.duration)) > 0.3
    )
      throw Error('The rendered file could not be verified. Your source is unchanged.')
    return result
  } finally {
    editing.delete(plan.id)
    notify()
  }
}

export function addFilmTake(
  w: Workspace,
  plan: VideoEditRequest,
  file: LocalMedia,
  origin?: MediaJob['origin'],
) {
  const job = source(w, plan.id)
  if (!job || w.media?.some((other) => other.id === file.id))
    throw Error('The original clip is no longer selected.')
  const previous = job.local?.name ?? job.motion?.name ?? file.name
  const name =
    previous.replace(/(?: · (?:Trim|Cut|Recolor|Cut and recolor|Mute audio|Hide video))?(?:\.mp4)?$/i, '') +
    ' · ' +
    editLabel(plan) +
    '.mp4'
  const take: MediaJob = {
    id: file.id,
    stage: 'ready',
    kind: 'video',
    frame: job.frame,
    design: job.design,
    duration: file.duration,
    created: Date.now(),
    local: { name, size: file.size, converted: true },
    prompt: name,
    filmEdit: plan,
    parent: job.id,
    origin,
    ...retimeLayers(job, plan.track ? undefined : plan.keep, file.duration),
  }
  ;(w.media ??= []).unshift(take)
  ;(w.activeVideo ??= {})[job.design] = file.id
}

export async function cutFilm(plan: VideoEditRequest) {
  const { w } = current()
  const file = await renderFilmEdit(w, plan)
  update((state) => {
    const live = current(state)
    if (live.w.id !== w.id || live.d.id !== w.active) throw Error('The active video changed.')
    addFilmTake(live.w, plan, file)
  })
}

export function resumeAt(job: MediaJob, previous?: number) {
  if (!job.filmEdit || previous === undefined) return 0
  return Math.min(
    retimePoint(previous, job.filmEdit.track ? undefined : job.filmEdit.keep),
    Math.max(0, job.duration - 0.04),
  )
}
