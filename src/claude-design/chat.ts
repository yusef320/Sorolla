import { produce } from 'immer'
import { applyBrand } from '../brand'
import { getElement, parse } from '../html'
import { inlineImages } from '../markup'
import type { Board, Design, Message, Workspace } from '../model'
import { syncSources } from './sync'
import { renderStill } from './render'
import { annotate, componentPath, dc, nodeId, parseSource, strip, type DCSource } from './source'
import type { DCNode } from './runtime'

type Json = Record<string, unknown>
const maxSource = 150000

/** A frame's source as the model reads it: with layer ids, without bytes. */
export const modelSource = (item: DCSource) => inlineImages(annotate(item)).source

const scripts = (source: string) =>
  Array.from(source.matchAll(/<script\b[^>]*>(?:[\s\S]*?<\/script\s*>)?/gi), ([text]) => text)
const defaultLoader = '<script src="./support.js"></script>'
/** The runtime files a project loads. Exports differ in folder and number. */
const loaders = (source: string) =>
  scripts(source).filter((text) => /^<script\s+src="\.?\/?(?!\/)[^":]+"\s*>\s*<\/script\s*>$/i.test(text))

const embeds = (source: string) =>
  Array.from(
    source.matchAll(/<\s*(?:iframe|object|embed|base)\b[^>]*>?|<meta[^>]+http-equiv[^>]*>?/gi),
    ([text]) => text,
  )
