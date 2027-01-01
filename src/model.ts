import { looksLikeDeck } from './deck-detection'
import { sameKit } from './system-kit'
import { devicesAllowed } from './device-metrics'
import { legacySlideSize, originalLayout, type DeviceLayout } from './device-layout'
import { subscriptionFor, requiresModelChoice, isMetered } from './provider-options'
import type { Provider } from '../desktop/providers'
import { uid } from './html'
import { preferences } from './preferences'
import { defaultFavorite } from './favorites'
import type { ActivityEvent, TurnOptions } from './provider-options'
import { formats, artifact } from './templates'
import { isPlaceholder } from './start'
import { chatTitle, suggestedTitle, uniqueTitle } from './session-title'
export { chatTitle }
export type Kind = keyof typeof formats
export type PinReply = { body: string; answer: string; provider: string; model: string }
export type Pin = { id: string; target: string; x: number; y: number; body: string; replies?: PinReply[] }
export function answered(pin: Pin) {
  return pin.replies?.at(-1)?.body === pin.body
}
export type DeviceKind = 'iphone' | 'ipad' | 'notch' | 'macbook' | 'none'
export type Board = {
  device?: DeviceKind
  deviceLayout?: DeviceLayout
  id: string
  name: string
  w: number
  h: number
  x: number
  y: number
  html: string
  pins: Pin[]
  sketches?: import('./sketches').Sketch[]
  /** The Design Component this frame renders. `html` is its still. */
  dc?: import('./claude-design/source').DCSource
}
export type CanvasNote = {
  id: string
  x: number
  y: number
  w: number
  size: number
  text: string
  title: boolean
  fill?: string
  /** Original annotation slot, for preserving extra fields on export. */
  source?: number
}
export type Design = {
  /** Canvas annotations are separate from frame artwork and chat comments. */
  canvasNotes?: CanvasNote[]
  /** The rest of an imported Claude Design project, kept for export. */
  claude?: import('./claude-design/source').ClaudeProject
  manualFormat?: boolean
  sourceTake?: string
  updatedAt?: number
  id: string
  useSystem?: boolean
  name: string
  kind: Kind
  frames: Board[]
  heading: string
  duration: number
}
export type Asset = { generated?: string; id: string; name: string; data: string }
export type ClipReference = {
  time: string
  frames: string[]
  track?: 'audio' | 'video'
  note?: string
  metadata?: boolean
}
export type Attachment =
  | {
      kind: 'text'
      id: string
      name: string
      text: string
      videoClip?: string
      clipReference?: ClipReference
    }
  | { kind: 'frame'; id: string; name: string }
  | (Asset & { kind: 'image'; width: number; height: number; palette: string[]; linked: boolean })
export type Style = { name: string; color: string; font: string; background: string }
export type Target = { frame: string; id: string; ids?: string[] }
export type Proposal = {
  changeSummary?: string
  w?: number
  h?: number
  device?: DeviceKind
  before: string
  after: string
  /** The component source on both sides, for a Claude Design artboard. */
  dc?: Partial<Record<'before' | 'after', import('./claude-design/source').DCSource>>
  frame: string
  name: string
}
export type FilePreview = { id: string; name: string; kind: Attachment['kind']; detail: string }
export type Message = {
  /** The design open at submission, even if the chat later switches designs. */
  designId?: string
  /** Accepted as live input to the current reply, not a separate turn. */
  steered?: boolean
  codingChat?: string
  revisedDesign?: string
  files?: FilePreview[]
  imageIds?: string[]
  clipReferences?: ClipReference[]
  videoSource?: string
  videoBrief?: { design: string; requested: number }
  revision?: import('./design-revision').DesignRevision
  motion?: import('./media-types').MotionSource
  motionDuration?: number
  renderId?: string
  /** An explicit reference chosen in New design, scoped to this folder. */
  referenceDesign?: string
  /** A rejected reply cannot become actionable after another edit or undo. */
  skipped?: boolean
  videoMoment?: { clip: string; id: string; at: number; x: number; y: number }
  timeline?: import('./video-proposal').VideoProposal
  filmEdit?: import('./media-types').VideoEditRequest
  mediaReference?: string
  media?: import('./media-types').MediaSuggestion
  setupElevenLabs?: boolean
  options?: TurnOptions
  activity?: ActivityEvent[]
  durationMs?: number
  model?: string
  title?: string
  creation?: Design
  target?: Target
  role: 'user' | 'assistant' | 'error'
  text: string
  context?: string
  proposals?: Proposal[]
  applied?: boolean
  provider?: string
}
export type Chat = {
  coding?: {
    sourceChat?: string
    reviewRequested?: boolean
    worktreeOnly?: boolean
    closed?: boolean
    phase?: import('../desktop/worktree').Review['phase']
    publication?: import('./git-host').Publication
    repositories?: { name: string; branch: string; publication?: import('./git-host').Publication }[]
    branch?: string
    turns?: import('../desktop/agent-conversation').CodingTurn[]
  }
  referenceDesign?: string
  designId?: string
  options?: TurnOptions
  renamed?: boolean
  /** Nothing made yet. 'auto' leaves the format to the model. */
  creating?: Kind | 'auto'
  /** Everything this conversation has made or worked on. designId is the one open now. */
  designs?: string[]
  device?: DeviceKind
  /** Dimensions the new design was asked for, when they differ from its format. */
  size?: [number, number]
  followSystem?: boolean
  id: string
  /** Messages before this index are history from prior workspaces. */
  historyThrough?: number
  attachments?: Attachment[]
  name: string
  provider: Provider
  model: string
  messages: Message[]
  draft: string
  /** Text for manual recovery only. Delivery context never survives a relaunch. */
  savedFollowUps?: { id: string; text: string }[]
}
export type Brand = {
  kit?: import('./system-kit').SystemKit
  name: string
  background: string
  foreground: string
  accent: string
  font: string
  heading: string
  radius: number
  spacing: number
  follow: boolean
}
export type DesignState = { brand?: Brand; designs: Design[]; assets: Asset[]; styles: Style[] }
// Private editor state lives outside DesignState and the exported project snapshot.
export type SystemConversation = {
  brief: string
  savedFollowUps?: { id: string; text: string }[]
  turns: {
    title?: string
    id: string
    role: 'user' | 'assistant'
    text: string
    problem?: boolean
    provider?: string
    modelName?: string
    extras?: string[]
    ms?: number
    preview?: { path: string; name: string }
    changes?: import('./system-files').Change[]
  }[]
}
export type SystemEditor = SystemConversation & {
  threads: SystemConversation[]
  route: import('./provider-options').TurnRoute
  draft?: { files: import('./system-files').SystemFiles; name: string; follow: boolean }
}

