import { sketchReferences, sketchPreview, sketchGuide, sketchCount } from './sketches'
import { codingIntent, codingLaunches } from './coding-handoff'
import { codingQueues } from './coding-queue'
import { recordActivity } from './activity-events'
import { childActivity, delegation, runTeam, stopChildren, workerRoute } from './subagents'
import { rememberModel } from './recent-models'
import { queueMotion } from './motion-jobs'
import { addFilmTake, renderFilmEdit, stopChatTurn } from './film-session'
import { editLabel } from './film-plan'
import {
  chatImageAssets,
  mediaFrame,
  scheduleChatImage,
  scheduleMedia,
  waitForImage,
  stopJob,
} from './media-queue'
import {
  artworkPreview,
  imagePreview,
  previewPrompt,
  layoutPrompt,
  usesGeneratedImage,
} from './image-layout'
import { wantsVideo } from './motion-source'
import { applyIncomingRevision } from './design-revision'
import { artifact } from './templates'
import { acceptChanges, openInChat, patchScreens } from './chat-edits'
import { polishPrompt, unslopPrompt } from './unslop'
import type { VideoComment, MediaJob, ImageModel } from './media-types'
import { filePreview } from './attachments'
import { renderedViews } from './rendered-views'
import { effectiveModel, requiresModelChoice, textOnly } from './provider-options'
import { update, current, chatContext, editFolder, cleanError, notice } from './store'
import type { ActivityEvent, ProviderStatus, TurnRoute } from './provider-options'
import { nameSession, needsTitle, uniqueTitle } from './session-title'
import {
  startChat,
  startCodingChat,
  attachChat,
  activateDesign,
  chat,
  type Target,
  type Attachment,
  type Chat,
  type Asset,
  type Message,
  type Pin,
  type Workspace,
} from './model'
import { preferences } from './preferences'
import { measure, type Measurement } from './measure'
import { resolveSources } from './claude-design/chat'
import { buildPrompt, describeContext, mediaBrief, parseAnswer } from './assistant'
import { askWithProject } from './project-chat'
import { folderChatSearch } from './related-chats'
import { inferMedia, allowsChatImage } from './media-types'
import { systemProgress, type SystemProgress } from './system-progress'
let catalogs: Record<string, ProviderStatus> = {}
const knownProviders = new Set<string>()
// A provider missing from a newer snapshot is no longer a confirmed route.
// The first status check can still be in progress when a chat opens.
export function unavailable(provider: string) {
  return knownProviders.has(provider) && !catalogs[provider]?.available
}
if (typeof window !== 'undefined')
  window.addEventListener('provider-info', (e) => {
    catalogs = (e as CustomEvent).detail || {}
    for (const name of Object.keys(catalogs)) knownProviders.add(name)
    for (const [chat, queue] of queuedMessages) {
      for (const item of queue.items) {
        const ctx = chatContext(item.folder, chat, item.design)
        if (ctx && item.route === route(ctx.c)) item.identity ??= catalogs[ctx.c.provider]?.identity
      }
      const reason = blocked(queue.items[0])
      if (reason) {
        queue.paused = true
        queue.reason = reason
      }
    }
    if (queuedMessages.size) mark()
    preferConnected()
  })
// Chats start on Codex. Someone who only signed in to Claude should not have
// to find the model menu first. Checked once, and only for untouched chats.
let matched = false
function preferConnected() {
  const info = catalogs as Record<string, { available?: boolean }>
  if (matched || !Object.keys(info).length) return
  matched = true
  if (preferences().defaultProvider || preferences().defaultFavorite) return
  const usable = (['Claude', 'Codex', 'Gemini'] as const).find((name) => info[name]?.available)
  if (!usable || info.Codex?.available !== false) return
  const untouched = (c: Chat) => !c.coding && c.provider === 'Codex' && !c.model && !c.messages.length
  update((s) => {
    for (const chat of s.projects.flatMap((p) => p.workspaces).flatMap((w) => w.chats))
      if (untouched(chat) && !running.has(chat.id)) chat.provider = usable
  })
}
export const routedModel = (c: Pick<Chat, 'provider' | 'model'>) =>
  effectiveModel(c.provider, c.model, catalogs[c.provider]?.models)
export const running = new Map<string, string>()
const mark = () => window.dispatchEvent(new Event('turn'))
export function newChat(designId?: string) {
  update((s) => {
    const { w } = current(s)
    if (designId && w.data.designs.some((d) => d.id === designId)) {
      w.active = designId
      if (w.hidden?.includes(designId)) w.hidden = w.hidden.filter((id) => id !== designId)
    }
    startChat(w)
  })
}
export function thread(fn: (c: Chat) => void, draft = false) {
  update((s) => fn(current(s).c), draft)
}
export function moveChat(source: string, id: string, destination: string) {
  if (source === destination) return false
  if (running.has(id) || hasBacklog(id)) {
    notice('Finish or clear pending messages before moving this chat.')
    return false
  }
  let moved = ''
  update((state) => {
    const spaces = state.projects.flatMap((project) => project.workspaces)
    const from = spaces.find((space) => space.id === source)
    const to = spaces.find((space) => space.id === destination)
    if (!from || !to || to.chats.some((item) => item.id === id)) return
    const index = from.chats.findIndex((item) => item.id === id)
    if (index < 0) return
    const [item] = from.chats.splice(index, 1)
    if (!from.chats.length) from.chats.push(chat())
    if (from.thread === id) {
      const replacement = from.chats.find((t) => !t.designId || t.designId === from.active)
      if (replacement) attachChat(from, replacement.id)
      else activateDesign(from, from.active)
    }
    delete item.creating
    delete item.designs
    delete item.device
    delete item.referenceDesign
    delete item.followSystem
    // Keep the transcript intact, including old proposals for the local record.
    // Historical targets and actions can never address the receiving workspace.
    item.historyThrough = item.messages.length
    item.attachments = item.attachments?.filter(
      (a) => (a.kind === 'text' && !a.videoClip) || (a.kind === 'image' && !a.linked),
    )
    to.chats.unshift(item)
    attachChat(to, id)
    state.current = to.id
    moved = to.name
  })
  if (moved) requestAnimationFrame(() => notice('Chat moved to ' + moved))
  return !!moved
}
function find(w: Workspace, id: string) {
  return w.data.designs.flatMap((d) => d.frames).find((b) => b.id === id)
}
export function apply(index: number, undo = false) {
  editFolder(
    current().w.id,
    (w) => {
      const thread = w.chats.find((c) => c.id === w.thread)!
      if (index < (thread.historyThrough ?? 0)) return
      const msg = thread.messages[index]
      if (!msg || !patchScreens(w, msg, undo)) notice('The design changed. Ask again for an updated edit.')
    },
    'apply',
  )
}

type Session = {
  cancelImage?: () => void
  layout?: boolean
  started: number
  events: ActivityEvent[]
  system?: { preview?: SystemProgress; direction?: SystemProgress }
  route?: TurnRoute
  commentOverride?: boolean
  token?: string
  sending?: Promise<void>
  pendingSteer?: string
  followUps?: string[]
  priority?: FollowUp
  input?: { route: string; design: string; identity?: string }
}
export const sessions = new Map<string, Session>()
if (typeof window !== 'undefined')
  window.studio?.onLiveInput?.((id, token) => {
    const session = sessions.get(id)
    if (session && !session.commentOverride && !session.layout) {
      session.token = token
      mark()
    }
  })

