import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { original } from 'immer'
import { codingLaunches, designContext } from './coding-handoff'
import { codingSource } from './model'
import { preferences } from './preferences'
import { folderChatSearch } from './related-chats'
import type { Review } from '../desktop/worktree'
import { implementationTurns, reviewCursor, type ReviewCursor } from './review-progress'
import { knownProvider } from './provider-status'
import { ReviewPanel, Reference, lastRepository, usePublicationCheck } from './ReviewPanel'
import { PanelsTopLeft, GitBranch, ExternalLink, FolderGit2, RefreshCw } from 'lucide-react'
import { Setup, FrameStrip, type CodingProject } from './CodingSetup'
import { effectiveModel, type TurnOptions } from './provider-options'
import { recentModels, rememberModel } from './recent-models'
import { Btn } from './ui'
import type { Chat, Board, Asset } from './model'
import { publicationURL, type Publication } from './git-host'
import { renderFrames, renderHTML } from './html'
import { ChatPanel } from './ChatPanel'
import { QueueDock } from './CommentQueue'
import {
  advanceCodingQueue,
  editCodingMessage,
  moveCodingMessage,
  pauseCodingQueue,
  pinCodingAccount,
  publishing,
  queueCodingMessage,
  removeCodingMessage,
  useCodingQueue,
} from './coding-queue'
import { reviewDraft } from './dispatch'
import { cleanError, update, current, fail } from './store'
import { nameSession } from './session-title'
import { Mark, useProviderInfo } from './HarnessMark'
import { harnessLabel, suggestedModels, validModel, requiresModelChoice } from './provider-options'
import { FavoritePicker, modelLabel } from './FavoritePicker'
import './implementation.css'
import './coding-launch.css'

type Agent = import('../desktop/implementation').Implementation['agent']
type Choice = { provider: Agent; model: string; options?: TurnOptions }
// Keep unpublished settings local to the tab. Recheck folder access when it opens.
type CodingDraft = {
  fullAccess: boolean
  frame: string
  included?: string[]
  folders: { folder: string; base?: string }[]
  choice?: Choice
}
const drafts = new Map<string, CodingDraft>()

function withBase(repo: CodingProject['repo'], base?: string) {
  if (base === undefined || repo?.base === base) return repo
  const branch = repo?.branches.find((item) => item.base === base)
  if (!repo || !branch) throw Error('The starting branch is no longer available. Choose the folder again.')
  return { ...repo, ...branch }
}

function publication(value?: Partial<Publication>, branch?: string): Publication | undefined {
  if (!value?.host || !value.repo || !branch) return
  const { host, repo, requestNumber } = value
  const data = { host, repo, requestNumber }
  try {
    publicationURL(data, branch)
    if (requestNumber !== undefined) publicationURL(data)
    return data
  } catch {
    return
  }
}

// A run belongs to its own sidebar thread, even when another design is visible.
const watchers = new Map<string, ReturnType<typeof setTimeout>>()
type Turn = Review['turns'][number]
const views = new Map<
  string,
  {
    signal: AbortSignal
    show: (value?: Review) => void
    progress: (turn: Turn) => void
    warn: (error: string) => void
  }
