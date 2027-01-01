import { InlineError } from './InlineError'
import { ReviewPreview, ReviewEmpty } from './ReviewPreview'
import { WorktreeDiff } from './WorktreeDiff'
import { useEffect, useRef, useState } from 'react'
import {
  GitBranch,
  Files,
  PanelsTopLeft,
  ChevronLeft,
  ChevronRight,
  GitPullRequest,
  Columns2,
  ArrowRight,
  RefreshCw,
  Undo2,
  CircleCheck,
  FolderOpen,
  ExternalLink,
  Images,
} from 'lucide-react'
import type { Review } from '../desktop/worktree'
import { Btn } from './ui'
import { cleanError } from './store'

export function Reference({
  run,
  designKey,
  source,
  sourceError,
  selected = 0,
  onSelect,
}: {
  run: Pick<Review, 'references' | 'id'>
  designKey: string
  source?: string
  sourceError?: string
  selected?: number
  onSelect?: (index: number) => void
}) {
  const [page, setIndex] = useState(Math.max(0, selected))
  const index = onSelect ? selected : page
  const select = (i: number) => {
    setIndex(i)
    onSelect?.(i)
  }
  const [html, setHtml] = useState('')
  const [error, warn] = useState('')
  const stage = useRef<HTMLDivElement>(null)
  const [scale, resize] = useState(1)
  const frame = run.references[index]
  useEffect(() => {
    let stale = false
    setHtml('')
    warn('')
    if (source !== undefined) return
    window.studio
      .implementationReference(designKey, run.id, index)
      .then((text) => {
        if (!stale) setHtml(text)
      })
      .catch((e) => {
        if (!stale) warn(cleanError(e))
      })
    return () => {
      stale = true
    }
  }, [designKey, run.id, index, source])
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: r }]) =>
      resize(Math.min(r.width / frame.w, r.height / frame.h, 1)),
    )
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [frame.w, frame.h])
  return (
    <>
      <div className="impl-stage impl-reference" ref={stage}>
        {sourceError || error ? (
          <div role="alert">{sourceError || error}</div>
        ) : (source ?? html) ? (
          <div style={{ width: frame.w * scale, height: frame.h * scale }}>
            <iframe
              title="Original design"
              sandbox=""
              referrerPolicy="no-referrer"
              tabIndex={-1}
              width={frame.w}
              height={frame.h}
              style={{ transform: 'scale(' + scale + ')' }}
              srcDoc={source ?? html}
            />
          </div>
        ) : (
          <ReviewEmpty pending heading="Opening design…">
            {frame.name}
          </ReviewEmpty>
        )}
      </div>
      <div className="impl-capture impl-meta">
        <span>
          {frame.name} · {frame.w} × {frame.h}
        </span>
        {run.references.length > 1 && (
          <div className="impl-pages">
            <Btn title="Previous reference" disabled={!index} onClick={() => select(index - 1)}>
              <ChevronLeft />
            </Btn>
            {index + 1} / {run.references.length}
            <Btn
              title="Next reference"
              disabled={index === run.references.length - 1}
              onClick={() => select(index + 1)}
            >
              <ChevronRight />
            </Btn>
          </div>
        )}
        <small>{Math.round(scale * 100)}%</small>
      </div>
    </>
  )
}

// Keep unsent copy in memory while switching design tabs. Recheck the
// destination and credentials every time the user prepares to publish.
type Edits = { title?: string; body?: string }
const drafts = new Map<string, Edits>()

function HostMark({ lab }: { lab: boolean }) {
  if (!lab) return <i className="impl-github" aria-hidden="true" />
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="impl-gitlab">
      <path
        fill="#E24329"
        d="M12 22 1.8 14.5Q.5 13.5 1 11.6l3-9q.3-1 1 0l2.2 6.5h9.6L19 2.6q.7-1 1 0l3 9q.5 1.9-.8 2.9Z"
      />
      <path fill="#FC6D26" d="M12 22 1 11.6l.9-2.5h5.3L12 22l4.8-12.9h5.3l.9 2.5Z" />
      <path fill="#FCA326" d="M12 22 1.8 14.5Q.5 13.5 1 11.6l.9-2.5L12 22 22.1 9.1l.9 2.5q.5 1.9-.8 2.9Z" />
    </svg>
  )
}