export function immediateMode(chat: string, fullTurn: boolean) {
  const session = sessions.get(chat)
  if (!session) return 'idle'
  if (session.sending || session.priority || stoppedChats.has(chat)) return 'pending'
  return session.token && !fullTurn ? 'live' : 'interrupt'
}
export function queuedMode(item: FollowUp) {
  return immediateMode(item.chat, !!item.workers || !!item.pins.length || !!item.attachments?.length)
}
type Mode = ReturnType<typeof immediateMode>

export async function sendFollowUp(
  selection: Target | undefined,
  pins: string[],
  mode: Mode,
  expected?: Session,
) {
  if (!running.has(current().c.id)) return send(selection, pins)
  const item = capture(selection, pins, true)
  if (item) await immediate(item, mode, expected, false)
}

export async function promoteMessage(chat: string, id: string, mode: Mode, expected?: Session) {
  const item = queuedMessages.get(chat)?.items.find((i) => i.id === id)
  if (!item) return
  if (item.uncertain && (mode !== 'idle' || running.has(chat))) throw Error(uncertainDelivery)
  await immediate({ ...item, uncertain: false }, mode, expected, true)
}

async function immediate(item: FollowUp, mode: Mode, expected: Session | undefined, promoted: boolean) {
  if (current().c.id !== item.chat) return
  const reason = blocked(item)
  if (reason) throw Error(reason)
  const session = sessions.get(item.chat)
  if (session && (session !== expected || queuedMode(item) === 'pending'))
    throw Error('The active reply changed. Try again.')
  const { w, c, d } = chatContext(item.folder, item.chat, item.design)!
  const { text, selection } = item
  const token = session?.token
  const live =
    token &&
    queuedMode(item) === 'live' &&
    session.input?.route === item.route &&
    session.input.design === d.id &&
    session.input.identity === item.identity
  if (promoted) removeMessage(item.chat, item.id)
  else thread(clearComposer)
  if (!session) return deliver(item)
  if (!live) {
    // A closing input stream must never turn a live send into an unexpected cancellation.
    if (mode !== 'interrupt') {
      restore(item, false)
      return notice('Live input closed. Your message is next in the message queue.')
    }
    session.priority = item
    session.cancelImage?.()
    mark()
    try {
      await Promise.all([stopChatTurn(c.id), stopChildren(c.id)])
    } catch (error) {
      if (sessions.get(c.id) === session && session.priority === item) {
        delete session.priority
        restore(item, true, 'Could not interrupt the reply. Resume to retry.')
        throw error
      }
    }
    return
  }
  const sketches = c.creating ? undefined : sketchReferences(d)
  const context = [sketches && 'Reference sketch', selection && describeContext(w, selection, [])]
    .filter(Boolean)
    .join('\n')
  const prompt = [
    text,
    context,
    sketches && sketchGuide,
    sketches && JSON.stringify({ sketchReferences: sketches }),
  ]
    .filter(Boolean)
    .join('\n')
  session.pendingSteer = text
  session.sending = Promise.resolve()
    .then(() => window.studio.followUp(c.id, token, prompt))
    .then(
      (accepted) => {
        delete session.pendingSteer
        if (!accepted) {
          // The input window closed during IPC. Keep the follow-up next in line.
          if (session.token === token) session.token = undefined
          restore(item, stoppedChats.has(c.id))
          return
        }
        session.followUps?.push(prompt)
        update((state) => {
          const chat = chatContext(w.id, c.id, d.id, state)?.c
          chat?.messages.push({ role: 'user', steered: true, text, context, target: selection })
        })
      },
      (error) => {
        delete session.pendingSteer
        // Unknown delivery status. Never automatically replay this input.
        restore({ ...item, uncertain: true }, true, uncertainDelivery)
        if (current().c.id === c.id) notice(cleanError(error))
      },
    )
  mark()
  try {
    await session.sending
  } finally {
    delete session.sending
    mark()
  }
}
export function addActivity(id: string, event: ActivityEvent) {
  if (childActivity(id, event)) return
  const turn = sessions.get(id)
  if (!turn) return
  recordActivity(turn.events, event)
  mark()
}
// A system can keep building after its editor closes. Keep just the public
// preview on that request, never in the saved document or another chat.
export function updateSystemProgress(id: string, text: string) {
  const session = sessions.get(id)
  if (!session?.system) return false
  const preview = systemProgress(text)
  if (!preview) return true
  // An early commentary preview arrives separately from the answer. Keep its
  // choices visible until the corresponding section of the answer arrives.
  const direction = session.system.direction
  const update = preview.update
  if (direction) {
    preview.update ||= direction.update
    preview.name ||= direction.name
    if (!preview.colors.length) preview.colors = direction.colors
    if (!preview.fonts.length) preview.fonts = direction.fonts
    if (!preview.parts.length) preview.parts = direction.parts
  }
  if (update) session.system.direction = preview
  const previous = session.system.preview
  if (JSON.stringify(previous) === JSON.stringify(preview)) return true
  session.system.preview = preview
  if (preview.files) {
    recordActivity(session.events, {
      id: 'system-files',
      kind: 'status',
      state: 'done',
      label: 'Drafted ' + preview.files + (preview.files === 1 ? ' file' : ' files'),
      detail: preview.parts.slice(0, 4).join(' · '),
    })
  }
  mark()
  return true
}
// Direct operations never inherit an unsent composer draft or unrelated files.
type Turn =
  | { kind: 'message' }
  | { kind: 'brief'; sourceId?: string }
  | { kind: 'comments'; route?: TurnRoute }
  | { kind: 'spacing'; report: Measurement }
  | { kind: 'video-comment'; clip: string; note: VideoComment; files: Attachment[]; route?: TurnRoute }
  | { kind: 'unslop' }

