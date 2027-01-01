import type { Brand } from './model'
import type { KitItem, SystemKit } from './system-kit'
import {
  compile,
  contrast,
  familyKeys,
  isColor,
  isLength,
  pixels,
  rgb,
  styleGroups,
  toHex,
  tokensIn,
  type Tokens,
} from './system-tokens'

// A system is the file table of a Claude Design System: every path below its
// project/ folder, with text as text and binary files as data URIs. Files are
// kept exactly as imported until someone edits them.
export type SystemFiles = Record<string, string>

export const indexPath = 'design-system.json'
export const coverPath = 'components/Cover/preview.html'
export const cssPath = 'components/bundle.css'
const textFile =
  /\.(mdx?|markdown|txt|json|m?js|cjs|jsx|tsx?|css|scss|less|tokens|html?|svg|xml|csv|ya?ml|toml|vue|svelte)$/i
export const isText = (path: string) => textFile.test(path)
export const maxStored = 14 * 1024 * 1024

export const record = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

export function safePath(path: string) {
  return (
    path.length <= 260 &&
    !/[\\:*?"<>|\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(path) &&
    path
      .split('/')
      .every((part) => part && part.trim() === part && part !== '.' && part !== '..' && !/~\d$/.test(part))
  )
}

// Rebuild the table explicitly before it is saved. Order is preserved.
export function validateFiles(input: unknown): SystemFiles {
  if (!record(input)) throw Error('This design system has no valid file list.')
  const entries = Object.entries(input)
  if (entries.length > 4080) throw Error('A design system can hold up to 4,080 files.')
  const seen = new Set<string>()
  const files: SystemFiles = {}
  let total = 0
  for (const [path, value] of entries) {
    const key = path.toLowerCase()
    if (typeof value !== 'string' || !safePath(path) || key === '__proto__')
      throw Error('This design system has an unsupported file path: ' + path.slice(0, 80))
    if (seen.has(key)) throw Error('Two files share the path ' + path + '.')
    seen.add(key)
    if (!isText(path) && !/^data:[\w.+/-]*;base64,[A-Za-z0-9+/]*={0,2}$/.test(value))
      throw Error('The file ' + path + ' could not be read.')
    if ((total += value.length) > maxStored)
      throw Error('Keep the design system under 14 MB. Remove large images, videos or fonts and try again.')
    files[path] = value
  }
  return files
}

const parsed = new Map<string, Tokens>()
// Unedited files stay byte for byte. This object is only for reading.
export function readTokens(files: SystemFiles): Tokens {
  const text = files['tokens.json']
  if (!text) return {}
  let value = parsed.get(text)
  if (!value) {
    try {
      const json = JSON.parse(text)
      value = record(json) ? (json as Tokens) : {}
    } catch {
      value = {}
    }
    if (parsed.size > 40) parsed.clear()
    parsed.set(text, value)
  }
  return value
}
const compiled = new WeakMap<Tokens, Map<SystemFiles, ReturnType<typeof compile>>>()
export function compiledTokens(files: SystemFiles) {
  const tokens = readTokens(files)
  let cache = compiled.get(tokens)
  if (!cache) compiled.set(tokens, (cache = new Map()))
  let result = cache.get(files)
  if (!result) {
    // Fonts are the only other input. Drop older snapshots of the same tokens.
    cache.clear()
    cache.set(files, (result = compile(tokens, (file) => files[file])))
  }
  return result
}

export function writeTokens(files: SystemFiles, tokens: Tokens): SystemFiles {
  const next: SystemFiles = { ...files, 'tokens.json': JSON.stringify(tokens, null, 2) + '\n' }
  // The published page writes these two copies on save. Other work reads them,
  // so keep an existing generated copy in step. Never create one.
  const sheet = files['tokens.css']
  const line = sheet?.split('\n', 1)[0] ?? ''
  if (/generated from tokens\.json \*\/\s*$/.test(line)) {
    const fontUrl = (file: string) => (files[file] ? `"./${file.replace(/^\.?\//, '')}"` : undefined)
    next['tokens.css'] = line + '\n' + compile(tokens, fontUrl).css + '\n'
  }
  const card = files['api/tokens.md']
  const mark = card?.split('\n', 1)[0] ?? ''
  if (/^<!-- @generated\b.*-->\s*$/.test(mark)) next['api/tokens.md'] = mark + '\n' + tokenCard(tokens)
  return next
}
function tokenCard(tokens: Tokens) {
  const { themes, colors } = compile(tokens)
  const cell = (v: unknown) =>
    String(v ?? '')
      .replace(/\|/g, '\\|')
      .replace(/\s+/g, ' ')
  const out = ['# Tokens', '']
  if (colors.length)
    out.push(
      '## Colors',
      '',
      '| Token | ' + themes.map((t) => t.name).join(' | ') + ' | Use |',
      '| --- |' + themes.map(() => ' --- |').join('') + ' --- |',
      ...colors.map(
        (c) =>
          '| `' +
          c.name +
          '` | ' +
          themes.map((t) => cell(c.values[t.id])).join(' | ') +
          ' | ' +
          cell(c.usage) +
          ' |',
      ),
      '',
    )
  for (const key of familyKeys(tokens).filter((k) => k !== 'color'))
    out.push(
      '## ' + key,
      '',
      '| Token | Value | Use |',
      '| --- | --- | --- |',
      ...tokensIn(tokens, key).map(
        (t) =>
          '| `' +
          t.name +
          '` | ' +
          cell(record(t.value) ? JSON.stringify(t.value) : t.value) +
          ' | ' +
          cell(t.usage) +
          ' |',
      ),
      '',
    )
  return out.join('\n')
}

export const pascal = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''))
    .replace(/^[a-z]/, (c) => c.toUpperCase())
    .replace(/^(\d)/, 'C$1')
    .slice(0, 48)

