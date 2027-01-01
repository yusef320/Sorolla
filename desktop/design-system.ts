import { constants } from 'node:fs'
import { isUtf8 } from 'node:buffer'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative } from 'node:path'
import { pdfText } from './pdf-text'

export type ExtractedDesignSystem = {
  colors: { value: string; name: string; count: number }[]
  fonts: string[]
  radii: number[]
  spacing: number[]
  files: number
  patterns?: { role: string; count: number; styles: string[] }[]
  // Only for the active linked project. A folder chosen for sampling never
  // exposes its file names or grants follow-up reads.
  projectFiles?: string[]
}

// Bounded project sampling. Prioritize token declarations over component usage.
// No project imports, glob expansion, subprocesses, or dependency resolution.
const excluded =
  /^(?:node_modules|pods|carthage|vendor|third[-_]party|build|dist|out|output|coverage|deriveddata|target|cache|generated|artifacts|release|releases|tmp|temp|reports|logs|compiled|storybook-static|bower_components|fixtures|__tests__|__snapshots__)$/i
const privateName =
  /secret|credential|password|passwd|api[-_]?key|private|(?:^|[-_.])(?:env|auth|oauth|keychain|cookies?|session|cert|keys?)(?:[-_.]|$)|(?:access|refresh|auth)[-_]?tokens?/i
const theme =
  /theme|tailwind|tokens?|colors?|palette|typography|spacing|styles?|variables?|design[-_]?system|globals?|fonts?|brand/i
const styles = /\.(?:css|scss|sass|less)$/i
const source = /\.(?:[cm]?[jt]sx?|swift|vue|svelte|astro|html?)$/i
const reference =
  /\.(?:mdx?|txt|rst|svg|xml|jsonc?|ya?ml|toml|dart|kt|kts|java|py|rb|php|erb|twig|liquid|go|rs|cs|m|h|styl|pcss|ejs|hbs|sh)$/i
const projectText =
  /^(?:readme|license|makefile|dockerfile)$|\.(?:csv|tsv|markdown|sql|graphql|gql|c|cc|cpp|hpp|mm|swiftui|lua|gradle|plist|strings|zsh|bash|fish|proto|sbt|scala|exs?|r|tex|tf|properties)$/i
const projectImage = /\.(?:png|jpe?g|webp|gif|avif)$/i
const projectMedia =
  /\.(?:mp[34]|mov|webm|wav|m4a|ogg|flac|woff2?|otf|ttf|fig|sketch|psd|ai|pptx?|docx?|xlsx?)$/i
const localFile =
  /^(?:sorolla(?:-[a-f0-9]{16})?\.json|package-lock\.json|pnpm-lock\.yaml|.*\.local\..*|.*\.lock|.*\.log)$/i
const styleSource = (path: string) =>
  styles.test(path) || source.test(path) || (extname(path) === '.json' && theme.test(path))
const maxSource = 384 * 1024
const maxTotal = 8 * 1024 * 1024
const maxFiles = 450
const maxEntries = 16000
const maxDirs = 750

async function samples(root: string, mode: 'styles' | 'references' | 'project') {
  const paths: string[] = []
  const dirs = [{ path: root, depth: 0 }]
  let entries = 0
  for (let i = 0; i < dirs.length && entries < maxEntries; i++) {
    const { path, depth } = dirs[i]
    try {
      if ((await realpath(path)) !== path) continue
      const dir = await opendir(path)
      for await (const entry of dir) {
        if (++entries > maxEntries) break
        const n = entry.name
        if (n.startsWith('.') || entry.isSymbolicLink() || privateName.test(n) || /[\x00-\x1f\\]/.test(n))
          continue
        const file = join(path, n)
        if (entry.isDirectory()) {
          const tests = mode === 'project' && /^(?:fixtures|__tests__)$/i.test(n)
          if (depth < 10 && dirs.length < maxDirs && (!excluded.test(n) || tests) && !n.endsWith('.app'))
            dirs.push({ path: file, depth: depth + 1 })
        } else if (entry.isFile()) {
          if (localFile.test(n) || /\.(?:min|bundle|prod|generated)\./i.test(n)) continue
          if (mode !== 'project' && /\.(?:spec|test|d)\./i.test(n)) continue
          const path = relative(root, file)
          if (
            styleSource(path) ||
            (mode !== 'styles' && reference.test(n)) ||
            (mode === 'project' &&
              (projectText.test(n) || projectImage.test(n) || projectMedia.test(n) || /\.pdf$/i.test(n)))
          )
            paths.push(path)
        }
      }
    } catch {
      if (path === root) throw Error('Could not read the selected folder. Check its permissions.')
    }
  }
  // Keep the entry points and source tree visible even when there are thousands of images.
  if (mode === 'project') {
    const rank = (path: string) =>
      Number(path.includes('/')) + 2 * Number(projectImage.test(path) || projectMedia.test(path))
    return paths.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  }
  const score = (file: string) =>
    (theme.test(basename(file)) ? 4 : 0) + (styles.test(file) ? 2 : 0) + (theme.test(file) ? 1 : 0)
  return paths.sort((a, b) => score(b) - score(a) || a.localeCompare(b))
}

