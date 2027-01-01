import { useEffect, useRef } from 'react'
import { Check, ChevronDown, FolderGit2, FolderOpen, GitBranch, Plus, X } from 'lucide-react'
import { InlineError } from './InlineError'
import { Artwork } from './Canvas'
import type { Board, Asset } from './model'
import { Btn } from './ui'

export type CodingProject = {
  folder: string
  repo?: Awaited<ReturnType<typeof window.studio.implementationRepo>>
}

export function Setup({
  chooseAndStart,
  worktreeOnly,
  fullAccess,
  setFullAccess,
  projects,
  pick,
  changeBase,
  remove,
  busy,
  checking,
  frames,
  title,
}: {
  chooseAndStart: boolean
  worktreeOnly: boolean
  fullAccess: boolean
  setFullAccess: (value: boolean) => void
  projects: CodingProject[]
  pick: () => void
  changeBase: (index: number, base: string) => void
  remove: (index: number) => void
  busy: boolean
  checking: boolean
  frames: number
  title: string
}) {
  const hasGit = !!projects[0]?.repo
  const terminal = !!projects.length && !hasGit
  return (
    <div className="cp-empty implementation coding-options">
      <h3>{title}</h3>
      <section className="coding-projects" aria-label="Projects">
        {projects.map(({ folder, repo }, i) => {
          const label = repo?.repo || folder.split('/').pop() || folder
          const split = label.lastIndexOf('/') + 1
          const Icon = repo ? FolderGit2 : FolderOpen
          return (
            <div className="coding-project" key={folder}>
              <Icon aria-hidden="true" />
              <span className="coding-name" title={folder}>
                {split > 0 && <span>{label.slice(0, split)}</span>}
                <strong>{label.slice(split)}</strong>
              </span>
              <Btn title={'Remove ' + label} onClick={() => remove(i)} disabled={busy || checking}>
                <X />
              </Btn>
              {repo && (
                <div className="coding-worktree">
                  New worktree from
                  <label className="coding-branch">
                    <GitBranch aria-hidden="true" />
                    <span>{repo.base || repo.sha.slice(0, 7)}</span>
                    <ChevronDown aria-hidden="true" />
                    <select
                      aria-label={'Base branch for ' + label}
                      aria-description="The agent starts in a new worktree. Uncommitted edits stay in your folder."
                      title={(repo.base || 'Detached HEAD') + ' · ' + repo.sha}
                      value={repo.base}
                      disabled={busy || checking}
                      onChange={(e) => changeBase(i, e.currentTarget.value)}
                    >
                      {(repo.branches ?? [repo]).map(({ base, sha }) => (
                        <option key={base} value={base}>
                          {base || 'Detached HEAD · ' + sha.slice(0, 7)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </div>
          )
        })}
        {!terminal && projects.length < 4 && (
          <Btn
            className="coding-choose"
            title={hasGit ? 'Add repository' : 'Choose project folder'}
            aria-description={
              chooseAndStart && !hasGit
                ? 'Select a trusted Git repository to start implementation in a new worktree.'
                : worktreeOnly
                  ? 'Select a trusted Git repository for a new worktree.'
                  : 'Select up to four trusted Git repositories. The agent can run project commands. A regular folder opens in Terminal.'
            }
            disabled={checking || busy}
            onClick={pick}
          >
            {hasGit ? <Plus /> : <FolderOpen />}
            {checking
              ? 'Checking folder…'
              : hasGit
                ? 'Add repository'
                : chooseAndStart
                  ? 'Choose repository & start'
                  : 'Choose repository'}
          </Btn>
        )}
      </section>
      {(hasGit || chooseAndStart) && (
        <div className="coding-hint">
          <label className="coding-access">
            <input
              type="checkbox"
              checked={fullAccess}
              disabled={busy || checking}
              onChange={(e) => setFullAccess(e.target.checked)}
              aria-describedby="coding-access-note"
            />
            Full access
          </label>
          <div id="coding-access-note">
            {fullAccess
              ? 'The agent can run commands and access files outside the worktree without asking. '
              : 'Some installs and previews may need permission. '}
            Uncommitted changes stay in your folder.
          </div>
        </div>
      )}
      {terminal && (
        <p className="coding-hint">
          Terminal edits this folder directly. Choose a Git repository for previews and code review.
        </p>
      )}
      {!frames && <InlineError message="Select at least one frame to implement." />}
      {projects.some((p) => p.repo && !p.repo.base) && (
        <InlineError message="Start from a named branch to publish a draft." />
      )}
    </div>
  )
}

export function FrameStrip({
  boards,
  assets,
  index,
  focus,
  included,
  toggle,
  busy,
}: {
  boards: Board[]
  assets: Asset[]
  index: number
  focus: (index: number) => void
  included: Set<string>
  toggle: (id: string) => void
  busy: boolean
}) {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = strip.current
    const active = row?.children[index] as HTMLElement | undefined
    if (!active || !row) return
    const left = active.offsetLeft - row.scrollLeft
    if (left < 0 || left + active.offsetWidth > row.clientWidth)
      row.scrollLeft = active.offsetLeft + (active.offsetWidth - row.clientWidth) / 2
  }, [index])
  return (
    <div className="impl-frame-strip" role="group" aria-label="Frames to implement" ref={strip}>
      {boards.map((board, i) => {
        const on = included.has(board.id)
        return (
          <div key={board.id} className="coding-frame" data-selected={on} data-active={index === i}>
            <Btn
              title={'Preview frame ' + (i + 1) + ' · ' + board.name}
              className="coding-thumb"
              aria-current={index === i}
              onClick={() => focus(i)}
            >
              <Artwork b={board} assets={assets} />
              <span>
                {i + 1}. {board.name}
              </span>
            </Btn>
            <Btn
              className="coding-check"
              title={'Include frame ' + (i + 1) + ' · ' + board.name}
              role="checkbox"
              aria-checked={on}
              disabled={busy}
              onClick={() => {
                focus(i)
                toggle(board.id)
              }}
            >
              {on && <Check strokeWidth={3} />}
            </Btn>
          </div>
        )
      })}
    </div>
  )
}
