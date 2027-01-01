import { SystemBuild } from './SystemBuild'
import { sourceSample } from './system-progress'
import { SystemSuggestions } from './ChatSuggestions'
import { SystemQueue } from './SystemQueue'
import { FollowUpDelivery } from './CommentQueue'
import { ChatComposer, ChatFrame, ChatFeed, SystemWindow } from './ChatFrame'
import { Mic, useVoice } from './Inputs'
import { preferences, usePreferences } from './preferences'
import { searchableAsk } from './chat-tools'
import { folderChatSearch } from './related-chats'
import { Markdown } from './SystemText'
import { createPortal } from 'react-dom'
import { Library } from './studio-icons'
import { useContext, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ListChecks,
  ArrowLeft,
  ArrowRight,
  Archive,
  WandSparkles,
  SlidersHorizontal,
  Blocks,
  Ellipsis,
  FileText,
  FolderOpen,
  Image as Picture,
  LoaderCircle,
  Paperclip,
  Redo2,
  SearchCode,
  Square,
  Undo2,
  X,
} from 'lucide-react'
import { Timeline } from './Activity'
import { readAttachment } from './attachments'
import { applyBrand } from './brand'
import { addActivity, route as routeKey, routedModel, sessions, unavailable } from './dispatch'
import { FavoritePicker, modelLabel } from './FavoritePicker'
import { DesignSource, StyleSample, folderExtra, systemBase, type Scope } from './DesignSource'
import { Mark, useProviderInfo } from './HarnessMark'
import { systemChatTitle } from './session-title'
import { collectSystem, type Brand, type SavedSystem } from './model'
import { textOnly } from './provider-options'
import {
  systemOutbox,
  usesProjectSystem,
  useSystemSession,
  type Extra,
  type Draft,
  type FollowUp,
  type Turn,
} from './system-session'
import {
  cleanError,
  current,
  readWorkspace,
  edit,
  notice,
  save as saveLibrary,
  update,
  useDB,
} from './store'
import {
  hasChanges,
  projectReadRequest,
  readSystemReply,
  systemPrompt,
  type SystemAttachment,
  type SystemTurn,
} from './system-assistant'
import {
  brandFrom,
  changes,
  compiledTokens,
  filesOf,
  readTokens,
  rename,
  starterFiles,
  syncGroups,
  writeIndex,
  writeTokens,
  type Change,
  type Section,
  type SystemFiles,
} from './system-files'
import { dataUri, exportSystemZip, importSystemFile } from './system-pack'
import { applyReply, type Uploads } from './system-proposals'
import { contrast, luminance, rgb } from './system-tokens'
import { SystemView } from './SystemView'
import { Btn, Menu, Modal } from './ui'
import './system.css'

type Report = NonNullable<Awaited<ReturnType<typeof window.studio.extract>>>
const hasStyles = (r: Report) =>
  !!(r.colors.length || r.fonts.length || r.radii.length || r.spacing.length || r.patterns?.length)
const fileSummary = (report: Report) => {
  const count = report.files || report.projectFiles?.length || 0
  return count + (count === 1 ? ' file ' : ' files ') + (report.files ? 'scanned' : 'found')
}
const validFont = (font: string) => /^[\p{L}\p{N} ._-]{1,100}$/u.test(font)
const chroma = (hex: string) => {
  const c = rgb(hex)!.slice(0, 3)
  return Math.max(...c) - Math.min(...c)
}
// Prefer role names in the repository. Avoid pairing two low-contrast neutrals
// when the repository contains colors from both dark and light appearances.
function fromReport(source: Report, base: Brand) {
  const palette = source.colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c.value))
  const named = (re: RegExp) => palette.find((c) => re.test(c.name))?.value
  const bg =
    named(/(^|[-_. ])(background|surface|canvas|bg)($|[-_. ])/i) ??
    palette.find((c) => luminance(c.value) > 0.88)?.value ??
    base.background
  const fallback = luminance(bg) > 0.179 ? '#161819' : '#FFFFFF'
  const fg =
    [
      named(/(^|[-_. ])(text|foreground|ink|fg)($|[-_. ])/i),
      ...palette.filter((c) => chroma(c.value) < 0.15).map((c) => c.value),
      ...palette.map((c) => c.value),
      base.foreground,
    ].find((c) => c && contrast(c, bg) >= 4.5) ?? fallback
  const accent =
    named(/(^|[-_. ])(accent|brand|primary|action)($|[-_. ])/i) ??
    palette.find((c) => chroma(c.value) > 0.15)?.value ??
    base.accent
  const fonts = source.fonts.filter(validFont)
  return {
    ...base,
    background: bg,
    foreground: fg,
    accent,
    font: fonts[0] ?? base.font,
    heading: fonts.find((name, i) => i > 0 && !/mono|code/i.test(name)) ?? fonts[0] ?? base.heading,
    radius: source.radii.find((r) => r >= 0 && r <= 64) ?? base.radius,
    spacing: source.spacing.find((r) => r > 0 && r <= 48) ?? base.spacing,
  }
}

export async function exportSystem(brand: Brand) {
  try {
    if (await window.studio.saveKit(brand.name, exportSystemZip(brand))) notice('Design system exported')
  } catch (e) {
    notice(cleanError(e))
  }
}

type SystemOptions = {
  projectSetup?: boolean
  close: () => void
  library?: SavedSystem | true
  imported?: Brand
  template?: Brand
  target?: string
  fresh?: boolean
  derive?: Scope
}
export function System(props: SystemOptions) {
  const db = useDB()
  const context = current(props.target ? { ...db, current: props.target } : db)
  const { w, d, c } = context
  return <SystemWorkspace key={[w.id, d.id, c.id].join('/')} context={context} {...props} />
}
const accepted = '.png,.jpg,.jpeg,.webp,.svg,.pdf,.md,.txt,.json,.css,.html,.zip'
const untitled = 'Untitled system'

// A lightweight status can arrive before the account name is known. Capture
// the first matching identity even if the chat is hidden or the editor closed.
// The queue owns these routes, so removing messages can release them normally.
const awaitingIdentity = new Set<WeakRef<FollowUp['via']>>()
if (typeof window !== 'undefined')
  window.addEventListener('provider-info', (event) => {
    const accounts = (event as CustomEvent<Awaited<ReturnType<typeof window.studio.providers>>>).detail
    for (const ref of awaitingIdentity) {
      const via = ref.deref()
      if (via && via.key === routeKey(via.route)) via.identity ||= accounts?.[via.route.provider]?.identity
      if (!via || via.identity) awaitingIdentity.delete(ref)
    }
  })