export type Workspace = {
  unfiled?: boolean
  systemEditor?: SystemEditor
  projectSystem?: boolean
  activeVideo?: Record<string, string>
  versions?: import('./versions').VersionLog
  media?: import('./media-types').MediaJob[]
  designThreads?: Record<string, string>
  hidden?: string[]
  id: string
  name: string
  data: DesignState
  active: string
  chats: Chat[]
  thread: string
}
export const defaultProjectName = 'Local'
export type Project = {
  systemEditor?: SystemEditor
  brand?: Brand
  storage?: 'local' | 'file'
  // Legacy on-disk snapshot key. Never reuse another file for these projects.
  areaId?: string
  id: string
  path: string
  name: string
  workspaces: Workspace[]
}
export type SavedSystem = { id: string; brand: Brand }
export type State = {
  systems?: SavedSystem[]
  version: 1
  welcome?: number
  examplesVersion?: number
  /** Set once after untouched bundled samples left the library. */
  samplesRemoved?: number
  projects: Project[]
  current: string
}
export function chat(provider?: Provider, model?: string): Chat {
  const favorite = provider === undefined && model === undefined ? defaultFavorite() : undefined
  return {
    id: uid(),
    name: 'New chat',
    provider: favorite?.provider || provider || preferences().defaultProvider || 'Codex',
    model: favorite?.model ?? model ?? '',
    ...(favorite?.options && { options: { ...favorite.options } }),
    messages: [],
    draft: '',
  }
}
export function workspace(name: string, d = artifact('free', 'Untitled')): Workspace {
  const c = chat()
  c.designId = d.id
  return {
    id: uid(),
    name,
    data: {
      designs: [d],
      assets: [],
      styles: [
        { name: 'Forma', color: '#21201e', background: '#ff4c1b', font: 'Helvetica Neue' },
        { name: 'Paper', color: '#21201e', background: '#f4f1e7', font: 'Georgia' },
      ],
    },
    active: d.id,
    chats: [c],
    thread: c.id,
  }
}
// Standalone conversations live in the local library, never in a linked
// project's snapshot. Identity is independent of user-defined folder names.
export function unfiledWorkspace(state: State) {
  let local = state.projects.find((p) => !p.path && !p.areaId)
  if (!local) {
    local = { id: uid(), name: defaultProjectName, path: '', workspaces: [] }
    state.projects.push(local)
  }
  const found = local.workspaces.find((space) => space.unfiled)
  if (found) return found
  const space = workspace('No project')
  space.unfiled = true
  local.workspaces.push(space)
  return space
}

export function initial(): State {
  const w = workspace('Studio')
  return {
    version: 1,
    welcome: 2,
    // Both mark the library as settled, so neither this version nor an older
    // one adds or looks for bundled samples in it.
    examplesVersion: 1,
    samplesRemoved: 0,
    systems: [],
    projects: [{ id: uid(), name: defaultProjectName, path: '', workspaces: [w] }],
    current: w.id,
  }
}