// Only live, explicitly submitted follow-ups can run. Reopening a saved
// transcript must never initiate a provider request or spend credits.
type Destination = { chat: string; folder: string; design: string; validate?: () => string | undefined }
type FollowUp = Destination & {
  imageProfile: string
  imageModel: ImageModel
  automaticImages: boolean
  order: number
  pins: Pin[]
  attachments?: Attachment[]
  workers?: string
  id: string
  text: string
  selection?: Target
  route: string
  identity?: string
  uncertain?: boolean
}
const uncertainDelivery = 'Delivery is uncertain. Check the reply before retrying or removing this message.'
type MessageQueue = { items: FollowUp[]; paused: boolean; reason?: string }
export const queuedMessages = new Map<string, MessageQueue>()
const stoppedChats = new Set<string>()
export function stopReply(chat: string) {
  if (!running.has(chat)) return Promise.resolve()
  stoppedChats.add(chat)
  sessions.get(chat)?.cancelImage?.()
  pauseMessages(chat)
  return Promise.all([stopChatTurn(chat), stopChildren(chat)]).then(() => {})
}
export function route(c: Pick<Chat, 'provider' | 'model' | 'options'>) {
  const account = catalogs[c.provider]
  return JSON.stringify([
    c.provider,
    routedModel(c),
    c.options?.effort || '',
    !!c.options?.fast,
    account?.activeProfile || '',
    account?.keySource,
  ])
}
// Two docks share one ordering clock and one scheduler per conversation.
let sequence = 0
export const nextOrder = () => ++sequence
type CommentQueue = {
  head(chat: string): number | undefined
  has(chat: string): boolean
  pause(chat: string, reason?: string): void
  flush(chat: string, before: number): void
}
let commentQueue: CommentQueue | undefined
export function registerComments(queue: CommentQueue) {
  commentQueue = queue
}
export function hasBacklog(chat: string) {
  return queuedMessages.has(chat) || codingQueues.has(chat) || !!commentQueue?.has(chat)
}
function clearComposer(chat: Chat) {
  chat.draft = ''
  delete chat.attachments
}
const filePrompt = 'Review the attached references.'
function capture(selection: Target | undefined, ids: string[], priority = false): FollowUp | undefined {
  const { w, c, d } = current()
  const pins = d.frames.flatMap((f) => f.pins.filter((p) => ids.includes(p.id)))
  if (pins.length !== ids.length) throw Error('Check the selected comments before sending.')
  const text =
    c.draft.trim() ||
    (pins.length ? 'Address the selected comments.' : c.attachments?.length ? filePrompt : '')
  if (!text) return
  const team = delegation(text)
  if (/^\/agents?\b/i.test(text) && !team?.task)
    throw Error('Name a connected subagent and a task, like /agent Claude Review the layout.')
  if (!priority && (queuedMessages.get(c.id)?.items.length ?? 0) >= 24)
    throw Error('Finish or remove a queued message first.')
  const { imageModel, automaticImages } = preferences()
  return {
    id: crypto.randomUUID(),
    order: nextOrder(),
    imageModel,
    automaticImages,
    imageProfile: catalogs.Codex?.activeProfile ?? '',
    workers: team && workerRoute(team, catalogs),
    pins,
    attachments: c.attachments,
    chat: c.id,
    folder: w.id,
    design: d.id,
    text,
    selection,
    route: route(c),
    identity: catalogs[c.provider]?.identity,
  }
}
// Only the text is recoverable. A new session cannot reconstruct an authorized
// destination, selection or account from a saved draft, even after a crash.
function forgetDraft(chat: Chat, id: string) {
  if (!chat.savedFollowUps) return
  chat.savedFollowUps = chat.savedFollowUps.filter((i) => i.id !== id)
  if (!chat.savedFollowUps.length) delete chat.savedFollowUps
}
function rememberDraft(chat: Chat, item: FollowUp, first = false) {
  if (item.pins.length && item.text === 'Address the selected comments.') return
  if (item.attachments?.length && item.text === filePrompt) return
  const drafts = (chat.savedFollowUps ??= [])
  if (drafts.some((i) => i.id === item.id)) return
  const draft = { id: item.id, text: item.text }
  if (first) drafts.unshift(draft)
  else drafts.push(draft)
}
export function reviewDraft(chat: string, id: string, discard = false) {
  if (current().c.id !== chat || queuedMessages.get(chat)?.items.some((i) => i.id === id)) return
  thread((c) => {
    const item = c.savedFollowUps?.find((i) => i.id === id)
    if (!item) return
    if (!discard) {
      if (c.draft || c.attachments?.length)
        return notice('Finish your current draft before restoring this message.')
      c.draft = item.text
    }
    forgetDraft(c, id)
  })
}
function restore(item: FollowUp, paused: boolean, reason?: string) {
  const queue = queuedMessages.get(item.chat) ?? { items: [], paused: false }
  if (queue.items.some((i) => i.id === item.id)) return
  // An immediate send whose stream closed goes ahead of waiting messages.
  if (queue.items.length && queue.items[0].order < item.order) item.order = queue.items[0].order - 0.5
  queue.items.unshift(item)
  queue.paused ||= paused
  if (paused) queue.reason = reason ?? 'Resume to retry the first message.'
  queuedMessages.set(item.chat, queue)
  update((s) => {
    const chat = chatContext(item.folder, item.chat, item.design, s)?.c
    if (chat) rememberDraft(chat, item, true)
  })
  mark()
}
export function queueMessage(selection?: Target, pins: string[] = []) {
  const chat = current().c.id
  if (!running.has(chat) && !queuedMessages.get(chat)?.paused) return send(selection, pins)
  const item = capture(selection, pins)
  if (!item) return
  const queue = queuedMessages.get(item.chat) ?? { items: [], paused: false }
  queue.items.push(item)
  queuedMessages.set(item.chat, queue)
  thread((chat) => {
    rememberDraft(chat, item)
    clearComposer(chat)
  })
  mark()
}
export function editMessage(chat: string, id: string, text: string) {
  const queue = queuedMessages.get(chat)
  const item = queue?.items.find((i) => i.id === id)
  if (!queue?.paused || !item || item.uncertain || current().c.id !== chat)
    return 'The queue changed. Check the message again.'
  text = text.trim()
  if (!text) return 'Enter a message or remove it from the queue.'
  const team = delegation(text)
  if (/^\/agents?\b/i.test(text) && !team?.task) return 'Name a connected subagent and a task.'
  // An edit cannot authorize a different recipient or silently adopt a new
  // profile. A fresh composer submission is required to change the team.
  const original = delegation(item.text)
  if (team?.providers.join() !== original?.providers.join())
    return 'Use the composer to send to a different team.'
  item.text = text
  queue.reason = blocked(queue.items[0]) || blocked(item) || queue.reason
  thread((c) => {
    const saved = c.savedFollowUps?.find((i) => i.id === id)
    if (saved) saved.text = text
    else rememberDraft(c, item)
  })
  mark()
}
export function removeMessage(chat: string, id: string) {
  const queue = queuedMessages.get(chat)
  const item = queue?.items.find((i) => i.id === id)
  if (!queue || !item) return
  const first = queue.items[0]?.id === id
  queue.items = queue.items.filter((item) => item.id !== id)
  if (!queue.items.length) queuedMessages.delete(chat)
  else if (first && queue.paused) queue.reason = blocked(queue.items[0])
  update((s) => {
    const c = s.projects
      .flatMap((p) => p.workspaces)
      .find((w) => w.id === item.folder)
      ?.chats.find((c) => c.id === chat)
    if (c) forgetDraft(c, id)
  })
  mark()
}
// Reuse existing positions so a reordered group cannot jump across a
// waiting turn of the other kind or change a comment batch boundary.
export function moveWithinQueue<T extends { order: number }>(items: T[], from: number, to: number) {
  if (!items[from] || !items[to] || from === to) return items
  const next = items.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next.map((item, index) => ({ ...item, order: items[index].order }))
}
export function moveMessage(chat: string, id: string, target: string) {
  const queue = queuedMessages.get(chat)
  if (!queue) return
  const index = (name: string) => queue.items.findIndex((i) => i.id === name)
  queue.items = moveWithinQueue(queue.items, index(id), index(target))
  const first = queue.items[0]
  update((s) => {
    const c = chatContext(first.folder, chat, first.design, s)?.c
    const ids = queue.items.map((item) => item.id)
    c?.savedFollowUps?.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
  })
  mark()
}
export function pauseMessages(chat: string, paused = true) {
  const queue = queuedMessages.get(chat)
  if (!queue || (paused && queue.paused)) return
  const reason = paused ? undefined : blocked(queue.items[0])
  queue.paused = paused || !!reason
  queue.reason = reason
  if (!queue.paused) drain(chat)
  mark()
}
export function drain(chat: string) {
  if (running.has(chat)) return
  const queue = queuedMessages.get(chat)
  const order = queue && !queue.paused ? queue.items[0].order : Infinity
  if ((commentQueue?.head(chat) ?? Infinity) < order) return commentQueue!.flush(chat, order)
  if (!queue || queue.paused) return
  const item = queue.items[0]
  const reason = blocked(item)
  if (reason) {
    queue.paused = true
    queue.reason = reason
    commentQueue?.pause(chat, 'Check the paused message before continuing.')
    mark()
    return
  }
  queue.items.shift()
  if (!queue.items.length) queuedMessages.delete(chat)
  deliver(item)
}

