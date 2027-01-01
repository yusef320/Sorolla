import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  Copy,
  FileArchive,
  LoaderCircle,
  RotateCcw,
  Square,
  Undo2,
  X,
} from 'lucide-react'
import { inheritedModel } from './model'
import { current, useDB, cleanError } from './store'
import { handoffFacts } from './handoff-facts'
import { implementationRequest, implementationResponse } from './handoff-prompt'
import { screenPath, type Handoff } from './bundle-files'
import { Btn, icons } from './ui'
import { Mark } from './HarnessMark'
import { modelLabel } from './FavoritePicker'
import {
  effectiveModel,
  harnessLabel,
  subscriptionFor,
  suggestedModels,
  validModel,
  requiresModelChoice,
  type Subscription,
} from './provider-options'
import './handoff.css'

// Handoffs use a signed-in subscription. Never inherit a metered provider,
// additional tools, attachments or an accelerated mode from the current chat.
const vendors: Subscription[] = ['Codex', 'Claude', 'Gemini']
type Status = Awaited<ReturnType<typeof window.studio.providers>>
type Task = { id: string; controller: AbortController }
type Snapshot = {
  draft: Handoff
  design: ReturnType<typeof current>['d']
  data: ReturnType<typeof current>['w']['data']
  provider: Subscription
  model: string
}

function cancel(task?: Task) {
  if (!task) return
  task.controller.abort()
  void window.studio.stop(task.id).catch(() => {})
}
function unchanged(snapshot: Pick<Snapshot, 'design' | 'data'>) {
  const { w, d } = current()
  return (
    d === snapshot.design && w.data.assets === snapshot.data.assets && w.data.brand === snapshot.data.brand
  )
}

