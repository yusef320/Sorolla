import type { Board, DeviceKind, Kind } from './model'

type Hardware = Exclude<DeviceKind, 'none'>
export type DevicePreset = { label: string; device: Hardware; w: number; h: number }

export const deviceSizes: Record<Hardware, [number, number]> = {
  iphone: [390, 844],
  notch: [390, 844],
  ipad: [820, 1180],
  macbook: [1440, 900],
}

// CSS viewports, independent of the display's physical pixel density.
export const devicePresets: readonly DevicePreset[] = [
  { label: 'iPhone mini', w: 375, h: 812, device: 'notch' },
  { label: 'iPhone', w: 390, h: 844, device: 'iphone' },
  { label: 'iPhone Pro', w: 402, h: 874, device: 'iphone' },
  { label: 'iPhone Plus', w: 414, h: 896, device: 'notch' },
  { label: 'iPhone Max', w: 430, h: 932, device: 'iphone' },
  { label: 'Pro Max', w: 440, h: 956, device: 'iphone' },
  { label: 'iPad mini', w: 744, h: 1133, device: 'ipad' },
  { label: 'iPad', w: 820, h: 1180, device: 'ipad' },
  { label: 'iPad Pro', w: 1024, h: 1366, device: 'ipad' },
  { label: 'MacBook Air', w: 1280, h: 800, device: 'macbook' },
  { label: 'MacBook', w: 1440, h: 900, device: 'macbook' },
  { label: 'MacBook Pro 14″', w: 1512, h: 982, device: 'macbook' },
  { label: 'MacBook Pro 16″', w: 1728, h: 1117, device: 'macbook' },
]

export function devicesAllowed(kind: Kind) {
  return kind === 'prototype' || kind === 'mockup' || kind === 'website' || kind === 'free'
}

// Recognize rotated mobile presets before using the width of the layout.
// A long, scrollable desktop page is still a laptop viewport.
export function autoDevice({ w, h }: Pick<Board, 'w' | 'h'>): Hardware {
  const match = devicePresets.find(
    (p) => (p.w === w && p.h === h) || (p.device !== 'macbook' && p.w === h && p.h === w),
  )
  if (match) return match.device
  if (w <= 540 || (h <= 540 && w <= 960)) return Math.min(w, h) <= 375 ? 'notch' : 'iphone'
  if (w <= 1024 || (w < 1240 && w > h && w / h < 1.5)) return 'ipad'
  return 'macbook'
}

// A page may be taller than the phone displaying it. Keep the saved board
// intact and let the iframe handle overflow at its native CSS width.
export function phoneViewport<T extends Pick<Board, 'w' | 'h' | 'device'>>(frame: T): T {
  if ((frame.device !== 'iphone' && frame.device !== 'notch') || frame.w >= frame.h) return frame
  const preset = devicePresets.find(
    (p) => p.w === frame.w && (p.device === 'iphone' || p.device === 'notch'),
  )
  const height = preset?.h ?? Math.round((frame.w * 844) / 390)
  return frame.h > height ? { ...frame, h: height } : frame
}

// Outsets include the physical hardware outside the content viewport. Safe
// insets and camera dimensions are measured inside that same CSS viewport.
export function deviceMetrics({ w, h, device }: Pick<Board, 'w' | 'h' | 'device'>) {
  if (!(w > 0 && h > 0)) return
  const landscape = w > h
  if (device === 'macbook') {
    const scale = Math.min(w / deviceSizes.macbook[0], h / 640)
    const px = (value: number) => Math.round(scale * value)
    return {
      device,
      landscape,
      scale,
      radius: px(12),
      rim: px(128),
      outset: { top: px(20), right: px(128), bottom: px(76), left: px(128) },
      cutoutW: px(184),
      cutoutH: px(29),
      cutoutInset: 0,
      safe: { top: px(32), right: 0, bottom: 0, left: 0 },
    }
  }
  if (device !== 'iphone' && device !== 'notch' && device !== 'ipad') return
  const tablet = device === 'ipad'
  const notch = device === 'notch'
  const scale = Math.min(w, h) / deviceSizes[device][0]
  const px = (value: number) => Math.round(scale * value)
  const top = px(tablet ? 24 : notch ? 47 : 54)
  const side = landscape && !tablet ? top : 0
  const rim = px(tablet ? 30 : 14)
  const keys = px(tablet ? 35 : 17)
  const sideEdge = landscape && !tablet ? rim : keys
  const topEdge = landscape || tablet ? keys : rim
  return {
    device,
    landscape,
    scale,
    radius: px(tablet ? 20 : notch ? 44 : 52),
    rim,
    outset: { top: topEdge, right: sideEdge, bottom: topEdge, left: sideEdge },
    cutoutW: px(tablet ? 0 : notch ? 164 : 122),
    cutoutH: px(tablet ? 0 : notch ? 31 : 35),
    cutoutInset: px(device === 'iphone' ? 11 : 0),
    safe: { top: side ? 0 : top, right: side, bottom: px(tablet ? 24 : landscape ? 21 : 34), left: side },
  }
}
