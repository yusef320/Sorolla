import type { Chat } from './model'

export const titleInstruction =
  'Also include a top-level "title" for this chat, even for a question. Write a distinctive two to six word summary in the user’s language. Name the subject and specific task or artifact in your own words. Avoid copying the prompt, greetings, generic labels, private details and links.'

// Use the full local thread even if the agent receives just the last message.
// Errors and outdated edits can be retried. Moving a thread keeps its title.
export function needsTitle(chat: Pick<Chat, 'messages' | 'renamed'>) {
  return !chat.renamed && !chat.messages.some((m) => m.role === 'assistant' && !m.skipped)
}

export function suggestedTitle(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 100 ||
    /[<>\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]|:\/\/|\S@\S/u.test(value) ||
    !/[\p{L}\p{N}]/u.test(value)
  )
    return
  const title = chatTitle(value)
  return title !== 'New chat' ? title : undefined
}

type SystemMessage = { role: string; text: string; title?: string; problem?: boolean }
export function systemChatTitle(turns: SystemMessage[], brief = '') {
  const first = turns.find((t) => t.role === 'assistant' && !t.problem)
  return suggestedTitle(first?.title) ?? chatTitle(turns[0]?.text || brief)
}

// Use a complete thought when possible. Keep identifiers, version numbers and
// language-specific accents intact. Avoid a broken emoji in a narrow tab.
const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
function shorten(value: string, limit: number) {
  if (value.length <= limit) return value
  let end = 0
  for (const { index, segment } of segments.segment(value)) {
    if (index + segment.length > limit) break
    end = index + segment.length
  }
  return value.slice(0, end).trimEnd()
}

export function chatTitle(input: string) {
  const clean = input
    .slice(0, 2048)
    .normalize('NFC')
    .replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .replace(/^[\s"'“”¿¡#>*_`•-]+/u, '')
    .replace(
      /^(?:(?:please|hey|hola|por favor)[, ]+|(?:can you|could you|would you|puedes|podrías) (?:please )?)+/i,
      '',
    )
    .replace(/^(?:I(?:'d|’d) like (?:you )?to |I (?:want|need) (?:you )?to |help me (?:to )?)/i, '')
    .split(/[.?!](?=\s|$)/u, 1)[0]
    .replace(/[*_`“”"'.?!,:;–—\s]+$/u, '')
    .trim()
  const words = clean.split(' ').slice(0, 7)
  while (words.length > 1 && words.join(' ').length > 52) words.pop()
  while (
    words.length > 1 &&
    /^(?:and|or|for|to|with|from|on|of|the|a|an|in|y|o|con|para|de|del|en|el|la|un|una|[–—-])$/i.test(
      words.at(-1)!,
    )
  )
    words.pop()
  const text = shorten(words.join(' '), 52).replace(/[,;:–—-]+$/u, '')
  if (
    !text ||
    /^(?:(?:untitled|new)(?: chat| session| conversation| design)?|design (?:request|task)|chat title|title)$/i.test(
      text,
    )
  )
    return 'New chat'
  return /^[a-z][A-Z]/.test(text) ? text : text.replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase())
}

export function uniqueTitle(chats: Pick<Chat, 'id' | 'name'>[], id: string, base: string) {
  const key = (name: string) => name.trim().normalize('NFC').toLowerCase()
  const used = new Set(chats.filter((c) => c.id !== id).map((c) => key(c.name)))
  let candidate = base
  for (let n = 2; used.has(key(candidate)); n++) candidate = base + ' ' + n
  return candidate
}

// A title suggested after a slow reply must never undo a manual rename.
export function nameSession(chats: Chat[], chat: Chat, ...choices: string[]) {
  if (chat.renamed) return
  for (const choice of choices) {
    const title = chatTitle(choice)
    if (title !== 'New chat') {
      chat.name = uniqueTitle(chats, chat.id, title)
      return
    }
  }
}
