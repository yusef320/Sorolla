import type { Review } from '../desktop/worktree'

export const implementationTurns = (v: Review) => v.turns.filter((turn) => !turn.publication).length

export type ReviewCursor = {
  id: string
  phase: 'running' | 'publishing'
  turns: number
  repository?: string
  pushed?: string
  revision?: number
  statusOnly?: boolean
}

// A publication runs in one checkout but updates the shared conversation.
// The primary checkout may already be ready or published while a sibling runs.
export function reviewCursor(view: Review): ReviewCursor | undefined {
  const { id, phase, turns, pushed } = view
  if (phase === 'running' || phase === 'publishing') return { id, phase, turns: turns.length, pushed }
  const sibling = view.repositories?.find((repo) => repo.phase === 'publishing' || repo.phase === 'running')
  if (sibling)
    return {
      id,
      phase: sibling.phase === 'publishing' ? 'publishing' : 'running',
      turns: turns.length,
      repository: sibling.key,
      pushed: sibling.pushed,
    }
}
