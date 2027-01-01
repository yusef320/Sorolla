import { parse } from '../html'
import type { Asset, Board, Design, Workspace } from '../model'
import { reconcile, type EditPlan } from './edit'
import { renderStill, type Still } from './render'
import { closure, componentPath, parseSource, dc, type DCSource } from './source'

// The rendered still and the component source change together, in one undo
// step. The edit shows at once; a moment later the artboard is drawn again
// from its source so repeated rows, bound values and links all agree.

type Store = {
  read: (folder: string) => { data: Workspace['data'] } | undefined
  write: (folder: string, fn: (w: Workspace) => void) => void
  notice: (message: string) => void
}
type Job = { design: string; frames: Set<string>; plans: { frame: string; plan: EditPlan }[] }
export type Synced = { apply: (w: Workspace) => void; settle: () => Promise<void> }

const links = (source: string) =>
  parseSource(source).elements.some((n) => n.name === 'a' || !!dc.attrOf(n, 'data-go'))

export function syncSources(
  before: Workspace,
  after: Workspace,
  store: Store,
  { follow = true } = {},
): Synced | undefined {
  const jobs: Job[] = []
  const sourcesNext = new Map<string, Map<string, DCSource>>()
  const claudes = new Map<string, NonNullable<Design['claude']>>()
  const messages = new Set<string>()
  const oldDesigns = new Map(before.data.designs.map((d) => [d.id, d]))
  for (const design of after.data.designs) {
    const old = oldDesigns.get(design.id)
    if (!old || old === design || !design.frames.some((f) => f.dc)) continue
    const oldFrames = new Map(old.frames.map((f) => [f.id, f]))
    const next = new Map<string, DCSource>()
    const working: Design = { ...design, frames: design.frames.map((f) => ({ ...f })) }
    const taken = new Set<string>()
    // Deleting an artboard that others import keeps its file as a component.
    const present = new Set(working.frames.map((f) => f.dc?.path))
    for (const { dc: gone } of old.frames) {
      if (!gone || present.has(gone.path) || design.claude?.files[gone.path]) continue
      const files = { ...working.claude?.files, [gone.path]: { text: gone.source } }
      const uses = working.frames.some(
        (f) => f.dc && Object.hasOwn(closure({ ...working, claude: { files } }, f.dc.path), gone.path),
      )
      if (uses) working.claude = { ...working.claude, files }
    }
    for (const frame of working.frames) {
      if (!frame.dc) continue
      const path = frame.dc.path
      if (taken.has(path)) {
        // A duplicated frame is a file of its own, and a copy starts where it lands.
        const { origin: _, ...rest } = frame.dc
        frame.dc = {
          ...rest,
          path: componentPath(frame.name, [...taken, ...working.frames.flatMap((f) => f.dc?.path ?? [])]),
        }
        next.set(frame.id, frame.dc)
      }
      taken.add(frame.dc.path)
    }
    const order = {
      before: old.frames.map((f) => f.dc?.path),
      after: working.frames.map((f) => f.dc?.path),
    }
    const reordered = order.before.join('\n') !== order.after.join('\n')
    const job: Job = { design: design.id, frames: new Set(), plans: [] }
    const changed = new Set<string>()
    for (const frame of working.frames) {
      if (!frame.dc) continue
      const was = oldFrames.get(frame.id)
      if (!was) {
        if (next.has(frame.id) || reordered) job.frames.add(frame.id)
        continue
      }
      if (was.dc?.source !== frame.dc.source) {
        changed.add(frame.dc.path)
        continue
      }
      if (was.html === frame.html || !follow) {
        if (reordered && links(frame.dc.source)) job.frames.add(frame.id)
        if (was.html !== frame.html || was.w !== frame.w || was.h !== frame.h) job.frames.add(frame.id)
        continue
      }
      const plan = reconcile(was.html, frame.html, frame.dc.path, working, order)
      for (const message of [...plan.problems, ...plan.notes]) messages.add(message)
      job.plans.push({ frame: frame.id, plan })
      job.frames.add(frame.id)
      for (const [path, file] of plan.files()) {
        changed.add(path)
        const target = working.frames.find((f) => f.dc?.path === path)
        if (target) {
          target.dc = { ...target.dc!, ...file }
          next.set(target.id, target.dc)
        } else if (working.claude?.files[path]) {
          working.claude = {
            ...working.claude,
            files: { ...working.claude.files, [path]: { text: file.source } },
          }
        }
      }
    }
    if (changed.size)
      for (const frame of working.frames)
        if (frame.dc && Object.keys(closure(working, frame.dc.path)).some((path) => changed.has(path)))
          job.frames.add(frame.id)
    if (next.size || working.claude !== design.claude) sourcesNext.set(design.id, next)
    const claude = working.claude !== design.claude ? working.claude : undefined
    if (job.frames.size || next.size || claude) jobs.push(job)
    if (claude) claudes.set(design.id, claude)
  }
  if (!jobs.length) return
  if (messages.size) store.notice([...messages].join(' '))
  return {
    apply(w) {
      for (const design of w.data.designs) {
        for (const frame of design.frames) {
          const source = sourcesNext.get(design.id)?.get(frame.id)
          if (source) frame.dc = source
        }
        const claude = claudes.get(design.id)
        if (claude) design.claude = claude
      }
    },
    async settle() {
      for (const job of jobs) await settle(before.id, job, store)
    },
  }
}

