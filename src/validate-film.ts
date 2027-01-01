import type { VideoEditRequest } from './media-types'

export class VideoEditError extends Error {}
const invalidEdit = 'Check the clip, cut times and replacement colors.'
const bounded = (n: number, max = 86400) => Number.isFinite(n) && n >= 0 && n <= max
const uuid = (id: string) => typeof id === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(id)

function fields(value: unknown, keys: string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new VideoEditError(invalidEdit)
}

export function validateEdit(request: VideoEditRequest, duration?: number): void {
  const limit = duration === undefined ? 86400 : duration
  if (!bounded(limit) || !limit) throw new VideoEditError(invalidEdit)
  fields(request, ['id', 'keep', 'recolor', 'track'])
  const { id, keep, recolor, track } = request
  if (
    !uuid(id) ||
    (track !== undefined && (!keep || recolor || (track !== 'audio' && track !== 'video'))) ||
    (keep !== undefined && (!Array.isArray(keep) || keep.length === 0 || keep.length > 32)) ||
    (recolor !== undefined && (!Array.isArray(recolor) || recolor.length === 0 || recolor.length > 8)) ||
    (!keep && !recolor)
  )
    throw new VideoEditError(invalidEdit)
  let end = 0
  for (const piece of keep ?? []) {
    fields(piece, ['start', 'end'])
    if (
      !bounded(piece.start, limit) ||
      !bounded(piece.end, limit) ||
      piece.start < end ||
      piece.end - piece.start < 0.05 - 1e-8
    )
      throw new VideoEditError(invalidEdit)
    end = piece.end
  }
  const hex = (color: string) => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)
  for (const edit of recolor ?? []) {
    fields(edit, ['from', 'to', 'start', 'end', 'tolerance', 'region'])
    const { from, to, start = 0, end = limit, tolerance = 22, region } = edit
    if (
      !hex(from) ||
      !hex(to) ||
      from.toLowerCase() === to.toLowerCase() ||
      !bounded(start, limit) ||
      !bounded(end, limit) ||
      end <= start ||
      !bounded(tolerance, 65) ||
      tolerance < 5
    )
      throw new VideoEditError(invalidEdit)
    if (region !== undefined) {
      fields(region, ['x', 'y', 'w', 'h'])
      const { x, y, w, h } = region
      if (![x, y, w, h].every((n) => bounded(n, 1)) || w <= 0 || h <= 0 || x + w > 1 || y + h > 1)
        throw new VideoEditError(invalidEdit)
    }
  }
}
