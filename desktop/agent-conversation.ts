import { recordActivity } from '../src/activity-events'
import { activityReporter } from './providers'
import type { ActivityEvent } from '../src/provider-options'
import type { Implementation } from './implementation'

export type CodingTurn = {
  publication?: boolean
  prompt: string
  started: number
  duration?: number
  activity: ActivityEvent[]
  messages: string[]
  error?: string
}

// Revisions describe public updates, including activity flushed by timers.
// Leave ignored records, private output and repeated snapshots out of IPC.
const revisions = new WeakMap<CodingTurn, number>()
export const turnRevision = (turn: CodingTurn) => revisions.get(turn) ?? 0

// Persist only user-facing text and the same sanitized operations shown in studio chat.
export function codingStream(agent: Implementation['agent'], turn: CodingTurn) {
  const changed = () => revisions.set(turn, turnRevision(turn) + 1)
  const events = activityReporter((event) => {
    // Codex exposes public summaries in its JSON stream. Other coding
    // sessions do not explicitly request summarized thinking.
    if (event.kind === 'thought' && agent !== 'Codex') return
    recordActivity(turn.activity, event, 200)
    changed()
  })
  let lastId = ''
  let failure = ''
  function message(text: unknown, id = '') {
    if (typeof text !== 'string' || !text.trim()) return
    const value = text.slice(-16000)
    const replace = lastId && lastId === id
    lastId = id
    if (turn.messages.at(-1) === value) return
    if (replace) turn.messages[turn.messages.length - 1] = value
    else turn.messages.push(value)
    if (turn.messages.length > 40) turn.messages.shift()
    changed()
  }
  function read(row: string) {
    let data
    try {
      data = JSON.parse(row)
    } catch {
      return
    }
    if (!data || typeof data !== 'object') return
    events.report(agent, data)
    if (agent === 'Codex') {
      if (data.item?.type === 'agent_message' && ['item.updated', 'item.completed'].includes(data.type))
        message(data.item.text, data.item.id)
      if (data.type === 'turn.failed')
        failure = String(data.error?.message || 'Codex could not finish this request.')
    } else if (agent === 'Claude') {
      if (data.type === 'assistant' && Array.isArray(data.message?.content))
        for (const block of data.message.content) if (block?.type === 'text') message(block.text)
      if (data.type === 'result') {
        if (data.is_error) failure = String(data.result || 'Claude could not finish this request.')
        else message(data.result)
      }
    } else {
      if (data.event === 'step_update' && data.step_update?.step_type === 'agent_response') {
        const id = 'response-' + data.step_update.step_index
        const delta = data.step_update.text_delta
        if (typeof delta === 'string')
          message((lastId === id ? turn.messages.at(-1) || '' : '') + delta, id)
      }
      if (data.event === 'result') {
        if (data.result?.status !== 'SUCCESS')
          failure = String(data.result?.error || 'Gemini could not finish this request.')
        else message(data.result.response, lastId)
      }
      if (data.type === 'message' && data.role === 'assistant' && typeof data.content === 'string')
        message(
          (data.delta && lastId === 'gemini' ? turn.messages.at(-1) || '' : '') + data.content,
          'gemini',
        )
    }
  }
  function line(row: string) {
    try {
      read(row)
    } catch {
      /* Ignore incomplete provider records. */
    }
  }
  return {
    line,
    finish(stopped: boolean, failed: boolean) {
      events.finish(
        stopped ? 'Request stopped' : failed || failure ? 'Request failed' : 'Finished',
        failed || failure ? 'error' : 'done',
      )
      return failure.slice(0, 600)
    },
  }
}