>()
function record(key: string, v: Review, submitted?: string) {
  views.get(key)?.show(v)
  clearTimeout(watchers.get(key))
  watchers.delete(key)
  const link = v.pushed ? publication(v, v.branch) : undefined
  const repositories = v.repositories?.map(({ name, branch, pushed, host, repo, requestNumber }) => ({
    name,
    branch,
    publication: pushed ? publication({ host, repo, requestNumber }, branch) : undefined,
  }))
  const cursor = reviewCursor(v)
  const phase = cursor?.phase ?? v.phase
  update((state) => {
    for (const project of state.projects)
      for (const w of project.workspaces) {
        const chat = w.chats.find((c) => c.id === key)
        if (!chat?.coding) continue
        // A reopened run may have finished writing the last message without
        // changing phase. Compare saved data without proxying the whole transcript.
        const saved = original(chat.coding)!
        if (
          saved.phase === phase &&
          saved.branch === v.branch &&
          saved.turns?.length === v.turns.length &&
          JSON.stringify(saved.publication) === JSON.stringify(link) &&
          JSON.stringify(saved.repositories) === JSON.stringify(repositories) &&
          JSON.stringify(saved.turns) === JSON.stringify(v.turns)
        )
          return
        if (v.sessionTitle) nameSession(w.chats, chat, v.sessionTitle)
        chat.provider = v.agent
        chat.model = v.model
        chat.options = v.options
        if (submitted && chat.draft.trim() === submitted) chat.draft = ''
        chat.coding = {
          sourceChat: chat.coding.sourceChat,
          reviewRequested: chat.coding.reviewRequested,
          worktreeOnly: chat.coding.worktreeOnly,
          closed: chat.coding.closed,
          branch: v.branch,
          phase,
          turns: v.turns,
          publication: link,
          repositories,
        }
        return
      }
  })
  void advanceCodingQueue(key, v, record)
  if (cursor) watch(key, cursor)
}

// Keep only the cursor alive when switching away from a multi-megabyte patch.
// Background queues need phase changes but not intermediate transcript copies.
function watch(key: string, cursor: ReviewCursor) {
  const delay = () => (views.has(key) ? 250 : 2500)
  const poll = async () => {
    try {
      cursor.statusOnly = !views.has(key)
      const result = await window.studio.implementationReview(key, cursor)
      if (watchers.get(key) !== timer) return
      if (result && 'revision' in result) {
        if (!cursor.statusOnly) cursor.revision = result.revision
        const view = views.get(key)
        if (view) {
          view.warn('')
          if (result.turn) view.progress(result.turn)
        }
        timer = setTimeout(poll, delay())
        watchers.set(key, timer)
        return
      }
      watchers.delete(key)
      if (result && result.id === cursor.id) record(key, result)
      else {
        pauseCodingQueue(key, 'The coding session ended.')
        views.get(key)?.show(undefined)
      }
    } catch {
      if (watchers.get(key) !== timer) return
      views.get(key)?.warn('Couldn’t refresh this run. Retrying…')
      timer = setTimeout(poll, 2500)
      watchers.set(key, timer)
    }
  }
  let timer = setTimeout(poll, delay())
  watchers.set(key, timer)
}

// Streaming activity belongs to the chat. The reference viewer and review
// controls only need to reconcile when the actual review or lock changes.
const StableReview = memo(ReviewPanel)

