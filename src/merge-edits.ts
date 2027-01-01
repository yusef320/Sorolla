import { normalize, parse } from './html'

const id = (el: Element) => el.getAttribute('data-s') ?? ''
function uniqueLayers(doc: Document) {
  const ids = [...doc.querySelectorAll('body, body *')].map(id)
  return !ids.includes('') && ids.length === new Set(ids).size
}

// Compare the immediate text and child order independently of descendant edits.
function content(el: Element) {
  return JSON.stringify(
    [...el.childNodes].map((n) => (n instanceof Element ? [id(n)] : [n.nodeType, n.nodeValue])),
  )
}

function mergeStyle(base: Element, edit: Element, live: Element) {
  const [a, b, c] = [base, edit, live].map((el) => (el as HTMLElement).style)
  if (!a || !b || !c) return false
  const read = (style: CSSStyleDeclaration, key: string) =>
    [style.getPropertyValue(key), style.getPropertyPriority(key)].join('\n')
  // CSSOM enumerates longhands, including the ones affected by shorthands.
  for (const key of new Set([...a, ...b])) {
    if (read(a, key) === read(b, key) || read(b, key) === read(c, key)) continue
    if (read(a, key) !== read(c, key)) return false
    c.setProperty(key, b.getPropertyValue(key), b.getPropertyPriority(key))
  }
  return true
}

function mergeLayer(base: Element, edit: Element, live: Element): boolean {
  if (base.isEqualNode(edit) || live.isEqualNode(edit)) return true
  if (
    id(base) !== id(edit) ||
    id(base) !== id(live) ||
    base.tagName !== edit.tagName ||
    base.tagName !== live.tagName ||
    live.closest('[data-s-locked="true"]')
  )
    return false
  for (const key of new Set([...base.getAttributeNames(), ...edit.getAttributeNames()])) {
    const [a, b, c] = [base, edit, live].map((el) => el.getAttribute(key))
    if (a === b || b === c) continue
    if (a !== c) {
      if (key !== 'style' || !mergeStyle(base, edit, live)) return false
    } else if (b === null) live.removeAttribute(key)
    else live.setAttribute(key, b)
  }
  const [a, b, c] = [base, edit, live].map(content)
  if (a !== b && a !== c && b !== c) return false
  const children = (el: Element) => new Map([...el.children].map((child) => [id(child), child]))
  const old = children(base),
    next = children(edit),
    now = children(live)
  for (const [key, child] of old) {
    const proposed = next.get(key),
      current = now.get(key)
    if (proposed && current) {
      if (!mergeLayer(child, proposed, current)) return false
    } else {
      // Deleting or moving a subtree conflicts with editing it.
      const retained = proposed ?? current
      if (retained && !child.isEqualNode(retained)) return false
    }
  }
  for (const [key, child] of next) {
    if (!old.has(key) && now.has(key) && !child.isEqualNode(now.get(key)!)) return false
  }
  if (a !== b && b !== c) {
    if (live.querySelector('[data-s-locked="true"]')) return false
    live.replaceChildren(
      ...[...edit.childNodes].map(
        (node) =>
          (node instanceof Element && now.get(id(node))) || live.ownerDocument.importNode(node, true),
      ),
    )
  }
  return true
}

// Three-way merge against the exact page sent to the agent. Only the detached
// live copy is mutated, so a conflict anywhere discards the entire candidate.
export function mergeEdits(before: string, after: string, live: string): string | undefined {
  if (typeof DOMParser === 'undefined') return
  const [old, next, page] = [before, after, live].map(parse)
  if (![old, next, page].every(uniqueLayers)) return
  if (!old.head.isEqualNode(next.head)) {
    if (!old.head.isEqualNode(page.head) && !next.head.isEqualNode(page.head)) return
    page.head.replaceWith(page.importNode(next.head, true))
  }
  if (!mergeLayer(old.body, next.body, page.body) || !uniqueLayers(page)) return
  return normalize(page.documentElement.outerHTML)
}

// The stretch of text two versions disagree on, widened to whole lines so two
// changes to one element never interleave.
function changedRange(old: string, next: string) {
  let start = 0
  while (start < old.length && start < next.length && old[start] === next[start]) start++
  let end = 0
  while (
    end < old.length - start &&
    end < next.length - start &&
    old[old.length - 1 - end] === next[next.length - 1 - end]
  )
    end++
  start = old.lastIndexOf('\n', start - 1) + 1
  const line = old.indexOf('\n', old.length - end)
  const stop = line < 0 ? old.length : line
  return { start, stop, text: next.slice(start, next.length - (old.length - stop)) }
}

/** Combine two edits of one source file if they are on separate lines. */
export function mergeText(before: string, after: string, live: string): string | undefined {
  if (before === live || after === live) return after
  if (before === after) return live
  const [a, b] = [changedRange(before, after), changedRange(before, live)].sort((x, y) => x.start - y.start)
  if (a.stop >= b.start) return
  return before.slice(0, a.start) + a.text + before.slice(a.stop, b.start) + b.text + before.slice(b.stop)
}
