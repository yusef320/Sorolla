import { expandSolids } from './motion-geometry'
import forma from '../assets/forma.jpg'
import DOMPurify from 'dompurify'
import florence from '../assets/florence.jpg'
import ridge from '../assets/ridge.jpg'
import lake from '../assets/lake.jpg'
import coast from '../assets/coast.jpg'
import type { Asset, Board } from './model'
export const photos: Record<string, string> = { forma, florence, ridge, lake, coast }
export const uid = () => crypto.randomUUID().slice(0, 12)
export function parse(html: string) {
  return new DOMParser().parseFromString(html, 'text/html')
}
// All selection tools inspect the same source. Keep a small LRU of recently
// inspected pages independent of undo history. Mutating operations must use parse().
const INSPECT_CACHE_LIMIT = 16
const inspectedCache = new Map<string, Document>()
const inspectedDocs = new WeakSet<Document>()
export function inspectHTML(html: string) {
  const existing = inspectedCache.get(html)
  if (existing) {
    inspectedCache.delete(html)
    inspectedCache.set(html, existing)
    return existing
  }
  const doc = parse(html)
  if (inspectedCache.size >= INSPECT_CACHE_LIMIT) {
    const oldest = inspectedCache.keys().next().value
    if (oldest !== undefined) inspectedCache.delete(oldest)
  }
  inspectedCache.set(html, doc)
  inspectedDocs.add(doc)
  return doc
}

// The editor's sandboxed frames have no scripts. Their layer identities
// stay fixed until srcdoc navigation, even while inline styles are dragged.
const layerIndexes = new WeakMap<Document, Map<string, HTMLElement>>()
const fixedLayers = new WeakSet<Document>()
export function registerStaticLayers(doc: Document) {
  fixedLayers.add(doc)
}
function indexLayers(doc: Document) {
  const layers = new Map<string, HTMLElement>()
  for (const el of doc.querySelectorAll<HTMLElement>('[data-s]')) {
    const id = el.getAttribute('data-s')!
    if (!layers.has(id)) layers.set(id, el)
  }
  layerIndexes.set(doc, layers)
}
const mediaSource = /^@asset\(([\w-]{1,128})\)$/
const mediaFields = new Set([
  'src',
  'class',
  'style',
  'id',
  'data-s',
  'data-s-effect',
  'data-s-locked',
  'data-s-group',
  'aria-label',
  'width',
  'height',
])
function sanitizedDocument(input: string) {
  const html = DOMPurify.sanitize(input, {
    WHOLE_DOCUMENT: true,
    USE_PROFILES: { html: true, svg: true },
    FORBID_TAGS: [
      'script',
      'iframe',
      'object',
      'embed',
      'link',
      'meta',
      'base',
      'foreignObject',
      'template',
      'animate',
      'animateMotion',
      'animateTransform',
      'set',
      'source',
      'track',
      'portal',
      'noscript',
    ],
    FORBID_ATTR: [
      'srcdoc',
      'action',
      'formaction',
      'ping',
      'target',
      'download',
      'autofocus',
      'is',
      'contenteditable',
      'srcset',
      'nonce',
    ],
  })
  const doc = parse(html)
  // Only a workspace reference can become playable. Ignore arbitrary imports,
  // alternate sources, autoplay, fallback markup and remote playback settings.
  for (const media of doc.querySelectorAll('audio,video')) {
    if (
      media.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
      !mediaSource.test(media.getAttribute('src') ?? '')
    ) {
      media.remove()
      continue
    }
    media.replaceChildren()
    for (const name of media.getAttributeNames()) if (!mediaFields.has(name)) media.removeAttribute(name)
    media.setAttribute('controls', '')
    media.setAttribute('preload', 'metadata')
    media.setAttribute('controlslist', 'noremoteplayback')
    media.setAttribute('disableremoteplayback', '')
    if (media.localName === 'video') {
      media.setAttribute('playsinline', '')
      media.setAttribute('disablepictureinpicture', '')
    }
  }
  const ids = new Set<string>()
  for (const el of doc.querySelectorAll('body, body *')) {
    const id = el.getAttribute('data-s') || ''
    if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id) || ids.has(id)) el.setAttribute('data-s', uid())
    ids.add(el.getAttribute('data-s')!)
    for (const key of ['href', 'xlink:href', 'src', 'poster']) {
      const attr = el.getAttribute(key)
      if (attr && !/^(#|data:image\/(png|jpeg|jpg|webp|gif);base64,|@asset\([\w-]+\)$)/i.test(attr))
        el.removeAttribute(key)
    }
  }
  return doc
}
// Track HTML already sanitized by normalize() in this session so renderHTML()
// doesn't re-run DOMPurify twice after every internal editor mutation.
const NORMALIZED_CACHE_LIMIT = 256
const normalizedCache = new Set<string>()
function rememberNormalized(html: string) {
  if (normalizedCache.has(html)) return
  if (normalizedCache.size >= NORMALIZED_CACHE_LIMIT) {
    const first = normalizedCache.values().next().value
    if (first !== undefined) normalizedCache.delete(first)
  }
  normalizedCache.add(html)
}
export function normalize(input: string) {
  const out = sanitizedDocument(input).documentElement.outerHTML
  rememberNormalized(out)
  return out
}
// The parent document owns the iframe. Its sandbox never grants script execution.
const policy = `<meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; frame-src 'none'"><meta name="viewport" content="width=device-width,initial-scale=1">`
const picture =
  /^data:(?:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml)|font\/(?:woff2?|otf|ttf));base64,[A-Za-z0-9+/]+={0,2}$/
