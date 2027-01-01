import { importVisual, isVisual } from './visual-import'
import { importFigma } from './figma-import'
import { artboardTable } from './claude-design/canvas-index'
import { looksLikeDeck } from './deck-detection'
import DOMPurify from 'dompurify'
import { clamp, normalize, parse, size, uid } from './html'
import type { Asset, Board, Design } from './model'
import { draw, isDesignComponent } from './claude-design/draw'
import {
  closure,
  dc,
  identify,
  isComponent,
  pageId,
  type DCSource,
  type ProjectFile,
} from './claude-design/source'

const MB = 1024 * 1024
const decoder = new TextDecoder()
const corrupt = 'This ZIP is damaged or incomplete. Export it again and try the new copy.'
const unsafe = 'The ZIP has an unsafe or duplicate file path. Try a fresh export.'
const noDesign =
  'No editable pages found. Export static HTML with its assets. Script-only apps need their original runtime.'
const isPage = /\.html?$/i
const isScript = /\.(?:m?js|ts|jsx|tsx)$/i
export type Files = Map<string, Uint8Array>
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})

export function archiveCrc(data: Uint8Array) {
  let crc = -1
  for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
  return ~crc >>> 0
}

function decode(path: string) {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

// Never extract to disk. Inspect the complete directory first, then bound the
// *actual* inflater output even if an entry lies about its uncompressed size.
export async function unzip(
  buffer: ArrayBuffer,
  {
    systemKit = false,
    everyFile = false,
    inert,
  }: { systemKit?: boolean; everyFile?: boolean; inert?: Files } = {},
) {
  const view = new DataView(buffer)
  const u32 = (n: number) => view.getUint32(n, true)
  const u16 = (n: number) => view.getUint16(n, true)
  const entries = new Map<
    string,
    { start: number; end: number; length: number; deflate: boolean; crc: number }
  >()
  let footer = buffer.byteLength - 22
  while (footer >= 0 && footer >= buffer.byteLength - 65557 && u32(footer) !== 0x06054b50) footer--
  if (
    footer < 0 ||
    footer < buffer.byteLength - 65557 ||
    footer + 22 + u16(footer + 20) !== buffer.byteLength
  )
    throw Error(corrupt)
  const count = u16(footer + 10)
  let pos = u32(footer + 16)
  const directory = pos
  const maxEntries = systemKit ? 4096 : 512
  const limit =
    'Choose a smaller bundle with up to ' + maxEntries + ' entries and 64 MB of uncompressed files.'
  if (count > maxEntries) throw Error(limit)
  if (u32(footer + 4) || count !== u16(footer + 8) || pos + u32(footer + 12) !== footer)
    throw Error(corrupt)
  let total = 0
  for (let i = 0; i < count; i++) {
    if (pos + 46 > footer || u32(pos) !== 0x02014b50) throw Error(corrupt)
    const length = u32(pos + 24),
      packed = u32(pos + 20),
      offset = u32(pos + 42),
      method = u16(pos + 10)
    if (u16(pos + 8) & 1 || (method !== 0 && method !== 8))
      throw Error('Use an unencrypted ZIP with standard compression.')
    if ((total += length) > 64 * MB) throw Error(limit)
    const nameSize = u16(pos + 28)
    if (!nameSize || nameSize > 768 || ((u32(pos + 38) >>> 16) & 0xf000) === 0xa000) throw Error(unsafe)
    const raw = decoder.decode(new Uint8Array(buffer, pos + 46, nameSize)).normalize()
    const path = raw.replace(/^(?:\.\/)+/, '')
    if (/^\/|[:\\\x00-\x1f\ufffd]|\/\/|(?:^|\/)\.{1,2}(?:\/|$)/.test(decode(path)) || entries.has(path))
      throw Error(unsafe)
    if (
      offset + 30 > directory ||
      u32(offset) !== 0x04034b50 ||
      u16(offset + 8) !== method ||
      u16(offset + 26) !== nameSize
    )
      throw Error(corrupt)
    const start = offset + 30 + nameSize + u16(offset + 28)
    if (
      start + packed > directory ||
      decoder.decode(new Uint8Array(buffer, offset + 30, nameSize)).normalize() !== raw
    )
      throw Error(corrupt)
    entries.set(path, { start, end: start + packed, length, deflate: method === 8, crc: u32(pos + 16) })
    pos += 46 + nameSize + u16(pos + 30) + u16(pos + 32)
  }
  if (pos !== footer) throw Error(corrupt)

  const files: Files = new Map()
  let previous = 0
  for (const [path, entry] of [...entries].sort((a, b) => a[1].start - b[1].start)) {
    if (entry.start < previous) throw Error(corrupt)
    previous = entry.end
    // Components are inert reference text in a system kit. Page imports still
    // discard every script and JSX/TSX entry, including ones referenced by HTML.
    if (!path || /\/$|(?:^|\/)__MACOSX\//i.test(path)) continue
    if (!everyFile && /(?:^|\/)\./.test(path)) continue
    const script = !everyFile && (/\.(?:m?js|ts)$/i.test(path) || (!systemKit && isScript.test(path)))
    // A Claude Design keeps its scripts as inert bytes for export. Nothing reads them.
    if (script && !inert) continue
    if (isPage.test(path) && entry.length > 3 * MB) throw Error('Each HTML file must be under 3 MB.')
    let data = new Uint8Array(buffer, entry.start, entry.end - entry.start)
    if (entry.deflate) {
      const reader = new Blob([data])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'))
        .getReader()
      data = new Uint8Array(entry.length)
      let n = 0
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          if (n + chunk.value.length > data.length) {
            await reader.cancel()
            throw Error(corrupt)
          }
          data.set(chunk.value, n)
          n += chunk.value.length
        }
      } catch {
        throw Error(corrupt)
      }
      if (n !== data.length) throw Error(corrupt)
    }
    if (data.length !== entry.length || archiveCrc(data) !== entry.crc) throw Error(corrupt)
    ;(script ? inert! : files).set(path, data)
  }
  return files
}