function SystemWorkspace({
  projectSetup,
  context,
  close,
  library,
  imported,
  template,
  derive,
  fresh,
  target,
}: SystemOptions & { context: ReturnType<typeof current> }) {
  const { w, d, project, c } = context
  const [persistent] = useState(
    () =>
      !library &&
      !imported &&
      !template &&
      ((!fresh && !derive) || (!w.data.brand && !w.systemEditor && !w.projectSystem)),
  )
  const [shared] = useState(
    () => !!projectSetup || (persistent && !fresh && !derive && usesProjectSystem(project, w)),
  )
  const canApply = !projectSetup && !library && (!target || target === current().w.id) && d.kind !== 'video'
  const original = shared
    ? project.brand
    : (template ??
      imported ??
      (library && library !== true ? library.brand : fresh || library || derive ? undefined : w.data.brand))
  const owner = shared ? project : w
  const editorSession = useSystemSession(
    persistent ? { id: owner.id, project: shared, saved: owner.systemEditor } : undefined,
    () => {
      const source = derive && folderExtra(derive)
      return {
        original,
        draft: original ? { files: filesOf(original), name: original.name } : { files: {}, name: '' },
        follow: original?.follow ?? true,
        route: { provider: c.provider, model: c.model, options: c.options },
        extras: source?.frames ? [source] : [],
        brief: source?.frames
          ? 'Make a design system from these designs. Keep the recurring colors and type.'
          : '',
      }
    },
  )
  const { field, live, pending, imageTask } = editorSession
  const start = editorSession.initial.draft
  const [draft, setDraft] = field('draft')
  const [past, setPast] = field('past')
  const [future, setFuture] = field('future')
  const [follow, setFollow] = field('follow')
  const empty = !Object.keys(draft.files).length
  const [turns, setTurns] = field('turns')
  const [extras, setExtras] = field('extras')
  const [brief, write] = field('brief')
  const [request, setRequest] = field('request')
  const [outbox, setOutbox] = field('outbox')
  const [retryExtras, setRetryExtras] = field('retryExtras')
  const [reading, read] = useState('')
  const [problem, warn] = useState('')
  const [picking, setPicking] = useState(false)
  const [leaving, leave] = useState(false)
  const [over, setOver] = useState(false)
  const [theme, setTheme] = useState('')
  const [spot, show] = useState<{ section: Section; id: string; at: number }>()
  const [route, setRoute] = field('route')
  const { info } = useProviderInfo()
  const [activityTick, refresh] = useState(0)
  const [painting, setPainting] = field('painting')
  const host = document.getElementById('system-host')
  const tab = document.getElementById('system-tab')
  const layout = useContext(SystemWindow)
  const settings = layout?.settings
  const openModels = () => layout?.openModels()
  const visible = layout?.chat ?? true
  const mount = layout?.mounted
  useLayoutEffect(() => {
    mount?.(true)
    return () => mount?.(false)
  }, [mount])
  const prefs = usePreferences()
  const voice = useVoice('design-system', {
    insert: (text) => write((old) => [old.trimEnd(), text].filter(Boolean).join(' ')),
    error: warn,
  })
  const [threads, storeThreads] = field('threads')
  function switchThread(index?: number) {
    layout?.show(true)
    const target = index === undefined ? undefined : threads[index]
    const remaining = threads.filter((_, i) => i !== index)
    if (turns.length || brief || extras.length || outbox.items.length || outbox.recovered.length)
      remaining.unshift({ turns, brief, extras, outbox, retryExtras })
    storeThreads(remaining)
    setTurns(target?.turns ?? [])
    write(target?.brief ?? '')
    setExtras(target?.extras ?? [])
    setOutbox(target?.outbox ?? systemOutbox())
    setRetryExtras(target?.retryExtras)
    warn('')
    requestAnimationFrame(() => input.current?.focus())
  }
  const input = useRef<HTMLTextAreaElement>(null)
  const editorPane = useRef<HTMLElement>(null)
  const naming = useRef(false)
  const priorName = useRef('')
  const feed = useRef<HTMLDivElement>(null)
  const followActivity = useRef(true)
  const picker = useRef<HTMLInputElement>(null)
  const model = routedModel({ ...c, ...route })
  const display = modelLabel(model) || route.provider
  const [saveRequest, queueSave] = field('saveRequest')
  const waiting = !!request
  const queued = !!outbox.items.length
  const unsent = !!(brief.trim() || extras.length)
  const transientQueue = !persistent && (queued || threads.some((t) => t.outbox.items.length))
  const dirty = draft !== start || follow !== (original?.follow ?? true) || !!imported
  const brand = useMemo(
    () => brandFrom(draft.files, draft.name.trim() || untitled, follow, original),
    [draft, follow, original],
  )

  const put = useCallback((next: Draft) => {
    live.current = next
    setDraft(next)
  }, [])
  const commit = useCallback(
    (next: Draft) => {
      const before = live.current
      setPast((list) => [...list.slice(-99), before])
      setFuture([])
      put(next)
    },
    [put],
  )
  function step(redo: boolean) {
    const from = redo ? future : past
    const next = from.at(-1)
    if (!next || waiting) return
    const now = live.current
    ;(redo ? setFuture : setPast)(from.slice(0, -1))
    ;(redo ? setPast : setFuture)((list) => [...list, now])
    put(next)
  }
  // Every hand edit takes the same checked path as a reply.
  const change = (patch: Parameters<Parameters<typeof SystemView>[0]['change']>[0]) => {
    const now = live.current
    try {
      commit(applyReply(now.files, now.name, { answer: '', ...patch }, { base: now.files }))
    } catch (e) {
      return cleanError(e).replace(/ Nothing was applied\.$/, '')
    }
  }
  function ask(text: string) {
    layout?.show(true)
    write((old) => (old.trim() ? old.trimEnd() + '\n' : '') + text)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(1e6, 1e6)
    })
  }

  useEffect(() => {
    if (picking || settings) return
    if (naming.current && !empty) {
      naming.current = false
      editorPane.current?.querySelector<HTMLInputElement>('.sw-name')?.select()
    } else if (!document.activeElement?.closest('.cq-editor')) input.current?.focus()
  }, [picking, settings, empty, visible])
  useEffect(() => {
    followActivity.current = true
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [turns, waiting, visible])
  useLayoutEffect(() => {
    if (waiting && followActivity.current && feed.current)
      feed.current.scrollTop = feed.current.scrollHeight
  }, [activityTick, waiting])
  useEffect(() => {
    if (!waiting) return
    const tick = () => refresh((n) => n + 1)
    window.addEventListener('turn', tick)
    return () => window.removeEventListener('turn', tick)
  }, [waiting])
  useEffect(
    () => () => {
      if (persistent) return
      const id = pending.current
      pending.current = ''
      if (id) {
        sessions.delete(id)
        void window.studio.stop(imageTask.current || id).catch(() => {})
      }
    },
    [],
  )
  const confirmExit = !persistent && !!(dirty || waiting || unsent || transientQueue)
  useEffect(() => {
    if (!host) return
    function navigate(event: MouseEvent) {
      const target = event.target as Element
      if (
        !target.closest(
          '.sidebar .sb-row,.sidebar .side-actions button,.tabs .navigator button,.tabs .tab',
        ) ||
        target.closest('#system-tab,[title="Toggle sidebar"],.chat-reopen')
      )
        return
      if (confirmExit) {
        event.preventDefault()
        event.stopPropagation()
        leave(true)
      } else if (!library || !target.closest('.navigator [title="Back"]')) close()
    }
    document.addEventListener('click', navigate, true)
    return () => document.removeEventListener('click', navigate, true)
  })
  function quit() {
    if (confirmExit) leave(true)
    else close()
  }
  function saveWhenReady(id: string) {
    if (queued || transientQueue || (!persistent && unsent)) {
      layout?.show(true)
      return warn('Finish or clear the pending messages before scheduling a save.')
    }
    queueSave(id)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (settings) return
      if (picking) {
        e.stopPropagation()
        if ((e.metaKey || e.ctrlKey) && ['s', 'j'].includes(e.key.toLowerCase())) e.preventDefault()
        return
      }
      const field = (e.target as Element).closest?.('input:not([type=color]),textarea,select')
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j' && layout) {
        e.stopPropagation()
        e.preventDefault()
        layout.show(!visible)
      } else if (e.key === 'Escape') {
        // The studio closes its dialog on Escape. A draft asks first.
        e.stopPropagation()
        if (e.defaultPrevented || document.querySelector('.sw .popover, .sw :popover-open')) return
        if (leaving) leave(false)
        else quit()
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !field) {
        e.preventDefault()
        e.stopPropagation()
        step(e.shiftKey)
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (request) saveWhenReady(request.id)
        else if (!empty) save(false)
      }
    }
    // Electron dispatches menu accelerators as actions instead of key presses.
    const action = (event: Event) => {
      const command = (event as CustomEvent).detail
      if (command !== 'newchat' && command !== 'save') return
      event.stopImmediatePropagation()
      if (picking || settings || leaving) return
      if (command === 'newchat') {
        if (!waiting && !reading && !voice.active) switchThread()
      } else if (request) saveWhenReady(request.id)
      else if (!empty) save(false)
    }
    window.addEventListener('action', action, true)
    document.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('action', action, true)
      document.removeEventListener('keydown', key)
    }
  })

  async function attach(files: File[]) {
    if (!files.length || reading) return
    if (waiting) return warn('Wait for this reply to finish before attaching files.')
    warn('')
    read('Reading ' + (files.length === 1 ? files[0].name : files.length + ' files') + '…')
    try {
      const added: Extra[] = []
      for (const file of files) {
        if (/\.zip$/i.test(file.name)) {
          if (!empty) throw Error('Open a design system ZIP from the Design systems window.')
          const next = await importSystemFile(file)
          commit({ files: filesOf(next), name: next.name })
          continue
        }
        if (/\.svg$/i.test(file.name)) {
          if (file.size > 256 * 1024) throw Error('Choose an SVG under 256 KB.')
          const text = await file.text()
          if (!/<svg[\s>]/i.test(text)) throw Error(file.name + ' is not a readable SVG.')
          added.push({
            id: 'file-' + crypto.randomUUID().slice(0, 8),
            kind: 'svg',
            name: file.name,
            text,
            path: file.name,
            value: text,
          })
          continue
        }
        const item = await readAttachment(file)
        const id = 'file-' + crypto.randomUUID().slice(0, 8)
        if (item.kind === 'image') {
          const small = file.size <= 2 * 1024 * 1024
          added.push({
            id,
            kind: 'image',
            name: item.name,
            data: item.data,
            palette: item.palette,
            path: small ? file.name : item.data.startsWith('data:image/png') ? 'image.png' : 'image.jpg',
            value: small ? dataUri(file.name, new Uint8Array(await file.arrayBuffer())) : item.data,
          })
        } else added.push({ id, kind: 'text', name: item.name, text: 'text' in item ? item.text : '' })
      }
      const next = [...extras, ...added]
      if (next.filter((x) => x.kind === 'image').length > 4)
        throw Error('Attach up to four images at once.')
      if (next.length > 12) throw Error('Attach up to 12 files at once.')
      setExtras(next)
    } catch (e) {
      warn(cleanError(e))
    } finally {
      read('')
      input.current?.focus()
    }
  }
  // Library systems are independent of the folder behind the library.
  const repository = !library && project.id === current().project.id && project.path ? project : undefined
  async function scan(path?: string) {
    // The host verifies the active project against the saved library. Flush
    // a just-opened folder before scanning, including a fast first message.
    if (path && !(await saveLibrary())) throw Error('Could not save the selected project. Try again.')
    return window.studio.extract(path)
  }
  useEffect(() => {
    if (projectSetup && repository && !original && !owner.systemEditor && !waiting)
      void extract(repository.path)
  }, [])
  async function extract(path?: string) {
    if (reading || pending.current) return
    read('Reading styles…')
    warn('')
    try {
      const report = await scan(path)
      if (!report) return
      if (!hasStyles(report) && !report.projectFiles?.length)
        throw Error('No interface styles found. Choose a folder with HTML, CSS or UI components.')
      if (projectSetup && !original)
        write(
          (text) =>
            text ||
            'Build a design system matching this app. Use its colors, typography, spacing and recurring components.',
        )
      setExtras((list) => [
        ...list.filter((x) => x.kind !== 'code'),
        { id: 'code', kind: 'code', name: report.source, report },
      ])
    } catch (e) {
      warn(cleanError(e))
    } finally {
      read('')
      input.current?.focus()
    }
  }
  function startEditing(source: Brand) {
    naming.current = true
    commit({ files: starterFiles({ ...source, name: untitled }), name: untitled })
  }
  function byHand() {
    const code = extras.find((x) => x.kind === 'code')
    const folder = extras.find((x) => x.kind === 'folder')
    // The name is sent with later messages, so never fill in a folder or repository name.
    const base = systemBase(untitled)
    const from = code
      ? fromReport(code.report, base)
      : folder?.frames
        ? { ...folder.brand, name: base.name }
        : base
    startEditing(from)
  }

  function blocked(item: FollowUp) {
    if (editorSession.initial.original !== original)
      return 'The folder’s design system changed. Check the draft before sending a new message.'
    if (
      unavailable(route.provider) ||
      item.via.key !== routeKey(route) ||
      (item.via.identity && item.via.identity !== info[route.provider]?.identity) ||
      item.imageProfile !== (info.Codex?.activeProfile ?? '')
    )
      return 'Restore the original model, options and account to resume.'
  }
  function promote(item: FollowUp) {
    if (request?.stopping) return
    const reason = blocked(item)
    if (reason) return setOutbox((q) => ({ ...q, paused: reason, priority: undefined }))
    setOutbox((q) => ({ ...q, priority: item.id }))
    if (request) void stop(true)
  }
  function submit(delivery: 'auto' | 'now' | 'queue' = 'auto') {
    const text = brief.trim() || (extras.length ? 'Create a design system from what I attached.' : '')
    if (!text || reading || request?.stopping) return
    if (!waiting && delivery !== 'queue') return void send(text, extras, true)
    if (extras.length) return warn('Only text messages can be queued. Send attachments separately.')
    if (outbox.items.length >= 24) return warn('Finish or remove a queued message first.')
    const item: FollowUp = {
      id: crypto.randomUUID(),
      text,
      via: { route, key: routeKey(route), identity: info[route.provider]?.identity },
      imageProfile: info.Codex?.activeProfile ?? '',
    }
    if (!item.via.identity) awaitingIdentity.add(new WeakRef(item.via))
    setOutbox((q) => ({ ...q, items: [...q.items, item] }))
    write('')
    warn('')
    if (saveRequest) {
      queueSave('')
      notice('Queued save canceled to keep the follow-up open.')
    }
    if (delivery === 'now') promote(item)
    input.current?.focus()
  }
  function retry(previous: Turn) {
    // When the user is already drafting the next message, leave its text
    // and references alone. Only retry with the failed turn's own files.
    if (!retryExtras && brief === previous.text) return void send(previous.text, extras, true)
    if (!retryExtras && previous.extras?.length) {
      if (brief || extras.length) return warn('Finish your draft before restoring this message.')
      write(previous.text)
      warn('Reattach the original references and send this message again.')
      input.current?.focus()
      return
    }
    void send(previous.text, retryExtras ?? [], false)
  }
  // Only dispatch in the originating editor, after rendering the previous
  // result. Each turn gets the latest files, undo state and conversation.
  useEffect(() => {
    if (
      request ||
      pending.current ||
      saveRequest ||
      reading ||
      picking ||
      settings ||
      leaving ||
      voice.active
    )
      return
    const q = editorSession.state.outbox
    const item = q.priority
      ? q.items.find((i) => i.id === q.priority)
      : q.paused === undefined && q.items[0]
    if (!item) return
    const reason = blocked(item)
    if (reason) return setOutbox({ ...q, paused: reason, priority: undefined })
    const items = q.items.filter((i) => i !== item)
    setOutbox({ ...q, items, paused: items.length ? q.paused : undefined, priority: undefined })
    void send(item.text, [], false)
  })

  async function send(text: string, extras: Extra[], consume: boolean) {
    if (!text || pending.current || reading) return
    const id = 'system-' + crypto.randomUUID()
    const base = live.current
    const isNew = !Object.keys(base.files).length
    const history: Turn[] = [
      ...turns,
      { id: id + '-user', role: 'user', text, extras: extras.map((x) => x.name) },
    ]
    pending.current = id
    const started = Date.now()
    const source = sourceSample(extras)
    const detail = [
      [source.colors.length, 'color'],
      [source.fonts.length, 'font'],
      [source.parts.length, 'component'],
    ]
      .filter(([count]) => count)
      .map(([count, name]) => count + ' ' + name + (count === 1 ? '' : 's'))
      .join(' · ')
    sessions.set(id, {
      started,
      events:
        source.source && detail
          ? [{ kind: 'status', state: 'done', label: 'Read styles from ' + source.source, detail }]
          : [],
      system: {},
    })
    setTurns(history)
    setRequest({ id, started, extras })
    setRetryExtras(undefined)
    if (consume) {
      write('')
      setExtras([])
    }
    warn('')
    const nameChat = !history.some((t) => t.role === 'assistant' && !t.problem)
    let title: string | undefined
    const finish = (turn: Omit<Turn, 'id' | 'role'>) =>
      setTurns([
        ...history,
        {
          id,
          role: 'assistant',
          ...(title && !turn.problem && { title }),
          provider: route.provider,
          modelName: display,
          events: sessions.get(id)?.events,
          ms: Date.now() - started,
          ...turn,
        },
      ])
    try {
      const blind = textOnly(route.provider)
      const images = extras.filter((x) => x.kind === 'image')
      const uploads: Uploads = Object.fromEntries(
        extras.flatMap((x) =>
          x.kind === 'image' || x.kind === 'svg'
            ? [[x.id, { name: x.name, path: x.path, value: x.value }]]
            : [],
        ),
      )
      let report = extras.find((x) => x.kind === 'code')?.report
      let folder = extras.find((x) => x.kind === 'folder')
      let projectUnavailable = false
      // Resolve the source per turn, including retries and queued messages.
      // Explicit references take priority over the folder behind the editor.
      if (!report && !folder && repository) {
        const event = { id: 'project-scan', kind: 'status' as const }
        addActivity(id, { ...event, state: 'running', label: 'Reading project styles' })
        try {
          report = await scan(repository.path)
        } catch {
          // A disconnected drive should not prevent editing the draft.
        }
        if (pending.current !== id) return
        projectUnavailable = !report
        addActivity(id, {
          ...event,
          state: report ? 'done' : 'error',
          label: report ? fileSummary(report) : 'Could not read the linked project',
        })
        if (report) {
          const sample: Extra = { id: 'code', kind: 'code', name: report.source, report }
          setRequest({ id, started, extras, samples: [...extras, sample] })
        }
      } else if (!library && !project.path && !extras.length) {
        const sample = folderExtra({ w })
        if (sample.frames) folder = sample
      }
      const conversation: SystemTurn[] = (prefs.includeHistory ? history : history.slice(-1)).map((t) => ({
        role: t.role,
        text: t.problem
          ? 'My reply was not applied. ' + t.text
          : t.text + (t.after && !kept(t) ? ' (The user undid this.)' : ''),
      }))
      // Library and project systems can be opened from several folders.
      // Only a system owned by this folder has a single chat boundary.
      const lookup =
        persistent && !shared && folderChatSearch(w, undefined, prefs)
          ? (query: string) => {
              if (pending.current !== id) throw Error('Stopped')
              const live = readWorkspace(w.id)
              addActivity(id, { kind: 'tool', label: 'Searched folder chats', state: 'done' })
              return live && folderChatSearch(live, undefined, preferences())?.(query)
            }
          : undefined
      const context = {
        nameChat,
        name: base.name,
        files: base.files,
        fresh: isNew,
        publicPreview: route.provider === 'Codex',
        conversation,
        projectUnavailable,
        projectFiles: repository && report?.projectFiles,
        codeStyles:
          report && hasStyles(report)
            ? {
                colors: report.colors.slice(0, 60),
                fonts: report.fonts,
                radii: report.radii,
                spacing: report.spacing,
                patterns: report.patterns,
              }
            : undefined,
        folderStyles: folder?.summary,
        attachments: extras.flatMap((x): SystemAttachment[] =>
          x.kind === 'image'
            ? [
                {
                  id: x.id,
                  name: x.name,
                  kind: x.kind,
                  text: blind
                    ? 'You cannot see this image. Its main colors are ' + x.palette.join(', ')
                    : undefined,
                },
              ]
            : x.kind === 'svg' || x.kind === 'text'
              ? [{ id: x.id, name: x.name, kind: x.kind, text: x.text }]
              : [],
        ),
      }
      const { prompt, sent, available } = systemPrompt(context)
      const askModel = searchableAsk((input: string) => {
        if (pending.current !== id) throw Error('Stopped')
        return window.studio.ask(
          id,
          route.provider,
          input,
          model,
          blind ? [] : images.map((x) => x.data),
          route.options,
        )
      }, lookup)
      let raw = await askModel(prompt)
      if (pending.current !== id) return
      const requested = projectReadRequest(raw, available)
      if (requested && repository) {
        // The user can switch projects during inference. The host checks
        // again, and the original evidence is still useful if access ended.
        const files = requested.length
          ? await window.studio.readProjectFiles(repository.path, requested).catch(() => [])
          : []
        const projectExcerpts = files.filter((file) => 'text' in file)
        if (pending.current !== id) return
        addActivity(id, {
          kind: 'status',
          state: projectExcerpts.length ? 'done' : 'error',
          label: projectExcerpts.length ? 'Read project files' : 'Project files unavailable',
          detail: projectExcerpts.map((file) => file.path).join(', '),
        })
        raw = await askModel(systemPrompt({ ...context, projectExcerpts }).prompt)
        if (pending.current !== id) return
      }
      const reply = readSystemReply(raw)
      if (nameChat) title = reply.title
      if (!hasChanges(reply)) return finish({ text: reply.answer })
      let preview: Turn['preview']
      if (reply.generateImage) {
        if (
          !/\b(?:generate|paint|create|illustrate|draw|make|add|genera|crea|dibuja|haz)\b/i.test(text) ||
          !/\b(?:icons?|logos?|images?|pictures?|illustrations?|photos?|artwork|iconos?|imagen|imágenes|fotos?)\b/i.test(
            text,
          ) ||
          /\b(?:do not|don.t|never|avoid|without generating|explain|how to)\b/i.test(text)
        )
          throw Error('Ask to generate an image or icon to add it to the system.')
        const { name, group, prompt } = reply.generateImage
        const mediaId = crypto.randomUUID()
        const path = 'assets/' + group + '/' + name + '.png'
        if (base.files[path] !== undefined)
          throw Error('That asset already exists. Choose a different name.')
        imageTask.current = mediaId
        setPainting(true)
        try {
          await window.studio.generateMedia(
            mediaId,
            {
              kind: 'image',
              imageModel: 'codex',
              prompt,
              duration: 0,
            },
            info.Codex?.activeProfile ?? '',
          )
          if (pending.current !== id) return
          const value = await window.studio.readMedia(mediaId)
          if (pending.current !== id) return
          if (!value.startsWith('data:image/png;base64,'))
            throw Error('Could not read the generated image.')
          preview = { name, path }
          uploads[mediaId] = { name, path, value }
          reply.place = { ...reply.place, [path]: mediaId }
          reply.answer = 'Added ' + name + ' to ' + group + '.'
        } finally {
          if (imageTask.current === mediaId) {
            imageTask.current = ''
            setPainting(false)
          }
        }
      }
      const before = live.current
      const after = applyReply(before.files, before.name || untitled, reply, {
        base: base.files,
        sent,
        uploads,
      })
      const list = changes(before.files, after.files)
      if (after.name !== before.name && before.name)
        list.unshift({ id: 'cover', label: 'Name', section: 'overview', status: 'changed' })
      if (!list.length) return finish({ text: reply.answer })
      commit(after)
      finish({ text: reply.answer, preview, changes: list, before, after })
      if (preview) show({ section: 'assets', id: 'asset:' + preview.path, at: started })
      else if (!isNew) show({ section: list[0].section, id: list[0].id, at: started })
    } catch (error) {
      if (pending.current !== id) return
      finish({ text: cleanError(error), problem: true })
      setOutbox((q) =>
        q.items.length ? { ...q, paused: 'The reply failed. Retry or resume when ready.' } : q,
      )
      if (!editorSession.state.brief && !editorSession.state.extras.length) {
        write(text)
        setExtras(extras)
      } else setRetryExtras(extras)
    } finally {
      if (pending.current === id) {
        pending.current = ''
        sessions.delete(id)
        setRequest(undefined)
        if (
          persistent &&
          !editorSession.attached &&
          editorSession.state.saveRequest === id &&
          editorSession.state.turns.at(-1)?.after
        ) {
          queueSave('')
          save(false)
        }
        if (!document.activeElement?.closest('.cq-editor')) input.current?.focus()
      }
    }
  }
  async function stop(interrupt = false) {
    const id = pending.current
    if (!id || !request) return
    pending.current = ''
    sessions.delete(id)
    const last = turns.at(-1)
    queueSave('')
    if (!interrupt)
      setOutbox((q) => (q.items.length ? { ...q, paused: 'Reply stopped.', priority: undefined } : q))
    if (!interrupt && !brief && !extras.length) {
      setTurns(turns.slice(0, -1))
      write(last?.text || '')
      setExtras(request.extras)
    } else {
      setTurns([...turns, { id, role: 'assistant', text: 'Reply stopped.', problem: true }])
      setRetryExtras(request.extras)
    }
    setRequest({ ...request, stopping: true })
    setPainting(false)
    const task = imageTask.current || id
    imageTask.current = ''
    try {
      await window.studio.stop(task)
    } catch (e) {
      setOutbox((q) =>
        q.items.length ? { ...q, paused: 'Could not stop the reply.', priority: undefined } : q,
      )
      warn(cleanError(e))
    } finally {
      setRequest(undefined)
      input.current?.focus()
    }
  }
  // A turn still counts while the draft holds its result or something after it.
  const kept = (turn: Turn) =>
    draft.files === turn.after?.files || past.some((x) => x.files === turn.after?.files)
  const lastTurn = turns.findLast((t) => t.after)
  const marked = useMemo(
    () =>
      new Set(
        // A first version is all new, so there is nothing to point out.
        lastTurn?.after &&
          draft.files === lastTurn.after.files &&
          Object.keys(lastTurn.before!.files).length
          ? lastTurn.changes!.map((x) => x.id)
          : [],
      ),
    [draft, lastTurn],
  )

  async function upload(kind: 'asset' | 'font', list: File[]) {
    const now = live.current
    let files = { ...now.files }
    try {
      for (const file of list) {
        if (file.size > 4 * 1024 * 1024) throw Error('Choose files under 4 MB.')
        const name = file.name.normalize().replace(/[\\/:*?"<>|\p{Cc}]/gu, '-')
        const bytes = new Uint8Array(await file.arrayBuffer())
        if (kind === 'font') {
          const path = 'fonts/' + name
          const family = name
            .replace(/\.[^.]+$/, '')
            .replace(/[-_](?:regular|variable|vf|bold|medium|italic|light|semibold).*$/i, '')
            .replace(/[-_]+/g, ' ')
          files[path] = dataUri(name, bytes)
          const tokens = structuredClone(readTokens(files))
          const type = (tokens.type ??= {})
          type.fonts = [
            ...(type.fonts ?? []).filter((f) => f.file !== name && f.file !== path),
            {
              family,
              file: name,
              weight: /bold/i.test(name) ? '700' : /variable|vf/i.test(name) ? '100 900' : '400',
            },
          ]
          type.families = { ...type.families }
          if (!Object.values(type.families).some((v) => v.includes(family)))
            type.families[family.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'custom'] =
              '"' + family.replace(/["\\()<>;{}]/g, '') + '", sans-serif'
          files = writeTokens(files, tokens)
          continue
        }
        const svg = /\.svg$/i.test(name)
        const text = svg ? new TextDecoder().decode(bytes) : ''
        if (svg && !/<svg[\s>]/i.test(text)) throw Error(file.name + ' is not a readable SVG.')
        const group = /logo|wordmark|brand/i.test(name) ? 'Logos' : svg ? 'Icons' : 'Images'
        files['assets/' + group + '/' + name] = svg ? text : dataUri(name, bytes)
      }
      if (live.current !== now) throw Error('The system changed while the files were read. Add them again.')
      commit({ ...now, files: syncGroups(files) })
    } catch (e) {
      warn(cleanError(e))
    }
  }

  function values(): Brand {
    const { draft, follow, turns } = editorSession.state
    const lastTurn = turns.findLast((t) => t.after)
    const name = draft.name.trim() || untitled
    // Nothing changed inside, so keep the saved copy exactly as it was.
    if (original && draft.files === start.files && (!original.kit?.files || name === original.name))
      return { ...original, name, follow }
    const files = writeIndex(rename(draft.files, name), (index) => {
      const { changes: list } = lastTurn ?? {}
      index.lastChange = {
        by: 'Sorolla',
        at: new Date().toISOString(),
        via: 'sorolla',
        note: list?.length
          ? 'Changed ' +
            list
              .slice(0, 6)
              .map((x) => x.label)
              .join(', ')
          : 'Edited in Sorolla',
      }
    })
    return brandFrom(files, name, follow, original)
  }
  function save(apply: boolean) {
    if (!Object.keys(live.current.files).length || editorSession.state.request) return
    if (transientQueue) {
      leave(false)
      layout?.show(true)
      return warn('Finish or clear the pending messages before saving and closing.')
    }
    // A keyboard save can arrive while a field is still being edited.
    const pane = editorPane.current
    pane?.querySelector<HTMLInputElement>('.sd input:focus')?.blur()
    const invalid = pane?.querySelector<HTMLInputElement>('.sd-value input:invalid')
    if (invalid) {
      leave(false)
      invalid.focus()
      return
    }
    const next = values()
    let applied = false
    update((s) => {
      if (shared) {
        const parent = s.projects.find((p) => p.id === project.id)
        if (!parent) return
        if (parent.brand) collectSystem(s, parent.brand)
        parent.brand = next
        for (const space of parent.workspaces) {
          if (space.projectSystem ?? !space.data.brand) {
            space.projectSystem = true
            space.data.brand = { ...next }
          }
        }
      } else if (!library) {
        const folder = s.projects.flatMap((p) => p.workspaces).find((space) => space.id === w.id)
        if (!folder) return
        if (folder.data.brand) collectSystem(s, folder.data.brand)
        folder.projectSystem = false
        folder.data.brand = { ...next }
      }
      applied = true
      collectSystem(s, next, library && library !== true ? library.id : undefined)
    })
    if (!applied) return
    if (apply && canApply)
      edit((design) => {
        design.useSystem = true
        applyBrand(design, next)
      })
    if (persistent) editorSession.saved()
    if (editorSession.attached) close()
    notice(
      shared
        ? 'Saved project system for ' + project.name
        : library
          ? 'Saved in Design systems'
          : apply
            ? 'Applied to ' + d.name + ' · ⌘Z to undo'
            : 'Saved in ' + w.name,
    )
  }

  // Only save a successful edit from the specific turn the user selected.
  useEffect(() => {
    if (!saveRequest || request) return
    queueSave('')
    const result = turns.at(-1)
    if (!persistent && unsent) return warn('Queued save canceled to keep your draft open.')
    if (result?.id === saveRequest && result.after && result.after.files === draft.files && !leaving)
      save(false)
  }, [saveRequest, request, turns, draft.files, leaving])

  const intro = empty && !turns.length
  const localStyles = useMemo(() => {
    if (!intro || !canApply || !d.frames.length) return
    const result = folderExtra({ w, design: d.id })
    return result.frames ? result.brand : undefined
  }, [intro, canApply, d, w])
  const folderSource = extras.find((x) => x.kind === 'folder')
  const evidence = extras.find((x) => x.kind === 'code')?.report
  const measured = evidence && hasStyles(evidence)
  const session = request && sessions.get(request.id)
  const progress = session?.system?.preview
  const activities = session?.events.map((event) =>
    event.id === 'phase' &&
    event.state === 'running' &&
    ['Processing request', 'Writing response'].includes(event.label)
      ? { ...event, label: progress?.phase ?? (empty ? 'Designing the system' : 'Reviewing the system') }
      : event,
  )
  const composer = (
    <ChatComposer
      recording={voice.active}
      className="sw-composer"
      controls={
        <>
          {waiting ? (
            <div className="menu">
              <Btn title="Attachments available after this reply" disabled>
                <Paperclip />
              </Btn>
            </div>
          ) : (
            <Menu title="Attach" up trigger={<Paperclip />}>
              {(done) => (
                <>
                  <button type="button" onClick={() => (done(), picker.current?.click())}>
                    <Picture />
                    Images or files
                  </button>
                  <button type="button" onClick={() => (done(), setPicking(true))}>
                    <Blocks />
                    Existing designs
                  </button>
                  <button type="button" onClick={() => (done(), void extract(repository?.path))}>
                    <SearchCode />
                    Code folder
                  </button>
                  {repository && (
                    <button type="button" onClick={() => (done(), void extract())}>
                      <FolderOpen /> Choose another folder…
                    </button>
                  )}
                  <hr />
                  <button
                    type="button"
                    onClick={() => {
                      done()
                      ask('Generate an icon of ')
                    }}
                  >
                    <WandSparkles />
                    Generate icon
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      done()
                      ask('Generate an image of ')
                    }}
                  >
                    <Picture />
                    Generate image
                  </button>
                  <button
                    type="button"
                    disabled={!!reading}
                    onClick={() => {
                      done()
                      void voice.start(true)
                    }}
                  >
                    <FileText />
                    Transcribe audio
                  </button>
                </>
              )}
            </Menu>
          )}
          <FavoritePicker
            chat={{ provider: route.provider, model, options: route.options }}
            info={info}
            busy={waiting}
            settings={openModels}
            onChange={(provider, next, options) =>
              setRoute({ provider, model: next, options: options ?? {} })
            }
          />
          <span className="grow" />
          {(waiting || outbox.paused !== undefined) &&
            brief.trim() &&
            !extras.length &&
            !reading &&
            !request?.stopping && (
              <FollowUpDelivery
                busy={waiting}
                interrupt={waiting ? 'interrupt' : undefined}
                commandEnter={prefs.commandEnter}
                submit={submit}
              />
            )}
          {!waiting && <Mic start={() => void voice.start()} disabled={!!reading} />}
          {waiting ? (
            <Btn title="Stop" className="cp-send" disabled={request.stopping} onClick={() => void stop()}>
              <Square fill="currentColor" />
            </Btn>
          ) : (
            <Btn
              title="Send"
              className="cp-send"
              disabled={(!brief.trim() && !extras.length) || !!reading}
              onClick={() => submit()}
            >
              <ArrowUp />
            </Btn>
          )}
        </>
      }
    >
      {!!extras.length && (
        <div className="sw-extras">
          {extras.map((x) => (
            <span key={x.id}>
              {x.kind === 'image' ? (
                <img src={x.data} alt="" />
              ) : x.kind === 'code' ? (
                <SearchCode />
              ) : x.kind === 'folder' ? (
                <FolderOpen />
              ) : (
                <FileText />
              )}
              {x.kind === 'folder' ? (
                <button
                  className="sw-change-source"
                  type="button"
                  title="Change source designs"
                  onClick={() => setPicking(true)}
                >
                  <b>{x.name}</b>
                </button>
              ) : (
                <b title={x.name}>{x.name}</b>
              )}
              <Btn
                title={'Remove ' + x.name}
                onClick={() => setExtras((list) => list.filter((y) => y !== x))}
              >
                <X />
              </Btn>
            </span>
          ))}
        </div>
      )}
      {voice.panel}
      <textarea
        hidden={voice.active}
        aria-keyshortcuts={prefs.commandEnter ? 'Meta+Enter' : 'Enter'}
        ref={input}
        aria-label={intro ? 'Describe your brand or product' : 'Message about this system'}
        value={brief}
        rows={1}
        maxLength={8000}
        placeholder={
          waiting
            ? 'Add a follow-up…'
            : intro
              ? 'Describe the colors, type and feel you want…'
              : 'Describe a change…'
        }
        onChange={(e) => write(e.target.value)}
        onPaste={(e) => {
          const files = [...e.clipboardData.files]
          if (!files.length) return
          e.preventDefault()
          void attach(files)
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          const modifier = e.metaKey || e.ctrlKey
          const now = waiting && modifier && (prefs.commandEnter ? e.shiftKey : !e.shiftKey)
          if (now || (!e.shiftKey && (!prefs.commandEnter || modifier))) {
            e.preventDefault()
            if (!e.repeat) submit(now ? 'now' : 'auto')
          }
        }}
      />
    </ChatComposer>
  )
  const notes = (
    <>
      {reading && (
        <p className="sw-note" role="status">
          <LoaderCircle className="spin" />
          {reading}
        </p>
      )}
      {problem && (
        <p className="sw-note sw-problem" role="alert">
          {problem}
        </p>
      )}
      {evidence && (
        <div className="sw-note sw-evidence" role="status">
          <span>{fileSummary(evidence)}</span>
          {evidence.colors.slice(0, 6).map(({ value }) => (
            <i key={value} title={value} style={{ backgroundColor: value }} />
          ))}
          {!!evidence.patterns?.length && (
            <span>
              {evidence.patterns
                .slice(0, 5)
                .map((p) => p.role)
                .join(' · ')}
            </span>
          )}
        </div>
      )}
      {evidence && !evidence.projectFiles && (
        <p className="sw-note">
          Only style values, names and component patterns from the folder are shared. Source files stay on
          this Mac.
        </p>
      )}
      {!evidence && folderSource && (
        <p className="sw-note">Only style values and counts are shared when you send.</p>
      )}
      {textOnly(route.provider) && extras.some((x) => x.kind === 'image') && (
        <p className="sw-note">{display} can’t see images. It gets their main colors instead.</p>
      )}
    </>
  )
  const editor = (
    <div
      className={host ? 'sw sw-file' : 'veil sw'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !brief.trim() && !extras.length) quit()
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.stopPropagation()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        void attach([...e.dataTransfer.files])
      }}
    >
      <section
        ref={editorPane}
        role="dialog"
        aria-label="Design system"
        className="sw-frame"
        data-side={layout?.side || undefined}
      >
        {visible && (
          <ChatFrame
            label="Design system chat"
            close={() => layout?.show(false)}
            settings={openModels}
            start={waiting || reading || voice.active ? undefined : () => switchThread()}
            actions={
              threads.length && !waiting && !reading && !voice.active ? (
                <Menu title="Switch chat" trigger={<span>{systemChatTitle(turns)}</span>}>
                  {(done) => (
                    <>
                      {threads.map((thread, index) => (
                        <button
                          type="button"
                          key={index}
                          onClick={() => {
                            done()
                            switchThread(index)
                          }}
                        >
                          <span>{systemChatTitle(thread.turns, thread.brief)}</span>
                        </button>
                      ))}
                    </>
                  )}
                </Menu>
              ) : undefined
            }
            before={over && <div className="cp-drop">Drop files to attach</div>}
          >
            <ChatFeed role="log" feedRef={feed} onFollow={(value) => (followActivity.current = value)}>
              {!turns.length && !brief && !extras.length && !waiting && !reading && !voice.active && (
                <div className="cp-empty">
                  <SystemSuggestions empty={empty} choose={ask} />
                </div>
              )}
              {turns.map((turn, i) =>
                turn.role === 'user' ? (
                  <article className="cp-user" key={turn.id}>
                    {!!turn.extras?.length && (
                      <div className="sw-sent-files">
                        {turn.extras.map((name, index) => (
                          <span key={index} title={name}>
                            <Paperclip size={13} />
                            <b>{name}</b>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="cp-message-body">{turn.text}</div>
                  </article>
                ) : (
                  <article className="cp-assistant" key={turn.id}>
                    {turn.provider && (
                      <b>
                        <Mark name={turn.provider} />
                        <span>{turn.modelName}</span>
                      </b>
                    )}
                    <Timeline events={turn.events} durationMs={turn.ms} failed={turn.problem} />
                    <div
                      role={turn.problem ? 'alert' : undefined}
                      className={turn.problem ? 'sw-problem' : 'cp-message-body'}
                    >
                      {turn.problem ? turn.text : <Markdown text={turn.text} />}
                    </div>
                    {turn.problem && i === turns.length - 1 && !waiting && (
                      <div className="sw-actions">
                        <Btn
                          title="Try again"
                          disabled={!!reading || voice.active}
                          onClick={() => retry(turns[i - 1])}
                        >
                          Try again
                        </Btn>
                        <Btn title="Provider settings" onClick={openModels}>
                          Model settings
                        </Btn>
                      </div>
                    )}
                    {turn.preview && (turn.after?.files ?? draft.files)[turn.preview.path] && (
                      <button
                        className="sw-preview"
                        disabled={!draft.files[turn.preview.path]}
                        onClick={() =>
                          show({ section: 'assets', id: 'asset:' + turn.preview!.path, at: Date.now() })
                        }
                      >
                        <img src={(turn.after?.files ?? draft.files)[turn.preview.path]} alt="" />
                        <span>
                          {turn.preview.name}
                          <small>{turn.preview.path.split('/')[1]} · PNG</small>
                        </span>
                      </button>
                    )}
                    {turn.changes && !turn.preview && (
                      <Changed
                        files={turn.after?.files}
                        list={turn.changes}
                        open={(x) => show({ section: x.section, id: x.id, at: Date.now() })}
                      />
                    )}
                    {turn.after && !waiting && (
                      <div className="sw-actions">
                        {draft.files === turn.after.files ? (
                          <Btn title="Undo this change" onClick={() => commit(turn.before!)}>
                            <Undo2 />
                            Undo
                          </Btn>
                        ) : (
                          <Btn
                            title={
                              draft.files === turn.before?.files
                                ? 'Redo this change'
                                : 'Go back to this version'
                            }
                            onClick={() => commit(turn.after!)}
                          >
                            <Redo2 />
                            {draft.files === turn.before?.files ? 'Redo' : 'Go back to this version'}
                          </Btn>
                        )}
                      </div>
                    )}
                  </article>
                ),
              )}
              {request && (
                <article className="cp-assistant" aria-label="Response in progress">
                  <b>
                    <Mark name={route.provider} />
                    <span>{display}</span>
                  </b>
                  <Timeline
                    start={request.started}
                    events={activities}
                    streaming={!!progress}
                    showSteps={empty}
                  />
                  {progress?.update && <div className="cp-message-body">{progress.update}</div>}
                </article>
              )}
            </ChatFeed>
            <SystemQueue session={editorSession} promote={promote} restore={ask} />
            {notes}
            {painting && (
              <p className="sw-note" role="status">
                Generating image with Codex…
              </p>
            )}
            {composer}
          </ChatFrame>
        )}

        <header className="sw-top">
          {library && (
            <Btn title="Back to library" onClick={quit}>
              <ArrowLeft />
            </Btn>
          )}
          <div className="sw-identity">
            <Library aria-hidden="true" />
            <div>
              {empty ? (
                <h2 className="sw-title">
                  {shared ? project.name : persistent ? 'Design system' : 'New design system'}
                </h2>
              ) : (
                <input
                  className="sw-name"
                  aria-label="System name"
                  value={draft.name}
                  maxLength={64}
                  placeholder={untitled}
                  size={Math.max(8, Math.min(40, draft.name.length + 1))}
                  disabled={waiting}
                  onFocus={(event) => {
                    priorName.current = event.currentTarget.value
                    if (priorName.current === untitled) event.currentTarget.select()
                  }}
                  onChange={(e) => put({ ...live.current, name: e.target.value.replace(/[<>]/g, '') })}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === 'Escape') {
                      event.stopPropagation()
                      put({ ...live.current, name: priorName.current })
                      event.currentTarget.blur()
                    } else if (event.key === 'Enter') event.currentTarget.blur()
                  }}
                />
              )}
              {(!empty || shared) && (
                <span className="sw-kind">
                  {shared ? 'Project design system' : library ? 'Library design system' : 'Design system'}
                  {dirty && <span className="sw-edited"> · Edited</span>}
                </span>
              )}
            </div>
          </div>
          <span className="grow" />
          {!empty && (
            <>
              <Btn title="Undo" disabled={!past.length || waiting} onClick={() => step(false)}>
                <Undo2 />
              </Btn>
              <Btn title="Redo" disabled={!future.length || waiting} onClick={() => step(true)}>
                <Redo2 />
              </Btn>
              <Menu title="More" align="right" trigger={<Ellipsis />}>
                {(done) => (
                  <>
                    <button type="button" onClick={() => (done(), void exportSystem(values()))}>
                      <Archive />
                      Export for Claude
                    </button>
                    {!library && (
                      <label>
                        <input
                          type="checkbox"
                          checked={follow}
                          onChange={(e) => setFollow(e.target.checked)}
                        />
                        Use for new designs
                      </label>
                    )}
                  </>
                )}
              </Menu>
            </>
          )}
          {request ? (
            <Btn
              title={saveRequest === request.id ? 'Cancel queued save' : 'Save when ready'}
              className={saveRequest === request.id ? 'sw-save' : 'primary'}
              aria-pressed={saveRequest === request.id}
              disabled={request.stopping}
              onClick={() => (saveRequest === request.id ? queueSave('') : saveWhenReady(request.id))}
            >
              {saveRequest === request.id ? 'Cancel queued save' : 'Save when ready'}
            </Btn>
          ) : (
            !empty && (
              <>
                <Btn
                  title="Save system"
                  className={canApply ? 'sw-save' : 'primary'}
                  disabled={waiting}
                  onClick={() => save(false)}
                >
                  {shared ? 'Save for project' : 'Save'}
                </Btn>
                {canApply && (
                  <Btn
                    title="Apply to design"
                    className="primary"
                    disabled={waiting}
                    onClick={() => save(true)}
                  >
                    Save and apply
                  </Btn>
                )}
              </>
            )
          )}
          <Btn title="Close" onClick={quit}>
            <X />
          </Btn>
        </header>
        {empty && !waiting ? (
          <main className="sw-start">
            <div>
              <h2>
                {folderSource || measured ? (
                  <>
                    Review your <em>styles</em>
                  </>
                ) : (
                  <>
                    Choose a <em>starting point</em>
                  </>
                )}
              </h2>
              {shared && (
                <p className="sw-note">
                  Save as the default for this project. Folders with their own system keep it.
                </p>
              )}
              {localStyles && !extras.length && (
                <button
                  type="button"
                  className="sw-local"
                  aria-label="Use styles from this design"
                  onClick={() => startEditing(localStyles)}
                >
                  <span
                    className="sw-sample"
                    aria-hidden="true"
                    style={{
                      background: localStyles.background,
                      color: localStyles.foreground,
                      fontFamily: localStyles.heading,
                    }}
                  >
                    Aa
                    <i style={{ background: localStyles.accent }} />
                  </span>
                  <span>
                    <strong>Start from {d.name}</strong>
                    <small>Review colors, type and spacing before applying.</small>
                  </span>
                  <ArrowRight />
                </button>
              )}
              {measured ? (
                <StyleSample brand={fromReport(evidence, systemBase(untitled))} />
              ) : (
                folderSource && <StyleSample brand={folderSource.brand} summary={folderSource.summary} />
              )}
              {(folderSource || measured) && (
                <p className="sw-guide">Send a brief in chat or edit these styles by hand.</p>
              )}
              {evidence && !measured && (
                <p className="sw-guide">No styles detected. Send a message to use the project files.</p>
              )}
              <div className="sw-sources" role="group" aria-label="Start from">
                <button type="button" aria-label="Existing designs" onClick={() => setPicking(true)}>
                  <Blocks />
                  <span>
                    <strong>Existing designs</strong>
                    <small>Sample colors and type from a folder.</small>
                  </span>
                  <ArrowRight />
                </button>
                <button
                  type="button"
                  aria-label="Code folder"
                  disabled={!!reading}
                  onClick={() => void extract(repository?.path)}
                >
                  <SearchCode />
                  <span>
                    <strong>Code folder</strong>
                    <small>
                      {repository
                        ? 'Find recurring styles in ' + repository.name + '.'
                        : 'Find recurring styles in a local project.'}
                    </small>
                  </span>
                  <ArrowRight />
                </button>
                <button type="button" aria-label="Claude export" onClick={() => picker.current?.click()}>
                  <Archive />
                  <span>
                    <strong>Claude export</strong>
                    <small>Import a design system ZIP.</small>
                  </span>
                  <ArrowRight />
                </button>
                <button type="button" aria-label="Set up by hand" onClick={byHand}>
                  <SlidersHorizontal />
                  <span>
                    <strong>Set up by hand</strong>
                    <small>
                      {evidence || folderSource
                        ? 'Edit the sampled palette, type and spacing.'
                        : 'Pick your own palette, type and spacing.'}
                    </small>
                  </span>
                  <ArrowRight />
                </button>
              </div>
              {!evidence && repository && (
                <p className="sw-note sw-folder-hint">
                  <button type="button" disabled={!!reading} onClick={() => void extract()}>
                    Choose another folder…
                  </button>
                </p>
              )}
            </div>
          </main>
        ) : (
          <>
            {empty && request ? (
              <SystemBuild
                key={request.id}
                extras={request.samples ?? request.extras}
                started={request.started}
                preview={progress}
                chatVisible={visible}
                model={display}
                stopping={request.stopping}
                saving={saveRequest === request.id}
                painting={painting}
                persistent={!!persistent}
                stop={() => void stop()}
              />
            ) : (
              <SystemView
                brand={brand}
                files={draft.files}
                changed={marked}
                busy={waiting}
                change={change}
                ask={ask}
                upload={(kind, files) => void upload(kind, files)}
                theme={theme || compiledTokens(draft.files).themes[0].id}
                setTheme={setTheme}
                target={spot}
              />
            )}
          </>
        )}
        <input
          ref={picker}
          hidden
          multiple
          type="file"
          accept={accepted}
          aria-label="Choose attachments"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            void attach(files)
          }}
        />
      </section>
      {picking && (
        <DesignSource
          initial={folderSource?.scope ?? { w }}
          close={() => setPicking(false)}
          attach={(source) => {
            layout?.show(true)
            warn('')
            setExtras((list) => [...list.filter((x) => x.kind !== 'folder'), source])
            setPicking(false)
          }}
          edit={
            empty && !waiting && !reading
              ? (source) => {
                  warn('')
                  startEditing(source)
                  setExtras((list) => list.filter((x) => x.kind !== 'folder'))
                  setPicking(false)
                }
              : undefined
          }
        />
      )}
      {leaving && (
        <Modal
          title={empty ? (waiting ? 'Stop and close?' : 'Discard this draft?') : 'Save this design system?'}
          close={() => leave(false)}
        >
          <p>
            {empty
              ? waiting
                ? 'The model is still working on the first version.'
                : 'Closing the editor will discard your message and any attached references.'
              : 'Your changes are lost if you close without saving.'}
          </p>
          <footer>
            <Btn title="Close without saving" onClick={close}>
              {empty ? 'Close' : 'Don’t save'}
            </Btn>
            {empty || waiting || transientQueue ? (
              <Btn title="Keep working" className="primary" onClick={() => leave(false)}>
                Keep working
              </Btn>
            ) : (
              <Btn title="Save and close" className="primary" onClick={() => save(false)}>
                {shared ? 'Save for project' : 'Save'}
              </Btn>
            )}
          </footer>
        </Modal>
      )}
    </div>
  )
  if (!host) return editor
  return (
    <>
      {createPortal(editor, host)}
      {tab &&
        createPortal(
          <div className="tab chosen">
            <Btn title="Design system" onClick={() => layout?.show(true)}>
              <Library size={16} />
              <span>{draft.name || (persistent ? 'Design system' : 'New design system')}</span>
            </Btn>
            <Btn title="Close design system" className="close-tab" onClick={quit}>
              <X size={13} />
            </Btn>
          </div>,
          tab,
        )}
    </>
  )
}

