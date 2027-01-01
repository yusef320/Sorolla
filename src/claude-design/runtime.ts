// The Design Component engine: a lossless template parser, a renderer and a
// small DOM patcher. The whole module is ONE function without outside
// references. Sorolla calls it directly to parse source, and sends its text
// into the sandboxed frame and worker, the only places component code runs.
export type DCAttr = {
  name: string
  value: string
  start: number
  end: number
  /** Range of the raw value between its quotes. Equal when there is no value. */
  vs: number
  ve: number
}
export type DCNode = {
  type: 'el' | 'text' | 'comment'
  /** Tag as written for elements, raw text otherwise. */
  name: string
  start: number
  end: number
  open: number
  close: number
  attrs: DCAttr[]
  kids: DCNode[]
  parent?: DCNode
  /** Preorder position in the template, or -1 outside it. */
  index: number
  svg?: boolean
}
export type DCProp = {
  editor?: string | null
  default?: unknown
  options?: unknown[]
  min?: number
  max?: number
  step?: number
  unit?: string
  section?: string
  label?: string
  tsType?: string
  width?: number
  height?: number
}
export type DCFile = {
  source: string
  nodes: DCNode[]
  root?: DCNode
  /** Every element in the template, in document order. */
  elements: DCNode[]
  script?: DCNode
  props: Record<string, DCProp>
}
export type DCInput = {
  /** An element to show first, from a link in another artboard. */
  hash?: string
  entry: string
  files: Record<string, { source: string; ids: string[] }>
  /** Embedded images, fonts and styles for live playback. */
  assets?: Record<string, string>
  width: number
  height: number
}
export type DCIssue = { path: string; message: string }
export type DCOutput = { html: string; issues: DCIssue[] }
type VNode = {
  /** Undefined for text. */
  tag?: string
  key: string
  svg?: boolean
  text?: string
  attrs: [string, unknown][]
  kids: VNode[]
  raw?: string
}

