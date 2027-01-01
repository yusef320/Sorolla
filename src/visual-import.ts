import DOMPurify from 'dompurify'
import { normalize, size, uid } from './html'
import type { Asset, Design } from './model'

export const isVisual = /\.(?:svg|png|jpe?g|gif|webp|avif)$/i
const MB = 1024 * 1024
const badImage = 'This image is unreadable or has the wrong extension. Export a fresh copy.'
const badSVG = 'Choose a valid SVG with visible shapes, text or embedded images.'
const removed = 'Some active or external SVG content was removed for offline use.'

function dataURL(source: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error(badImage))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(source)
  })
}

// Check the bytes, not the file picker MIME type. Keep the original encoding,
// including transparency, orientation, color profile and any animation frames.
function rasterType(header: string) {
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'png'
  if (header.startsWith('\xff\xd8\xff')) return 'jpeg'
  if (/^GIF8[79]a/.test(header)) return 'gif'
  if (header.startsWith('RIFF') && header.startsWith('WEBP', 8)) return 'webp'
  if (/^ftypavi[fs]/.test(header.slice(4))) return 'avif'
}

async function dimensions(data: string) {
  const img = new Image()
  await new Promise<void>((resolve, reject) => {
    img.onerror = () => reject(Error(badImage))
    img.onload = () => resolve()
    img.src = data
  })
  const { naturalWidth: width, naturalHeight: height } = img
  if (!width || !height) throw Error(badImage)
  if (width * height > 64_000_000) throw Error('Use an image with up to 64 megapixels.')
  await img.decode().catch(() => {
    throw Error(badImage)
  })
  return { width, height }
}

const units: Record<string, number> = {
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  pt: 96 / 72,
  pc: 16,
}
function length(value: string | null) {
  const match = value?.trim().match(/^([\d.]+)(px|in|cm|mm|pt|pc)?$/i)
  return match && +match[1] > 0 ? +match[1] * units[match[2]?.toLowerCase() || 'px'] : 0
}

function svgSize(root: SVGSVGElement) {
  const view = root
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  if (view && (view.length !== 4 || !view.every(Number.isFinite) || view[2] <= 0 || view[3] <= 0))
    throw Error(badSVG)
  const w = length(root.style.width || root.getAttribute('width'))
  const h = length(root.style.height || root.getAttribute('height'))
  const width = w || (view ? (h ? (h * view[2]) / view[3] : view[2]) : 300)
  const height = h || (view ? (w ? (w * view[3]) / view[2] : view[3]) : 150)
  if (!Number.isFinite(width + height) || width <= 0 || height <= 0) throw Error(badSVG)
  if (!view) root.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
  return { width, height }
}

