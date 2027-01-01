import type { Board, Chat, Design } from './model'

// Only the current composer message can authorize this action. The model
// cannot supply a path, command, prompt, permission level or publication flag.
export function codingIntent(text: string) {
  const request = text.trim().toLowerCase().replace(/\s+/g, ' ')
  if (
    !request ||
    request.length > 7600 ||
    /\b(?:don't|don’t|do not|never|instead of|without|avoid|example|explain|hypothetically|how to|if|unless|not yet|wait)\b/.test(
      request,
    )
  )
    return
  const task = request
    .replace(
      /^(?:(?:please|pls|plz|now|also|then|and|can you|can u|could you|would you|i want you to|let’s|let's)[, ]+)+/,
      '',
    )
    .replace(/^take (?:this|the current) (?:design|website|page|layout) and /, '')
  if (
    /^(?:open|create|make|prepare|raise|submit|start|draft|send|turn (?:this|these changes) into) (?:me )?(?:(?:a|an|the|new|draft|github|gitlab) )*(?:pr|mr|pull request|merge request)\b(?! (?:#?\d+|button|icon|page|screen|template|example|mockup|dialog|flow|link|description|title|design|ui|for review only)\b)/.test(
      task,
    )
  )
    return 'review'
  if (/^(?:start|begin|run) (?:the )?implementation\b/.test(task)) return 'implementation'
  if (
    /^(?:turn|convert) (?:this|the current) (?:design|website|page|layout) into (?:working |production |responsive )?code\b/.test(
      task,
    ) ||
    /^(?:open|create|start|launch|run) (?:(?:a|the|new) )*(?:coding (?:chat|session|agent)|code session|implementation (?:chat|session)|worktree)\b/.test(
      task,
    ) ||
    /^(?:implement|code) (?:this|these|it|the (?:current |latest )?(?:changes|design|screens|layout|frames))\b/.test(
      task,
    ) ||
    /^(?:build|apply|implement|code) .{1,100}\b(?:in|into|on) (?:my |the |this |our |a |an |linked |new )*(?:repo|repository|codebase|worktree|project)\b/.test(
      task,
    )
  )
    return 'implementation'
}

// Only applied requests from the originating design can accompany the frame
// snapshot. Never forward a transcript, assistant prose or file attachments.
export function designContext(design: Design, included: ReadonlySet<string>, source?: Chat) {
  const requests: string[] = []
  if (source) {
    const { messages, historyThrough = 0 } = source
    for (let i = messages.length - 1; i > historyThrough && requests.length < 5; i--) {
      const result = messages[i]
      const user = messages[i - 1]
      if (result.role !== 'assistant' || !result.applied || result.skipped || user.role !== 'user') continue
      const whole =
        included.size === design.frames.length &&
        (result.creation?.id === design.id || result.revisedDesign === design.id)
      if (!whole && !result.proposals?.some((p) => included.has(p.frame))) continue
      const request = user.text.trim().slice(0, 500)
      if (request) requests.unshift(request)
    }
  }
  return { kind: design.kind, name: design.name.slice(0, 150), requests }
}

// A saved coding draft is never permission to start a process. Only the
// freshly-created in-memory chat receives a one-shot launch request.
type Launch = {
  prompt: string
  project: string
  frames: Board[]
  provider: Chat['provider']
  model: string
  profile: string
  identity?: string
}
export const codingLaunches = new WeakMap<NonNullable<Chat['coding']>, Launch>()
