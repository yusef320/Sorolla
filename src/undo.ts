import type { Design, DesignState } from './model'

// Every design keeps its own order of steps inside the folder's history.
// Undoing in one tab must never rewrite a design in another, or drop work
// that was added outside the history, such as a video project or attachment.
export type Step = { before: DesignState; after: DesignState; from: string; to: string }

const find = (data: DesignState, id: string) => data.designs.find((d) => d.id === id)

// Steps are immutable. Checking the same history while switching tabs or
// invalidating a redo stack should not rescan every design for every ID.
const changes = new WeakMap<Step, Set<string>>()
function touched(step: Step) {
  const cached = changes.get(step)
  if (cached) return cached
  const { before, after } = step
  const ids = new Set<string>()
  if (before.designs !== after.designs) {
    const old = new Map(before.designs.map((d) => [d.id, d]))
    for (const d of after.designs) {
      if (old.get(d.id) !== d) ids.add(d.id)
      old.delete(d.id)
    }
    for (const id of old.keys()) ids.add(id)
  }
  changes.set(step, ids)
  return ids
}
export const overlaps = (a: Step, b: Step) => {
  const ids = touched(b)
  if (!ids.size) return true
  for (const id of touched(a)) if (ids.has(id)) return true
  return false
}

/** The step without one design, or nothing if that design was all it changed. */
export function forget(step: Step, id: string): Step | undefined {
  const ids = touched(step)
  if (!find(step.before, id) && !find(step.after, id)) return step
  if (ids.size === 1 && ids.has(id)) return
  const strip = (data: DesignState) => ({ ...data, designs: data.designs.filter((d) => d.id !== id) })
  const before = strip(step.before)
  const after = strip(step.after)
  if (!before.designs.length || !after.designs.length) return
  return {
    before,
    after,
    from: step.from === id ? before.designs[0].id : step.from,
    to: step.to === id ? after.designs[0].id : step.to,
  }
}

/** The latest step visible from this design, or one that brings a design back. */
export function nextStep(steps: Step[], live: DesignState, active: string, redo: boolean) {
  return steps.findLastIndex((step) => {
    const ids = touched(step)
    const target = redo ? step.after : step.before
    if (!ids.size || ids.has(active)) return true
    for (const id of ids) if (find(target, id) && !find(live, id)) return true
    return false
  })
}

export function applyStep(step: Step, live: DesignState, active: string, redo: boolean): DesignState {
  const [source, target] = redo ? [step.before, step.after] : [step.after, step.before]
  const ids = touched(step)
  let designs: Design[] = live.designs.flatMap((d) => {
    if (!ids.has(d.id)) return [d]
    // Another design in this step may have moved on. Leave its newer work.
    if (d.id !== active && d !== find(source, d.id)) return [d]
    return find(target, d.id) ?? []
  })
  target.designs.forEach((d, i) => {
    if (ids.has(d.id) && !find(live, d.id)) designs.splice(i, 0, d)
  })
  if (!designs.length) designs = target.designs
  const added = source.assets.filter((a) => !target.assets.some((b) => b.id === a.id))
  const used = (id: string) =>
    designs.some(
      (d) =>
        d.frames.some((f) => f.html.includes('@asset(' + id + ')')) ||
        Object.values(d.claude?.files ?? {}).some((file) => file.asset === id),
    )
  const drop = new Set(added.map((a) => a.id).filter((id) => !used(id)))
  const missing = target.assets.filter(
    (a) => !source.assets.some((b) => b.id === a.id) && !live.assets.some((b) => b.id === a.id),
  )
  return {
    ...live,
    designs,
    assets:
      drop.size || missing.length
        ? [...live.assets.filter((a) => !drop.has(a.id)), ...missing]
        : live.assets,
    styles: source.styles === target.styles ? live.styles : target.styles,
  }
}
