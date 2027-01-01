import type { Immutable } from 'immer'
import { cleanError, current, edit, notice, readWorkspace, save, subscribeStudio, update } from './store'
import { getElement, normalize, parse, renderHTML } from './html'
import { isLocked } from './layers'
import { addLayer } from './Canvas'
import { codexProfile } from './provider-status'
import {
  changedImageAccount,
  mediaTitles,
  type MediaJob,
  type MediaRequest,
  type MediaSuggestion,
  type MotionSource,
} from './media-types'
import type { State, Asset, Design } from './model'

// Only jobs approved in this process can run. Pending work from a previous
// session is restored for review, never resubmitted (especially after a crash).
type Pending = { workspace: string; id: string } & (
  { route: 'motion' } | { route: 'provider'; request: MediaRequest; profile?: string }
)
const queue: Pending[] = []
let working = false
const find = (state: State, id: string) =>
  state.projects.flatMap((p) => p.workspaces).find((w) => w.id === id)
function change(workspace: string, id: string, fn: (job: MediaJob) => void) {
  update((s) => {
    const job = find(s, workspace)?.media?.find((j) => j.id === id)
    if (job) fn(job)
  })
}
export function recoverMedia() {
  const orphaned: { workspace: string; id: string }[] = []
  update((state) => {
    for (const p of state.projects)
      for (const w of p.workspaces)
        for (const job of w.media ?? []) {
          if (job.stage === 'generating' || job.stage === 'queued') {
            job.stage = 'interrupted'
            orphaned.push({ workspace: w.id, id: job.id })
          }
        }
  })
  for (const { workspace, id } of orphaned)
    void window.studio
      .readMedia(id)
      .then(() => {
        change(workspace, id, (job) => {
          if (job.stage === 'interrupted') job.stage = 'ready'
        })
      })
      .catch(() => {})
  window.studio.onMediaTicket?.((id, remote) => {
    update((s) => {
      for (const p of s.projects)
        for (const w of p.workspaces) {
          const job = w.media?.find((j) => j.id === id)
          if (
            job &&
            (job.kind === 'video' || (job.kind === 'image' && job.imageModel === 'elevenlabs')) &&
            !job.motion &&
            !job.local &&
            !job.remoteId
          )
            job.remoteId = remote
        }
    })
  })
}
export function scheduleMedia(workspace: string, id: string) {
  // Dispatch and the Motion editor can only schedule local renders.
  queue.push({ workspace, id, route: 'motion' })
  void run()
}

function scheduleApproved(workspace: string, job: MediaJob, profile = codexProfile()) {
  if (job.motion !== undefined) return scheduleMedia(workspace, job.id)
  // Only an explicit submission or a remote ticket can supply a provider
  // request. Never infer permission from a missing scene in the saved state.
  const { id, prompt, kind, duration, voice, aspectRatio, resolution, reference, remoteId } = job
  queue.push({
    workspace,
    id,
    route: 'provider',
    // Keep approval in memory. Persisted jobs never authorize a new request.
    profile: kind === 'image' && (job.imageModel ?? 'codex') === 'codex' ? profile : undefined,
    request: {
      prompt,
      kind,
      duration,
      voice,
      aspectRatio,
      resolution,
      reference,
      resume: remoteId,
      imageModel: job.imageModel,
    },
  })
  void run()
}

function localScene(frame: string, motion: Immutable<MotionSource>, assets: readonly Asset[]) {
  const { name, w, h, html } = motion
  const source = renderHTML({ id: frame, name, x: 0, y: 0, w, h, html, pins: [] }, [...assets], false)
  return { name, w, h, html: source, score: motion.score }
}

