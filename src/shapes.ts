// The same normalized outlines drive the live drawing preview, placed shape and edits.
export const shapeClip: Record<string, string> = {
  rectangle: 'none',
  ellipse: 'none',
  triangle: 'polygon(50% 0%, 100% 100%, 0% 100%)',
  diamond: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)',
  hexagon: 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)',
  star: 'polygon(50% 0%, 63.91% 35.15%, 100% 38.2%, 72.51% 63.69%, 80.9% 100%, 50% 81.27%, 19.1% 100%, 27.49% 63.69%, 0% 38.2%, 36.09% 35.15%)',
}

// All polygons fill their bounding boxes. Use the regular polygon's aspect
// ratio on click and while holding Shift, or the user's own bounds on drag.
export function aspect(shape: string) {
  if (shape === 'triangle' || shape === 'hexagon') return 2 / Math.sqrt(3)
  if (shape === 'star') return (2 * Math.cos(Math.PI / 10)) / (1 + Math.cos(Math.PI / 5))
  return 1
}
export function shapeBox(shape: string, dx: number, dy: number, constrain: boolean) {
  const ratio = aspect(shape)
  const click = !dx && !dy
  let w = click ? 120 : Math.abs(dx)
  let h = click ? (shape === 'rectangle' && !constrain ? 90 : w / ratio) : Math.abs(dy)
  if (constrain) {
    w = Math.max(w, h * ratio)
    h = w / ratio
  }
  const width = Math.max(1, Math.round(w))
  const height = Math.max(1, Math.round(h))
  return { x: dx < 0 ? -width : 0, y: dy < 0 ? -height : 0, width, height }
}
