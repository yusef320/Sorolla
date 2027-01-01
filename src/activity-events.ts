import type { ActivityEvent } from './provider-options'

// Keep phase boundaries in order. Streaming snapshots replace their own row.
// Only measure durations observed here, never estimate model progress.
export function recordActivity(events: ActivityEvent[], incoming: ActivityEvent, limit = 100) {
  const index = incoming.id ? events.findIndex((e) => e.id === incoming.id) : -1
  const previous = events[index]
  const now = Date.now()
  if (previous?.id === 'phase' && previous.label !== incoming.label) {
    if (events.length < limit - 3)
      events[index] = {
        ...previous,
        id: undefined,
        state: 'done',
        durationMs: now - (previous.started ?? now),
      }
    else events.splice(index, 1)
  } else if (previous) {
    const started = previous.started
    events[index] = started
      ? { ...incoming, started, durationMs: incoming.state === 'running' ? undefined : now - started }
      : incoming
    return
  }
  if (events.length < limit)
    events.push(incoming.state === 'running' ? { ...incoming, started: now } : incoming)
}
