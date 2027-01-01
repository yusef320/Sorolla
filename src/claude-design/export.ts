import { artboardTable, writeAnnotations } from './canvas-index'
import { parse, photos } from '../html'
import type { Asset, Board, Design } from '../model'
import {
  componentNamer,
  componentPath,
  dc,
  identify,
  isComponent,
  parseSource,
  relative,
  setPreview,
  type DCSource,
} from './source'

// Builds the folder Claude Design reads: project/canvas.json, one .dc.html per
// artboard and the files they use. An artboard nobody touched keeps its bytes.

export type ExportFile = { path: string; text?: string; data?: string }
type Plain = Record<string, any>
const plainObject = (value: unknown): value is Plain =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const extension: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'font/woff2': 'woff2',
  'font/woff': 'woff',
  'font/ttf': 'ttf',
  'font/otf': 'otf',
}
const dataURL = /^data:([\w+/-]+)(?:;[\w=.-]+)*;base64,([\w+/=]*)$/

/** Frame markup as a Design Component. Used for designs made in Sorolla. */
export function toComponent(
  html: string,
  { w, h, path, title }: { w: number; h: number; path: string; title: string },
  screens: (string | undefined)[],
) {
  const doc = parse(html)
  const styles = [...doc.querySelectorAll('style')].map((style) => {
    const media = style.media ? ' media="' + dc.quote(style.media) + '"' : ''
    const mark = [...style.attributes]
      .filter((a) => a.name.startsWith('data-') && a.name !== 'data-s')
      .map((a) => ' ' + a.name + '="' + dc.quote(a.value) + '"')
      .join('')
    const text = (style.textContent ?? '').replace(/<\/style/gi, '<\\/style')
    style.remove()
    return '<style' + media + mark + '>' + text + '</style>'
  })
  for (const el of doc.body.querySelectorAll('[data-go]')) {
    const target = screens[Number(el.getAttribute('data-go')) - 1]
    const hash = el.getAttribute('data-go-hash')
    el.removeAttribute('data-go')
    el.removeAttribute('data-go-hash')
    if (!target) continue
    let link = el
    if (!/^(?:a|area)$/.test(el.localName)) {
      if (el.querySelector('a,button,input,select,textarea') || el.parentElement?.closest('a')) continue
      // Only an anchor can link artboards. Keep a button's look.
      link = doc.createElement('a')
      for (const a of el.attributes) link.setAttribute(a.name, a.value)
      link.removeAttribute('type')
      link.append(...el.childNodes)
      const base =
        el.localName === 'button'
          ? 'display: inline-block; box-sizing: border-box; text-align: center; '
          : 'color: inherit; '
      link.setAttribute('style', 'text-decoration: none; ' + base + (el.getAttribute('style') ?? ''))
      el.replaceWith(link)
    }
    link.setAttribute('href', relative(path, target) + (hash ? '#' + encodeURIComponent(hash) : ''))
  }
  const bodyStyle = doc.body.getAttribute('style')
  if (bodyStyle) styles.push('<style data-page="">html body{' + bodyStyle + '}</style>')
  for (const el of doc.querySelectorAll('[data-s]')) el.removeAttribute('data-s')
  for (const el of doc.querySelectorAll('[data-s-locked]')) {
    if (el.getAttribute('data-s-locked') === 'true') el.setAttribute('data-locked', '')
    el.removeAttribute('data-s-locked')
  }
  // Braces in copy are words. Only a template gives them meaning.
  const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    const at = node.data.indexOf('{{')
    if (at >= 0) node.splitText(at + 1).before(doc.createComment(''))
  }
  const attrs = ['class', 'id', 'dir']
    .filter((name) => doc.body.hasAttribute(name))
    .map((name) => ' ' + name + '="' + dc.quote(doc.body.getAttribute(name)!) + '"')
    .join('')
  const lang = doc.documentElement.lang || 'en'
  const props = JSON.stringify({ $preview: { width: w, height: h } })
  return `<!DOCTYPE html>
<html lang="${dc.quote(lang)}">
<head>
<meta charset="utf-8">
<title>${dc.escape(title)}</title>
<script src="./support.js"></script>
</head>
<body${attrs}>
<x-dc>
<helmet>
${styles.join('\n')}
</helmet>
${doc.body.innerHTML.trim()}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${props.replace(/'/g, '&#39;')}'>
class Component extends DCLogic {}
</script>
</body>
</html>
`
}

