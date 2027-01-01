import { AgentMark, AgentPainting } from './AgentMark'
import { Fragment, useMemo, useLayoutEffect, useEffect, useRef, useState } from 'react'
import {
  Square,
  Brain,
  CircleCheck,
  TextAlignStart,
  ChevronRight,
  CircleAlert,
  FileText,
  Globe,
  Image,
  Layers,
  LoaderCircle,
  PencilLine,
  PackageOpen,
  ListChecks,
  Ruler,
  Scan,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react'
import { usePreferences, setPreferences } from './preferences'
import type { ActivityEvent } from './provider-options'
import { modelLabel } from './FavoritePicker'
import type { Message } from './model'
import { Btn, Menu } from './ui'
import { fail } from './store'
import { stopWorker } from './subagents'
import './activity.css'

function stepIcon(event: ActivityEvent) {
  if (event.state === 'error') return CircleAlert
  if (event.kind === 'tool') {
    switch (event.label) {
      case 'Shell command':
      case 'Read command output':
      case 'Build project':
      case 'Start local server':
        return Terminal
      case 'Install dependencies':
        return PackageOpen
      case 'Run tests':
      case 'Run linter':
      case 'Check project':
      case 'Update plan':
        return ListChecks
      case 'Edit file':
      case 'Write file':
      case 'File change':
      case 'Apply patch':
        return PencilLine
      case 'Find tools':
      case 'Find file':
      case 'Search files':
        return Search
      case 'Read file':
      case 'List files':
        return FileText
      case 'Web search':
      case 'Read web page':
        return Globe
      case 'View image':
      case 'Image generation':
        return Image
      default:
        return Wrench
    }
  }
  if (event.label.startsWith('Read ')) return Scan
  if (event.label.startsWith('Measured ')) return Ruler
  if (event.label === 'Included reference') return Layers
  return PencilLine
}

// Keep only measured progress in the headline, without the serialized byte size.
function liveLabel(event: ActivityEvent | undefined, streaming: boolean) {
  if (event?.label === 'Checking sign-in') return 'Connecting'
  if (!event) return streaming ? 'Writing response' : 'Waiting for response'
  if (event.kind === 'tool') return event.label
  const { label, detail } = event
  if (label === 'Planning' && detail && /^\d+ of \d+ tasks complete$/.test(detail)) return detail
  if (label.startsWith('Drafting ') || label === 'Revising design') {
    const position = detail?.match(/^(Slide|Screen|Page|Frame|Edit) (\d+(?: of \d+)?)\b/)
    if (position) {
      const revising = label === 'Revising design' || (label === 'Drafting edits' && position[1] !== 'Edit')
      return (revising ? 'Revising ' : 'Drafting ') + position[1].toLowerCase() + ' ' + position[2]
    }
  }
  return label
}

function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (!seconds) return '<1s'
  if (seconds < 60) return seconds + 's'
  return Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's'
}

function Elapsed({ start, durationMs }: { start?: number; durationMs?: number }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (start === undefined) return
    let timer: ReturnType<typeof setTimeout>
    const update = () => {
      const current = Date.now()
      tick(current)
      timer = setTimeout(update, 1000 - (Math.max(0, current - start) % 1000))
    }
    update()
    return () => clearTimeout(timer)
  }, [start])
  const ms = start === undefined ? durationMs : now - start
  if (ms === undefined) return null
  return (
    <time aria-live="off" dateTime={'PT' + Math.max(0, ms) / 1000 + 'S'}>
      {start === undefined
        ? elapsed(ms)
        : Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0')}
    </time>
  )
}

function ActivityRow({ event }: { event: ActivityEvent }) {
  const Icon = stepIcon(event)
  const { kind, label, detail, state } = event
  // Provider tools expose an operation name and, sometimes, its elapsed time.
  // Never surface arguments or shell output here.
  const tool = kind === 'tool'
  const duration =
    tool && detail && /^<?\d+(?:\.\d+)?s$/.test(detail)
      ? detail
      : event.durationMs && event.durationMs >= 1000
        ? elapsed(event.durationMs)
        : undefined
  const note =
    tool && detail !== 'No result reported' ? undefined : detail?.replace(/(?: · )?[\d.]+ (?:B|kB)$/, '')
  const result = state === 'error' ? 'Failed' : undefined
  const layout = label === 'Measured visible layouts' && note?.match(/^(\d+) layers across (\d+) views?$/)
  const action = layout
    ? 'Measured ' +
      layout[1] +
      (layout[1] === '1' ? ' layer' : ' layers') +
      (layout[2] === '1' ? '' : ' across ' + layout[2] + ' views')
    : label
  return (
    <li data-state={state}>
      <Icon aria-hidden size={14} />
      <div>
        <span>{action}</span>
        {!layout && note && <small>{note}</small>}
      </div>
      {(result || duration) && (
        <small className={result ? 'cp-failure' : undefined}>{result || duration}</small>
      )}
    </li>
  )
}

