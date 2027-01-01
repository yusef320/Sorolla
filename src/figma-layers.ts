import { embedded, mediaType, type Files } from './archive'
import { clamp, normalize, size, uid } from './html'
import type { Design, Asset } from './model'

// Both the REST tree and the native, schema-defined node records are input
// data. Copy only typed values we understand onto fresh DOM elements.
export type Layer = Record<string, any>
const MB = 1024 * 1024
const large = 'This Figma design is too complex. Export fewer frames or layers.'
const safe = (value: unknown, limit = 100) =>
  typeof value === 'string'
    ? value
        .slice(0, limit)
        .replace(/@asset\(/gi, '@asset (')
        .trim()
    : ''
const num = (value: unknown, base = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value, -100000, 100000) : base
const px = (value: unknown) => num(value) + 'px'
const ratio = (value: unknown) => clamp(num(value, 1), 0, 1)
const list = (v: unknown): Layer[] =>
  Array.isArray(v)
    ? v.filter(
        (x) =>
          x && typeof x === 'object' && x.visible !== false && !x.internalOnly && x.phase !== 'REMOVED',
      )
    : []

function bounds(n: Layer) {
  const box = n.absoluteBoundingBox
  return {
    x: num(box?.x ?? n.transform?.m02 ?? n.x),
    y: num(box?.y ?? n.transform?.m12 ?? n.y),
    width: Math.max(0, num(box?.width ?? n.size?.x ?? n.width)),
    height: Math.max(0, num(box?.height ?? n.size?.y ?? n.height)),
  }
}

function color(value?: Layer, opacity?: number) {
  if (!value) return ''
  const channels = [value.r, value.g, value.b].map((c) => Math.round(255 * ratio(c)))
  return 'rgba(' + channels.join(',') + ',' + ratio(value.a) * ratio(opacity) + ')'
}

function paint(p: Layer) {
  if (p?.type === 'SOLID') return color(p.color, p.opacity)
  if (p?.type === 'GRADIENT_LINEAR' || p?.type === 'GRADIENT_RADIAL') {
    const stops = list(p.gradientStops ?? p.stops)
      .slice(0, 64)
      .map((s) => color(s.color, p.opacity) + ' ' + ratio(s.position) * 100 + '%')
    if (stops.length < 2) return ''
    if (p.type === 'GRADIENT_RADIAL') return 'radial-gradient(' + stops.join(',') + ')'
    const [a, b] = list(p.gradientHandlePositions)
    const angle = a && b ? (Math.atan2(num(b.y) - num(a.y), num(b.x) - num(a.x)) * 180) / Math.PI + 90 : 180
    return 'linear-gradient(' + angle + 'deg,' + stops.join(',') + ')'
  }
  return ''
}

function typography(el: HTMLElement, n: Layer, ink: string) {
  const font = n.style || n
  const family = safe(font.fontFamily ?? n.fontName?.family)
  const style = safe(font.fontStyle ?? n.fontName?.style)
  const align = safe(font.textAlignHorizontal).toLowerCase()
  const vertical = font.textAlignVertical
  const css = el.style
  css.fontFamily = family ? '"' + family.replace(/[^\p{L}\p{N} ._-]/gu, '') + '", sans-serif' : 'sans-serif'
  css.fontWeight = String(
    num(
      font.fontWeight,
      /semi.?bold/i.test(style) ? 600 : /bold/i.test(style) ? 700 : /medium/i.test(style) ? 500 : 400,
    ),
  )
  css.fontStyle = /italic/i.test(style) || font.italic === true ? 'italic' : 'normal'
  css.fontSize = px(clamp(num(font.fontSize, 16), 1, 2000))
  const line = font.lineHeight
  const spacing = font.letterSpacing
  if (font.lineHeightPx > 0) css.lineHeight = px(font.lineHeightPx)
  else if (num(line?.value) > 0)
    css.lineHeight = line.units === 'PERCENT' ? num(line.value) + '%' : px(line.value)
  if (spacing)
    css.letterSpacing =
      spacing.units === 'PERCENT' ? num(spacing.value) / 100 + 'em' : px(spacing.value ?? spacing)
  if (['left', 'right', 'center', 'justify'].includes(align)) css.textAlign = align
  if (vertical === 'CENTER' || vertical === 'BOTTOM') {
    css.display = 'grid'
    css.alignContent = vertical === 'CENTER' ? 'center' : 'end'
  }
  css.whiteSpace = 'pre-wrap'
  css.overflowWrap = 'anywhere'
  css.color = ink || '#111'
  const text = n.characters ?? n.textData?.characters
  if (typeof text === 'string') el.textContent = text.replace(/@asset\(/gi, '@asset (')
}

// Native path blobs contain a command byte followed by little-endian pairs
// of coordinates. Never interpret SVG markup supplied by the file.
function geometry(g: Layer, blobs: { bytes: Uint8Array }[]) {
  if (
    typeof g.path === 'string' &&
    g.path.length <= 512000 &&
    /^[MmLlHhVvCcSsQqTtAaZzEe\d.,+\s-]+$/.test(g.path)
  )
    return g.path
  if (!Number.isInteger(g.commandsBlob)) return ''
  const data = blobs[g.commandsBlob]?.bytes
  if (!data || data.length > 256000) return ''
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let path = ''
  for (let i = 0; i < data.length;) {
    const op = data[i++]
    const len = [0, 2, 2, 4, 6][op]
    if (len === undefined || i + len * 4 > data.length) return ''
    path += 'ZMLQC'[op]
    for (let k = 0; k < len; k++, i += 4)
      path += ' ' + Math.round(num(view.getFloat32(i, true)) * 1000) / 1000
  }
  return path
}

export function convertFigma(
  name: string,
  boards: Layer[],
  files: Files = new Map(),
  blobs: { bytes: Uint8Array }[] = [],
  symbols = new WeakMap<Layer, Layer>(),
) {
  const warnings = new Set<string>()
  const assets: Asset[] = []
  let elements = 20000,
    budget = 12 * MB
  // Detached document prevents even a temporary @asset placeholder from
  // requesting a path relative to the editor.
  const doc = document.implementation.createHTMLDocument('')
  const decoded = new Map<number, string>()
  let inputBytes = 8 * MB
  const images = new Map<Uint8Array, Asset>()
  let imageBudget = 32 * MB,
    frameBudget = 0,
    paths = 4 * MB
  const incomplete = 'Some Figma effects, masks or component details were simplified.'
  function addImage(el: HTMLElement, p: Layer) {
    const hash = p.image?.hash
    const key =
      hash instanceof Uint8Array && hash.length <= 64
        ? Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')
        : safe(p.imageRef)
    const blob = p.image?.dataBlob
    const bytes = files.get('images/' + key) ?? (Number.isInteger(blob) ? blobs[blob]?.bytes : undefined)
    const mime = bytes && mediaType(bytes)
    if (!bytes || !mime?.startsWith('image/') || mime === 'image/svg+xml') {
      warnings.add('Some image fills were unavailable. Use a local .fig copy with embedded images.')
      return
    }
    let asset = images.get(bytes)
    if (!asset) {
      if ((imageBudget -= bytes.length) < 0) throw Error(large)
      asset = {
        id: uid(),
        name: safe(p.image?.name) || 'Figma image ' + (assets.length + 1),
        data: embedded(bytes, mime),
      }
      images.set(bytes, asset)
      assets.push(asset)
    }
    if ((frameBudget -= asset.data.length) < 0) throw Error(large)
    const img = doc.createElement('img')
    img.src = '@asset(' + asset.id + ')'
    img.alt = ''
    img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;'
    img.style.objectFit = (p.scaleMode ?? p.imageScaleMode) === 'FIT' ? 'contain' : 'cover'
    img.style.opacity = String(ratio(p.opacity))
    el.append(img)
  }

  function draw(n: Layer, parent?: Layer, depth = 0, overrides?: Map<string, string>) {
    if (depth > 64 || --elements < 0) throw Error(large)
    const original = n
    const symbol = symbols.get(n)
    if (symbol) {
      // Retain template geometry and direct text overrides. Bound repeated
      // instances by total work, including any geometry shared by many nodes.
      warnings.add('Local components were expanded into individual layers.')
      overrides = new Map()
      for (const item of list(n.symbolData?.symbolOverrides)) {
        if (--elements < 0) throw Error(large)
        const target = item.guidPath?.guids?.at?.(-1)
        if (target && typeof item.textData?.characters === 'string') {
          overrides.set(target.sessionID + ':' + target.localID, item.textData.characters)
        } else warnings.add(incomplete)
      }
      n = { ...symbol, ...n, children: symbol.children }
    }
    const box = bounds(n)
    const el = doc.createElement('div')
    const css = el.style
    css.position = 'absolute'
    css.width = px(box.width)
    css.height = px(box.height)
    css.transformOrigin = 'top left'
    const relative =
      parent && n.absoluteBoundingBox && parent.absoluteBoundingBox ? bounds(parent) : undefined
    css.left = px(parent ? box.x - (relative?.x ?? 0) : 0)
    css.top = px(parent ? box.y - (relative?.y ?? 0) : 0)
    if (parent && n.transform && !n.absoluteBoundingBox) {
      const t = n.transform
      css.transform =
        'matrix(' + [num(t.m00, 1), num(t.m10), num(t.m01), num(t.m11, 1), 0, 0].join(',') + ')'
    }
    if (n.opacity !== undefined) css.opacity = String(ratio(n.opacity))
    if (n.clipsContent || (n.type === 'FRAME' && n.transform && !n.frameMaskDisabled))
      css.overflow = 'hidden'
    if (n.name) el.setAttribute('aria-label', safe(n.name))
    if (n.type === 'ELLIPSE') css.borderRadius = '50%'
    else if (Array.isArray(n.rectangleCornerRadii) && n.rectangleCornerRadii.length === 4)
      css.borderRadius = n.rectangleCornerRadii.map(px).join(' ')
    else if (n.cornerRadius) css.borderRadius = px(n.cornerRadius)
    const paints = list(n.fills ?? n.fillPaints ?? n.backgrounds)
    const front = paints.at(-1)
    const ink = front ? paint(front) : color(n.backgroundColor)
    const stroke = list(n.strokes ?? n.strokePaints)[0]
    const outline = paint(stroke)
    const weight = px(num(n.strokeWeight, 1))
    if (Array.isArray(n.children) && n.children.length > elements) throw Error(large)
    const children = list(n.children)
    if (
      n.isMask ||
      n.mask ||
      n.styleOverrideTable?.length ||
      (n.type === 'INSTANCE' && !children.length) ||
      paints.length > 1 ||
      (front && !ink && front.type !== 'IMAGE')
    )
      warnings.add(incomplete)
    if (n.type === 'TEXT') {
      const replacement = overrides?.get(n.guid?.sessionID + ':' + n.guid?.localID)
      const content = replacement ?? n.characters ?? n.textData?.characters
      if (typeof content === 'string' && (inputBytes -= content.length) < 0) throw Error(large)
      typography(el, replacement === undefined ? n : { ...n, characters: replacement }, ink)
    } else if (['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'REGULAR_POLYGON', 'LINE'].includes(n.type)) {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('width', String(box.width))
      svg.setAttribute('height', String(box.height))
      svg.style.overflow = 'visible'
      for (const [parts, fill] of [
        [list(n.fillGeometry), ink],
        [list(n.strokeGeometry), outline],
      ] as const) {
        for (const g of parts) {
          if (--elements < 0) throw Error(large)
          const key = g.commandsBlob
          const native = Number.isInteger(key) && !g.path
          let d = native ? decoded.get(key) : undefined
          if (d === undefined) {
            if (native && (inputBytes -= blobs[key]?.bytes.length ?? 0) < 0) throw Error(large)
            d = geometry(g, blobs)
            if (native) decoded.set(key, d)
          }
          if (!d) continue
          if ((paths -= d.length) < 0) throw Error(large)
          const path = doc.createElementNS(svg.namespaceURI, 'path')
          path.setAttribute('d', d)
          path.setAttribute('fill', fill.startsWith('rgb') ? fill : '#111')
          if (g.windingRule === 'EVENODD') path.setAttribute('fill-rule', 'evenodd')
          svg.append(path)
        }
      }
      if (svg.childElementCount) el.append(svg)
      else if (n.type === 'LINE') css.borderTop = weight + ' solid ' + (outline || ink || '#111')
      else warnings.add('Some vector paths were missing. Export SVG to preserve the artwork.')
    } else {
      if (ink) css.background = ink
      if (front?.type === 'IMAGE') addImage(el, front)
      if (outline) css.outline = weight + ' solid ' + outline
      if (n.strokeAlign === 'INSIDE') css.outlineOffset = '-' + weight
    }
    const shadows: string[] = []
    for (const fx of list(n.effects)) {
      if (fx.type === 'DROP_SHADOW' || fx.type === 'INNER_SHADOW')
        shadows.push(
          (fx.type === 'INNER_SHADOW' ? 'inset ' : '') +
            [px(fx.offset?.x), px(fx.offset?.y), px(fx.radius), px(fx.spread), color(fx.color)].join(' '),
        )
      else warnings.add(incomplete)
    }
    if (shadows.length) css.boxShadow = shadows.join(',')
    if (!el.querySelector('svg'))
      for (const child of children) el.append(draw(child, original, depth + 1, overrides))
    return el
  }
  const valid = boards.filter((board) => {
    const { width, height } = bounds(board)
    return width > 0 && height > 0
  })
  if (!valid.length)
    throw Error('This Figma layer has no frame dimensions. Export a frame with its bounding box.')
  if (valid.length < boards.length) warnings.add('Skipped layers with no width or height.')
  let hasContent = false
  const frames = valid.map((board, index) => {
    const { width, height } = bounds(board)
    const scale = Math.min(4096 / Math.max(width, height), Math.max(1, 100 / Math.min(width, height)))
    const w = size(width * scale),
      h = size(height * scale)
    if (scale !== 1) warnings.add('Some frames were fitted to the supported canvas size.')
    frameBudget = 40 * MB
    const el = draw(board)
    if (
      el.textContent ||
      el.querySelector('img, path') ||
      el.style.background ||
      el.querySelector('[style*="background"],[style*="outline"],[style*="border-top"]')
    )
      hasContent = true
    if (scale !== 1) el.style.transform = 'scale(' + scale + ')'
    const html = normalize(
      '<html><head><style>body{margin:0;overflow:hidden}*{box-sizing:border-box}</style></head><body>' +
        el.outerHTML +
        '</body></html>',
    )
    if ((budget -= html.length) < 0) throw Error(large)
    return { id: uid(), name: safe(board.name) || 'Frame ' + (index + 1), w, h, x: 0, y: 0, html, pins: [] }
  })
  if (!hasContent && warnings.size)
    throw Error('No visible layers could be converted. Export the design as SVG.')
  let x = 0,
    y = 0,
    bottom = 0
  for (const frame of frames) {
    if (x + frame.w > 8000) {
      y = bottom + 120
      x = 0
    }
    frame.x = x
    frame.y = y
    x += frame.w + 80
    bottom = Math.max(bottom, y + frame.h)
  }
  const design: Design = {
    id: uid(),
    name: safe(name) || 'Figma import',
    kind: 'free',
    frames,
    duration: 4,
    heading: '',
  }
  return { design, assets, warnings: [...warnings] }
}