function readIndex(text?: string): Plain | undefined {
  if (!text) return
  try {
    const value = JSON.parse(text.replace(/^\ufeff/, ''))
    return plainObject(value) ? value : undefined
  } catch {
    return
  }
}

export async function exportProject(design: Design, assets: readonly Asset[]) {
  let start = performance.now()
  const project = design.claude
  const out = new Map<string, ExportFile>()
  const missing = new Set<string>()
  const byId = new Map(assets.map((a) => [a.id, a]))
  const owners = new Map<string, string>()
  for (const [path, file] of Object.entries(project?.files ?? {})) {
    if (file.asset) owners.set(file.asset, path)
    if (file.text !== undefined) out.set(path, { path, text: file.text })
    else if (file.data !== undefined) out.set(path, { path, data: file.data })
    else {
      const data = dataURL.exec(byId.get(file.asset!)?.data ?? '')?.[2]
      if (data) out.set(path, { path, data })
      else missing.add(path)
    }
  }

  // Name every artboard before writing any, so links can point both ways.
  const taken = [...out.keys(), ...design.frames.flatMap((f) => f.dc?.path ?? [])].filter(isComponent)
  const nameComponent = componentNamer(taken)
  const screens = design.frames.map((f, i) => f.dc?.path ?? nameComponent(f.name, !i && !taken.length))
  // Match the ZIP validator's case-insensitive path check, including imported files.
  const reserved = new Set([...out.keys(), ...screens].map((path) => path.toLowerCase()))
  const written = new Map<string, string>()
  function place(name: string, url: string) {
    const known = written.get(url)
    if (known) return known
    const parts = dataURL.exec(url)
    if (!parts) return ''
    const stem =
      name
        .replace(/\.\w{2,5}$/, '')
        .replace(/[^\w-]+/g, '-')
        .replace(/^[^A-Za-z0-9]+|-+$/g, '')
        .slice(0, 40) || 'image'
    const type = extension[parts[1].toLowerCase()] ?? 'bin'
    let path = 'assets/' + stem + '.' + type
    for (let n = 2; reserved.has(path.toLowerCase()); n++) path = 'assets/' + stem + '-' + n + '.' + type
    reserved.add(path.toLowerCase())
    out.set(path, { path, data: parts[2] })
    written.set(url, path)
    return path
  }
  function files(text: string, from: string) {
    return text
      .replace(/@(?:asset|media)\(([\w-]+)\)/g, (_, id: string) => {
        const owned = owners.get(id)
        if (owned && out.has(owned)) return relative(from, owned)
        const asset = byId.get(id)
        const path = place(asset?.name ?? id, asset?.data ?? (Object.hasOwn(photos, id) ? photos[id] : ''))
        if (!path) missing.add(asset?.name ?? id)
        return path && relative(from, path)
      })
      .replace(/data:(?:image|video|audio|font)\/[\w+.-]+;base64,[\w+/=]{512,}/g, (url) => {
        const path = place('image', url)
        return path ? relative(from, path) : url
      })
  }
  for (const [i, frame] of design.frames.entries()) {
    if (typeof scheduler !== 'undefined' && performance.now() - start >= 5) {
      await scheduler.yield()
      start = performance.now()
    }
    const path = screens[i]
    const from = frame.dc?.origin
    const resized = from && (from.w !== frame.w || from.h !== frame.h)
    const source =
      (resized ? setPreview(frame.dc!.source, frame.w, frame.h) : frame.dc?.source) ??
      toComponent(frame.html, { w: frame.w, h: frame.h, path, title: frame.name }, screens)
    out.set(path, { path, text: files(source, path) })
  }
  // An image added inside a shared component also needs its file.
  for (const [path, file] of [...out])
    if (file.text?.includes('@asset(') && isComponent(path))
      out.set(path, { path, text: files(file.text, path) })

  const index = canvasIndex(design, screens)
  const list = [...out.values(), { path: 'canvas.json', text: index }]
  return {
    files: list.map((file) => ({
      ...file,
      path: file.path.startsWith('../') ? file.path.slice(3) : 'project/' + file.path,
    })),
    missing: [...missing],
  }
}