function blocked(item: FollowUp) {
  const chat = item.chat
  const ctx = chatContext(item.folder, chat, item.design)
  const account = ctx && catalogs[ctx.c.provider]
  const team = delegation(item.text)
  const frame = ctx?.d.frames.find((f) => f.id === item.selection?.frame)
  let reason: string | undefined
  if (item.uncertain) reason = uncertainDelivery
  else if (!ctx || (ctx.c.designId && ctx.c.designId !== item.design))
    reason = 'Return to the original design to resume.'
  else if (team && (team.providers.some(unavailable) || workerRoute(team, catalogs) !== item.workers))
    reason = 'Restore the original subagent accounts and models to resume.'
  else if (unavailable(ctx.c.provider)) reason = 'Reconnect ' + ctx.c.provider + ' in Settings to resume.'
  else if (item.identity && !account?.identity)
    reason = 'Refresh connections in Settings to confirm your account.'
  else if (route(ctx.c) !== item.route || (item.identity && account?.identity !== item.identity))
    reason = 'Restore the original model, options and account to resume.'
  else if (
    item.pins.some(
      (pin) =>
        !ctx.d.frames.some((f) =>
          f.pins.some(
            (p) =>
              p.id === pin.id &&
              p.body === pin.body &&
              p.target === pin.target &&
              p.x === pin.x &&
              p.y === pin.y,
          ),
        ),
    )
  )
    reason = 'A comment changed. Remove this message and attach the comment again.'
  else if (
    item.selection &&
    (!frame ||
      [item.selection.id, ...(item.selection.ids ?? [])].some(
        (id) => id && !frame.html.includes('data-s="' + id + '"'),
      ))
  )
    reason = 'The selection changed. Remove this message and select the target again.'
  return reason
}

function deliver(item: FollowUp) {
  const chat = item.chat
  void send(
    item.selection,
    item.pins.map((p) => p.id),
    { kind: 'message' },
    item,
  ).then(
    (ok) => {
      if (!ok) {
        restore(item, true)
        commentQueue?.pause(chat)
      }
    },
    (error) => {
      // Preflight failed before the message reached the transcript.
      restore(item, true, cleanError(error))
      commentQueue?.pause(chat)
    },
  )
}

