import { current as snapshot, isDraft } from 'immer'
import {
  activateDesign,
  type Board,
  type Chat,
  type Design,
  type Message,
  type Proposal,
  type Workspace,
} from './model'
import { clipForProposal } from './video-proposal'
import { mergeEdits, mergeText } from './merge-edits'

// Use one predicate for automatic edits, the chat controls and undo/redo.
// Check the entire batch before writing any member of a multi-frame edit.
export function canPatch(frames: ReadonlyMap<string, Board>, changes: Proposal[], undo: boolean) {
  const from = undo ? 'after' : 'before'
  const to = undo ? 'before' : 'after'
  return (
    changes.length > 0 &&
    changes.every((change) => {
      const frame = frames.get(change.frame)
      if (!frame || frame.device !== change.device) return false
      // A component's picture is drawn from its source, so only that has to match.
      const source = change.dc?.[from]?.source
      if (source === undefined ? frame.html !== change[from] : frame.dc?.source !== source) return false
      if (change.dc && !source && frame.dc) return false
      if (change.w !== undefined && frame.w !== change.w) return false
      if (change.h !== undefined && frame.h !== change.h) return false
      return frame.pins.every(({ target }) => {
        const marker = 'data-s="' + target + '"'
        return !change[from].includes(marker) || change[to].includes(marker)
      })
    })
  )
}

export function patchScreens(w: Workspace, msg: Message, undo = false) {
  if (msg.skipped || !msg.proposals?.length) return false
  const frames = new Map(w.data.designs.flatMap((d) => d.frames.map((f) => [f.id, f] as const)))
  if (!canPatch(frames, msg.proposals, undo)) return false
  for (const p of msg.proposals) {
    const frame = frames.get(p.frame)!
    frame.html = undo ? p.before : p.after
    const source = p.dc?.[undo ? 'before' : 'after']
    if (source) frame.dc = source
    else if (p.dc) delete frame.dc
  }
  msg.applied = !undo
  return true
}

// Rebase a late reply over edits to other layers. The batch stays all or
// nothing, and its new starting point is what Undo returns to.
function rebase(w: Workspace, msg: Message) {
  const frames = new Map(w.data.designs.flatMap((d) => d.frames.map((f) => [f.id, f] as const)))
  const next: Proposal[] = []
  for (const change of msg.proposals ?? []) {
    const live = frames.get(change.frame)
    if (!live) return
    const { dc } = change
    if (dc?.before && dc.after && live.dc && live.dc.source !== dc.before.source) {
      const source = mergeText(dc.before.source, dc.after.source, live.dc.source)
      if (source === undefined) return
      // Saving the edit draws the artboard again from the combined source. The
      // message outlives this update, so it must not hold on to a draft.
      const now = isDraft(live.dc) ? snapshot(live.dc) : live.dc
      next.push({
        ...change,
        before: live.html,
        dc: { before: { ...now }, after: { ...now, source } },
      })
      continue
    }
    if (dc?.before || live.html === change.before) {
      next.push(change)
      continue
    }
    const after = mergeEdits(change.before, change.after, live.html)
    if (!after) return
    next.push({ ...change, before: live.html, after })
  }
  if (canPatch(frames, next, false)) msg.proposals = next
}

function skipped(msg: Message, text: string) {
  msg.skipped = true
  msg.text = text
}

// Whatever a chat makes opens in that same chat, next to what it made before.
export function openInChat(w: Workspace, thread: Chat, design: Design) {
  const earlier = thread.creating ? undefined : thread.designId
  w.data.designs.push(design)
  delete thread.creating
  delete thread.device
  delete thread.size
  delete thread.followSystem
  thread.designs = [...new Set([...(thread.designs ?? []), ...(earlier ? [earlier] : []), design.id])]
  thread.designId = design.id
  ;(w.designThreads ??= {})[design.id] = thread.id
  if (w.thread === thread.id) activateDesign(w, design.id, thread.id)
}

export function acceptChanges(
  w: Workspace,
  thread: Chat,
  msg: Message,
  eligible: ReadonlySet<string>,
  origin = w.active,
) {
  if (msg.proposals) {
    if (msg.proposals.some((p) => !eligible.has(p.frame))) {
      msg.role = 'error'
      msg.text = 'That reply tried to change another design. Open that design or attach its frame first.'
      delete msg.proposals
      return
    }
    rebase(w, msg)
    if (!patchScreens(w, msg)) skipped(msg, 'The design changed. Ask again for an updated edit.')
  } else if (msg.creation) {
    const design = structuredClone(msg.creation)
    if (w.data.designs.some((d) => d.id === design.id)) {
      skipped(msg, 'This design already exists.')
      return
    }
    openInChat(w, thread, design)
    msg.applied = true
  } else if (msg.timeline) {
    const clip = clipForProposal(w, msg.timeline, false, origin)
    if (!clip) {
      skipped(msg, 'The clip changed. Ask for an updated edit.')
      return
    }
    const state = structuredClone(msg.timeline.after)
    clip.sourceMuted = state.sourceMuted
    clip.sourceVolume = state.sourceVolume
    clip.mix = state.mix
    clip.overlays = state.overlays
    if (state.clips) clip.clips = state.clips
    else delete clip.clips
    if (state.sourceAudio) clip.sourceAudio = state.sourceAudio
    else delete clip.sourceAudio
    if (state.adjust) clip.adjust = state.adjust
    else delete clip.adjust
    msg.applied = true
  }
}