// Only local fragment paint servers are meaningful offline. Check CSS in
// presentation attributes too, including XML-decoded and escaped URL forms.
function unsafe(value: string) {
  const rest = value.replace(/url\(\s*(['"]?)#[\w.:-]+\1\s*\)/gi, '')
  return /[\\@<>]|\/\*|(?:https?|file|javascript|data):|(?:url|src|image(?:-set)?|attr|var)\s*\(/i.test(
    rest,
  )
}

async function vector(file: File, warnings: Set<string>) {
  const source = await file.text()
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(source)) throw Error(badSVG)
  const xml = new DOMParser().parseFromString(
    source.replace(/<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/gi, ''),
    'image/svg+xml',
  )
  const svg = xml.documentElement
  if (svg.localName !== 'svg' || xml.querySelector('parsererror')) throw Error(badSVG)
  if (xml.querySelectorAll('*').length > 25000)
    throw Error('This SVG is too detailed to edit. Export fewer layers.')
  for (const unsafe of svg.querySelectorAll('script,foreignObject')) {
    unsafe.remove()
    warnings.add(removed)
  }
  const fragment = DOMPurify.sanitize(svg.outerHTML, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['use'],
    FORBID_TAGS: [
      'script',
      'foreignObject',
      'animate',
      'animateColor',
      'animateMotion',
      'animateTransform',
      'set',
      'feImage',
    ],
    FORBID_ATTR: ['xml:base', 'target', 'src', 'tabindex'],
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  })
  if (!fragment) throw Error(badSVG)
  const root = fragment.querySelector('svg')
  if (!root || fragment.childElementCount !== 1) throw Error(badSVG)
  // The SVG-only profile always removes its temporary HTML wrapper.
  if (
    DOMPurify.removed.some((entry) =>
      'element' in entry
        ? entry.element.nodeType === 1 && entry.element.nodeName !== 'BODY'
        : /^(on|href|xlink:href|src)/i.test(entry.attribute?.name || ''),
    )
  )
    warnings.add(removed)
  const images: { element: Element; data: string }[] = []
  for (const element of [root, ...root.querySelectorAll('*')]) {
    if (element.localName === 'style' && unsafe(element.textContent || '')) {
      element.remove()
      warnings.add(removed)
      continue
    }
    for (const { name, value } of [...element.attributes]) {
      if (name === 'xmlns' || name === 'xmlns:xlink') continue
      if (name === 'href' || name === 'xlink:href') {
        if (element.localName === 'image' && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(value))
          continue
        if (element.localName !== 'a' && /^#[\w.:-]+$/.test(value)) continue
      } else if (!unsafe(value)) continue
      element.removeAttribute(name)
      warnings.add(removed)
    }
    if (element.localName === 'image') {
      const data = (element.getAttribute('href') || element.getAttribute('xlink:href') || '').replace(
        /\s/g,
        '',
      )
      element.removeAttribute('xlink:href')
      const match = data.match(/^data:image\/(\w+);base64,([\w+/]+={0,2})$/)
      if (!match || match[1] !== rasterType(atob(match[2].slice(0, 24)))) {
        element.remove()
        warnings.add(removed)
        continue
      }
      element.setAttribute('href', data)
      images.push({ element, data })
    }
  }
  if (
    ![...root.querySelectorAll('path,circle,rect,line,polyline,polygon,ellipse,text,image,use')].some(
      (el) =>
        !el.closest('defs,symbol,clipPath,mask,pattern') &&
        (el.localName !== 'use' || el.hasAttribute('href') || el.hasAttribute('xlink:href')),
    )
  )
    throw Error(badSVG)
  const { width, height } = svgSize(root)
  for (const { data } of images) await dimensions(data)
  return { root, images, width, height }
}

export async function importVisual(
  file: File,
): Promise<{ design: Design; assets: Asset[]; warnings: string[] }> {
  if (!isVisual.test(file.name)) throw Error(badImage)
  const svg = /\.svg$/i.test(file.name)
  if (file.size > (svg ? 3 : 24) * MB)
    throw Error(svg ? 'Choose an SVG up to 3 MB.' : 'Choose an image up to 24 MB.')
  const name =
    file.name
      .replace(isVisual, '')
      .replace(/[\x00-\x1f]/g, '')
      .trim()
      .slice(0, 100) || 'Imported image'
  const assets: Asset[] = []
  const warnings = new Set<string>()
  const reference = (data: string, label = file.name) => {
    const id = uid()
    assets.push({ id, name: label, data })
    return '@asset(' + id + ')'
  }
  let width: number, height: number, layer: string
  if (svg) {
    const info = await vector(file, warnings)
    const { root, images } = info
    width = info.width
    height = info.height
    // The editor's HTML sanitizer omits <use> and filter primitives. Keep
    // these drawings as one sanitized SVG asset so the artwork stays intact.
    if (root.querySelector('use,filter')) {
      root.setAttribute('width', String(width))
      root.setAttribute('height', String(height))
      const serialized = new XMLSerializer().serializeToString(root)
      const data = await dataURL(new Blob([serialized], { type: 'image/svg+xml' }))
      layer = '<img src="' + reference(data) + '">'
      warnings.add('Kept SVG symbols and effects together as one image layer.')
    } else {
      for (const { element, data } of images) element.setAttribute('href', reference(data, name + ' image'))
      root.style.width = '100%'
      root.style.height = '100%'
      root.style.display = 'block'
      layer = root.outerHTML.replace(/@asset\(([-\w]+)\)/g, (value, id) =>
        assets.some((a) => a.id === id) ? value : '',
      )
    }
  } else {
    const type = rasterType(String.fromCharCode(...new Uint8Array(await file.slice(0, 16).arrayBuffer())))
    if (!type || type !== file.name.split('.').pop()!.toLowerCase().replace(/^jpg$/, 'jpeg'))
      throw Error(badImage)
    const data = await dataURL(new Blob([file], { type: 'image/' + type }))
    const info = await dimensions(data)
    width = info.width
    height = info.height
    layer = '<img src="' + reference(data) + '">'
  }
  const scale = Math.min(4096 / Math.max(width, height), Math.max(1, 100 / Math.min(width, height)))
  const w = size(width * scale)
  const h = size(height * scale)
  if (scale !== 1) warnings.add('The image was fitted to the supported frame size.')
  const html = normalize(
    '<html><head><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}body>img{display:block;width:100%;height:100%;object-fit:contain}</style></head><body>' +
      layer +
      '</body></html>',
  )
  const design: Design = {
    id: uid(),
    name,
    kind: 'free',
    heading: '',
    duration: 4,
    frames: [{ id: uid(), name, w, h, x: 0, y: 0, html, pins: [] }],
  }
  return { design, assets, warnings: [...warnings] }
}
