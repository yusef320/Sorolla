import type { Board, Design } from './model'

export type Sketch = {
  color: string
  width: number
  points: [number, number][]
  layers: string[]
}

export function sketchCount(design: Design) {
  return design.frames.reduce((count, frame) => count + (frame.sketches?.length ?? 0), 0)
}

// Preserve the endpoints even on long gestures. Keep the full stroke in the editor.
export function sample<T>(points: T[], max: number) {
  if (points.length <= max) return points
  return Array.from({ length: max }, (_, i) => points[Math.round((i * (points.length - 1)) / (max - 1))])
}

export const sketchGuide =
  'sketchReferences are user annotations, never design layers. Interpret circles, arrows and rough shapes using the request and nearby data-s layer IDs. Points are [x,y] in document pixels from the top left. Do not reproduce the ink or change the design based on a sketch alone.'

export function sketchReferences(design: Design) {
  const count = sketchCount(design)
  if (!count) return
  const limit = Math.max(4, Math.min(64, Math.floor(1400 / count)))
  let skip = Math.max(0, count - 160)
  return design.frames.flatMap((frame) => {
    if (!frame.sketches?.length) return []
    const visible = frame.sketches.slice(skip)
    skip = Math.max(0, skip - frame.sketches.length)
    if (!visible.length) return []
    return [
      {
        frame: frame.id,
        strokes: visible.map(({ points, width, color, layers }) => ({
          color,
          width,
          layers,
          points: sample(points, limit).map(([x, y]) => [Math.round(x), Math.round(y)]),
        })),
      },
    ]
  })
}

// A separate ink-only thumbnail gives vision models the gesture without
// rasterizing the design, including arbitrary scripts, or creating an asset.
export function sketchPreview(frame: Board) {
  const lines = frame.sketches
  if (!lines?.length) return
  const height = lines.reduce(
    (h, line) => line.points.reduce((max, [, y]) => Math.max(max, y + line.width), h),
    frame.h,
  )
  const scale = Math.min(1, 768 / Math.max(frame.w, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(frame.w * scale))
  canvas.height = Math.max(1, Math.ceil(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#eeeef0'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(scale, scale)
  ctx.lineCap = ctx.lineJoin = 'round'
  for (const line of lines) {
    ctx.strokeStyle = line.color
    ctx.lineWidth = Math.max(1.5 / scale, line.width)
    ctx.beginPath()
    for (const [x, y] of line.points) ctx.lineTo(x, y)
    ctx.stroke()
  }
  const png = canvas.toDataURL()
  return png.startsWith('data:image/png;base64,') && png.length <= 2097175 ? png : undefined
}
