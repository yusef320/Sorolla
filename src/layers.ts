import { inspectHTML, getElement, normalize, parse, uid } from './html'
import type { Board } from './model'
import { edit, notice } from './store'

export type LayerAction =
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'delete'
  | 'forward'
  | 'front'
  | 'backward'
  | 'back'
  | 'group'
  | 'ungroup'
  | 'lock'
  | 'unlock'

const locked = '[data-s-locked="true"]'
export const isLocked = (el: Element) => !!el.closest(locked)

function layer(doc: Document, id: string) {
  const el = getElement(doc, id)
  return el && el !== doc.body && doc.body.contains(el) ? el : null
}

// Logical membership avoids changing flex/grid flow, selectors and containing blocks.
export function groupIds(doc: Document, id: string): string[] {
  const el = layer(doc, id)
  if (!el) return []
  const group = el.dataset.sGroup
  if (!group) return [id]
  const others = doc.body.querySelectorAll<HTMLElement>('[data-s-group="' + CSS.escape(group) + '"]')
  return [id, ...Array.from(others, (member) => member.dataset.s!).filter((key) => key && key !== id)]
}

function members(doc: Document, ids: string[], drill = false) {
  const expanded = new Set<string>()
  for (const id of ids) {
    if (expanded.has(id)) continue
    for (const key of drill ? [id] : groupIds(doc, id)) expanded.add(key)
  }
  const elements = [...expanded].map((id) => layer(doc, id)).filter((el) => el !== null)
  // Parent translation moves its descendants exactly once.
  if (elements.length < 2) return elements
  const selected = new Set(elements)
  return elements.filter((el) => {
    for (let parent = el.parentElement; parent; parent = parent.parentElement)
      if (selected.has(parent)) return false
    return true
  })
}

export function selectedIds(doc: Document, ids: string[]) {
  return members(doc, ids).map((el) => el.dataset.s!)
}

// An editor delta is already in frame pixels. Convert it to local CSS pixels
// only when an ancestor applies a transform (frame zoom is outside this DOM).
function translationMatrix(el: HTMLElement) {
  const win = el.ownerDocument.defaultView
  if (!win) return
  let m = new DOMMatrix()
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    const css = win.getComputedStyle(parent)
    const [sx, sy = sx] = css.scale
      .split(' ')
      .map((value) => (value.endsWith('%') ? parseFloat(value) / 100 : Number(value)))
    const angle = parseFloat(css.rotate)
    let matrix = new DOMMatrix()
    if (Number.isFinite(angle)) matrix = matrix.rotate(angle)
    if (Number.isFinite(sx)) matrix = matrix.scale(sx, sy)
    if (css.transform !== 'none') matrix = matrix.multiply(new DOMMatrix(css.transform))
    m = matrix.multiply(m)
  }
  return m.inverse()
}

function localDelta(el: HTMLElement, x: number, y: number, inverse = translationMatrix(el)) {
  const point = inverse?.transformPoint(new DOMPoint(x, y, 0, 0))
  return point && Number.isFinite(point.x + point.y) ? point : { x, y }
}

export function translate(el: HTMLElement, x: number, y: number, live?: Document) {
  if (isLocked(el) || (!x && !y)) return
  prepareTranslate(el, live)(x, y)
}

// Resolve original styles and ancestor transforms once per drag. Pointer
// movements then need only matrix arithmetic and batched style writes.
export function prepareTranslate(el: HTMLElement, live?: Document) {
  const source = (live && getElement(live, el.dataset.s || '')) || el
  const css = source.ownerDocument.defaultView?.getComputedStyle(source)
  const inverse = translationMatrix(source)
  const inline = css?.display === 'inline' || (!css && el.tagName === 'SPAN' && !el.style.display)
  const value = css?.translate || el.style.translate
  // Keep percentage translations responsive; split outside calc() expressions.
  const parts = value && value !== 'none' ? value.split(/\s+(?![^()]*\))/) : []
  const add = (prev: string | undefined, amount: number) => {
    const round = (n: number) => Math.round(n * 100) / 100
    if (!prev || /^-?[\d.]+px$/.test(prev)) return round((parseFloat(prev || '0') || 0) + amount) + 'px'
    return 'calc(' + prev + ' + ' + round(amount) + 'px)'
  }
  return (x: number, y: number) => {
    const delta = localDelta(source, x, y, inverse)
    el.style.translate = [add(parts[0], delta.x), add(parts[1], delta.y), ...parts.slice(2)].join(' ')
    if (inline) el.style.display = 'inline-block'
  }
}

export function moveLayers(
  doc: Document,
  ids: string[],
  dx: number,
  dy: number,
  live?: Document,
  drill = false,
) {
  const nodes = members(doc, ids, drill)
  if (nodes.some(isLocked)) return
  for (const node of nodes) translate(node, dx, dy, live)
}