export async function send(
  selection: Target | undefined,
  pins: string[],
  turn: Turn = { kind: 'message' },
  destination?: Destination | FollowUp,
) {
  const queued = destination && 'text' in destination ? destination : undefined
  // An image can use Codex even when another provider writes the brief.
  const settings = preferences()
  const imageModel = queued?.imageModel ?? settings.imageModel
  const imageProfile = queued ? queued.imageProfile : (catalogs.Codex?.activeProfile ?? '')
  const contextFor = (state?: import('./model').State) =>
    destination
      ? chatContext(destination.folder, destination.chat, destination.design, state)!
      : current(state)
  const origin = contextFor()
  const { w, d } = origin
  // A comment can go to its own model. The chat keeps the one it had.
  const override = 'route' in turn ? turn.route : undefined
  const c = queued
    ? { ...origin.c, draft: queued.text, attachments: queued.attachments }
    : { ...origin.c, ...override }
  const direct = turn.kind !== 'message' && turn.kind !== 'brief'
  const cleaning =
    turn.kind === 'unslop' ||
    (turn.kind === 'message' &&
      !c.creating &&
      d.kind !== 'video' &&
      (c.draft.trim() === polishPrompt || /^unslop this design[.!]?$/i.test(c.draft.trim())))
  const video = turn.kind === 'video-comment' ? turn : undefined
  const review = turn.kind === 'spacing' ? turn.report : undefined
  const sourceId =
    turn.kind === 'brief'
      ? turn.sourceId
      : turn.kind === 'message'
        ? (c.referenceDesign ??
          (!c.creating && d.kind !== 'video' && wantsVideo(c.draft) ? d.id : undefined))
        : undefined
  const reference = sourceId ? w.data.designs.find((item) => item.id === sourceId) : undefined
  if (cleaning && (c.creating || d.kind === 'video')) return
  if (running.has(c.id)) {
    if (cleaning) throw Error('Wait for the current reply, then use Unslop.')
    if (video) throw Error('Wait for the current reply, then send your comment.')
    return
  }
  if (
    video &&
    (c.creating ||
      w.activeVideo?.[w.active] !== video.clip ||
      !w.media?.some(
        (j) =>
          j.design === w.active &&
          j.id === video.clip &&
          j.kind === 'video' &&
          j.comments?.some((n) => n.id === video.note.id && n.body === video.note.body),
      ))
  )
    throw Error('Open the original clip to send this comment.')
  const board = selection?.id ? d.frames.find((frame) => frame.id === selection.frame) : undefined
  const doc = board
    ? document.querySelector<HTMLIFrameElement>('.board[data-frame="' + CSS.escape(board.id) + '"] iframe')
        ?.contentDocument
    : null
  const report = doc && selection && board ? measure(doc, selection.id, board) : null
  if (
    review &&
    (!report ||
      !board ||
      review.selected.id !== report.selected.id ||
      JSON.stringify(report) !== JSON.stringify(review))
  )
    throw Error('The layout has changed. Check spacing again before sending.')
  const measurements =
    report && board ? { ...report, frame: board.id, design: d.id, spacingOnly: !!review } : undefined
  const files = video?.files ?? (direct ? [] : (c.attachments ?? []))
  const attached = w.data.designs.flatMap((d) =>
    d.frames.flatMap((b) => b.pins.filter((p) => pins.includes(p.id))),
  )
  const text =
    turn.kind === 'unslop'
      ? unslopPrompt
      : video
        ? video.note.body
        : review
          ? 'Check the measured spacing and alignment. Explain any inconsistent gaps in pixels and propose a precise fix.'
          : direct
            ? attached.length === 1
              ? attached[0].body
              : 'Address these ' + attached.length + ' comments.'
            : c.draft.trim() ||
              (pins.length ? 'Address the selected comments.' : files.length ? filePrompt : '')
  if (!text || (direct && !cleaning && !video && !review && !attached.length)) return
  const team = turn.kind === 'message' ? delegation(c.draft) : undefined
  if (turn.kind === 'message' && /^\s*\/agents?\b/i.test(c.draft) && !team?.task)
    throw Error('Name a connected subagent and a task, like /agent Claude Review the layout.')
  const workers = team && (queued?.workers ?? workerRoute(team, catalogs))
  const views = c.creating || current().d.id !== d.id ? undefined : renderedViews(d)
  const clips = files.flatMap((f) =>
    f.kind === 'text' && f.clipReference ? [{ ...f.clipReference, metadata: textOnly(c.provider) }] : [],
  )
  const grouped = new Set(clips.flatMap((clip) => clip.frames))
  const includeSketches = !c.creating && d.kind !== 'video' && !review && sketchCount(d) > 0
  const sentFiles = files
    .filter((f) => !(f.kind === 'text' && f.clipReference) && !grouped.has(f.id))
    .map((f) => filePreview(f, textOnly(c.provider)))
  const context = [includeSketches && 'Reference sketch', describeContext(w, selection, pins)]
    .filter(Boolean)
    .join('\n')
  const images = files.filter((f) => f.kind === 'image')
  if (files.some((f) => f.kind === 'text' && f.videoClip && f.videoClip !== w.activeVideo?.[w.active]))
    throw Error('Open the clip in your attached note or remove the note before sending.')
  if (files.some((f) => f.kind === 'frame' && !find(w, f.id)))
    throw Error('Remove the missing frame from attachments before sending.')
  // Keep the submitted files with their own text if the composer is reused before a failure.
  const retry = !direct && !queued && files.length ? capture(selection, pins, true) : undefined
  let recoverFiles = false
  function recoverComposer(chat: Chat) {
    if (direct || queued) return false
    if (chat.draft || chat.attachments?.length) {
      recoverFiles = !!retry
      return false
    }
    chat.draft = text
    if (files.length) chat.attachments = files
    return true
  }
  const first = needsTitle(c)
  update((state) => {
    const { w, c: chat } = contextFor(state)
    if (!video)
      for (const { linked, name, data, id } of images)
        if (!linked && !w.data.assets.some((a) => a.id === id)) w.data.assets.push({ name, data, id })
    chat.messages.push({
      role: 'user',
      designId: chat.creating ? undefined : d.id,
      imageIds: w.unfiled && images.length ? images.map((image) => image.id) : undefined,
      clipReferences: clips.length ? clips : undefined,
      files: sentFiles.length ? sentFiles : undefined,
      referenceDesign: reference?.id,
      videoSource: reference && wantsVideo(text) ? reference.name : undefined,
      videoBrief:
        d.kind === 'video' &&
        !c.creating &&
        (turn.kind === 'brief' ||
          (turn.kind === 'message' &&
            (reference ||
              wantsVideo(text) ||
              (!w.activeVideo?.[d.id] && !w.media?.some((j) => j.design === d.id)))))
          ? { design: d.id, requested: Date.now() }
          : undefined,
      text,
      videoMoment: video
        ? { clip: video.clip, id: video.note.id, at: video.note.at, x: video.note.x, y: video.note.y }
        : undefined,
      context: video
        ? undefined
        : direct && attached.length === 1
          ? context.slice(0, -text.length).replace(/ · $/, '')
          : context,
      target: selection,
    })
    if (queued) forgetDraft(chat, queued.id)
    else if (!direct) clearComposer(chat)
  })
  const snapshot = { ...contextFor() }
  const model = routedModel(c)
  const finish = (fn: (c: Chat) => void) =>
    update((s) => {
      const chat = s.projects
        .flatMap((p) => p.workspaces)
        .find((w) => w.id === snapshot.w.id)
        ?.chats.find((t) => t.id === c.id)
      if (chat) fn(chat)
    })
  running.set(c.id, '')
  const session: Session = {
    started: Date.now(),
    events: [],
    route: { provider: c.provider, model, options: c.options },
    commentOverride: !!override,
    input: { route: route(c), design: d.id, identity: catalogs[c.provider]?.identity },
  }
  sessions.set(c.id, session)
  const record = (error = false) => ({
    activity: session.events.map((ev) =>
      ev.state === 'running' ? { ...ev, state: error ? ('error' as const) : ('done' as const) } : ev,
    ),
    durationMs: Date.now() - session.started,
    provider: c.provider,
    options: c.options,
    model: session.events.find((e) => e.kind === 'model')?.label || model || undefined,
  })
  let requested = false
  let succeeded = false
  let created: string | undefined
  function checkStopped() {
    if (session.priority || stoppedChats.has(c.id)) throw Error('Stopped')
  }
  try {
    const elevenLabs = cleaning ? undefined : await window.studio.hasElevenKey?.().catch(() => false)
    let previousImage: Asset | undefined
    const nativeAgents = !cleaning && !team && (c.provider === 'Claude' || c.provider === 'Codex')
    if (
      settings.includeHistory !== false &&
      snapshot.w.media?.some((j) => j.kind === 'image' && j.origin?.chat === c.id && j.stage === 'ready')
    ) {
      const linked = await chatImageAssets(snapshot.w.id, c.id, c.historyThrough ?? 0)
      checkStopped()
      previousImage = linked[0]
      const { data } = snapshot.w
      snapshot.w = {
        ...snapshot.w,
        data: {
          ...data,
          assets: [...data.assets, ...linked.filter((a) => !data.assets.some((old) => old.id === a.id))],
        },
      }
    }
    const previews: { frame: string; data: string }[] = []
    if (includeSketches && !textOnly(c.provider)) {
      for (const frame of d.frames) {
        if (images.length + previews.length >= 4) break
        const data = sketchPreview(frame)
        if (data) previews.push({ frame: frame.id, data })
      }
    }
    const visual: string[] = []
    const labels: string[] = []
    const blind = textOnly(c.provider)
    if (previousImage && !blind && !cleaning && !video && !review && images.length + previews.length < 4) {
      const preview = await imagePreview(previousImage).catch(() => undefined)
      if (preview) {
        visual.push(preview)
        labels.push('latestChatImage')
      }
      if (!c.creating && images.length + previews.length + visual.length < 4) {
        const frame = d.frames.find((f) => f.html.includes('@asset(' + previousImage!.id + ')'))
        const rendered = await artworkPreview(frame, snapshot.w)
        if (rendered) {
          visual.push(rendered)
          labels.push('current frame ' + frame!.id)
        }
      }
    }
    if (
      reference &&
      wantsVideo(text) &&
      !blind &&
      !cleaning &&
      images.length + previews.length + visual.length < 4 &&
      !labels.some((l) => l.startsWith('current frame '))
    ) {
      const rendered = await artworkPreview(reference.frames[0], snapshot.w)
      if (rendered) {
        visual.push(rendered)
        labels.push('video source design')
      }
    }
    const coding =
      turn.kind === 'message' && !team && !c.creating && !c.coding && d.kind !== 'video' && !cleaning
        ? codingIntent(text)
        : undefined
    const searchChats =
      !direct && !cleaning && folderChatSearch(snapshot.w, snapshot.c, settings)
        ? (query: string) => {
            checkStopped()
            checkRoute()
            const live = chatContext(w.id, c.id, d.id)
            const matches = live && folderChatSearch(live.w, live.c, preferences())?.(query)
            addActivity(c.id, {
              kind: 'tool',
              label: 'Searched folder chats',
              state: 'done',
              detail: matches?.length
                ? matches.length + (matches.length === 1 ? ' match' : ' matches')
                : 'No matches',
            })
            return matches
          }
        : undefined
    const prompt = buildPrompt(
      snapshot.w,
      { ...snapshot.c, ...override, draft: '', attachments: direct ? video?.files : c.attachments },
      selection,
      pins,
      measurements,
      { ...settings, imageModel, elevenLabs, codingTool: coding },
      views,
      cleaning ? 'unslop-ui' : undefined,
      nativeAgents,
      previews.map((p) => p.frame),
    )
    const sentDesigns = cleaning ? [d] : w.data.designs
    const frameCount = sentDesigns.reduce((n, d) => n + (d.kind === 'video' ? 0 : d.frames.length), 0)
    const details = [
      sentDesigns.length + ' design' + (sentDesigns.length === 1 ? '' : 's'),
      frameCount ? frameCount + (frameCount === 1 ? ' frame' : ' frames') : '',
      views?.comparing ? views.views.map((v) => v.w + ' × ' + v.h).join(', ') : '',
      pins.length ? pins.length + (pins.length === 1 ? ' comment' : ' comments') : '',
      files.length ? files.length + (files.length === 1 ? ' reference' : ' references') : '',
    ]
      .filter(Boolean)
      .join(' · ')
    addActivity(c.id, { kind: 'status', label: 'Prepared design context', detail: details, state: 'done' })
    if (reference)
      addActivity(c.id, {
        kind: 'status',
        id: wantsVideo(text) ? 'video-source' : undefined,
        label: wantsVideo(text) ? 'Read video source' : 'Included reference',
        detail: reference.name,
        state: 'done',
      })
    if (cleaning)
      addActivity(c.id, {
        kind: 'status',
        label: 'Loaded Unslop UI 2.0.0',
        detail: 'Felipe Basurto · ' + d.name,
        state: 'done',
      })
    if (views)
      addActivity(c.id, {
        kind: 'status',
        label: 'Measured visible layouts',
        detail:
          views.views.reduce((n, v) => n + v.layers.length, 0) +
          ' layers across ' +
          views.views.length +
          (views.views.length === 1 ? ' view' : ' views'),
        state: 'done',
      })
    if (video)
      addActivity(c.id, {
        kind: 'status',
        label: 'Read video comment',
        detail: video.note.at.toFixed(3) + 's' + (images.length ? ' and one still' : ''),
        state: 'done',
      })
    if (selection)
      addActivity(c.id, {
        kind: 'status',
        label: selection.id
          ? 'Read selected element'
          : snapshot.d.kind === 'slides'
            ? 'Read selected slide'
            : 'Read selected frame',
        detail: describeContext(w, selection, []),
        state: 'done',
      })
    if (measurements)
      addActivity(c.id, {
        kind: 'status',
        label: 'Measured spacing',
        detail: measurements.issues.length
          ? measurements.issues
              .slice(0, 3)
              .map((i) => i.message)
              .join(' · ')
          : measurements.gaps.length + ' gaps measured',
        state: 'done',
      })
    if (c.creating)
      addActivity(c.id, {
        kind: 'status',
        label: c.creating === 'auto' ? 'Prepared brief' : 'Prepared ' + c.creating + ' brief',
        detail: c.followSystem ? 'With workspace styles' : undefined,
        state: 'done',
      })
    function checkRoute() {
      // Even the first direct request can wait for previews or project files.
      // Keep every provider on the account selected at submission.
      const issue = destination?.validate?.()
      if (issue) throw Error(issue)
      const account = catalogs[c.provider]
      const input = session.input!
      if (
        unavailable(c.provider) ||
        route(c) !== input.route ||
        (input.identity && account?.identity !== input.identity)
      )
        throw Error('The account or model changed. Review it before retrying.')
      if (team && workerRoute(team, catalogs) !== workers)
        throw Error('The subagent account or model changed. Review your selection and retry.')
      if (queued) {
        const reason = blocked(queued)
        if (reason) throw Error(reason)
      }
    }
    checkStopped()
    checkRoute()
    const request = team
      ? await runTeam(
          team,
          { id: c.id, provider: c.provider, model, options: c.options },
          prompt,
          () => catalogs,
          (event) => addActivity(c.id, event),
          checkStopped,
          searchChats,
        )
      : prompt
    checkStopped()
    if (team) checkRoute()
    if (team)
      addActivity(c.id, { kind: 'status', label: 'Combining reports', id: 'phase', state: 'running' })
    const ask = async (input: string, projectImages: string[] = [], layoutImages?: string[]) => {
      checkStopped()
      checkRoute()
      requested = true
      const raw = await window.studio.ask(
        c.id,
        c.provider,
        layoutImages
          ? input
          : previewPrompt(input, labels.length ? [...images.map(() => 'user image'), ...labels] : []),
        model,
        blind
          ? []
          : (layoutImages ?? [
              ...images.map((f) => f.data),
              ...visual,
              ...projectImages,
              ...previews.map((p) => p.data),
            ]),
        c.options,
        nativeAgents,
      )
      session.token = undefined
      await session.sending?.catch(() => {})
      checkStopped()
      return raw
    }
    let raw: string
    // The coding agent inspects the actual worktree. The design model only
    // needs to choose the handoff, even in a large linked project.
    if (!direct && !cleaning && ((!coding && snapshot.project.path) || searchChats)) {
      session.followUps = []
      raw = await askWithProject({
        project: coding ? { ...snapshot.project, path: '' } : snapshot.project,
        prompt: request,
        query: text,
        searchChats,
        previewSlots: blind ? 0 : 4 - images.length - previews.length - visual.length,
        ask,
        checkStopped,
        followUps: session.followUps,
      })
    } else raw = await ask(request)
    rememberModel(c.provider, model)
    const parsed = parseAnswer(snapshot.w, raw, prompt)
    if (parsed.startCodingSession) {
      const live = current()
      const account = catalogs[c.provider]
      if (
        !coding ||
        live.c.id !== c.id ||
        live.w.id !== w.id ||
        live.d.id !== d.id ||
        live.project.id !== snapshot.project.id ||
        live.project.path !== snapshot.project.path ||
        live.d.frames !== snapshot.d.frames ||
        live.c.messages.at(-1) !== snapshot.c.messages.at(-1) ||
        route(live.c) !== session.input?.route ||
        (session.input.identity && session.input.identity !== account?.identity)
      )
        throw Error(
          'The active design, chat or account changed. Return to the design and request implementation again.',
        )
      const review = coding === 'review'
      session.events.push({ kind: 'tool', label: 'Open coding chat', state: 'done' })
      update((state) => {
        const { w: space, d: design, c: source } = current(state)
        if (first) nameSession(space.chats, source, parsed.title || '', text)
        const next = startCodingChat(space, design)
        next.draft = text
        if (next.provider === c.provider && !requiresModelChoice(c.provider, model)) next.model = model
        next.name = uniqueTitle(
          space.chats.filter((t) => t.coding),
          next.id,
          (review ? 'PR · ' : 'Implement · ') + design.name.slice(0, 80),
        )
        next.coding = { ...next.coding, worktreeOnly: true, reviewRequested: review }
        codingLaunches.set(next.coding, {
          prompt: text,
          project: live.project.path,
          frames: live.d.frames,
          provider: c.provider,
          model,
          profile: account?.activeProfile ?? '',
          identity: account?.identity,
        })
        source.messages.push({
          role: 'assistant',
          text: live.project.path
            ? 'I opened a coding chat to implement this design in a new worktree.'
            : 'I opened a coding chat. Choose a Git repository there to start the implementation.',
          codingChat: next.id,
          ...record(),
        })
      })
      succeeded = true
      return true
    }
    const msg = await resolveSources(snapshot.w, parsed)
    checkStopped()
    if (
      msg.role === 'assistant' &&
      !cleaning &&
      !direct &&
      !c.creating &&
      !review &&
      !msg.motion &&
      !msg.filmEdit &&
      !msg.revision &&
      !msg.media &&
      !msg.timeline &&
      !msg.creation &&
      !msg.proposals?.length
    ) {
      // Some providers answer in prose. Only the user's current explicit
      // request can supply a fallback, never an attachment or the model reply.
      const inferred = inferMedia(text)
      if (inferred && inferred.kind !== 'video' && (d.kind !== 'video' || inferred.kind === 'image'))
        msg.media = mediaBrief(snapshot.w, inferred, selection)
    }
    if (!video && msg.media && images.length === 1 && ['image', 'video'].includes(msg.media.kind))
      msg.mediaReference = images[0].id
    if (msg.media?.reference === 'latest' && previousImage && !msg.mediaReference)
      msg.mediaReference = previousImage.id
    const wantsLayout =
      msg.media?.kind === 'image' &&
      d.kind !== 'video' &&
      (msg.media.place || !!msg.media.target || turn.kind === 'comments')
    let imageJob: MediaJob | undefined
    function recordReplies(space: Workspace, reply: Message) {
      if (
        !attached.length ||
        reply.role !== 'assistant' ||
        reply.skipped ||
        reply.setupElevenLabs ||
        reply.media ||
        !reply.text.trim()
      )
        return
      for (const frame of space.data.designs.find((item) => item.id === snapshot.d.id)?.frames ?? []) {
        for (const pin of frame.pins) {
          const sent = attached.find((p) => p.id === pin.id)
          if (
            !sent ||
            pin.body !== sent.body ||
            pin.target !== sent.target ||
            pin.x !== sent.x ||
            pin.y !== sent.y
          )
            continue
          pin.replies ??= []
          pin.replies.push({
            body: sent.body,
            answer: reply.text,
            provider: c.provider,
            model: session.events.find((e) => e.kind === 'model')?.label || model || c.provider,
          })
        }
      }
    }
    let renderId = ''
    let take: import('./media-types').LocalMedia | undefined
    if (msg.filmEdit) {
      const label = editLabel(msg.filmEdit)
      addActivity(c.id, { id: 'film', kind: 'tool', label: 'Edit video', state: 'running' })
      take = await renderFilmEdit(snapshot.w, msg.filmEdit, c.id)
      checkStopped()
      addActivity(c.id, { id: 'film', kind: 'tool', label: label + ' video', state: 'done' })
    }
    const eligible = new Set(snapshot.d.frames.map((frame) => frame.id))
    if (!cleaning) {
      for (const file of files) if (file.kind === 'frame') eligible.add(file.id)
      if (selection) eligible.add(selection.frame)
    }
    editFolder(
      snapshot.w.id,
      (space) => {
        const ch = space.chats.find((thread) => thread.id === c.id)
        if (!ch) return
        if (video && msg.role === 'assistant') {
          const note = space.media
            ?.find((j) => j.id === video.clip)
            ?.comments?.find((n) => n.id === video.note.id)
          if (note && note.body === video.note.body) note.sent = true
        }
        if (msg.filmEdit && take) {
          addFilmTake(space, msg.filmEdit, take, { chat: ch.id, message: ch.messages.length })
          msg.renderId = take.id
          msg.applied = true
          delete msg.filmEdit
        } else if (msg.revision) {
          const applied =
            msg.revision.design === snapshot.d.id && applyIncomingRevision(space, msg.revision)
          const detail = msg.revision.summary.join(', ').slice(0, 200)
          if (applied) msg.revisedDesign = msg.revision.design
          delete msg.revision
          msg.applied = applied
          if (!applied) {
            msg.skipped = true
            msg.text = 'The design changed. Ask again for an updated edit.'
          }
          session.events.push({
            kind: 'status',
            label: applied ? 'Updated design files' : 'Skipped outdated edits',
            detail,
            state: 'done',
          })
        } else if (msg.motion) {
          const motion = { ...msg.motion, provider: c.provider, model: record().model || c.model }
          const duration = msg.motionDuration!
          delete msg.motion
          delete msg.motionDuration
          const source = space.data.designs.find((item) => item.id === snapshot.d.id)
          // A finished motion scene is self-contained. Moving a pin or renaming
          // a poster must not discard it. Never overwrite a newer active take.
          const original = reference ?? (!c.creating ? snapshot.d : undefined)
          const live = original && space.data.designs.find((item) => item.id === original.id)
          const changed =
            !!original &&
            !!live &&
            (original.frames.length !== live.frames.length ||
              original.frames.some((f, i) => {
                const next = live.frames[i]
                return (
                  f.id !== next.id ||
                  f.w !== next.w ||
                  f.h !== next.h ||
                  f.html !== next.html ||
                  f.dc?.source !== next.dc?.source
                )
              }))
          const switchedTake =
            source?.kind === 'video' &&
            space.activeVideo?.[source.id] !== snapshot.w.activeVideo?.[source.id]
          if ((!ch.creating && !source) || (original && !live)) {
            msg.text = 'The source design was removed before the video was ready.'
            msg.skipped = true
          } else {
            let filmId = source?.id ?? ''
            if (ch.creating || source?.kind !== 'video' || switchedTake) {
              const film = artifact('video', motion.name)
              film.useSystem = ch.creating ? ch.followSystem : source?.useSystem
              if (!ch.creating && (switchedTake || (ch.designId && ch.designId !== source?.id))) {
                space.data.designs.push(film)
                ch.designs = [...new Set([...(ch.designs ?? []), film.id])]
                ;(space.designThreads ??= {})[film.id] = ch.id
              } else openInChat(space, ch, film)
              filmId = film.id
            }
            renderId = queueMotion(space, ch, filmId, motion, duration, text, ch.messages.length)
            if (changed || switchedTake) space.media![0].earlierSource = original?.name ?? snapshot.d.name
            session.events.push({
              kind: 'status',
              label: 'Queued local render',
              detail: motion.name,
              state: 'done',
            })
            msg.renderId = renderId
          }
        } else acceptChanges(space, ch, msg, eligible, snapshot.d.id)
        if (!msg.skipped && msg.role === 'assistant' && ch.referenceDesign === reference?.id)
          delete ch.referenceDesign
        if (msg.creation || msg.timeline || msg.proposals?.length) {
          const label = !msg.applied
            ? 'Skipped outdated edits'
            : msg.creation
              ? 'Created design'
              : msg.timeline
                ? 'Updated timeline'
                : 'Updated design'
          const detail =
            msg.creation?.name ||
            msg.proposals?.map((p) => [p.name, p.changeSummary].filter(Boolean).join(' · ')).join('\n') ||
            msg.timeline?.summary.join(', ')
          session.events.push({ kind: 'status', label, detail: detail?.slice(0, 200), state: 'done' })
        }
        if (first && msg.role === 'assistant' && !msg.skipped) {
          // Wait for the agent to supply the name before using a local fallback.
          const fallback = cleaning
            ? 'Unslop ' + d.name
            : review
              ? 'Spacing and alignment'
              : team?.task || text
          nameSession(space.chats, ch, msg.title || '', msg.creation?.name || '', fallback)
        }
        if (msg.role === 'error' || msg.skipped) recoverComposer(ch)
        if (msg.creation || renderId) created = ch.designId
        // Commit the live reply and job together. A restored card must never
        // submit a request, or silently switch a queued turn to a paid model.
        const latest = ch.messages.at(-1)
        if (
          msg.role === 'assistant' &&
          !msg.skipped &&
          msg.media?.kind === 'image' &&
          (turn.kind === 'message' || turn.kind === 'comments' || turn.kind === 'brief') &&
          !cleaning &&
          (!c.creating || c.creating === 'auto' || wantsLayout) &&
          !msg.setupElevenLabs &&
          settings.automaticImages &&
          queued?.automaticImages !== false &&
          preferences().automaticImages &&
          (imageModel !== 'elevenlabs' || elevenLabs) &&
          latest?.role === 'user' &&
          latest.text !== filePrompt &&
          (latest.text !== 'Address the selected comments.' || attached.length > 0) &&
          attached.every((pin) => allowsChatImage(pin.body)) &&
          allowsChatImage(latest.text)
        ) {
          const design = space.data.designs.find((item) => item.id === snapshot.d.id)
          const target = design && mediaFrame(design, msg.media)
          if (target && attached.length === 1 && !msg.media.frame) {
            const frame = design?.frames.find((frame) =>
              frame.pins.some((pin) => pin.id === attached[0].id),
            )
            if (frame) target.frame = frame.id
          }
          const reference =
            images.find((image) => image.id === msg.mediaReference) ??
            (previousImage?.id === msg.mediaReference ? previousImage : undefined)
          if (target && (!msg.mediaReference || reference)) {
            imageJob = {
              ...target,
              id: crypto.randomUUID(),
              kind: 'image',
              imageModel,
              ...(imageModel === 'elevenlabs' &&
                msg.media.aspectRatio && { aspectRatio: msg.media.aspectRatio }),
              prompt: msg.media.prompt,
              duration: 0,
              stage: 'queued',
              created: Date.now(),
              origin: { chat: ch.id, message: ch.messages.length },
              ...(reference && { reference: reference.data, referenceLabel: reference.name }),
            }
            space.media ??= []
            space.media.unshift(imageJob)
          }
        }
        recordReplies(space, msg)
        ch.messages.push({ ...msg, ...record(msg.role === 'error') })
      },
      'apply',
    )
    if (imageJob) scheduleChatImage(snapshot.w.id, imageJob, imageProfile)
    if (imageJob && wantsLayout) {
      const job = imageJob
      session.layout = true
      session.cancelImage = () => stopJob(job.id, snapshot.w.id)
      addActivity(c.id, { kind: 'status', label: 'Generating artwork', id: 'artwork', state: 'running' })
      const ready = await waitForImage(snapshot.w.id, job.id)
      delete session.cancelImage
      checkStopped()
      if (!ready) return false
      checkRoute()
      const linked = await chatImageAssets(snapshot.w.id, c.id, job.origin!.message)
      const asset = linked.find((item) => item.generated === job.id)
      if (!asset) throw Error('Could not load the generated image for placement.')
      const ctx = chatContext(snapshot.w.id, c.id, d.id)
      if (
        !ctx ||
        ctx.c.creating !== c.creating ||
        ctx.c.messages[job.origin!.message]?.media?.kind !== 'image'
      )
        throw Error('The original conversation changed. The image is in the media queue.')
      addActivity(c.id, { kind: 'status', label: 'Generated artwork', id: 'artwork', state: 'done' })
      const inputs: string[] = []
      const descriptions: string[] = []
      if (!blind) {
        const preview = await imagePreview(asset)
        if (preview) {
          inputs.push(preview)
          descriptions.push('newly generated artwork')
        }
        const frame = !c.creating ? d.frames.find((f) => f.id === job.frame) : undefined
        const rendered = await artworkPreview(frame, snapshot.w)
        if (rendered) {
          inputs.push(rendered)
          descriptions.push('current frame ' + frame!.id)
        }
      }
      addActivity(c.id, {
        kind: 'status',
        label: 'Fitting image to design',
        id: 'layout',
        state: 'running',
      })
      const input = layoutPrompt(prompt, asset, descriptions, !!c.creating)
      const workspace = {
        ...snapshot.w,
        data: { ...snapshot.w.data, assets: [...snapshot.w.data.assets, asset] },
      }
      const response = await ask(input, [], inputs)
      const layout = await resolveSources(workspace, parseAnswer(workspace, response, input))
      checkStopped()
      if (!usesGeneratedImage(layout, d, asset, !!c.creating))
        throw Error(
          'The image is ready, but the model did not return a usable layout. Ask it to place the existing image.',
        )
      addActivity(c.id, { kind: 'status', label: 'Prepared image layout', id: 'layout', state: 'done' })
      editFolder(
        snapshot.w.id,
        (space) => {
          const chat = space.chats.find((t) => t.id === c.id)
          const live = space.media?.find((j) => j.id === job.id)
          if (
            !chat ||
            chat.creating !== c.creating ||
            live?.stage !== 'ready' ||
            !space.data.assets.some((a) => a.id === asset.id)
          )
            return
          acceptChanges(space, chat, layout, eligible, d.id)
          if (layout.creation && layout.applied) {
            created = chat.designId
            live.design = layout.creation.id
            live.frame = layout.creation.frames.find((f) => f.html.includes('@asset(' + asset.id + ')'))!.id
          }
          recordReplies(space, layout)
          // Keep the preview and undoable layout in a single reply. The
          // media origin stays stable through undo, navigation and reload.
          if (layout.applied) {
            session.events.push({
              kind: 'status',
              label: 'Updated design',
              detail: 'Placed generated artwork',
              state: 'done',
            })
            Object.assign(chat.messages[job.origin!.message], layout, record())
          } else chat.messages.push({ ...layout, ...record() })
        },
        'apply',
      )
      succeeded = !!layout.applied
      return succeeded
    }
    if (renderId) scheduleMedia(snapshot.w.id, renderId)
    succeeded = msg.role === 'assistant' && !msg.skipped
    return succeeded
  } catch (e) {
    session.token = undefined
    await session.sending
    const interrupted = !!session.priority && !stoppedChats.has(c.id)
    const reason = interrupted || stoppedChats.has(c.id) ? 'Stopped' : cleanError(e)
    const stopped = reason === 'Stopped'
    // Cancellation closes IPC before the CLI can send its last activity event.
    if (stopped) {
      for (const event of session.events) {
        if (!event.worker?.native || event.state !== 'running') continue
        event.state = 'error'
        event.worker.failure = 'Stopped'
        event.worker.duration = Date.now() - event.worker.started
        for (const step of event.worker.events) if (step.state === 'running') step.state = 'error'
      }
    }
    if (stopped && !session.events.some((event) => event.label === 'Request stopped'))
      session.events.push({ kind: 'status', label: 'Request stopped', state: 'error' })
    finish((ch) => {
      // Keep locally rejected requests in the transcript, but never send
      // them as history on a later turn under a different account.
      const request = ch.messages[c.messages.length]
      if (!requested && request?.role === 'user') request.skipped = true
      const restored = !interrupted && !session.layout && recoverComposer(ch)
      ch.messages.push({
        role: 'error',
        text: interrupted
          ? 'Stopped for a follow-up.'
          : !stopped
            ? reason
            : restored
              ? 'Stopped. Your message is back in the box below.'
              : 'Stopped.',
        ...record(true),
      })
    })
    // A deliberately superseded queued turn must not be replayed.
    if (interrupted && destination) return true
  } finally {
    const priority = session.priority
    const cancelled = stoppedChats.has(c.id)
    running.delete(c.id)
    sessions.delete(c.id)
    stoppedChats.delete(c.id)
    if (recoverFiles && retry)
      restore(retry, true, 'The previous message failed. Resume to retry it with its files.')
    const queue = queuedMessages.get(c.id)
    if (queue) {
      if (!succeeded && !queue.paused && (!priority || cancelled)) {
        queue.paused = true
        queue.reason = 'The previous turn did not finish. Resume to continue.'
      } else if (created) {
        // A follow-up about a specific layer, pin or clip still belongs to
        // its original design. The user can return to that tab and resume.
        for (const item of queue.items) {
          if (item.design !== d.id || item.selection || item.pins.length) continue
          if (item.attachments?.some((file) => file.kind === 'text' && file.videoClip)) continue
          item.design = created
        }
      }
    }
    // Only start the replacement after the old provider call has released the chat ID.
    if (priority && !cancelled) {
      const reason = blocked(priority)
      if (reason) {
        restore(priority, true, reason)
        commentQueue?.pause(c.id)
      } else deliver(priority)
    } else if (!succeeded) {
      if (priority) restore(priority, true)
      commentQueue?.pause(c.id, 'The previous turn did not finish. Check it before resuming.')
    } else drain(c.id)
    mark()
  }
}
