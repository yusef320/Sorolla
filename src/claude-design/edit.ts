import { parse, textOnly } from '../html'
import type { Design } from '../model'
import {
  annotate,
  dc,
  escapeRegExp,
  importTarget,
  layerId,
  literals,
  nodeId,
  parseSource,
  relative,
  scriptValue,
  sources,
  splice,
  strip,
  tweakSplices,
  type DCSource,
  type Splice,
} from './source'
import type { DCAttr, DCFile, DCNode } from './runtime'

// Every editing tool in Sorolla changes a frame's rendered HTML. This module
// compares two renders and makes the same change in the component source:
//   - Text, style, attributes, new, moved and deleted layers splice the
//     template. Bytes that did not change stay exactly as they were.
//   - A row drawn by <sc-for> shares one template, so its edits reach every row.
//   - Text drawn by a {{hole}} changes the value behind it: a tweak default, an
//     attribute on the importing component, or a plain value in the script.
//   - Anything inside an imported component changes that component's own file.
//     Moving one keeps the others in place.
//   - What cannot be expressed is reported. The caller tells the user.

type Change = { path: string; splices: Splice[] }
/** Alternatives for one bound value, best first. A render picks the right one. */
type Choice = { options: Change[][]; expect: Expectation }
export type Expectation = { id: string; name: string; value: string }
export type SourceFiles = Map<string, Pick<DCSource, 'source' | 'ids'>>
export type EditPlan = {
  files: (picks?: number[]) => SourceFiles
  choices: Choice[]
  /** A file as it was before this edit. */
  untouched: (path: string) => Pick<DCSource, 'source' | 'ids'> | undefined
  problems: string[]
  notes: string[]
}
type Spot = { path: string; id: string; rows: number[]; node: DCNode; outer?: Spot }

const computed =
  'That value is worked out by the design’s logic. Ask for the change in chat, or edit the source.'
const listRow = 'That row comes from a list. Ask in chat to change the list, or edit the source.'
const everyRow = 'This layer repeats in a list, so every row changed.'
const compact = (s: string) => s.replace(/\s+/g, ' ').trim()