function advance({ workspace, id }: Pending, stage: 'generating' | 'ready' | 'failed', error?: string) {
  let committed = false
  change(workspace, id, (job) => {
    if (job.stage !== (stage === 'generating' ? 'queued' : 'generating')) return
    job.stage = stage
    if (error) job.error = error
    else delete job.error
    committed = true
  })
  return committed
}
async function run() {
  if (working) return
  working = true
  try {
    while (queue.length) {
      const task = queue.shift()!
      const { id, workspace } = task
      if (!advance(task, 'generating')) continue
      const visibleImage = () =>
        task.route === 'provider' &&
        task.request.kind === 'image' &&
        current().w.media?.some((job) => job.id === id && job.origin?.chat === current().c.id)
      try {
        if (!(await save())) throw Error('Save your workspace before generating media.')
        // The user may have stopped, retried or removed the job during save.
        const folder = readWorkspace(workspace)
        const job = folder?.media?.find((item) => item.id === id)
        if (!folder || job?.stage !== 'generating') continue
        if (task.route === 'motion') {
          if (job.kind !== 'video' || !job.motion?.html?.trim())
            throw Error('The local scene is missing. Reopen the design and render it again.')
          const scene = localScene(job.frame, job.motion, folder.data.assets)
          await window.studio.renderMotion(id, scene, job.duration)
        } else {
          const { request } = task
          if (
            job.motion !== undefined ||
            job.local ||
            job.remoteId !== request.resume ||
            job.kind !== request.kind ||
            job.imageModel !== request.imageModel ||
            job.prompt !== request.prompt ||
            job.duration !== request.duration ||
            job.voice !== request.voice ||
            job.aspectRatio !== request.aspectRatio ||
            job.resolution !== request.resolution ||
            job.reference !== request.reference
          )
            throw Error('This request changed. Review it before generating media.')
          if (task.profile !== undefined && task.profile !== codexProfile())
            throw Error(changedImageAccount)
          await window.studio.generateMedia(id, request, task.profile)
        }
        if (!advance(task, 'ready')) continue
        if (!visibleImage() && current().w.id === workspace && !document.querySelector('.mq-panel'))
          notice(task.route === 'motion' ? 'Video ready' : 'Media ready · Open the media queue')
      } catch (e) {
        if (!advance(task, 'failed', cleanError(e))) continue
        if (!visibleImage() && current().w.id === workspace && !document.querySelector('.mq-panel'))
          notice('Check the media queue for details.')
      }
    }
  } finally {
    working = false
  }
}
// A generated image is a usable asset before it is placed on any layer.
// Also covers earlier chats whose jobs predate the asset link.
export async function chatImageAssets(workspace: string, chat: string, after: number) {
  const folder = readWorkspace(workspace)
  if (!folder) return []
  const seen = new Set<number>()
  const linked: Asset[] = []
  for (const job of folder.media ?? []) {
    if (
      job.kind !== 'image' ||
      job.origin?.chat !== chat ||
      job.origin.message < after ||
      seen.has(job.origin.message)
    )
      continue
    seen.add(job.origin.message)
    if (job.stage !== 'ready' || linked.length >= 12) continue
    const id = 'media-' + job.id
    const existing = folder.data.assets.find((a) => a.id === id)
    if (existing) {
      if (existing.generated === job.id) linked.push(existing)
      continue
    }
    const data = await window.studio.readMedia(job.id).catch(() => '')
    if (!data.startsWith('data:image/')) continue
    linked.push({ id, generated: job.id, data, name: 'Chat image ' + (job.origin.message + 1) })
  }
  if (linked.some((asset) => !folder.data.assets.some((a) => a.id === asset.id)))
    update((state) => {
      const space = find(state, workspace)
      if (!space) return
      for (const asset of linked)
        if (!space.data.assets.some((a) => a.id === asset.id)) space.data.assets.push(asset)
    })
  return linked
}

export function mediaFrame(design: Design, media: MediaSuggestion) {
  const frame = design.frames.find((f) => f.id === media.frame) ?? design.frames[0]
  if (!frame) return
  const layer = media.target ? getElement(parse(frame.html), media.target) : null
  const src = layer?.getAttribute('src')
  return {
    design: design.id,
    frame: frame.id,
    ...(src && layer?.localName === mediaTag(media.kind) && { target: media.target, targetSource: src }),
  }
}

// Called once by the live chat turn, never on mount or history restore.
export function scheduleChatImage(workspace: string, job: MediaJob, profile: string) {
  if (job.kind === 'image' && job.imageModel && job.origin && job.stage === 'queued')
    scheduleApproved(workspace, job, profile)
}