export function ImplementationChat({
  project,
  designKey,
  name,
  selected,
  sizes,
  close,
  newChat,
  thread,
  chatOpen,
  hideChat,
  rename,
  boards,
  assets,
  count,
  settings,
}: {
  project?: string
  designKey: string
  name: string
  selected: number
  sizes: import('../desktop/worktree').FrameInfo[]
  close: () => void
  newChat: () => void
  thread: Chat
  chatOpen: boolean
  hideChat: () => void
  rename: () => void
  boards: Board[]
  assets: Asset[]
  count: number
  settings: () => void
}) {
  const [handoff] = useState(() => thread.coding && codingLaunches.get(thread.coding))
  const consumed = useRef(false)
  useEffect(() => {
    if (thread.coding) codingLaunches.delete(thread.coding)
  }, [thread.coding])
  const [draft] = useState(() => drafts.get(designKey))
  const [fullAccess, setFullAccess] = useState(draft?.fullAccess ?? false)
  const [frame, focus] = useState(draft?.frame ?? boards[selected]?.id)
  const [subset, include] = useState(draft?.included)
  const included = useMemo(() => {
    const ids = subset && new Set(subset)
    return new Set(boards.filter((b) => !ids || ids.has(b.id)).map((b) => b.id))
  }, [boards, subset])
  function toggle(id: string) {
    const next = new Set(included)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    include(next.size === count ? undefined : [...next])
  }
  const [restoring, restore] = useState(!!thread.coding?.branch)
  const [agents, list] = useState<Agent[]>()
  const [choice, choose] = useState<Choice | undefined>(draft?.choice)
  const [projects, setProjects] = useState<CodingProject[]>([])
  const { folder, repo } = projects[0] ?? {}
  const [run, setRun] = useState<Review>()
  const [progress, setProgress] = useState<Turn>()
  const queue = useCodingQueue(designKey)
  const [secondary, selectRepo] = useState<{ key: string; view: Review }>()
  const [pollError, setPollError] = useState('')
  const [checking, check] = useState(!thread.coding?.branch && !!(draft ? draft.folders.length : project))
  useEffect(() => {
    const lifetime = new AbortController()
    const { signal } = lifetime
    let receivedTurns: number | undefined
    views.set(designKey, {
      signal,
      progress: setProgress,
      show(value) {
        setProgress(undefined)
        setPollError('')
        const turns = value ? implementationTurns(value) : 0
        if (turns !== receivedTurns) selectRepo(undefined)
        receivedTurns = turns
        setRun(value)
      },
      warn: setPollError,
    })
    async function open() {
      try {
        if (thread.coding?.branch) {
          const v = await window.studio.implementationReview(designKey)
          if (!v || signal.aborted || receivedTurns !== undefined) return
          const previous = !reviewCursor(v) ? lastRepository(v) : undefined
          const sibling = previous
            ? await window.studio.implementationReview(previous.key).catch(() => undefined)
            : undefined
          if (signal.aborted || receivedTurns !== undefined) return
          record(designKey, v)
          if (
            previous &&
            sibling?.id === previous.id &&
            sibling.branch === previous.branch &&
            implementationTurns(sibling) === implementationTurns(v)
          )
            selectRepo({ key: previous.key, view: sibling })
          return
        }
        const folders: CodingDraft['folders'] = draft?.folders ?? (project ? [{ folder: project }] : [])
        const inspected = await Promise.all(
          folders.map(async ({ folder, base }) => ({
            folder,
            repo: withBase(await window.studio.implementationRepo(folder, designKey), base),
          })),
        )
        if (signal.aborted) return
        if ((thread.coding?.worktreeOnly || inspected.length > 1) && inspected.some((p) => !p.repo))
          throw Error('Choose an available Git repository to start in a worktree.')
        if (draft || inspected[0]?.repo) setProjects(inspected)
      } catch (e) {
        if (!signal.aborted) warn(cleanError(e))
      } finally {
        if (!signal.aborted) {
          restore(false)
          check(false)
        }
      }
    }
    void open()
    return () => {
      lifetime.abort()
      views.delete(designKey)
    }
  }, [designKey])
  const { info, pending, error: providerError, refresh } = useProviderInfo()
  useEffect(() => {
    if (thread.coding?.branch) drafts.delete(designKey)
    else if (!checking)
      drafts.set(designKey, {
        fullAccess,
        frame,
        included: subset,
        folders: projects.map(({ folder, repo }) => ({ folder, base: repo?.base })),
        choice,
      })
  }, [thread.coding?.branch, designKey, frame, subset, projects, choice, checking, fullAccess])
  const codingInfo = useMemo(
    () =>
      Object.fromEntries(
        (agents ?? []).map((provider) => [
          provider,
          {
            ...info[provider],
            available: !!info[provider]?.available,
            models: suggestedModels(provider, info[provider]?.models).filter(
              (id) => validModel(provider, id) && !requiresModelChoice(provider, id),
            ),
          },
        ]),
      ),
    [agents, info],
  )
  const activeFrame = useMemo(
    () =>
      Math.max(
        0,
        boards.findIndex((b) => b.id === frame),
      ),
    [boards, frame],
  )
  const setFrame = (i: number) => focus(boards[i].id)
  const board = boards[activeFrame]
  const hasRun = !!run || restoring
  const { reference, previewError } = useMemo(() => {
    if (hasRun) return {}
    try {
      return { reference: renderHTML(board, assets, false) }
    } catch (error) {
      return { reference: '', previewError: cleanError(error) }
    }
  }, [hasRun, board, assets])
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [agentError, setAgentError] = useState('')
  useEffect(() => {
    if (thread.coding?.branch) return
    let stale = false
    window.studio
      .installedAgents()
      .then((names) => {
        if (stale) return
        setAgentError('')
        list(names)
      })
      .catch((e) => {
        if (!stale) setAgentError(cleanError(e))
      })
    return () => {
      stale = true
    }
  }, [info, pending, thread.coding?.branch])
  const available = agents?.filter((name) => info[name]?.available) ?? []
  const recents = recentModels().filter((r) => !requiresModelChoice(r.provider, r.model))
  const prior = recents.find((r) => available.some((a) => a === r.provider))
  const agent =
    choice?.provider ??
    ((thread.model && available.find((a) => a === thread.provider)) ||
      available.find((a) => a === prior?.provider) ||
      available.find((a) => a === thread.provider) ||
      available[0] ||
      agents?.[0])
  const route = agent && info[agent]
  const model = agent
    ? choice?.model ||
      (agent === thread.provider &&
      validModel(agent, thread.model) &&
      !requiresModelChoice(agent, thread.model)
        ? thread.model
        : '') ||
      recents.find((r) => r.provider === agent)?.model ||
      effectiveModel(agent, '', codingInfo[agent]?.models)
    : ''
  const options = choice
    ? choice.options
    : agent === thread.provider && thread.model === model
      ? thread.options
      : undefined
  const ready = !!(
    agent &&
    available.includes(agent) &&
    !agentError &&
    validModel(agent, model) &&
    !requiresModelChoice(agent, model)
  )
  const profileName = route?.profiles?.find((profile) => profile.id === route.activeProfile)?.name
  const agentStatus =
    agentError ||
    providerError ||
    (pending || !agents
      ? 'Checking coding agents…'
      : !agent || !agents.length
        ? 'Connect Codex, Claude Code or Antigravity in Settings.'
        : [
            harnessLabel(agent),
            profileName,
            ready ? 'Ready' : route?.status || 'Check connection in Settings',
          ]
            .filter(Boolean)
            .join(' · '))
  const sameRoute =
    handoff &&
    agent === handoff.provider &&
    model === handoff.model &&
    (route?.activeProfile ?? '') === handoff.profile &&
    (!handoff.identity || route?.identity === handoff.identity)
  const chooseAndStart = !!sameRoute && ready && !pending && !providerError && !consumed.current
  async function pick() {
    if (checking || busy || projects.length >= 4) return
    check(true)
    try {
      warn('')
      const folder = await window.studio.implementationFolder(designKey)
      if (!folder) return
      const repo = await window.studio.implementationRepo(folder, designKey)
      if (!repo && thread.coding?.worktreeOnly)
        throw Error('Choose a Git repository so the agent can work on a separate branch.')
      if (projects.length && !repo) throw Error('Choose a Git repository to work across projects.')
      if (projects.some((p) => (p.repo?.root || p.folder) === (repo?.root || folder)))
        throw Error('This repository is already included.')
      if (!chooseAndStart) consumed.current = true
      setProjects([...projects, { folder, repo }])
    } catch (e) {
      warn(cleanError(e))
    } finally {
      check(false)
    }
  }
  async function start(prompt: string) {
    if (!agent || !ready || !folder || busy || checking || !prompt.trim() || !included.size) return
    if (!repo && thread.coding?.worktreeOnly) return
    const signal = views.get(designKey)?.signal
    if (!signal) return
    consumed.current = true
    wait(true)
    warn('')
    try {
      const indexes = boards.flatMap((b, i) => (included.has(b.id) ? [i] : []))
      const before = current()
      const frames = await renderFrames(
        indexes.map((i) => boards[i]),
        assets,
        signal,
      )
      if (signal.aborted) return
      const account = knownProvider(agent)
      if (
        !account?.available ||
        account.activeProfile !== route?.activeProfile ||
        (route?.identity && account.identity !== route.identity)
      )
        throw Error('The coding account changed. Check the connection and run again.')
      const { w, c, d, project } = current()
      if (
        c.id !== designKey ||
        d.id !== thread.designId ||
        d.frames !== boards ||
        w.data.assets !== assets ||
        c.draft !== before.c.draft ||
        w.id !== before.w.id ||
        project.path !== before.project.path
      )
        throw Error('The design or coding chat changed. Check the references and run again.')
      const settings = preferences()
      const chatScope = folderChatSearch(w, c, settings) ? w.id : undefined
      const job = {
        agent,
        profile: route?.activeProfile ?? '',
        model,
        options,
        folder,
        prompt,
        frames,
        chatScope,
      }
      if (repo) {
        const fallback = (thread.name || 'Implement ' + name)
          .replace(/[\r\n\0]/g, ' ')
          .trim()
          .slice(0, 180)
        const source = settings.includeHistory ? codingSource(w, c) : undefined
        const started = await window.studio.startImplementation({
          designContext: designContext(d, included, source),
          ...job,
          fullAccess,
          additional: projects
            .slice(1)
            .map(({ folder, repo }) => ({ folder, sha: repo!.sha, base: repo!.base })),
          key: designKey,
          sizes: indexes.map((i) => sizes[i]),
          sha: repo.sha,
          base: repo.base,
          title: fallback || 'Implement design',
          target: 'Web',
          autoTarget: true,
        })
        drafts.delete(designKey)
        rememberModel(agent, model)
        pinCodingAccount(started, route)
        record(designKey, started, prompt)
        return
      }
      await window.studio.implement(job, designKey)
      if (current().c.id === designKey) close()
    } catch (e) {
      if (signal.aborted) return
      void refresh()
      warn(cleanError(e))
    } finally {
      wait(false)
    }
  }
  // Use exactly the same launch path as the Run agent button. A reload,
  // failed start, account switch or a change to the user's draft must never
  // silently submit another turn.
  useEffect(() => {
    if (!handoff || consumed.current || checking || busy || pending || !agents || run || !repo) return
    consumed.current = true
    const live = current()
    if (
      !ready ||
      !sameRoute ||
      providerError ||
      live.c.id !== designKey ||
      live.project.path !== handoff.project ||
      live.c.draft !== handoff.prompt ||
      live.d.frames !== handoff.frames ||
      projects.length !== 1 ||
      !included.size
    ) {
      warn('Check the repository, frames and coding model, then run the agent.')
      return
    }
    void start(handoff.prompt)
  }, [handoff, checking, busy, pending, agents, run, repo, ready, sameRoute, providerError])
  const saved = thread.coding
  const archived = !!saved?.branch && !run && !restoring
  const archivedLinks = (saved?.repositories || [saved]).flatMap((item) => {
    const link = publication(item?.publication, item?.branch)
    return link ? [{ link, branch: item?.branch }] : []
  })
  async function openPublished(link: Publication, branch?: string) {
    if (busy) return
    wait(true)
    warn('')
    try {
      await window.studio.implementationLink(link, branch)
    } catch (e) {
      warn(cleanError(e))
    } finally {
      wait(false)
    }
  }
  const readOnly = restoring || archived || !!(run && publishing(run))
  const activePhase = run && reviewCursor(run)?.phase
  const running = activePhase === 'running'
  const waiting = running || !!queue
  // Reopening a chat clears local button state, but a publication in a
  // sibling checkout still owns the shared review until polling completes.
  const checkingPublication = usePublicationCheck(run?.id)
  const canStopPublication = checkingPublication || activePhase === 'publishing'
  const locked = busy || !!queue?.sending || canStopPublication
  const receive = useCallback(
    (value: Review) => {
      record(designKey, value)
    },
    [designKey],
  )
  const reviewKey = secondary?.key ?? designKey
  async function inspectReview(key: string) {
    if (busy || key === reviewKey) return
    warn('')
    if (key === designKey) {
      selectRepo(undefined)
      return
    }
    wait(true)
    try {
      const view = await window.studio.implementationReview(key)
      if (!view) throw Error('This repository review is no longer available.')
      selectRepo({ key, view })
    } catch (e) {
      warn(cleanError(e))
    } finally {
      wait(false)
    }
  }
  const receiveSecondary = useCallback(
    (view: Review) => {
      if (!run || !secondary) return
      selectRepo({ key: secondary.key, view })
      const { phase, branch, pushed, requestNumber, host, repo, files } = view
      receive({
        ...run,
        turns: view.turns,
        repositories: run.repositories?.map((item) =>
          item.key === secondary.key
            ? { ...item, phase, branch, pushed, requestNumber, host, repo, files: files.length }
            : item,
        ),
      })
    },
    [receive, run, secondary],
  )
  async function interact(action: 'follow-up' | 'stop', prompt?: string) {
    if (!run || (action !== 'stop' && (busy || canStopPublication))) return
    if (action === 'follow-up' && prompt && waiting) {
      queueCodingMessage(designKey, run, prompt)
      return
    }
    if (action === 'stop') pauseCodingQueue(designKey, 'Agent stopped. Resume when ready.')
    if (!busy) wait(true)
    warn('')
    try {
      const { w, c } = current()
      const chatScope =
        action === 'follow-up' && c.id === designKey && folderChatSearch(w, c, preferences())
          ? w.id
          : undefined
      record(
        designKey,
        await window.studio.implementationAction(designKey, run.id, action, prompt, chatScope),
        prompt,
      )
    } catch (e) {
      warn(cleanError(e))
    } finally {
      if (!busy) wait(false)
    }
  }
  const setup = !run && !saved?.branch && (
    <Setup
      chooseAndStart={chooseAndStart}
      worktreeOnly={!!saved?.worktreeOnly}
      fullAccess={fullAccess}
      setFullAccess={setFullAccess}
      projects={projects}
      pick={pick}
      changeBase={(i, base) => {
        setProjects(projects.map((p, index) => (i === index ? { ...p, repo: withBase(p.repo, base) } : p)))
        warn('')
      }}
      remove={(i) => {
        setProjects(projects.filter((_, index) => index !== i))
        warn('')
      }}
      busy={busy}
      checking={checking}
      frames={included.size}
      title={thread.name}
    />
  )
  const connection = (
    <div className="impl-readiness" role="status">
      <span>{busy ? (repo ? 'Preparing worktrees…' : 'Opening Terminal…') : agentStatus}</span>
      {!busy && !pending && (
        <Btn title="Refresh coding agents" onClick={() => void refresh()}>
          <RefreshCw />
        </Btn>
      )}
    </div>
  )
  const controls =
    run || saved?.branch ? (
      <span
        className="coding-model"
        title={[harnessLabel(thread.provider), run?.profileName].filter(Boolean).join(' · ')}
      >
        <Mark name={thread.provider} />
        {thread.model ? modelLabel(thread.model) : harnessLabel(thread.provider)}
      </span>
    ) : agentError || (agents && !agents.some((name) => info[name]?.available)) ? (
      <Btn title="Set up an agent" onClick={settings}>
        Set up an agent
      </Btn>
    ) : (
      agent && (
        <FavoritePicker
          coding={{ connection: ready ? connection : null }}
          chat={{ provider: agent, model, options }}
          info={codingInfo}
          busy={busy}
          settings={settings}
          onChange={(provider, id, options) => {
            const installed = agents?.find((name) => name === provider)
            if (installed) choose({ provider: installed, model: id, options })
          }}
        />
      )
    )
  return (
    <>
      {chatOpen && (
        <ChatPanel
          chatOnly={false}
          waitingForDesign={false}
          openArtifact={close}
          pins={[]}
          setPins={() => {}}
          clearSelection={() => {}}
          close={hideChat}
          settings={settings}
          rename={rename}
          coding={{
            turns: run?.turns ?? saved?.turns ?? [],
            progress,
            publishing: activePhase === 'publishing',
            setup,
            connection: setup && (busy || !ready || providerError) ? connection : undefined,
            controls,
            queue: (
              <CodingMessages thread={thread} queue={queue} run={run} readOnly={readOnly} busy={locked} />
            ),
            readOnly,
            error: error || pollError,
            newChat,
            running,
            disabled:
              busy ||
              checkingPublication ||
              readOnly ||
              (!run && (checking || !included.size || !folder || !ready)),
            label: waiting
              ? 'Queue message'
              : run
                ? 'Send follow-up'
                : !folder
                  ? 'Choose a project to start'
                  : repo
                    ? 'Run agent'
                    : 'Open in Terminal',
            send: (prompt) => (run ? interact('follow-up', prompt) : start(prompt)),
            stop: () => void interact('stop'),
          }}
        />
      )}
      <div className="coding-workspace">
        {run ? (
          <>
            {run.repositories && run.repositories.length > 1 && (
              <div role="group" aria-label="Review repositories" className="coding-repos">
                {run.repositories.map((item) => (
                  <Btn
                    key={item.key}
                    title={'Review ' + item.name}
                    disabled={locked || running}
                    aria-pressed={reviewKey === item.key}
                    onClick={() => void inspectReview(item.key)}
                  >
                    <FolderGit2 />
                    <span>{item.name}</span>
                    <small>
                      {item.phase === 'published'
                        ? 'Published'
                        : item.pushed
                          ? 'Pushed'
                          : item.files + ' ' + (item.files === 1 ? 'file' : 'files')}
                    </small>
                  </Btn>
                ))}
              </div>
            )}
            <StableReview
              key={reviewKey + '-' + implementationTurns(run)}
              run={secondary?.view ?? run}
              designKey={reviewKey}
              reviewRequested={saved?.reviewRequested}
              primary={run}
              primaryKey={designKey}
              updatePrimary={receive}
              update={secondary ? receiveSecondary : receive}
              canStop={canStopPublication}
              locked={locked}
              lock={wait}
            />
          </>
        ) : (
          <>
            <div className="implementation impl-tabs impl-heading">
              <PanelsTopLeft />
              <strong>{restoring ? 'Opening coding chat…' : archived ? 'Session ended' : name}</strong>
              <small>{count === 1 ? '1 frame' : included.size + ' of ' + count + ' frames'}</small>
              <div className="grow" />
              {archived ? (
                <Btn title="Start another coding chat" onClick={newChat}>
                  New coding chat
                </Btn>
              ) : (
                !restoring &&
                count > 1 && (
                  <div className="coding-select">
                    <Btn
                      title="All frames"
                      aria-pressed={included.size === count}
                      disabled={busy}
                      onClick={() => include(undefined)}
                    >
                      All frames
                    </Btn>
                    <Btn
                      title="Only this frame"
                      aria-pressed={included.size === 1 && included.has(board.id)}
                      disabled={busy}
                      onClick={() => include([board.id])}
                    >
                      Only this frame
                    </Btn>
                  </div>
                )
              )}
            </div>
            {!restoring && (
              <Reference
                run={{ id: designKey, references: sizes }}
                designKey={designKey}
                source={reference}
                sourceError={previewError}
                selected={activeFrame}
                onSelect={setFrame}
              />
            )}
            {!archived && !restoring && count > 1 && (
              <FrameStrip
                boards={boards}
                assets={assets}
                index={activeFrame}
                focus={setFrame}
                included={included}
                toggle={toggle}
                busy={busy}
              />
            )}
            {archived &&
              archivedLinks.map(({ link, branch }) => (
                <div key={link.repo + branch} className="implementation impl-tabs impl-archive">
                  <small>
                    {link.host} · {link.repo}
                  </small>
                  <div className="grow" />
                  <Btn
                    title={'Open branch on ' + link.host}
                    disabled={busy}
                    onClick={() => openPublished(link, branch)}
                  >
                    <GitBranch /> Branch
                  </Btn>
                  {link.requestNumber && (
                    <Btn
                      title={'Open request on ' + link.host}
                      className="primary"
                      disabled={busy}
                      onClick={() => openPublished(link)}
                    >
                      {link.host === 'GitLab' ? 'Open MR !' : 'Open PR #'}
                      {link.requestNumber} <ExternalLink />
                    </Btn>
                  )}
                </div>
              ))}
          </>
        )}
      </div>
    </>
  )
}

