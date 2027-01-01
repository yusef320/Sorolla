// Model-authored synthesis data only. No URLs, native paths or executable code.
type Layer = {
  wave: 'sine' | 'triangle' | 'noise' | 'saw' | 'square'
  attack: number
  release: number
  notes: number[][]
}
type LegacyScore = {
  style: 'ambient' | 'pulse' | 'cinematic' | 'effects'
  bpm: number
  melody: number[]
  hits: number[]
}

export type MotionScore = { layers: Layer[] } | LegacyScore

function bounded(n: unknown, min: number, max: number, fallback: number) {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

export function motionScore(value: unknown): MotionScore | false {
  if (!value || typeof value !== 'object') return false
  if ('layers' in value && Array.isArray(value.layers)) {
    const layers: Layer[] = []
    let remaining = 512
    // Limit total oscillator time as well as event count. Even many stacked
    // notes cannot force the native helper to render unbounded work.
    let seconds = 480
    for (const layer of value.layers.slice(0, 24)) {
      if (!Array.isArray(layer?.notes)) continue
      const notes: number[][] = []
      for (const note of layer.notes.slice(0, remaining)) {
        if (!Array.isArray(note)) continue
        const [start, duration, hz, gain, endHz] = note
        if (
          !Number.isFinite(start) ||
          start < 0 ||
          start >= 30 ||
          !Number.isFinite(duration) ||
          duration <= 0 ||
          !Number.isFinite(hz) ||
          hz <= 0
        )
          continue
        const length = Math.min(duration, 30 - start)
        if (length > seconds) continue
        const pitch = bounded(hz, 10, 18000, 440)
        notes.push([start, length, pitch, bounded(gain, 0, 1, 0.2), bounded(endHz, 10, 18000, pitch)])
        seconds -= length
        remaining--
      }
      if (notes.length)
        layers.push({
          wave: ['triangle', 'noise', 'saw', 'square'].includes(layer.wave) ? layer.wave : 'sine',
          attack: bounded(layer.attack, 0.002, 30, 0.008),
          release: bounded(layer.release, 0.002, 30, 0.1),
          notes,
        })
    }
    return layers.length ? { layers } : false
  }

  // Retain already-authored takes from the original monophonic score format.
  const { style, bpm, melody, hits } = value as Partial<LegacyScore>
  const numbers = (input: unknown, min: number, max: number) =>
    Array.isArray(input) ? input.slice(0, 64).filter((n) => Number.isFinite(n) && n >= min && n <= max) : []
  const notes = numbers(melody, 36, 90).map(Math.round)
  const accents = numbers(hits, 0, 30)
  if (!notes.length && !accents.length) return false
  return {
    style:
      !notes.length || style === 'effects'
        ? 'effects'
        : style === 'pulse' || style === 'cinematic'
          ? style
          : 'ambient',
    bpm: Math.round(bounded(bpm, 50, 180, 96)),
    melody: notes,
    hits: accents,
  }
}