const changeGroups: Record<Change['section'], string> = {
  colors: 'Colors',
  type: 'Typography',
  layout: 'Spacing and shape',
  components: 'Components',
  assets: 'Assets',
  guidelines: 'Guidelines',
  files: 'Files',
  overview: 'Overview',
}
function Changed({
  list,
  open,
  files,
}: {
  list: Change[]
  open: (change: Change) => void
  files?: SystemFiles
}) {
  const [all, expand] = useState(false)
  const groups = Map.groupBy(list, (x) => x.section)
  const compact = list.length > 4
  const colors = useMemo(() => {
    if (!files || (compact && !all)) return
    const { colors, themes } = compiledTokens(files)
    return new Map(colors.map((color) => ['token:' + color.name, color.values[themes[0].id]]))
  }, [files, compact, all])
  return (
    <div className="sw-changes" aria-label="Changed items">
      {compact && (
        <Btn
          title={all ? 'Show fewer changes' : 'Show every change'}
          className="sw-more"
          aria-expanded={all}
          onClick={() => expand(!all)}
        >
          <ListChecks />
          <strong>{list.length} changes</strong>
          <span>{groups.size === 1 ? changeGroups[[...groups.keys()][0]] : groups.size + ' sections'}</span>
          {all ? <ChevronDown /> : <ChevronRight />}
        </Btn>
      )}
      {(!compact || all) && (
        <div className="sw-change-list">
          {[...groups].map(([section, items]) => (
            <section key={section}>
              {compact && (
                <h4>
                  {changeGroups[section]} <span>{items.length}</span>
                </h4>
              )}
              {items.map((x) => (
                <Btn
                  key={x.id}
                  title={x.label + ' ' + x.status}
                  data-status={x.status}
                  disabled={x.status === 'removed'}
                  onClick={() => open(x)}
                >
                  {colors?.get(x.id) && (
                    <i
                      aria-hidden
                      className="sw-change-color"
                      style={{ backgroundColor: colors.get(x.id) }}
                    />
                  )}
                  <span>{x.label}</span>
                  <small>{x.status}</small>
                </Btn>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