function CodingMessages({
  thread,
  queue,
  run,
  readOnly,
  busy,
}: {
  thread: Chat
  queue: ReturnType<typeof useCodingQueue>
  run?: Review
  readOnly: boolean
  busy: boolean
}) {
  const key = thread.id
  const running = run?.phase === 'running' || !!run?.repositories?.some((repo) => repo.phase === 'running')
  const recovered = (thread.savedFollowUps ?? []).filter(
    (d) =>
      typeof d?.text === 'string' &&
      typeof d.id === 'string' &&
      d.id !== queue?.sending?.id &&
      !queue?.items.some((item) => item.id === d.id),
  )
  if (!queue && !recovered.length) return null
  return (
    <div className="cq-stack">
      {!!recovered.length && (
        <QueueDock
          label="drafts"
          paused
          reason="Recovered text only. Review before sending."
          remove={(id) => reviewDraft(key, id, true)}
          items={recovered.map(({ id, text }) => ({
            id,
            body: text,
            action: readOnly ? (
              <Btn
                className="cq-promote"
                title="Copy recovered draft"
                onClick={() => void navigator.clipboard.writeText(text).catch(fail)}
              >
                Copy
              </Btn>
            ) : (
              <Btn
                className="cq-promote"
                title="Restore to composer"
                disabled={!!thread.draft}
                onClick={() => reviewDraft(key, id)}
              >
                Restore
              </Btn>
            ),
          }))}
        />
      )}
      {queue?.sending && (
        <div role="status" className="cq-dock">
          Sending follow-up…
        </div>
      )}
      {!!queue?.items.length && (
        <QueueDock
          label="messages"
          paused={queue.paused}
          reason={queue.reason}
          pause={() => pauseCodingQueue(key)}
          resume={
            run && !readOnly && !busy
              ? () => void advanceCodingQueue(key, run, record, 'resume')
              : undefined
          }
          remove={(id) => removeCodingMessage(key, id)}
          move={(id, target) => moveCodingMessage(key, id, target)}
          edit={(id, text) => editCodingMessage(key, id, text)}
          items={queue.items.map(({ id, text }, index) => ({
            id,
            body: text,
            text,
            action: run && !readOnly && (!running || (index > 0 && !queue.paused)) && (
              <Btn
                className="cq-promote"
                title={running ? 'Send next after this coding turn' : 'Send queued message now'}
                aria-description={text}
                disabled={busy}
                onClick={() => {
                  if (running) moveCodingMessage(key, id, queue.items[0].id)
                  else void advanceCodingQueue(key, run, record, { send: id })
                }}
              >
                {running ? 'Send next' : 'Send now'}
              </Btn>
            ),
          }))}
        />
      )}
    </div>
  )
}
