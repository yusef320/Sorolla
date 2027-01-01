// Claude Design System tokens.json: the grammar, the compiled CSS and the
// values the editor shows. Unknown keys always stay in the source object.
export type Theme = { id: string; name: string }
export type TokenValue = string | number | Record<string, string | number>
export type Token = { name: string; value: TokenValue; usage?: string }
export type TypeStyle = {
  name: string
  fontSize: string | number
  lineHeight?: string | number
  fontWeight?: string | number
  letterSpacing?: string | number
  fontStyle?: string
  family?: string
  sample?: string
  usage?: string
}
export type TypeGroup = { name: string; family?: string; styles: TypeStyle[] }
type Family = { note?: string; tokens: Token[]; themes?: Theme[] }
export type FontFile = { family: string; file: string; weight?: string; style?: string }
export type Tokens = {
  name?: string
  color?: Family
  type?: { fonts?: FontFile[]; families?: Record<string, string>; groups?: TypeGroup[] }
} & Record<string, unknown>

export const tokenName = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
const hexColor = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i
const keywordColor = /^(?:transparent|currentcolor)$/i
const functionColor =
  /^(?:rgba?|hsla?|oklch|oklab|lab|lch|color|color-mix|light-dark)\([\da-z.#,%/+\-() ]{1,160}\)$/i
const length = /^(?:0|-?(?:\d+|\d*\.\d+)(?:px|rem|em|%))$/
const plainValue = /^[A-Za-z0-9 #%(),./+_-]{1,200}$/
const stack = /^[^;{}<>\\()]{1,200}$/
const alias = /^\{([A-Za-z0-9][A-Za-z0-9_.-]{0,63})\}$/

const record = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
export const familyKeys = (tokens: Tokens) =>
  Object.keys(tokens).filter(
    (key) => key !== 'type' && record(tokens[key]) && Array.isArray((tokens[key] as Family).tokens),
  )
export const familyLabel = (key: string) =>
  ({ color: 'Colors', spacing: 'Spacing', radius: 'Corners', shadow: 'Shadows' })[key] ??
  (key[0].toUpperCase() + key.slice(1)).replace(/([a-z])([A-Z])/g, (_, a, b) => a + ' ' + b.toLowerCase())
export const tokensIn = (tokens: Tokens, family: string) =>
  ((tokens[family] as Family | undefined)?.tokens ?? []).filter(
    (t) => record(t) && typeof t.name === 'string',
  )
export const themesOf = (tokens: Tokens): Theme[] => {
  const list = (tokens.color?.themes ?? []).filter(
    (t) => record(t) && typeof t.id === 'string' && tokenName.test(t.id),
  )
  return list.length
    ? list.slice(0, 8).map((t) => ({ id: t.id.toLowerCase(), name: t.name || t.id }))
    : [{ id: 'light', name: 'Light' }]
}

function balanced(value: string) {
  let depth = 0
  for (const c of value) {
    if (c === '(') depth++
    else if (c === ')' && --depth < 0) return false
  }
  return !depth
}
export const isColor = (value: unknown): boolean => {
  if (typeof value !== 'string') return false
  const v = value.trim()
  if (hexColor.test(v) || keywordColor.test(v)) return true
  if (!functionColor.test(v) || !balanced(v)) return false
  if (/\b(?:url|expression|image|var)\s*\(/i.test(v)) return false
  return /[\da-f]/i.test(v)
}
export const isLength = (value: unknown) =>
  typeof value === 'number'
    ? Number.isFinite(value)
    : typeof value === 'string' && length.test(value.trim())
const px = (value: unknown) =>
  typeof value === 'number' ? value + (value ? 'px' : '') : String(value).trim()
export const pixels = (value: unknown): number | undefined => {
  const match = /^(-?[\d.]+)(px|rem|em)?$/.exec(px(value))
  return match ? Number(match[1]) * (match[2] && match[2] !== 'px' ? 16 : 1) : undefined
}
const isShadow = (value: unknown) =>
  typeof value === 'string' &&
  value.length <= 400 &&
  /^[A-Za-z0-9 #%(),./+-]+$/.test(value) &&
  !/\b(?:url|var|calc|image)\s*\(/i.test(value) &&
  balanced(value)
const lineHeight = (v: unknown) =>
  isLength(v) || (typeof v === 'string' && /^\d*\.?\d+$/.test(v) && Number(v) < 10)
const weight = (v: unknown) => {
  if (v === 'normal' || v === 'bold') return true
  const parts = String(v).split(' ')
  return parts.length <= 2 && parts.every((n) => /^\d{1,4}$/.test(n) && +n >= 1 && +n <= 1000)
}
export const isStack = (value: unknown): value is string =>
  typeof value === 'string' &&
  !!value.trim() &&
  stack.test(value) &&
  !((value.match(/"/g)?.length ?? 0) % 2) &&
  !((value.match(/'/g)?.length ?? 0) % 2)

const escaped = (name: string) => name.replaceAll('.', '\\.')
const cssVar = (name: string) => '--' + escaped(name)
const quoted = (name: string) => '"' + name.replace(/["\\\n<>;{}]/g, '') + '"'

export type Color = {
  name: string
  usage: string
  raw: Record<string, string>
  values: Record<string, string>
}
export type Compiled = {
  themes: Theme[]
  colors: Color[]
  css: string
  // The custom properties alone, without type classes or font files.
  vars: string
  problems: string[]
}

// Values resolve per theme. A missing one inherits the first theme, exactly as
// the published format reads it, so the editor and Claude agree on a color.
export function compile(
  tokens: Tokens,
  fontData: (file: string) => string | undefined = () => undefined,
): Compiled {
  const problems: string[] = []
  const themes = themesOf(tokens)
  const first = themes[0].id
  const names = new Set<string>()
  const claim = (name: string, where: string) => {
    if (!tokenName.test(name)) problems.push(where + ' has an invalid name: ' + String(name).slice(0, 64))
    else if (names.has(name)) problems.push('The token name ' + name + ' is used twice')
    else return !!names.add(name)
    return false
  }
  const source = new Map<string, Record<string, string>>()
  const usage = new Map<string, string>()
  for (const token of tokensIn(tokens, 'color').slice(0, 600)) {
    if (!claim(token.name, 'A color')) continue
    const given = record(token.value) ? token.value : { [first]: token.value }
    const raw: Record<string, string> = {}
    for (const [key, value] of Object.entries(given)) {
      const theme = key.toLowerCase()
      if (!themes.some((t) => t.id === theme)) {
        problems.push(token.name + ' has a value for ' + key + ', which is not a theme')
        continue
      }
      if (isColor(value) || (typeof value === 'string' && alias.test(value.trim())))
        raw[theme] = String(value).trim()
      else problems.push(token.name + ' has an unsupported color: ' + String(value).slice(0, 60))
    }
    if (!Object.keys(raw).length) continue
    raw[first] ??= Object.values(raw)[0]
    source.set(token.name, raw)
    usage.set(token.name, typeof token.usage === 'string' ? token.usage.slice(0, 1000) : '')
  }
  function resolve(name: string, theme: string, depth = 0): string | undefined {
    const raw = source.get(name)
    const value = raw?.[theme] ?? raw?.[first]
    const ref = value && alias.exec(value)?.[1]
    if (!ref) return value
    return depth < 16 ? resolve(ref, theme, depth + 1) : undefined
  }
  const colors: Color[] = []
  for (const [name, raw] of source) {
    const values: Record<string, string> = {}
    for (const { id } of themes) {
      const value = resolve(name, id)
      if (value) values[id] = value
    }
    if (!values[first]) problems.push(name + ' points to a color that does not exist')
    else colors.push({ name, raw, values, usage: usage.get(name)! })
  }
  const emit = (value: string) => {
    const ref = alias.exec(value)?.[1]
    return ref ? 'var(' + cssVar(ref) + ')' : value
  }
  const root: string[] = []
  const themed = new Map(themes.slice(1).map((t) => [t.id, [] as string[]]))
  for (const { name, raw } of colors) {
    root.push(cssVar(name) + ': ' + emit(raw[first]) + ';')
    for (const [id, lines] of themed) {
      const value = raw[id] ?? (alias.test(raw[first]) ? raw[first] : undefined)
      if (value) lines.push(cssVar(name) + ': ' + emit(value) + ';')
    }
  }
  const shared: string[] = []
  for (const key of familyKeys(tokens)) {
    if (key === 'color') continue
    for (const token of tokensIn(tokens, key).slice(0, 60)) {
      if (!claim(token.name, familyLabel(key))) continue
      const valid = (v: unknown) =>
        key === 'spacing' || key === 'radius'
          ? isLength(v)
          : key === 'shadow'
            ? isShadow(v)
            : (typeof v === 'number' && Number.isFinite(v)) ||
              (typeof v === 'string' && plainValue.test(v) && balanced(v) && !/(?:url|var)\s*\(/i.test(v))
      const out = (v: unknown) => (key === 'spacing' || key === 'radius' ? px(v) : String(v))
      if (key === 'shadow' && record(token.value)) {
        for (const [id, value] of Object.entries(token.value)) {
          const lines = id === first ? root : themed.get(id)
          if (!lines || !valid(value)) problems.push(token.name + ' has an unsupported shadow')
          else lines.push(cssVar(token.name) + ': ' + value + ';')
        }
      } else if (!valid(token.value))
        problems.push(
          token.name + ' has an unsupported value: ' + JSON.stringify(token.value)?.slice(0, 60),
        )
      else (key === 'shadow' ? root : shared).push(cssVar(token.name) + ': ' + out(token.value) + ';')
    }
  }
  const type = record(tokens.type) ? tokens.type : {}
  const families = record(type.families) ? type.families : {}
  for (const [key, value] of Object.entries(families)) {
    if (!tokenName.test(key) || !isStack(value))
      problems.push('The ' + key + ' font family is not a valid font stack')
    else shared.push('--font-' + escaped(key.toLowerCase()) + ': ' + value + ';')
  }
  const rules: string[] = []
  const styles = new Set<string>()
  for (const group of styleGroups(tokens)) {
    for (const style of group.styles) {
      if (!tokenName.test(style.name ?? '') || styles.has(style.name)) {
        problems.push(
          'The type style ' + String(style.name).slice(0, 64) + ' has an invalid or repeated name',
        )
        continue
      }
      styles.add(style.name)
      if (!isLength(style.fontSize)) {
        problems.push(style.name + ' needs a font size such as 16px')
        continue
      }
      const family = style.family ?? group.family
      if (family && !families[family])
        problems.push(style.name + ' uses a font family that does not exist: ' + family)
      const css = ['font-size: ' + px(style.fontSize)]
      if (family && isStack(families[family]))
        css.unshift('font-family: var(--font-' + escaped(family.toLowerCase()) + ')')
      if (style.lineHeight !== undefined) {
        if (typeof style.lineHeight === 'number' && style.lineHeight < 10)
          css.push('line-height: ' + style.lineHeight)
        else if (lineHeight(style.lineHeight)) css.push('line-height: ' + px(style.lineHeight))
        else problems.push(style.name + ' has an unsupported line height')
      }
      if (style.fontWeight !== undefined) {
        if (weight(style.fontWeight)) css.push('font-weight: ' + String(style.fontWeight).split(' ')[0])
        else problems.push(style.name + ' has an unsupported font weight')
      }
      if (style.letterSpacing !== undefined) {
        if (isLength(style.letterSpacing)) css.push('letter-spacing: ' + px(style.letterSpacing))
        else problems.push(style.name + ' has unsupported letter spacing')
      }
      if (style.fontStyle === 'italic') css.push('font-style: italic')
      rules.push('.' + escaped(style.name).replace(/^(\d)/, '\\3$1 ') + ' { ' + css.join('; ') + '; }')
    }
  }
  const faces = (Array.isArray(type.fonts) ? type.fonts : []).flatMap((font) => {
    if (!record(font) || typeof font.family !== 'string' || typeof font.file !== 'string') return []
    const data = fontData(font.file.includes('/') ? font.file : 'fonts/' + font.file)
    if (!data) return []
    return [
      '@font-face { font-family: ' +
        quoted(font.family) +
        '; src: url(' +
        data +
        '); font-weight: ' +
        (weight(font.weight ?? '400') ? (font.weight ?? '400') : '400') +
        '; font-style: ' +
        (/^(?:italic|oblique)$/.test(font.style ?? '') ? font.style : 'normal') +
        '; }',
    ]
  })
  const block = (selector: string, lines: string[]) =>
    lines.length ? selector + ' {\n  ' + lines.join('\n  ') + '\n}' : ''
  const vars = [
    block(':root, [data-theme="' + first + '"]', root),
    ...[...themed].map(([id, lines]) => block('[data-theme="' + id + '"]', lines)),
    block(':root', shared),
  ]
    .filter(Boolean)
    .join('\n')
  return { themes, colors, css: [...faces, vars, ...rules].filter(Boolean).join('\n'), vars, problems }
}

export const styleGroups = (tokens: Tokens): TypeGroup[] =>
  (Array.isArray(tokens.type?.groups) ? tokens.type.groups : [])
    .filter((g) => record(g) && Array.isArray(g.styles))
    .map((g) => ({ ...g, styles: g.styles.filter((s) => record(s)) }))

// Enough color math for contrast and for the simple background, text and
// accent roles. Spaces we cannot convert stay valid but have no hex value.
export function rgb(value: string | undefined): [number, number, number, number] | undefined {
  if (!value) return
  const v = value.trim().toLowerCase()
  if (hexColor.test(v)) {
    const digits = v.length < 6 ? [...v.slice(1)].map((c) => c + c).join('') : v.slice(1)
    const n = (i: number) => parseInt(digits.slice(i, i + 2), 16) / 255
    return [n(0), n(2), n(4), digits.length > 6 ? n(6) : 1]
  }
  const match = /^(rgba?|hsla?|oklch|oklab)\((.*)\)$/.exec(v)
  if (!match) return
  const parts = match[2].split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 3) return
  const part = (i: number, percent: number) => {
    const n = parseFloat(parts[i])
    return parts[i].endsWith('%') ? (n / 100) * percent : n
  }
  const alpha = parts[3] === undefined ? 1 : part(3, 1)
  let out: number[]
  if (match[1].startsWith('rgb')) out = [0, 1, 2].map((i) => part(i, 255) / 255)
  else if (match[1].startsWith('hsl')) {
    const h = ((part(0, 360) % 360) + 360) % 360,
      s = parseFloat(parts[1]) / 100,
      l = parseFloat(parts[2]) / 100
    out = [0, 8, 4].map((n) => {
      const k = (n + h / 30) % 12
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    })
  } else {
    const L = part(0, 1)
    let a = part(1, 0.4),
      b = part(2, 0.4)
    if (match[1] === 'oklch') {
      const h = (parseFloat(parts[2]) * Math.PI) / 180
      ;[a, b] = [a * Math.cos(h), a * Math.sin(h)]
    }
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
      m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
      s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    out = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map((c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))
  }
  if (![...out, alpha].every(Number.isFinite)) return
  const [r, g, b] = out.map((c) => Math.max(0, Math.min(1, c)))
  return [r, g, b, Math.max(0, Math.min(1, alpha))]
}
export function toHex(value: string | undefined) {
  const c = rgb(value)
  return (
    c &&
    '#' +
      c
        .slice(0, 3)
        .map((n) =>
          Math.round(n * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
        .toUpperCase()
  )
}
export function luminance(value: string) {
  return (rgb(value) ?? [0, 0, 0])
    .slice(0, 3)
    .reduce(
      (sum, c, i) =>
        sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
      0,
    )
}
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => m - n)
  return (y + 0.05) / (x + 0.05)
}

// Read the grounds a usage note names, such as "Body text on surface".
export function contrastPairs(color: Color, all: Color[], theme: string) {
  const text = rgb(color.values[theme])
  if (!text || text[3] < 1) return []
  const note = color.usage.toLowerCase()
  const on = note.search(/\bon\b/)
  if (on < 0 || !/text|copy|ink|heading|label|icon|link|caption|legible/.test(note + color.name)) return []
  const words = new Set(note.slice(on).match(/[a-z0-9][a-z0-9_.-]*[a-z0-9]/g) ?? [])
  return all
    .filter((c) => c !== color && words.has(c.name.toLowerCase()) && rgb(c.values[theme])?.[3] === 1)
    .slice(0, 3)
    .map((c) => ({ name: c.name, ratio: contrast(color.values[theme], c.values[theme]) }))
}
