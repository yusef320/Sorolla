import type { Board, Kind } from './model'
import { devicesAllowed } from './device-metrics'

export function unitName(kind: Kind) {
  if (kind === 'slides') return 'Slide'
  if (kind === 'document' || kind === 'brief') return 'Page'
  if (['motion', 'animation'].includes(kind)) return 'Scene'
  if (kind !== 'free' && devicesAllowed(kind)) return 'Screen'
  return 'Frame'
}

export function printSizes(kind: Kind): [string, number, number][] {
  switch (kind) {
    case 'slides':
      return [
        ['Widescreen', 1280, 720],
        ['Full HD', 1920, 1080],
        ['Classic', 1024, 768],
        ['16:10', 1440, 900],
      ]
    case 'document':
    case 'brief':
      return [
        ['A4', 794, 1123],
        ['US Letter', 816, 1056],
        ['A4 landscape', 1123, 794],
      ]
    case 'poster':
      return [
        ['Portrait', 1080, 1520],
        ['A3', 1123, 1587],
        ['A4', 794, 1123],
        ['Landscape', 1520, 1080],
      ]
    default:
      return [
        ['Square', 1080, 1080],
        ['Portrait', 1080, 1350],
        ['Story', 1080, 1920],
        ['Landscape', 1920, 1080],
      ]
  }
}

// The majority size is an explicit repair option, never an automatic crop.
export function commonSlideSize(frames: Board[]) {
  const count = new Map<string, number>()
  for (const f of frames) {
    const key = f.w + 'x' + f.h
    count.set(key, (count.get(key) ?? 0) + 1)
    if (count.get(key)! > frames.length / 2) return f
  }
}