function canvasIndex(design: Design, screens: string[]) {
  const text = design.claude?.index
  const original = readIndex(text)
  const index: Plain = original ?? {
    v: 3,
    createdOnFiles: { v: 1, at: new Date().toISOString() },
    title: design.name,
    launch: { view: 'canvas' },
    pages: [],
    boards: {},
    order: [],
    notes: {},
    designSystems: [],
  }
  let changed = !original
  const write = (target: Plain, key: string, value: unknown) => {
    if (JSON.stringify(target[key]) === JSON.stringify(value)) return
    target[key] = value
    changed = true
  }
  const importedName =
    design.claude?.importedName ??
    (typeof index.title === 'string' ? index.title.replace(/\s+/g, ' ').trim().slice(0, 100) : '')
  if (importedName && importedName !== design.name) write(index, 'title', design.name)
  if (design.canvasNotes)
    write(index, 'annotations', writeAnnotations(index.annotations, design.canvasNotes))
  const arrayBoards = index.boards == null ? artboardTable(index.artboards) : undefined
  const boards: Plain = arrayBoards ?? (plainObject(index.boards) ? index.boards : (index.boards = {}))
  const pages: Plain[] = Array.isArray(index.pages) ? index.pages.filter(plainObject) : []
  const live = new Set(screens)
  // A static HTML board gets a new .dc.html path when converted.
  for (const path of Object.keys(boards))
    if (!live.has(path)) {
      delete boards[path]
      changed = true
    }
  const origins = design.frames.filter((f) => f.dc?.origin)
  design.frames.forEach((frame, i) => {
    const path = screens[i]
    const origin = frame.dc?.origin
    const known = plainObject(boards[path])
    if (known && origin) {
      const record: Plain = boards[path]
      for (const key of ['x', 'y'] as const)
        if (frame[key] !== origin[key])
          write(record, key, Math.round((Number(record[key]) || 0) + frame[key] - origin[key]))
      for (const key of ['w', 'h'] as const) if (frame[key] !== origin[key]) write(record, key, frame[key])
      if (frame.name !== origin.name) write(record, 'title', title(frame.name, record.page))
      return
    }
    // A new artboard joins the page its nearest neighbor is on.
    const near = origins.toSorted((a, b) => Math.abs(a.y - frame.y) - Math.abs(b.y - frame.y))[0]
    const beside: Plain | undefined = near && boards[near.dc!.path]
    const shift = (key: 'x' | 'y') =>
      beside && near.dc!.origin ? (Number(beside[key]) || 0) - near.dc!.origin[key] : 0
    boards[path] = {
      x: Math.round(frame.x + shift('x')),
      y: Math.round(frame.y + shift('y')),
      w: frame.w,
      h: frame.h,
      title: title(frame.name, beside?.page),
      ...(beside?.page !== undefined && { page: beside.page }),
      ...(isInteractive(frame) && { is_interactive: true }),
    }
    changed = true
  })
  if (arrayBoards) {
    write(
      index,
      'artboards',
      screens.map((file) => ({ ...boards[file], file })),
    )
  } else {
    const order: unknown[] = Array.isArray(index.order) ? index.order : []
    const listed = order.filter((p) => typeof p === 'string' && live.has(p))
    const ordered = new Set(listed)
    const wanted = screens.filter((p, i) => ordered.has(p) || !original || !design.frames[i].dc?.origin)
    if (listed.join('\n') !== wanted.join('\n') || order.length !== listed.length) {
      index.order = wanted
      changed = true
    }
  }
  if (plainObject(index.launch) && index.launch.file && !live.has(index.launch.file)) {
    index.launch = { view: 'canvas' }
    changed = true
  }
  return changed ? JSON.stringify(index, null, 2) + '\n' : text!

  function title(name: string, page: unknown) {
    const label = pages.find((p) => p.id === page)?.name
    return label && name.startsWith(label + ' · ') ? name.slice(label.length + 3) : name
  }
}

export function isInteractive(frame: Pick<Board, 'dc'>) {
  return (
    !!frame.dc &&
    parseSource(frame.dc.source).elements.some((n) =>
      n.attrs.some((a) => /^on[A-Z]/.test(a.name) && a.value),
    )
  )
}

/** Give a Sorolla frame a component source, for logic and tweaks. */
export function adopt(design: Design, frame: Board): DCSource {
  const taken = new Set([
    ...design.frames.flatMap((f) => f.dc?.path ?? []),
    ...Object.keys(design.claude?.files ?? {}).filter(isComponent),
  ])
  const path = componentPath(frame.name, taken, !taken.size)
  const source = toComponent(
    frame.html,
    { w: frame.w, h: frame.h, path, title: frame.name },
    design.frames.map((f) => f.dc?.path),
  )
  return { path, ...identify(source) }
}
