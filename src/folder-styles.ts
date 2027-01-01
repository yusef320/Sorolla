import type { Board, Brand, Workspace } from './model'

// CSS permits arbitrary text in a font name. Only known family names may
// become evidence or draft values. Unknown names can fall back to a safe face.
const fonts = [
  'Helvetica Neue',
  'Helvetica',
  'Avenir Next',
  'Avenir',
  'Arial',
  'Arial Black',
  'Baskerville',
  'Courier New',
  'Didot',
  'Futura',
  'Georgia',
  'Gill Sans',
  'Menlo',
  'Optima',
  'Palatino',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana',
  'American Typewriter',
  'Charter',
  'DIN Alternate',
  'DIN Condensed',
  'Hoefler Text',
  'Lucida Grande',
  'SF Pro',
  'SF Pro Display',
  'SF Pro Text',
  'SF Mono',
  'New York',
  'Monaco',
  'Inter',
  'Manrope',
  'DM Sans',
  'DM Serif Display',
  'Space Grotesk',
  'Playfair Display',
  'Roboto',
  'Roboto Mono',
  'Open Sans',
  'Noto Sans',
  'Montserrat',
  'Poppins',
  'Source Sans 3',
  'Source Serif 4',
  'IBM Plex Mono',
  'IBM Plex Sans',
  'Lato',
  'Work Sans',
  'Outfit',
  'Fraunces',
  'Geist',
  'JetBrains Mono',
  'Nunito',
  'Merriweather',
  'Raleway',
  'Garamond',
  'Tahoma',
]
const known = new Map(fonts.map((f) => [f.toLowerCase(), f]))
function family(value: string) {
  for (const part of value.split(',')) {
    const name = part
      .trim()
      .replace(/^["']|["']$/g, '')
      .toLowerCase()
    if (known.has(name)) return known.get(name)
    if (['-apple-system', 'blinkmacsystemfont', 'system-ui', 'ui-sans-serif', 'sans-serif'].includes(name))
      return 'Helvetica Neue'
    if (name === 'serif' || name === 'ui-serif') return 'Georgia'
    if (name === 'monospace' || name === 'ui-monospace') return 'Menlo'
  }
}
const maxFrames = 96
const roles = ['background', 'foreground', 'accent', 'heading', 'font', 'radius', 'spacing'] as const
type Role = (typeof roles)[number]
type Entry = [string | number, number]
type Evidence = { frames: number } & Partial<Record<Role, Entry[]>>

// The model sees only the fixed vocabulary and numeric frequencies. Keep this
// validation at the prompt boundary even if a future caller supplies its own JSON.
export function folderEvidence(summary?: string): Evidence | undefined {
  if (!summary || summary.length > 3000) return
  try {
    const raw = JSON.parse(summary)
    if (!Number.isInteger(raw.frames) || raw.frames < 1 || raw.frames > maxFrames) return
    const out: Evidence = { frames: raw.frames }
    for (const key of roles) {
      if (!Array.isArray(raw[key])) continue
      const values: Entry[] = []
      for (const pair of raw[key].slice(0, 6)) {
        if (!Array.isArray(pair)) continue
        const [value, count] = pair
        if (!Number.isInteger(count) || count < 1 || count > raw.frames) continue
        const valid =
          key === 'font' || key === 'heading'
            ? fonts.includes(value)
            : key === 'radius' || key === 'spacing'
              ? Number.isInteger(value) && value >= 0 && value <= (key === 'radius' ? 64 : 48)
              : typeof value === 'string' && /^#[0-9A-F]{6}$/.test(value)
        if (valid) values.push([value, count])
      }
      if (values.length) out[key] = values
    }
    if (Object.keys(out).length > 1) return out
  } catch {}
}

class Votes<T extends string | number> {
  counts = new Map<T, number>()
  add(value: T | undefined) {
    if (value !== undefined) this.counts.set(value, (this.counts.get(value) || 0) + 1)
  }
  ranked() {
    return [...this.counts.entries()].sort((a, b) => b[1] - a[1])
  }
  best(): T | undefined {
    return this.ranked()[0]?.[0]
  }
}

function colorReader() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const cache = new Map<string, string | undefined>()
  return (value: string) => {
    const css = value.trim()
    if (!css || css.length > 120 || css === 'transparent' || css === 'rgba(0, 0, 0, 0)' || css === 'none')
      return
    if (cache.has(css)) return cache.get(css)
    // Convert modern color functions and named colors to the same sRGB space.
    // Canvas ignores invalid values, so reset to transparent on every read.
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = 'transparent'
    ctx.fillStyle = css
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    const hex =
      a >= 230
        ? '#' +
          [r, g, b]
            .map((n) => n.toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase()
        : undefined
    cache.set(css, hex)
    return hex
  }
}
function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
}
function luminance(hex: string) {
  return rgb(hex)
    .map((n) => n / 255)
    .reduce(
      (s, c, i) =>
        s + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
      0,
    )
}
function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
function pixels(v: string, max: number, zero = false) {
  const x = v.trim()
  if (!/^\d*\.?\d+px$/.test(x)) return
  const n = Math.round(parseFloat(x))
  if (n <= max && n >= (zero ? 0 : 1)) return n
}

// Use a script-free, network-free frame to resolve the actual cascade,
// variables, viewport units and media queries at the original design size.
// Never insert a design in the app document or resolve its asset pointers.
function sample(board: Board, color: ReturnType<typeof colorReader>) {
  const source = document.implementation.createHTMLDocument('')
  source.documentElement.innerHTML = board.html
  source
    .querySelectorAll(
      'script,link,meta,base,iframe,embed,object,audio,video,template,foreignObject,noscript,animate,set',
    )
    .forEach((el) => el.remove())
  if (!source.body || (!source.body.children.length && !source.body.textContent?.trim())) return
  if (source.getElementsByTagName('*').length > 4000) return
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;left:-20000px;top:0;pointer-events:none;opacity:0;border:0'
  frame.width = String(Math.max(1, Math.min(board.w, 8192)))
  frame.height = String(Math.max(1, Math.min(board.h, 8192)))
  document.body.append(frame)
  try {
    const doc = frame.contentDocument!
    const meta = doc.createElement('meta')
    meta.httpEquiv = 'Content-Security-Policy'
    meta.content = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
    doc.head.append(meta)
    for (const el of source.querySelectorAll('*')) {
      for (const attr of el.getAttributeNames()) {
        if (
          !/^(?:id|class|style|role|width|height|type|hidden|fill|stroke|viewbox|data-[\w-]+)$/i.test(attr)
        )
          el.removeAttribute(attr)
      }
    }
    // Keep the frame still while sampling animated layouts. No media or font
    // downloads are necessary to resolve the style values themselves.
    const still = doc.createElement('style')
    still.textContent = '*{animation:none!important;transition:none!important}'
    doc.head.append(...source.head.querySelectorAll('style'), still)
    doc.documentElement.replaceChild(source.body, doc.body)
    const nodes = doc.body.querySelectorAll('*')
    const win = doc.defaultView!
    const body = win.getComputedStyle(doc.body)
    const root = win.getComputedStyle(doc.documentElement)
    const token = (key: string) => body.getPropertyValue('--' + key).trim()
    let background = color(body.backgroundColor) || color(root.backgroundColor)
    const headings = new Votes<string>(),
      copy = new Votes<string>(),
      ink = new Votes<string>(),
      headingInk = new Votes<string>()
    const actions = new Votes<string>(),
      other = new Votes<string>()
    const gaps = new Votes<number>(),
      padding = new Votes<number>(),
      corners = new Votes<number>()
    for (const el of [doc.body, ...Array.from(nodes).slice(0, 512)]) {
      if (
        el.localName === 'style' ||
        !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        continue
      const s = win.getComputedStyle(el)
      const fg = color(s.color),
        bg = color(s.backgroundColor)
      const action = el.matches('button,a,[role=button],[data-accent],.cta,.action')
      const heading = el.matches('h1,h2,h3,h4,h5,h6,[role=heading]')
      if (!background && bg && !action) background = bg
      if (action) actions.add(bg ?? fg)
      if (heading) headings.add(family(s.fontFamily))
      if (!action && Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())) {
        if (heading) headingInk.add(fg)
        else {
          ink.add(fg)
          copy.add(family(s.fontFamily))
        }
      }
      for (const c of [fg, bg, color(s.fill), color(s.stroke)]) {
        if (c && Math.max(...rgb(c)) - Math.min(...rgb(c)) > 34) other.add(c)
      }
      corners.add(pixels(s.borderTopLeftRadius, 64))
      gaps.add(pixels(s.rowGap, 48))
      gaps.add(pixels(s.columnGap, 48))
      for (const px of [s.paddingTop, s.paddingLeft, s.paddingBottom, s.paddingRight])
        padding.add(pixels(px, 48))
    }
    const foreground = ink.best() ?? headingInk.best() ?? color(body.color)
    const accent = [
      color(token('accent')),
      color(token('primary')),
      color(token('brand')),
      color(token('color-accent')),
      color(token('color-primary')),
      ...actions.ranked().map(([c]) => c),
      ...other.ranked().map(([c]) => c),
    ].find((c) => c && c !== background && c !== foreground)
    return {
      background,
      foreground,
      accent,
      font: copy.best() ?? family(body.fontFamily),
      heading: headings.best(),
      radius: pixels(token('radius'), 64, true) ?? pixels(token('radius-md'), 64, true) ?? corners.best(),
      spacing:
        pixels(token('space'), 48, true) ??
        pixels(token('spacing'), 48, true) ??
        gaps.best() ??
        padding.best(),
    }
  } finally {
    frame.remove()
  }
}

export function extractFolder(
  w: Workspace,
  base: Brand,
): { brand: Brand; summary: string; frames: number } {
  const votes = {
    background: new Votes<string>(),
    foreground: new Votes<string>(),
    accent: new Votes<string>(),
    font: new Votes<string>(),
    heading: new Votes<string>(),
    radius: new Votes<number>(),
    spacing: new Votes<number>(),
  }
  let frames = 0,
    budget = 16 * 1024 * 1024
  const designs = w.data.designs.filter((d) => d.kind !== 'video' && d.frames.length)
  if (!designs.length) return { brand: { ...base }, frames: 0, summary: '' }
  const color = colorReader()
  // Each frame has one vote per role. Sample across the folder before
  // returning to a second page so a large deck cannot starve the other designs.
  let considered = 0
  sampleFrames: for (let i = 0; designs.some((d) => d.frames.length > i); i++) {
    for (const d of designs) {
      const board = d.frames[i]
      if (!board) continue
      if (++considered > maxFrames * 3) break sampleFrames
      if (board.html.length > Math.min(budget, 3 * 1024 * 1024)) continue
      budget -= board.html.length
      const item = sample(board, color)
      if (!item) continue
      votes.background.add(item.background)
      votes.foreground.add(item.foreground)
      votes.accent.add(item.accent)
      votes.font.add(item.font)
      votes.heading.add(item.heading)
      votes.radius.add(item.radius)
      votes.spacing.add(item.spacing)
      if (++frames === maxFrames) break sampleFrames
    }
  }
  if (!frames) return { brand: { ...base }, frames: 0, summary: '' }
  const background = votes.background.best() ?? base.background
  const foreground =
    [...votes.foreground.ranked().map(([v]) => v), base.foreground].find(
      (v) => contrast(background, v) >= 4.5,
    ) ?? (luminance(background) > 0.179 ? '#000000' : '#FFFFFF')
  const accent =
    [...votes.accent.ranked().map(([v]) => v), base.accent].find(
      (v) => v !== background && v !== foreground,
    ) ?? foreground
  const font = votes.font.best() ?? base.font
  const brand: Brand = {
    ...base,
    background,
    foreground,
    accent,
    font,
    heading: votes.heading.best() ?? font,
    radius: votes.radius.best() ?? base.radius,
    spacing: votes.spacing.best() ?? base.spacing,
  }
  const evidence: Evidence = { frames }
  for (const role of roles) {
    const ranked = votes[role].ranked().slice(0, 6)
    if (ranked.length) evidence[role] = ranked
  }
  return { brand, frames, summary: JSON.stringify(evidence) }
}
