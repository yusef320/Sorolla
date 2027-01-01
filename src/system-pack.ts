import { archiveCrc, unzip } from './archive'
import type { Brand } from './model'
import { type KitItem, validateKit } from './system-kit'
import {
  brandFrom,
  dataUrl,
  filesOf,
  indexPath,
  isText,
  maxStored,
  mimeOf,
  newIndex,
  readIndex,
  rename,
  type SystemFiles,
} from './system-files'
import { familyKeys, type Tokens } from './system-tokens'

const MB = 1024 * 1024
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const manifest = 'sorolla-system.json'
const format = 'sorolla-system'
const leaf = (path: string) => path.split('/').pop()!
const stem = (path: string) => leaf(path).replace(/(?:\.dc)?\.[^.]*$/, '')
const family = /^[\p{L}\p{N} ._-]{1,100}$/u
const hex = /^#[a-f\d]{6}$/i
const invalid = 'This design system has an invalid Sorolla file. Try a fresh export.'
const fileLimit = 'Use files under 1 MB, SVGs under 256 KB and up to 8 MB of references.'
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

function checkedBrand(source: unknown): Brand {
  if (!isRecord(source)) throw Error(invalid)
  const { name, background, foreground, accent, font, heading, radius, spacing, follow, kit } = source
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 128 ||
    /[<>\p{Cc}]/u.test(name) ||
    typeof background !== 'string' ||
    !hex.test(background) ||
    typeof foreground !== 'string' ||
    !hex.test(foreground) ||
    typeof accent !== 'string' ||
    !hex.test(accent) ||
    typeof font !== 'string' ||
    !font.trim() ||
    !family.test(font) ||
    typeof heading !== 'string' ||
    !heading.trim() ||
    !family.test(heading) ||
    typeof radius !== 'number' ||
    !Number.isInteger(radius) ||
    radius < 0 ||
    radius > 64 ||
    typeof spacing !== 'number' ||
    !Number.isInteger(spacing) ||
    spacing < 0 ||
    spacing > 48 ||
    typeof follow !== 'boolean'
  )
    throw Error(invalid)
  const brand: Brand = { name, background, foreground, accent, font, heading, radius, spacing, follow }
  if (kit !== undefined) brand.kit = validateKit(kit as NonNullable<Brand['kit']>)
  return brand
}

function json(content: string): unknown {
  try {
    return JSON.parse(content)
  } catch {
    throw Error('A token or system JSON file is malformed. Check its syntax and try again.')
  }
}

function category(path: string): KitItem['kind'] | undefined {
  // Ignore runtime code, transcripts, manifests and private app metadata. Never
  // recursively unpack archives or resolve links to resources outside this ZIP.
  if (
    /(?:^|\/)(?:node_modules|__MACOSX|vendor|\.\w+|chats?|messages?|history|transcripts?|secrets?|credentials?|private|\.git)(?:[.\/-]|$)/i.test(
      path,
    )
  )
    return
  if (/\.svg$/i.test(path)) return 'icon'
  if (/\.(?:html?|jsx|tsx|vue|svelte)$/i.test(path)) return 'component'
  if (/\.css$/i.test(path) && /(?:^|\/)components?\//i.test(path)) return 'component'
  if (/\.(?:css|scss|less|tokens)$/i.test(path)) return 'token'
  if (
    /\.json$/i.test(path) &&
    (/(?:^|\/)tokens?\//i.test(path) ||
      /(?:^|[._-])(?:tokens?|colors?|spacing|theme|dimensions?|typography|radii|palette|fonts?|styles?|primitives?|variables?|brand|design-system)(?:[._-]|$)/i.test(
        leaf(path),
      ))
  )
    return 'token'
  if (/\.(?:mdx?|txt)$/i.test(path)) return 'doc'
}

// The published layout: an index with a marker, or a tokens.json in its list
// shape. A name-to-value map in the W3C format stays with the generic reader.
function isTokens(text: string) {
  try {
    const value = JSON.parse(text) as Tokens
    return isRecord(value) && (familyKeys(value).length > 0 || Array.isArray(value.type?.groups))
  } catch {
    return false
  }
}
const isIndex = (text: string) => {
  const value = readIndex({ [indexPath]: text })
  return value.layout === 'files' || isRecord(value.createdOnFiles) || isRecord(value.convertedFrom)
}
function base64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(binary)
}
export const dataUri = (path: string, bytes: Uint8Array) =>
  'data:' + mimeOf(path) + ';base64,' + base64(bytes)
