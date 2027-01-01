import { randomUUID } from 'node:crypto'
import { recordActivity } from '../src/activity-events'
import type { ActivityEvent, Provider } from '../src/provider-options'

type Reporter = {
  report(provider: Provider, data: unknown): void
  finish(label: string, state: 'done' | 'error'): void
}
type Child = {
  event: ActivityEvent & { worker: NonNullable<ActivityEvent['worker']> }
  reporter: Reporter
}

// Provider thread and tool IDs are only meaningful inside one CLI invocation.
// Give each worker a separate UI identity across turns, including saved chats.
export function nativeWorkers(
  emit: (event: ActivityEvent) => void,
  makeReporter: (emit: (event: ActivityEvent) => void) => Reporter,
) {
  const children = new Map<string, Child>()
  const tasks = new Map<string, string>()
  function publish({ event }: Child) {
    emit({ ...event, worker: { ...event.worker, events: [...event.worker.events] } })
  }
  function open(key: string, provider: Provider) {
    const found = children.get(key)
    if (found) return found
    if (!key || children.size >= 32) return
    const worker: NonNullable<ActivityEvent['worker']> = {
      provider,
      native: children.size + 1,
      model: '',
      task: 'Agent ' + (children.size + 1),
      planning: false,
      started: Date.now(),
      events: [],
    }
    const child: Child = {
      event: { kind: 'worker', id: randomUUID(), label: provider, state: 'running', worker },
      reporter: makeReporter((step) => {
        if (step.kind === 'model') worker.model = step.label
        recordActivity(worker.events, step, 48)
        publish(child)
      }),
    }
    children.set(key, child)
    publish(child)
    return child
  }
  function finishChild(child: Child, failure?: string, report?: unknown) {
    const { event } = child
    if (event.state !== 'running') return
    event.state = failure ? 'error' : 'done'
    event.worker.duration = Date.now() - event.worker.started
    event.worker.failure = failure
    if (!failure && typeof report === 'string') event.worker.report = report.trim().slice(0, 6000)
    child.reporter.finish(
      failure || (event.worker.unconfirmed ? 'No final status reported' : 'Completed'),
      event.state,
    )
  }
  // Only surface the intentional public title. A delegation prompt can contain
  // the entire workspace, and must never be copied into activity history.
  function title(child: Child, prompt: unknown) {
    const label = typeof prompt === 'string' && prompt.match(/^\[Task: ([^\]\r\n]{1,80})\]/)?.[1]?.trim()
    if (label && label !== child.event.worker.task) {
      child.event.worker.task = label
      publish(child)
    }
  }
  function codex(data: any) {
    const item = data.item
    if (item?.type !== 'collab_tool_call') return false
    const states = item.agents_states ?? {}
    const ids = new Set<unknown>([
      ...(Array.isArray(item.receiver_thread_ids) ? item.receiver_thread_ids : []),
      ...Object.keys(states),
    ])
    const spawn = item.tool === 'spawn_agent'
    const pending = 'spawn:' + item.id
    if (!ids.size && spawn && item.id) {
      const child = open(pending, 'Codex')
      if (child) title(child, item.prompt)
      if (child && data.type === 'item.completed') finishChild(child, 'Couldn’t start this agent.')
      return true
    }
    for (const id of ids) {
      if (typeof id !== 'string' || !id || id === item.sender_thread_id) continue
      const key = 'thread:' + id
      const starting = spawn && children.get(pending)
      if (starting && !children.has(key)) {
        children.delete(pending)
        children.set(key, starting)
      }
      const child = open(key, 'Codex')
      if (!child) continue
      if (spawn || item.tool === 'followup_task') title(child, item.prompt)
      const state = states[id]
      if (child.event.state !== 'running') {
        if (
          !['send_input', 'followup_task', 'send_message'].includes(item.tool) ||
          data.type !== 'item.started'
        )
          continue
        child.event.state = 'running'
        const w = child.event.worker
        w.duration = w.failure = w.report = undefined
      }
      if (state?.status === 'completed') finishChild(child, undefined, state.message)
      else if (['interrupted', 'shutdown'].includes(state?.status)) finishChild(child, 'Stopped')
      else if (['errored', 'not_found'].includes(state?.status) || (spawn && item.status === 'failed'))
        finishChild(child, 'Couldn’t complete this task.')
      else if (['close_agent', 'interrupt_agent'].includes(item.tool) && item.status === 'completed')
        finishChild(child, 'Stopped')
      else {
        const label =
          state?.status === 'pending_init'
            ? 'Starting'
            : item.tool === 'followup_task'
              ? 'Following up'
              : 'Working'
        recordActivity(child.event.worker.events, { kind: 'status', id: 'phase', label, state: 'running' })
        publish(child)
      }
    }
    return true
  }
  function claude(data: any) {
    if (data.parent_tool_use_id) {
      const child = children.get(data.parent_tool_use_id)
      if (child?.event.state === 'running')
        child.reporter.report('Claude', { ...data, parent_tool_use_id: null })
      return true
    }
    const block = data.event?.content_block
    function agent(b: any) {
      if (b?.type !== 'tool_use' || !['Agent', 'Task'].includes(b.name) || typeof b.id !== 'string')
        return false
      const child = open(b.id, 'Claude')
      if (child) title(child, b.input?.prompt)
      return true
    }
    if (agent(block)) return true
    if (
      data.type === 'system' &&
      ['task_started', 'task_progress', 'task_notification'].includes(data.subtype)
    ) {
      const key = data.tool_use_id || tasks.get(data.task_id)
      if (typeof key !== 'string') return false
      const child =
        children.get(key) ?? (data.task_type === 'local_agent' ? open(key, 'Claude') : undefined)
      if (!child) return false
      if (data.task_id) tasks.set(data.task_id, key)
      if (data.subtype === 'task_notification')
        finishChild(
          child,
          data.status === 'completed'
            ? undefined
            : data.status === 'stopped'
              ? 'Stopped'
              : 'Couldn’t complete this task.',
          data.summary,
        )
      else if (child.event.state === 'running') {
        if (typeof data.description === 'string' && data.description.trim())
          child.event.worker.task = data.description.trim().slice(0, 160)
        if (data.usage?.total_tokens)
          recordActivity(child.event.worker.events, {
            kind: 'status',
            id: 'phase',
            state: 'running',
            label: 'Working',
            detail: Number(data.usage.total_tokens).toLocaleString() + ' tokens',
          })
        publish(child)
      }
      return true
    }
    if (data.type === 'tool_progress' && children.has(data.tool_use_id)) return true
    if (Array.isArray(data.message?.content)) {
      for (const b of data.message.content) {
        if (agent(b)) continue
        if (b?.type !== 'tool_result') continue
        const child = children.get(b.tool_use_id)
        if (!child || data.tool_use_result?.status === 'async_launched' || data.tool_use_result?.isAsync)
          continue
        const report = Array.isArray(b.content)
          ? b.content
              .filter((part: any) => part?.type === 'text')
              .map((part: any) => part.text)
              .join('\n')
          : b.content
        if (typeof report === 'string' && report.startsWith('Async agent launched')) continue
        const clean = typeof report === 'string' ? report.split(/\n(?:agentId:|<usage>)/, 1)[0] : undefined
        finishChild(child, b.is_error ? 'Couldn’t complete this task.' : undefined, clean)
      }
    }
    return false
  }
  return {
    codex,
    claude,
    owns: (id: string) => children.has(id),
    finish(stopped: boolean) {
      for (const child of children.values()) {
        if (child.event.state !== 'running') continue
        if (stopped) finishChild(child, 'Stopped')
        else {
          child.event.worker.unconfirmed = true
          finishChild(child)
        }
      }
    },
  }
}