// Providers mark the start of each part in bold. Nothing else is formatted.
function Thought({ text }: { text: string }) {
  return (
    <div className="cp-thought">
      {text
        .split(/\n{2,}/)
        .filter((part) => part.trim())
        .map((part, i) => (
          <p key={i}>
            {part.split(/\*\*(.+?)\*\*/g).map((piece, j) => (j % 2 ? <b key={j}>{piece}</b> : piece))}
          </p>
        ))}
    </div>
  )
}

function workerTask(worker: NonNullable<ActivityEvent['worker']>) {
  // Older chats saved the delegation method as the fallback task.
  return worker.native && worker.task === 'Native subagent' ? 'Agent ' + worker.native : worker.task
}

function AgentFace({ worker }: { worker: NonNullable<ActivityEvent['worker']> }) {
  return (
    <i
      className="cp-agent-face cp-agent-sprite"
      aria-hidden="true"
      data-agent={worker.provider}
      style={worker.native ? { animationDelay: -(worker.native - 1) * 0.8 + 's' } : undefined}
      data-resting={!!worker.failure || undefined}
    />
  )
}

export function AgentMenu({
  chat,
  messages,
  live,
  reveal,
}: {
  chat: string
  messages: Message[]
  live?: ActivityEvent[]
  reveal: (id: string) => void
}) {
  const history = useMemo(
    () =>
      messages
        .slice()
        .reverse()
        .flatMap((m) => m.activity?.filter((e) => e.worker && !e.worker.planning) ?? []),
    [messages],
  )
  const current = live?.filter((e) => e.worker && !e.worker.planning) ?? []
  const active = current.filter((e) => e.state === 'running')
  const solo = active.length === 1 ? active[0].worker : undefined
  const past = [...current.filter((e) => e.state !== 'running'), ...history]
  if (!active.length && !past.length) return null
  return (
    <div className="cp-agents" data-active={active.length > 0 || undefined}>
      <Menu
        title="Subagents"
        align="cp-agent-list"
        trigger={
          <>
            {solo && <AgentMark provider={solo.provider} ordinal={solo.native} />}
            <span className="cp-agents-label">Subagents</span>
            {active.length > 0 && <strong className="cp-agents-count">{active.length}</strong>}
          </>
        }
      >
        {(close) => (
          <>
            <div className="cp-agent-heading">
              Subagents
              <small>{active.length} active</small>
            </div>
            {[active, past].map(
              (group, index) =>
                group.length > 0 && (
                  <Fragment key={index}>
                    {index === 1 && <div className="cp-agent-section">Earlier in this chat</div>}
                    {group.map((event) => {
                      const worker = event.worker!
                      const running = index === 0
                      const action =
                        worker.events.findLast((e) => e.kind === 'tool' && e.state === 'running') ??
                        worker.events.findLast((e) => e.id === 'phase' && e.state === 'running')
                      const status = running
                        ? action
                          ? liveLabel(action, !!worker.report)
                          : worker.report
                            ? 'Writing'
                            : 'Working'
                        : worker.failure === 'Stopped'
                          ? 'Stopped'
                          : event.state === 'error'
                            ? 'Failed'
                            : worker.unconfirmed
                              ? 'Ended'
                              : 'Completed'
                      return (
                        <div
                          className="cp-agent-item"
                          key={event.id}
                          data-state={worker.failure === 'Stopped' ? 'stopped' : event.state}
                        >
                          <Btn
                            title={'Show ' + worker.provider + ' · ' + workerTask(worker)}
                            onClick={() => {
                              close()
                              reveal(event.id!)
                            }}
                          >
                            <i className="cp-agent-easel" data-agent={worker.provider} aria-hidden="true">
                              <AgentFace worker={worker} />
                              {running && (
                                <AgentPainting provider={worker.provider} ordinal={worker.native} />
                              )}
                            </i>
                            <span>
                              <strong>{worker.provider}</strong>
                              <small>{workerTask(worker)}</small>
                              <small className="cp-agent-phase">
                                {status} ·{' '}
                                <Elapsed
                                  start={running ? worker.started : undefined}
                                  durationMs={worker.duration}
                                />
                              </small>
                            </span>
                            {!running && <ChevronRight />}
                          </Btn>
                          {running && !worker.native && (
                            <Btn
                              title={'Stop ' + worker.provider + ' subagent'}
                              onClick={() => void stopWorker(chat, event.id!).catch(fail)}
                            >
                              <Square fill="currentColor" />
                            </Btn>
                          )}
                        </div>
                      )
                    })}
                  </Fragment>
                ),
            )}
          </>
        )}
      </Menu>
    </div>
  )
}