export function HandoffDialog({
  close,
  back,
  settings,
  download,
}: {
  close: () => void
  back: () => void
  settings: () => void
  download: (handoff: Handoff) => Promise<string | undefined>
}) {
  const { d, w, c } = current(useDB())
  const dialog = useRef<HTMLDialogElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const task = useRef<Task | undefined>(undefined)
  const [provider, choose] = useState<Subscription>(subscriptionFor(c.provider))
  const [models, setModels] = useState<Partial<Record<Subscription, string>>>(() =>
    provider === c.provider ? { [provider]: inheritedModel(c) } : {},
  )
  const [status, connect] = useState<Status>()
  const [goal, describe] = useState('')
  const [entry, save] = useState<Snapshot>()
  const [previous, remember] = useState<Snapshot>()
  const [phase, stage] = useState('')
  const [error, warn] = useState('')
  const [copied, mark] = useState(false)
  const [saving, setSaving] = useState(false)
  const [expanded, expand] = useState(false)
  const fresh = !entry || unchanged(entry)
  const busy = !!phase || saving
  const account = status?.[provider]
  const model = effectiveModel(provider, models[provider] || '', account?.models)
  const options = [...new Set([model, ...suggestedModels(provider, account?.models)])].filter(
    (id) => validModel(provider, id) && !requiresModelChoice(provider, id),
  )
  const ready = !!account?.available && options.includes(model)
  const canShare = !!entry?.draft.markdown.trim() && fresh && !busy

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    let sequence = 0
    const refresh = async () => {
      const request = ++sequence
      const value = await window.studio.providers().catch(() => ({}))
      if (request === sequence) connect(value)
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      ++sequence
      window.removeEventListener('focus', refresh)
      node.close()
      cancel(task.current)
    }
  }, [])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => mark(false), 2400)
    return () => clearTimeout(timer)
  }, [copied])

  function stop() {
    cancel(task.current)
    task.current = undefined
    stage('')
  }
  function showDraft(next: Snapshot) {
    remember(entry)
    save(next)
    expand(false)
    warn('')
    mark(false)
    if (editor.current) editor.current.scrollTop = 0
  }
  async function generate() {
    if (busy || !ready || task.current) return
    const run = { controller: new AbortController(), id: crypto.randomUUID() }
    const { signal } = run.controller
    task.current = run
    const snapshot = { design: d, data: w.data, provider, model }
    const check = () => {
      signal.throwIfAborted()
      if (!unchanged(snapshot)) throw Error('The design changed. Generate a new prompt.')
    }
    try {
      mark(false)
      warn('')
      stage('Measuring the design…')
      const manifest = await handoffFacts(d, w.data, signal)
      check()
      const prompt = implementationRequest(manifest, goal)
      stage('Writing with ' + modelLabel(model) + '…')
      const reply = await window.studio.ask(run.id, provider, prompt, model, [])
      check()
      const markdown = implementationResponse(reply)
      showDraft({ ...snapshot, draft: { markdown, manifest } })
    } catch (e) {
      if (!signal.aborted) warn(cleanError(e))
    } finally {
      if (task.current === run) {
        task.current = undefined
        stage('')
      }
    }
  }
  async function copy() {
    if (!entry || !canShare || !unchanged(entry)) return
    try {
      await navigator.clipboard.writeText(entry.draft.markdown)
      mark(true)
    } catch {
      editor.current?.select()
      warn('Press ⌘C to copy the selected prompt.')
    }
  }
  async function exportZip() {
    if (!entry || !canShare || !unchanged(entry)) return
    setSaving(true)
    warn('')
    try {
      if (await download(entry.draft)) close()
    } catch (e) {
      warn(cleanError(e))
    } finally {
      setSaving(false)
    }
  }

  const count = d.frames.length
  const unit = d.kind === 'slides' ? 'slide' : ['brief', 'document'].includes(d.kind) ? 'page' : 'frame'
  const Icon = icons[d.kind]
  const providerName = harnessLabel(provider)
  const action = entry ? 'Regenerate' : 'Generate prompt'
  return (
    <dialog
      className={'handoff' + (entry ? ' has-draft' : '')}
      aria-label="Implementation prompt"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (phase) stop()
        else if (!saving) close()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.stopPropagation()
      }}
    >
      <header>
        <Btn title="Back to export" disabled={saving} onClick={back}>
          <ChevronLeft size={20} />
        </Btn>
        <h2>Implementation prompt</h2>
        <Btn title="Close" disabled={saving} onClick={close}>
          <X size={18} />
        </Btn>
      </header>

      <div className="hf-source">
        <Btn
          title="Files in this ZIP"
          className="hf-summary"
          aria-expanded={expanded}
          aria-controls="hf-files"
          onClick={() => expand(!expanded)}
        >
          <Icon size={18} />
          <strong title={d.name}>{d.name}</strong>
          <span>
            {count} {unit}
            {count === 1 ? '' : 's'}
          </span>
          {!entry && <span className="hf-contents">ZIP contents</span>}
          <ChevronDown />
        </Btn>
        {entry && (
          <>
            {previous && (
              <Btn title="Restore previous" disabled={busy} onClick={() => showDraft(previous)}>
                <Undo2 />
                <span className="hf-restore">Restore previous</span>
              </Btn>
            )}
            <Btn title="Copy prompt" className="hf-copy" disabled={!canShare} onClick={copy}>
              {copied ? <Check /> : <Copy />}
              <span aria-live="polite">{copied ? 'Copied' : 'Copy prompt'}</span>
            </Btn>
          </>
        )}
      </div>
      <div className="hf-files" id="hf-files" hidden={!expanded}>
        {expanded && (
          <>
            <div>
              <code>IMPLEMENTATION.md</code>
              <span>Editable prompt</span>
            </div>
            <div>
              <code>design.json</code>
              <span>Layout and styles</span>
            </div>
            {d.frames.map((f, i) => (
              <div key={f.id}>
                <code>{screenPath(i)}</code>
                <span title={f.name}>{f.name}</span>
                {f.w} × {f.h}
              </div>
            ))}
          </>
        )}
      </div>

      {entry && (
        <textarea
          className="hf-editor"
          ref={editor}
          aria-label="Implementation prompt"
          aria-description={'Generated with ' + harnessLabel(entry.provider) + ' · ' + entry.model}
          spellCheck={false}
          readOnly={busy}
          value={entry.draft.markdown}
          maxLength={160000}
          onChange={(e) => {
            mark(false)
            save({ ...entry, draft: { ...entry.draft, markdown: e.target.value } })
          }}
        />
      )}

      <div className="hf-composer">
        <textarea
          className="hf-goal"
          aria-label="Implementation goal"
          aria-keyshortcuts="Meta+Enter"
          placeholder={
            entry
              ? 'Instructions for the next version (optional)'
              : 'Instructions for the developer (optional)'
          }
          value={goal}
          onChange={(e) => describe(e.target.value)}
          maxLength={1800}
          disabled={busy}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.metaKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.stopPropagation()
              void generate()
            }
          }}
        />
        <div className="hf-controls">
          {phase ? (
            <div className="hf-progress" role="status">
              <LoaderCircle />
              <span>{phase}</span>
            </div>
          ) : (
            <div className="hf-pickers">
              <label className="hf-picker" title={providerName}>
                <Mark name={provider} />
                <span>{providerName}</span>
                <ChevronDown />
                <select
                  aria-label="Handoff provider"
                  disabled={saving}
                  value={provider}
                  onChange={(e) => {
                    choose(e.target.value as Subscription)
                    warn('')
                  }}
                >
                  {vendors.map((p) => (
                    <option key={p} value={p}>
                      {harnessLabel(p)}
                      {status && !status[p]?.available ? ' · Sign in' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {!status ? (
                <span role="status">Checking…</span>
              ) : !account?.available ? (
                <Btn title="Open provider settings" disabled={saving} onClick={settings}>
                  Connect <ArrowUpRight />
                </Btn>
              ) : (
                <label className="hf-picker" title={model}>
                  <span>{options.includes(model) ? modelLabel(model) : 'Choose model'}</span>
                  <ChevronDown />
                  <select
                    aria-label="Handoff model"
                    disabled={saving}
                    value={model}
                    onChange={(e) => {
                      setModels({ ...models, [provider]: e.target.value })
                      warn('')
                    }}
                  >
                    {!options.includes(model) && (
                      <option value={model} disabled>
                        Choose model
                      </option>
                    )}
                    {options.map((id) => (
                      <option key={id} value={id}>
                        {modelLabel(id)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          <div className="hf-actions">
            {phase ? (
              <Btn title="Cancel generation" onClick={stop}>
                <Square size={12} fill="currentColor" /> Cancel
              </Btn>
            ) : (
              <Btn
                title={action}
                className={entry ? '' : 'primary'}
                disabled={!ready || busy}
                onClick={generate}
              >
                {entry && <RotateCcw />}
                {action}
              </Btn>
            )}
            {entry && !phase && (
              <Btn title="Export ZIP" className="primary" disabled={!canShare} onClick={exportZip}>
                <FileArchive />
                {saving ? 'Saving…' : 'Export ZIP'}
              </Btn>
            )}
          </div>
        </div>
      </div>

      {!phase && (error || !fresh) ? (
        <div className="hf-error" role="alert">
          {error || 'The design changed. Regenerate to update the prompt and ZIP.'}
        </div>
      ) : !entry || provider !== entry.provider ? (
        <div className="hf-disclosure">
          {providerName} receives the design’s text, layout, styles and your instructions.
        </div>
      ) : null}
    </dialog>
  )
}