/** The same picture, however its styles happen to be written. */
export function sameStill(a: string, b: string) {
  if (a === b) return true
  const canon = (html: string) => {
    const doc = parse(html)
    for (const el of doc.querySelectorAll<HTMLElement>('[style]')) {
      const text = el.style.cssText
      if (text) el.setAttribute('style', text)
      else el.removeAttribute('style')
    }
    for (const br of doc.querySelectorAll('br')) br.removeAttribute('data-s')
    doc.normalize()
    return doc
  }
  return canon(a).isEqualNode(canon(b))
}

const lines = (el: Element) =>
  Array.from(el.childNodes, (n) => (n.nodeName === 'BR' ? '\n' : n.textContent)).join('')
const compact = (s: string) => s.replace(/\s+/g, ' ').trim()
function met(html: string, { id, name, value }: EditPlan['choices'][number]['expect']) {
  const el = parse(html).querySelector('[data-s="' + CSS.escape(id) + '"]')
  if (!el) return false
  return name ? el.getAttribute(name) === value : compact(lines(el)) === compact(value)
}

async function settle(folder: string, job: Job, store: Store) {
  const find = () => store.read(folder)?.data.designs.find((d) => d.id === job.design)
  const design = find()
  const assets = store.read(folder)?.data.assets
  if (!design || !assets) return
  let working: Design = { ...design, frames: design.frames.map((f) => ({ ...f })) }
  const failures = new Set<string>()
  const changedSources = new Set<string>()
  for (const { frame: id, plan } of job.plans) {
    if (!plan.choices.length) continue
    // Try each place a value may live until the still shows what was typed.
    const picks = plan.choices.map(() => 0)
    const attempt = () => {
      const files = plan.files(picks)
      const next = {
        ...working,
        frames: working.frames.map((f) => {
          const file = f.dc && files.get(f.dc.path)
          return file ? { ...f, dc: { ...f.dc!, ...file } } : f
        }),
      }
      return next
    }
    for (let i = 0; i < picks.length; i++) {
      for (;;) {
        const trial = attempt()
        const frame = trial.frames.find((f) => f.id === id)
        if (!frame) return
        const still = await renderStill(trial, frame, assets as Asset[])
        if (still.failed || met(still.html, plan.choices[i].expect)) break
        if (++picks[i] >= plan.choices[i].options.length) {
          failures.add(
            'That value is worked out by the design’s logic, so it was kept. Ask for the change in chat, or edit the source.',
          )
          break
        }
      }
    }
    if (picks.some(Boolean)) {
      // The first choice was applied with the edit. Replace it everywhere.
      const files = plan.files(picks)
      const first = plan.files()
      const original = plan.files(picks.map(() => -1))
      working = {
        ...working,
        frames: working.frames.map((f) => {
          if (!f.dc) return f
          const file = files.get(f.dc.path) ?? original.get(f.dc.path)
          const was = first.get(f.dc.path)
          if (!file && !was) return f
          changedSources.add(f.id)
          return { ...f, dc: { ...f.dc, ...(file ?? plan.untouched(f.dc.path)) } }
        }),
      }
      for (const f of working.frames) if (changedSources.has(f.id)) job.frames.add(f.id)
    }
  }
  const results = await Promise.all(
    working.frames
      .filter((f) => f.dc && job.frames.has(f.id))
      .map(async (frame) => [frame, await renderStill(working, frame, assets as Asset[])] as const),
  )
  const live = new Map(find()?.frames.map((f) => [f.id, f]))
  const start = new Map(design.frames.map((f) => [f.id, f]))
  const ready = results.filter(([frame]) => {
    const now = live.get(frame.id)
    const then = start.get(frame.id)!
    // A newer edit has its own pass.
    return now && now.html === then.html && now.dc?.source === then.dc?.source
  })
  for (const [frame, still] of ready) if (still.failed) failures.add(frame.name + ': ' + still.failed)
  const moved = ready.filter(
    ([frame, still]) => changedSources.has(frame.id) || !sameStill(frame.html, still.html),
  )
  if (moved.length)
    store.write(folder, (w) => {
      const target = w.data.designs.find((d) => d.id === job.design)
      if (target) commit(w, target, moved, changedSources)
    })
  if (failures.size) store.notice([...failures].join(' '))
}

function commit(
  w: Workspace,
  design: Design,
  results: (readonly [Board, Still])[],
  changed: ReadonlySet<string>,
) {
  for (const [frame, still] of results) {
    const target = design.frames.find((f) => f.id === frame.id)
    if (!target) continue
    target.html = still.html
    if (changed.has(frame.id)) target.dc = frame.dc
    own(w, design, still)
  }
}
/** Keep the assets a still brought in from the project's files. */
export function own(w: Pick<Workspace, 'data'>, design: Design, still: Still) {
  for (const { path, asset } of still.assets) {
    const file = design.claude?.files[path]
    if (!file || file.asset) continue
    w.data.assets.push(asset)
    file.asset = asset.id
  }
}
