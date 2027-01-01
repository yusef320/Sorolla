// Models sometimes wrap the requested object in a sentence, a code fence or a
// closing remark, or leave raw line breaks inside a string. Find the object
// without guessing at its content. Validation still happens in parseAnswer.
const keys = 'answer|title|edits|create|revision|motion|media|timeline|filmEdit|startCodingSession'
const opening = new RegExp('\\{\\s*"(?:' + keys + ')"\\s*:')
const fence = /```(?:json)?\s*(?=\{)/i

export function answerStart(text: string) {
  const known = text.search(opening)
  if (known >= 0) return known
  if (text.trimStart().startsWith('{')) return text.indexOf('{')
  const block = fence.exec(text)
  return block ? block.index + block[0].length : -1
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
    else if ((c === '}' || c === ']') && !--depth)
      return { value: JSON.parse(repaired + text.slice(from, i + 1)) }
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
