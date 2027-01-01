// Models sometimes wrap the requested object in a sentence, a code fence or a
// closing remark, or leave raw line breaks inside a string. Find the object
// without guessing at its content. Validation still happens in parseAnswer.
// A misspelled action must not become a successful answer-only reply.
export const replyFields = new Set([
  'answer',
  'title',
  'create',
  'edits',
  'revision',
  'motion',
  'timeline',
  'filmEdit',
  'media',
  'setupElevenLabs',
  'startCodingSession',
])

const opening = new RegExp('(?:\\[\\s*)?\\{\\s*"(?:' + [...replyFields].join('|') + ')"\\s*:')
const envelope = /^\s*(?=\{|\[\s*\{)/
const fence = /```(?:json)?\s*(?=\{|\[\s*\{)/i

export function answerStart(text: string) {
  // Start at the outermost payload, even when only a nested object has a
  // familiar key. An incomplete wrapper must never authorize its inner edit.
  const raw = envelope.exec(text)
  if (raw) return raw[0].length
  const block = fence.exec(text)
  const known = text.search(opening)
  if (block && (known < 0 || block.index < known)) return block.index + block[0].length
  return known
}

/** Undefined means the reply is ordinary prose. */
export function readAnswer(text: string): { value: unknown } | undefined {
  const start = answerStart(text)
  if (start < 0) return
  let depth = 0,
    quoted = false,
    repaired = '',
    from = start
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '\\') i++
      else if (c === '"') quoted = false
      else if (c < ' ') {
        repaired += text.slice(from, i) + '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')
        from = i + 1
      }
    } else if (c === '"') quoted = true
    else if (c === '{' || c === '[') depth++
    else if ((c === '}' || c === ']') && !--depth) {
      const value = JSON.parse(repaired + text.slice(from, i + 1))
      if (Array.isArray(value) || envelope.test(text.slice(i + 1)))
        throw Error('Expected a single reply. Try again.')
      return { value }
    }
  }
  throw Error('The reply was cut off. Try again, or ask for fewer changes at once.')
}

// The visible part of a reply that is still arriving. Never show raw JSON.
export function partialAnswer(raw: string) {
  const start = answerStart(raw)
  if (start < 0) {
    const text = raw.trimStart()
    return /^(?:\{|`)/.test(text) ? '' : text.replace(/\s*(?:`{1,3}(?:json)?|\{)?\s*$/i, '')
  }
  const answer = raw.slice(start).match(/"answer"\s*:\s*"((?:[^"\\]|\\.)*)/)?.[1]
  if (!answer) return ''
  try {
    return JSON.parse('"' + answer.replace(/[\0-\x1f]/g, (c) => (c === '\n' ? '\\n' : ' ')) + '"') as string
  } catch {
    return ''
  }
}
