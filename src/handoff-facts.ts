import { handoffSafe, screenPath } from './bundle-files'
import { renderHTML } from './html'
import type { Board, Design, DesignState } from './model'

type FileInfo = {
  path: string
  name: string
  width: number
  height: number
  [key: string]: unknown
}

export type HandoffFacts = {
  name: string
  kind: Design['kind']
  durationSeconds?: number
  units: string
  files: FileInfo[]
}

// Only content visible in this screen enters the handoff. Never pass raw HTML,
// file metadata, arbitrary CSS, form values or workspace names to the model.
function clean(value: string | null, limit = 160) {
  if (!value) return ''
  return handoffSafe(
    value
      .slice(0, 4096)
      .replace(/data:[^\s"'<>)]*/gi, '[embedded]')
      .replace(/[\w+/_-]{100,}={0,2}/g, '[omitted]'),
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit)
}

const round = (x: number) => Math.round(x * 100) / 100
const serializedLength = (value: unknown) => JSON.stringify(value).length
const box = (r: DOMRect) => [r.x, r.y, r.width, r.height].map(round)
const noColor = 'rgba(0, 0, 0, 0)'

function color(value: string) {
  if (!value || value === noColor || value === 'none' || value === 'transparent') return
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value)
  if (rgb)
    return (
      '#' +
      rgb
        .slice(1)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')
    )
  if (/^(?:rgba?|color|oklch|oklab|lab|lch)\(/.test(value)) return clean(value, 72)
}

// The browser computes layout at export dimensions. Keep at most one iframe
// alive and allow abort during load, image decoding or font resolution.
async function measureFrame(
  board: Board,
  assets: DesignState['assets'],
  signal: AbortSignal,
  read: (doc: Document) => void,
) {
  signal.throwIfAborted()
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.setAttribute('aria-hidden', 'true')
  frame.referrerPolicy = 'no-referrer'
  frame.inert = true
  frame.style.cssText = `position:fixed;left:-100000px;top:0;width:${board.w}px;height:${board.h}px;opacity:0;pointer-events:none;border:0`
  frame.srcdoc = renderHTML(board, assets, false)
  let timer = 0
  let abort: (() => void) | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      timer = window.setTimeout(
        () => reject(Error('A screen took too long to measure. Try exporting again.')),
        15000,
      )
      frame.onload = async () => {
        try {
          const doc = frame.contentDocument
          if (!doc?.body) throw Error('Could not measure a screen in this design.')
          const images = Array.from(doc.images).slice(0, 40)
          for (const image of images) image.loading = 'eager'
          await Promise.all([doc.fonts.ready, ...images.map((image) => image.decode().catch(() => {}))])
          if (signal.aborted || !frame.isConnected) return
          for (const a of doc.getAnimations()) {
            a.pause()
            a.currentTime = 0
          }
          read(doc)
          resolve()
        } catch (error) {
          reject(error)
        }
      }
      document.body.append(frame)
    })
  } finally {
    clearTimeout(timer)
    if (abort) signal.removeEventListener('abort', abort)
    frame.onload = null
    frame.remove()
  }
}

// Normalizing untagged imports generates fresh IDs in each rendering pass.
// Prefer stored identifiers, then use structural selectors that can also be
// resolved in a separately rendered HTML reference.
function reference(el: Element, sourceIds: Set<string>) {
  const id = clean(el.getAttribute('data-s'), 60)
  if (sourceIds.has(id) && /^[\w-]{1,60}$/.test(id)) return `[data-s="${id}"]`
  const path = []
  for (let n: Element | null = el; n && n !== el.ownerDocument.body; n = n.parentElement) {
    if (path.length === 9 || !n.parentElement) return
    const index = Array.prototype.indexOf.call(n.parentElement.children, n) + 1
    path.unshift(' > :nth-child(' + index + ')')
  }
  return 'body' + path.join('')
}

