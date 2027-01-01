import type { Design } from './model'

// A folder always holds at least one design. An untouched placeholder stands in
// for "nothing here yet": the start screen replaces it and navigation hides it.
export function isPlaceholder(design: Design) {
  return (
    design.kind === 'free' &&
    design.name === 'Untitled' &&
    !design.updatedAt &&
    design.frames.every((frame) => !frame.pins.length)
  )
}