type Snapshot = {
  source: HTMLElement
  parent?: string
  floating: boolean
  appearance?: Record<string, string>
  translation?: string
  step?: { x: number; y: number }
  box?: { x: number; y: number; w: number; h: number; pageX: number; pageY: number }
}
type Clipboard = { frame: string; items: Snapshot[]; n: number }
let clipboard: Clipboard | undefined

// A different slide may have a completely different stylesheet. Keep selected
// text and shape properties without copying expanded image data or asset URLs.
const paint = [
  'color',
  'background-color',
  'border-radius',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'text-align',
  'text-transform',
  'text-shadow',
  'padding',
  'box-shadow',
  'opacity',
  'object-fit',
  'object-position',
]

function capture(frame: Board, nodes: HTMLElement[], live?: Document): Clipboard {
  const items = nodes.map((node) => {
    const original = live && layer(live, node.dataset.s!)
    const source = node.cloneNode(true) as HTMLElement
    const parent = node.parentElement?.dataset.s
    const win = live?.defaultView
    if (!original || !win) return { source, parent, floating: true }
    const style = win.getComputedStyle(original)
    const rect = original.getBoundingClientRect()
    const floating = ['absolute', 'fixed'].includes(style.position)
    // offsetWidth and offsetHeight round fractional line heights. Preserve the
    // original border-box size before removing a duplicate from layout flow.
    const dimension = (key: 'width' | 'height', sides: string[], fallback: number) => {
      if (!style[key].endsWith('px')) return fallback
      const base = parseFloat(style[key])
      if (style.boxSizing === 'border-box') return base
      return sides.reduce(
        (n, side) =>
          n +
          parseFloat(style.getPropertyValue('padding-' + side)) +
          parseFloat(style.getPropertyValue('border-' + side + '-width')),
        base,
      )
    }
    const box = {
      x: original.offsetLeft,
      y: original.offsetTop,
      w: dimension('width', ['left', 'right'], original.offsetWidth || rect.width),
      h: dimension('height', ['top', 'bottom'], original.offsetHeight || rect.height),
      pageX: rect.left + win.scrollX,
      pageY: rect.top + win.scrollY,
    }
    const appearance = Object.fromEntries(paint.map((key) => [key, style.getPropertyValue(key)]))
    return {
      source,
      parent,
      floating,
      box,
      appearance,
      translation: style.translate,
      step: localDelta(original, 18, 18),
    }
  })
  return { frame: frame.id, items, n: 0 }
}

function paste(doc: Document, frame: Board, data: Clipboard) {
  const groups = new Map<string, string>()
  const same = data.frame === frame.id
  const offset = 18 * ++data.n
  return data.items.map(({ source, parent, box, floating, appearance, translation, step }) => {
    const host = same && parent && layer(doc, parent)
    const local = same && (!parent || parent === doc.body.dataset.s || (host && !isLocked(host)))
    const into = (local && host) || doc.body
    const clone = source.cloneNode(true) as HTMLElement
    // Copy only design markup. Comments remain associated with the original IDs.
    for (const node of [clone, ...clone.querySelectorAll<HTMLElement>('*')]) {
      node.dataset.s = uid()
      delete node.dataset.sLocked
      const group = node.dataset.sGroup
      if (group) {
        if (!groups.has(group)) groups.set(group, uid())
        node.dataset.sGroup = groups.get(group)
      }
    }
    if (!local && appearance) {
      for (const [key, value] of Object.entries(appearance)) if (value) clone.style.setProperty(key, value)
    }
    if (box && (!local || !floating)) {
      Object.assign(clone.style, {
        position: 'absolute',
        right: 'auto',
        bottom: 'auto',
        margin: '0',
        boxSizing: 'border-box',
        width: box.w + 'px',
        height: box.h + 'px',
        left: (local ? box.x : box.pageX) + 'px',
        top: (local ? box.y : box.pageY) + 'px',
      })
    }
    into.append(clone)
    // Pasting after the original moves must still use the copied position.
    if (!local) clone.style.translate = 'none'
    else if (translation) clone.style.translate = translation
    if (local && step) translate(clone, step.x * data.n, step.y * data.n)
    else translate(clone, offset, offset)
    return clone.dataset.s!
  })
}