export function dcRuntime() {
  const voids = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))
  const raws = new Set(['script', 'style', 'textarea', 'title'])
  // HTML allows these end tags to be omitted before a sibling of the same kind.
  const closes: Record<string, string> = {
    li: 'li',
    option: 'option',
    dt: 'dt dd',
    dd: 'dt dd',
    tr: 'tr td th',
    td: 'td th',
    th: 'td th',
  }
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: '\u00a0',
    copy: '©',
    reg: '®',
    trade: '™',
    hellip: '…',
    mdash: '—',
    ndash: '–',
    middot: '·',
    bull: '•',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
    laquo: '«',
    raquo: '»',
    times: '×',
    divide: '÷',
    deg: '°',
    larr: '←',
    uarr: '↑',
    rarr: '→',
    darr: '↓',
    euro: '€',
    pound: '£',
    yen: '¥',
    cent: '¢',
    sect: '§',
    para: '¶',
    plusmn: '±',
    frac12: '½',
    frac14: '¼',
    frac34: '¾',
    check: '✓',
    star: '☆',
    starf: '★',
    shy: '\u00ad',
    ensp: '\u2002',
    emsp: '\u2003',
    thinsp: '\u2009',
    zwj: '\u200d',
    zwnj: '\u200c',
  }
  const hole = /\{\{([^{}]*)\}\}/g
  const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)
  function decode(text: string): string {
    if (!text.includes('&')) return text
    return text.replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]*);/gi, (all, name: string) => {
      if (name[0] === '#') {
        const n = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
      }
      return has(named, name) ? named[name] : all
    })
  }
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const quote = (s: string) => escape(s).replace(/"/g, '&quot;')

  function parse(source: string): DCFile {
    const top: DCNode = {
      type: 'el',
      name: '#document',
      start: 0,
      end: source.length,
      open: 0,
      close: source.length,
      attrs: [],
      kids: [],
      index: -1,
    }
    let at = top
    let pos = 0
    const add = (type: DCNode['type'], start: number, end: number, name = '') => {
      const node: DCNode = {
        type,
        name,
        start,
        end,
        open: end,
        close: end,
        attrs: [],
        kids: [],
        parent: at,
        index: -1,
      }
      at.kids.push(node)
      return node
    }
    const text = (start: number, end: number) => {
      if (end <= start) return
      const last = at.kids[at.kids.length - 1]
      if (last && last.type === 'text' && last.end === start) {
        last.end = last.open = last.close = end
        last.name = source.slice(last.start, end)
      } else add('text', start, end, source.slice(start, end))
    }
    const finish = (node: DCNode, close: number, end: number) => {
      node.close = close
      node.end = end
      at = node.parent!
    }
    while (pos < source.length) {
      const lt = source.indexOf('<', pos)
      if (lt < 0) {
        text(pos, source.length)
        break
      }
      text(pos, lt)
      if (source.startsWith('<!--', lt)) {
        const stop = source.indexOf('-->', lt + 4)
        pos = stop < 0 ? source.length : stop + 3
        add('comment', lt, pos, source.slice(lt, pos))
        continue
      }
      if (source[lt + 1] === '!' || source[lt + 1] === '?') {
        const stop = source.indexOf('>', lt)
        pos = stop < 0 ? source.length : stop + 1
        add('comment', lt, pos, source.slice(lt, pos))
        continue
      }
      const closing = /^<\/([a-zA-Z][^\s/>]*)[^>]*>/.exec(source.slice(lt, lt + 300))
      if (closing) {
        pos = lt + closing[0].length
        const name = closing[1].toLowerCase()
        let node: DCNode | undefined = at
        while (node && node !== top && node.name.toLowerCase() !== name) node = node.parent
        if (!node || node === top) continue
        // Close anything left open inside it at the same point.
        while (at !== node) finish(at, lt, lt)
        finish(node, lt, pos)
        continue
      }
      const opening = /^<([a-zA-Z][^\s/>]*)/.exec(source.slice(lt, lt + 200))
      if (!opening) {
        text(lt, lt + 1)
        pos = lt + 1
        continue
      }
      const name = opening[1]
      const lower = name.toLowerCase()
      if (has(closes, lower) && closes[lower].split(' ').includes(at.name.toLowerCase())) finish(at, lt, lt)
      if (lower === 'tr' && ['td', 'th'].includes(at.name.toLowerCase())) finish(at, lt, lt)
      const node = add('el', lt, lt, name)
      node.svg = lower === 'svg' || (!!at.svg && at.name.toLowerCase() !== 'foreignobject')
      pos = lt + opening[0].length
      let self = false
      while (pos < source.length) {
        const space = /[\s/]/
        while (pos < source.length && space.test(source[pos])) {
          self = source[pos] === '/'
          pos++
        }
        if (source[pos] === '>') {
          pos++
          break
        }
        if (pos >= source.length) break
        self = false
        const start = pos
        while (pos < source.length && !/[\s/>=]/.test(source[pos])) pos++
        // A stray "=" is part of the name in HTML. Always move forward.
        if (pos === start) pos++
        const attr: DCAttr = {
          name: source.slice(start, pos),
          value: '',
          start,
          end: pos,
          vs: pos,
          ve: pos,
        }
        let next = pos
        while (next < source.length && /\s/.test(source[next])) next++
        if (source[next] === '=') {
          next++
          while (next < source.length && /\s/.test(source[next])) next++
          const q = source[next]
          if (q === '"' || q === "'") {
            const stop = source.indexOf(q, next + 1)
            attr.vs = next + 1
            attr.ve = stop < 0 ? source.length : stop
            pos = Math.min(source.length, attr.ve + 1)
          } else {
            attr.vs = pos = next
            while (pos < source.length && !/[\s>]/.test(source[pos])) pos++
            attr.ve = pos
          }
          attr.value = decode(source.slice(attr.vs, attr.ve))
          attr.end = pos
        }
        if (!node.attrs.some((a) => a.name.toLowerCase() === attr.name.toLowerCase())) node.attrs.push(attr)
      }
      node.open = node.close = node.end = pos
      if (voids.has(lower)) continue
      if (self && (node.svg || /^(?:sc-|dc-|x-)/.test(lower))) continue
      if (raws.has(lower)) {
        const stop = new RegExp('</' + lower + '\\s*>', 'ig')
        stop.lastIndex = pos
        const found = stop.exec(source)
        const end = found ? found.index : source.length
        if (end > pos) {
          at = node
          text(pos, end)
          at = node.parent!
        }
        node.close = end
        node.end = pos = found ? end + found[0].length : end
        continue
      }
      at = node
    }
    while (at !== top) finish(at, source.length, source.length)
    const file: DCFile = { source, nodes: top.kids, elements: [], props: {} }
    const seek = (nodes: DCNode[]) => {
      for (const n of nodes) {
        if (n.type !== 'el') continue
        const name = n.name.toLowerCase()
        if (name === 'x-dc' && !file.root) file.root = n
        else if (name === 'script' && attrOf(n, 'data-dc-script')) file.script ??= n
        else seek(n.kids)
      }
    }
    seek(top.kids)
    const number = (nodes: DCNode[]) => {
      for (const n of nodes) {
        if (n.type !== 'el') continue
        n.index = file.elements.length
        file.elements.push(n)
        number(n.kids)
      }
    }
    if (file.root) number(file.root.kids)
    const props = file.script && attrOf(file.script, 'data-props')
    if (props?.value)
      try {
        const value = JSON.parse(props.value)
        if (value && typeof value === 'object' && !Array.isArray(value)) file.props = value
      } catch {
        // Reported when the component renders.
      }
    return file
  }
  function attrOf(node: DCNode, name: string) {
    return node.attrs.find((a) => a.name.toLowerCase() === name)
  }
  function join(from: string, value: string) {
    const parts = value.startsWith('/') ? [] : from.split('/').slice(0, -1)
    for (const part of value.split(/[?#]/, 1)[0].split('/')) {
      if (!part || part === '.') continue
      if (part === '..') {
        if (!parts.length) return ''
        parts.pop()
      } else parts.push(part)
    }
    return parts.join('/')
  }

  const unitless = new Set(
    'opacity zIndex fontWeight lineHeight flex flexGrow flexShrink order zoom scale aspectRatio gridRow gridColumn gridRowStart gridRowEnd gridColumnStart gridColumnEnd columnCount columns orphans widows tabSize fillOpacity strokeOpacity strokeWidth strokeDashoffset strokeMiterlimit animationIterationCount WebkitLineClamp'.split(
      ' ',
    ),
  )
  function styleText(value: unknown): string {
    if (value == null || typeof value === 'boolean') return ''
    if (typeof value !== 'object') return String(value)
    return Object.entries(value as object)
      .filter(([, v]) => v != null && typeof v !== 'boolean' && v !== '')
      .map(([k, v]) => {
        const name = k.startsWith('--')
          ? k
          : k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()).replace(/^ms-/, '-ms-')
        const text =
          typeof v === 'number' && v !== 0 && !unitless.has(k) && !k.startsWith('--') ? v + 'px' : v
        return name + ': ' + text
      })
      .join('; ')
  }
  type Instance = {
    path: string
    logic?: any
    props: Record<string, unknown>
    vals: Record<string, unknown>
    failed: boolean
    mounted: boolean
    seen: number
    before?: { props: unknown; state: unknown }
  }
  type Scope = { name: string; value: unknown; index: number }

  // One rendered artboard. The caller decides how nodes reach the screen.
  function component(input: DCInput, live: boolean, changed: () => void) {
    const parsed = new Map<string, DCFile>()
    const classes = new Map<string, any>()
    const instances = new Map<string, Instance>()
    const issues: DCIssue[] = []
    let head: VNode[] = []
    let round = 0
    let nodes = 0
    let chars = 0
    const issue = (path: string, message: unknown) => {
      const text = String((message as Error)?.message ?? message).slice(0, 300)
      if (issues.length < 20 && !issues.some((i) => i.path === path && i.message === text))
        issues.push({ path, message: text })
    }
    class DCLogic {
      props: any
      state: any = {}
      refs: any = {}
      __update?: (callback?: () => void) => void
      constructor(props: any) {
        this.props = props
      }
      setState(next: any, callback?: () => void) {
        const value = typeof next === 'function' ? next(this.state, this.props) : next
        if (value != null) this.state = Object.assign({}, this.state, value)
        this.__update?.(callback)
      }
      forceUpdate(callback?: () => void) {
        this.__update?.(callback)
      }
      renderVals(): any {
        return {}
      }
    }
    function file(path: string) {
      let f = parsed.get(path)
      if (!f) {
        f = parse(input.files[path].source)
        parsed.set(path, f)
        const raw = f.script && attrOf(f.script, 'data-props')?.value
        if (raw)
          try {
            JSON.parse(raw)
          } catch {
            issue(path, 'The tweaks (data-props) are not valid JSON.')
          }
      }
      return f
    }
    function logic(path: string) {
      if (classes.has(path)) return classes.get(path)
      const f = file(path)
      const code = f.script?.kids[0]?.name ?? ''
      let result = null
      if (code.trim())
        try {
          result = new Function(
            'DCLogic',
            code + '\n;return typeof Component==="undefined"?null:Component',
          )(DCLogic)
        } catch (e) {
          issue(path, e)
        }
      classes.set(path, result)
      return result
    }
    function instance(path: string, key: string, props: Record<string, unknown>, root: boolean) {
      let it = instances.get(key)
      const previous = it?.props
      if (!it || it.path !== path) {
        it = { path, props, vals: {}, failed: false, mounted: false, seen: round }
        instances.set(key, it)
        const Component = logic(path)
        if (Component)
          try {
            it.logic = new Component(props)
            it.logic.props = props
            it.logic.state ??= {}
          } catch (e) {
            it.failed = true
            issue(path, e)
          }
        else it.failed = true
        const self = it
        if (it.logic)
          it.logic.__update = (callback?: () => void) => {
            if (instances.get(key) !== self) return
            if (callback) callbacks.push(callback)
            changed()
          }
      }
      it.seen = round
      const f = file(path)
      if (it.logic) {
        const before = { props: previous, state: (it as any).last }
        try {
          it.logic.props = props
          const derive = it.logic.constructor.getDerivedStateFromProps
          if (derive) {
            const extra = derive(props, it.logic.state)
            if (extra) it.logic.state = Object.assign({}, it.logic.state, extra)
          }
          const vals = it.logic.renderVals()
          it.vals = vals && typeof vals === 'object' ? vals : {}
          it.failed = false
        } catch (e) {
          it.failed = true
          issue(path, e)
        }
        it.before = before
        ;(it as any).last = it.logic.state
      }
      it.props = props
      if (root || it.failed) {
        // Declared defaults still show a useful page when the logic fails.
        const defaults: Record<string, unknown> = {}
        for (const k of Object.keys(f.props))
          if (f.props[k] && has(f.props[k], 'default')) defaults[k] = f.props[k].default
        it.vals = Object.assign(defaults, it.vals)
      }
      return it
    }
    const callbacks: (() => void)[] = []

    function render(): VNode[] {
      round++
      nodes = chars = 0
      head = []
      const f = file(input.entry)
      const props: Record<string, unknown> = {}
      for (const k of Object.keys(f.props))
        if (k !== '$preview' && f.props[k] && has(f.props[k], 'default')) props[k] = f.props[k].default
      const it = instance(input.entry, '', props, true)
      const out: VNode[] = []
      children(f.root?.kids ?? [], it, input.entry, '', [], '', 0, out)
      return out
    }
    function lookup(raw: string, it: Instance, scopes: Scope[]): unknown {
      const path = raw.trim()
      if (path === 'true') return true
      if (path === 'false') return false
      if (path === 'null' || path === 'undefined' || !path) return undefined
      if (/^-?\d+(?:\.\d+)?$/.test(path)) return Number(path)
      const string = /^(['"])([^'"]*)\1$/.exec(path)
      if (string) return string[2]
      const keys = path.split('.').map((k) => k.trim())
      const first = keys.shift()!
      let value: any
      if (first === '$index') value = scopes.length ? scopes[scopes.length - 1].index : undefined
      else {
        const scope = scopes.findLast((s) => s.name === first)
        value = scope ? scope.value : it.vals[first]
      }
      for (const key of keys) {
        if (value == null) return undefined
        value = value[key]
      }
      return value
    }
    const string = (value: unknown): string => {
      if (value == null || typeof value === 'boolean' || typeof value === 'function') return ''
      if (Array.isArray(value)) return value.map(string).join('')
      if (typeof value === 'object') return ''
      return String(value)
    }
    function bound(value: string, it: Instance, scopes: Scope[]): unknown {
      if (!value.includes('{{')) return value
      const whole = /^\s*\{\{([^{}]*)\}\}\s*$/.exec(value)
      if (whole) return lookup(whole[1], it, scopes)
      return value.replace(hole, (_, path) => string(lookup(path, it, scopes)))
    }
    function budget(n: number, size: number) {
      if ((nodes += n) > 25000 || (chars += size) > 6000000)
        throw Error('This artboard draws too many elements.')
    }
    function children(
      list: DCNode[],
      it: Instance,
      path: string,
      prefix: string,
      scopes: Scope[],
      rows: string,
      depth: number,
      out: VNode[],
    ) {
      const ids = input.files[path].ids
      for (const node of list) {
        if (node.type === 'comment') continue
        if (node.type === 'text') {
          let raw = node.name
          if (raw.includes('{{')) raw = raw.replace(hole, (_, p) => escape(string(lookup(p, it, scopes))))
          budget(1, raw.length)
          if (raw) out.push({ key: '', text: live ? decode(raw) : '', raw, attrs: [], kids: [] })
          continue
        }
        const tag = node.name.toLowerCase()
        const id = prefix + ids[node.index] + (rows && '--r' + rows)
        const read = (name: string) => {
          const a = attrOf(node, name)
          return a && bound(a.value, it, scopes)
        }
        if (tag === 'helmet') {
          const inside: VNode[] = []
          children(node.kids, it, path, prefix, scopes, rows, depth, inside)
          // An imported component repeats the same styles for every instance.
          for (const n of inside)
            if (n.tag && !head.some((h) => h.tag === n.tag && flat(h) === flat(n))) head.push(n)
          continue
        }
        if (tag === 'sc-if') {
          let value = read('value')
          if (it.failed && value === undefined) value = read('hint-placeholder-val')
          if (value) children(node.kids, it, path, prefix, scopes, rows, depth, out)
          continue
        }
        if (tag === 'sc-for') {
          let value = read('list')
          if (it.failed && value === undefined)
            value = Array.from(
              { length: Math.min(12, Number(read('hint-placeholder-count')) || 0) },
              () => ({}),
            )
          if (value == null || value === false) continue
          let items: unknown[]
          try {
            items = Array.from(value as Iterable<unknown>)
          } catch {
            issue(path, 'A repeated list is not an array.')
            continue
          }
          if (items.length > 5000) throw Error('A repeated list has more than 5,000 rows.')
          const name = String(attrOf(node, 'as')?.value || 'item')
          items.forEach((item, index) =>
            children(
              node.kids,
              it,
              path,
              prefix,
              [...scopes, { name, value: item, index }],
              rows ? rows + '-' + index : String(index),
              depth,
              out,
            ),
          )
          continue
        }
        if (tag === 'dc-import') {
          const name = String(read('name') ?? '').replace(/\.dc\.html$/i, '')
          const target = [join(path, name + '.dc.html'), name + '.dc.html'].find((p) => has(input.files, p))
          if (!name || !target || depth > 12) {
            issue(
              path,
              depth > 12
                ? 'Components import each other in a loop.'
                : 'Could not find the “' + name + '” component.',
            )
            const [w = '100%', h = '48px'] = String(attrOf(node, 'hint-size')?.value ?? '').split(',')
            budget(1, 0)
            out.push({
              tag: 'div',
              key: id,
              attrs: [
                ['data-s', id],
                ['data-missing-component', name],
                [
                  'style',
                  'box-sizing:border-box;border:1px dashed currentColor;opacity:.4;width:' +
                    w +
                    ';height:' +
                    h,
                ],
              ],
              kids: [],
            })
            continue
          }
          const props: Record<string, unknown> = {}
          for (const a of node.attrs) {
            if (/^(?:name$|hint-)/i.test(a.name) || a.name === 'data-s') continue
            props[a.name.replace(/-+([a-z\d])/gi, (_, c) => c.toUpperCase())] = bound(a.value, it, scopes)
          }
          const slotOut: VNode[] = []
          if (node.kids.length) children(node.kids, it, path, id + '--s', scopes, '', depth + 1, slotOut)
          const child = instance(target, id, props, false)
          const childScopes = slotOut.length ? [{ name: '$slot', value: slotOut, index: 0 }] : []
          children(
            file(target).root?.kids ?? [],
            child,
            target,
            id + '--c',
            childScopes,
            '',
            depth + 1,
            out,
          )
          continue
        }
        if (tag === 'slot' || tag === 'dc-slot') {
          const slotScope = scopes.find((s) => s.name === '$slot' && Array.isArray(s.value))
          const slotted = slotScope?.value as VNode[] | undefined
          if (slotted && slotted.length) {
            for (const sNode of slotted) out.push(sNode)
          } else {
            children(node.kids, it, path, prefix, scopes, '', depth + 1, out)
          }
          continue
        }
        const v: VNode = { tag: node.name, key: id, svg: node.svg, attrs: [['data-s', id]], kids: [] }
        budget(1, 40)
        if (tag === 'x-import') {
          const [w = '', h = ''] = String(attrOf(node, 'hint-size')?.value ?? '').split(',')
          issue(path, 'Components from a script bundle show as a placeholder here.')
          v.tag = 'div'
          v.attrs.push([
            'style',
            'box-sizing:border-box;border:1px dashed currentColor;opacity:.4;' +
              (w && 'width:' + w + ';height:' + h),
          ])
          out.push(v)
          continue
        }
        for (const a of node.attrs) {
          const name = a.name
          if (name === 'data-s') continue
          const value = bound(a.value, it, scopes)
          const lower = name.toLowerCase()
          if (lower.startsWith('on')) {
            if (live && typeof value === 'function') v.attrs.push([name, value])
            continue
          }
          if (lower === 'ref') {
            if (live && value) v.attrs.push(['ref', value])
            continue
          }
          if (lower === 'style') {
            const text = styleText(value)
            if (text) v.attrs.push(['style', text])
            continue
          }
          if (typeof value === 'function') continue
          const attr =
            (
              {
                classname: 'class',
                htmlfor: 'for',
                defaultvalue: 'value',
                defaultchecked: 'checked',
              } as Record<string, string>
            )[lower] ?? name
          if (typeof value === 'boolean' && /^(?:aria|data)-/.test(lower))
            v.attrs.push([attr, String(value)])
          else if (value === true) v.attrs.push([attr, ''])
          else if (value != null && value !== false) {
            if (typeof value === 'object') continue
            v.attrs.push([attr, String(value)])
          }
          budget(0, name.length + String(value ?? '').length)
        }
        children(node.kids, it, path, prefix, scopes, rows, depth, v.kids)
        out.push(v)
      }
    }
    // Lifecycle runs after the nodes are on screen, children before parents.
    function settled() {
      for (const [key, it] of instances) {
        if (it.seen === round) continue
        instances.delete(key)
        try {
          it.logic?.componentWillUnmount?.()
        } catch (e) {
          issue(it.path, e)
        }
      }
      for (const it of [...instances.values()].reverse()) {
        if (!it.logic || it.failed) continue
        try {
          if (!it.mounted) {
            it.mounted = true
            it.logic.componentDidMount?.()
          } else it.logic.componentDidUpdate?.(it.before?.props, it.before?.state)
        } catch (e) {
          issue(it.path, e)
        }
      }
      for (const fn of callbacks.splice(0))
        try {
          fn()
        } catch (e) {
          issue(input.entry, e)
        }
    }
    return { render, settled, issues, issue, file, head: () => head }
  }

  // Attribute values keep the author's own escaping. Bound ones are escaped here.
  function flat(v: VNode): string {
    if (!v.tag) return v.raw ?? ''
    const tag = v.tag
    let html = '<' + tag
    const lower = tag.toLowerCase()
    let inner = ''
    for (const [name, value] of v.attrs) {
      if (name === 'ref' || typeof value === 'function') continue
      if (name === 'value' && lower === 'textarea') {
        inner = escape(String(value))
        continue
      }
      html += ' ' + name + '="' + quote(String(value)) + '"'
    }
    html += '>'
    if (voids.has(lower)) return html
    if (raws.has(lower) && lower !== 'textarea') inner = v.kids.map((k) => k.raw ?? '').join('')
    else if (!inner) {
      const chosen = lower === 'select' && v.attrs.find(([n]) => n === 'value')?.[1]
      inner = v.kids
        .map((k) => {
          if (chosen !== undefined && chosen !== false && k.tag?.toLowerCase() === 'option') {
            const own =
              k.attrs.find(([n]) => n === 'value')?.[1] ?? k.kids.map((t) => decode(t.raw ?? '')).join('')
            const attrs = k.attrs.filter(([n]) => n !== 'selected')
            if (own === chosen) attrs.push(['selected', ''])
            return flat({ ...k, attrs })
          }
          return flat(k)
        })
        .join('')
    }
    return html + inner + '</' + tag + '>'
  }
  // The page around the template: the author's own head styles and body attributes.
  function shell(file: DCFile) {
    const head: string[] = []
    let lang = ''
    let body = ''
    const visit = (list: DCNode[]) => {
      for (const n of list) {
        if (n.type !== 'el' || n === file.root) continue
        const name = n.name.toLowerCase()
        if (name === 'html') lang = attrOf(n, 'lang')?.value ?? ''
        if (name === 'body')
          body = n.attrs
            .filter((a) => !/^on/i.test(a.name) && a.name !== 'data-s')
            .map((a) => ' ' + a.name + '="' + quote(a.value) + '"')
            .join('')
        if (
          name === 'style' ||
          name === 'title' ||
          (name === 'link' && /stylesheet/i.test(attrOf(n, 'rel')?.value ?? ''))
        )
          head.push(file.source.slice(n.start, n.end))
        else if (['html', 'head', 'body'].includes(name)) visit(n.kids)
      }
    }
    visit(file.nodes)
    return { head: head.join(''), lang, body }
  }

  // Render one still. This runs in a disposable worker without a page, so it
  // gives component code quiet stand-ins for the few globals it may touch.
  async function still(input: DCInput): Promise<DCOutput> {
    let dirty = false
    const view = component(input, false, () => {
      dirty = true
    })
    let tree = view.render()
    let html = ''
    try {
      for (let i = 0; i < 12; i++) {
        dirty = false
        view.settled()
        await new Promise((done) => setTimeout(done, 0))
        if (!dirty) break
        tree = view.render()
      }
    } finally {
      const { head, lang, body } = shell(view.file(input.entry))
      for (const v of view.head())
        if (v.tag) v.attrs = v.attrs.map(([k, x]) => [k === 'data-s' ? 'data-dc' : k, x])
      html =
        '<!doctype html><html' +
        (lang ? ' lang="' + quote(lang) + '"' : '') +
        '><head>' +
        head +
        view.head().map(flat).join('') +
        '</head><body' +
        body +
        '>' +
        tree.map(flat).join('') +
        '</body></html>'
    }
    if (html.length > 6000000) throw Error('This artboard draws too much content.')
    return { html, issues: view.issues }
  }
  function quiet(input: DCInput) {
    const scope = globalThis as any
    const nothing = () => {}
    const node: any = new Proxy(function () {}, {
      get: (_, key) =>
        key === Symbol.toPrimitive
          ? () => ''
          : key === Symbol.iterator
            ? () => [][Symbol.iterator]()
            : key === 'then'
              ? undefined
              : key === 'length'
                ? 0
                : node,
      set: () => true,
      apply: () => node,
      construct: () => node,
    })
    const memory = new Map<string, string>()
    const storage = {
      getItem: (k: string) => memory.get(String(k)) ?? null,
      setItem: (k: string, v: unknown) => void memory.set(String(k), String(v)),
      removeItem: (k: string) => void memory.delete(String(k)),
      clear: () => memory.clear(),
    }
    let seed = 42
    Math.random = () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }
    const globals: Record<string, unknown> = {
      window: scope,
      parent: scope,
      top: scope,
      document: new Proxy(
        {},
        {
          get: (_, key) =>
            ({
              hidden: false,
              visibilityState: 'visible',
              readyState: 'complete',
              activeElement: null,
              getElementById: () => null,
              querySelector: () => null,
              querySelectorAll: () => [],
              getElementsByClassName: () => [],
              addEventListener: nothing,
              removeEventListener: nothing,
              fonts: { ready: new Promise(nothing), load: () => new Promise(nothing) },
            })[key as string] ?? node,
          set: () => true,
        },
      ),
      innerWidth: input.width,
      innerHeight: input.height,
      devicePixelRatio: 1,
      scrollX: 0,
      scrollY: 0,
      localStorage: storage,
      sessionStorage: storage,
      alert: nothing,
      confirm: () => false,
      prompt: () => null,
      open: () => null,
      scrollTo: nothing,
      addEventListener: nothing,
      removeEventListener: nothing,
      // A still shows where motion ends up, so ask for reduced motion.
      matchMedia: (query: string) => {
        const max = /max-width:\s*([\d.]+)px/.exec(query)
        const min = /min-width:\s*([\d.]+)px/.exec(query)
        const matches = /reduced-motion:\s*reduce/.test(query)
          ? true
          : max || min
            ? (!max || input.width <= +max[1]) && (!min || input.width >= +min[1])
            : false
        return {
          matches,
          media: query,
          addEventListener: nothing,
          removeEventListener: nothing,
          addListener: nothing,
          removeListener: nothing,
        }
      },
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: nothing,
      IntersectionObserver: node,
      ResizeObserver: node,
      MutationObserver: node,
      getComputedStyle: () => node,
      Image: node,
      Audio: node,
    }
    for (const [name, value] of Object.entries(globals))
      try {
        Object.defineProperty(scope, name, { value, configurable: true, writable: true })
      } catch {
        // Some worker globals are fixed. Component code still cannot leave it.
      }
  }
  async function worker(input: DCInput) {
    const send = (globalThis as any).postMessage.bind(globalThis)
    try {
      quiet(input)
      send({ ok: await still(input) })
    } catch (e) {
      send({ error: String((e as Error)?.message ?? e).slice(0, 300) })
    }
  }

  // Play. Runs in the sandboxed frame, which Chromium keeps in its own process.
  function play(input: DCInput, send: (message: object) => void) {
    const assets = input.assets ?? {}
    const files = new Map(Object.entries(assets))
    function asset(from: string, value: string) {
      if (/^(?:data:|#|$)/i.test(value.trim())) return value
      const token = /^@asset\([\w-]+\)$/.exec(value.trim())
      if (token) return files.get(value.trim()) ?? ''
      let path = value.trim().split(/[?#]/, 1)[0]
      try {
        path = decodeURIComponent(path)
      } catch {
        // A literal percent sign in a file name.
      }
      return files.get(join(from, path)) ?? files.get(join('', path)) ?? ''
    }
    const css = (text: string, from = input.entry) =>
      text.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^'")]*))\s*\)/gi, (_, a, b, c) => {
        const value = asset(from, a ?? b ?? c ?? '')
        return 'url("' + value + '")'
      })
    let queued = false
    let drawn: VNode[] = []
    let drawnHead = ''
    const view = component(input, true, () => {
      if (queued) return
      queued = true
      queueMicrotask(draw)
    })
    type Live = Element & { __on?: Record<string, (e: Event) => void>; __ref?: any }
    const nodes = new Map<string, Live>()
    const texts = new WeakMap<Element, Text[]>()
    const setRef = (ref: any, el: Element | null) => {
      try {
        if (typeof ref === 'function') ref(el)
        else if (ref && typeof ref === 'object') ref.current = el
      } catch (e) {
        view.issue(input.entry, e)
      }
    }
    const eventName = (name: string, el: Element) => {
      const base = name
        .slice(2)
        .replace(/Capture$/, '')
        .toLowerCase()
      if (base === 'doubleclick') return 'dblclick'
      if (base === 'focus') return 'focusin'
      if (base === 'blur') return 'focusout'
      if (base === 'change' && el.matches('input:not([type=checkbox],[type=radio],[type=file]),textarea'))
        return 'input'
      return base
    }
    function patchAttrs(el: Live, v: VNode, old?: VNode) {
      const next = new Map(v.attrs)
      const handlers: Record<string, any> = (el.__on ??= {})
      for (const [name] of old?.attrs ?? [])
        if (!next.has(name)) {
          if (name.toLowerCase().startsWith('on')) handlers[name] = undefined
          else if (name === 'ref') setRef(el.__ref, null)
          else {
            el.removeAttribute(name)
            if (name === 'checked') (el as HTMLInputElement).checked = false
          }
        }
      const previous = new Map(old?.attrs)
      for (const [name, value] of next) {
        if (name.toLowerCase().startsWith('on')) {
          if (!has(handlers, name))
            el.addEventListener(
              eventName(name, el),
              (e) => {
                try {
                  handlers[name]?.(e)
                } catch (error) {
                  view.issue(input.entry, error)
                  report()
                }
              },
              name.endsWith('Capture'),
            )
          handlers[name] = value
          continue
        }
        if (name === 'ref') {
          el.__ref = value
          continue
        }
        const text = String(value)
        // A typed value differs from its attribute, so compare the live field.
        if (name === 'value' && 'value' in el && el.tagName !== 'LI') {
          if (el.tagName === 'SELECT') continue
          if ((el as HTMLInputElement).value !== text) (el as HTMLInputElement).value = text
        }
        if (name === 'checked') (el as HTMLInputElement).checked = true
        if (previous.get(name) === value) continue
        if (name === 'style') el.setAttribute('style', css(text))
        else if (
          ['src', 'poster'].includes(name) ||
          (/^(?:xlink:)?href$/.test(name) && /^(?:image|use)$/i.test(el.tagName))
        )
          el.setAttribute(name, asset(input.entry, text))
        else if (name !== 'srcset')
          try {
            el.setAttribute(name, text)
          } catch {
            // An invalid attribute name never reaches the page.
          }
      }
    }
    function patch(parent: Element, list: VNode[], old: VNode[]) {
      const before = new Map(old.filter((v) => v.tag).map((v) => [v.key, v]))
      const keep = new Set(list.filter((v) => v.tag).map((v) => v.key))
      for (const [key, v] of before) if (!keep.has(key)) drop(v)
      const pool = texts.get(parent) ?? []
      const used: Text[] = []
      let next: ChildNode | null = parent.firstChild
      const place = (node: ChildNode) => {
        if (next === node) next = node.nextSibling
        else parent.insertBefore(node, next)
      }
      for (const v of list) {
        if (!v.tag) {
          const node = pool.shift() ?? document.createTextNode('')
          if (node.data !== v.text) node.data = v.text!
          used.push(node)
          place(node)
          continue
        }
        const prior = before.get(v.key)
        let el = prior && prior.tag === v.tag ? nodes.get(v.key) : undefined
        if (!el) {
          if (prior) drop(prior)
          const tag = v.tag
          el = (
            v.svg
              ? document.createElementNS('http://www.w3.org/2000/svg', tag)
              : document.createElement(tag)
          ) as Live
          nodes.set(v.key, el)
        }
        const same = prior && prior.tag === v.tag ? prior : undefined
        patchAttrs(el, v, same)
        if (v.tag.toLowerCase() === 'style') el.textContent = css(v.kids.map((k) => k.raw ?? '').join(''))
        else if (!/^(?:script|iframe|object|embed)$/i.test(v.tag)) patch(el, v.kids, same?.kids ?? [])
        if (el.tagName === 'SELECT') {
          const value = v.attrs.find(([n]) => n === 'value')?.[1]
          if (value !== undefined) (el as HTMLSelectElement).value = String(value)
        }
        place(el)
        if (!same && el.__ref) setRef(el.__ref, el)
      }
      for (const node of pool) node.remove()
      texts.set(parent, used)
    }
    function drop(v: VNode) {
      for (const kid of v.kids) if (kid.tag) drop(kid)
      const el = nodes.get(v.key)
      if (el?.__ref) setRef(el.__ref, null)
      el?.remove()
      nodes.delete(v.key)
    }
    let told = 0
    function report() {
      if (view.issues.length === told) return
      told = view.issues.length
      send({ type: 'issues', issues: view.issues })
    }
    function draw() {
      queued = false
      try {
        const tree = view.render()
        const head = view.head().map(flat).join('')
        if (head !== drawnHead) {
          drawnHead = head
          document.querySelectorAll('[data-dc-head]').forEach((el) => el.remove())
          const page = shell(view.file(input.entry))
          for (const el of new DOMParser()
            .parseFromString(page.head + head, 'text/html')
            .head.querySelectorAll('style,link'))
            if (el.localName === 'style' || (el as HTMLLinkElement).relList.contains('stylesheet')) {
              const style = document.createElement('style')
              style.setAttribute('data-dc-head', '')
              const href = el.getAttribute('href') ?? ''
              const path = join(input.entry, href)
              style.textContent =
                el.localName === 'style' ? css(el.textContent ?? '') : css(asset(input.entry, href), path)
              document.head.append(style)
            }
        }
        patch(document.body, tree, drawn)
        drawn = tree
        view.settled()
      } catch (e) {
        view.issue(input.entry, e)
      }
      report()
    }
    document.body.replaceChildren()
    const page = shell(view.file(input.entry))
    if (page.lang) document.documentElement.lang = page.lang
    const attrs = new DOMParser().parseFromString('<body' + page.body + '></body>', 'text/html').body
      .attributes
    for (const a of attrs) document.body.setAttribute(a.name, a.name === 'style' ? css(a.value) : a.value)
    document.addEventListener('click', (e) => {
      const target = e.target as Element
      const link = target.closest('a[href],area[href]')
      if (e.defaultPrevented) return
      const control = target.closest<HTMLElement>(
        'button,a[href],area[href],[role=button],[role=tab],[role=switch]',
      )
      if (control && (!link || link.getAttribute('href') === '#' || !link.getAttribute('href'))) {
        if (link) e.preventDefault()
        if (control.matches(':disabled,[aria-disabled=true]')) return
        for (let node: Live | null = target; node; node = node.parentElement) {
          if (
            Object.entries(node.__on ?? {}).some(
              ([key, fn]) => typeof fn === 'function' && /^on(click|pointer|mouse)/i.test(key),
            )
          )
            return
        }
        const attr = control.hasAttribute('aria-pressed')
          ? 'aria-pressed'
          : control.hasAttribute('aria-checked')
            ? 'aria-checked'
            : ''
        if (attr) {
          const checked = control.getAttribute(attr) !== 'true'
          control.setAttribute(attr, String(checked))
          control.style.outline = checked ? '2px solid currentColor' : ''
          control.style.opacity = checked ? '1' : '0.6'
          return
        }
        const label = control.getAttribute('aria-label') || control.innerText || control.title || ''
        send({ type: 'unlinked', label: label.trim().slice(0, 100) })
        return
      }
      if (!link) return
      e.preventDefault()
      const href = link.getAttribute('href')!
      if (href.startsWith('#')) {
        if (href === '#') scrollTo(0, 0)
        else
          document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ behavior: 'smooth' })
      } else if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(href)) send({ type: 'outside' })
      else send({ type: 'go', path: join(input.entry, href), hash: href.split('#')[1] ?? '' })
    })
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const typing = (e.target as Element)?.closest?.('input,textarea,select,[contenteditable]')
      if (e.key === 'Escape' || (!typing && /^(?:Arrow|Page|Home|End)/.test(e.key)))
        send({ type: 'key', key: e.key })
    })
    let lastPointer = 0
    document.addEventListener(
      'pointermove',
      () => {
        const now = performance.now()
        if (now - lastPointer < 200) return
        lastPointer = now
        send({ type: 'pointer' })
      },
      { passive: true },
    )
    addEventListener('error', (e) => {
      view.issue(input.entry, e.message)
      report()
    })
    addEventListener('unhandledrejection', (e) => {
      view.issue(input.entry, e.reason)
      report()
    })
    draw()
    if (input.hash) document.getElementById(input.hash)?.scrollIntoView()
    send({ type: 'shown' })
  }
  return { parse, decode, escape, quote, join, attrOf, still, worker, play }
}
