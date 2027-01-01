import {
  coverPath,
  cssPath,
  indexPath,
  isText,
  marker,
  newIndex,
  pascal,
  readTokens,
  record,
  rename,
  safePath,
  syncGroups,
  writeTokens,
  type SystemFiles,
} from './system-files'
import { compile, familyKeys, themesOf, tokenName, type Token, type Tokens } from './system-tokens'

// What a model may ask for in one turn. Everything is checked before the
// draft changes, so a reply applies as a whole or not at all.
export type SystemReply = {
  generateImage?: { name: string; prompt: string; group: 'Icons' | 'Images' | 'Logos' }
  answer: string
  name?: string
  tokens?: Record<string, unknown>
  files?: Record<string, string>
  edits?: { path: string; old: string; new: string }[]
  place?: Record<string, string>
  remove?: string[]
}
export type Uploads = Record<string, { name: string; path: string; value: string }>
export type ApplyContext = {
  // The files as they were when the request was sent.
  base: SystemFiles
  // Existing files the model received in full. Others can't be overwritten.
  sent?: Set<string>
  uploads?: Uploads
}

const limit = { files: 60, edits: 80, file: 80_000, icon: 24_000 }
const refuse = (message: string): never => {
  throw Error(message)
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Accept the usual spellings of a path: a project/ prefix, a leading slash and
// a component folder written with spaces or dashes.
export function tidyPath(input: string, files: SystemFiles = {}) {
  let path = input
    .trim()
    .replace(/^\.?\/+/, '')
    .replace(/^project\//, '')
  const parts = path.split('/')
  if (/^components$/i.test(parts[0]) && parts.length > 2 && !['src', 'lib'].includes(parts[1])) {
    parts[0] = 'components'
    if (!/^[A-Za-z_$][\w$]*$/.test(parts[1])) parts[1] = pascal(parts[1])
    if (/^(?:index|preview)\.html?$/i.test(parts.at(-1)!)) parts[parts.length - 1] = 'preview.html'
    if (/^(?:readme|usage)\.md$/i.test(parts.at(-1)!)) parts[parts.length - 1] = 'README.md'
    path = parts.join('/')
  }
  if (/^readme\.md$/i.test(path)) path = 'README.md'
  const folded = path.toLowerCase()
  return Object.keys(files).find((p) => p.toLowerCase() === folded) ?? path
}

const scripts = (html: string) => (html.match(/<script\b[\s\S]*?<\/script\s*>/gi) ?? []).join('\n')
const external =
  /(?:src|href|poster|srcset|data)\s*=\s*["']?\s*(?:https?:)?\/\/|url\(\s*["']?\s*(?:https?:)?\/\/|@import/i
function checkHtml(path: string, html: string, before?: string) {
  const fresh = html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
  // An imported preview may already mount a script. A reply can keep it as it
  // is while changing the rest, but it can never add or alter one.
  if (scripts(html) !== scripts(before ?? '') && scripts(html))
    refuse(path + ' contains a script. Component previews need to be plain HTML and CSS.')
  if (/<\/?(?:iframe|frame|object|embed|portal|noscript|base|script)\b|<meta[^>]+http-equiv/i.test(fresh))
    refuse(path + ' uses an element that previews do not support.')
  if (
    /\son[a-z]+\s*=/i.test(fresh.replace(/>[^<]*</g, '><')) ||
    /(?:href|src)\s*=\s*["']?\s*javascript:/i.test(fresh)
  )
    refuse(path + ' contains a script handler. Component previews need to be plain HTML and CSS.')
  if (external.test(fresh) && !external.test(before ?? ''))
    refuse(path + ' loads something from the web. Previews can only use files in the system.')
}
function checkCss(path: string, css: string, before = '') {
  if (/<\/?style|expression\s*\(|javascript:/i.test(css)) refuse(path + ' is not a plain stylesheet.')
  if (
    /@import|url\(\s*["']?\s*(?:https?:)?\/\//i.test(css) &&
    !/@import|url\(\s*["']?\s*(?:https?:)?\/\//i.test(before)
  )
    refuse(path + ' loads something from the web. Styles can only use files in the system.')
  const bare = css.replace(/\/\*[\s\S]*?\*\/|"[^"\n]*"|'[^'\n]*'/g, '')
  if ((bare.match(/\{/g)?.length ?? 0) !== (bare.match(/\}/g)?.length ?? 0))
    refuse(path + ' has an unclosed rule. Ask for that stylesheet again.')
}
const svgTags = new Set(
  'svg g path circle ellipse line polyline polygon rect text tspan title desc defs lineargradient radialgradient stop clippath mask symbol use'.split(
    ' ',
  ),
)
// SVGs are only ever shown as images. This keeps generated files portable too.
export function checkSvg(path: string, svg: string) {
  const body = svg.trim().replace(/^<\?xml[^>]*\?>\s*/, '')
  if (!/^<svg[\s>]/i.test(body) || !/<\/svg>$/i.test(body) || !/viewBox=/i.test(body))
    refuse(path + ' needs to be one complete SVG with a viewBox.')
  if (svg.length > limit.icon) refuse(path + ' is too detailed. Ask for a simpler drawing under 24 KB.')
  const tags = [
    ...body
      .replace(/<!--[\s\S]*?-->/g, '')
      .matchAll(/<\/?\s*([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g),
  ]
  for (const [, tag, attributes] of tags) {
    if (!svgTags.has(tag.toLowerCase())) refuse(path + ' uses <' + tag + '>, which icons do not support.')
    if (
      /\son[a-z]+\s*=/i.test(attributes) ||
      /(?:href|src)\s*=\s*["'](?!#)/i.test(attributes) ||
      /url\(\s*["']?(?!#)/i.test(attributes)
    )
      refuse(path + ' contains a link or script. Icons need to be static shapes.')
  }
  if (!/<(?:path|circle|ellipse|line|polyline|polygon|rect|text)\b/i.test(body))
    refuse(path + ' has no visible shapes.')
}

function checkFile(path: string, content: string, before?: string) {
  if (content.length > Math.max(limit.file, before?.length ?? 0) || !content.trim())
    refuse(path + (content.trim() ? ' is too long. Ask for a smaller change.' : ' came back empty.'))
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(content)) refuse(path + ' contains unreadable characters.')
  if (/^components\/[A-Za-z_$][\w$]*\/preview\.html$/.test(path)) {
    checkHtml(path, content, before)
    if (/@dsCard/.test(content.split('\n', 1)[0])) return content
    const old = marker(before ?? '')
    return (
      '<!-- @dsCard ' +
      (path === coverPath
        ? 'height=288'
        : 'group="' + (old.group || 'Components').replace(/["<>]/g, '') + '" height=' + old.height) +
      ' -->\n' +
      content.replace(/^\s*<!--\s*@dsCard[\s\S]*?-->\s*/, '')
    )
  }
  if (path === cssPath) checkCss(path, content, before)
  else if (/^assets\/[^/]+\/.+\.svg$/i.test(path)) checkSvg(path, content)
  else if (
    !/^components\/[A-Za-z_$][\w$]*\/README\.md$/.test(path) &&
    !/^assets\/[^/]+\/README\.md$/.test(path) &&
    !(/\.md$/i.test(path) && !/^(?:components|assets|archived|api)\//.test(path))
  )
    refuse(
      'The reply tried to write ' +
        path.slice(0, 80) +
        '. It can change previews, component styles, guidelines, SVG assets and tokens.',
    )
  return content
}

// Merge by name. Anything not mentioned keeps its value, note and extra keys.
function mergeTokens(current: Tokens, patch: Record<string, unknown>): Tokens {
  const next = structuredClone(current) as Tokens & Record<string, any>
  const invalid = (what: string) => refuse('The reply has an unsupported ' + what + '. Try asking again.')
  const list = (value: unknown): any[] =>
    Array.isArray(value) ? value : record(value) && Array.isArray(value.tokens) ? value.tokens : []
  if (record(patch.color) && Array.isArray(patch.color.themes)) {
    next.color ??= { themes: [], tokens: [] }
    const themes = [...(next.color.themes ?? [])]
    for (const theme of patch.color.themes) {
      if (!record(theme) || typeof theme.id !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,63}$/i.test(theme.id))
        invalid('theme')
      const id = theme.id.toLowerCase()
      const known = themes.findIndex((t) => t.id.toLowerCase() === id)
      if (known >= 0) themes[known] = { ...themes[known], ...theme, id: themes[known].id }
      else themes.push({ ...theme, id, name: String(theme.name ?? theme.id).slice(0, 40) })
    }
    if (themes.length > 8) refuse('A system can hold up to eight color themes.')
    next.color.themes = themes
  }
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'type' || key === 'name' || key === 'version' || key === 'meta') continue
    if (!tokenName.test(key) || key === '__proto__') invalid('token group')
    // A plain name-to-value map is easy to read, so take it as a list.
    const entries =
      record(value) && !Array.isArray(value.tokens) && !Array.isArray(value.themes)
        ? Object.entries(value).map(([name, v]) =>
            record(v) && ('value' in v || '$value' in v)
              ? { name, value: v.value ?? v.$value, usage: v.usage ?? v.$description }
              : { name, value: v },
          )
        : list(value)
    next[key] ??= { tokens: [] }
    if (!record(next[key]) || !Array.isArray(next[key].tokens))
      next[key] = { ...(record(next[key]) ? next[key] : {}), tokens: [] }
    if (record(value) && typeof value.note === 'string') next[key].note = value.note.slice(0, 400)
    const first = themesOf(next)[0].id
    for (const entry of entries) {
      if (!record(entry) || typeof entry.name !== 'string') invalid('token')
      const name = entry.name.replace(/^(?:--|\.)/, '')
      if (!tokenName.test(name))
        refuse('The token name ' + name.slice(0, 64) + ' can only use letters, numbers, dots and dashes.')
      const tokens = next[key].tokens as Token[]
      const known = tokens.find((t) => t?.name === name)
      const token: Token = { ...(known ?? {}), ...entry, name } as Token
      if (known) {
        if (entry.value === undefined) token.value = known.value
        else if (record(entry.value))
          token.value = {
            ...(record(known.value) ? known.value : { [first]: known.value }),
            ...entry.value,
          } as Token['value']
        else if (record(known.value))
          token.value = { ...known.value, [first]: entry.value } as Token['value']
        if (entry.usage === undefined && known.usage !== undefined) token.usage = known.usage
        if (key !== 'color' && key !== 'shadow') token.value = entry.value ?? known.value
        tokens[tokens.indexOf(known)] = token
      } else tokens.push(token)
      if (token.value === undefined) refuse('The token ' + name + ' has no value.')
      if (token.usage !== undefined) token.usage = String(token.usage).slice(0, 1000)
    }
  }
  if (record(patch.type)) {
    const type = (next.type = record(next.type) ? next.type : {}) as Record<string, any>
    if (record(patch.type.families)) type.families = { ...(type.families ?? {}), ...patch.type.families }
    type.groups = Array.isArray(type.groups) ? type.groups : []
    for (const group of Array.isArray(patch.type.groups) ? patch.type.groups : []) {
      if (!record(group) || typeof group.name !== 'string') invalid('type group')
      let target = type.groups.find((g: any) => g?.name === group.name)
      if (!target)
        type.groups.push((target = { name: group.name.slice(0, 80), family: group.family, styles: [] }))
      if (group.family !== undefined) target.family = group.family
      for (const style of Array.isArray(group.styles) ? group.styles : []) {
        if (!record(style) || typeof style.name !== 'string') invalid('type style')
        const owner = type.groups.find((g: any) => g?.styles?.some((s: any) => s?.name === style.name))
        const known = owner?.styles.find((s: any) => s.name === style.name)
        if (known) Object.assign(known, style)
        else (target.styles ??= []).push({ ...style })
      }
    }
    type.groups = type.groups.filter((g: any) => !Array.isArray(g?.styles) || g.styles.length)
  }
  return next
}

function removeToken(tokens: Tokens, kind: string, name: string): Tokens {
  const next = structuredClone(tokens) as Tokens & Record<string, any>
  let found = false
  const without = <T>(list: T[], test: (item: T) => boolean) =>
    list.filter((item) => !(test(item) && (found = true)))
  if (kind === 'token')
    for (const key of familyKeys(next))
      next[key].tokens = without(next[key].tokens as Token[], (t) => t?.name === name)
  else if (kind === 'theme' && next.color) {
    const themes = next.color.themes ?? []
    if (themes.length < 2) refuse('Keep at least one color theme.')
    if (themes[0].id === name)
      refuse('The first theme is the base for the others. Change its colors instead of removing it.')
    next.color.themes = without(themes, (t) => t.id === name)
    for (const token of next.color.tokens) if (record(token.value)) delete token.value[name]
  } else if (kind === 'style')
    for (const group of (next.type?.groups ?? []) as any[])
      group.styles = without(group.styles ?? [], (s: any) => s?.name === name)
  else if (kind === 'font' && next.type?.families && name in next.type.families) {
    delete next.type.families[name]
    found = true
  }
  if (next.type?.groups) next.type.groups = next.type.groups.filter((g) => g?.styles?.length)
  if (!found) refuse('The reply tried to remove ' + name.slice(0, 64) + ', which is not in this system.')
  return next
}

export function applyReply(
  current: SystemFiles,
  name: string,
  reply: SystemReply,
  { base, sent, uploads = {} }: ApplyContext,
): { files: SystemFiles; name: string } {
  let files = { ...current }
  const stale = (what: string) =>
    refuse(what + ' changed while the model was working, so nothing was applied. Send the request again.')
  const fresh = (path: string) => {
    if (current[path] !== base[path]) stale(path.split('/').slice(-2).join('/'))
  }
  let title = name
  if (reply.name !== undefined) {
    title = reply.name.trim()
    if (!title || title.length > 64 || /[<>\p{Cc}]/u.test(title))
      refuse('The system name needs to be plain text up to 64 characters.')
  }
  const old = readTokens(current)
  let tokens = old
  if (reply.tokens) {
    // Values someone edited by hand during the request win over a late reply.
    const before = readTokens(base)
    if (before !== old) {
      const touched = mergeTokens(before, reply.tokens)
      for (const key of new Set([...familyKeys(before), ...familyKeys(touched)])) {
        const find = (t: Tokens, n: string) =>
          ((t[key] as any)?.tokens as Token[] | undefined)?.find((x) => x?.name === n)
        for (const token of ((touched[key] as any)?.tokens ?? []) as Token[])
          if (
            !same(find(before, token.name), token) &&
            !same(find(before, token.name), find(old, token.name))
          )
            stale(token.name)
      }
      if (reply.tokens.type && !same(before.type, old.type)) stale('The typography')
    }
    tokens = mergeTokens(tokens, reply.tokens)
  }
  for (const entry of reply.remove ?? []) {
    const ref = /^(token|theme|style|font):\s*(?:--)?(.+)$/.exec(entry.trim())
    if (ref) {
      if (!same(readTokens(base), old)) stale(ref[2])
      tokens = removeToken(tokens, ref[1], ref[2])
      continue
    }
    const path = tidyPath(entry.replace(/\/+$/, ''), files)
    const folder = /^components\/[^/.]+$/.test(path) || /^assets\/[^/]+$/.test(path)
    const targets = Object.keys(files).filter((p) => p === path || (folder && p.startsWith(path + '/')))
    if (!targets.length)
      refuse('The reply tried to remove ' + entry.slice(0, 80) + ', which is not in this system.')
    for (const target of targets) {
      if ([indexPath, 'tokens.json', 'README.md'].includes(target) || /^components\/bundle\./.test(target))
        refuse('The reply tried to remove ' + target + ', which every system needs.')
      fresh(target)
      delete files[target]
    }
  }
  if (tokens !== old) {
    const known = new Set(compile(old).problems)
    const problem = compile(tokens).problems.find((p) => !known.has(p))
    if (problem) refuse(problem + '. Nothing was applied.')
    files = writeTokens(files, tokens)
  }
  const written = Object.entries(reply.files ?? {})
  if (written.length > limit.files || (reply.edits?.length ?? 0) > limit.edits)
    refuse('That reply changed too many files at once. Ask for a smaller set.')
  for (const [raw, content] of written) {
    const path = tidyPath(raw, files)
    if (!safePath(path)) refuse('The reply has an unsupported file path: ' + raw.slice(0, 80))
    if (files[path] !== undefined) {
      fresh(path)
      if (sent && !sent.has(path) && current[path] !== undefined)
        refuse(path + ' was too large to include in this request. Mention it by name and try again.')
    }
    files[path] = checkFile(path, content, current[path])
  }
  for (const edit of reply.edits ?? []) {
    const path = tidyPath(edit.path, files)
    const text = files[path]
    if (text === undefined || !isText(path))
      refuse('The reply tried to edit ' + path.slice(0, 80) + ', which is not in this system.')
    if (!edit.old || text.split(edit.old).length !== 2)
      current[path] !== base[path]
        ? stale(path.split('/').slice(-2).join('/'))
        : refuse('An edit to ' + path + ' did not match the current file. Ask for the change again.')
    files[path] = checkFile(
      path,
      text.replace(edit.old, () => edit.new),
      current[path],
    )
  }
  for (const [raw, id] of Object.entries(reply.place ?? {})) {
    const upload = uploads[id] ?? Object.values(uploads).find((u) => u.name === id)
    if (!upload) refuse('The reply used an attachment that was not sent.')
    const extension = upload.path.split('.').pop()
    const path = tidyPath(raw, files).replace(/\.[^./]*$/, '') + '.' + extension
    if (!/^assets\/[^/]+\/.+/.test(path) || !safePath(path))
      refuse('Attachments can only be added to an assets folder.')
    if (files[path] !== undefined) fresh(path)
    files[path] = upload.value
  }
  // Every reader starts with the README, so a system never goes without one.
  if (!files['README.md'] && Object.keys(files).some((p) => p !== indexPath))
    files['README.md'] = 'The design system for ' + title + '. Use its tokens by name.\n'
  if (!files[indexPath]) files = { [indexPath]: newIndex(title), ...files }
  files = syncGroups(title === name ? files : rename(files, title))
  return { files, name: title }
}
