// Only inspect structural tokens in the assistant's public answer. A string
// containing escaped JSON or HTML must never be treated as an actual edit.
// Counts describe drafts in flight. Validation happens separately in parseAnswer.
const publicOutputs = new Map([
  ['startCodingSession', 'Preparing coding session'],
  ['media', 'Drafting media brief'],
  ['timeline', 'Drafting timeline changes'],
  ['create', 'Drafting design'],
  ['revision', 'Revising design'],
  ['motion', 'Writing video animation'],
])
export type ActiveFrames = { unit: string; ids: string[] }
export function frameUnit(kind: string) {
  return kind === 'slides'
    ? 'slide'
    : kind === 'document'
      ? 'page'
      : ['website', 'prototype', 'mockup'].includes(kind)
        ? 'screen'
        : 'frame'
}

const normal = { label: 'Writing response', amount: '' }
type Stage = { label: string; amount: string; frameName?: string }

// One scanner per live response. Providers send cumulative strings and can
// restart or replace their answer. A split escape advances past the next
// character even when it arrives in another chunk.
export function stageReader() {
  let previous = ''
  let scan: ReturnType<typeof scanner> | undefined
  return (text: string, active?: ActiveFrames): Stage => {
    if (text.length > 2_000_000 || !/^\s*(?:\x60\x60\x60(?:json)?\s*)?\{/.test(text)) {
      previous = ''
      scan = undefined
      return normal
    }
    if (!scan || !text.startsWith(previous)) scan = scanner(text.indexOf('{'))
    previous = text
    return scan(text, active)
  }
}

export function outputStage(text: string, active?: ActiveFrames) {
  return stageReader()(text, active)
}

function scanner(i: number) {
  const stack: string[] = []
  let word = '',
    key = '',
    quote = -1,
    frames = 0,
    revisions = 0,
    target = '',
    frameName = '',
    edits = 0,
    kind = '',
    brief = ''
  let done = false
  return (text: string, active?: ActiveFrames): Stage => {
    for (; !done && i < text.length; i++) {
      const c = text[i]
      if (quote >= 0) {
        if (c === '\\') i++
        else if (c === '"') {
          word = i - quote <= 64 ? text.slice(quote + 1, i) : ''
          if ((stack.at(-1) === 'frame' && key === 'id') || (stack.at(-1) === 'edit' && key === 'frame'))
            target = word
          // Only a completed public frame title can be previewed, never an HTML
          // string, nested source field or an unfinished escape sequence.
          if (stack.at(-1) === 'frame' && key === 'name' && i - quote <= 300) {
            try {
              const value = JSON.parse(text.slice(quote, i + 1)).trim()
              if (value.length <= 150 && !/[{}<>\x00-\x1f]/.test(value)) frameName = value
            } catch {}
          }
          if (stack.length === 2 && stack[1] === 'create' && key === 'kind') kind = word
          key = ''
          quote = -1
        }
        continue
      }
      if (c === '"') quote = i
      else if (c === ':') key = word
      else if (c === '[' || c === '{') {
        const parent = stack.at(-1)
        let tag = ''
        if (stack.length === 1 && c === '{' && publicOutputs.has(key)) {
          tag = key
          brief = publicOutputs.get(key)!
        }
        if (stack.length === 1 && c === '[' && key === 'edits') tag = 'edits'
        if (parent === 'create' && c === '[' && key === 'frames') tag = 'frames'
        if (parent === 'revision' && c === '[' && key === 'frames') tag = 'revisionFrames'
        if ((parent === 'frames' || parent === 'revisionFrames') && c === '{') {
          tag = 'frame'
          frameName = target = ''
          if (parent === 'frames') frames++
          else revisions++
        }
        if (parent === 'edits' && c === '{') {
          tag = 'edit'
          target = ''
          edits++
        }
        stack.push(tag)
        if (stack.length > 64) {
          done = true
          break
        }
        key = ''
      } else if (c === '}' || c === ']') {
        stack.pop()
        if (!stack.length) done = true
      } else if (c === ',') key = ''
    }
    if (stack.length > 64) return normal
    if (frames) {
      const unit = frameUnit(kind)
      return {
        frameName,
        label: 'Drafting ' + unit + 's',
        amount: unit[0].toUpperCase() + unit.slice(1) + ' ' + frames,
      }
    }
    if (revisions || edits) {
      const n = active && target ? active.ids.indexOf(target) + 1 : 0
      const unit = active?.unit ?? 'frame'
      const title = unit[0].toUpperCase() + unit.slice(1)
      const position = n && active ? title + ' ' + n + ' of ' + active.ids.length : ''
      if (revisions)
        return { frameName, label: 'Revising design', amount: position || 'Frame ' + revisions }
      return { label: 'Drafting edits', amount: [position, 'Edit ' + edits].filter(Boolean).join(' · ') }
    }
    return brief ? { label: brief, amount: '' } : normal
  }
}