const video = /^data:video\/(?:mp4|webm);base64,[A-Za-z0-9+/]+={0,2}$/
const audio = /^data:audio\/(?:mpeg|mp4);base64,[A-Za-z0-9+/]+={0,2}$/
const assetMapCache = new WeakMap<Asset[], Map<string, string>>()
function assetSources(assets: Asset[]) {
  let map = assetMapCache.get(assets)
  if (!map) {
    map = new Map(assets.map((a) => [a.id, a.data]))
    assetMapCache.set(assets, map)
  }
  return map
}
export function renderHTML(b: Board, assets: Asset[], editor = true) {
  const doc = normalizedCache.has(b.html) ? parse(b.html) : sanitizedDocument(b.html)
  if (b.html.includes('data-sorolla-solid')) expandSolids(doc)
  const sources = assetSources(assets)
  let omitted = false
  let remaining = 40 * 1024 * 1024
  function embed(id: string, allowed: RegExp) {
    if (omitted) return ''
    const data = sources.get(id) ?? (Object.hasOwn(photos, id) ? photos[id] : '')
    if (!allowed.test(data)) return ''
    if (data.length > remaining) {
      omitted = true
      return ''
    }
    remaining -= data.length
    return data
  }
  // A media asset may only expand in the src of a matching media element.
  // Keep the bytes out of labels, CSS, links, visible text and handoff facts.
  for (const media of doc.querySelectorAll('audio,video')) {
    const id = mediaSource.exec(media.getAttribute('src')!)![1]
    const data = embed(id, media.localName === 'video' ? video : audio)
    if (data) media.setAttribute('src', data)
    else media.remove()
  }
  const html = doc.documentElement.outerHTML.replace(/@asset\(([\w-]+)\)/g, (_, id) => embed(id, picture))
  if (omitted) {
    const message = 'Embedded assets in this frame exceed 40 MB. Use smaller images or clips.'
    if (!editor) throw Error(message)
    return '<!DOCTYPE html><head>' + policy + '</head><body>' + message + '</body>'
  }
  const fixed = editor ? '<style>html{scrollbar-width:none}*{caret-color:transparent}</style>' : ''
  return '<!DOCTYPE html>' + html.replace(/<head[^>]*>/i, (x) => x + policy + fixed)
}
export function getElement(d: Document, id: string) {
  if ((inspectedDocs.has(d) || fixedLayers.has(d)) && !layerIndexes.has(d)) indexLayers(d)
  const index = layerIndexes.get(d)
  if (index) return index.get(id) ?? null
  return d.querySelector<HTMLElement>('[data-s="' + CSS.escape(id) + '"]')
}
export function modify(b: Board, id: string, fn: (el: HTMLElement) => void) {
  const d = parse(b.html),
    el = getElement(d, id)
  if (!el) throw Error('The selected element changed. Select it again.')
  fn(el)
  b.html = normalize(d.documentElement.outerHTML)
}
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const size = (n: number) => clamp(Math.round(Number(n) || 0), 100, 4096)
export const textOnly = (e: Element) =>
  !e.matches('audio,video') && Array.from(e.children).every((x) => x.tagName === 'BR')
export function setText(el: HTMLElement, value: string) {
  if (el.tagName === 'INPUT') {
    el.setAttribute('value', value)
    return
  }
  if (!textOnly(el)) throw Error('Select an individual text layer, or edit the HTML.')
  el.replaceChildren()
  value.split('\n').forEach((line, i) => {
    if (i) el.append(el.ownerDocument.createElement('br'))
    el.append(line)
  })
}