export function enqueue(job: MediaJob) {
  const { w, d } = current()
  if (d.id !== job.design || !d.frames.some((f) => f.id === job.frame))
    throw Error('Choose a frame in this design.')
  if (w.media?.some((m) => m.id === job.id)) throw Error('This request is already in the queue.')
  update((s) => {
    const space = current(s).w
    space.media ??= []
    space.media.unshift(job)
  })
  scheduleApproved(w.id, job)
}
export function resumeJob(id: string) {
  const { w } = current()
  const item = w.media?.find((m) => m.id === id)
  if ((!item?.remoteId && !item?.motion) || !['interrupted', 'stopped', 'failed'].includes(item.stage))
    return
  change(w.id, id, (job) => {
    job.stage = 'queued'
    delete job.error
  })
  scheduleApproved(w.id, item)
}
export function waitForImage(workspace: string, id: string) {
  return new Promise<boolean>((resolve) => {
    const check = () => {
      const job = readWorkspace(workspace)?.media?.find((j) => j.id === id)
      if (job?.stage === 'generating' || job?.stage === 'queued') return
      unsubscribe()
      resolve(job?.stage === 'ready')
    }
    const unsubscribe = subscribeStudio(check)
    check()
  })
}
export function stopJob(id: string, workspace = current().w.id) {
  // A retry gets a fresh queue position and its own authorization.
  for (let i = queue.length - 1; i >= 0; i--)
    if (queue[i].workspace === workspace && queue[i].id === id) queue.splice(i, 1)
  change(workspace, id, (job) => {
    if (job.stage === 'generating' || job.stage === 'queued') {
      if (job.stage === 'generating') {
        void window.studio.stop(job.id).catch(() => {})
        job.error = job.motion
          ? 'Render stopped.'
          : 'Stopped waiting. The provider may still finish the request and count it toward usage.'
      }
      job.stage = 'stopped'
    }
  })
}
export function mediaTag(kind: MediaJob['kind']) {
  return kind === 'image' ? 'img' : kind === 'video' ? 'video' : 'audio'
}
export function place(job: MediaJob, data: string, frameID: string, replace: boolean) {
  const { w, d } = current()
  const b = d.frames.find((f) => f.id === frameID)
  if (!b || d.id !== job.design || !w.media?.some((j) => j.id === job.id && j.stage === 'ready'))
    throw Error('Reopen the original design to place this result.')
  const id = 'media-' + job.id
  const tag = mediaTag(job.kind)
  const src = '@asset(' + id + ')'
  const asset = { id, data, name: mediaTitles[job.kind] + ' ' + job.id.slice(0, 6), generated: job.id }
  const copy = { ...b }
  let layer = ''
  if (replace) {
    const doc = parse(b.html)
    const el = job.target && getElement(doc, job.target)
    if (
      b.id !== job.frame ||
      !el ||
      el.localName !== tag ||
      isLocked(el) ||
      el.getAttribute('src') !== job.targetSource
    )
      throw Error('That layer changed or is locked. Insert the result as a new layer instead.')
    el.setAttribute('src', src)
    copy.html = normalize(doc.documentElement.outerHTML)
    layer = job.target!
  } else {
    const attr = tag === 'img' ? 'alt="Generated image"' : 'controls playsinline preload="metadata"'
    const size = tag === 'audio' ? 'width:min(360px,85%)' : 'width:54%;max-height:70%;object-fit:contain'
    layer = addLayer(
      copy,
      '<' + tag + ' ' + attr + ' src="' + src + '" style="' + size + '"></' + tag + '>',
      {
        x: tag === 'audio' ? Math.max(0.075 * b.w, (b.w - 360) / 2) : b.w * 0.23,
        y: tag === 'audio' ? Math.max(0, (b.h - 54) / 2) : b.h * 0.19,
      },
    )
    copy.html = normalize(copy.html)
  }
  const assets = w.data.assets.filter((a) => a.id !== id)
  const rendered = renderHTML(copy, [...assets, asset], false)
  if (!rendered.includes(data)) throw Error('This media format cannot be embedded in the design.')
  // Adding a file to the workspace is independent of the undoable layer edit.
  if (!w.data.assets.some((a) => a.id === id))
    update((s) => {
      current(s).w.data.assets.push(asset)
    })
  edit((design, space) => {
    const original = design.frames.find((f) => f.id === b.id)!
    original.html = copy.html
    space.media!.find((j) => j.id === job.id)!.placed = layer
  })
  return layer
}
