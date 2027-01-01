import type { AudioLayer, MediaJob, SourceAudioBlock, VideoAdjustments, VideoBlock } from './media-types'

export const DEFAULT_ADJUSTMENTS: VideoAdjustments = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  exposure: 0,
}

export const MIN_BLOCK = 0.05
export const MAX_VIDEO_BLOCKS = 32
export const MAX_SOURCE_AUDIO_BLOCKS = 32

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
export const roundTime = (n: number) => Math.round(n * 1000) / 1000

export function normalizeAdjustments(value?: Partial<VideoAdjustments>): VideoAdjustments {
  return {
    brightness: clamp(Number.isFinite(value?.brightness) ? value!.brightness! : 0, -0.5, 0.5),
    contrast: clamp(Number.isFinite(value?.contrast) ? value!.contrast! : 1, 0.25, 2),
    saturation: clamp(Number.isFinite(value?.saturation) ? value!.saturation! : 1, 0, 2),
    exposure: clamp(Number.isFinite(value?.exposure) ? value!.exposure! : 0, -1, 1),
  }
}

export function hasAdjustments(value?: Partial<VideoAdjustments>): boolean {
  if (!value) return false
  const a = normalizeAdjustments(value)
  return (
    Math.abs(a.brightness) > 0.001 ||
    Math.abs(a.contrast - 1) > 0.001 ||
    Math.abs(a.saturation - 1) > 0.001 ||
    Math.abs(a.exposure) > 0.001
  )
}

export function adjustFilterCSS(value?: Partial<VideoAdjustments>): string | undefined {
  if (!hasAdjustments(value)) return undefined
  const a = normalizeAdjustments(value)
  // Approximate CoreImage CIColorControls + CIExposureAdjust in CSS filters.
  const brightness = Math.max(0.1, (1 + a.brightness) * Math.pow(2, a.exposure * 0.5))
  const parts: string[] = []
  if (Math.abs(brightness - 1) > 0.001) parts.push(`brightness(${brightness.toFixed(3)})`)
  if (Math.abs(a.contrast - 1) > 0.001) parts.push(`contrast(${a.contrast.toFixed(3)})`)
  if (Math.abs(a.saturation - 1) > 0.001) parts.push(`saturate(${a.saturation.toFixed(3)})`)
  return parts.length ? parts.join(' ') : undefined
}

export function effectiveVideoBlocks(job: MediaJob): VideoBlock[] {
  if (job.clips) return job.clips
  if (!job.duration || job.duration <= 0) return []
  return [
    {
      id: 'v-main',
      source: job.id,
      start: 0,
      trim: 0,
      duration: roundTime(job.duration),
    },
  ]
}

export function effectiveSourceAudio(job: MediaJob): SourceAudioBlock[] {
  if (job.sourceAudio) return job.sourceAudio
  if (!job.duration || job.duration <= 0) return []
  return [
    {
      id: 'a-main',
      start: 0,
      trim: 0,
      duration: roundTime(job.duration),
      volume: job.sourceVolume ?? 1,
      muted: job.sourceMuted ?? false,
    },
  ]
}

export function timelineDuration(job: MediaJob): number {
  let end = job.clips ? 0 : Math.max(0, job.duration || 0)
  for (const clip of job.clips ?? []) end = Math.max(end, clip.start + clip.duration)
  for (const audio of job.sourceAudio ?? []) end = Math.max(end, audio.start + audio.duration)
  for (const layer of job.mix ?? []) end = Math.max(end, layer.start + layer.duration)
  for (const cap of job.overlays ?? []) end = Math.max(end, cap.end)
  return roundTime(Math.max(end, job.duration || 0, 0.1))
}

/** The length of an export: the arranged clips, or the whole recording. */
export function renderedDuration(job: MediaJob, recording: number) {
  const clips = job.clips?.filter((clip) => !clip.hidden)
  return clips?.length ? Math.max(0.1, ...clips.map((clip) => clip.start + clip.duration)) : recording
}

export function isCustomVideoTrack(job: MediaJob): boolean {
  if (!job.clips) return false
  if (job.clips.length !== 1) return true
  const [only] = job.clips
  return (
    only.source !== job.id ||
    only.hidden === true ||
    Math.abs(only.start) > 0.002 ||
    Math.abs(only.trim) > 0.002 ||
    Math.abs(only.duration - job.duration) > 0.02
  )
}

export function splitBlockAt<T extends { id: string; start: number; trim: number; duration: number }>(
  blocks: T[],
  id: string,
  at: number,
  maxBlocks: number,
): T[] | null {
  if (blocks.length >= maxBlocks) return null
  const index = blocks.findIndex((b) => b.id === id)
  if (index < 0) return null
  const block = blocks[index]
  const offset = roundTime(at - block.start)
  const rightDuration = roundTime(block.duration - offset)
  if (offset < MIN_BLOCK || rightDuration < MIN_BLOCK) return null
  const left: T = { ...block, duration: offset }
  const right: T = {
    ...block,
    id: crypto.randomUUID(),
    start: roundTime(block.start + offset),
    trim: roundTime(block.trim + offset),
    duration: rightDuration,
  }
  return [...blocks.slice(0, index), left, right, ...blocks.slice(index + 1)]
}

export function cutSpanFromBlocks<T extends { id: string; start: number; trim: number; duration: number }>(
  blocks: T[],
  start: number,
  end: number,
  maxBlocks: number,
): T[] {
  const result: T[] = []
  for (const block of blocks) {
    const bStart = block.start
    const bEnd = block.start + block.duration
    if (bEnd <= start + 0.001 || bStart >= end - 0.001) {
      result.push(block)
      continue
    }
    const leftLen = roundTime(start - bStart)
    const rightStart = Math.max(bStart, end)
    const rightLen = roundTime(bEnd - rightStart)
    if (leftLen >= MIN_BLOCK) {
      result.push({ ...block, duration: leftLen })
    }
    if (rightLen >= MIN_BLOCK) {
      const trimDelta = roundTime(rightStart - bStart)
      result.push({
        ...block,
        id: leftLen >= MIN_BLOCK ? crypto.randomUUID() : block.id,
        start: roundTime(rightStart),
        trim: roundTime(block.trim + trimDelta),
        duration: rightLen,
      })
    }
  }
  return result.slice(0, maxBlocks)
}

export function activeSourceAudioAt(job: MediaJob, at: number): SourceAudioBlock | undefined {
  const blocks = effectiveSourceAudio(job)
  return blocks.find((b) => at >= b.start - 0.002 && at < b.start + b.duration - 0.002)
}

export function activeVideoBlockAt(job: MediaJob, at: number): VideoBlock | undefined {
  const blocks = effectiveVideoBlocks(job)
  return blocks.find((b) => !b.hidden && at >= b.start - 0.002 && at < b.start + b.duration - 0.002)
}

export function splitMixLayerAt(layers: AudioLayer[], id: string, at: number): AudioLayer[] | null {
  return splitBlockAt(layers, id, at, 8)
}