function Worker({ event }: { event: ActivityEvent }) {
  const worker = event.worker!
  const { provider, model, planning, events, duration, report } = worker
  const working = event.state === 'running'
  const [expanded, toggle] = useState<boolean>()
  const stopped = worker.failure === 'Stopped'
  const usage = events.findLast((e) => e.kind === 'usage')
  const steps = events.filter(
    (e) => visibleStep(e) && !(worker.native && e.id === 'phase' && e.state === 'done'),
  )
  const task = workerTask(worker)
  const title = planning ? 'Task assignment' : task || provider
  const failure = !stopped && worker.failure
  const hasDetails = !!(steps.length || report || failure || usage || model || task.length > 24)
  const open = hasDetails && (expanded ?? (!!failure || (working && !!(steps.length || report))))
  const status = stopped
    ? 'Stopped'
    : event.state === 'error'
      ? 'Failed'
      : worker.unconfirmed
        ? 'Ended'
        : undefined
  return (
    <details
      className="cp-worker"
      data-worker-id={event.id}
      open={open}
      data-state={stopped ? 'stopped' : event.state}
      data-plan={planning || undefined}
    >
      <summary
        title={title}
        aria-disabled={!hasDetails}
        onClick={(e) => {
          e.preventDefault()
          if (hasDetails) toggle(!open)
        }}
      >
        {planning ? (
          working ? (
            <LoaderCircle className="cp-spin" />
          ) : failure ? (
            <CircleAlert />
          ) : (
            <CircleCheck />
          )
        ) : (
          <AgentFace worker={worker} />
        )}
        <strong>{title}</strong>
        {!planning && title !== provider && <span className="cp-worker-provider">{provider}</span>}
        <span
          className="cp-worker-status"
          title={worker.unconfirmed ? 'No final status reported' : undefined}
        >
          {working ? (
            <span className="cp-worker-dot" role="img" aria-label="Working" />
          ) : (
            (status ?? (duration !== undefined ? elapsed(duration) : 'Done'))
          )}
        </span>
        {hasDetails && <ChevronRight className="cp-worker-chevron" aria-hidden />}
      </summary>
      {(open || expanded !== undefined) && (
        <div className="cp-worker-body">
          <Steps events={steps} />
          {worker.failure && !stopped && (
            <div data-state="error">
              {worker.failure === 'Native worker failed.' ? 'Couldn’t complete this task.' : worker.failure}
            </div>
          )}
          {report && (
            <div className="cp-report">
              <TextAlignStart aria-hidden />
              <div>
                <small>{working ? 'Writing' : 'Report'}</small>
                {report}
              </div>
            </div>
          )}
          {(model || usage) && (
            <small className="cp-worker-stats">
              {[
                modelLabel(model),
                usage?.inputTokens !== undefined && usage.inputTokens.toLocaleString() + ' input',
                usage?.outputTokens !== undefined && usage.outputTokens.toLocaleString() + ' output',
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          )}
        </div>
      )}
    </details>
  )
}

function visibleStep(event: ActivityEvent) {
  if (
    event.kind === 'tool' ||
    event.kind === 'thought' ||
    event.kind === 'commentary' ||
    event.kind === 'worker'
  )
    return true
  return (
    event.kind === 'status' &&
    (event.state === 'error' ||
      (![
        'Checking sign-in',
        'Working',
        'Starting',
        'Prepared design context',
        'Processing request',
        'Response received',
        'Thinking',
        'Writing response',
      ].includes(event.label) &&
        !event.label.startsWith('Waiting for ') &&
        !(event.label === 'Measured visible layouts' && event.detail?.startsWith('0 layers'))))
  )
}
// Preserve the original events for inspection, including failed attempts.
// Only adjacent, settled calls can share a row.
function groupedSteps(steps: ActivityEvent[]) {
  const groups: ActivityEvent[][] = []
  for (const step of steps) {
    const group = groups.at(-1)
    if (
      step.kind === 'tool' &&
      group?.[0].kind === 'tool' &&
      group[0].label === step.label &&
      step.state !== 'running' &&
      group[0].state !== 'running' &&
      step.detail !== 'No result reported' &&
      group[0].detail !== 'No result reported'
    )
      group.push(step)
    else groups.push([step])
  }
  return groups
}

function ToolGroup({ calls }: { calls: ActivityEvent[] }) {
  const failed = calls.filter((entry) => entry.state === 'error').length
  const Icon = stepIcon({ ...calls[0], state: 'done' })
  return (
    <li className="cp-tool-group">
      <Icon aria-hidden />
      <details>
        <summary>
          <span>{calls[0].label}</span>
          <span className="cp-tool-count">×{calls.length}</span>
          <ChevronRight className="cp-tool-chevron" aria-hidden />
          {failed > 0 && <small className="cp-failure">{failed} failed</small>}
        </summary>
        <ol>
          {calls.map((call, index) => (
            <ActivityRow key={call.id ?? index} event={call} />
          ))}
        </ol>
      </details>
    </li>
  )
}

function Steps({ events: steps }: { events: ActivityEvent[] }) {
  if (!steps.length) return null
  return (
    <ol>
      {groupedSteps(steps).map((group, i) => {
        const event = group[0]
        const key = event.id ?? i
        if (group.length > 1) return <ToolGroup key={key} calls={group} />
        if (event.kind === 'worker' && event.worker)
          return (
            <li className="cp-branch" key={key}>
              <Worker event={event} />
            </li>
          )
        if (event.kind === 'commentary')
          return (
            <li className="cp-summary-block" key={key}>
              <TextAlignStart aria-label="Progress update" size={14} />
              <div>{event.label}</div>
            </li>
          )
        if (event.kind === 'thought')
          return (
            <li className="cp-summary-block" key={key}>
              <Brain aria-label="Reasoning summary" size={14} />
              <div>
                <Thought text={event.label} />
              </div>
            </li>
          )
        return <ActivityRow key={key} event={event} />
      })}
    </ol>
  )
}

function Usage({ event: usage, lead }: { event: ActivityEvent; lead: boolean }) {
  const input = usage.inputTokens
  const output = usage.outputTokens
  const counts = [
    input !== undefined && input.toLocaleString() + ' input',
    output !== undefined && output.toLocaleString() + ' output',
  ].filter(Boolean)
  const tokens =
    input !== undefined && output !== undefined ? (input + output).toLocaleString() + ' tokens' : counts[0]
  const cached = usage.detail && /^[\d,]+ cached input$/.test(usage.detail) ? usage.detail : undefined
  if (!tokens) return null
  return counts.length === 1 && !cached ? (
    <div>
      {lead && 'Lead · '}
      {tokens}
    </div>
  ) : (
    <details className="cp-usage">
      <summary>
        <span>
          {lead && 'Lead · '}
          {tokens}
        </span>
        <ChevronRight aria-hidden />
      </summary>
      {counts.length === 2 && <div>{counts.join(' · ')}</div>}
      {cached && <div>{cached}</div>}
    </details>
  )
}

export function Timeline({
  events = [],
  start,
  durationMs,
  streaming = false,
  frameName,
  showSteps = false,
  failed = false,
}: {
  events?: ActivityEvent[]
  start?: number
  durationMs?: number
  streaming?: boolean
  frameName?: string
  showSteps?: boolean
  failed?: boolean
}) {
  const prefs = usePreferences()
  const [expanded, expand] = useState<boolean>()
  const live = start !== undefined

  const tools = events.filter((event) => event.kind === 'tool')
  const rows = events.filter(visibleStep)
  const workers = events.filter((e) => e.worker && !e.worker.planning)
  const activeWorkers = workers.filter((e) => e.state === 'running')
  const planning = events.some((e) => e.worker?.planning && e.state === 'running')
  const failedWorkers = workers.filter((e) => e.state === 'error' && e.worker?.failure !== 'Stopped').length
  const phase = events.findLast((event) => event.kind === 'status' && event.state === 'running')
  const active = tools.findLast((event) => event.state === 'running') ?? phase
  const stopped = events.some((event) => event.label === 'Request stopped')
  const skipped = rows.some((event) => event.label === 'Skipped outdated edits')
  const errors = tools.filter((event) => event.state === 'error').length
  const context = events.find((event) => event.label === 'Prepared design context')?.detail
  const models = [...new Set(events.filter((event) => event.kind === 'model').map((event) => event.label))]
  const usage = events.findLast((event) => event.kind === 'usage')
  const warning = stopped
    ? 'Request stopped'
    : failed
      ? 'Request failed'
      : skipped
        ? 'Skipped outdated edits'
        : failedWorkers
          ? failedWorkers + ' subagent' + (failedWorkers === 1 ? '' : 's') + ' failed'
          : errors
            ? errors + (errors === 1 ? ' tool failed' : ' tools failed')
            : undefined
  const outcome = rows.findLast(
    (e) => e.kind === 'status' && /^(?:Updated |Created |Queued )/.test(e.label),
  )
  const completed = durationMs === undefined ? 'Activity' : outcome ? outcome.label + ' in' : 'Worked for'
  const thought = events.findLast((event) => event.kind === 'thought')?.label
  const open =
    expanded ??
    (live &&
      (!!frameName ||
        !!thought ||
        events.some((event) => event.kind === 'commentary') ||
        workers.length > 0 ||
        planning ||
        !!tools.length ||
        ((showSteps || prefs.activity) && rows.length > 0)))
  const log = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    const el = log.current
    if (live && open && el && follow.current) el.scrollTop = el.scrollHeight
  }, [live, open, thought, events.length, active, rows.at(-1)])
  if (!live && !events.length) return null
  const section = live && thought && Array.from(thought.matchAll(/^\*\*([^*\n]{3,72})\*\*/gm)).at(-1)
  const heading = section ? section[1] : undefined
  const label = live
    ? planning
      ? 'Assigning tasks'
      : active?.kind === 'tool' || active?.label.startsWith('Drafting ')
        ? liveLabel(active, streaming)
        : activeWorkers.length
          ? activeWorkers.length + (activeWorkers.length === 1 ? ' agent working' : ' agents working')
          : (!active || active.label === 'Thinking' || active.label === 'Processing request') &&
              events.some((e) => e.id === 'video-source')
            ? 'Preparing video'
            : active?.label === 'Thinking' && heading
              ? heading
              : liveLabel(active, streaming)
    : warning || completed
  const displayedRows = !live
    ? rows
    : rows.flatMap((row) => {
        if (planning && row.worker?.planning && !row.worker.events.some(visibleStep)) return []
        if (row === active && label === liveLabel(active, streaming)) return []
        if (!section || row.kind !== 'thought' || row.label !== thought || label !== heading) return [row]
        const body = (
          row.label.slice(0, section.index) + row.label.slice(section.index + section[0].length)
        ).trim()
        return body ? [{ ...row, label: body }] : []
      })
  const hasDetails = !!(
    frameName ||
    displayedRows.length ||
    (context && (!live || !workers.length)) ||
    usage?.inputTokens !== undefined ||
    usage?.outputTokens !== undefined ||
    models.length > 1
  )
  const summary = (
    <>
      {live ? <LoaderCircle aria-hidden className="cp-spin" /> : warning && <CircleAlert aria-hidden />}
      <span className="cp-current-step" aria-live={live ? 'polite' : 'off'}>
        {label}
      </span>
      <Elapsed start={start} durationMs={durationMs} />
      {!live && !warning && workers.length > 0 && (
        <span className="cp-agent-total">
          · {workers.length} {workers.length === 1 ? 'agent' : 'agents'}
        </span>
      )}
      {hasDetails && <ChevronRight className="cp-disclosure" aria-hidden />}
    </>
  )
  const attributes = {
    className: 'cp-timeline',
    'data-live': live ? 'true' : undefined,
    'data-team': workers.length || planning ? 'true' : undefined,
    'data-warning': !live && warning ? 'true' : undefined,
  }
  if (!hasDetails)
    return (
      <div {...attributes}>
        <div className="cp-activity-summary">{summary}</div>
      </div>
    )
  return (
    <details {...attributes} open={open}>
      <summary
        className="cp-activity-summary"
        onClick={(event) => {
          event.preventDefault()
          follow.current = true
          expand(!open)
        }}
      >
        {summary}
      </summary>
      {/* Delay historical logs until first use. Keep opened logs mounted
          to preserve nested disclosures, and worker summaries addressable
          so the Subagents menu can reveal and focus a closed report. */}
      {(open || expanded !== undefined || workers.length > 0) && (
        <div
          className="cp-activity-log"
          ref={log}
          onScroll={(e) => {
            const el = e.currentTarget
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
          }}
        >
          {frameName && (
            <span className="cp-draft-name">
              <PencilLine size={14} aria-hidden />
              {frameName}
            </span>
          )}
          <Steps events={displayedRows} />
          {context && (!live || !workers.length) && <div className="cp-scope">{context}</div>}
          {models.length > 1 && <div>{models.join(' · ')}</div>}
          {usage && <Usage event={usage} lead={workers.length > 0} />}
        </div>
      )}
    </details>
  )
}