const untouched = (c: Chat) =>
  !c.coding && !c.messages.length && !c.draft.trim() && !c.attachments?.length && !c.creating
export const blank = (design: Design) =>
  isPlaceholder(design) && design.frames.every((f) => /<body[^>]*>\s*<\/body>/i.test(f.html))
// A conversation about an empty canvas is still work. Keep showing it.
export function atStart(design: Design, c: Chat) {
  return blank(design) && untouched(c)
}
// The first real design takes the placeholder's place, along with its empty chat.
export function replacePlaceholder(w: Workspace) {
  for (const d of w.data.designs.filter(blank)) {
    const chats = w.chats.filter((c) => c.designId === d.id)
    if (d.id === w.active || !chats.every(untouched)) continue
    w.data.designs = w.data.designs.filter((x) => x !== d)
    w.chats = w.chats.filter((c) => c.id === w.thread || !chats.includes(c))
    w.hidden = w.hidden?.filter((id) => id !== d.id)
    delete w.designThreads?.[d.id]
  }
}

// Redo brings a design back in place of the start. Its empty chat goes too.
export function dropStartChats(w: Workspace, before: Design[]) {
  const gone = before.filter((d) => blank(d) && !w.data.designs.some((x) => x.id === d.id))
  w.chats = w.chats.filter(
    (c) => c.id === w.thread || !untouched(c) || !gone.some((d) => d.id === c.designId),
  )
}

/** One conversation can make several designs. It follows whichever is open. */
export const covers = (c: Chat, design: string) => c.designId === design || !!c.designs?.includes(design)
export function attachChat(w: Workspace, id: string) {
  const thread = w.chats.find((c) => c.id === id)
  if (!thread) return
  thread.designId = w.active
  w.thread = id
  if (thread.coding) delete thread.coding.closed
  if (!thread.creating && !thread.coding) {
    w.designThreads ??= {}
    w.designThreads[w.active] = id
  }
}
// A paid selection is scoped to its original chat. New conversations
// inherit the subscription route and leave model choice to the normal picker.
export function inheritedModel(source: Chat) {
  return isMetered(source.provider) || requiresModelChoice(source.provider, source.model)
    ? ''
    : source.model
}

export function startRelatedChat(w: Workspace, source: Chat) {
  const thread = startChat(w, subscriptionFor(source.provider), inheritedModel(source))
  if (thread.provider === source.provider && thread.model === source.model)
    thread.options = source.options && { ...source.options }
  return thread
}

export function codingSource(w: Workspace, thread: Chat) {
  const id = thread.coding?.sourceChat
  const design = thread.designId
  return id && design
    ? w.chats.find((c) => c.id === id && !c.coding && !c.creating && covers(c, design))
    : undefined
}

export function startCodingChat(w: Workspace, design: Design) {
  const source = w.chats.find((c) => c.id === w.thread)
  const next =
    source && !isMetered(source.provider) ? chat(source.provider, inheritedModel(source)) : chat()
  if (source && next.provider === source.provider && next.model === source.model && source.options)
    next.options = { ...source.options }
  const origin = source?.coding ? codingSource(w, source) : source
  next.coding = { sourceChat: origin && covers(origin, design.id) ? origin.id : undefined }
  const subject = design.name
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 100)
  next.draft = `Build ${subject || 'this design'} from the selected frames.
Reuse existing components and navigation.
Run tests and capture screenshots.`
  const sessionTitle =
    source && !source.coding && source.designId === design.id ? suggestedTitle(source.name) : undefined
  next.name = uniqueTitle(
    w.chats.filter((c) => c.coding),
    next.id,
    sessionTitle || subject || 'Coding session',
  )
  next.designId = design.id
  // Prepend once. Shifting every old index through an Immer draft makes
  // opening a chat increasingly expensive in long-lived workspaces.
  w.chats = [next, ...w.chats]
  activateDesign(w, design.id, next.id)
  return next
}

export function startChat(w: Workspace, provider?: Provider, model?: string) {
  const prev = w.chats.find((c) => c.id === w.thread)
  const name =
    provider || preferences().defaultProvider || (prev ? subscriptionFor(prev.provider) : undefined)
  const next =
    provider === undefined && model === undefined && defaultFavorite()
      ? chat()
      : chat(name, model ?? (prev && name === prev.provider ? inheritedModel(prev) : ''))
  next.designId = w.active
  w.chats = [next, ...w.chats]
  attachChat(w, next.id)
  return next
}
export function activateDesign(w: Workspace, id: string, threadID?: string) {
  if (!w.data.designs.some((d) => d.id === id)) return
  w.active = id
  if (w.hidden?.includes(id)) w.hidden = w.hidden.filter((i) => i !== id)
  const preferred = threadID ?? w.designThreads?.[id]
  const found =
    w.chats.find((c) => c.id === preferred && (threadID || (!c.creating && !c.coding && covers(c, id)))) ??
    w.chats.find((c) => !c.creating && !c.coding && c.designId === id) ??
    w.chats.find((c) => !c.creating && !c.coding && covers(c, id))
  if (found) attachChat(w, found.id)
  else startChat(w)
}
export function activateChat(w: Workspace, threadID: string) {
  const thread = w.chats.find((c) => c.id === threadID)
  if (!thread) return
  const design = w.data.designs.find((d) => d.id === thread.designId)
  activateDesign(w, design?.id ?? w.active, threadID)
}

