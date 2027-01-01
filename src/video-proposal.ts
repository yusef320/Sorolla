import type {
  AudioLayer,
  MediaJob,
  SourceAudioBlock,
  VideoAdjustments,
  VideoBlock,
  VideoCaption,
} from './media-types'
import type { Workspace } from './model'
import { uid } from './html'
import { validateVideoCaption } from './video-caption-draw'
import { filmView } from './film-plan'
import {
  DEFAULT_ADJUSTMENTS,
  MAX_SOURCE_AUDIO_BLOCKS,
  MAX_VIDEO_BLOCKS,
  MIN_BLOCK,
  effectiveSourceAudio,
  effectiveVideoBlocks,
  hasAdjustments,
  normalizeAdjustments,
  timelineDuration,
} from './video-timeline-model'

export const videoRules = `For editable changes to a supplied videoTimeline, return {"answer":"Describe the proposed changes","timeline":{"clip":"clip ID","sourceVolume":0.8,"sourceMuted":false,"adjust":{"brightness":0,"contrast":1.15,"saturation":1.1,"exposure":0},"video":[{"source":"video clip ID","start":0,"trim":0,"duration":4}],"sourceAudio":[{"start":0,"trim":0,"duration":2,"volume":1,"muted":false}],"captions":[{"text":"Opening title","start":0,"end":2,"size":5,"x":0.5,"y":0.8,"color":"#ffffff","background":true}],"audio":[{"source":"audio asset ID","start":0,"duration":2,"trim":0,"volume":0.5,"muted":false}]}}. Include only changes.
- video: optional full list OR incremental edits (omit id to add, provide id to edit, or {"id":"…","remove":true}) of video blocks on the video track using availableVideo IDs (including the current clip). Up to 32 blocks. Supports adding other video clips, trimming, reordering or removing blocks without touching audio.
- sourceAudio: optional blocks of the clip's original audio track (id optional on add, or {"id":"…","remove":true}). Use this to cut, mute, or duck/lower volume on specific intervals of the original audio WITHOUT cutting the video. Up to 32 blocks.
- audio: added audio blocks (voiceover, music, sound effects) using availableAudio IDs only. Up to 8 layers. Volume is 0–1, trim is source in-point in seconds.
- adjust: optional non-destructive color/look adjustments: brightness (-0.5..0.5, default 0), contrast (0.25..2, default 1), saturation (0..2, default 1), exposure (-1..1, default 0).
- captions: up to 24 captions of up to 240 chars. x/y are normalized center coords, size is 2–12% of height.
For destructive hue recoloring or baked cuts use filmInstructions. For a new animation use motionInstructions. Never combine timeline and media. The app applies valid edits automatically.`