export function reconcile(
  beforeHTML: string,
  afterHTML: string,
  entry: string,
  design: Pick<Design, 'frames' | 'claude'>,
  /** Frame paths before and after, for one-based data-go links. */
  order: { before: (string | undefined)[]; after: (string | undefined)[] },
): EditPlan {
  const B = parse(beforeHTML)
  const A = parse(afterHTML)
  const all = sources(design)
  const problems = new Set<string>()
  const notes = new Set<string>()
  const choices: Choice[] = []
  type Work = { file: DCFile; nodes: Map<string, DCNode>; splices: Splice[]; ids: Set<string> }
  const open = new Map<string, Work>()
  function work(path: string) {
    let w = open.get(path)
    if (!w) {
      const item = all.get(path)!
      const file = parseSource(annotate(item))
      w = {
        file,
        nodes: new Map(file.elements.map((n) => [nodeId(n), n])),
        splices: [],
        ids: new Set(item.ids),
      }
      open.set(path, w)
    }
    return w
  }
  function locate(rendered: string): Spot | undefined {
    const parts = rendered.split('--')
    let path = entry
    let spot: Spot | undefined
    for (let i = 0; i < parts.length;) {
      const id = i ? parts[i].slice(1) : parts[i]
      if (i && parts[i][0] !== 'c') return
      if (!all.has(path)) return
      const node = work(path).nodes.get(id)
      if (!node) return
      const rows = parts[i + 1]?.[0] === 'r' && /^r[\d-]+$/.test(parts[i + 1]) ? parts[++i].slice(1) : ''
      spot = { path, id, node, rows: rows ? rows.split('-').map(Number) : [], outer: spot }
      i++
      if (i < parts.length) {
        const target = importTarget(all, path, dc.attrOf(node, 'name')?.value ?? '')
        if (!target) return
        path = target
      }
    }
    return spot
  }
  const add = (path: string, ...splices: Splice[]) => work(path).splices.push(...splices)
  const index = (doc: Document) => {
    const map = new Map<string, HTMLElement>()
    for (const el of doc.body.querySelectorAll<HTMLElement>('[data-s]')) map.set(el.dataset.s!, el)
    return map
  }
  const before = index(B)
  const after = index(A)

  // ---- Values behind holes

  function propName(code: string, key: string) {
    return (
      new RegExp(
        '(?:^|[\\s{,(])' +
          escapeRegExp(key) +
          '\\s*[:=]\\s*(?:String\\()?(?:this\\s*\\.\\s*)?props\\s*(?:\\?\\.|\\.)\\s*([\\w$]+)',
      ).exec(code)?.[1] ?? key
    )
  }
  function resolve(spot: Spot, hole: string, old: string, next: string, depth = 0): Change[][] {
    const { file } = work(spot.path)
    const code = file.script?.kids[0]
    const text = code?.name ?? ''
    const keys = hole.trim().split('.')
    const leaf = keys.at(-1)!
    const options: Change[][] = []
    const prop = propName(text, keys[0])
    const typed = (value: unknown) =>
      typeof value === 'number' && next.trim() !== '' && String(Number(next)) === next.trim()
        ? Number(next)
        : next
    if (keys.length === 1 && spot.path === entry && Object.hasOwn(file.props, prop)) {
      const value = file.props[prop].default
      const splices = String(value) === old && tweakSplices(file, prop, typed(value))
      if (splices) options.push([{ path: spot.path, splices }])
    }
    if (spot.outer && depth < 8) {
      const host = spot.outer
      const attr = host.node.attrs.find(
        (a) => a.name.replace(/-/g, '').toLowerCase() === prop.toLowerCase(),
      )
      const whole = attr && /^\s*\{\{([^{}]*)\}\}\s*$/.exec(attr.value)
      if (whole)
        options.push(...resolve(host, [whole[1].trim(), ...keys.slice(1)].join('.'), old, next, depth + 1))
      else if (attr && !attr.value.includes('{{') && attr.value === old && keys.length === 1)
        options.push([
          {
            path: host.path,
            splices: [{ start: attr.vs, end: attr.ve, text: quoted(work(host.path).file, attr, next) }],
          },
        ])
    }
    if (code) {
      const row = spot.rows.at(-1) ?? 0
      const found = literals(text).filter((l) => String(l.value) === old && typeof l.value !== 'boolean')
      const keyed = literals(text).filter((l) => l.key === leaf)
      const rank = (l: (typeof found)[number]) =>
        (keyed[row]?.start === l.start ? -4 : 0) + (l.key === leaf ? -2 : 0)
      for (const l of found.sort((a, b) => rank(a) - rank(b) || a.start - b.start).slice(0, 12)) {
        const value = l.quote ? next : typed(l.value)
        options.push([
          {
            path: spot.path,
            splices: [
              { start: code.start + l.start, end: code.start + l.end, text: scriptValue(value, l.quote) },
            ],
          },
        ])
      }
    }
    return options
  }
  function bind(spot: Spot, hole: string, old: string, next: string, expect: Expectation) {
    const options = resolve(spot, hole, old, next)
    if (!options.length) {
      problems.add(computed)
      return
    }
    // Several rows can show one value. Ask for each change only once.
    if (choices.some((c) => c.expect.id === expect.id && c.expect.name === expect.name)) return
    choices.push({ options, expect })
  }
  function quoted(file: DCFile, attr: DCAttr, value: string) {
    return file.source[attr.vs - 1] === "'" ? dc.escape(value).replace(/'/g, '&#39;') : dc.quote(value)
  }

  /** Line up a template string with what it drew, then find what changed. */
  function rebind(
    spot: Spot,
    template: string,
    old: string,
    next: string,
    expect: Expectation,
    write: (text: string) => void,
    flexible = false,
  ) {
    const pieces = template.split(/\{\{([^{}]*)\}\}/)
    const literal = (s: string) =>
      flexible ? s.split(/\s+/).map(escapeRegExp).join('\\s*') : escapeRegExp(s)
    const pattern = new RegExp(
      '^' +
        (flexible ? '\\s*' : '') +
        pieces.map((p, i) => (i % 2 ? '([\\s\\S]*?)' : literal(dc.decode(p)))).join('') +
        (flexible ? '\\s*' : '') +
        '$',
    )
    const was = pattern.exec(old)
    if (!was) {
      problems.add(computed)
      return
    }
    const now = pattern.exec(next)
    if (now) {
      for (let i = 1; i < was.length; i++)
        if (was[i] !== now[i]) bind(spot, pieces[i * 2 - 1], was[i], now[i], expect)
      return
    }
    // The bound values are intact, so the words around them changed.
    let pos = 0
    let out = ''
    for (let i = 1; i < was.length; i++) {
      const value = was[i]
      const at = value ? next.indexOf(value, pos) : pos
      if (at < 0) {
        problems.add(
          pieces.length === 3 && !compact(pieces[0] + pieces[2])
            ? computed
            : 'That text mixes fixed words with a value from the logic. Change one of them at a time.',
        )
        return
      }
      out += dc.escape(next.slice(pos, at)) + '{{' + pieces[i * 2 - 1] + '}}'
      pos = at + value.length
    }
    write(out + dc.escape(next.slice(pos)))
  }

  // ---- Attributes and styles

  const probe = document.implementation.createHTMLDocument('')
  function css(text: string) {
    const el = probe.createElement('div')
    el.style.cssText = text
    return el.style
  }
  function setAttr(spot: Spot, name: string, value: string | null, old: string | null, rendered: string) {
    const { file } = work(spot.path)
    const attr =
      dc.attrOf(spot.node, name) ??
      (name === 'class'
        ? dc.attrOf(spot.node, 'classname')
        : name === 'for'
          ? dc.attrOf(spot.node, 'htmlfor')
          : undefined)
    if (!attr) {
      if (value === null) return
      const end = spot.node.open - (file.source[spot.node.open - 2] === '/' ? 2 : 1)
      add(spot.path, { start: end, end, text: ' ' + name + '="' + dc.quote(value) + '"' })
      return
    }
    if (value === null) {
      if (attr.value.includes('{{')) problems.add(computed)
      else add(spot.path, { start: attr.start - 1, end: attr.end, text: '' })
      return
    }
    const write = (raw: string) => {
      const q = file.source[attr.vs - 1]
      if (attr.vs === attr.end || (q !== '"' && q !== "'"))
        add(spot.path, {
          start: attr.start,
          end: attr.end,
          text: attr.name + '="' + raw.replace(/"/g, '&quot;') + '"',
        })
      else
        add(spot.path, {
          start: attr.vs,
          end: attr.ve,
          text: raw.replaceAll(q, q === '"' ? '&quot;' : '&#39;'),
        })
    }
    if (!attr.value.includes('{{')) write(dc.escape(value))
    else
      rebind(spot, attr.value, original(spot, attr, old ?? ''), value, { id: rendered, name, value }, write)
  }
  // An image shows as a workspace asset, but the logic names its original file.
  function original(spot: Spot, attr: DCAttr, shown: string) {
    const id = /^@asset\(([\w-]+)\)$/.exec(shown)?.[1]
    if (!id || !/^\s*\{\{[^{}]*\}\}\s*$/.test(attr.value)) return shown
    const paths = Object.entries(design.claude?.files ?? {})
      .filter(([, f]) => f.asset === id)
      .map(([path]) => path)
    const values: string[] = []
    for (const path of open.keys())
      for (const l of literals(work(path).file.script?.kids[0]?.name ?? ''))
        if (
          typeof l.value === 'string' &&
          paths.some(
            (p) => dc.join(spot.path, l.value as string) === p || dc.join('', l.value as string) === p,
          )
        )
          values.push(l.value)
    return values[spot.rows.at(-1) ?? 0] ?? values[0] ?? shown
  }
  type Declaration = { name: string; start: number; end: number; vs: number; ve: number; value: string }
  function declarations(text: string) {
    const out: Declaration[] = []
    let start = 0
    let depth = 0
    let q = ''
    for (let i = 0; i <= text.length; i++) {
      const c = text[i]
      if (q) {
        if (c === q) q = ''
      } else if (c === '"' || c === "'") q = c
      else if (c === '(' || c === '{') depth++
      else if (c === ')' || c === '}') depth--
      if (i < text.length && (c !== ';' || depth > 0 || q)) continue
      const part = text.slice(start, i)
      const colon = part.indexOf(':')
      if (colon > 0) {
        const raw = part.slice(colon + 1)
        const lead = raw.length - raw.trimStart().length
        const vs = start + colon + 1 + lead
        out.push({
          name: part.slice(0, colon).trim(),
          start,
          end: i,
          vs,
          ve: vs + raw.trim().length,
          value: raw.trim(),
        })
      }
      start = i + 1
    }
    return out
  }
  function restyle(spot: Spot, was: string, now: string, rendered: string) {
    const old = css(was)
    const next = css(now)
    const set = declarations(next.cssText).filter((d) => {
      const priority = next.getPropertyPriority(d.name)
      return (
        old.getPropertyValue(d.name) !== next.getPropertyValue(d.name) ||
        old.getPropertyPriority(d.name) !== priority
      )
    })
    const gone = declarations(old.cssText)
      .map((d) => d.name)
      .filter((name) => !next.getPropertyValue(name))
    if (!set.length && !gone.length) return
    const attr = dc.attrOf(spot.node, 'style')
    if (!attr) return setAttr(spot, 'style', next.cssText, null, rendered)
    if (/^\s*\{\{[^{}]*\}\}\s*$/.test(attr.value)) {
      problems.add(
        'This layer’s look comes from the design’s logic. Ask for the change in chat, or edit the source.',
      )
      return
    }
    // Keep the author's order and formatting. Only the changed values move.
    const { file } = work(spot.path)
    let text = attr.value
    const list = () => declarations(text)
    const put = (name: string, value: string) => {
      const found = list().findLast((d) => d.name.toLowerCase() === name)
      if (found) {
        if (found.value.includes('{{'))
          notes.add('That style followed a tweak or the logic. It is now fixed on this layer.')
        text = text.slice(0, found.vs) + value + text.slice(found.ve)
      } else text = text.trimEnd().replace(/;$/, '') + (text.trim() ? '; ' : '') + name + ': ' + value
    }
    for (const name of gone) {
      const found = list().filter((d) => d.name.toLowerCase() === name)
      for (const d of found.reverse()) text = (text.slice(0, d.start) + text.slice(d.end + 1)).trim()
    }
    for (const d of set) put(d.name.toLowerCase(), d.value)
    // Removing one side of a shorthand cannot be spliced. Write the full style.
    if (!text.includes('{{')) {
      const result = css(text)
      const names = new Set([...Array.from(result), ...Array.from(next)])
      if ([...names].some((n) => result.getPropertyValue(n) !== next.getPropertyValue(n)))
        text = next.cssText
    }
    const q = file.source[attr.vs - 1]
    add(spot.path, {
      start: attr.vs,
      end: attr.ve,
      text: q === "'" ? dc.escape(text).replace(/'/g, '&#39;') : dc.quote(text),
    })
  }

  // ---- Links

  function link(spot: Spot, el: HTMLElement, value: string | null, rendered: string) {
    const target = value ? order.after[Number(value) - 1] : undefined
    if (value && !target) {
      problems.add('Name and import that screen before linking to it.')
      return
    }
    const name = spot.node.name.toLowerCase()
    const href = target && relative(spot.path, target)
    if (name === 'a' || name === 'area') {
      setAttr(spot, 'href', href ?? null, null, rendered)
      return
    }
    // The format only links real anchors. A linked button becomes one.
    if (!href) return
    if (
      spot.node.kids.some((k) => /^(?:sc-|dc-)/i.test(k.name)) ||
      el.querySelector('a,button,input,select,textarea')
    ) {
      problems.add('Only a simple button or box can link to another screen.')
      return
    }
    const { file } = work(spot.path)
    const start = spot.node.start + 1
    add(spot.path, { start, end: start + spot.node.name.length, text: 'a' })
    if (spot.node.close < spot.node.end)
      add(spot.path, { start: spot.node.close, end: spot.node.end, text: '</a>' })
    const end = spot.node.open - (file.source[spot.node.open - 2] === '/' ? 2 : 1)
    const style = dc.attrOf(spot.node, 'style')
    const base =
      name === 'button'
        ? 'display: inline-block; box-sizing: border-box; text-align: center; text-decoration: none; '
        : 'text-decoration: none; color: inherit; '
    if (style) add(spot.path, { start: style.vs, end: style.vs, text: base })
    add(spot.path, {
      start: end,
      end,
      text: ' href="' + href + '"' + (style ? '' : ' style="' + base.trim() + '"'),
    })
    notes.add('Linked. Links in a Claude Design are anchors, so this layer is one now.')
  }

  // ---- Structure

  /** Serialize added markup. Layers that already exist keep their own source. */
  function emit(el: Element, path: string): string {
    const id = el.getAttribute('data-s') ?? ''
    const known = before.has(id) && !(el.localName === 'br') ? locate(id) : undefined
    if (known && known.path === path && !known.rows.length) {
      const { file, splices } = work(path)
      const { start, end } = known.node
      const inner = splices.filter(
        (s) => s.start >= start && s.end <= end && !(s.start === start && s.end === end),
      )
      splices.push({ start, end, text: '' })
      return splice(
        file.source.slice(start, end),
        inner.map((s) => ({ ...s, start: s.start - start, end: s.end - start })),
      )
    }
    if (known && !known.outer && known.rows.length) problems.add(listRow)
    const tag = el.namespaceURI === 'http://www.w3.org/1999/xhtml' ? el.localName : el.tagName
    let html = '<' + tag + ' data-s="' + (id && !id.includes('--') ? id : layerId()) + '"'
    for (const a of el.attributes) {
      if (a.name === 'data-s' || /^on/i.test(a.name)) continue
      if (a.name === 'data-go') {
        const target = order.after[Number(a.value) - 1]
        if (target && el.localName === 'a') html += ' href="' + relative(path, target) + '"'
        continue
      }
      if (a.name === 'href' && a.value === '#' && el.hasAttribute('data-go')) continue
      html += ' ' + (a.name === 'data-s-locked' ? 'data-locked' : a.name) + '="' + dc.quote(a.value) + '"'
    }
    html += '>'
    if (/^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/.test(tag)) return html
    for (const kid of el.childNodes)
      if (kid.nodeType === 1) html += emit(kid as Element, path)
      else if (kid.nodeType === 3) html += plain(kid.textContent ?? '')
    return html + '</' + tag + '>'
  }
  // Typed braces are words, not a binding.
  const plain = (s: string) => dc.escape(s).replace(/\{(?=\{)/g, '{<!-- -->')

  function editText(spot: Spot, el: HTMLElement, old: string, next: string) {
    const id = el.dataset.s!
    const kids = spot.node.kids.filter((k) => k.type !== 'comment')
    if (
      spot.node.name.toLowerCase() === 'img' ||
      kids.some((k) => k.type === 'el' && k.name.toLowerCase() !== 'br')
    ) {
      problems.add(computed)
      return
    }
    const start = spot.node.open
    const end = spot.node.close
    const { file } = work(spot.path)
    const inner = file.source.slice(start, end)
    const breaks = (s: string) => plain(s).replace(/\n/g, '<br>')
    if (!inner.includes('{{')) {
      const lead = /^\s*/.exec(inner)![0]
      const tail = inner.trim() ? /\s*$/.exec(inner)![0] : ''
      const text = breaks(next)
      add(spot.path, {
        start,
        end,
        text: (/^\s/.test(text) ? '' : lead) + text + (/\s$/.test(text) ? '' : tail),
      })
      return
    }
    if (kids.some((k) => k.type === 'el')) {
      const lines = inner.split(/<br\b[^>]*>/i)
      const was = old.split('\n')
      const now = next.split('\n')
      if (lines.length === was.length && lines.length === now.length) {
        let pos = start
        lines.forEach((line, i) => {
          const from = file.source.indexOf(line, pos)
          pos = from + line.length
          if (compact(was[i]) !== compact(now[i])) part(line, was[i], now[i], from)
        })
      } else problems.add('Change the lines of this text one at a time.')
      return
    }
    part(inner, old, next, start)
    if (next.includes('\n') && !/pre/.test(el.style.whiteSpace))
      restyle(spot, el.style.cssText, el.style.cssText + ';white-space:pre-line', id)
    function part(template: string, was: string, now: string, from: number) {
      rebind(
        spot,
        template,
        was.trim(),
        now.trim(),
        { id, name: '', value: next },
        (text) =>
          add(spot.path, { start: from, end: from + template.length, text: text.replace(/\n/g, '<br>') }),
        true,
      )
    }
  }
  const lines = (el: Element) =>
    Array.from(el.childNodes, (n) =>
      n.nodeName === 'BR' ? '\n' : n.nodeType === 3 ? n.textContent : '',
    ).join('')

  function attributes(id: string, was: HTMLElement, now: HTMLElement, done: Set<string>) {
    const names = new Set([...was.getAttributeNames(), ...now.getAttributeNames()])
    const changed = [...names].filter(
      (name) => name !== 'data-s' && was.getAttribute(name) !== now.getAttribute(name),
    )
    if (!changed.length) return
    const spot = locate(id)
    if (!spot) {
      problems.add('A layer could not be matched to the design source.')
      return
    }
    for (const name of changed) {
      const value = now.getAttribute(name)
      const old = was.getAttribute(name)
      if (name === 'data-go-hash' || (name === 'href' && (value === '#' || old === '#'))) continue
      if (name === 'data-go') {
        // Reordering screens renumbers a link without changing its target.
        if (old && value && order.before[Number(old) - 1] === order.after[Number(value) - 1]) continue
        if (once(spot, name)) link(spot, now, value, id)
        continue
      }
      if (name === 'data-s-locked') {
        if (once(spot, name)) setAttr(spot, 'data-locked', value, old, id)
        continue
      }
      if (name === 'style') {
        const target = instance(spot, old ?? '', value ?? '')
        if (target !== undefined) {
          if (once(spot, name)) restyle(spot, old ?? '', target, id)
        }
        continue
      }
      if (once(spot, name)) setAttr(spot, name, value, old, id)
    }
    function once(spot: Spot, name: string) {
      const key = spot.path + ' ' + spot.id + ' ' + name
      const bound = /\{\{/.test(dc.attrOf(spot.node, name)?.value ?? '')
      if (spot.rows.length && !(bound && name !== 'style')) notes.add(everyRow)
      if (bound && name !== 'style') return true
      if (done.has(key)) return false
      done.add(key)
      return true
    }
  }
  /** Dragging one use of a component moves only that use. */
  function instance(spot: Spot, was: string, now: string): string | undefined {
    const host = spot.outer
    const tops = work(spot.path).file.root?.kids.filter(
      (k) => k.type === 'el' && k.name.toLowerCase() !== 'helmet',
    )
    if (!host || tops?.length !== 1 || tops[0] !== spot.node) {
      if (host && was !== now)
        notes.add('This component is used in more than one place. All of them changed.')
      return now
    }
    const old = css(was)
    const next = css(now)
    if (old.translate !== next.translate) {
      const point = (s: string) => [0, 1].map((i) => parseFloat(s.split(/\s+/)[i] ?? '0') || 0)
      const [x, y] = point(next.translate).map(
        (n, i) => Math.round((n - point(old.translate)[i]) * 100) / 100,
      )
      const wrapper = host.node.parent
      const holder = wrapper && dc.attrOf(wrapper, 'data-instance') && dc.attrOf(wrapper, 'style')
      if (holder) {
        const [px, py] = point(/translate:\s*([^;]+)/.exec(holder.value)?.[1] ?? '')
        add(host.path, {
          start: holder.vs,
          end: holder.ve,
          text: 'translate: ' + (px + x) + 'px ' + (py + y) + 'px',
        })
      } else {
        const { start, end } = host.node
        add(
          host.path,
          {
            start,
            end: start,
            text:
              '<div data-s="' + layerId() + '" data-instance style="translate: ' + x + 'px ' + y + 'px">',
          },
          { start: end, end, text: '</div>' },
        )
      }
      if (host.rows.length) notes.add(everyRow)
      next.translate = old.translate
      if (old.display !== next.display && next.display === 'inline-block') next.display = old.display
    }
    const same = old.cssText === next.cssText
    if (!same) notes.add('This component is used in more than one place. All of them changed.')
    return same ? undefined : next.cssText
  }

  const done = new Set<string>()
  const touched = new Set<string>()
  const removed = new Set<string>()
  for (const [id, el] of before) {
    if (after.has(id)) continue
    const parent = el.parentElement!
    const holder = parent.dataset.s
    // Line breaks belong to the text of their layer.
    if (el.localName === 'br' && textOnly(parent)) continue
    if (parent !== B.body && holder && !after.has(holder)) continue
    removed.add(id)
  }
  const drawn = (spot: Spot, host: DCNode) => {
    const tops = spot.node.parent === work(spot.path).file.root ? spot.node.parent!.kids : host.kids
    return tops.filter((k) => k.type === 'el' && k.name.toLowerCase() !== 'helmet')
  }
  for (const id of removed) {
    let spot = locate(id)
    if (!spot) {
      problems.add('A layer could not be matched to the design source.')
      continue
    }
    // Deleting all that a component draws deletes this use of it.
    while (spot.outer && spot.node.parent === work(spot.path).file.root) {
      const prefix = id.slice(0, id.lastIndexOf('--c'))
      const siblings = drawn(spot, spot.node)
      if (
        siblings.some(
          (s) => !removed.has(prefix + '--c' + nodeId(s)) && before.has(prefix + '--c' + nodeId(s)),
        )
      )
        break
      spot = spot.outer
    }
    const loop = spot.node.parent
    if (spot.rows.length && loop?.name.toLowerCase() === 'sc-for') {
      const template = spot.id + '--r'
      const left = [...after.keys()].some((key) => key.includes(template))
      if (left) {
        problems.add(listRow)
        continue
      }
      spot = { ...spot, node: loop }
    } else if (spot.rows.length) notes.add(everyRow)
    if (spot.outer) notes.add('This component is used in more than one place. All of them changed.')
    const key = spot.path + ' ' + spot.node.start
    if (touched.has(key)) continue
    touched.add(key)
    add(spot.path, { start: spot.node.start, end: spot.node.end, text: '' })
  }

  for (const [id, now] of after) {
    const was = before.get(id)
    if (was) attributes(id, was, now, done)
  }
  // Text first, then structure from the inside out, so a moved layer carries
  // every change made within it.
  const layers = [A.body, ...after.values()]
  const structural: (() => void)[] = []
  for (const now of layers) {
    const was = now === A.body ? B.body : before.get(now.dataset.s!)
    if (!was) continue
    if (now !== A.body && textOnly(was) && textOnly(now)) {
      const old = lines(was)
      const next = lines(now)
      if (
        old === next ||
        (compact(old) === compact(next) && old.split('\n').length === next.split('\n').length)
      )
        continue
      const spot = locate(now.dataset.s!)
      if (!spot) problems.add('A layer could not be matched to the design source.')
      else {
        const bound = work(spot.path).file.source.slice(spot.node.open, spot.node.close).includes('{{')
        const key = spot.path + ' ' + spot.id + ' text'
        if (!bound && done.has(key)) continue
        done.add(key)
        if (!bound && spot.rows.length) notes.add(everyRow)
        else if (!bound && spot.outer)
          notes.add('This component is used in more than one place. All of them changed.')
        editText(spot, now, old, next)
      }
      continue
    }
    const ids = (el: Element) => Array.from(el.children, (c) => c.getAttribute('data-s') ?? '')
    const from = ids(was)
    const to = ids(now)
    const spot = now === A.body ? undefined : locate(now.dataset.s!)
    const path = spot?.path ?? entry
    const host = spot?.node ?? work(entry).file.root
    if (!host) continue
    if (from.join() === to.join()) {
      const runs = (el: Element) => {
        const out = ['']
        for (const n of el.childNodes)
          if (n.nodeType === 1) out.push('')
          else if (n.nodeType === 3) out[out.length - 1] += n.textContent
        return out
      }
      const old = runs(was)
      runs(now).forEach((text, i) => {
        if (compact(text) === compact(old[i])) return
        const kids = host.kids.filter((k) => k.type !== 'comment')
        if (kids.some((k) => /^sc-|^dc-/i.test(k.name) && k.type === 'el')) {
          problems.add(computed)
          return
        }
        let run = 0
        const part = kids.filter((k) => (k.type === 'el' ? (run++, false) : run === i))
        const at = kids.filter((k) => k.type === 'el')[i - 1]?.end ?? host.open
        const start = part[0]?.start ?? at
        const end = part.at(-1)?.end ?? at
        const template = work(path).file.source.slice(start, end)
        if (template.includes('{{') && spot)
          rebind(
            spot,
            template,
            old[i].trim(),
            text.trim(),
            { id: now.dataset.s!, name: '', value: lines(now) },
            (t) => add(path, { start, end, text: t }),
            true,
          )
        else add(path, { start, end, text: plain(text) })
      })
      continue
    }
    structural.push(() => {
      const place = new Map(from.map((id, i) => [id, i]))
      const stable = increasing(
        to.filter((id) => place.has(id)),
        (id) => place.get(id)!,
      )
      // Anchor each new or moved layer after the last one that stayed put.
      let anchor = host.kids.find((k) => k.name.toLowerCase() === 'helmet')?.end ?? host.open
      let pending = ''
      const flush = () => {
        if (pending) add(path, { start: anchor, end: anchor, text: pending })
        pending = ''
      }
      for (const child of now.children) {
        const id = child.getAttribute('data-s') ?? ''
        if (stable.has(id)) {
          flush()
          let node = locate(id)
          while (node && node.path !== path) node = node.outer
          let n = node?.node
          while (n?.parent && n.parent !== host && n !== host) n = n.parent
          if (n && n.parent === host) anchor = n.end
          continue
        }
        if (place.has(id) || !before.has(id) || !removed.has(id)) {
          if (child.localName === 'br' && !before.has(id) && !textOnly(now)) pending += '<br>'
          else pending += emit(child, path)
        }
      }
      flush()
      if (spot?.rows.length) notes.add(everyRow)
    })
  }
  for (const move of structural.reverse()) move()

  // ---- The page itself: its styles and body

  const template = work(entry)
  const helmet = template.file.root?.kids.find((k) => k.name.toLowerCase() === 'helmet')
  const styles = (doc: Document) => [...doc.querySelectorAll<HTMLElement>('head style')]
  const kept = new Set(
    styles(A)
      .map((s) => s.dataset.dc)
      .filter(Boolean),
  )
  let additions = ''
  for (const style of styles(B)) {
    const id = style.dataset.dc
    if (!id || kept.has(id)) continue
    const node = template.nodes.get(id)
    if (node) add(entry, { start: node.start, end: node.end, text: '' })
  }
  const plainBefore = styles(B)
    .filter((s) => !s.dataset.dc)
    .map((s) => s.outerHTML)
  for (const style of styles(A)) {
    const id = style.dataset.dc
    const css = (style.textContent ?? '').replace(/<\/style/gi, '<\\/style')
    if (id) {
      const old = styles(B).find((s) => s.dataset.dc === id)
      const node = template.nodes.get(id)
      if (old && node && old.textContent !== style.textContent)
        add(entry, { start: node.open, end: node.close, text: css })
    } else if (!plainBefore.includes(style.outerHTML)) {
      const attrs = [...style.attributes].map((a) => ' ' + a.name + '="' + dc.quote(a.value) + '"').join('')
      additions += '<style' + attrs + '>' + css + '</style>\n'
    }
  }
  const bodyStyle = A.body.getAttribute('style') ?? ''
  if (css(bodyStyle).cssText !== css(B.body.getAttribute('style') ?? '').cssText) {
    const old = template.file.elements.find((n) => dc.attrOf(n, 'data-page'))
    const text = 'html body{' + css(bodyStyle).cssText + '}'
    if (old) add(entry, { start: old.open, end: old.close, text })
    else additions += '<style data-page="">' + text + '</style>\n'
  }
  if (additions && template.file.root)
    if (helmet) add(entry, { start: helmet.close, end: helmet.close, text: additions })
    else
      add(entry, {
        start: template.file.root.open,
        end: template.file.root.open,
        text: '\n<helmet>\n' + additions + '</helmet>',
      })

  return {
    choices,
    untouched(path) {
      const file = all.get(path)
      return file && { source: file.source, ids: file.ids }
    },
    problems: [...problems],
    notes: [...notes],
    files(picks = []) {
      const out: SourceFiles = new Map()
      const extra = new Map<string, Splice[]>()
      choices.forEach((choice, i) => {
        for (const change of choice.options[picks[i] ?? 0] ?? [])
          extra.set(change.path, [...(extra.get(change.path) ?? []), ...change.splices])
      })
      for (const [path, w] of open) {
        const changes = [...w.splices, ...(extra.get(path) ?? [])]
        if (!changes.length) continue
        // A removed or moved layer wins over edits inside its old place.
        const live = changes.filter(
          (c) =>
            !changes.some(
              (o) =>
                o !== c &&
                !o.text &&
                o.end - o.start > c.end - c.start &&
                o.start <= c.start &&
                o.end >= c.end &&
                !(c.start === c.end && (c.start === o.start || c.start === o.end)),
            ),
        )
        out.set(path, strip(splice(w.file.source, live), w.ids))
      }
      return out
    },
  }
}

/** The longest run already in order. Everything else counts as moved. */
function increasing(items: string[], rank: (id: string) => number) {
  const best: number[] = []
  const from: number[] = []
  items.forEach((item, i) => {
    best[i] = 1
    from[i] = -1
    for (let j = 0; j < i; j++)
      if (rank(items[j]) < rank(item) && best[j] + 1 > best[i]) {
        best[i] = best[j] + 1
        from[i] = j
      }
  })
  const out = new Set<string>()
  for (let i = best.indexOf(Math.max(...best)); i >= 0; i = from[i]) out.add(items[i])
  return out
}
