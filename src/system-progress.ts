import { folderEvidence } from './folder-styles'
import type { Extra } from './system-session'

export type SystemSample = {
  colors: string[]
  fonts: string[]
  spacing: number[]
  parts: string[]
}
export type SystemProgress = SystemSample & {
  phase: string
  name?: string
  update?: string
  files: number
}

const unique = <T>(values: T[]) => [...new Set(values)]
const text = (value: unknown, length = 64) =>
  typeof value === 'string' && value.trim().length <= length && !/[<>\x00-\x1f]/.test(value)
    ? value.trim()
    : ''
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value.slice(0, 64) : [])
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

function sample(colors: unknown[], fonts: unknown[], spacing: unknown[], parts: unknown[]): SystemSample {
  return {
    colors: unique(
      colors
        .map((c) => text(c, 100))
        .filter(
          (c) =>
            /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(c) ||
            /^(?:rgba?|hsla?|oklch)\([\d.,% /+-]+\)$/i.test(c),
        ),
    ),
    fonts: unique(
      fonts
        .map((f) =>
          text(f, 200)
            .split(',')[0]
            .trim()
            .replace(/^["']|["']$/g, ''),
        )
        .filter((f) => /^[\p{L}\p{N} ._-]{1,60}$/u.test(f)),
    ),
    spacing: unique(
      spacing
        .map((n) => (typeof n === 'number' ? n : Number(text(n).replace(/px$/, ''))))
        .filter((n) => n > 0 && n <= 256),
    ).sort((a, b) => a - b),
    parts: unique(parts.map((p) => text(p)).filter(Boolean)),
  }
}

export function sourceSample(extras: Extra[]) {
  const report = extras.find((x) => x.kind === 'code')?.report
  const folder = folderEvidence(extras.find((x) => x.kind === 'folder')?.summary)
  const palette = extras.flatMap((x) => (x.kind === 'image' ? x.palette : []))
  const values = sample(
    [
      ...(report?.colors.map((c) => c.value) ?? []),
      ...(folder?.background ?? []).map((x) => x[0]),
      ...(folder?.foreground ?? []).map((x) => x[0]),
      ...(folder?.accent ?? []).map((x) => x[0]),
      ...palette,
    ],
    [
      ...(report?.fonts ?? []),
      ...(folder?.heading ?? []).map((x) => x[0]),
      ...(folder?.font ?? []).map((x) => x[0]),
    ],
    [...(report?.spacing ?? []), ...(folder?.spacing ?? []).map((x) => x[0])],
    report?.patterns?.map((p) => p.role) ?? [],
  )
  const count = report?.files ?? folder?.frames ?? extras.length
  const unit = report ? 'file' : folder ? 'frame' : 'reference'
  return { ...values, source: count ? count + ' ' + unit + (count === 1 ? '' : 's') : '' }
}

// Snapshots are cumulative and may be revised. Close only open containers at the
// last complete value, never guess at unfinished strings, keys or numbers.
// This is for display only. All edits still go through readSystemReply + applyReply.
function snapshot(raw: string) {
  const src = raw.trimStart().replace(/^```(?:json)?\s*/i, '')
  if (src[0] !== '{' || src.length > 100_000) return
  const ends: string[] = []
  let quoted = false,
    end = 0,
    pending = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '\\') i++
      else if (ch === '"') {
        quoted = false
        if (pending || ends.at(-1) === ']') {
          end = i + 1
          pending = false
        }
      }
    } else if (ch === '"') quoted = true
    else if (ch === '{' || ch === '[') {
      if (ends.length >= 32) return
      ends.push(ch === '{' ? '}' : ']')
      end = i + 1
      pending = false
    } else if (ch === '}' || ch === ']') {
      if (ends.pop() !== ch) return
      end = i + 1
      pending = false
      if (!ends.length) break
    } else if (ch === ':') {
      pending = true
      end = i + 1
    } else if (ch === ',') {
      end = i
      pending = false
    }
  }
  try {
    return object(JSON.parse(src.slice(0, end) + (pending ? 'null' : '') + ends.reverse().join('')))
  } catch {
    return
  }
}

export function systemProgress(raw: string): SystemProgress | undefined {
  const data = snapshot(raw)
  if (!data) return
  const preview = object(data.preview)
  const tokens = object(data.tokens)
  const values = (family: string) => list(object(tokens[family]).tokens).map((entry) => object(entry).value)
  const colors = values('color').map((v) => (typeof v === 'string' ? v : Object.values(object(v))[0]))
  const fonts = Object.values(object(object(tokens.type).families))
  const files = Object.keys(object(data.files)).slice(0, 100)
  const parts = files.flatMap(
    (path) => path.match(/^components\/([\w-]{1,60})\/(?:preview\.html|README\.md)$/)?.[1] ?? [],
  )
  const stage = Object.keys(tokens).at(-1)
  const latest = files.at(-1)
  const part = latest?.match(/^components\/([\w-]{1,60})\//)?.[1]
  const phase = part
    ? 'Drafting ' + part.replace(/([a-z])([A-Z])/g, '$1 $2')
    : latest === 'components/bundle.css'
      ? 'Styling components'
      : latest?.endsWith('.md')
        ? 'Writing guidelines'
        : latest
          ? 'Drafting system files'
          : stage === 'color'
            ? 'Building the palette'
            : stage === 'type'
              ? 'Setting typography'
              : stage === 'spacing' || stage === 'radius'
                ? 'Defining spacing and shape'
                : stage
                  ? 'Defining styles'
                  : data.preview
                    ? 'Exploring the direction'
                    : data.edits
                      ? 'Drafting changes'
                      : data.answer
                        ? 'Writing a reply'
                        : 'Drafting the system'
  return {
    ...sample(
      colors.length ? colors : list(preview.colors),
      fonts.length ? fonts : list(preview.fonts),
      values('spacing'),
      parts.length ? parts.filter((p) => p !== 'Cover') : list(preview.components),
    ),
    phase,
    files: files.filter((path) => typeof object(data.files)[path] === 'string').length,
    name: text(data.name) || text(preview.name),
    update: text(preview.update, 240),
  }
}