export type EditState = {
  sourceMuted: boolean
  sourceVolume: number
  clips?: VideoBlock[]
  sourceAudio?: SourceAudioBlock[]
  adjust?: VideoAdjustments
  mix: AudioLayer[]
  overlays: VideoCaption[]
}
export type VideoProposal = {
  clip: string
  duration: number
  before: EditState
  after: EditState
  summary: string[]
}
function currentClip(w: Workspace, design = w.active) {
  const id = w.activeVideo?.[design]
  const jobs = w.media?.filter((j) => j.design === design)
  const selected = id ? jobs?.find((j) => j.id === id) : jobs?.[0]
  if (selected?.kind === 'video' && selected.stage === 'ready' && selected.duration > 0) return selected
}
function normalizeState(state: EditState): EditState {
  return {
    sourceMuted: state.sourceMuted,
    sourceVolume: state.sourceVolume,
    ...(state.clips ? { clips: state.clips.map((c) => ({ ...c })) } : {}),
    ...(state.sourceAudio ? { sourceAudio: state.sourceAudio.map((a) => ({ ...a })) } : {}),
    ...(state.adjust && hasAdjustments(state.adjust) ? { adjust: normalizeAdjustments(state.adjust) } : {}),
    mix: state.mix.map((l) => ({ ...l })),
    overlays: state.overlays.map((o) => ({ ...o })),
  }
}
function snapshot(j: MediaJob): EditState {
  return normalizeState({
    sourceMuted: j.sourceMuted ?? false,
    sourceVolume: j.sourceVolume ?? 1,
    clips: j.clips,
    sourceAudio: j.sourceAudio,
    adjust: j.adjust,
    mix: j.mix ?? [],
    overlays: j.overlays ?? [],
  })
}
function audioAssets(w: Workspace, design = w.active) {
  return (w.media ?? []).filter(
    (j) =>
      j.design === design &&
      j.stage === 'ready' &&
      ['music', 'sound', 'speech'].includes(j.kind) &&
      j.duration > 0,
  )
}
function videoAssets(w: Workspace, design = w.active) {
  return (w.media ?? []).filter(
    (j) => j.design === design && j.stage === 'ready' && j.kind === 'video' && j.duration > 0,
  )
}
export function videoTimeline(w: Workspace) {
  const j = currentClip(w)
  if (!j) return
  const { mix, overlays, clips, sourceAudio, adjust, ...source } = snapshot(j)
  return {
    clip: j.id,
    duration: timelineDuration(j),
    sourceDuration: j.duration,
    view: filmView(j.id),
    lastEdit: j.filmEdit
      ? { track: j.filmEdit.track, keep: j.filmEdit.keep, recolor: j.filmEdit.recolor }
      : undefined,
    ...source,
    adjust: adjust ?? DEFAULT_ADJUSTMENTS,
    video: clips ?? effectiveVideoBlocks(j),
    sourceAudio: sourceAudio ?? effectiveSourceAudio(j),
    captions: overlays,
    audio: mix,
    // Keep local filenames and other generation prompts out of this turn.
    availableVideo: videoAssets(w)
      .map(({ id, duration }) => ({ id, duration }))
      .slice(0, 32),
    availableAudio: audioAssets(w)
      .map(({ id, kind, duration }) => ({ id, kind, duration }))
      .slice(0, 64),
  }
}
const volume = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1
const bool = (v: unknown) => typeof v === 'boolean'
const time = (v: number) => Number.isFinite(v) && v >= 0
function record(raw: unknown, keys: string[]): asserts raw is Record<string, unknown> {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    Object.keys(raw).some((k) => !keys.includes(k))
  )
    throw Error('Unsupported timeline change. Ask for the timing or layer adjustments again.')
}
export function timelineProposal(w: Workspace, value: unknown): VideoProposal {
  const j = currentClip(w)
  record(value, [
    'clip',
    'sourceVolume',
    'sourceMuted',
    'adjust',
    'video',
    'sourceAudio',
    'captions',
    'audio',
  ])
  if (!j || j.id !== value.clip || !w.data.designs.some((d) => d.id === w.active && d.kind === 'video'))
    throw Error('Open the video and ask again for changes to this clip.')
  const before = snapshot(j),
    after = structuredClone(before),
    summary: string[] = []
  if (value.sourceVolume !== undefined) {
    if (!volume(value.sourceVolume)) throw Error('Invalid volume.')
    after.sourceVolume = value.sourceVolume as number
    summary.push('Original sound · ' + Math.round(after.sourceVolume * 100) + '%')
  }
  if (value.sourceMuted !== undefined) {
    if (!bool(value.sourceMuted)) throw Error('Invalid sound setting.')
    after.sourceMuted = value.sourceMuted as boolean
    summary.push(after.sourceMuted ? 'Mute original sound' : 'Unmute original sound')
  }
  if (value.adjust !== undefined) {
    record(value.adjust, ['brightness', 'contrast', 'saturation', 'exposure'])
    const currentAdjust = normalizeAdjustments(after.adjust)
    const next: VideoAdjustments = { ...currentAdjust }
    const checkNum = (v: unknown, lo: number, hi: number) =>
      typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
    if (value.adjust.brightness !== undefined) {
      if (!checkNum(value.adjust.brightness, -0.5, 0.5)) throw Error('Invalid brightness.')
      next.brightness = value.adjust.brightness as number
    }
    if (value.adjust.contrast !== undefined) {
      if (!checkNum(value.adjust.contrast, 0.25, 2)) throw Error('Invalid contrast.')
      next.contrast = value.adjust.contrast as number
    }
    if (value.adjust.saturation !== undefined) {
      if (!checkNum(value.adjust.saturation, 0, 2)) throw Error('Invalid saturation.')
      next.saturation = value.adjust.saturation as number
    }
    if (value.adjust.exposure !== undefined) {
      if (!checkNum(value.adjust.exposure, -1, 1)) throw Error('Invalid exposure.')
      next.exposure = value.adjust.exposure as number
    }
    if (hasAdjustments(next)) after.adjust = next
    else delete after.adjust
    const parts = [
      Math.abs(next.brightness) > 0.001 && 'Brightness ' + Math.round(next.brightness * 100) + '%',
      Math.abs(next.contrast - 1) > 0.001 && 'Contrast ' + Math.round(next.contrast * 100) + '%',
      Math.abs(next.saturation - 1) > 0.001 && 'Saturation ' + Math.round(next.saturation * 100) + '%',
      Math.abs(next.exposure) > 0.001 && 'Exposure ' + next.exposure.toFixed(2),
    ].filter(Boolean)
    summary.push(parts.length ? 'Adjust · ' + parts.join(', ') : 'Reset color adjustments')
  }

  const videos = videoAssets(w)
  const available = audioAssets(w)

  function change<T extends AudioLayer | VideoCaption | VideoBlock | SourceAudioBlock>(
    raw: unknown,
    items: T[],
    initial: T,
    max: number,
    label: string,
    valid: (item: T) => boolean,
  ) {
    if (raw === undefined) return
    if (!Array.isArray(raw) || raw.length > max * 2) throw Error('Too many layer changes.')
    const changed = new Set<string>()
    for (const item of raw) {
      record(item, [...Object.keys(initial), 'remove'])
      const i = items.findIndex((v) => v.id === item.id)
      if (item.id !== undefined && (i < 0 || changed.has(items[i].id)))
        throw Error('Unknown or repeated ' + label + ' layer.')
      if (i >= 0) changed.add(items[i].id)
      if (item.remove === true && i >= 0) {
        summary.push('Remove ' + label + ' ' + (i + 1))
        items.splice(i, 1)
        continue
      }
      if (item.remove !== undefined) throw Error('Invalid layer removal.')
      const next = { ...(i >= 0 ? items[i] : initial), ...item, id: i >= 0 ? items[i].id : uid() } as T
      if (!valid(next)) throw Error('Invalid ' + label + ' layer. Check source, timing and style values.')
      if (i < 0) items.push(next)
      else items[i] = next
      const prefix = (i < 0 ? 'Add ' : 'Edit ') + label + ' ' + (i < 0 ? items.length : i + 1) + ' · '
      const finish = 'end' in next ? next.end : next.start + next.duration
      const display =
        'text' in next
          ? '“' + next.text + '” · ' + next.size + '% ' + next.color
          : 'volume' in next
            ? next.muted
              ? 'Muted'
              : Math.round(next.volume * 100) + '% · in ' + next.trim + 's'
            : (next.hidden ? 'Hidden · ' : '') + 'in ' + next.trim + 's'
      summary.push(prefix + next.start + '–' + Number(finish.toFixed(3)) + 's · ' + display)
    }
    if (items.length > max) throw Error('Too many layers on this clip.')
  }

  if (value.video !== undefined) {
    const items = after.clips ?? effectiveVideoBlocks(j).map((c) => ({ ...c }))
    change<VideoBlock>(
      value.video,
      items,
      { id: '', source: j.id, start: 0, trim: 0, duration: 0, hidden: false },
      MAX_VIDEO_BLOCKS,
      'video block',
      (x) => {
        const src = videos.find((v) => v.id === x.source)
        return (
          !!src &&
          time(x.start) &&
          time(x.trim) &&
          time(x.duration) &&
          x.duration >= MIN_BLOCK &&
          x.trim + x.duration <= src.duration + 0.05 &&
          (x.hidden === undefined || bool(x.hidden))
        )
      },
    )
    if (!items.length) throw Error('Keep at least one video block on the timeline.')
    items.sort((a, b) => a.start - b.start)
    after.clips = items
  }

  const maxTimeline = Math.max(j.duration, ...(after.clips ?? []).map((c) => c.start + c.duration))

  if (value.sourceAudio !== undefined) {
    const items = after.sourceAudio ?? effectiveSourceAudio(j).map((a) => ({ ...a }))
    change<SourceAudioBlock>(
      value.sourceAudio,
      items,
      { id: '', start: 0, trim: 0, duration: 0, volume: 1, muted: false },
      MAX_SOURCE_AUDIO_BLOCKS,
      'original audio block',
      (x) =>
        volume(x.volume) &&
        bool(x.muted) &&
        time(x.start) &&
        time(x.trim) &&
        time(x.duration) &&
        x.duration >= MIN_BLOCK &&
        x.start + x.duration <= maxTimeline + 0.05 &&
        x.trim + x.duration <= j.duration + 0.05,
    )
    items.sort((a, b) => a.start - b.start)
    after.sourceAudio = items
  }

  change<VideoCaption>(
    value.captions,
    after.overlays,
    {
      id: '',
      text: '',
      x: 0.5,
      y: 0.8,
      start: 0,
      end: Math.min(3, maxTimeline),
      size: 5,
      color: '#ffffff',
      bold: true,
      align: 'center',
      background: false,
    },
    24,
    'caption',
    (x) => validateVideoCaption(x, maxTimeline),
  )
  change<AudioLayer>(
    value.audio,
    after.mix,
    { id: '', source: '', start: 0, trim: 0, duration: 0, volume: 1, muted: false },
    8,
    'audio',
    (x) => {
      const source = available.find((s) => s.id === x.source)
      return (
        !!source &&
        volume(x.volume) &&
        bool(x.muted) &&
        time(x.start) &&
        time(x.trim) &&
        time(x.duration) &&
        x.duration >= 0.05 &&
        x.start + x.duration <= maxTimeline + 0.05 &&
        x.trim + x.duration <= source.duration + 0.05
      )
    },
  )
  const finalAfter = normalizeState(after)
  if (JSON.stringify(before) === JSON.stringify(finalAfter))
    throw Error('The proposed timeline is unchanged.')
  return { before, after: finalAfter, clip: j.id, duration: j.duration, summary }
}
export function clipForProposal(w: Workspace, proposal: VideoProposal, undo: boolean, design = w.active) {
  if (!w.data.designs.some((d) => d.id === design && d.kind === 'video')) return
  const job = currentClip(w, design)
  const next = undo ? proposal.before : proposal.after
  const sources = audioAssets(w, design)
  const videos = videoAssets(w, design)
  if (
    job &&
    next.mix.every((track) =>
      sources.some(
        (source) => source.id === track.source && track.trim + track.duration <= source.duration + 0.05,
      ),
    ) &&
    (next.clips ?? []).every((block) =>
      videos.some(
        (source) => source.id === block.source && block.trim + block.duration <= source.duration + 0.05,
      ),
    ) &&
    job.id === proposal.clip &&
    job.duration === proposal.duration &&
    JSON.stringify(snapshot(job)) === JSON.stringify(undo ? proposal.after : proposal.before)
  )
    return job
}
