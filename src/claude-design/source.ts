import { uid } from '../html'
import type { Board, Design } from '../model'
import { dcRuntime, type DCFile, type DCNode } from './runtime'

export const dc = dcRuntime()

/** The original .dc.html behind a frame. `Board.html` is its rendered still. */
export type DCSource = {
  /** Relative to the canvas's project folder. */
  path: string
  /** Exactly the file's text, so an untouched artboard exports byte for byte. */
  source: string
  /** One stable layer id per template element, in document order. */
  ids: string[]
  /** What the import placed, so export can tell what moved since. */
  origin?: { x: number; y: number; w: number; h: number; name: string }
}
/** Everything else in the project folder. Never executed, only carried along. */
export type ProjectFile = {
  /** The workspace asset the canvas shows. */
  asset?: string
  /** Original text, or base64 bytes, when the asset alone can't restore the file. */
  text?: string
  data?: string
}
export type ClaudeProject = {
  /** The original canvas.json text. */
  index?: string
  /** Includes the filename fallback when the original index had no title. */
  importedName?: string
  files: Record<string, ProjectFile>
}

export const isComponent = (path: string) => /\.dc\.html$/i.test(path)
export const layerId = () => uid().slice(0, 8)
const validId = /^(?!page$)[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*$/
/** The body of a rendered artboard has no element of its own in the template. */
export const pageId = 'page'

const parsed = new Map<string, DCFile>()
export function parseSource(source: string) {
  let file = parsed.get(source)
  if (!file) {
    file = dc.parse(source)
    parsed.set(source, file)
    if (parsed.size > 60) parsed.delete(parsed.keys().next().value!)
  }
  return file
}

export type Splice = { start: number; end: number; text: string }
export function splice(source: string, changes: Splice[]) {
  let out = ''
  let pos = 0
  for (const c of [...changes].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (c.start < pos) continue
    out += source.slice(pos, c.start) + c.text
    pos = c.end
  }
  return out + source.slice(pos)
}

const tagEnd = (node: DCNode) => node.start + 1 + node.name.length
export const nodeId = (node: DCNode) => dc.attrOf(node, 'data-s')?.value ?? ''

/** Source with each element's layer id written in, for edits and for the model. */
export function annotate({ source, ids }: Pick<DCSource, 'source' | 'ids'>) {
  return splice(
    source,
    parseSource(source).elements.map((node) => ({
      start: tagEnd(node),
      end: tagEnd(node),
      text: ' data-s="' + ids[node.index] + '"',
    })),
  )
}

/** The reverse. Unknown or repeated ids are replaced, never trusted. */
export function strip(text: string, known?: ReadonlySet<string>): Pick<DCSource, 'source' | 'ids'> {
  const seen = new Set<string>()
  const ids: string[] = []
  const cuts: Splice[] = []
  for (const node of parseSource(text).elements) {
    const attr = dc.attrOf(node, 'data-s')
    let id = ''
    if (attr && (attr.start === tagEnd(node) + 1 || known?.has(attr.value))) {
      cuts.push({ start: attr.start - 1, end: attr.end, text: '' })
      id = attr.value
    }
    if (!validId.test(id) || id.length > 24 || seen.has(id)) id = layerId()
    seen.add(id)
    ids.push(id)
  }
  return { source: splice(text, cuts), ids }
}

export function identify(source: string): Pick<DCSource, 'source' | 'ids'> {
  const ids = new Set<string>()
  for (const _ of parseSource(source).elements) {
    let id = layerId()
    while (ids.has(id)) id = layerId()
    ids.add(id)
  }
  return { source, ids: [...ids] }
}

/** Every component source in a design, by path. */
export function sources(design: Pick<Design, 'frames' | 'claude'>) {
  const files = new Map<string, Pick<DCSource, 'source' | 'ids'>>()
  for (const [path, file] of Object.entries(design.claude?.files ?? {}))
    if (isComponent(path) && file.text !== undefined) files.set(path, shared(file.text))
  for (const { dc: item } of design.frames) if (item) files.set(item.path, item)
  return files
}
// Library components have no frame, so their ids only need to be stable.
const libraryIds = new Map<string, string[]>()
function shared(source: string) {
  let ids = libraryIds.get(source)
  if (!ids) {
    ids = parseSource(source).elements.map((_, i) => 'k' + i)
    if (libraryIds.size >= 256) libraryIds.delete(libraryIds.keys().next().value!)
    libraryIds.set(source, ids)
  }
  return { source, ids }
}

export function importTarget(files: { has(path: string): boolean }, from: string, name: string) {
  const base = name.replace(/\.dc\.html$/i, '') + '.dc.html'
  return [dc.join(from, base), base].find((path) => files.has(path))
}

/** The entry and every component it mounts, directly or not. */
export function closure(design: Pick<Design, 'frames' | 'claude'>, entry: string) {
  const all = sources(design)
  const found: Record<string, Pick<DCSource, 'source' | 'ids'>> = {}
  const visit = (path: string) => {
    const file = all.get(path)
    if (!file || Object.hasOwn(found, path)) return
    found[path] = { source: file.source, ids: file.ids }
    for (const node of parseSource(file.source).elements) {
      if (node.name.toLowerCase() !== 'dc-import') continue
      const name = dc.attrOf(node, 'name')?.value ?? ''
      const target = importTarget(all, path, name)
      if (target) visit(target)
      // A computed name can mount any sibling.
      else if (name.includes('{{')) for (const other of all.keys()) visit(other)
    }
  }
  visit(entry)
  return found
}

/** A file name Claude accepts, unique within the design. */
export function componentPath(name: string, taken: Iterable<string>, first = false) {
  return componentNamer(taken)(name, first)
}

// Batch exports reserve names as they go. Rebuilding the filename index for
// each board is expensive, especially on decks with many repeated titles.
export function componentNamer(taken: Iterable<string>) {
  const used = new Set([...taken].map((p) => p.split('/').pop()!.toLowerCase()))
  const suffix = new Map<string, number>()
  return (name: string, first: boolean) => {
    const base =
      (first
        ? 'Main'
        : name
            .normalize('NFKD')
            .replace(/\p{M}/gu, '')
            .replace(/[^A-Za-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 60)) || 'Screen'
    const key = base.toLowerCase()
    let n = suffix.get(key) ?? 1
    let path: string
    do {
      path = base + (n === 1 ? '' : '-' + n) + '.dc.html'
      n++
    } while (used.has(path.toLowerCase()))
    suffix.set(key, n)
    used.add(path.toLowerCase())
    return path
  }
}

export function relative(from: string, to: string) {
  const a = from.split('/').slice(0, -1)
  const b = to.split('/')
  while (a.length && b.length > 1 && a[0] === b[0]) {
    a.shift()
    b.shift()
  }
  return '../'.repeat(a.length) + b.join('/')
}

/** A tweak's current value. `default` is where the format keeps it. */
export function setTweak(file: Pick<DCSource, 'source' | 'ids'>, key: string, value: unknown) {
  const changes = tweakSplices(parseSource(file.source), key, value)
  return changes ? { source: splice(file.source, changes), ids: file.ids } : undefined
}
export function tweakSplices(file: DCFile, key: string, value: unknown): Splice[] | undefined {
  const attr = file.script && dc.attrOf(file.script, 'data-props')
  if (!attr || !Object.hasOwn(file.props, key)) return
  const previous = file.props[key].default
  const json = JSON.stringify({ ...file.props, [key]: { ...file.props[key], default: value } })
  const single = file.source[attr.vs - 1] === "'"
  const escaped = json.replace(/&/g, '&amp;')
  const changes: Splice[] = [
    {
      start: attr.vs,
      end: attr.ve,
      text: single ? escaped.replace(/'/g, '&#39;') : escaped.replace(/"/g, '&quot;'),
    },
  ]
  // The logic repeats the default as a fallback for components that import it.
  const code = file.script!.kids[0]
  if (code) {
    const escapedKey = escapeRegExp(key)
    const read = new RegExp('\\bprops\\s*(?:\\?\\.|\\.)\\s*' + escapedKey + '\\s*(?:\\?\\?|\\|\\|)\\s*$')
    const destruct = new RegExp('[{,]\\s*' + escapedKey + '\\s*=\\s*$')
    for (const token of literals(code.name)) {
      if (token.value !== previous) continue
      const before = code.name.slice(0, token.start)
      const after = code.name.slice(token.end, token.end + 120)
      if (read.test(before) || (destruct.test(before) && /^[^;]*\}\s*=\s*(?:this\.)?props\b/.test(after)))
        changes.push({
          start: code.start + token.start,
          end: code.start + token.end,
          text: scriptValue(value, token.quote),
        })
    }
  }
  return changes
}
/** Tell Claude the artboard's new size. */
export function setPreview(source: string, width: number, height: number) {
  const file = parseSource(source)
  const preview = file.props.$preview
  const attr = file.script && dc.attrOf(file.script, 'data-props')
  if (!attr || !preview || (preview.width === width && preview.height === height)) return source
  const json = JSON.stringify({ ...file.props, $preview: { ...preview, width, height } }).replace(
    /&/g,
    '&amp;',
  )
  const single = source[attr.vs - 1] === "'"
  const text = single ? json.replace(/'/g, '&#39;') : json.replace(/"/g, '&quot;')
  return splice(source, [{ start: attr.vs, end: attr.ve, text }])
}
export const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function scriptValue(value: unknown, quote = "'") {
  if (typeof value !== 'string') return JSON.stringify(value)
  const q = quote || "'"
  return (
    q +
    value
      .replace(/\\/g, '\\\\')
      .replaceAll(q, '\\' + q)
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '')
      .replace(q === '`' ? /\$\{/g : /(?!)/g, '\\${')
      .replace(/<\/script/gi, '<\\/script') +
    q
  )
}

export type Literal = {
  start: number
  end: number
  value: string | number | boolean
  quote: string
  key: string
}
/** Plain string and number values in a script, skipping comments and regular expressions. */
export function literals(code: string): Literal[] {
  const out: Literal[] = []
  let i = 0
  const push = (start: number, end: number, value: Literal['value'], quote: string) => {
    const before = code.slice(Math.max(0, start - 80), start)
    const key = /(?:([\w$]+)|['"]([^'"]+)['"])\s*(?::|=(?!=))\s*$/.exec(before)
    // An object key is not a value.
    if (quote && /^\s*:(?!:)/.test(code.slice(end, end + 10)) && /[{,]\s*$/.test(before)) return
    out.push({ start, end, value, quote, key: key?.[1] ?? key?.[2] ?? '' })
  }
  while (i < code.length) {
    const c = code[i]
    if (code.startsWith('//', i)) {
      const n = code.indexOf('\n', i)
      i = n < 0 ? code.length : n
    } else if (code.startsWith('/*', i)) {
      const n = code.indexOf('*/', i + 2)
      i = n < 0 ? code.length : n + 2
    } else if (c === '/' && /(?:^|[=(,:;!&|?{}[\n]|return)\s*$/.test(code.slice(Math.max(0, i - 20), i))) {
      let set = false
      for (i++; i < code.length && code[i] !== '\n'; i++) {
        if (code[i] === '\\') i++
        else if (code[i] === '[') set = true
        else if (code[i] === ']') set = false
        else if (code[i] === '/' && !set) break
      }
      i++
    } else if (c === '"' || c === "'" || c === '`') {
      const start = i++
      let value = ''
      let plain = true
      while (i < code.length && code[i] !== c) {
        if (c === '`' && code.startsWith('${', i)) {
          // Skip the expression with its nested strings and braces.
          plain = false
          let depth = 1
          for (i += 2; i < code.length && depth; i++) {
            if (code[i] === '{') depth++
            else if (code[i] === '}') depth--
          }
          continue
        }
        if (code[i] === '\\') {
          const e = code[++i]
          const simple: Record<string, string> = {
            n: '\n',
            t: '\t',
            r: '\r',
            b: '\b',
            f: '\f',
            v: '\v',
            0: '\0',
            '\n': '',
          }
          if (e === 'u') {
            const m = /^u(?:\{([\da-f]+)\}|([\da-f]{4}))/i.exec(code.slice(i, i + 12))
            if (m) {
              value += String.fromCodePoint(Math.min(0x10ffff, parseInt(m[1] ?? m[2], 16)))
              i += m[0].length
              continue
            }
          }
          value += simple[e] ?? e
          i++
        } else value += code[i++]
      }
      i++
      if (plain) push(start, i, value, c)
    } else if (/[\w$]/.test(c)) {
      const word = /^[\w$]+(?:\.\d+)?/.exec(code.slice(i, i + 200))![0]
      if (/^\d+(?:\.\d+)?$/.test(word) && code[i - 1] !== '.') push(i, i + word.length, Number(word), '')
      else if (word === 'true' || word === 'false') push(i, i + word.length, word === 'true', '')
      i += word.length
    } else i++
  }
  return out
}

export function sourceOf(frame: Board | undefined) {
  return frame?.dc
}

/** Keep layer ids when the whole file was typed over, by lining up its tags. */
export function realign(
  old: Pick<DCSource, 'source' | 'ids'>,
  source: string,
): Pick<DCSource, 'source' | 'ids'> {
  const label = (text: string) => (node: DCNode) => text.slice(node.start, node.open)
  const a = parseSource(old.source).elements.map(label(old.source))
  const b = parseSource(source).elements.map(label(source))
  const ids: string[] = Array(b.length).fill('')
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) ids[head] = old.ids[head++]
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    ids[b.length - 1 - tail] = old.ids[a.length - 1 - tail]
    tail++
  }
  // Same number of tags left means they were edited in place. Otherwise
  // take identical ones in order.
  const middle = a.length - tail - head
  if (middle === b.length - tail - head) for (let i = 0; i < middle; i++) ids[head + i] = old.ids[head + i]
  else
    for (let i = head, j = head; j < b.length - tail; j++) {
      const at = a.indexOf(b[j], i)
      if (at < 0 || at >= a.length - tail) continue
      ids[j] = old.ids[at]
      i = at + 1
    }
  const used = new Set(ids)
  for (let i = 0; i < ids.length; i++)
    while (!ids[i]) {
      const id = layerId()
      if (!used.has(id)) used.add((ids[i] = id))
    }
  return { source, ids }
}
