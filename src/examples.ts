import { deviceMetrics } from './device-metrics'
import { uid } from './html'
import {
  activateDesign,
  defaultProjectName,
  workspace,
  type Chat,
  type Design,
  type State,
  type Workspace,
} from './model'
import type { MediaJob } from './media-types'
import { isPlaceholder } from './start'
import { artifact, demoDeck } from './templates'

function websiteExample() {
  const site = artifact('website', 'Website')
  // Keep the template's frame order intact. Book a seat, Reserve a seat and
  // Back to Forma use one-based links to the next screens in the same design.
  const [desktop, phone] = site.frames
  desktop.device = 'macbook'
  phone.device = 'notch'
  const right = desktop.x + desktop.w + (deviceMetrics(desktop)?.outset.right ?? 0)
  const offset = Math.max(0, right + 80 + (deviceMetrics(phone)?.outset.left ?? 0) - phone.x)
  for (const screen of site.frames) {
    if (screen.y !== phone.y || screen === desktop) continue
    screen.x += offset
    if (screen.w === phone.w) screen.device = phone.device
  }
  return site
}

const bundledClip = '5c2ada8c-1280-47c0-aa80-47eec1a72936'
function sampleClip(video: Design, clip: { id: string; size: number }): MediaJob {
  return {
    id: clip.id,
    kind: 'video',
    design: video.id,
    frame: video.frames[0].id,
    stage: 'ready',
    created: Date.now(),
    duration: video.duration,
    local: { name: 'Studio loop.mp4', size: clip.size, converted: false },
    prompt: '',
    overlays: [
      {
        id: uid(),
        text: 'After hours',
        x: 0.18,
        y: 0.17,
        start: 0,
        end: 2.5,
        size: 6,
        align: 'left',
        color: '#ffffff',
        bold: true,
        background: false,
      },
    ],
  }
}
function sampleDesigns() {
  const video = artifact('video', 'Studio loop')
  video.duration = 5
  return [
    demoDeck(),
    artifact('prototype', 'Sessions'),
    websiteExample(),
    artifact('motion', 'Motion'),
    video,
  ]
}

// Samples arrive only on request, in a folder of their own.
export function addSamples(state: State, clip?: { id: string; size: number }) {
  let personal = state.projects.find((p) => !p.path)
  if (!personal) {
    personal = {
      id: uid(),
      name: defaultProjectName,
      path: '',
      workspaces: [],
    }
    state.projects.push(personal)
  }
  const names = new Set(personal.workspaces.map((w) => w.name))
  let name = 'Samples'
  for (let i = 2; names.has(name); i++) name = 'Samples ' + i
  const designs = sampleDesigns()
  const video = designs.pop()!
  const folder = workspace(name, designs[0])
  folder.data.designs = designs
  // Without its footage the video sample would open as an empty project.
  if (clip) {
    designs.push(video)
    folder.media = [sampleClip(video, clip)]
    folder.activeVideo = { [video.id]: clip.id }
  }
  personal.workspaces.push(folder)
  state.current = folder.id
}

// Compare everything except generated IDs and the positions that opening a
// frame can settle. A key one side lacks counts as different unless undefined.
const generatedId = /data-s="[0-9a-f]{8}-[0-9a-f]{3}"/g
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a === 'string' && typeof b === 'string')
    return a.replace(generatedId, 'data-s') === b.replace(generatedId, 'data-s')
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(left[key], right[key]))
}
const withoutIds = ({ id, ...design }: Design) => ({
  ...design,
  frames: design.frames.map(({ id, x, y, ...frame }) => ({
    ...frame,
    pins: frame.pins.map(({ id, ...pin }) => pin),
  })),
})
const withoutLinks = ({ id, design, frame, created, overlays, ...job }: MediaJob) => ({
  ...job,
  local: job.local && { ...job.local, size: 0 },
  overlays: overlays?.map(({ id, ...layer }) => layer),
})
const unused = (c: Chat) =>
  !c.messages.length &&
  !c.draft &&
  !c.attachments?.length &&
  !c.renamed &&
  !c.creating &&
  !c.referenceDesign

