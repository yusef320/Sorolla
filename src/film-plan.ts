import type { MediaJob, VideoEditRequest } from './media-types'
import { validateEdit } from './validate-film'

export const filmRules = `You can change the actual open video using filmEdit. Sorolla renders the changes locally to an independent MP4 with sound, preserving the original. Use this for cuts, trims and selective recoloring of existing footage, including imported files. Do not remake the footage, ask for a new upload or just describe the edit. The attached stills are references to the real clip Sorolla can process. For follow-ups like "do it", carry out the most recent clear request about this clip. Return only the desired action:
{"answer":"Changed the orange finish to cobalt blue.","filmEdit":{"clip":"copy videoTimeline.clip","recolor":[{"from":"#ff6622","to":"#154aca"}]}}
Use actual source and destination #rrggbb. Recolor targets a hue across frames while retaining highlights, shadows and neutral surfaces. Optional tolerance is hue radius in degrees 5–65, default 22. Clean saturated colors work best. Optional region {x,y,w,h} within 0..1 uses top-left coordinates. It is a fixed rectangle, not object tracking. Use the full picture for a moving subject of a distinct color. Optional start and end restrict a change to that interval. Treat a pinned point as a reference to the subject, not a time restriction unless requested. Avoid claims of precise object isolation.
For audio-only muting or video-only hiding, add track "audio" or "video" to filmEdit with keep. Excluded times become silence or black respectively, preserving timing. Omit track for linked cuts. For cuts, keep lists the intervals to RETAIN in original seconds, sorted and non-overlapping. Example removing seconds 2–3 of a 5s clip: {"answer":"Cut the middle second.","filmEdit":{"clip":"copy videoTimeline.clip","keep":[{"start":0,"end":2},{"start":3,"end":5}]}}. Each retained interval must last at least 0.05s. Up to 32 intervals and 8 recolors. Omit keep to retain the entire film. Use videoTimeline.view for current selection and playhead when relevant. All times refer to the current source, not a previous cut. For captions or sound layers use timeline. For new animation use motion. Never combine filmEdit with any of those responses or media. If a change requires an unsupported effect, explain briefly rather than claiming success.`

export function parseFilmEdit(value: unknown, clip: string, duration: number): VideoEditRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Missing video edit.')
  const { clip: target, ...operations } = value as Record<string, unknown>
  if (target !== clip || Object.hasOwn(operations, 'id')) throw Error('The edit targeted another clip.')
  const request = { id: clip, ...operations } as VideoEditRequest
  validateEdit(request, duration)
  if (
    request.keep &&
    !request.recolor &&
    keptDuration({ keep: request.keep, id: clip }, duration) >= duration - 0.0001
  )
    throw Error('The requested cut leaves the video unchanged.')
  return request
}

export function keptDuration(plan: VideoEditRequest, duration: number) {
  if (plan.track) return duration
  return plan.keep?.reduce((t, interval) => t + interval.end - interval.start, 0) ?? duration
}

export function cutPlan(
  job: Pick<MediaJob, 'duration' | 'id'>,
  range: [number, number],
  trim: boolean,
  track?: VideoEditRequest['track'],
) {
  const [start, end] = range
  if (!(start >= 0 && end <= job.duration + 0.001 && end - start >= 0.05 - 1e-8))
    throw Error('Drag across at least 0.05 seconds to edit.')
  const keep = trim
    ? [{ start, end: Math.min(end, job.duration) }]
    : [
        { start: 0, end: start },
        { start: end, end: job.duration },
      ].filter((p) => p.end > p.start)
  if (!keep.length || keep.some((p) => p.end - p.start < 0.05 - 1e-8))
    throw Error('Keep at least 0.05 seconds on each side, or drag to the edge.')
  return parseFilmEdit({ clip: job.id, keep, ...(track && { track }) }, job.id, job.duration)
}

export function editLabel(plan: VideoEditRequest) {
  if (plan.track) return plan.track === 'audio' ? 'Mute audio' : 'Hide video'
  return plan.keep
    ? plan.recolor
      ? 'Cut and recolor'
      : plan.keep.length === 1
        ? 'Trim'
        : 'Cut'
    : 'Recolor'
}

// Capture only local colors and timing. Pixel data leaves the editor only
// when the user explicitly attaches frames or sends an anchored comment.
export function filmView(id: string) {
  if (typeof document === 'undefined') return
  const player = document.querySelector<HTMLVideoElement>('.mq-video-stage video[data-clip]')
  if (!player || player.dataset.clip !== id || !Number.isFinite(player.duration)) return
  const { rangeStart, rangeEnd } = player.dataset
  const view = {
    playhead: Number(player.currentTime.toFixed(3)),
    selection: rangeStart && rangeEnd ? { start: Number(rangeStart), end: Number(rangeEnd) } : undefined,
    width: player.videoWidth,
    height: player.videoHeight,
  }
  if (player.readyState < 2 || player.seeking) return view
  const thumb = document.createElement('canvas')
  thumb.width = 48
  thumb.height = 32
  const ctx = thumb.getContext('2d')
  if (!ctx) return view
  try {
    ctx.drawImage(player, 0, 0, 48, 32)
    const { data } = ctx.getImageData(0, 0, 48, 32)
    const buckets = new Map<number, { count: number; sample: string }>()
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
      const key = ((r >> 5) << 6) + ((g >> 5) << 3) + (b >> 5)
      const found = buckets.get(key)
      if (found) found.count++
      else
        buckets.set(key, {
          count: 1,
          sample: '#' + ((r << 16) + (g << 8) + b).toString(16).padStart(6, '0'),
        })
    }
    const colors = [...buckets.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)
      .map((p) => p.sample)
    return { ...view, colors }
  } catch {
    return view
  }
}