export function Resizer({ sidebar = false }: { sidebar?: boolean }) {
  const { chatWidth, sidebarWidth } = usePreferences()
  const ref = useRef<HTMLDivElement>(null)
  const [drag, track] = useState<{ x: number; w: number }>()
  const draggedWidth = (start: { x: number; w: number }, x: number) =>
    Math.max(min, Math.min(max, Math.round(start.w + x - start.x)))
  const [width, measure] = useState(sidebar ? (sidebarWidth ?? 256) : chatWidth)
  const min = sidebar ? 220 : 300
  const max = sidebar ? 360 : 520
  useLayoutEffect(() => {
    const panel = ref.current!.parentElement!
    const observer = new ResizeObserver(() => measure(panel.offsetWidth))
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!sidebar) return
    const style = document.documentElement.style
    if (sidebarWidth) style.setProperty('--side-preferred', sidebarWidth + 'px')
    else style.removeProperty('--side-preferred')
    return () => {
      style.removeProperty('--side-preferred')
    }
  }, [sidebar, sidebarWidth])
  const resize = (n?: number) => {
    if (sidebar) setPreferences({ sidebarWidth: n })
    else setPreferences({ chatWidth: n ?? 350 })
  }
  return (
    <div
      ref={ref}
      role="separator"
      aria-label={sidebar ? 'Resize sidebar' : 'Resize chat'}
      aria-description="Drag to resize. Double-click to reset."
      tabIndex={0}
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      className={'panel-grip' + (sidebar ? ' side-grip' : ' cp-grip') + (drag ? ' moving' : '')}
      onKeyDown={(e) => {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
          e.preventDefault()
          e.stopPropagation()
          resize(
            e.key === 'Home'
              ? min
              : e.key === 'End'
                ? max
                : e.currentTarget.parentElement!.offsetWidth + (e.key === 'ArrowRight' ? 10 : -10),
          )
        }
      }}
      onDoubleClick={() => resize()}
      onPointerDown={(e) => {
        if (e.button || !e.isPrimary) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        track({ x: e.clientX, w: e.currentTarget.parentElement!.getBoundingClientRect().width })
      }}
      onPointerMove={(e) => {
        if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        const next = draggedWidth(drag, e.clientX)
        if (sidebar) document.documentElement.style.setProperty('--side-preferred', next + 'px')
        else e.currentTarget.parentElement!.style.width = next + 'px'
      }}
      onPointerUp={(e) => {
        if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        // A fast drag can end before the last coalesced move is painted.
        resize(draggedWidth(drag, e.clientX))
        track(undefined)
      }}
      onLostPointerCapture={(e) => {
        if (!drag) return
        const panel = e.currentTarget.parentElement!
        if (sidebar) {
          const value = parseFloat(document.documentElement.style.getPropertyValue('--side-preferred'))
          if (Number.isFinite(value)) resize(value)
        } else resize(parseFloat(panel.style.width) || chatWidth)
        track(undefined)
      }}
    />
  )
}