const matches = (a: Brand, b: Brand) =>
  sameKit(a.kit, b.kit) &&
  Object.entries(a).every(([key, v]) => key === 'kit' || v === b[key as keyof Brand])
export function collectSystem(s: State, brand: Brand, id?: string) {
  const collection = (s.systems ??= [])
  const existing = collection.find((x) => (id ? x.id === id : matches(x.brand, brand)))
  if (existing) {
    if (id) existing.brand = { ...brand }
    return existing.id
  }
  const entry = { id: uid(), brand: { ...brand } }
  collection.unshift(entry)
  return entry.id
}

// Keep the old starter and every edit as a separate, closed study. Never replace
// a user's own active design or apply the welcome migration to repository work.
export function migrate(state: State) {
  let upgraded = false
  // Projects already own their folders and chats. Drop only the old grouping.
  if ('areas' in state) {
    Reflect.deleteProperty(state, 'areas')
    upgraded = true
  }
  for (const p of state.projects) {
    // Older versions automatically wrote a hidden snapshot. File copies now require opt-in.
    if ('onDisk' in p) {
      Reflect.deleteProperty(p, 'onDisk')
      upgraded = true
    }
    if (!p.path && ['Personal', 'On this Mac', 'My workspace'].includes(p.name)) {
      p.name = defaultProjectName
      upgraded = true
    }
    if (p.areaId && (!p.path || p.areaId === 'personal')) {
      delete p.areaId
      upgraded = true
    }
  }
  for (const system of state.systems ?? []) {
    if ('areaId' in system) {
      Reflect.deleteProperty(system, 'areaId')
      upgraded = true
    }
  }
  if (!state.systems && state.projects.some((p) => p.workspaces.some((w) => w.data.brand))) {
    state.systems = []
    for (const p of state.projects)
      for (const w of p.workspaces) if (w.data.brand) collectSystem(state, w.data.brand)
    upgraded = true
  }
  for (const project of state.projects) {
    for (const w of project.workspaces) {
      for (const design of w.data.designs) {
        if (
          design.kind === 'website' &&
          design.claude &&
          !design.manualFormat &&
          design.frames.every((f) => !f.deviceLayout && (!f.device || f.device === 'none')) &&
          looksLikeDeck(design.name, design.frames)
        ) {
          design.kind = 'slides'
          upgraded = true
        }
        if (devicesAllowed(design.kind)) continue
        for (const frame of design.frames) {
          if (frame.deviceLayout) {
            Object.assign(frame, originalLayout(frame))
            delete frame.deviceLayout
          } else if (design.kind === 'slides' && w.versions) {
            const history = w.versions.items.filter((v) => v.design === design.id && v.frame === frame.id)
            const prior = legacySlideSize(frame, history)
            if (prior) Object.assign(frame, prior)
            else if (!frame.device) continue
          } else if (!frame.device) {
            continue
          }
          delete frame.device
          upgraded = true
        }
      }
    }
  }
  if (state.welcome === 2) return upgraded
  state.welcome = 2
  for (const project of state.projects) {
    for (const w of [...project.workspaces]) {
      for (const c of w.chats) {
        if (c.coding?.phase === 'running' || c.coding?.phase === 'publishing') c.coding.phase = 'stopped'
        c.designId ??= w.active
        const first = c.messages.find((m) => m.role === 'user')
        if (!c.renamed && first && c.name === first.text.slice(0, 42)) c.name = chatTitle(first.text)
      }
      attachChat(w, w.thread)
      const sample = w.data.designs[0]
      if (
        project.path ||
        w.name !== 'Travel studio' ||
        sample?.kind !== 'website' ||
        !sample.name.endsWith(' · Plan the whole trip')
      )
        continue
      sample.name = 'Website study'
      w.name = 'Previous work'
      if (w.data.styles[0]?.background === '#ff7454') w.data.styles[0].name = 'Coral'
      if (w.active !== sample.id) w.hidden = [...new Set([...(w.hidden ?? []), sample.id])]
      const studio = workspace('Studio')
      project.workspaces.unshift(studio)
      if (state.current === w.id && w.active === sample.id) state.current = studio.id
    }
  }
  return true
}