async function safeRead(file: string, limit: number) {
  if ((await realpath(file)) !== file) return
  const fh = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await fh.stat()
    if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > limit) return
    const buf = Buffer.alloc(stat.size)
    const { bytesRead } = await fh.read(buf, 0, stat.size, 0)
    if (bytesRead !== stat.size) return
    return buf
  } finally {
    await fh.close()
  }
}

const hex = (channels: number[]) =>
  '#' +
  channels
    .map((x) =>
      Math.max(0, Math.min(255, Math.round(x)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
function cssColor(raw: string) {
  const token = raw.toLowerCase()
  if (token.startsWith('#')) {
    const value = token.length <= 5 ? token.replace(/[a-f0-9]/g, (c) => c + c) : token
    return value.length === 9 && parseInt(value.slice(7), 16) < 64 ? undefined : value.slice(0, 7)
  }
  const hsl = token.startsWith('hsl')
  const args = token
    .slice(token.indexOf('(') + 1, -1)
    .trim()
    .split(/[\s,/]+/)
  if (
    args.length < 3 ||
    args.length > 4 ||
    (args[3] && parseFloat(args[3]) < (args[3].endsWith('%') ? 25 : 0.25))
  )
    return
  if (!args.every((a) => /^-?(?:\d+\.?\d*|\.\d+)(?:%|deg)?$/.test(a))) return
  const [a, b, c] = args.map(parseFloat)
  if (token.startsWith('oklch')) {
    // Tailwind v4 uses OKLCH. Convert to linear sRGB and clip out-of-gamut channels.
    const light = args[0].endsWith('%') ? a / 100 : a
    const chroma = args[1].endsWith('%') ? b * 0.004 : b
    const hue = (c * Math.PI) / 180
    const x = chroma * Math.cos(hue),
      y = chroma * Math.sin(hue)
    const l = (light + 0.3963377774 * x + 0.2158037573 * y) ** 3
    const m = (light - 0.1055613458 * x - 0.0638541728 * y) ** 3
    const s = (light - 0.0894841775 * x - 1.291485548 * y) ** 3
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
    return hex(rgb.map((n) => 255 * (n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055)))
  }
  if (!hsl) return hex(args.slice(0, 3).map((v) => parseFloat(v) * (v.endsWith('%') ? 255 / 100 : 1)))
  const hue = ((a % 360) + 360) % 360,
    light = c / 100,
    amp = (b / 100) * Math.min(light, 1 - light)
  return hex(
    [0, 8, 4].map((step) => {
      const k = (step + hue / 30) % 12
      return 255 * (light - amp * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
    }),
  )
}

function count<T>(map: Map<T, number>, key: T, weight = 1) {
  if (map.size < 4096 || map.has(key)) map.set(key, (map.get(key) ?? 0) + weight)
}
function ranked<T>(map: Map<T, number>, limit: number) {
  return Array.from(map.keys())
    .sort((a, b) => map.get(b)! - map.get(a)!)
    .slice(0, limit)
}
function nameOf(key: string) {
  const title = key
    .replace(/^(?:--|\$)?(?:color[-_])?/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
  if (
    !title ||
    privateName.test(title) ||
    /^\d+$/.test(title) ||
    /^(?:value|hex|rgb|hsl|style)$/i.test(title)
  )
    return 'Color'
  return title[0].toUpperCase() + title.slice(1, 46)
}
function labelRank(key: string) {
  if (/primary|accent|brand|foreground|surface|text|background|secondary/i.test(key)) return 3
  if (key.startsWith('--') || key.startsWith('$')) return 2
  return nameOf(key) === 'Color' ? 0 : 1
}

// Expose recurring component treatments without copying selectors, app text,
// file paths, URLs or arbitrary class names into a model request.
const roleName =
  /\b(button|btn|card|input|textarea|field|select|label|badge|chip|dialog|modal|nav|header|footer|sidebar|heading|title|h[1-6]|body|link|avatar|table|alert|panel|menu|toolbar)\b/i
const utility =
  /^(?:(?:hover|focus|disabled|dark|sm|md|lg):)?(?:(?:bg|text|border|ring)-(?:white|black|transparent|primary|secondary|accent|muted|foreground|background|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950))|(?:[pm][xytrbl]?|gap[xy]?|gap-[xy]|space-[xy])-\d{1,2}(?:\.5)?|text-(?:xs|sm|base|lg|[2-9]?xl)|font-(?:sans|mono|serif|light|normal|medium|semibold|bold|extrabold)|(?:rounded|shadow|border)(?:-(?:none|xs|sm|md|lg|[2-4]?xl|full|[0-8]))?)$/
function role(raw: string) {
  const match = raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .match(roleName)?.[1]
    .toLowerCase()
  return match === 'btn' ? 'button' : match
}

class Patterns {
  counts = new Map<string, number>()
  treatments = new Map<string, Map<string, number>>()
  record(name: string, values: string[]) {
    count(this.counts, name)
    const group = this.treatments.get(name) ?? new Map<string, number>()
    for (const value of values) count(group, value)
    this.treatments.set(name, group)
  }
  scan(text: string) {
    for (const [, tag, attrs] of text.matchAll(/<([a-zA-Z][\w.-]{0,60})\b([^<>]{0,1200})>/g)) {
      const classes = attrs.match(/\bclass(?:Name)?\s*=\s*\{?["'`]([^"'`<>]{1,900})["'`]/)?.[1] ?? ''
      const values = classes.split(/\s+/).filter((v) => utility.test(v))
      const name = role(tag) ?? role(classes)
      if (name || values.length) this.record(name ?? 'layout', values)
    }
    for (const [, selector, body] of text.matchAll(
      /(?:^|[{}>])([^{}<>]{1,160})\{([^{}]{1,1600})(?=\})/gm,
    )) {
      const name = role(selector)
      if (!name) continue
      const values: string[] = []
      for (const declaration of body.split(';')) {
        const match = declaration
          .trim()
          .match(
            /^(color|background(?:-color)?|border(?:-color|-radius)?|padding|gap|font-size|font-weight|line-height|letter-spacing)\s*:\s*(.{1,88})$/i,
          )
        if (!match) continue
        const color =
          /^(?:#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})|(?:rgba?|hsla?|oklch)\([0-9%,.\s/deg+-]{3,80}\))$/i.test(
            match[2],
          ) && cssColor(match[2])
        const parts = match[2].split(/\s+/)
        const length =
          parts.length <= 4 && parts.every((v) => /^-?\d{0,4}\.?\d{1,4}(?:px|rem|em|%)?$/.test(v))
        if (color || length) values.push(match[1].toLowerCase() + ':' + (color || match[2]))
      }
      if (values.length) this.record(name, values)
    }
  }
  result() {
    return ranked(this.counts, 12).map((role) => ({
      role,
      count: this.counts.get(role)!,
      styles: ranked(this.treatments.get(role)!, 12),
    }))
  }
}

class Collector {
  patterns = new Patterns()
  colors = new Map<string, { name: string; value: string; count: number; rank: number }>()
  fonts = new Map<string, number>()
  spacing = new Map<number, number>()
  radii = new Map<number, number>()
  variables = new Map<string, string>()
  usages = new Map<string, number>()
  addColor(value: string | undefined, key: string) {
    if (!value || (this.colors.size >= 4096 && !this.colors.has(value))) return
    const rank = labelRank(key),
      previous = this.colors.get(value)
    if (previous && previous.rank >= rank) previous.count++
    else this.colors.set(value, { value, name: nameOf(key), rank, count: (previous?.count ?? 0) + 1 })
    if (this.variables.size < 4096 && key.startsWith('--') && !this.variables.has(key))
      this.variables.set(key, value)
  }
  addFont(raw: string) {
    const value = raw
      .trim()
      .replace(/^["'`]|["'`]$/g, '')
      .trim()
    if (value === '-apple-system' || value === 'BlinkMacSystemFont') {
      count(this.fonts, 'system-ui', 2)
      return
    }
    if (
      !/^[a-zA-Z][a-zA-Z0-9 -]{0,46}$/.test(value) ||
      privateName.test(value) ||
      /^(?:inherit|initial|unset|normal|bold|italic|regular|medium|default|var|undefined|null|none)$/i.test(
        value,
      )
    )
      return
    count(
      this.fonts,
      value,
      /^(?:ui-)?(?:system-ui|serif|sans-serif|monospace|cursive|fantasy)$/i.test(value) ? 1 : 4,
    )
  }
  lengths(value: string, radius: boolean) {
    for (const m of value.matchAll(
      /(?:^|[\s"'(,])(-?(?:\d+\.?\d*|\.\d+))(px|r?em|pt)?(?=$|[\s,;"')\]}])/gi,
    )) {
      const n = Math.round(+m[1] * (m[2]?.endsWith('em') ? 16 : 1))
      if (n > 0 && n <= 128) count(radius ? this.radii : this.spacing, n)
    }
  }
  scan(raw: string) {
    const text = raw.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ').replace(/^[ \t]*\/\/[^\n]*/gm, '')
    this.patterns.scan(text)
    for (const m of text.matchAll(/var\(\s*(--[\w-]{1,60})/g)) count(this.usages, m[1])
    for (const m of text.matchAll(
      /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|oklch)\([0-9%,.\s/deg+-]{3,80}\)/gi,
    )) {
      const prefix = text.slice(Math.max(0, m.index - 95), m.index)
      const key = prefix.match(/([$\w-]{1,50})["']?\s*[:=]\s*["'`]?$/)?.[1] ?? ''
      if (!key && !/["'`(,\s\[]$/.test(prefix)) continue
      if (
        m[0].startsWith('#') &&
        /^\s*\{/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 12))
      )
        continue
      this.addColor(cssColor(m[0]), key)
    }
    // Many Tailwind themes keep the HSL channels in a custom property.
    for (const m of text.matchAll(/(--[\w-]{1,60})\s*:\s*(-?[\d.]+\s+[\d.]+%\s+[\d.]+%)/g))
      this.addColor(cssColor('hsl(' + m[2] + ')'), m[1])
    for (const m of text.matchAll(
      /(?:--|\$)?font(?:-?family|-(?:body|heading|display|sans|mono|serif|title|primary|secondary))["']?\s*[:=]\s*\[?\s*([^,;\n}\]]{1,62})|\.custom\(\s*"([^"]{1,48})"/gi,
    ))
      this.addFont(m[1] ?? m[2])
    for (const m of text.matchAll(
      /\bfont\s*:\s*(?:[\w-]+\s+){0,4}[\d.]+(?:px|pt|r?em|vw|vh|%)(?:\s*\/\s*[\d.]+(?:px|r?em|%)?)?\s+([^;,}\n]{1,52})/gi,
    ))
      this.addFont(m[1])

    for (const m of text.matchAll(
      /(?:^|[\s{;,\u0022'$])(?:sans|serif|mono|display|heading|body)['"]?\s*:\s*\[\s*['"]([^'"]{1,46})['"]/gi,
    ))
      this.addFont(m[1])
    for (const m of text.matchAll(
      /(?:--|\$)?([\w-]{0,24}(?:radius|radii|rounded|padding|margin|gap|spacing|space)[\w-]{0,24})["']?\s*[:=(]\s*([^;\n)}]{1,90})/gi,
    )) {
      const value = m[2].replace(/^\.[a-z]+,\s*/i, '').split(',')[0]
      this.lengths(value, /radius|radii|round/i.test(m[1]))
    }
    for (const m of text.matchAll(
      /\b(spacing|space|borderRadius|radii|radius)["']?\s*:\s*\{([^{}]{1,1200})\}/gi,
    )) {
      for (const field of m[2].split(',')) this.lengths(field.split(':')[1] ?? '', /rad/i.test(m[1]))
    }
    for (const m of text.matchAll(/Color\(\s*red:\s*([\d.]+),\s*green:\s*([\d.]+),\s*blue:\s*([\d.]+)/g)) {
      const rgb = m.slice(1).map(Number)
      if (rgb.every((n) => n >= 0 && n <= 1)) this.addColor(hex(rgb.map((n) => n * 255)), '')
    }
    for (const m of text.matchAll(/Color\(\s*hex:\s*0x([\da-f]{6})\b/gi))
      this.addColor('#' + m[1].toLowerCase(), '')
  }
  result(files: number): ExtractedDesignSystem {
    for (const [key, n] of this.usages) {
      const token = this.colors.get(this.variables.get(key) ?? '')
      if (token) token.count += n
    }
    const colors = Array.from(this.colors.values())
      .sort((a, b) => b.count - a.count || b.rank - a.rank)
      .slice(0, 24)
      .map(({ name, value, count }) => ({ name, value, count }))
    return {
      files,
      ...(this.patterns.counts.size && { patterns: this.patterns.result() }),
      colors,
      fonts: ranked(this.fonts, 10),
      radii: ranked(this.radii, 10),
      spacing: ranked(this.spacing, 14),
    }
  }
}

async function projectRoot(root: string) {
  if (!isAbsolute(root) || !(await lstat(root).catch(() => null))?.isDirectory())
    throw Error('Choose a readable local folder. A symbolic link cannot be used.')
  const base = await realpath(root)
  if (base === '/') throw Error('Choose a project folder.')
  return base
}

export async function extractDesignSystem(root: string, linked = false): Promise<ExtractedDesignSystem> {
  const base = await projectRoot(root)
  const collector = new Collector()
  let files = 0,
    bytes = 0
  const candidates = await samples(base, linked ? 'references' : 'styles')
  for (const file of candidates.filter(styleSource).slice(0, maxFiles * 2)) {
    if (files >= maxFiles || bytes >= maxTotal) break
    const buf = await safeRead(join(base, file), Math.min(maxSource, maxTotal - bytes)).catch(
      () => undefined,
    )
    if (!buf) continue
    bytes += buf.length
    if (buf.includes(0)) continue
    files++
    collector.scan(buf.toString('utf8'))
  }
  const report = collector.result(files)
  if (linked) report.projectFiles = candidates
  return report
}

export type ProjectExcerpt = { path: string; text: string; truncated: boolean }
export type ProjectFile = ProjectExcerpt | { path: string; image: Uint8Array<ArrayBuffer> }

// Regular chat only needs the directory listing. Avoid parsing every stylesheet on each turn.
export async function listProjectFiles(root: string) {
  return samples(await projectRoot(root), 'project')
}

// Resolve requests against a fresh directory listing, never against a path
// supplied by a model. Recheck links, file type and size at read time.
export async function readProjectFiles(root: string, requested: string[], offsets?: number[]) {
  if (!Array.isArray(requested) || requested.length > 8 || requested.some((p) => typeof p !== 'string'))
    throw Error('Invalid project file request.')
  if (
    offsets !== undefined &&
    (!Array.isArray(offsets) ||
      offsets.length !== requested.length ||
      offsets.some((n) => !Number.isSafeInteger(n) || n < 0 || n > maxSource))
  )
    throw Error('Invalid project file offsets.')
  const base = await projectRoot(root)
  const available = new Set(await samples(base, 'project'))
  const excerpts: ProjectFile[] = []
  let images = 0
  for (const path of new Set(requested)) {
    if (!available.has(path) || projectMedia.test(path)) continue
    const image = projectImage.test(path)
    if (image && images >= 4) continue
    const pdf = /\.pdf$/i.test(path)
    const limitBytes = image || pdf ? 8 * 1024 * 1024 : maxSource
    const buf = await safeRead(join(base, path), limitBytes).catch(() => undefined)
    if (!buf) continue
    if (image) {
      excerpts.push({ path, image: buf })
      images++
      continue
    }
    const text = pdf
      ? await pdfText(buf).catch(() => undefined)
      : !buf.includes(0) && isUtf8(buf)
        ? buf.toString('utf8')
        : undefined
    if (!text || /-----BEGIN [\w ]*PRIVATE KEY-----/i.test(text)) continue
    const cleaned = text
      .replace(
        /^.*(?:api[-_]?key|password|secret|access[-_]?token|authorization|bearer\s+\S+|sk-[\w-]{20,}).*$/gim,
        '[redacted]',
      )
      .replace(/data:[^\s"'<>)]{128,}/gi, '[embedded data]')
    // Continue in the redacted text so a page boundary cannot expose part of a secret.
    const start = offsets?.[requested.indexOf(path)] ?? 0
    const end = start + Math.min(32_000, Math.floor(64_000 / requested.length))
    excerpts.push({ path, text: cleaned.slice(start, end), truncated: cleaned.length > end })
  }
  return excerpts
}