export function ReviewPanel({
  run: v,
  designKey,
  update,
  reviewRequested,
  primary = v,
  primaryKey = designKey,
  updatePrimary = update,
  locked,
  lock,
}: {
  run: Review
  designKey: string
  update: (v: Review) => void
  reviewRequested?: boolean
  primary?: Review
  primaryKey?: string
  updatePrimary?: (v: Review) => void
  locked: boolean
  lock: (busy: boolean) => void
}) {
  const [tab, setTab] = useState<'design' | 'preview' | 'compare' | 'changes' | undefined>()
  const launch = /^Run (?:an? (?:Web|iOS|Android) preview|the suggested previews for )/.test(
    primary.turns.at(-1)?.prompt ?? '',
  )
  const current =
    tab ??
    (reviewRequested && v.files.length && !launch
      ? 'changes'
      : primary.references?.length && !primary.images.length && !launch
        ? 'design'
        : 'preview')
  const changes = current === 'changes'
  const [reference, selectReference] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, warn] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [edits, setEdits] = useState<Edits>(() => drafts.get(v.id) ?? {})
  const title = edits.title ?? v.requestDraft?.title ?? v.sessionTitle ?? v.title
  const body = edits.body ?? v.requestDraft?.body ?? ''
  function edit(next: Edits) {
    setEdits(next)
    if (Object.keys(next).length) drafts.set(v.id, next)
    else drafts.delete(v.id)
  }
  const [remote, setRemote] = useState('')
  async function act(action: string, data = '') {
    if (busy || locked) return false
    setBusy(action)
    lock(true)
    warn('')
    // Screenshots, references and the agent conversation belong to the whole
    // session. Git operations use only the selected repository's review.
    const shared = ['capture', 'simulator', 'open-web', 'follow-up'].includes(action)
    let publishing = action === 'publish' || action === 'retry-draft'
    try {
      if (action === 'open-pr') {
        const checked = await window.studio.implementationAction(designKey, v.id, 'prepare')
        if (checked.turns.length !== v.turns.length || checked.repo !== v.repo || checked.base !== v.base)
          throw Error('The review changed. Check the latest changes before opening a pull request.')
        // Keep the editable fallback when GitHub is unavailable or the user
        // has already written a custom title or description.
        if (
          !checked.reviewId ||
          checked.cli !== 'ready' ||
          checked.remoteError ||
          Object.keys(edits).length
        ) {
          update(checked)
          setPreparing(true)
          return true
        }
        data = checked.reviewId
        publishing = true
      }
      if (publishing) update({ ...v, phase: 'publishing' })
      const result = await window.studio.implementationAction(
        shared ? primaryKey : designKey,
        shared ? primary.id : v.id,
        action,
        data,
      )
      if (result.phase === 'published') drafts.delete(result.id)
      if (shared) updatePrimary(result)
      else update(result)
      if (action === 'prepare') setPreparing(true)
      return true
    } catch (e) {
      if (publishing) update(v)
      warn(cleanError(e))
      return false
    } finally {
      setBusy('')
      lock(false)
    }
  }
  const running = v.phase === 'running'
  const host = v.host ?? 'GitHub'
  const lab = host === 'GitLab'
  const short = lab ? 'MR' : 'PR'
  const request = lab ? 'Merge request' : 'Pull request'
  const cli = lab ? 'glab' : 'gh'
  const cliHelp =
    v.cli === 'missing'
      ? 'Install ' + cli + ' and run ' + cli + ' auth login to create drafts in Sorolla.'
      : v.cli !== 'ready'
        ? 'Couldn’t verify ' + host + ' sign-in. Check your connection or run ' + cli + ' auth login.'
        : ''
  const publishable = !!(v.repo && v.base && v.files.length && v.phase === 'ready' && !v.incomplete)
  const editor = changes && preparing && publishable
  const published = v.phase === 'published'
  const retryLabel = v.draft === false ? 'Retry pull request' : 'Retry draft'
  const number = v.requestNumber && (lab ? '!' : '#') + v.requestNumber
  const status = {
    running: 'Implementing',
    ready: v.files.length ? 'Ready for review' : 'No changes',
    failed: 'Run failed',
    stopped: 'Stopped',
    publishing: 'Publishing…',
    published: number ? (v.draft ? 'Draft ' : '') + short + ' ' + number : 'Branch pushed',
  }[v.phase]
  return (
    <div className="implementation impl-review">
      <section>
        <div className="impl-toolbar">
          {v.repo ? (
            <Btn
              className="impl-repo"
              title={'Open ' + v.repo + ' on ' + host}
              disabled={locked}
              onClick={() => act('repository')}
            >
              <HostMark lab={lab} />
              <span>{v.repo}</span>
            </Btn>
          ) : (
            <Btn className="impl-repo" title="Repository connection" onClick={() => setTab('changes')}>
              <GitBranch />
              <span>Local only</span>
            </Btn>
          )}
          <div className="impl-tabs" role="group" aria-label="Review views">
            {!!primary.references?.length && (
              <Btn
                title="Design reference"
                aria-pressed={current === 'design'}
                onClick={() => setTab('design')}
              >
                <PanelsTopLeft />
                Design
              </Btn>
            )}
            <Btn title="Preview" aria-pressed={current === 'preview'} onClick={() => setTab('preview')}>
              <Images />
              Preview{' '}
              {!!primary.images.length && <span className="impl-count">{primary.images.length}</span>}
            </Btn>
            {!!primary.references?.length && !!primary.images.length && (
              <Btn
                title="Compare with design"
                aria-pressed={current === 'compare'}
                onClick={() => setTab('compare')}
              >
                <Columns2 /> Compare
              </Btn>
            )}
            <Btn title="Changes" aria-pressed={changes} onClick={() => setTab('changes')}>
              <Files />
              Changes <span className="impl-count">{v.files.length}</span>
            </Btn>
          </div>
          <small role="status" title={status} aria-label={status} data-phase={v.phase}>
            <span>{status}</span>
          </small>
        </div>
        <ReviewPreview
          v={primary}
          designKey={primaryKey}
          repository={primary.repositories?.length ? v.path.split('/').at(-1) : undefined}
          reference={reference}
          view={current}
          locked={locked}
          busy={busy}
          act={act}
        >
          <Reference run={primary} designKey={primaryKey} selected={reference} onSelect={selectReference} />
        </ReviewPreview>
        {changes && (
          <div className="impl-patch">
            {!v.repo && v.phase === 'ready' && v.base && (
              <div className="impl-pr impl-origin">
                <strong>
                  <GitBranch />
                  Connect GitHub or GitLab
                </strong>
                <small>
                  {v.hasOrigin
                    ? 'This origin needs matching GitHub or GitLab fetch and push URLs. Update it in Git, then refresh.'
                    : 'Add the HTTPS or SSH URL for this repository. All worktrees share this origin.'}
                </small>
                <div className="impl-connect">
                  {!v.hasOrigin && (
                    <input
                      aria-label="GitHub or GitLab repository URL"
                      placeholder="https://github.com/owner/repository"
                      value={remote}
                      disabled={locked}
                      onChange={(e) => setRemote(e.target.value)}
                    />
                  )}
                  <Btn title="Refresh origin" disabled={locked} onClick={() => act('connect')}>
                    Refresh
                  </Btn>
                  {!v.hasOrigin && (
                    <Btn
                      className="primary"
                      title="Add origin"
                      disabled={!remote.trim() || locked}
                      onClick={() => act('connect', remote)}
                    >
                      Add origin
                    </Btn>
                  )}
                </div>
              </div>
            )}
            {!v.base && <p>Start from a named branch to publish a draft.</p>}
            {v.incomplete ? (
              <pre>{v.diff}</pre>
            ) : v.diff ? (
              <WorktreeDiff diff={v.diff} files={v.files} />
            ) : (
              <ReviewEmpty
                pending={running}
                heading={
                  running
                    ? 'Working on the design…'
                    : v.phase === 'ready'
                      ? 'No changes yet'
                      : 'No patch available'
                }
              >
                {running
                  ? 'The reviewed files will appear here when the agent finishes.'
                  : v.phase === 'ready'
                    ? 'Send a follow-up to continue in this worktree.'
                    : 'Open the worktree to inspect the files.'}
              </ReviewEmpty>
            )}
          </div>
        )}
      </section>
      {editor && (
        <div className="impl-pr impl-editor" aria-label={'Draft ' + request.toLowerCase()} role="group">
          <div className="impl-editor-summary">
            <strong>
              <HostMark lab={lab} />
              Draft {request.toLowerCase()}
            </strong>
            <small className={'impl-auth' + (!cliHelp && !v.remoteError ? ' connected' : '')} role="status">
              {busy === 'prepare' ? (
                'Checking…'
              ) : v.remoteError ? (
                'Check repository'
              ) : cliHelp ? (
                'Git push only'
              ) : (
                <>
                  <CircleCheck /> {host} CLI connected
                </>
              )}
              {!v.remoteError && (
                <Btn
                  title={'Recheck ' + host + ' sign-in'}
                  disabled={locked}
                  onClick={() => act('prepare')}
                >
                  <RefreshCw className={busy === 'prepare' ? 'spin' : ''} />
                </Btn>
              )}
            </small>
          </div>
          <div className="impl-destination">
            <span title={v.repo}>{v.repo}</span>
            <GitBranch />
            <code title={v.branch}>{v.branch}</code>
            <ArrowRight />
            <code title={v.base}>{v.base}</code>
          </div>
          {v.remoteError ? (
            <InlineError message={v.remoteError} />
          ) : cliHelp ? (
            <small className="impl-cli-help">
              {cliHelp} You can also push and finish on {host}.
            </small>
          ) : null}
          <div className="impl-editor-fields">
            <div className="impl-field-title">
              Title
              {v.requestDraft &&
                (Object.keys(edits).length ? (
                  <Btn title="Restore agent draft" disabled={locked} onClick={() => edit({})}>
                    <Undo2 /> Restore agent draft
                  </Btn>
                ) : (
                  <small>Suggested by {v.agent}</small>
                ))}
            </div>
            <input
              autoFocus
              aria-label={request + ' title'}
              placeholder={request + ' title'}
              maxLength={180}
              disabled={locked}
              value={title}
              onChange={(e) => edit({ ...edits, title: e.target.value })}
            />
            <div className="impl-field-title">Description</div>
            <textarea
              aria-label={request + ' description'}
              placeholder="Describe the changes and how you checked them"
              rows={3}
              maxLength={2000}
              disabled={locked}
              value={body}
              onChange={(e) => edit({ ...edits, body: e.target.value })}
            />
          </div>
        </div>
      )}
      {published && !number && (
        <div className="impl-pr impl-pushed" role="status">
          <strong>
            <GitBranch /> Branch pushed to {host}
          </strong>
          <small>
            {cliHelp}{' '}
            {lab
              ? 'Finish on GitLab'
              : v.draft === false
                ? 'Finish on GitHub'
                : 'Choose “Create draft pull request” on GitHub'}{' '}
            or retry here. Retrying checks for an existing {short} first and won’t push again.
          </small>
        </div>
      )}
      {(error || v.error) && <InlineError message={error || v.error!} />}
      <footer>
        <Btn
          className="impl-location"
          title="Reveal worktree in Finder"
          disabled={!!busy || locked}
          onClick={() => act('folder')}
        >
          <FolderOpen />
          <span title={v.path}>{editor ? 'Worktree' : v.branch + ' → ' + (v.base || 'HEAD')}</span>
        </Btn>
        <div className="grow" />
        {editor && (
          <small className="impl-action-copy">
            {v.files.length} {v.files.length === 1 ? 'file' : 'files'} · {host}
          </small>
        )}
        {v.phase === 'publishing' ? (
          <small role="status">
            {v.pushed
              ? 'Checking for an existing request…'
              : busy === 'open-pr'
                ? 'Opening pull request…'
                : 'Publishing to ' + host + '…'}
          </small>
        ) : published && v.url ? (
          <>
            {!number && (
              <Btn title={retryLabel + ' creation'} disabled={locked} onClick={() => act('retry-draft')}>
                {busy === 'retry-draft' ? 'Checking…' : retryLabel}
              </Btn>
            )}
            <Btn title={'Open ' + host} disabled={locked} className="primary" onClick={() => act('open')}>
              {number ? 'Open ' + short + ' ' + number : 'Finish on ' + host}
              <ExternalLink />
            </Btn>
          </>
        ) : publishable && changes ? (
          preparing ? (
            <>
              <Btn title="Back to diff" disabled={locked} onClick={() => setPreparing(false)}>
                Back
              </Btn>
              {v.remoteError ? (
                <Btn
                  title="Retry repository check"
                  disabled={locked}
                  className="primary"
                  onClick={() => act('prepare')}
                >
                  <RefreshCw /> Retry connection
                </Btn>
              ) : (
                <Btn
                  title={cliHelp ? 'Push branch' : 'Push and create draft ' + short}
                  disabled={locked || !title.trim() || !v.reviewId}
                  className="primary"
                  onClick={() =>
                    act('publish', JSON.stringify({ reviewId: v.reviewId, title: title.trim(), body }))
                  }
                >
                  <GitPullRequest />
                  {busy === 'publish'
                    ? 'Publishing…'
                    : cliHelp
                      ? 'Push branch'
                      : 'Push & create draft ' + short}
                </Btn>
              )}
            </>
          ) : (
            <Btn
              className="primary"
              disabled={locked}
              title={lab ? 'Prepare merge request' : 'Open pull request'}
              onClick={() => act(lab ? 'prepare' : 'open-pr')}
            >
              <GitPullRequest />
              {busy ? 'Checking ' + host + '…' : lab ? 'Prepare MR' : 'Open pull request'}
            </Btn>
          )
        ) : !changes && v.phase === 'ready' && (!!v.files.length || !v.repo) ? (
          <Btn title="Review changes" className="primary" onClick={() => setTab('changes')}>
            <Files /> Review changes
          </Btn>
        ) : null}
      </footer>
    </div>
  )
}