// Adjust z-indices only. Reordering the actual DOM would also move flex and grid
// cells, break nth-child styling and change keyboard navigation order.
function stack(nodes: HTMLElement[], action: LayerAction, live?: Document) {
  const chosen = new Set(nodes)
  const forward = action === 'forward' || action === 'front'
  const edge = action === 'front' || action === 'back'
  for (const parent of new Set(nodes.map((el) => el.parentElement!))) {
    const container = live && getElement(live, parent.dataset.s || '')
    const gridOrFlex =
      container && /grid|flex/.test(live.defaultView?.getComputedStyle(container).display || '')
    const items = Array.from(parent.children)
      .filter((el) => el.hasAttribute('data-s') && !el.matches('script,style,link,meta'))
      .map((element, i) => {
        const el = element as HTMLElement
        const ref = live && layer(live, el.dataset.s!)
        const css = (ref && live.defaultView?.getComputedStyle(ref)) || el.style
        return {
          el,
          i,
          z: Number(css.zIndex) || 0,
          position: css.position || 'static',
          active: chosen.has(el),
        }
      })
      .sort((a, b) => a.z - b.z || a.i - b.i)
    // The operation is symmetric if we reverse the axis.
    if (!forward) items.reverse()
    const before = [...items]
    if (edge) items.sort((a, b) => Number(a.active) - Number(b.active))
    else
      for (let i = items.length - 2; i >= 0; i--) {
        if (items[i].active && !items[i + 1].active) [items[i], items[i + 1]] = [items[i + 1], items[i]]
      }
    if (items.every((item, i) => before[i] === item)) continue
    const sign = forward ? 1 : -1
    let previous = -Infinity
    const ranks = items.map((item, i) => {
      const moved = item.active && item !== before[i]
      const minimum = previous + (moved || (i > 0 && items[i - 1].i * sign > item.i * sign) ? 1 : 0)
      previous = Math.max(minimum, item.z * sign)
      return previous * sign
    })
    // Avoid introducing negative stacks behind the frame's own background.
    const shift = Math.max(0, Math.min(0, ...items.map((i) => i.z)) - Math.min(...ranks))
    items.forEach(({ el, z, position }, i) => {
      const rank = ranks[i] + shift
      if (rank === z) return
      if (position === 'static' && !gridOrFlex) {
        el.style.position = 'relative'
        el.style.inset = 'auto'
      }
      el.style.zIndex = String(rank)
    })
  }
}

export function layerStatus(frame: Board, ids: string[], drill = false) {
  const nodes = members(inspectHTML(frame.html), ids, drill)
  const groups = new Set(nodes.map((el) => el.dataset.sGroup))
  return {
    count: nodes.length,
    canPaste: !!clipboard,
    locked: nodes.some(isLocked),
    grouped: nodes.some((el) => !!el.dataset.sGroup),
    canGroup: nodes.length > 1 && (groups.size > 1 || groups.has(undefined)),
  }
}

export function runLayerAction(
  action: LayerAction,
  frame: Board,
  ids: string[],
  live?: Document,
  drill = false,
): string[] {
  const doc = parse(frame.html)
  const nodes = members(doc, ids, drill)
  if (!nodes.length && action !== 'paste') return []
  if (action === 'copy') {
    clipboard = capture(frame, nodes, live)
    return ids
  }
  if (action !== 'unlock' && action !== 'paste' && nodes.some(isLocked)) {
    notice('Unlock the selection before editing it.')
    return ids
  }
  let result = nodes.map((el) => el.dataset.s!)
  switch (action) {
    case 'paste':
      if (!clipboard) return ids
      result = paste(doc, frame, clipboard)
      break
    case 'duplicate':
      result = paste(doc, frame, capture(frame, nodes, live))
      break
    case 'delete':
      if (
        frame.pins.some((pin) => {
          const target = getElement(doc, pin.target)
          return target && nodes.some((el) => el.contains(target))
        })
      ) {
        notice('Resolve comments on this layer before deleting it.')
        return ids
      }
      if (nodes.some((el) => el.querySelector(locked))) {
        notice('Unlock nested layers before deleting this selection.')
        return ids
      }
      nodes.forEach((el) => el.remove())
      result = []
      break
    case 'group': {
      if (nodes.length < 2) return ids
      const group = uid()
      for (const node of nodes) node.dataset.sGroup = group
      break
    }
    case 'ungroup':
      for (const el of nodes)
        for (const id of groupIds(doc, el.dataset.s!)) delete layer(doc, id)!.dataset.sGroup
      break
    case 'lock':
      for (const el of nodes) el.dataset.sLocked = 'true'
      break
    case 'unlock':
      for (const el of nodes) {
        const owner = el.closest<HTMLElement>(locked)
        if (owner) for (const id of groupIds(doc, owner.dataset.s!)) delete layer(doc, id)!.dataset.sLocked
      }
      break
    default:
      stack(nodes, action, live)
  }
  const html = normalize(doc.documentElement.outerHTML)
  edit((d) => {
    const target = d.frames.find((b) => b.id === frame.id)
    if (target && target.html === frame.html) target.html = html
  })
  return result
}