function inspect(doc: Document, file: FileInfo, count: number, budget: number, sourceIds: Set<string>) {
  const view = doc.defaultView!
  const layers: Record<string, unknown>[] = []
  const links: Record<string, unknown>[] = []
  const images: Record<string, unknown>[] = []
  const behavior: Record<string, unknown>[] = []
  const typography: Record<string, unknown>[] = []
  const types = new Map<string, number>()
  const palette = new Set<string>()
  const radii = new Set<string>()
  const gaps = new Set<string>()
  const measuredGaps: Record<string, unknown>[] = []
  const siblings = new Map<Element, { selector: string; rect: DOMRect }[]>()
  const fonts = new Set<string>()
  const paint = (value: string) => {
    const c = color(value)
    if (c) palette.add(c)
    return c
  }
  const spacing = (value: string, tokens?: Set<string>) => {
    if (!value || value === 'normal' || value === '0px') return
    const text = clean(value, 72)
    tokens?.add(text)
    return text
  }
  let truncated = false
  const els = doc.querySelectorAll('body,body *')
  const root = doc.documentElement
  paint(view.getComputedStyle(root).backgroundColor)
  for (const el of els) {
    if (layers.length >= 240) {
      truncated = true
      break
    }
    const tag = el.localName
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' && tag !== 'svg') continue
    if (el.matches('script,style,template,noscript,br,option')) continue
    const r = el.getBoundingClientRect()
    if (el !== doc.body && (!r.width || !r.height || !el.checkVisibility({ visibilityProperty: true })))
      continue
    const css = view.getComputedStyle(el)
    const animated = css.animationName !== 'none'
    if (!animated && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const selector = reference(el, sourceIds)
    const bounds = box(r)
    const text = el.matches('input,textarea,select')
      ? ''
      : clean(
          Array.from(el.childNodes)
            .filter((n) => n.nodeType === Node.TEXT_NODE)
            .map((n) => n.textContent)
            .join(' '),
          300,
        )
    const role = clean(el.getAttribute('role'), 32)
    const label = clean(
      el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        text ||
        (el.matches('button,a,summary,[data-go],[role=button]') ? (el as HTMLElement).innerText : ''),
      100,
    )
    const go = el.getAttribute('data-go')
    const href = el.getAttribute('href')
    const hash = el.getAttribute('data-go-hash') || (!go && href?.startsWith('#') ? href.slice(1) : '')
    const anchor = /^[\w-]{1,64}$/.test(hash) ? clean(hash, 64) : ''
    if (go !== null || href?.startsWith('#')) {
      const index = go === null ? null : Number(go) - 1
      const valid = index === null || (Number.isInteger(index) && index >= 0 && index < count)
      const target = index === null ? file.path : valid ? screenPath(index) : undefined
      links.push({ selector, label, target, anchor: anchor || undefined, unresolved: !valid || undefined })
    } else if (el.matches('input,button,select,textarea,details,summary,[role=button]')) {
      behavior.push({
        selector,
        control: clean(tag, 32),
        label,
        type: tag === 'input' ? (el as HTMLInputElement).type : undefined,
        disabled: el.matches(':disabled') || undefined,
        open: el.hasAttribute('open') || undefined,
      })
    }
    if (animated)
      behavior.push({
        selector,
        animation: clean(css.animationName, 72),
        duration: clean(css.animationDuration),
        delay: clean(css.animationDelay),
        timing: clean(css.animationTimingFunction),
        iterations: clean(css.animationIterationCount),
      })
    if (tag === 'img') {
      const image = el as HTMLImageElement
      images.push({
        selector,
        source: image.naturalWidth ? 'embedded image' : 'unavailable image',
        bounds,
        alt: clean(image.alt),
        natural: [image.naturalWidth, image.naturalHeight],
        fit: css.objectFit,
        position: clean(css.objectPosition),
      })
    }
    if (tag === 'svg') {
      images.push({ selector, source: 'inline SVG', bounds, label })
      const shapes = el.querySelectorAll('path,rect,line,circle,ellipse,polygon,polyline')
      for (let i = 0; i < Math.min(shapes.length, 24); i++) {
        const style = view.getComputedStyle(shapes[i])
        if (style.display === 'none' || style.visibility !== 'visible') continue
        if (shapes[i].localName !== 'line') paint(style.fill)
        paint(style.stroke)
      }
    }
    if (css.backgroundImage.includes('url('))
      images.push({
        selector,
        source: css.backgroundImage.includes('data:image/')
          ? 'embedded background'
          : 'unavailable background',
        bounds,
        fit: clean(css.backgroundSize),
        position: clean(css.backgroundPosition),
      })
    const face = text || el.matches('input,button,textarea,select')
    let type: number | undefined
    if (face) {
      const font = clean(css.fontFamily, 100)
      fonts.add(font.split(',')[0].replace(/["']/g, '').trim())
      const spec = {
        font,
        size: clean(css.fontSize),
        weight: clean(css.fontWeight),
        style: css.fontStyle,
        lineHeight: clean(css.lineHeight),
        tracking: clean(css.letterSpacing),
        align: css.textAlign,
      }
      const key = JSON.stringify(spec)
      type = types.get(key)
      if (!type) {
        type = typography.length + 1
        types.set(key, type)
        typography.push({ id: type, ...spec })
      }
    }
    if (selector && el.parentElement && measuredGaps.length < 100) {
      const peers = siblings.get(el.parentElement) ?? []
      for (const axis of ['x', 'y'] as const) {
        const cross = axis === 'x' ? 'y' : 'x'
        const end = axis === 'x' ? 'right' : 'bottom'
        const side = axis === 'x' ? 'bottom' : 'right'
        let closest: { from: string; to: string; axis: string; gap: number } | undefined
        for (const peer of peers) {
          const q = peer.rect
          if (Math.min(q[side], r[side]) <= Math.max(q[cross], r[cross])) continue
          const forward = r[axis] >= q[end]
          const gap = round(forward ? r[axis] - q[end] : q[axis] - r[end])
          if (gap <= 0 || (closest && gap >= closest.gap)) continue
          closest = {
            from: forward ? peer.selector : selector,
            to: forward ? selector : peer.selector,
            axis,
            gap,
          }
        }
        if (closest) measuredGaps.push(closest)
      }
      peers.push({ selector, rect: r })
      siblings.set(el.parentElement, peers)
    }
    const border =
      css.borderTopWidth !== '0px'
        ? { width: css.borderTopWidth, style: css.borderTopStyle, color: paint(css.borderTopColor) }
        : undefined
    const layout = css.display.includes('flex') || css.display.includes('grid')
    layers.push({
      tag: clean(tag, 32),
      selector,
      bounds,
      text: text || undefined,
      role: role || undefined,
      type,
      color: face ? paint(css.color) : undefined,
      background: paint(css.backgroundColor),
      border,
      radius: spacing(css.borderRadius, radii),
      padding: spacing(css.padding),
      margin: spacing(css.margin),
      position: css.position === 'static' ? undefined : css.position,
      display: layout ? css.display : undefined,
      direction: css.display.includes('flex') ? css.flexDirection : undefined,
      gap: layout ? spacing(css.gap, gaps) : undefined,
      justify: layout ? css.justifyContent : undefined,
      align: layout ? css.alignItems : undefined,
      opacity: css.opacity === '1' ? undefined : css.opacity,
    })
  }
  // Match only the tokens actually seen in the rendered screen. The current
  // workspace brand may have changed since this design was last styled.
  const brand: Record<string, string> = {}
  if (doc.querySelector('style[data-sorolla-brand]')) {
    const rootStyle = view.getComputedStyle(root)
    const token = (k: string) => clean(rootStyle.getPropertyValue('--' + k), 100)
    for (const k of ['accent', 'background', 'foreground']) {
      const value = token(k).toLowerCase()
      if (palette.has(value)) brand[k] = value
    }
    for (const k of ['font', 'heading']) {
      const name = token(k).split(',')[0].replace(/["']/g, '').trim()
      if (fonts.has(name)) brand[k] = name
    }
    if (radii.has(token('radius'))) brand.radius = token('radius')
    const step = token('space')
    if (/^\d+(?:\.\d+)?px$/.test(step) && gaps.has(parseFloat(step) * 2 + 'px')) brand.space = step
  }
  const scroll = [root.scrollWidth, root.scrollHeight]
  const sections: Record<string, unknown[]> = {
    links,
    images,
    layers,
    typography,
    palette: [...palette],
    behavior,
    measuredGaps,
  }
  if (Object.keys(brand).length && serializedLength({ ...file, usedBrand: brand }) < budget * 0.4)
    file.usedBrand = brand
  if (
    (scroll[0] > file.width || scroll[1] > file.height) &&
    serializedLength({ ...file, scrollExtent: scroll }) < budget * 0.6
  )
    file.scrollExtent = scroll
  // Interleave categories so large decks still describe each screen, even if
  // an early frame contains hundreds of images or a long text document.
  const room = () => budget - serializedLength(file)
  let left = room() - 20
  const groups = Object.entries(sections)
  const longest = Math.max(...groups.map(([, list]) => list.length))
  for (let i = 0; i < longest; i++) {
    for (const [key, list] of groups) {
      if (i >= list.length) continue
      const item = list[i]
      const cost = serializedLength(item) + 1 + (file[key] ? 0 : key.length + 5)
      if (left < cost) {
        truncated = true
        continue
      }
      const result = (file[key] ??= []) as unknown[]
      result.push(item)
      left -= cost
    }
  }
  if (truncated && room() > 18) file.truncated = true
}

export async function handoffFacts(
  design: Design,
  data: DesignState,
  signal: AbortSignal,
): Promise<HandoffFacts> {
  signal.throwIfAborted()
  const files = design.frames.map((b, i) => ({
    path: screenPath(i),
    name: clean(b.name, 96) || 'Screen ' + (i + 1),
    width: b.w,
    height: b.h,
  }))
  const facts: HandoffFacts = {
    name: clean(design.name, 120),
    kind: design.kind,
    units:
      'CSS px. Bounds are [x, y, width, height] relative to each screen. Layer type references typography id.',
    durationSeconds: ['motion', 'animation'].includes(design.kind) ? design.duration : undefined,
    files,
  }
  const extra = Math.floor((295000 - serializedLength(facts)) / Math.max(1, files.length))
  if (extra < 0) throw Error('This design has too many screens for a handoff. Export a smaller set.')
  for (const [i, b] of design.frames.entries()) {
    const file = files[i]
    const budget = serializedLength(file) + Math.min(extra, 24000)
    const sourceIds = new Set(Array.from(b.html.matchAll(/\bdata-s=["']([\w-]{1,60})["']/gi), (m) => m[1]))
    await measureFrame(b, data.assets, signal, (doc) => inspect(doc, file, files.length, budget, sourceIds))
    signal.throwIfAborted()
  }
  return facts
}