// Keep the BOM and every byte of a text file. Binary files become data URIs.
const exact = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function claudeSystem(source: Map<string, Uint8Array>, fallbackName: string): Brand | undefined {
  const text = (path: string) => {
    const bytes = source.get(path)
    try {
      return bytes && bytes.length < 4 * MB ? exact.decode(bytes) : ''
    } catch {
      return ''
    }
  }
  // Prefer the shallowest match. The archive may also carry the type's demo.
  const depth = (path: string) => path.split('/').length
  const paths = [...source.keys()]
    .filter((p) => !/(?:^|\/)artifact-type\//.test(p))
    .sort((a, b) => depth(a) - depth(b))
  const start =
    paths.find((p) => leaf(p) === indexPath && isIndex(text(p) ?? '')) ??
    paths.find((p) => leaf(p) === 'tokens.json' && isTokens(text(p) ?? ''))
  if (!start) return
  const root = start.slice(0, -leaf(start).length)
  const outer = root.replace(/project\/$/, '')
  const files: SystemFiles = {}
  let total = 0
  for (const [path, bytes] of source) {
    const blob = path.startsWith(outer) && /^_blobs?\//.test(path.slice(outer.length))
    const key = blob ? path.slice(outer.length) : path.startsWith(root) ? path.slice(root.length) : ''
    if (!key || leaf(key) === '.DS_Store' || (!blob && !root && /^(?:index\.html|SKILL\.md)$/.test(key)))
      continue
    let value: string
    if (isText(key)) {
      try {
        value = exact.decode(bytes)
      } catch {
        throw Error('The file ' + key + ' is not readable text. Save it as UTF-8 and try again.')
      }
    } else value = dataUri(key, bytes)
    if ((total += value.length) > maxStored)
      throw Error('Keep the design system under 14 MB. Remove large images, videos or fonts and try again.')
    files[key] = value
  }
  // Uploads carry no extension. Use the type their index record gives.
  const groups = readIndex(files).assetGroups
  for (const group of isRecord(groups) ? Object.values(groups) : [])
    for (const entry of isRecord(group) && isRecord(group.files) ? Object.values(group.files) : []) {
      if (!isRecord(entry) || typeof entry.blob !== 'string' || typeof entry.type !== 'string') continue
      for (const key of ['_blob/' + entry.blob, '_blobs/' + entry.blob])
        if (files[key] && /^[\w.+-]+\/[\w.+-]+$/.test(entry.type))
          files[key] = files[key].replace(/^data:[^;]*/, 'data:' + entry.type)
    }
  const title = readIndex(files).title
  const tokens = files['tokens.json'] && json(files['tokens.json'])
  const name =
    [title, isRecord(tokens) && tokens.name, fallbackName]
      .map((v) =>
        typeof v === 'string'
          ? v
              .replace(/[<>\p{Cc}]/gu, '')
              .trim()
              .slice(0, 64)
          : '',
      )
      .find(Boolean) ?? 'Imported system'
  const index = files[indexPath] ? files : { [indexPath]: newIndex(name), ...files }
  const kit = validateKit({ items: [], files: index })
  return brandFrom(kit.files!, name, true)
}

// Parse a small subset of common token conventions for editable defaults.
// Keep the original token sources in the kit even for unknown types, modes,
// aliases and units. Do not mount CSS or evaluate template expressions.
function scalar(value: unknown): string {
  if (typeof value === 'number' || typeof value === 'string') return String(value)
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : ''
  if (!isRecord(value)) return ''
  if (typeof value.hex === 'string') return value.hex
  if (
    value.colorSpace === 'srgb' &&
    Array.isArray(value.components) &&
    value.components.length === 3 &&
    value.components.every((v) => typeof v === 'number' && v >= 0 && v <= 1)
  )
    return (
      '#' +
      value.components
        .map((v) =>
          Math.round(v * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    )
  if (typeof value.value === 'number' && typeof value.unit === 'string')
    return String(value.value) + value.unit
  return ''
}

function styles(items: KitItem[], initialName: string): Brand {
  const values = new Map<string, string>()
  const normalizeKey = (name: string) =>
    name
      .replace(/([a-z])([A-Z])/g, '$1-$2')
      .toLowerCase()
      .replace(/^--/, '')
  let title = ''
  let nodes = 0
  function add(name: string, value: string) {
    const key = normalizeKey(name)
    if (key && key.length <= 300 && value && value.length <= 512 && values.size < 30000 && !values.has(key))
      values.set(key, value.trim())
  }
  function visit(value: unknown, key = '', depth = 0) {
    if (++nodes > 60000 || depth > 24 || key.length > 300) return
    if (isRecord(value)) {
      if (!key && typeof value.name === 'string') title ||= value.name
      const token = value.$value ?? value.value
      if (token !== undefined) {
        const name = typeof value.name === 'string' ? value.name : key
        const direct = scalar(value.unit ? value : token)
        if (direct) add(name, direct)
        else visit(token, name, depth + 1)
      } else {
        for (const [k, child] of Object.entries(value)) {
          if (nodes >= 60000) break
          if (!k.startsWith('$')) visit(child, key ? key + '.' + k : k, depth + 1)
        }
      }
    } else if (Array.isArray(value) && typeof value[0] !== 'string') {
      for (const child of value) {
        if (nodes >= 60000) break
        visit(child, key, depth + 1)
      }
    } else add(key, scalar(value))
  }
  for (const item of items) {
    if (item.kind !== 'token') continue
    const text = item.content
    if (/\.json$/i.test(item.path) || (/\.tokens$/i.test(item.path) && /^\s*[{[]/.test(text)))
      visit(json(text))
    else
      for (const match of text.matchAll(/--([\w-]{1,160})\s*:\s*([^;}\n]{1,512})/g)) add(match[1], match[2])
  }
  for (const item of items) {
    if (
      item.kind !== 'doc' ||
      (items.length > 1 && !/^(?:DESIGN|SKILL|README)\.md$/i.test(leaf(item.path)))
    )
      continue
    title ||= item.content.match(/^(?:# |name:[ \t]*)([^\r\n]{1,128})$/im)?.[1]?.trim() ?? ''
    for (const line of item.content.split('\n', 2000)) {
      const match = line
        .slice(0, 512)
        .replace(/[*`|]/g, ' ')
        .trim()
        .match(/^-?([\w .-]{1,72})[:=]\s*(.{1,256})/)
      if (match) add(match[1].trim(), match[2])
    }
  }
  const defaults: Brand = {
    name:
      (title || initialName)
        .replace(/[<>\p{Cc}]/gu, '')
        .trim()
        .slice(0, 64) || 'Imported system',
    background: '#F6F7F9',
    foreground: '#191D25',
    accent: '#235BF4',
    font: 'Helvetica Neue',
    heading: 'Helvetica Neue',
    radius: 8,
    spacing: 8,
    follow: true,
  }
  const chosen = new Map<string, number>()
  const palette: string[] = []
  function set(
    key: 'background' | 'foreground' | 'accent' | 'font' | 'heading' | 'radius' | 'spacing',
    value: string | number,
    score: number,
  ) {
    if (score <= (chosen.get(key) ?? 0)) return
    Object.assign(defaults, { [key]: value })
    chosen.set(key, score)
  }
  for (const [key, raw] of values) {
    let v = raw
    for (let i = 0; i < 8; i++) {
      const ref = /^(?:\{([^{}]+)\}|var\(\s*--([\w-]+)(?:,[^)]*)?\))$/i.exec(v)
      if (!ref) break
      v = values.get(normalizeKey((ref[1] || ref[2]).trim())) ?? ''
    }
    const label = key.replace(/[^\p{L}\p{N}]+/gu, ' ')
    const color = v.match(/#([a-f\d]{6}|[a-f\d]{3})\b/i)?.[1]
    if (color) {
      const c = '#' + (color.length === 3 ? color.replace(/./g, '$&$&') : color).toUpperCase()
      const primary = /\b(?:default|base|500)\b/.test(label) ? 1 : 0
      if (/\b(?:background|bg|canvas|surface)\b/.test(label))
        set('background', c, (/background|\bbg\b/.test(label) ? 5 : 3) + primary)
      else if (/\b(?:foreground|fg|text|ink|content)\b/.test(label))
        set('foreground', c, (/foreground|\bfg\b/.test(label) ? 5 : 3) + primary)
      else if (/\b(?:accent|primary|brand|action|highlight)\b/.test(label))
        set('accent', c, (/accent|primary/.test(label) ? 5 : 3) + primary)
      else palette.push(c)
      continue
    }
    const dimension = /^(\d+(?:\.\d+)?)\s*(px|rem)?$/i.exec(v)
    if (dimension) {
      const n = Math.round(Number(dimension[1]) * (dimension[2]?.toLowerCase() === 'rem' ? 16 : 1))
      const weight = /\b(?:default|base|md|medium|unit)\b/.test(label) ? 2 : 1
      if (/radius|radii|corner/.test(label) && n <= 64) set('radius', n, weight)
      if (/spacing|space|gap/.test(label) && n <= 48) set('spacing', n, weight)
      continue
    }
    const face = v
      .split(',')[0]
      .replace(/^["']|["']$/g, '')
      .trim()
    if (face && family.test(face) && !/weight|size|height|tracking/.test(label)) {
      if (/heading|headline|title|display/.test(label)) set('heading', face, 2)
      else if (/font|body|family|typeface/.test(label)) set('font', face, /body/.test(label) ? 2 : 1)
    }
  }
  if (!chosen.has('heading')) defaults.heading = defaults.font
  if (!chosen.has('accent'))
    defaults.accent =
      palette.find((c) => c !== defaults.foreground && c !== defaults.background) ?? defaults.accent
  return defaults
}

// A dropped or chosen folder has the same shape as an unpacked archive.
export async function importSystemFolder(entries: { path: string; file: File }[]): Promise<Brand> {
  if (entries.length > 4096 || entries.reduce((n, { file }) => n + file.size, 0) > 64 * MB)
    throw Error('Choose a design system folder with up to 4,096 files and 64 MB.')
  const files = new Map<string, Uint8Array>()
  for (const { path, file } of entries)
    if (!/(?:^|\/)(?:\.git|node_modules)\//.test(path))
      files.set(path.normalize(), new Uint8Array(await file.arrayBuffer()))
  const brand = claudeSystem(files, entries[0]?.path.split('/')[0] ?? '')
  if (!brand)
    throw Error('This folder has no Claude design system. Look for a folder with a tokens.json file.')
  return brand
}

export async function importSystemFile(file: File): Promise<Brand> {
  const zip = /\.zip$/i.test(file.name)
  if (file.size > 32 * MB) throw Error('Choose a design system under 32 MB.')
  if (!zip && !/\.(?:json|css|md|svg)$/i.test(file.name))
    throw Error('Choose a ZIP, JSON, CSS, Markdown or SVG file.')
  const input = await file.arrayBuffer()
  try {
    const files = zip
      ? await unzip(input, { systemKit: true, everyFile: true })
      : new Map([[file.name, new Uint8Array(input)]])
    const names = [...files.keys()]
    if (new Set(names.map((s) => s.toLowerCase())).size !== files.size)
      throw Error('Remove duplicate file names from the ZIP and try again.')
    const native = names.filter((p) => leaf(p).toLowerCase() === manifest)
    if (native.length > 1) throw Error('Choose a ZIP with only one Sorolla design system.')
    if (native.length || (!zip && /\.json$/i.test(file.name))) {
      const data = files.get(native[0] ?? file.name)!
      if (data.length > 24 * MB) throw Error(fileLimit)
      const source = json(decoder.decode(data))
      if (isRecord(source) && source.format === format) {
        if (source.version !== 1) throw Error('Update Sorolla to open this design system version.')
        return checkedBrand(source.brand)
      }
      if (native.length) throw Error(invalid)
      if (
        isRecord(source) &&
        typeof source.follow === 'boolean' &&
        'foreground' in source &&
        'background' in source
      )
        return checkedBrand(source)
      // A one-file copy of a system carries the same table under content.files.
      const table = isRecord(source) && isRecord(source.content) ? source.content.files : undefined
      const parts = isRecord(table)
        ? new Map(
            Object.entries(table).flatMap(([path, value]): [string, Uint8Array][] => {
              if (typeof value !== 'string' || /^(?:blob|file):/.test(value)) return []
              if (isText(path)) return [[path, encoder.encode(value)]]
              const body = /^data:[^,]*;base64,([A-Za-z0-9+/=]+)$/.exec(value)?.[1]
              return body ? [[path, Uint8Array.from(atob(body), (c) => c.charCodeAt(0))]] : []
            }),
          )
        : new Map([['tokens.json', data]])
      const title = isRecord(source) && typeof source.title === 'string' ? source.title : stem(file.name)
      const single = zip ? undefined : claudeSystem(parts, title)
      if (single) return single
    }
    const system = native.length ? undefined : claudeSystem(files, stem(file.name))
    if (system) return system
    // Only a published system keeps scripts, as inert text. Elsewhere they are
    // application code and private files, never part of a design system.
    for (const path of names) if (/(?:^|\/)\.|\.(?:m?js|ts)$/i.test(path)) files.delete(path)
    const items: KitItem[] = []
    let total = 0
    for (const [path, data] of files) {
      const kind = !zip && /\.json$/i.test(path) ? 'token' : category(path)
      if (!kind || !data.length) continue
      if (data.length > (kind === 'icon' ? MB / 4 : MB) || (total += data.length) > 8 * MB)
        throw Error(fileLimit)
      const content = decoder.decode(data)
      if (content.trim()) items.push({ kind, path, name: stem(path).slice(0, 128), content })
    }
    if (!items.length)
      throw Error('No supported tokens, documentation, components or SVG icons were found.')
    const kit = validateKit({ items })
    return { ...styles(kit.items, stem(file.name)), kit }
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError)
      throw Error('Choose a valid ZIP or a UTF-8 text file.')
    throw error
  }
}

// STORE keeps export synchronous and dependency-free. The reader also supports
// DEFLATE, so handoffs can be repackaged with Finder or other common ZIP tools.
function store(files: Map<string, Uint8Array>) {
  const records = [...files].map(([path, bytes]) => ({ name: encoder.encode(path), bytes }))
  const size = records.reduce((n, r) => n + 76 + 2 * r.name.length + r.bytes.length, 22)
  if (size > 32 * MB) throw Error('Reduce the amount of reference material to export this system.')
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  let pos = 0
  function u16(n: number) {
    view.setUint16(pos, n, true)
    pos += 2
  }
  function u32(n: number) {
    view.setUint32(pos, n, true)
    pos += 4
  }
  function put(bytes: Uint8Array) {
    out.set(bytes, pos)
    pos += bytes.length
  }
  const headers = records.map(({ name, bytes }) => {
    const offset = pos
    u32(0x04034b50)
    u16(20)
    u16(0x0800) // UTF-8
    u16(0)
    u16(0)
    u16(33) // 1980-01-01
    u32(archiveCrc(bytes))
    u32(bytes.length)
    u32(bytes.length)
    u16(name.length)
    u16(0)
    put(name)
    put(bytes)
    return { offset, name }
  })
  const directory = pos
  for (const { offset, name } of headers) {
    u32(0x02014b50)
    u16(20)
    put(out.subarray(offset + 4, offset + 30))
    u16(0)
    u16(0)
    u16(0)
    u32(0)
    u32(offset)
    put(name)
  }
  const length = pos - directory
  u32(0x06054b50)
  u16(0)
  u16(0)
  u16(files.size)
  u16(files.size)
  u32(length)
  u32(directory)
  u16(0)
  return out
}

// Export the published layout, so the same ZIP opens in Sorolla and Claude.
// Unedited files leave with the exact bytes they arrived with.
export function exportSystemZip(brand: Brand): Uint8Array {
  const { kit, ...styles } = checkedBrand(brand)
  const system = rename(filesOf(kit ? { ...styles, kit } : styles), styles.name)
  const files = new Map<string, Uint8Array>()
  if (!system['README.md'])
    files.set(
      'project/README.md',
      encoder.encode('The design system for ' + styles.name + '. Use its tokens by name.\n'),
    )
  for (const [path, value] of Object.entries(system)) {
    const target = /^_blobs?\//.test(path) ? path : 'project/' + path
    if (isText(path)) files.set(target, encoder.encode(value))
    else {
      const data = dataUrl(system, path) ?? ''
      files.set(
        target,
        Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0)),
      )
    }
  }
  return store(files)
}
