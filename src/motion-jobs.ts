import { activateDesign, startRelatedChat, type Workspace, type Chat } from './model'
import { board, artifact } from './templates'
import type { MotionSource, MediaJob } from './media-types'
import { current, edit, notice } from './store'
import { scheduleMedia } from './media-queue'

// Each take has its own immutable source, playable output and timeline. An
// older render finishing must not change the user's current take or folder.
export function queueMotion(
  w: Workspace,
  ch: Chat,
  designId: string,
  motion: MotionSource,
  duration: number,
  prompt: string,
  origin?: number,
) {
  const d = w.data.designs.find((d) => d.id === designId)
  if (!d || d.kind !== 'video') throw Error('This video project has been removed.')
  const previous = w.media?.find((m) => m.design === designId && m.id === w.activeVideo?.[designId])
  const keepTracks = previous?.motion && previous.duration === duration
  const job: MediaJob = {
    id: crypto.randomUUID(),
    kind: 'video',
    frame: d.frames[0].id,
    design: d.id,
    stage: 'queued',
    created: Date.now(),
    prompt: prompt.slice(0, 2000),
    duration,
    motion,
    ...(origin !== undefined && { origin: { chat: ch.id, message: origin } }),
    ...(previous?.motion && { parent: previous.id }),
    ...(keepTracks && {
      sourceMuted: previous.sourceMuted,
      sourceVolume: previous.sourceVolume,
      mix: previous.mix?.map((x) => ({ ...x })),
      overlays: previous.overlays?.map((x) => ({ ...x })),
    }),
  }
  ;(w.media ??= []).unshift(job)
  ;(w.activeVideo ??= {})[designId] = job.id
  return job.id
}

export function editScene(id: string) {
  const { w, d, c } = current()
  const take = w.media?.find((job) => job.design === d.id && job.id === id)
  if (!take?.motion) return notice('Open the original clip to edit its scene.')
  const open = w.data.designs.find((item) => item.kind === 'motion' && item.sourceTake === id)
  if (open) return edit((_, space) => activateDesign(space, open.id))
  const { name, w: width, h, html } = take.motion
  const scene = artifact('motion', name + ' · Scene', width, h)
  scene.frames = [board(name, width, h, html)]
  scene.sourceTake = take.id
  scene.duration = take.duration
  scene.useSystem = d.useSystem
  edit((_, space) => {
    space.data.designs.push(scene)
    space.active = scene.id
    startRelatedChat(space, c)
  })
}

export function renderScene() {
  const { w, d } = current()
  if (d.kind !== 'motion') return
  const f = d.frames[0]
  if (d.duration > 30 || Math.max(f.w, f.h) > 1920 || Math.min(f.w, f.h) > 1080)
    return notice('Use up to 30 seconds and 1920 × 1080 or 1080 × 1920 for MP4.')
  const original = w.media?.find((job) => job.id === d.sourceTake)
  const destination = w.data.designs.find((item) => item.id === original?.design && item.kind === 'video')
  const film = destination ?? artifact('video', d.name + ' video')
  let id = ''
  edit((_, space) => {
    if (!destination) space.data.designs.push(film)
    activateDesign(space, film.id)
    const chat = space.chats.find((x) => x.id === space.thread)!
    id = queueMotion(
      space,
      chat,
      film.id,
      {
        name: f.name,
        w: f.w,
        h: f.h,
        html: f.html,
        provider: 'Sorolla',
        model: 'Motion',
        score: original?.motion?.score,
      },
      d.duration,
      d.name,
      chat.messages.length,
    )
    chat.messages.push({ role: 'assistant', text: 'From ' + d.name, renderId: id })
  })
  scheduleMedia(w.id, id)
}