const leaf = (path: string) => path.split('/').pop()!
const stem = (path: string) => leaf(path).replace(/(?:\.dc)?\.(?:html?|zip)$/i, '')
const label = (value: unknown) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 100) : ''
const dimension = (value: unknown, fallback: number) => (Number(value) > 0 ? size(Number(value)) : fallback)

export function paths(files: Files) {
  const all = [...files.keys()]
  const common = all[0]?.split('/').slice(0, -1) ?? []
  while (common.length && !all.every((path) => path.startsWith(common.join('/') + '/'))) common.pop()
  const root = common.length ? common.join('/') + '/' : ''
  return (from: string, value: string) => {
    const target = decode(value.split(/[?#]/, 1)[0].trim()).normalize()
    if (!target || target.length > 1024 || /[:\\\x00-\x1f]|^\/\//.test(target)) return ''
    const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1)
    for (const part of target.split('/')) {
      if (!part || part === '.') continue
      if (part === '..') {
        if (!parts.pop()) return ''
      } else parts.push(part)
    }
    const local = parts.join('/')
    const absolute = root + target.replace(/^\//, '')
    const candidates = [local, absolute, absolute.replace(/(^|\/)_blob\//, '$1_blobs/')]
    for (const path of candidates) {
      if (files.has(path)) return path
      if (files.has(path + '/index.html')) return path + '/index.html'
      if (files.has(path + '.html')) return path + '.html'
      if (files.has(path + '.dc.html')) return path + '.dc.html'
    }
    return ''
  }
}

export function mediaType(data: Uint8Array) {
  const start = decoder.decode(data.subarray(0, 256)).trimStart()
  if (data[0] === 137 && start.slice(1, 4) === 'PNG') return 'image/png'
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return 'image/jpeg'
  if (start.startsWith('GIF8')) return 'image/gif'
  if (start.startsWith('RIFF') && start.slice(8, 12) === 'WEBP') return 'image/webp'
  if (start.slice(4, 12) === 'ftypavif') return 'image/avif'
  if (/^(?:<\?xml[^>]+>\s*)?<svg[\s>]/i.test(start)) return 'image/svg+xml'
  if (start.startsWith('wOF2')) return 'font/woff2'
  if (start.startsWith('wOFF')) return 'font/woff'
  if (start.startsWith('OTTO')) return 'font/otf'
  if (data[0] === 0 && data[1] === 1 && data[2] === 0 && data[3] === 0) return 'font/ttf'
}

export function embedded(bytes: Uint8Array, mime: string) {
  if (mime === 'image/svg+xml') {
    // Sanitize SVG resources as well as inline SVG. No active document in a data URL.
    const svg = DOMPurify.sanitize(decoder.decode(bytes), {
      USE_PROFILES: { svg: true },
      FORBID_TAGS: ['script', 'foreignObject', 'animate', 'animateMotion', 'animateTransform', 'set'],
    })
    bytes = new TextEncoder().encode(svg)
  }
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return 'data:' + mime + ';base64,' + btoa(binary)
}

type Source = {
  path: string
  title?: string
  page?: string
  x?: number
  y?: number
  w?: number
  h?: number
}
type Bundle = {
  sources: Source[]
  title: string
  slides?: boolean
  css?: string
  canvas?: boolean
  manifest?: string
}

function readManifest(files: Files, resolve: ReturnType<typeof paths>): Bundle {
  const all = [...files.keys()]
  const manifest =
    all.find((p) => /(?:^|\/)project\/(canvas|deck)\.json$/i.test(p)) ??
    all.find((p) => /(?:^|\/)(canvas|deck)\.json$/i.test(p))
  if (manifest && files.get(manifest)!.length < MB) {
    let record
    try {
      record = JSON.parse(decoder.decode(files.get(manifest)))
    } catch {
      throw Error('The design index is damaged. Try exporting the project again.')
    }
    const title = label(record?.title)
    const order: string[] = Array.isArray(record?.order)
      ? record.order.filter((s: unknown) => typeof s === 'string')
      : []
    if (/deck\.json$/i.test(manifest) && order.length > 48) throw Error(tooMany)
    if (/deck\.json$/i.test(manifest) && order.length) {
      const pair = typeof record.size === 'string' && record.size.match(/^(\d+):(\d+)$/)
      const ratio =
        pair && +pair[2] > 0
          ? +pair[1] / +pair[2]
          : record.size === 'a4'
            ? 210 / 297
            : record.size === 'letter'
              ? 8.5 / 11
              : 16 / 9
      const w = dimension(record.width ?? record.size?.w, size(Math.min(1920, 1920 * ratio)))
      const h = dimension(record.height ?? record.size?.h, size(w / ratio))
      const sources = order.map((id) => ({ path: resolve(manifest, 'slides/' + id + '.html'), w, h }))
      return { title, sources, slides: true, css: resolve(manifest, 'deck.css') }
    }
    const boards = record?.boards ?? artboardTable(record?.artboards)
    if (boards && typeof boards === 'object') {
      const pages = new Map<string, string>()
      if (Array.isArray(record.pages))
        for (const page of record.pages) pages.set(label(page?.id), label(page?.name))
      const root = manifest.slice(0, manifest.lastIndexOf('/') + 1)
      // Every artboard file shows on a canvas, listed or not.
      const loose = all
        .filter((p) => p.startsWith(root) && isComponent(p) && !/^ds\//.test(p.slice(root.length)))
        .map((p) => p.slice(root.length))
      const names = new Set([...order, ...Object.keys(boards), ...loose])
      if (names.size > 120) throw Error('Import up to 120 artboards at a time.')
      const sources = [...names].map((name) => {
        const board = Object.hasOwn(boards, name) ? boards[name] : null
        const page = pages.get(label(board?.page)) ?? ''
        const title = [page, label(board?.title) || stem(name)].filter(Boolean).join(' · ')
        return {
          path: resolve(manifest, name),
          title,
          page,
          x: board?.x,
          y: board?.y,
          w: board?.w,
          h: board?.h,
        }
      })
      return { title, sources, canvas: true, manifest }
    }
  }
  const rank = (name: string) =>
    /^main\.dc\.html$/i.test(leaf(name)) ? 0 : /^index\.html?$/i.test(leaf(name)) ? 1 : 2
  const sources = all
    .filter((p) => isPage.test(p) && !/(?:^|\/)(vendor|node_modules|__MACOSX|ds)\//i.test(p))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, undefined, { numeric: true }))
    .map((path) => ({ path }))
  return { sources, title: '' }
}

const dynamic = 'Imported a static copy. Scripts and dynamic bindings are disabled.'
const missing = 'Some assets are missing or remote. Include them in the ZIP for offline use.'
const webFonts =
  'Web fonts need a network, so this shows the closest installed font. The link is kept for Claude.'
const tooMany = 'Import up to 48 screens at a time.'
const tooDense = 'This design is too large to edit. Export fewer screens or simplify the page.'
const stageSelector = 'deck-stage,x-import[component-from-global-scope="deck-stage"]'
const slideReset =
  'html,body{margin:0;width:100%;height:100%;overflow:hidden}*,*:before,*:after{box-sizing:border-box} .sorolla-stage, [data-deck-active]{position:relative;width:100%;height:100%} [data-deck-active]>aside:last-child{display:none}'

// Read declarative defaults from Design Components. Never evaluate DCLogic,
// project scripts, expressions, templates or custom element constructors.
function unpackComponent(doc: Document, warnings: Set<string>) {
  const script = doc.querySelector('script[data-dc-script]')
  const raw = script?.getAttribute('data-props')
  let props
  try {
    props = raw && JSON.parse(raw)
  } catch {
    warnings.add(dynamic)
  }
  if (doc.querySelector('script,sc-if,sc-for,dc-import,x-embed,video,iframe')) warnings.add(dynamic)
  for (const el of doc.querySelectorAll('script,iframe,noscript,template,object,embed,base,meta'))
    el.remove()
  for (const helmet of doc.querySelectorAll('helmet')) {
    for (const el of helmet.querySelectorAll('style,link,title')) doc.head.append(el)
    helmet.remove()
  }
  for (const root of doc.querySelectorAll('x-dc')) {
    while (root.firstChild) root.before(root.firstChild)
    root.remove()
  }
  if (props) {
    let remaining = 2 * MB
    const replace = (text: string) =>
      text.replace(/\{\{\s*([\w$.-]+)\s*\}\}/g, (match, key: string) => {
        if (!Object.hasOwn(props, key)) return match
        const value = props[key]?.default
        if (!['string', 'number', 'boolean'].includes(typeof value)) return match
        if ((remaining -= String(value).length) < 0) throw Error(tooDense)
        return String(value)
      })
    for (const el of doc.querySelectorAll('*')) {
      for (const attr of el.attributes) if (attr.value.includes('{{')) attr.value = replace(attr.value)
      for (const node of el.childNodes)
        if (node.nodeType === Node.TEXT_NODE && node.textContent?.includes('{{'))
          node.textContent = replace(node.textContent)
    }
  }
  for (const slot of doc.querySelectorAll('image-slot[src]')) {
    const img = doc.createElement('img')
    img.src = slot.getAttribute('src')!
    img.alt = slot.getAttribute('alt') || ''
    img.setAttribute('style', slot.getAttribute('style') || 'width:100%;height:100%;object-fit:cover')
    slot.replaceWith(img)
  }
  return props?.$preview
}

export function resourceLoader(
  files: Files,
  resolve: ReturnType<typeof paths>,
  warnings: Set<string>,
  /** Assets a design already owns, by file path, and tokens it may use. */
  assets = new Map<string, Asset>(),
  allowed?: (id: string) => boolean,
) {
  let remaining = 16 * MB
  let sheets = 0
  function resource(from: string, value: string) {
    if (/^#|^data:(?:image\/(?:png|jpe?g|gif|webp|avif)|font\/(?:ttf|otf|woff2?));base64,/i.test(value))
      return value
    const token = /^@asset\(([\w-]+)\)$/.exec(value)
    if (token && allowed?.(token[1])) return value
    const path = resolve(from, value)
    const bytes = files.get(path)
    const existing = assets.get(path)
    if (existing) return '@asset(' + existing.id + ')'
    const mime = bytes && mediaType(bytes)
    if (!bytes || !mime) {
      warnings.add(missing)
      return ''
    }
    const asset = {
      id: (mime.startsWith('font/') ? 'font-' : '') + uid(),
      name: leaf(path),
      data: embedded(bytes, mime),
    }
    assets.set(path, asset)
    return '@asset(' + asset.id + ')'
  }

  function sheet(path: string, ancestors: string[] = []): string {
    const data = files.get(path)
    if (!data || !/\.css$/i.test(path) || ancestors.includes(path)) {
      warnings.add(missing)
      return ''
    }
    if (ancestors.length > 8 || ++sheets > 256 || data.length > 2 * MB) throw Error(tooDense)
    return css(decoder.decode(data), path, [...ancestors, path])
  }
  function css(source: string, path: string, ancestors: string[] = []): string {
    if ((remaining -= source.length) < 0) throw Error(tooDense)
    // Each imported sheet gets its own base path. Use a single replacement
    // pass so an embedded child's URLs are never rebased on its parent.
    const unquote = (text: string) => text.trim().replace(/^(['"])([\s\S]*)\1$/, '$2')
    return source
      .replace(/@import\s[^;{}]{1,2048};|url\((?:\s*(?:"[^"]*"|'[^']*')\s*|[^'"()]*)\)/gi, (token) => {
        if (token[0] === '@') {
          const parts = /^(?:url\(([^)]*)\)|("[^"]*"|'[^']*'))(.*)$/is.exec(token.slice(7, -1).trim())
          if (!parts) {
            warnings.add(missing)
            return ''
          }
          const child = sheet(resolve(path, unquote(parts[1] ?? parts[2])), ancestors)
          return parts[3].trim() ? '@media ' + parts[3] + '{' + child + '}' : child
        }
        const url = resource(path, unquote(token.slice(4, -1)))
        return 'url("' + url.replaceAll('"', '%22') + '")'
      })
      .replace(/<\/style/gi, '\\3c /style')
  }
  function embed(doc: Document, path: string, shared?: string) {
    for (const style of doc.querySelectorAll('style'))
      style.textContent = css(style.textContent ?? '', path)
    for (const el of doc.querySelectorAll('[style]'))
      el.setAttribute('style', css(el.getAttribute('style')!, path))
    for (const link of doc.querySelectorAll('link')) {
      if (!link.relList.contains('stylesheet')) {
        link.remove()
        continue
      }
      if (/^(?:https:)?\/\/fonts\.googleapis\.com\//i.test(link.getAttribute('href') ?? '')) {
        warnings.add(webFonts)
        link.remove()
        continue
      }
      const style = doc.createElement('style')
      style.media = link.media
      style.textContent = sheet(resolve(path, link.getAttribute('href') || ''))
      link.replaceWith(style)
    }
    if (shared) {
      const style = doc.createElement('style')
      style.textContent = sheet(shared)
      doc.head.prepend(style)
    }
    for (const el of doc.querySelectorAll('img,image,input[type="image"]')) {
      const attr = el.tagName === 'image' ? (el.hasAttribute('href') ? 'href' : 'xlink:href') : 'src'
      const original =
        el.getAttribute(attr) || el.getAttribute('data-src') || el.getAttribute('srcset')?.split(/[ ,]/)[0]
      if (!original) continue
      const value = resource(path, original)
      if (value) el.setAttribute(attr, value)
      else {
        el.removeAttribute(attr)
        // Keep useful alt text as a selectable label instead of a broken icon.
        if (el.localName === 'img' && el.getAttribute('alt')) {
          const span = doc.createElement('span')
          for (const key of ['class', 'style', 'id', 'data-s'])
            if (el.hasAttribute(key)) span.setAttribute(key, el.getAttribute(key)!)
          span.textContent = el.getAttribute('alt')
          el.replaceWith(span)
        }
      }
      el.removeAttribute('loading')
    }
    for (const el of doc.querySelectorAll('a[href],area[href]')) {
      const href = el.getAttribute('href')!
      if (!href.startsWith('#')) {
        const target = resolve(path, href)
        el.removeAttribute('href')
        if (target && isPage.test(target)) {
          el.setAttribute('data-import-path', target)
          const hash = href.split('#')[1]
          if (hash) el.setAttribute('data-go-hash', decode(hash))
        }
      }
    }
  }
  return { assets, embed, sheet }
}

type Screen = Source & { html: string; slide: boolean; dc?: DCSource }

function splitPages(doc: Document, source: Source, slide: boolean, push: (item: Screen) => void) {
  const original = doc.querySelector(stageSelector)
  const sections = original
    ? [...original.querySelectorAll(':scope > section')]
    : [
        ...doc.querySelectorAll(
          'body > section.slide,body > section[data-label],.slides > section,.deck > section.slide',
        ),
      ]
  if (!original && sections.length < 2 && !slide) {
    push({
      ...source,
      title: source.title || label(doc.title) || stem(source.path),
      html: doc.documentElement.outerHTML,
      slide: false,
    })
    return
  }
  if (sections.length > 48) throw Error(tooMany)
  const reset = doc.createElement('style')
  reset.textContent = slideReset
  doc.head.prepend(reset)
  const w = dimension(original?.getAttribute('width'), source.w || 1920)
  const h = dimension(original?.getAttribute('height'), source.h || 1080)
  let stage: Element = doc.body
  if (original) {
    stage = doc.createElement('div')
    stage.className = 'sorolla-stage'
    original.replaceWith(stage)
    for (const style of doc.querySelectorAll('style'))
      style.textContent = style.textContent?.replace(/\bdeck-stage\b/g, '.sorolla-stage') || ''
  } else if (sections.length) {
    stage = sections[0].parentElement!
    sections.forEach((section) => section.remove())
  }
  if (!sections.length && slide) {
    const main = doc.querySelector('section')
    if (main) sections.push(main)
  }
  if (!sections.length) {
    if (!original) push({ ...source, w, h, slide: true, html: doc.documentElement.outerHTML })
    return
  }
  sections.forEach((section, i) => {
    section.removeAttribute('hidden')
    section.removeAttribute('aria-hidden')
    section.setAttribute('data-deck-active', '')
    section.classList.add('active')
    if ((section as HTMLElement).style.display === 'none')
      (section as HTMLElement).style.removeProperty('display')
    stage.append(section)
    const title =
      label(section.getAttribute('data-label')) ||
      label(section.querySelector('h1,h2')?.textContent) ||
      source.title ||
      (slide ? stem(source.path) : 'Slide ' + (i + 1))
    push({ ...source, title, w, h, slide: true, html: doc.documentElement.outerHTML })
    section.remove()
  })
}

function hasContent(doc: Document, scripted: boolean) {
  const body = doc.body.cloneNode(true) as HTMLElement
  for (const el of body.querySelectorAll(
    'style,script,noscript,template,title,meta,link,iframe,canvas,head,[hidden]',
  ))
    el.remove()
  if (
    !scripted &&
    (body.querySelector('[style]') || (doc.querySelector('style') && body.childElementCount))
  )
    return true
  const text = body.textContent?.replace(/\{\{[^{}]*\}\}/g, '').trim()
  if (
    text &&
    !/^(?:loading|please wait|loading (?:app|page|design|deck|presentation)|enable javascript)[\s.…!]*$/i.test(
      text,
    )
  )
    return true
  return !!body.querySelector(
    'img[src],svg path,svg circle,svg image,svg rect,input,textarea,select,button,[style*="background"][style*="@asset("]',
  )
}

/** The still that the canvas, thumbnails and static exports share. */
export function stillHTML(doc: Document) {
  for (const el of doc.querySelectorAll('[data-locked]'))
    if (el.getAttribute('data-locked') !== 'false') el.setAttribute('data-s-locked', 'true')
  doc.body.setAttribute('data-s', pageId)
  return normalize(doc.documentElement.outerHTML)
}
export function linkScreens(doc: Document, find: (path: string) => number, anchors?: Map<string, number>) {
  let linked = false
  for (const link of doc.querySelectorAll('a[data-import-path],area[data-import-path],a[href^="#"]')) {
    const path = link.getAttribute('data-import-path')
    const hash = decode(link.getAttribute('href')?.slice(1) || '')
    link.removeAttribute('data-import-path')
    const target = path ? find(path) : !hash || doc.getElementById(hash) ? -1 : (anchors?.get(hash) ?? -1)
    if (target < 0) continue
    linked = true
    link.setAttribute('data-go', String(target + 1))
    link.setAttribute('href', '#')
  }
  return linked
}

// Paths in a Claude Design are relative to the folder that holds canvas.json.
function readComponents(files: Files, bundle: Bundle) {
  const exact = new TextDecoder('utf-8', { ignoreBOM: true })
  const found = [...files.keys()].filter((path) => isComponent(path))
  let root = bundle.manifest?.slice(0, bundle.manifest.lastIndexOf('/') + 1) ?? ''
  if (!bundle.manifest && found.length && !bundle.slides) {
    const parts = found[0].split('/').slice(0, -1)
    while (parts.length && !found.every((path) => path.startsWith(parts.join('/') + '/'))) parts.pop()
    root = parts.length ? parts.join('/') + '/' : ''
  }
  const frames: { dc: DCSource }[] = []
  const library: Record<string, ProjectFile> = {}
  const shown = new Set(bundle.sources.map((s) => s.path))
  if (!bundle.slides)
    for (const path of found) {
      if (!path.startsWith(root)) continue
      const source = exact.decode(files.get(path))
      if (!isDesignComponent(path, source)) continue
      if (dc.parse(source).elements.length > 25000) throw Error(tooDense)
      const name = path.slice(root.length)
      if (shown.has(path)) frames.push({ dc: { path: name, ...identify(source) } })
      else library[name] = { text: source }
    }
  return { root, frames: frames as (Board & { dc: DCSource })[], claude: { files: library } }
}
function base64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(binary)
}
// Keep every other file of the project, so an export has all it started with.
function projectFiles(
  files: Files,
  inert: Files,
  { root, claude }: ReturnType<typeof readComponents>,
  assets: Map<string, Asset>,
  screens: Screen[],
  manifest?: string,
) {
  const out = { ...claude.files }
  // Static .dc.html pages also become frames. A second copy in the library
  // would be discovered as another artboard when the ZIP is reopened.
  const shown = new Set(screens.map((screen) => screen.path).filter(isComponent))
  for (const [path, bytes] of [...files, ...inert]) {
    if (shown.has(path) || path === manifest) continue
    // Files next to project/, such as a readme, go back where they were.
    const above = root.replace(/[^/]+\/$/, '')
    if (!path.startsWith(root) && !(manifest && path.startsWith(above))) continue
    const name = path.startsWith(root) ? path.slice(root.length) : '../' + path.slice(above.length)
    if (Object.hasOwn(out, name)) continue
    const asset = assets.get(path)?.id
    const mime = mediaType(bytes)
    if (asset && mime !== 'image/svg+xml') out[name] = { asset }
    else {
      const text = /\.(?:css|json|md|txt|svg|html?|m?js|jsx|tsx?)$/i.test(name)
        ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
        : undefined
      const exact = text !== undefined && !text.includes('\ufffd')
      out[name] = { ...(asset && { asset }), ...(exact ? { text } : { data: base64(bytes) }) }
    }
  }
  return out
}

/** A single file, or every file of a dropped folder by relative path. */
export type ImportSource = File | { name: string; files: Files }

export async function importDesign(
  file: ImportSource,
): Promise<{ design: Design; assets: Asset[]; warnings: string[] }> {
  let files: Files
  // Scripts of a Claude Design project. Carried to its export, never run or read.
  const inert: Files = new Map()
  if (!(file instanceof File)) {
    files = new Map()
    let total = 0
    for (const [path, data] of file.files) {
      if (/(?:^|\/)(?:\.|__MACOSX\/|node_modules\/)/.test(path)) continue
      if ((total += data.length) > 64 * MB || files.size + inert.size >= 512)
        throw Error('Choose a smaller folder with up to 512 files and 64 MB.')
      if (isPage.test(path) && data.length > 3 * MB) throw Error('Each HTML file must be under 3 MB.')
      ;(isScript.test(path) ? inert : files).set(path.normalize(), data)
    }
  } else {
    if (isVisual.test(file.name)) return importVisual(file)
    if (/\.(?:fig|json)$/i.test(file.name)) return importFigma(file, unzip)
    const zip = /\.(?:zip|design)$/i.test(file.name)
    if (!zip && !isPage.test(file.name))
      throw Error('Choose a Figma file, SVG, image, HTML file, ZIP or .design bundle.')
    if (file.size > (zip ? 32 : 3) * MB)
      throw Error(zip ? 'Choose a ZIP under 32 MB.' : 'Choose an HTML file under 3 MB.')
    const bytes = await file.arrayBuffer()
    const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength))
    const isZipBytes =
      head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04
    const treatAsZip = zip && (isZipBytes || /\.zip$/i.test(file.name))
    try {
      files = treatAsZip ? await unzip(bytes, { inert }) : new Map([[file.name, new Uint8Array(bytes)]])
    } catch (error) {
      if (error instanceof RangeError || error instanceof TypeError) throw Error(corrupt)
      throw error
    }
  }
  const warnings = new Set<string>()
  const resolve = paths(files)
  const { assets, embed } = resourceLoader(files, resolve, warnings)
  const bundle = readManifest(files, resolve)
  const screens: Screen[] = []
  const anchors = new Map<string, number>()
  let remaining = 16 * MB
  let elements = 75000
  if (!bundle.canvas && bundle.sources.length > 48) throw Error(tooMany)
  const components = readComponents(files, bundle)
  for (const source of bundle.sources) {
    if (!source.path || !isPage.test(source.path))
      throw Error('The design index references missing HTML. Re-export the complete project.')
    const component = components.frames.find((f) => components.root + f.dc.path === source.path)?.dc
    if (component) {
      const preview = dc.parse(component.source).props.$preview
      source.w = dimension(source.w ?? preview?.width, 1440)
      source.h = dimension(source.h ?? preview?.height, 900)
      const still = await draw({
        entry: component.path,
        files: closure(components, component.path),
        width: source.w,
        height: source.h,
      })
      const name = source.title || stem(source.path)
      if (still.failed) warnings.add(name + ': ' + still.failed)
      else if (still.issues.length) warnings.add(name + ': ' + still.issues[0].message)
      const doc = parse(still.html.replace(/@asset\([\w-]+\)/g, ''))
      embed(doc, source.path)
      const html = stillHTML(doc)
      if ((remaining -= html.length) < 0) throw Error(tooDense)
      if ((elements -= doc.querySelectorAll('*').length) < 0) throw Error(tooDense)
      screens.push({
        ...source,
        title: source.title || label(doc.title) || stem(source.path),
        html,
        slide: false,
        dc: component,
      })
      continue
    }
    const html = decoder.decode(files.get(source.path)).replace(/@asset\([\w-]+\)/g, '')
    const doc = parse(html)
    if (doc.querySelectorAll('*').length > 25000) throw Error(tooDense)
    const scripted = !!doc.querySelector('script,iframe,canvas,sc-if,dc-import')
    // Read the bounded dimensions before unpackComponent removes metadata.
    const savedSize = doc.head
      .querySelector<HTMLMetaElement>('meta[name="sorolla-size"]')
      ?.content.match(/^(\d{1,4})x(\d{1,4})$/)
    const preview = unpackComponent(doc, warnings)
    const presentation =
      bundle.slides || !!doc.querySelector(stageSelector + ', .slides > section, body > section.slide')
    const defaultW = presentation ? 1920 : 1440,
      defaultH = presentation ? 1080 : 900
    source.w = dimension(source.w ?? preview?.width ?? savedSize?.[1], defaultW)
    source.h = dimension(source.h ?? preview?.height ?? savedSize?.[2], defaultH)
    embed(doc, source.path, bundle.css)
    splitPages(doc, source, !!bundle.slides, (item) => {
      if (screens.length >= 48) throw Error(tooMany)
      if ((remaining -= item.html.length) < 0) throw Error(tooDense)
      const clean = normalize(item.html)
      const safe = parse(clean)
      if ((elements -= safe.querySelectorAll('*').length) < 0) throw Error(tooDense)
      if (!hasContent(safe, scripted)) {
        if (item.slide || bundle.canvas) throw Error(noDesign)
        warnings.add('Skipped pages that need scripts to show any content.')
        return
      }
      if (item.slide) {
        anchors.set('slide-' + (screens.length + 1), screens.length)
        for (const el of safe.querySelectorAll('[id]')) {
          if (!anchors.has(el.id)) anchors.set(el.id, screens.length)
          if (el.matches('section')) anchors.set('slide-~' + el.id, screens.length)
        }
      }
      screens.push({ ...item, html: clean })
    })
  }
  // An app's own shell page has nothing to add once its artboards are here.
  if (screens.some((s) => s.dc)) warnings.delete('Skipped pages that need scripts to show any content.')
  if (screens.length && screens.every((s) => s.dc)) warnings.delete(dynamic)
  if (!screens.length) throw Error(noDesign)
  const title = bundle.title || stem(file.name) || 'Imported design'
  const slides = screens.every((s) => s.slide) || looksLikeDeck(title, screens)
  let linked = false
  let cursor = 0
  let bottom = 0
  const offsets = new Map<string, number>()
  const lengths = new Map([...assets.values()].map((a) => [a.id, a.data.length]))
  const frames: Board[] = screens.map((screen, index) => {
    const doc = parse(screen.html)
    if (linkScreens(doc, (path) => screens.findIndex((s) => s.path === path), anchors)) linked = true
    const html = doc.documentElement.outerHTML
    let size = 0
    for (const [, id] of html.matchAll(/@asset\(([\w-]+)\)/g)) size += lengths.get(id) ?? 0
    if (size > 40 * MB)
      throw Error('Embedded images and fonts exceed 40 MB on one page. Reduce their size and export again.')
    const w = screen.w!,
      h = screen.h!
    const page = screen.page || ''
    if (!offsets.has(page)) offsets.set(page, bottom)
    const x = slides ? 0 : Number.isFinite(screen.x) ? clamp(screen.x!, -50000, 50000) : cursor
    const y = slides
      ? 0
      : (offsets.get(page) ?? 0) + (Number.isFinite(screen.y) ? clamp(screen.y!, -50000, 50000) : 0)
    cursor = Math.max(cursor, x + w + 80)
    bottom = Math.max(bottom, y + h + 120)
    const name = screen.title || 'Screen ' + (index + 1)
    return {
      id: uid(),
      name,
      html,
      w,
      h,
      x,
      y,
      pins: [],
      ...(screen.dc && { dc: { ...screen.dc, origin: { x, y, w, h, name } } }),
    }
  })
  const design: Design = {
    id: uid(),
    name: title,
    kind: slides
      ? 'slides'
      : linked && screens.length > 1
        ? 'prototype'
        : bundle.canvas
          ? 'free'
          : 'website',
    frames,
    duration: 4,
    heading: '',
    ...((components.frames.length || bundle.manifest) && {
      claude: {
        importedName: title,
        index:
          bundle.manifest &&
          new TextDecoder('utf-8', { ignoreBOM: true }).decode(files.get(bundle.manifest)),
        files: projectFiles(files, inert, components, assets, screens, bundle.manifest),
      },
    }),
  }
  return { design, assets: [...assets.values()], warnings: [...warnings] }
}
