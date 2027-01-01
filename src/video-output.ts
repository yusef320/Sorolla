import type { VideoOutput } from './media-types'

// One description of every export, shared by the sheet, the main process check
// and the native renderer's bitrate, so the size shown is the size requested.
export const exportFormats = {
  mp4: { label: 'MP4', extension: 'mp4', codecs: ['h264', 'hevc'] },
  mov: { label: 'MOV', extension: 'mov', codecs: ['prores', 'hevc', 'h264'] },
  gif: { label: 'GIF', extension: 'gif', codecs: [] },
  m4a: { label: 'M4A', extension: 'm4a', codecs: [] },
  wav: { label: 'WAV', extension: 'wav', codecs: [] },
} as const satisfies Record<VideoOutput['format'], object>
export const codecNames = {
  h264: 'H.264 · Plays everywhere',
  hevc: 'HEVC · Smaller file',
  prores: 'ProRes 422 · For editing',
}
export const isAudioOutput = (o: VideoOutput) => o.format === 'm4a' || o.format === 'wav'
export const isMovieOutput = (o: VideoOutput) => o.format === 'mp4' || o.format === 'mov'
export const videoRates = [60, 30, 24]
export const gifRates = [20, 15, 10]
export const videoSides = [2160, 1440, 1080, 720, 480]
export const gifSides = [720, 480, 360, 240]
/** ImageIO keeps every GIF frame in memory until the file is written. */
export const MAX_GIF_PIXELS = 240_000_000

const bitsPerPixel = { high: 0.2, medium: 0.1, low: 0.045 }
export const outputBits = (o: VideoOutput) =>
  o.codec === 'prores' ? 2.36 : bitsPerPixel[o.quality ?? 'high'] * (o.codec === 'hevc' ? 0.6 : 1)

export function validOutput(value: unknown): value is VideoOutput {
  if (!value || typeof value !== 'object') return false
  const o = value as VideoOutput
  if (!Object.hasOwn(exportFormats, o.format)) return false
  const { codecs } = exportFormats[o.format]
  if (codecs.length ? !(codecs as readonly unknown[]).includes(o.codec) : o.codec !== undefined)
    return false
  const gif = o.format === 'gif'
  return (
    (o.quality === undefined || Object.hasOwn(bitsPerPixel, o.quality)) &&
    (o.sound === undefined || typeof o.sound === 'boolean') &&
    (o.side === undefined || (gif ? gifSides : videoSides).includes(o.side)) &&
    (o.fps === undefined ? !gif : (gif ? gifRates : videoRates).includes(o.fps))
  )
}

/** Never enlarges the picture. Encoders need even dimensions. */
export function outputSize([w, h]: readonly [number, number], o: VideoOutput): [number, number] {
  let scale = o.side ? Math.min(1, o.side / Math.min(w, h)) : 1
  // The widest picture every H.264 player accepts.
  if (o.codec === 'h264') scale = Math.min(scale, 4096 / Math.max(w, h))
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2)
  return [even(w), even(h)]
}

/** Approximate bytes. A GIF depends on its content, so it has no estimate. */
export function outputBytes(size: readonly [number, number], seconds: number, o: VideoOutput) {
  if (o.format === 'gif') return
  const audio = o.format === 'wav' || o.codec === 'prores' ? 1_536_000 : 256_000
  const [w, h] = outputSize(size, o)
  const picture = isMovieOutput(o) ? w * h * (o.codec === 'prores' ? (o.fps ?? 30) : 30) * outputBits(o) : 0
  return ((picture + (o.sound === false ? 0 : audio)) * seconds) / 8
}
export function gifTooLong(size: readonly [number, number], seconds: number, o: VideoOutput) {
  if (o.format !== 'gif') return false
  const [w, h] = outputSize(size, o)
  return w * h * seconds * o.fps! > MAX_GIF_PIXELS
}
