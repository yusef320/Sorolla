import type { VideoCaption } from './media-types'

export const MAX_VIDEO_CAPTIONS = 24
export const MAX_CAPTION_LENGTH = 240

export function validateVideoCaption(item: unknown, duration: number): item is VideoCaption {
  if (!item || typeof item !== 'object') return false
  const c = item as Partial<VideoCaption>
  const between = (n: unknown, min: number, max: number) =>
    typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
  return (
    typeof c.id === 'string' &&
    /^[\w-]{1,60}$/.test(c.id) &&
    typeof c.text === 'string' &&
    !!c.text.trim() &&
    c.text.length <= MAX_CAPTION_LENGTH &&
    between(c.x, 0, 1) &&
    between(c.y, 0, 1) &&
    between(c.size, 2, 12) &&
    between(c.start, 0, duration) &&
    between(c.end, 0, duration) &&
    c.start! < c.end! &&
    typeof c.color === 'string' &&
    /^#[a-f0-9]{6}$/i.test(c.color) &&
    (c.align === 'left' || c.align === 'center' || c.align === 'right') &&
    typeof c.bold === 'boolean' &&
    typeof c.background === 'boolean'
  )
}

export function captionResolution(w: number, h: number) {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0)
    throw Error('Wait for the video to load before exporting.')
  const factor = Math.min(1920 / Math.max(w, h), 1080 / Math.min(w, h), 1)
  return [Math.max(1, Math.round(w * factor)), Math.max(1, Math.round(h * factor))]
}

function wrap(ctx: CanvasRenderingContext2D, text: string, limit: number) {
  const lines: string[] = []
  for (const block of text.split(/\r?\n/)) {
    let line = ''
    for (const word of block.trim().split(/\s+/)) {
      const joined = line ? line + ' ' + word : word
      if (ctx.measureText(joined).width <= limit) {
        line = joined
        continue
      }
      if (line) lines.push(line)
      line = ''
      for (const char of word) {
        if (line && ctx.measureText(line + char).width > limit) {
          lines.push(line)
          line = ''
        }
        line += char
      }
    }
    lines.push(line)
  }
  return lines
}

// Preview and export share the same raster dimensions and line breaks. Clamp
// the whole box so a drag to a corner never cuts off the first or last word.
export function paintCaption(ctx: CanvasRenderingContext2D, layer: VideoCaption) {
  const { width: w, height: h } = ctx.canvas
  const fs = (h * layer.size) / 100
  ctx.save()
  // The attached preview and detached export have different inherited text styles.
  ctx.letterSpacing = '0px'
  ctx.wordSpacing = '0px'
  ctx.fontKerning = 'normal'
  ctx.font = (layer.bold ? 'bold ' : '') + fs + 'px "Helvetica Neue", Arial, sans-serif'
  ctx.textAlign = layer.align
  ctx.textBaseline = 'middle'
  const pad = fs * 0.38,
    lineHeight = fs * 1.18
  const lines = wrap(ctx, layer.text, Math.max(fs, w * 0.92 - pad * 2))
  const width = Math.max(fs, ...lines.map((line) => ctx.measureText(line).width)) + pad * 2
  const height = lineHeight * lines.length + fs * 0.32
  const scale = Math.min(1, (w * 0.96) / width, (h * 0.96) / height)
  const x = Math.min(w * 0.98 - width * scale, Math.max(0.02 * w, layer.x * w - (width * scale) / 2))
  const y = Math.min(h * 0.98 - height * scale, Math.max(0.02 * h, layer.y * h - (height * scale) / 2))
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  if (layer.background) {
    ctx.fillStyle = 'rgba(10,12,16,.76)'
    ctx.beginPath()
    ctx.roundRect(0, 0, width, height, fs * 0.23)
    ctx.fill()
  } else {
    ctx.shadowColor = 'rgba(0,0,0,.62)'
    ctx.shadowBlur = fs * 0.14 * scale
    ctx.shadowOffsetY = fs * 0.035 * scale
  }
  ctx.fillStyle = layer.color
  const left = layer.align === 'center' ? width / 2 : layer.align === 'left' ? pad : width - pad
  lines.forEach((line, i) => ctx.fillText(line, left, (i + 0.5) * lineHeight + fs * 0.19))
  ctx.restore()
  return { x: x / w, y: y / h, w: (width * scale) / w, h: (height * scale) / h }
}

export function renderCaptions(overlays: VideoCaption[], width: number, height: number) {
  if (!overlays.length) return []
  if (overlays.length > MAX_VIDEO_CAPTIONS) throw Error('Use up to 24 text layers per clip.')
  const canvas = document.createElement('canvas')
  ;[canvas.width, canvas.height] = captionResolution(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw Error('Could not render video text.')
  return overlays.map((layer) => {
    if (!validateVideoCaption(layer, Infinity))
      throw Error('Check each text layer’s content and timing before exporting.')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    paintCaption(ctx, layer)
    return { start: layer.start, end: layer.end, data: canvas.toDataURL('image/png') }
  })
}