/** The untouched samples of a folder. Any sign of use, or doubt, leaves one out. */
function pristine(w: Workspace, templates: Design[]) {
  const matches = w.data.designs.filter(
    (d) => !d.updatedAt && templates.some((t) => same(withoutIds(d), withoutIds(t))),
  )
  // Media the user added while only looking at samples belongs to no design.
  const others = JSON.stringify(w.data.designs.filter((d) => !matches.includes(d)))
  if (w.data.assets.some((a) => !others.includes(a.id))) return []
  return matches.filter((d) => {
    const chats = w.chats.filter(
      (c) => !c.designId || c.designId === d.id || w.designThreads?.[d.id] === c.id,
    )
    if (!chats.every(unused)) return false
    const jobs = (w.media ?? []).filter((job) => job.design === d.id)
    if (d.kind === 'video') {
      const [job] = jobs
      const clip = { id: bundledClip, size: 0 }
      if (jobs.length !== 1 || job.id !== bundledClip) return false
      if (!same(withoutLinks(job), withoutLinks(sampleClip(d, clip)))) return false
      if ((w.activeVideo?.[d.id] ?? job.id) !== job.id) return false
    } else if (jobs.length) return false
    // A version, a request made from this design, an attached frame or a video
    // based on it. All of them name the design or one of its frames.
    const elsewhere = JSON.stringify([
      w.versions?.items,
      w.chats.filter((c) => !chats.includes(c)),
      w.media?.filter((job) => !jobs.includes(job)),
      w.data.designs.filter((x) => x !== d),
    ])
    return ![d.id, ...d.frames.map((f) => f.id), ...jobs.map((j) => j.id)].some((id) =>
      elsewhere.includes(id),
    )
  })
}

const latest = (designs: Design[]) =>
  designs.reduce<Design | undefined>(
    (best, d) => (!best || (d.updatedAt ?? 0) > (best.updatedAt ?? 0) ? d : best),
    undefined,
  )

/**
 * Earlier versions filled every library with samples. Take back the ones that
 * were never used. Runs once and returns how many left.
 */
export function clearSamples(state: State) {
  if (state.samplesRemoved !== undefined) return 0
  const templates = sampleDesigns()
  const folders = state.projects.flatMap((p) => p.workspaces)
  let removed = 0
  let emptied = false
  for (const w of folders) {
    const gone = pristine(w, templates)
    if (!gone.length) continue
    removed += gone.length
    const ids = new Set(gone.map((d) => d.id))
    w.data.designs = w.data.designs.filter((d) => !ids.has(d.id))
    w.chats = w.chats.filter((c) => !ids.has(c.designId ?? ''))
    w.media = w.media?.filter((job) => !ids.has(job.design))
    w.hidden = w.hidden?.filter((id) => !ids.has(id))
    for (const id of ids) {
      delete w.designThreads?.[id]
      delete w.activeVideo?.[id]
    }
    if (!w.data.designs.length) {
      w.data.designs.push(artifact('free', 'Untitled'))
      if (w.id === state.current) emptied = true
    }
    if (ids.has(w.active) || !w.chats.some((c) => c.id === w.thread)) {
      const open = w.data.designs.filter((d) => !w.hidden?.includes(d.id))
      const next =
        w.data.designs.find((d) => d.id === w.active) ?? latest(open.length ? open : w.data.designs)!
      activateDesign(w, next.id)
    }
  }
  // Open on the latest work in this workspace rather than an emptied folder.
  if (emptied) {
    const designs = folders.flatMap((w) => w.data.designs.filter((d) => !isPlaceholder(d)))
    const target = latest(designs)
    const home = folders.find((w) => target && w.data.designs.includes(target))
    if (home) {
      state.current = home.id
      activateDesign(home, target!.id)
    }
  }
  state.examplesVersion = 1
  state.samplesRemoved = removed
  return removed
}