export function newIndex(title: string) {
  return (
    JSON.stringify(
      {
        v: 3,
        layout: 'files',
        createdOnFiles: { v: 1, at: new Date().toISOString() },
        title,
        namespace: pascal(title) || 'System',
        libraries: [],
        sections: {},
        groups: [],
        assetGroups: {},
        blobs: {},
        docs: { sections: [] },
      },
      null,
      2,
    ) + '\n'
  )
}
export function readIndex(files: SystemFiles): Record<string, any> {
  try {
    const value = JSON.parse(files[indexPath] ?? '{}')
    return record(value) ? value : {}
  } catch {
    return {}
  }
}
// Edit only the named keys. Everything else in the index keeps its value and
// order, including keys Sorolla does not know.
export function writeIndex(files: SystemFiles, change: (index: Record<string, any>) => void): SystemFiles {
  const index = readIndex(files)
  if (files[indexPath] && !Object.keys(index).length) return files
  if (!files[indexPath]) return files
  change(index)
  return { ...files, [indexPath]: JSON.stringify(index, null, 2) + '\n' }
}

export type AssetFile = { path: string; group: string; name: string; data?: string }
export type AssetGroup = { name: string; note?: string; files: AssetFile[] }
const mime: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  pdf: 'application/pdf',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
}
export const mimeOf = (path: string) =>
  mime[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'
export const blobKey = (files: SystemFiles, id: string) =>
  Object.keys(files).find((path) => /^_blobs?\//.test(path) && path.split('/').pop()!.split('.')[0] === id)

// Only ever used as an <img> source or a CSS url() in an isolated frame.
export function dataUrl(files: SystemFiles, path: string): string | undefined {
  const value = files[path]
  if (value === undefined) return
  if (/\.svg$/i.test(path)) return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(value)
  if (isText(path)) return
  // Uploads have no extension. Trust the recorded type for those.
  return value.startsWith('data:') ? value : undefined
}
export function assetGroups(files: SystemFiles): AssetGroup[] {
  const index = readIndex(files)
  const groups = new Map<string, AssetGroup>()
  const group = (name: string) => {
    let entry = groups.get(name)
    if (!entry) groups.set(name, (entry = { name, files: [] }))
    return entry
  }
  for (const name of Array.isArray(index.groups) ? index.groups : [])
    if (typeof name === 'string') group(name)
  const seen = new Set<string>()
  for (const [path, value] of Object.entries(files)) {
    const match = /^assets\/(?:([^/]+)\/)?(.+)$/.exec(path)
    if (!match) continue
    const name = match[1] ?? 'Other'
    if (/^readme\.md$/i.test(match[2])) group(name).note = value
    else {
      group(name).files.push({ path, group: name, name: match[2], data: dataUrl(files, path) })
      seen.add(path)
    }
  }
  if (record(index.assetGroups))
    for (const [name, info] of Object.entries(index.assetGroups)) {
      if (!record(info) || !record(info.files)) continue
      for (const entry of Object.values(info.files)) {
        if (!record(entry) || typeof entry.name !== 'string') continue
        const path = 'assets/' + name + '/' + entry.name
        if (seen.has(path)) continue
        const key = typeof entry.blob === 'string' ? blobKey(files, entry.blob) : undefined
        group(name).files.push({ path, group: name, name: entry.name, data: key && files[key] })
      }
      const order = Array.isArray(info.order) ? info.order : []
      const place = (file: AssetFile) => (order.includes(file.name) ? order.indexOf(file.name) : 1e6)
      group(name).files.sort((a, b) => place(a) - place(b))
    }
  return [...groups.values()].filter((g) => g.files.length || g.note)
}

export type ComponentInfo = {
  name: string
  group: string
  summary: string
  preview?: string
  readme?: string
  height: number
  width?: number
  subtitle?: string
}
const componentPath = /^components\/([A-Za-z_$][\w$]*)\/(preview\.html|README\.md)$/
export function marker(html: string) {
  const line = /^\ufeff?\s*<!--\s*@dsCard\b([^>]*?)-->/.exec(html)?.[1] ?? ''
  const attr = (name: string) =>
    new RegExp('\\b' + name + '=(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\']+))')
      .exec(line)
      ?.slice(1)
      .find((x) => x !== undefined)
  const height = Number(attr('height'))
  const width = Number(attr('width'))
  return {
    group: attr('group') ?? '',
    subtitle: attr('subtitle'),
    height: height >= 40 && height <= 4000 ? height : 120,
    width: width >= 40 && width <= 4000 ? width : undefined,
  }
}
export function components(files: SystemFiles): ComponentInfo[] {
  const names = new Map<string, true>()
  const header = /@ds-bundle:\s*(\{.*?\})\s*\*\//.exec(
    (files['components/bundle.js'] ?? '').slice(0, 20000),
  )
  if (header)
    try {
      for (const c of JSON.parse(header[1]).components ?? [])
        if (typeof c?.name === 'string' && /^[A-Za-z_$][\w$]*$/.test(c.name)) names.set(c.name, true)
    } catch {
      // A malformed header only costs the display order.
    }
  for (const path of Object.keys(files)) {
    const match = componentPath.exec(path)
    if (match) names.set(match[1], true)
  }
  if (!files['components/Cover/README.md']) names.delete('Cover')
  return [...names.keys()].map((name) => {
    const preview = files['components/' + name + '/preview.html']
    const readme = files['components/' + name + '/README.md']
    const body = (readme ?? '').replace(/^\s*#\s[^\n]*\n+/, '')
    return {
      name,
      preview,
      readme,
      ...marker(preview ?? ''),
      summary: plainText(/^[^\n]*?[.!?](?=\s|$)|^[^\n]+/.exec(body.trim())?.[0] ?? '').slice(0, 200),
    }
  })
}
const plainText = (md: string) => md.replace(/[*_`]+|\[([^\]]*)\]\([^)]*\)/g, '$1').trim()

export type Doc = { path: string; title: string; text: string }
export function docs(files: SystemFiles): Doc[] {
  return Object.entries(files)
    .filter(
      ([path]) => /\.mdx?$/i.test(path) && !/^(?:components|archived|assets|api|_blobs?)\//i.test(path),
    )
    .sort(([a], [b]) => Number(b === 'README.md') - Number(a === 'README.md') || a.localeCompare(b))
    .map(([path, text]) => ({
      path,
      text,
      title:
        path === 'README.md'
          ? 'Guidelines'
          : (/^#\s+(.+)$/m.exec(text)?.[1] ??
            path
              .split('/')
              .pop()!
              .replace(/\.mdx?$/i, '')),
    }))
}
// Everything without a dedicated view. Shown as a plain list, never hidden.
export function otherFiles(files: SystemFiles) {
  const shown = new Set([
    ...docs(files).map((d) => d.path),
    ...assetGroups(files).flatMap((g) => g.files.map((f) => f.path)),
  ])
  return Object.keys(files).filter(
    (path) =>
      !shown.has(path) &&
      !/^(?:tokens\.json|tokens\.css|design-system\.json|manifest\.json|_blobs?\/.*|api\/.*|assets\/.*README\.md)$/i.test(
        path,
      ) &&
      (!componentPath.test(path) || path.startsWith('components/Cover/')),
  )
}

const faces: Record<string, string> = {
  'sans-serif': 'Helvetica Neue',
  'system-ui': 'Helvetica Neue',
  'ui-sans-serif': 'Helvetica Neue',
  '-apple-system': 'Helvetica Neue',
  serif: 'Georgia',
  'ui-serif': 'Georgia',
  monospace: 'Menlo',
  'ui-monospace': 'Menlo',
}
const face = (stack: string | undefined) => {
  const name = (stack ?? '').split(',')[0].replace(/["']/g, '').trim()
  const local = faces[name.toLowerCase()] ?? name
  return /^[\p{L}\p{N} ._-]{1,100}$/u.test(local) ? local : undefined
}

export type Roles = Pick<
  Brand,
  'background' | 'foreground' | 'accent' | 'font' | 'heading' | 'radius' | 'spacing'
>
const defaults: Roles = {
  background: '#FFFFFF',
  foreground: '#191D25',
  accent: '#235BF4',
  heading: 'Helvetica Neue',
  font: 'Helvetica Neue',
  radius: 8,
  spacing: 8,
}
// The simple values every design can use, read from the full token set.
export function rolesOf(files: SystemFiles, fallback: Roles = defaults, activeTheme?: string): Roles {
  const tokens = readTokens(files)
  const { colors, themes } = compiledTokens(files)
  const theme = activeTheme ?? themes[0].id
  const solid = colors
    .map((c) => ({ ...c, hex: toHex(c.values[theme]), alpha: rgb(c.values[theme])?.[3] ?? 0 }))
    .filter((c): c is typeof c & { hex: string } => !!c.hex && c.alpha === 1)
  const pick = (names: RegExp[], usage?: RegExp, reject = /$^/) => {
    const usable = solid.filter((c) => !reject.test(c.name))
    for (const re of names) {
      const hit = usable.find((c) => re.test(c.name))
      if (hit) return hit.hex
    }
    return usage && usable.find((c) => usage.test(c.usage))?.hex
  }
  const background =
    pick(
      [/^(?:background|bg|page|canvas)$/i, /^(?:surface|paper|ground)$/i],
      /\b(?:page|app|main) (?:background|ground|surface)\b/i,
    ) ??
    pick([/^(?:background|bg|surface|canvas|paper|page)[-_.]/i]) ??
    fallback.background
  const legible = solid.filter((c) => contrast(c.hex, background) >= 4.5)
  const foreground =
    [/^(?:foreground|fg|ink|text)$/i, /^(?:ink|text|fg|foreground|on-(?:surface|background))(?:[-_.]|$)/i]
      .map((re) => legible.find((c) => re.test(c.name))?.hex)
      .find(Boolean) ??
    legible.sort((a, b) => contrast(b.hex, background) - contrast(a.hex, background))[0]?.hex ??
    (contrast(fallback.foreground, background) >= 4.5
      ? fallback.foreground
      : contrast('#FFFFFF', background) > contrast('#111111', background)
        ? '#FFFFFF'
        : '#111111')
  const quiet =
    /(?:^|[-_.])(?:on|soft|muted|subtle|tint|hover|line|border|ring|danger|error|critical|success|warning|info|disabled|bg|background|surface)(?:[-_.]|$)/i
  const chroma = (hex: string) => {
    const [r, g, b] = rgb(hex)!
    return Math.max(r, g, b) - Math.min(r, g, b)
  }
  const accent =
    pick(
      [/^(?:accent|primary|brand)$/i, /^(?:accent|primary|brand|action)(?:[-_.]|$)/i],
      /\b(?:primary (?:button|action)|brand colou?r|accent)\b/i,
      quiet,
    ) ??
    solid
      .filter((c) => !quiet.test(c.name) && chroma(c.hex) > 0.2)
      .sort((a, b) => chroma(b.hex) - chroma(a.hex))[0]?.hex ??
    (colors.length ? foreground : fallback.accent)
  const families = record(tokens.type?.families) ? (tokens.type.families as Record<string, string>) : {}
  const named = (re: RegExp) => Object.entries(families).find(([key]) => re.test(key))?.[1]
  const groups = styleGroups(tokens)
  const styled = (re: RegExp) => {
    for (const g of groups)
      for (const s of g.styles) if (re.test(s.name)) return families[s.family ?? g.family ?? '']
  }
  const font =
    face(
      named(/^(?:body|text)$/i) ??
        styled(/^(?:body|text|paragraph)/i) ??
        named(/sans/i) ??
        Object.values(families)[0],
    ) ?? fallback.font
  const heading =
    face(named(/^(?:heading|headings|display|title)$/i) ?? styled(/^(?:display|title|heading|h1)/i)) ??
    (Object.keys(families).length ? font : fallback.heading)
  const size = (family: string, preferred: RegExp, target: number, max: number, previous: number) => {
    const list = tokensIn(tokens, family)
      .map((t) => ({ name: t.name, n: pixels(t.value) }))
      .filter((t): t is { name: string; n: number } => t.n !== undefined && t.n >= 0 && t.n <= max)
    const hit =
      list.find((t) => preferred.test(t.name)) ??
      [...list].sort((a, b) => Math.abs(a.n - target) - Math.abs(b.n - target))[0]
    return hit ? Math.round(hit.n) : previous
  }
  return {
    background,
    foreground,
    accent,
    font,
    heading,
    radius: size(
      'radius',
      /^(?:radius|radius[-_.](?:md|base|default|medium)|md)$/i,
      8,
      64,
      fallback.radius,
    ),
    spacing: size(
      'spacing',
      /^(?:space|spacing|(?:space|spacing)[-_.](?:base|unit|default))$/i,
      8,
      48,
      fallback.spacing,
    ),
  }
}

// Starter tokens for a hand-made system, and the way older saved systems open:
// their values and files map onto the same table without touching the original.
export function starterFiles(brand: Omit<Brand, 'kit'>): SystemFiles {
  const on = contrast('#FFFFFF', brand.accent) >= 4.5 ? '#FFFFFF' : '#111111'
  const generic = (name: string) =>
    /mono|code|courier|menlo/i.test(name)
      ? 'monospace'
      : /georgia|times|palatino|baskerville|didot|serif/i.test(name) && !/sans/i.test(name)
        ? 'serif'
        : 'sans-serif'
  const family = (name: string) => '"' + name.replace(/["\\<>;{}()]/g, '') + '", ' + generic(name)
  const s = brand.spacing || 4
  const tokens: Tokens = {
    name: brand.name,
    version: 1,
    color: {
      themes: [{ id: 'light', name: 'Default' }],
      tokens: [
        { name: 'background', value: brand.background, usage: 'Page background.' },
        { name: 'foreground', value: brand.foreground, usage: 'Text on background.' },
        { name: 'accent', value: brand.accent, usage: 'Primary buttons and links.' },
        { name: 'on-accent', value: on, usage: 'Text on accent.' },
      ],
    },
    type: {
      families: { heading: family(brand.heading), body: family(brand.font) },
      groups: [
        {
          name: 'Headings',
          family: 'heading',
          styles: [
            { name: 'title', fontSize: '40px', lineHeight: '46px', fontWeight: 600 },
            { name: 'heading', fontSize: '24px', lineHeight: '30px', fontWeight: 600 },
          ],
        },
        {
          name: 'Text',
          family: 'body',
          styles: [
            { name: 'body', fontSize: '16px', lineHeight: '24px', fontWeight: 400 },
            { name: 'caption', fontSize: '13px', lineHeight: '18px', fontWeight: 400 },
          ],
        },
      ],
    },
    spacing: {
      tokens: [
        { name: 'space', value: brand.spacing + 'px', usage: 'Base step.' },
        { name: 'space-md', value: s * 2 + 'px', usage: 'Padding inside controls and cards.' },
        { name: 'space-lg', value: s * 4 + 'px', usage: 'Space between sections.' },
      ],
    },
    radius: {
      tokens: [{ name: 'radius', value: brand.radius + 'px', usage: 'Buttons, fields and cards.' }],
    },
  }
  return { [indexPath]: newIndex(brand.name), 'tokens.json': JSON.stringify(tokens, null, 2) + '\n' }
}
function itemFiles(files: SystemFiles, items: KitItem[]) {
  const used = new Set(Object.keys(files).map((p) => p.toLowerCase()))
  const place = (folder: string, base: string, extension: string, content: string) => {
    let path = ''
    for (let i = 1; !path || used.has(path.toLowerCase()); i++)
      path = folder + base + (i > 1 ? '-' + i : '') + extension
    used.add(path.toLowerCase())
    files[path] = content
  }
  for (const item of items) {
    const leaf = item.path.split('/').pop()!
    const base =
      leaf
        .replace(/\.[^.]*$/, '')
        .replace(/[^\p{L}\p{N}._ -]/gu, '-')
        .replace(/^[. ]+|[. ]+$/g, '') || item.kind
    const extension = /\.[^.]*$/.exec(leaf)?.[0] ?? '.txt'
    if (item.kind === 'component' && /^\.html?$/i.test(extension)) {
      const name = pascal(item.name) || pascal(base) || 'Component'
      let unique = name
      for (let i = 2; used.has('components/' + unique.toLowerCase() + '/preview.html'); i++)
        unique = name + i
      place(
        'components/' + unique + '/',
        'preview',
        '.html',
        '<!-- @dsCard group="Components" height=120 -->\n' + item.content,
      )
    } else if (item.kind === 'icon') place('assets/Icons/', base, '.svg', item.content)
    else if (item.kind === 'doc')
      if (/^readme\.md$/i.test(leaf) && !used.has('readme.md')) place('', 'README', '.md', item.content)
      else place('docs/', base, /^\.mdx?$/i.test(extension) ? extension : '.md', item.content)
    else
      place(item.kind === 'token' ? 'imported/tokens/' : 'components/src/', base, extension, item.content)
  }
}
const converted = new WeakMap<object, SystemFiles>()
export function filesOf(brand: Brand): SystemFiles {
  if (brand.kit?.files) return brand.kit.files
  let files = converted.get(brand)
  if (!files) {
    files = starterFiles(brand)
    itemFiles(files, brand.kit?.items ?? [])
    converted.set(brand, files)
  }
  return files
}
export const isFull = (brand?: Brand) => !!brand?.kit?.files
export function brandFrom(files: SystemFiles, name: string, follow: boolean, previous?: Roles): Brand {
  return { name, ...rolesOf(files, previous), follow, kit: { items: [], files } satisfies SystemKit }
}
export function rename(files: SystemFiles, name: string) {
  return readIndex(files).title === name ? files : writeIndex(files, (index) => (index.title = name))
}
// New asset folders must be listed so the published page shows them in order.
export function syncGroups(files: SystemFiles): SystemFiles {
  const index = readIndex(files)
  const known = new Set<string>(Array.isArray(index.groups) ? index.groups : [])
  const missing = assetGroups(files)
    .map((g) => g.name)
    .filter((name) => !known.has(name) && name !== 'Other')
  if (!missing.length) return files
  return writeIndex(files, (next) => {
    next.groups = [...(Array.isArray(next.groups) ? next.groups : []), ...missing]
    if (!record(next.assetGroups)) next.assetGroups = {}
    for (const name of missing) next.assetGroups[name] ??= { name, tile: 'm', order: [], files: {} }
  })
}

export type Section =
  'overview' | 'colors' | 'type' | 'layout' | 'components' | 'assets' | 'guidelines' | 'files'
export type Change = {
  id: string
  label: string
  section: Section
  status: 'added' | 'changed' | 'removed'
}
// One entry per thing a person would recognize, not one per file.
export function changes(before: SystemFiles, after: SystemFiles): Change[] {
  const out = new Map<string, Change>()
  const add = (id: string, label: string, section: Section, old: unknown, now: unknown) => {
    if (JSON.stringify(old) === JSON.stringify(now)) return
    const status = old === undefined ? 'added' : now === undefined ? 'removed' : 'changed'
    const known = out.get(id)
    if (known) known.status = known.status === status ? status : 'changed'
    else out.set(id, { id, label, section, status })
  }
  const a = readTokens(before),
    b = readTokens(after)
  if (a !== b) {
    const themes = (t: Tokens) => new Map((t.color?.themes ?? []).map((x) => [x.id, x]))
    const [ta, tb] = [themes(a), themes(b)]
    // The first theme is the system itself, so it is not news on its own.
    for (const id of new Set([...ta.keys(), ...(ta.size ? tb.keys() : [...tb.keys()].slice(1))]))
      add('theme:' + id, (tb.get(id) ?? ta.get(id))!.name + ' theme', 'colors', ta.get(id), tb.get(id))
    for (const key of new Set([...familyKeys(a), ...familyKeys(b)])) {
      const [old, now] = [a, b].map((t) => new Map(tokensIn(t, key).map((x) => [x.name, x])))
      for (const name of new Set([...old.keys(), ...now.keys()]))
        add('token:' + name, name, key === 'color' ? 'colors' : 'layout', old.get(name), now.get(name))
    }
    const list = (t: Tokens) =>
      new Map(
        styleGroups(t).flatMap((g) =>
          g.styles.map((s) => [s.name, { ...s, family: s.family ?? g.family }] as const),
        ),
      )
    const [sa, sb] = [list(a), list(b)]
    for (const name of new Set([...sa.keys(), ...sb.keys()]))
      add('style:' + name, name, 'type', sa.get(name), sb.get(name))
    const [fa, fb] = [a.type?.families ?? {}, b.type?.families ?? {}]
    for (const key of new Set([...Object.keys(fa), ...Object.keys(fb)]))
      add('font:' + key, key[0].toUpperCase() + key.slice(1) + ' font', 'type', fa[key], fb[key])
  }
  for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[path] === after[path]) continue
    if (/^(?:tokens\.(?:json|css)|design-system\.json|api\/)/.test(path)) continue
    const component = /^components\/([^/]+)\//.exec(path)
    if (path === coverPath) add('cover', 'Cover', 'overview', before[path], after[path])
    else if (path === cssPath) add('css', 'Component styles', 'components', before[path], after[path])
    else if (component && component[1] !== 'src' && component[1] !== 'lib')
      add('component:' + component[1], component[1], 'components', before[path], after[path])
    else if (path.startsWith('assets/'))
      add(
        'asset:' + path,
        path
          .split('/')
          .pop()!
          .replace(/\.[^.]+$/, ''),
        'assets',
        before[path],
        after[path],
      )
    else if (/\.mdx?$/i.test(path))
      add(
        'doc:' + path,
        path === 'README.md' ? 'Guidelines' : path.split('/').pop()!,
        'guidelines',
        before[path],
        after[path],
      )
    else add('file:' + path, path.split('/').pop()!, 'files', before[path], after[path])
  }
  return [...out.values()]
}
export { isColor, isLength }