const remoteStyles = (source: string) =>
  Array.from(source.matchAll(/url\(\s*['"]?(?:https?:)?\/\/[^)]*/gi), ([text]) => text).filter(
    (text) => !/^url\(\s*['"]?https:\/\/fonts\.(?:googleapis|gstatic)\.com\b/i.test(text),
  )
const holes = (source: string) => {
  const { root } = parseSource(source)
  return root
    ? Array.from(source.slice(root.open, root.close).matchAll(/\{\{([^{}]*)\}\}/g), ([, hole]) => hole)
    : []
}

/** Check what a change adds. Anything `before` already had came with the file
 *  and stays, however its author wrote it. */
export function checkSource(source: string, assets: ReadonlySet<string>, before = '') {
  if (source.length > Math.max(maxSource, before.length * 1.2))
    throw Error('This artboard is too large. Ask for a smaller one.')
  const file = parseSource(source)
  if (!file.root) throw Error('The artboard needs an <x-dc> element.')
  const visible = file.root.kids.some((k) => k.type === 'el' && k.name.toLowerCase() !== 'helmet')
  if (!visible) throw Error('An empty artboard was proposed.')
  const added = (find: (text: string) => string[]) => {
    const known = new Set(before && find(before))
    return find(source).filter((text) => !known.has(text))
  }
  if (added(embeds).length) throw Error('Unsupported embedded content.')
  for (const text of added(scripts))
    if (!text.startsWith(defaultLoader) && !/^<script\b[^>]*\stype="text\/x-dc"/.test(text))
      throw Error('Keep all behavior in the one Component script.')
  const attribute = (node: DCNode, attr: { name: string; value: string }) =>
    [node.name, attr.name, attr.value].join('\n')
  const kept = new Set(
    before ? parseSource(before).elements.flatMap((n) => n.attrs.map((a) => attribute(n, a))) : [],
  )
  for (const node of file.elements)
    for (const attr of node.attrs) {
      if (kept.has(attribute(node, attr))) continue
      if (/^on[a-z]/.test(attr.name)) throw Error('Write events as onClick="{{name}}" with a function.')
      if (/^on[A-Z]/.test(attr.name) && !/^\s*\{\{[^{}]+\}\}\s*$/.test(attr.value))
        throw Error('Write events as onClick="{{name}}" with a function.')
      if (/^(?:src|poster|srcset)$/i.test(attr.name) && /^\s*(?:https?:)?\/\//i.test(attr.value))
        throw Error('Use a workspace image instead of a remote one.')
      const link = /^link$/i.test(node.name) && attr.name === 'href'
      if (
        link &&
        /^https?:/i.test(attr.value) &&
        !/^https:\/\/fonts\.(?:googleapis|gstatic)\.com\b/.test(attr.value)
      )
        throw Error('Only Google Fonts can be linked.')
    }
  if (added(remoteStyles).length) throw Error('Use a workspace image instead of a remote one.')
  for (const [text, id] of source.matchAll(/@asset\(([^)]*)\)/g))
    if (!assets.has(id) && !before.includes(text)) throw Error('Unknown image reference.')
  for (const hole of added(holes))
    if (!/^\s*(?:[\w$]+(?:\.[\w$]+)*|"[^"]*"|'[^']*'|-?\d+(?:\.\d+)?)\s*$/.test(dc.decode(hole)))
      throw Error('{{' + hole.trim() + '}} is an expression. Compute it in renderVals.')
}

/** Load the runtime the way `like`, a file of the same project, does. */
function tidy(source: string, like = '') {
  const own = loaders(like)
  const load = own.length ? own.join('\n') : defaultLoader
  const found = loaders(source)
  if (own.length && found.length === 1 && found[0] === defaultLoader)
    return source.replace(defaultLoader, () => load)
  return found.length ? source : source.replace(/<head\b[^>]*>/i, (head) => head + '\n' + load)
}

function locked(source: string) {
  return new Map(
    parseSource(source)
      .elements.filter((n) => dc.attrOf(n, 'data-locked') && dc.attrOf(n, 'data-locked')!.value !== 'false')
      .map((n) => [nodeId(n), source.slice(n.start, n.end)]),
  )
}

/** Apply a reply's source edit to the exact text it was shown. */
export function editSource(
  frame: Board,
  value: unknown,
  assets: ReadonlySet<string>,
  taken: string[] = [],
): DCSource {
  const before = frame.dc && annotate(frame.dc)
  const { source: shown, images } = inlineImages(before ?? '')
  let text: string
  if (typeof value === 'string') text = tidy(value, shown)
  else {
    if (!before || !Array.isArray(value) || !value.length || value.length > 100)
      throw Error('Send this frame’s complete source.')
    text = shown
    for (const patch of value as Json[]) {
      const { old, new: next } = patch ?? {}
      if (typeof old !== 'string' || !old || typeof next !== 'string')
        throw Error('Each source change needs old and new text.')
      const at = text.indexOf(old)
      if (at < 0) throw Error('A source change did not match the artboard. Ask again.')
      if (text.indexOf(old, at + 1) >= 0)
        throw Error('A source change matched more than one place. Ask again.')
      text = text.slice(0, at) + next + text.slice(at + old.length)
    }
  }
  checkSource(text, assets, shown)
  if (before) {
    const now = locked(text)
    for (const [id, original] of locked(shown))
      if (now.get(id) !== original) throw Error('Unlock that layer before applying changes.')
  }
  let spent = 0
  text = text.replace(/@inline\((\d+)\)/g, (_, n) => {
    const image = images[Number(n)]
    if (!image) throw Error('Unknown image reference.')
    if ((spent += image.length) > (before?.length ?? 0))
      throw Error('Too many copies of an embedded image.')
    return image
  })
  const clean = strip(text, new Set(frame.dc?.ids))
  return frame.dc
    ? { ...frame.dc, ...clean }
    : { path: componentPath(frame.name, taken, !taken.length), ...clean }
}

/** The file of a new artboard in a created or revised design. */
export function newSource(
  value: unknown,
  path: unknown,
  name: string,
  assets: ReadonlySet<string>,
  taken: string[],
  /** Another artboard of the same project. */
  like = '',
) {
  if (typeof value !== 'string') throw Error('A new artboard needs its complete source.')
  const source = tidy(value, like)
  if (/@inline\(/.test(source)) throw Error('Unknown image reference.')
  checkSource(source, assets, loaders(like).join('\n'))
  let file = componentPath(name, taken, !taken.length)
  if (path !== undefined) {
    if (typeof path !== 'string' || !/^[A-Za-z0-9_][\w-]{0,80}\.dc\.html$/.test(path))
      throw Error('Use a file name such as Cart.dc.html.')
    if (taken.some((p) => p.toLowerCase() === path.toLowerCase()))
      throw Error('Two artboards share a file name.')
    file = path
  }
  taken.push(file)
  return { path: file, ...strip(source) }
}

/** Run a change the way the editor will, and return where it ends up. */
async function rehearse(before: Workspace, after: Workspace) {
  let live = after
  const messages: string[] = []
  const store = {
    read: () => live,
    write: (_: string, fn: (w: Workspace) => void) => {
      live = produce(live, fn)
    },
    notice: (message: string) => void messages.push(message),
  }
  const sync = syncSources(before, after, store)
  if (sync) {
    live = produce(live, sync.apply)
    await sync.settle()
  }
  return { w: live, messages }
}

/** A reply that breaks an artboard's logic is refused, not applied. */
async function verify(design: Design, frame: Board, w: Workspace, before?: Design) {
  const still = await renderStill(design, frame, w.data.assets)
  const reason = still.failed ?? still.issues[0]?.message
  if (!reason) return still
  const old = before?.frames.find((f) => f.id === frame.id)
  if (old?.dc) {
    const was = await renderStill(before!, old, w.data.assets)
    // It already had this problem. The reply did not cause it.
    if ((was.failed ?? was.issues[0]?.message) === reason) return still
  }
  throw Error(frame.name + ' has an error: ' + reason)
}

/** Draw every artboard a reply touches before the reply is applied, so the
 *  chat stores exact before and after states for undo. */
export async function resolveSources(w: Workspace, msg: Message): Promise<Message> {
  const uses = (d?: Design) => d?.frames.some((f) => f.dc)
  try {
    if (msg.creation && uses(msg.creation)) {
      const design: Design = structuredClone(msg.creation)
      const space = produce(w, (draft) => {
        draft.data.designs.push(design)
      })
      const drawn = structuredClone(design)
      for (const frame of drawn.frames) if (frame.dc) frame.html = (await verify(design, frame, space)).html
      const base = produce(w, (draft) => {
        draft.data.designs.push(drawn)
      })
      if (!design.useSystem || !w.data.brand) return { ...msg, creation: drawn }
      const branded = structuredClone(drawn)
      applyBrand({ frames: branded.frames.filter((f) => f.dc) }, w.data.brand)
      const next = await rehearse(
        base,
        produce(w, (draft) => {
          draft.data.designs.push(branded)
        }),
      )
      return { ...msg, creation: structuredClone(next.w.data.designs.find((d) => d.id === design.id)!) }
    }
    if (msg.revision && (uses(msg.revision.before) || uses(msg.revision.after))) {
      const { design, before, after } = msg.revision
      const swap = (value: Design) =>
        produce(w, (draft) => {
          draft.data.designs[draft.data.designs.findIndex((d) => d.id === design)] = value
        })
      const next = await rehearse(swap(before), swap(after))
      const result = next.w.data.designs.find((d) => d.id === design)!
      for (const frame of result.frames) {
        const old = before.frames.find((f) => f.id === frame.id)
        if (frame.dc && frame.dc.source !== old?.dc?.source) await verify(result, frame, next.w, before)
      }
      return {
        ...msg,
        text: note(msg.text, next.messages),
        revision: { ...msg.revision, after: structuredClone(result) },
      }
    }
    if (msg.proposals && w.data.designs.some((d) => uses(d) || msg.proposals!.some((p) => p.dc))) {
      const list = new Map(msg.proposals.map((p) => [p.frame, p]))
      const touched = w.data.designs.some((d) =>
        d.frames.some((f) => list.has(f.id) && (f.dc || list.get(f.id)!.dc)),
      )
      if (!touched) return msg
      const after = produce(w, (draft) => {
        for (const d of draft.data.designs)
          for (const f of d.frames) {
            const p = list.get(f.id)
            if (!p) continue
            f.html = p.after
            if (p.dc?.after) f.dc = p.dc.after
          }
      })
      const next = await rehearse(w, after)
      const proposals: NonNullable<Message['proposals']> = []
      for (const design of next.w.data.designs) {
        const old = w.data.designs.find((d) => d.id === design.id)!
        for (const frame of design.frames) {
          const was = old.frames.find((f) => f.id === frame.id)!
          const changed = was.dc?.source !== frame.dc?.source
          if (was.html === frame.html && !changed) continue
          if (frame.dc && changed) await verify(design, frame, next.w, old)
          const doc = parse(frame.html)
          if (frame.pins.some((p) => getElement(parse(was.html), p.target) && !getElement(doc, p.target)))
            throw Error('This would remove a layer with a comment. Ask to keep it.')
          proposals.push({
            frame: frame.id,
            name: frame.name,
            w: frame.w,
            h: frame.h,
            ...(frame.device && { device: frame.device }),
            before: was.html,
            after: frame.html,
            ...(frame.dc && { dc: { before: was.dc, after: frame.dc } }),
          })
        }
      }
      const { proposals: _, ...rest } = msg
      const text = note(msg.text, next.messages)
      return proposals.length ? { ...rest, text, proposals } : { ...rest, text }
    }
  } catch (error) {
    return { role: 'error', text: 'Could not prepare changes. ' + (error as Error).message }
  }
  return msg
}
const note = (text: string, messages: string[]) => [text, ...new Set(messages)].filter(Boolean).join('\n\n')
