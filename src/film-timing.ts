import type { AudioLayer, MediaJob } from './media-types'

type Range = { start: number; end: number }
type Layers = Pick<MediaJob, 'comments' | 'mix' | 'overlays' | 'sourceVolume' | 'sourceMuted' | 'adjust'>

// Keep ranges use source seconds and are ordered, disjoint and end-exclusive.
// Everything inside a deleted span maps to the join between its neighbors.
export function retimePoint(at: number, keep: Range[] | undefined): number {
  if (!keep) return Math.max(0, at)
  let elapsed = 0
  for (const { start, end } of keep) {
    if (at <= start) break
    elapsed += Math.min(at, end) - start
    if (at <= end) break
  }
  return elapsed
}

// Touching ranges are a single continuous run of sound. Don't consume
// another mixer slot unless some of that recording was actually removed.
function continuous(ranges: Range[]) {
  const runs: Range[] = []
  for (const { start, end } of ranges) {
    const last = runs.at(-1)
    if (last && last.end === start) last.end = end
    else runs.push({ start, end })
  }
  return runs
}

export function retimeLayers(job: MediaJob, keep: Range[] | undefined, duration: number): Layers {
  if (!Number.isFinite(duration) || duration <= 0) throw Error('The rendered clip has no duration.')
  const runs = continuous(keep ?? [{ start: 0, end: job.duration }])
  // The encoder may round the final frame down. Never stretch the timeline
  // to match the encoded length or leave a layer beyond playback.
  const point = (t: number) => Math.min(retimePoint(t, runs), duration)
  const comments = job.comments?.flatMap((note) => {
    if (!runs.some(({ start, end }) => start <= note.at && note.at < end)) return []
    const at = point(note.at)
    // Comment IDs are scoped to a clip. Keep them for queued follow-ups.
    return at < duration ? [{ ...note, at }] : []
  })
  const overlays = job.overlays?.flatMap((caption) => {
    const start = point(caption.start)
    const end = point(caption.end)
    return end > start ? [{ ...caption, start, end }] : []
  })
  const mix = job.mix?.flatMap((layer) => {
    const pieces: AudioLayer[] = []
    for (const run of runs) {
      const sourceStart = Math.max(run.start, layer.start)
      const start = point(sourceStart)
      const offset = sourceStart - layer.start
      const length = Math.min(layer.duration - offset, run.end - sourceStart, duration - start)
      // Suppress floating-point residue when decimal cut points coincide.
      if (length < 1e-9) continue
      pieces.push({
        ...layer,
        start,
        trim: layer.trim + offset,
        duration: length,
      })
    }
    if (pieces.length > 1) {
      for (const piece of pieces) piece.id = crypto.randomUUID()
    }
    return pieces
  })
  if (mix && mix.length > 8)
    throw Error('This cut would create more than 8 audio layers. Use fewer cuts or export the mix first.')
  return {
    comments,
    overlays,
    mix,
    sourceVolume: job.sourceVolume,
    sourceMuted: job.sourceMuted,
    ...(job.adjust && { adjust: { ...job.adjust } }),
  }
}
