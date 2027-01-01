import { revealStudio } from './launch'
import { SystemWindow } from './ChatFrame'
import { childProgress } from './subagents'
import { referenceImage, references } from './attachments'
import { exportProject } from './claude-design/export'
import { DesignFiles } from './DesignFiles'
import { editScene, renderScene } from './motion-jobs'
import { EditorBar } from './EditorBar'
import { unitName } from './design-tools'
import { deviceSizes, devicesAllowed } from './device-metrics'
import { CompareScreens } from './CompareScreens'
import { canCompare } from './rendered-views'
import { VideoStage, MediaPanel } from './MediaPanel'
import type { MediaOpen } from './media-types'
import { recoverMedia } from './media-queue'
import { Versions } from './VersionsPanel'
import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { layerStatus, runLayerAction, type LayerAction } from './layers'
import {
  boot,
  useEditorDB,
  current,
  history,
  removeSketches,
  save,
  saveError,
  edit,
  update,
  notice,
  fail,
  cleanError,
} from './store'
import { Btn, Modal } from './ui'
import { Recovery } from './Recovery'
import {
  Canvas,
  Preview,
  Rail,
  linear,
  inline,
  translate,
  addLayer,
  type Tool,
  type CommentRequest,
  type TextRequest,
} from './Canvas'
import { Inspector, Library } from './Inspector'
import { ChatPanel, ProviderSettings } from './ChatPanel'
import { addActivity, newChat, running, send, updateSystemProgress } from './dispatch'
import { queueDesignComments } from './comment-queue'
import type { TurnRoute } from './provider-options'
import { Preferences } from './PreferencesPanel'
import { preferences } from './preferences'
import {
  NewDesign,
  NewFolder,
  StartScreen,
  type DesignBrief,
  type ProjectDraft,
  type Destination,
} from './NewDesign'
import type { Format } from './recommend'
import { addSamples } from './examples'
import { isEmptySlot } from './library'
import { deleteDesign } from './library-actions'
import { ImportDesign } from './ImportDesign'
import { HandoffDialog } from './Handoff'
import type { Handoff } from './bundle-files'
import { importDesign, type ImportSource } from './archive'
import { ImplementationChat } from './Implementation'
import {
  type Attachment,
  activateChat,
  activateDesign,
  atStart,
  replacePlaceholder,
  startChat,
  startCodingChat,
  codingSource,
  workspace,
  unfiledWorkspace,
  chatTitle,
  type Chat,
  type Target,
  type Board,
} from './model'
import { artifact, board, formats } from './templates'
import { getElement, parse, normalize, renderFrames, modify, setText, uid } from './html'
import { ExportDesign, exportNames, type ExportFormat } from './ExportDesign'
import './type.css'
import './style.css'
import { Sidebar, Tabs, Search, type SearchTarget } from './Chrome'
import { SystemLibrary, FolderSettings } from './SystemLibrary'
import { insertAnimation } from './app-animation'
import { System } from './System'
import { applyBrand, systemFor } from './brand'
import { isPlaceholder } from './start'
import { originalLayout } from './device-layout'
import { TextEditor } from './TextEditor'
import { Palette, tools, defaultTypography } from './Palette'
import { Spacing } from './Spacing'
import { DraftStage, useDraft } from './DraftStage'
import { answered } from './model'
import { Feedback, Note } from './Feedback'
import { Alignment } from './Alignment'
import { attach as attachFiles } from './attachments'
import { initAppearance } from './appearance'
import './finish.css'
import './appearance.css'
import './coastal-chat.css'
initAppearance()

const copyBoard = (b: Board) => ({
  ...b,
  id: uid(),
  name: b.name + ' copy',
  sketches: undefined,
  pins: b.pins.map((p) => ({ ...p, id: uid() })),
})

// What still makes sense before a folder has its first design.
const startActions = new Set([
  'import',
  'samples',
  'folder',
  'folder-settings',
  'project-system',
  'new-project',
  'save',
  'sidebar',
  'search',
  'systems',
  'system',
])
// Switching designs mounts a fresh editor. Return to the same page and the
// same spot in the sidebar.
window.addEventListener('error', () => void window.studio.support?.fault('renderer'))
window.addEventListener('unhandledrejection', () => void window.studio.support?.fault('rejection'))
window.studio.support?.subscribe((state) => {
  if (state.phase === 'ready')
    notice('Update ready. Restart from Settings → Updates & feedback when convenient.')
})
const lastFrame = new Map<string, string>()
let sideScroll = 0

// Switching folders remounts the editor. Transfer only the draft the user is moving.
type PendingProject = { folder: string; draft: ProjectDraft }
function Editor({
  pendingProject,
  chatOnly,
  setChatOnly,
  navigation,
  jump,
  side,
  toggle,
  chat,
  setChat,
}: {
  pendingProject: React.RefObject<PendingProject | undefined>
  chatOnly: boolean
  setChatOnly: (closed: boolean) => void
  side: boolean
  toggle: () => void
  chat: boolean
  navigation?: SearchTarget
  jump: (target?: SearchTarget) => void
  setChat: (v: boolean | ((current: boolean) => boolean)) => void
}) {
  const db = useEditorDB(),
    { project, w, d, c } = current(db)
  const starting = atStart(d, c)
  const draft = useDraft(c, w.data.assets)
  const waitingForDesign = !!c.creating && !draft
  const [initialDraft, clearTransfer] = useState(() =>
    pendingProject.current?.folder === w.id ? pendingProject.current.draft : undefined,
  )
  useLayoutEffect(() => {
    pendingProject.current = undefined
    clearTransfer(undefined)
  }, [pendingProject])
  const [dialog, open] = useState(initialDraft ? 'new' : '')
  const libraryOpen = dialog === 'systems'
  const [libraryOrigin, rememberOrigin] = useState('')
  const libraryBack = useRef<(() => void) | null>(null)
  const composerPage = libraryOpen ? libraryOrigin : dialog
  const composing = composerPage === 'new' || composerPage === 'import'
  const coding = !!c.coding && !composing
  useEffect(() => {
    if (coding) {
      setChat(true)
      setChatOnly(false)
    }
  }, [coding, c.id])
  const [setupProject, showProjectSetup] = useState(false)
  const [systemOpen, mountSystem] = useState(false)
  const [systemChat, showSystemChat] = useState(true)
  const fullChat = !systemOpen && (chatOnly || waitingForDesign || composing)
  const showChat = !starting && (chat || waitingForDesign)
  const [active, setActive] = useState(() => lastFrame.get(d.id) ?? ''),
    [node, point] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  useEffect(() => {
    if (active) lastFrame.set(d.id, active)
  }, [active])
  useLayoutEffect(() => {
    const pane = document.querySelector('.side-scroll')
    if (!pane) return
    // Navigation from elsewhere still reveals its row on the next frame.
    pane.scrollTop = sideScroll
    const track = () => {
      sideScroll = pane.scrollTop
    }
    pane.addEventListener('scroll', track, { passive: true })
    return () => pane.removeEventListener('scroll', track)
  }, [side])
  const [tool, setTool] = useState<Tool>('select'),
    [color, ink] = useState(systemFor(d, w.data.brand)?.accent ?? '#2875ef'),
    [shape, changeShape] = useState('rectangle')
  const [stroke, setStroke] = useState(5)
  const [typography, setTypography] = useState(() => ({
    ...defaultTypography,
    font: systemFor(d, w.data.brand)?.font ?? defaultTypography.font,
  }))
  const [media, setMedia] = useState<MediaOpen>()
  const [videoOpen, setVideoOpen] = useState<MediaOpen>({})
  const [settingsFolder, setSettingsFolder] = useState(w.id)
  const [initialSystem, setInitialSystem] = useState('')
  // Settings can sit above any editor, including a draft or another dialog.
  const [settings, showSettings] = useState('')
  const openModels = () => showSettings('models')
  const [field, value] = useState(''),
    [inspect, panel] = useState(false),
    [preview, show] = useState<boolean | string>(false)
  const [compare, setCompare] = useState(false)
  const comparing = compare && canCompare(d) && !c.creating && !starting
  const [alignment, setAlignment] = useState(false)
  useEffect(() => {
    setAlignment(false)
  }, [d.id, w.id, c.id])
  useEffect(() => {
    const showConnectors = () => showSettings('connectors')
    window.addEventListener('open-connectors', showConnectors)
    return () => window.removeEventListener('open-connectors', showConnectors)
  }, [])
  const [spacing, checkSpacing] = useState(false)
  useEffect(() => {
    checkSpacing(false)
  }, [active, node, tool, c.id])
  const [importError, setImportError] = useState('')
  const [focus, center] = useState(''),
    [reset, fit] = useState(0)
  const [request, write] = useState<TextRequest>(),
    [comment, mark] = useState<CommentRequest>()
  const [repo, setRepo] = useState(project.id)
  const [queue, setQueue] = useState<Record<string, string[]>>({})
  const [busy, work] = useState('')
  const importing = useRef<symbol>(undefined)
  useLayoutEffect(() => {
    if (dialog !== 'import') return
    return () => {
      if (importing.current) {
        importing.current = undefined
        work('')
      }
    }
  }, [dialog])
  const [savedError, error] = useState(saveError)
  const [toast, tell] = useState('')
  const [told, count] = useState(0)
  const [frameSelected, setFrameSelected] = useState(linear(d))
  const b = d.frames.find((f) => f.id === active) ?? d.frames[0]
  const paged = linear(d)
  const pins = useMemo(
    () => d.frames.flatMap((b) => b.pins.map((p) => ({ ...p, frame: b.id, name: b.name }))),
    [d.frames],
  )
  const queued = queue[c.id]?.filter((id) => pins.some((p) => p.id === id)) || []
  function setPins(ids: string[]) {
    setQueue((q) => ({ ...q, [c.id]: ids }))
  }
  const selection = useMemo<Target | undefined>(
    () =>
      node && b.html.includes('data-s="' + node + '"')
        ? { frame: b.id, id: node, ...(picked.length > 1 && picked.includes(node) ? { ids: picked } : {}) }
        : undefined,
    [b, node, picked],
  )
  // Moving around the canvas never changes a pending request's scope.
  const [attached, attach] = useState<{ chat: string; target: Target }>()
  const target = attached?.chat === c.id && !c.creating ? attached.target : undefined
  const validTarget =
    target &&
    d.frames.some(
      (f) =>
        f.id === target.frame &&
        (target.ids ?? [target.id]).every((id) => f.html.includes('data-s="' + id + '"')),
    )
  useEffect(() => {
    if (attached && !validTarget) attach(undefined)
  }, [attached, validTarget])
  function focusComposer() {
    setChat(true)
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('[aria-label="Message"]')?.focus(),
    )
  }
  function askSizes() {
    const sizes = Array.from(
      document.querySelectorAll<HTMLElement>('[data-comparison]'),
      (el) => el.dataset.width + ' × ' + el.dataset.height,
    )
    const text =
      'Review “' +
      b.name +
      '” at ' +
      [...new Set(sizes)].join(', ') +
      '. Check wrapping, overflow and safe areas. Suggest fixes that keep one responsive layout.'
    update((s) => {
      const chat = current(s).c
      if (!chat.draft.includes(text)) chat.draft = [chat.draft.trimEnd(), text].filter(Boolean).join('\n\n')
    })
    focusComposer()
  }
  function ask() {
    if (selection && !c.creating) attach({ chat: c.id, target: selection })
    setChat(true)
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('[aria-label="Message"]')?.focus(),
    )
  }
  const close = () => {
    setMedia(undefined)
    open(libraryOpen ? libraryOrigin : '')
  }
  const layers = useMemo(
    () => (!selection ? [] : picked.includes(node) ? picked : [node]),
    [selection, picked, node],
  )
  const multi = layers.length > 1
  const layerInfo = useMemo(
    () => (node ? layerStatus(b, layers, !multi) : undefined),
    [node, b, layers, multi],
  )
  const single = selection && !multi && !layerInfo?.locked ? selection : undefined
  function layerAction(action: LayerAction) {
    const live = document.querySelector<HTMLIFrameElement>(
      '.canvas .board[data-frame="' + CSS.escape(b.id) + '"] iframe',
    )?.contentDocument
    const next = runLayerAction(action, b, layers, live ?? undefined, !multi)
    select(b.id, next[0], next)
  }
  const select = useCallback((id: string, target = '', ids?: string[]) => {
    if (id) setActive(id)
    setPicked(ids ?? (target ? [target] : []))
    setFrameSelected(!!id)
    point(target)
    if (!id) panel(false)
  }, [])

  useLayoutEffect(() => {
    if (!navigation || navigation.folder !== w.id || navigation.design !== d.id) return
    setChatOnly(false)
    if (navigation.frame && d.frames.some((f) => f.id === navigation.frame)) {
      select(navigation.frame)
      center(navigation.frame)
      fit((n) => n + 1)
      setCompare(false)
    }
    if (navigation.jobId) {
      const request = {
        jobId: navigation.jobId,
        commentId: navigation.commentId,
        fullscreen: navigation.fullscreen,
      }
      if (d.kind === 'video') setVideoOpen(request)
      else {
        setMedia(request)
        open('media')
      }
    }
    jump()
  }, [navigation, w.id, d.id])

  const choose = (space: string, thread?: string) => {
    if (libraryOpen) open('')
    else if (composing) close()
    update((s) => {
      s.current = space
      if (thread) activateChat(current(s).w, thread)
    })
    if (thread) setChat(true)
  }
  function add(d: ReturnType<typeof artifact>, assets: typeof w.data.assets = []) {
    edit((_, w) => {
      w.data.designs.push(d)
      w.data.assets.push(...assets)
      w.active = d.id
      startChat(w)
    })
    setChat(true)
  }
  const rename = useCallback((type: string, initial: string) => {
    open(type)
    value(initial)
  }, [])
  function blank({ kind, device, size }: Format, follow: boolean) {
    const [label, width, height] = formats[kind]
    const screen = device && device !== 'none' ? deviceSizes[device] : undefined
    const design = artifact(
      kind === 'video' ? kind : 'free',
      'Untitled ' + (kind === 'free' ? 'canvas' : label.toLowerCase()),
      size?.[0] ?? screen?.[0] ?? width,
      size?.[1] ?? screen?.[1] ?? height,
    )
    design.kind = kind
    if (device && devicesAllowed(kind)) design.frames[0].device = device
    if (kind !== 'video')
      design.frames[0].name =
        kind === 'slides' ? 'Slide 1' : ['brief', 'document'].includes(kind) ? 'Page 1' : 'Frame 1'
    if (w.data.brand) {
      design.useSystem = follow
      if (follow && kind !== 'video') applyBrand(design, w.data.brand)
    }
    add(design)
    close()
  }
  function createFolder(name: string, systemId: string) {
    const space = workspace(name)
    const preset = db.systems?.find((s) => s.id === systemId)?.brand
    if (preset) space.data.brand = { ...preset, follow: true }
    update((s) => {
      const parent = s.projects.find((p) => p.id === repo)!
      if (parent.path) space.projectSystem = systemId === 'project' || (!systemId && !parent.brand)
      if (parent.brand && space.projectSystem) space.data.brand = { ...parent.brand }
      parent.workspaces.push(space)
      s.current = space.id
    })
    close()
    // The editor is keyed by design. Open setup in the newly mounted editor.
    if (systemId === 'new')
      requestAnimationFrame(() => {
        if (current().w.id === space.id)
          window.dispatchEvent(new CustomEvent('action', { detail: 'system' }))
      })
  }
  async function generate(
    {
      auto,
      kind,
      device,
      size,
      text,
      follow,
      provider,
      model,
      options,
      files,
      sourceId,
      design: file,
    }: DesignBrief,
    signal: AbortSignal,
  ) {
    const prepare = (chat: Chat) => {
      chat.options = options
      chat.draft = text
      if (files.length) chat.attachments = files
    }
    if (file) {
      // Open the imported design first, then ask for the change in its chat.
      const result = await importDesign(file)
      signal.throwIfAborted()
      const origin = current()
      if (origin.w.id !== w.id || origin.d.id !== d.id || origin.c.id !== c.id)
        throw Error('The active chat changed. Review the design before sending.')
      edit((_, space) => {
        space.data.designs.push(result.design)
        space.data.assets.push(...result.assets)
        space.active = result.design.id
        prepare(startChat(space, provider, model))
      })
      if (result.warnings.length) requestAnimationFrame(() => notice(result.warnings.join(' ')))
    } else if (kind === 'video' && !auto) {
      const source = w.data.designs.find((item) => item.id === sourceId)
      const film = artifact('video', source ? source.name.slice(0, 49) + ' video' : chatTitle(text))
      film.useSystem = follow
      update((s) => {
        const space = current(s).w
        space.data.designs.push(film)
        space.active = film.id
        prepare(startChat(space, provider, model))
        replacePlaceholder(space)
      })
    } else
      update((state) => {
        const space = current(state).w
        const before = space.designThreads?.[space.active] ?? space.thread
        const next = startChat(space, provider, model)
        space.designThreads![space.active] = before
        next.creating = auto ? 'auto' : kind
        next.device = device
        next.size = size
        next.followSystem = follow
        prepare(next)
      })
    close()
    select('')
    setChat(true)
    void send(undefined, [], file ? { kind: 'message' } : { kind: 'brief', sourceId }).catch(fail)
  }
  async function samples() {
    // The footage is optional. Everything else is built in.
    const clip = await window.studio.exampleVideo?.().catch(() => undefined)
    update((s) => addSamples(s, clip))
  }
  function newWorkspace(id: string, systemId = '') {
    setInitialSystem(systemId || (db.projects.find((p) => p.id === id)?.brand ? 'project' : ''))
    setRepo(id)
    open('workspace')
  }
  function changeProject(to: Destination, draft: ProjectDraft) {
    if ('link' in to) return void folder(draft, to.link === 'new')
    const created = 'create' in to ? workspace(to.create) : undefined
    update((state) => {
      const id = 'unfiled' in to ? unfiledWorkspace(state).id : 'folder' in to ? to.folder : created!.id
      pendingProject.current = { folder: id, draft }
      if (created) {
        const parent = state.projects.find((p) => p.id === project.id)!
        if (parent.brand) {
          created.data.brand = { ...parent.brand }
          created.projectSystem = true
        }
        parent.workspaces.push(created)
      }
      state.current = id
    })
  }
  async function folder(draft?: ProjectDraft, create = false) {
    try {
      const { projectFile } = preferences()
      const result = await window.studio.folder(create, projectFile)
      if (!result || (draft && current().w.id !== w.id)) return
      update((state) => {
        let p = state.projects.find((p) => p.path === result.path && !p.areaId)
        if (!p) {
          const { path, name, snapshot } = result
          const workspaces = snapshot?.workspaces.map((saved) => {
            const space = workspace(
              saved.name,
              saved.data.designs.find((d) => d.id === saved.active),
            )
            return { ...space, ...saved }
          }) ?? [workspace('Main')]
          p = {
            path,
            name,
            id: uid(),
            storage: projectFile ? 'file' : 'local',
            brand: snapshot?.brand,
            workspaces,
          }
          state.projects.push(p)
        }
        if (draft && p.id === project.id) return
        state.current = p.workspaces[0].id
        if (draft) pendingProject.current = { folder: state.current, draft }
      })
      if (!side && !draft) toggle()
    } catch (e) {
      fail(e)
    }
  }
  function showImport() {
    setImportError('')
    open('import')
  }
  async function importFile(source?: File | (() => Promise<ImportSource>)) {
    if (busy || importing.current) return
    // Closing and reopening Import must not accept an earlier chooser or folder read.
    const token = (importing.current = Symbol())
    const active = () => importing.current === token && current().w.id === w.id && current().d.id === d.id
    showImport()
    work('Importing design…')
    try {
      let file = typeof source === 'function' ? await source() : source
      if (!active()) return
      if (!file) {
        const picked = await window.studio.importFile('html')
        if (!picked || !active()) return
        file = new File([picked.data], picked.name)
      }
      const result = await importDesign(file)
      if (!active()) return
      add(result.design, result.assets)
      close()
      requestAnimationFrame(() =>
        notice(
          result.warnings.join(' ') ||
            (result.design.frames.some((f) => f.dc)
              ? 'Imported. Logic, links and tweaks are kept.'
              : 'Imported a local copy. Scripts and remote resources are disabled.'),
        ),
      )
    } catch (error) {
      if (active()) setImportError(cleanError(error))
    } finally {
      if (importing.current === token) {
        importing.current = undefined
        work('')
      }
    }
  }
  async function download(format: ExportFormat, handoff?: Handoff) {
    const many = ['zip', 'pdf', 'pptx', 'claude'].includes(format)
    if (!handoff) close()
    work('Exporting ' + exportNames[format] + '…')
    try {
      if (format === 'claude') {
        const { files, missing } = await exportProject(d, w.data.assets)
        const path = await window.studio.exportFile({
          format: 'claude',
          kind: d.kind,
          name: d.name,
          duration: d.duration,
          files,
        })
        if (path) {
          notice(
            missing.length
              ? `Saved ${path} (${missing.length} missing asset${missing.length === 1 ? '' : 's'} omitted)`
              : 'Saved ' + path,
          )
        }
        return path
      }
      const frames = many ? d.frames : [b]
      const html = await renderFrames(frames, w.data.assets)
      const path = await window.studio.exportFile({
        format,
        handoff,
        kind: d.kind,
        name: many ? d.name : b.name,
        duration: d.duration,
        frames: frames.map((f, index) => ({
          w: f.w,
          h: f.h,
          name: f.name,
          html: html[index],
        })),
      })
      if (path) notice('Saved ' + path)
      return path
    } catch (e) {
      if (handoff) throw e
      fail(e)
    } finally {
      work('')
    }
  }
  const placeText = useCallback((t: TextRequest) => {
    write(t)
    open('text')
  }, [])
  const placePin = useCallback(
    (t: CommentRequest) => {
      mark(t)
      const pin = pins.find((p) => p.id === t.pin)
      rename('comment', pin && !answered(pin) ? pin.body : '')
    },
    [pins, rename],
  )
  function chooseTool(next: Tool) {
    if (next === 'note' && paged) return
    if (next === 'comment' || next === 'note') {
      panel(false)
      checkSpacing(false)
      setAlignment(false)
    }
    setTool(next)
  }
  function reviewComments() {
    setTool('select')
    open('comments')
  }
  function sendComments(ids: string[], route?: TurnRoute) {
    setChat(true)
    try {
      if (c.creating) throw Error('Open a design chat to send these comments.')
      queueDesignComments(ids, route)
      setPins(queued.filter((id) => !ids.includes(id)))
    } catch (error) {
      setPins([...new Set([...queued, ...ids])])
      fail(error)
    }
  }
  function submitPin(direct: boolean, route?: TurnRoute) {
    if (!comment || !field.trim()) return
    const id = comment.pin || uid()
    edit((d) => {
      const frame = d.frames.find((f) => f.id === b.id)!
      const pin = frame.pins.find((p) => p.id === id)
      if (pin) pin.body = field.trim()
      else frame.pins.push({ id, target: comment.id, x: comment.x, y: comment.y, body: field.trim() })
    })
    if (!comment.pin) setTool('comment')
    if (direct) sendComments([id], route)
    else if (!comment.pin && !preferences().automaticComments) {
      setPins([...new Set([...queued, id])])
      setChat(true)
    }
    close()
    select('')
  }
  function saveText(text: string, styles: React.CSSProperties) {
    if (!request) return
    if (request.create) {
      let id = ''
      edit((d) => {
        const frame = d.frames.find((f) => f.id === b.id)!
        id = addLayer(frame, '<div style="line-height:1.13;white-space:pre-wrap"></div>', request.create)
        modify(frame, id, (el) => {
          el.textContent = text
          Object.assign(el.style, styles)
        })
      })
      select(b.id, id)
    } else if (text !== request.value || Object.keys(styles).length)
      inline(b, request.id, (el) => {
        if (text !== request.value) setText(el, text)
        Object.assign(el.style, styles)
      })
    setTool('select')
    close()
  }
  function submit() {
    if (dialog === 'comment') return submitPin(false)
    if (dialog === 'source') {
      const html = normalize(field)
      edit((d) => {
        d.frames.find((f) => f.id === b.id)!.html = html
      })
      point('')
    } else if (field.trim()) {
      if (dialog === 'Rename chat')
        update((s) => {
          current(s).c.name = field.trim()
          current(s).c.renamed = true
        })
      else
        edit((d) => {
          if (dialog === 'heading') d.heading = field.trim()
          else d.name = field.trim()
        })
    }
    close()
  }
  function makeVideo(prompt = '', files?: Attachment[]) {
    // The video is made in this same chat and opens next to the design.
    if (d.kind !== 'video') {
      const { c: destination } = current()
      if (destination.id !== c.id) return
      const extra = files?.filter(
        (file) => !destination.attachments?.some((a) => a.kind === file.kind && a.id === file.id),
      )
      if ((destination.attachments?.length ?? 0) + (extra?.length ?? 0) > 4) {
        focusComposer()
        return notice('Remove an attachment to make room for the image and its frame.')
      }
      update((s) => {
        const chat = current(s).c
        if (!chat.creating) chat.referenceDesign = d.id
        if (extra?.length) chat.attachments = [...(chat.attachments ?? []), ...extra]
        if (chat.creating || (prompt && !files)) {
          chat.draft = prompt.trim() || chat.draft || 'Make a short video about '
          return
        }
        const brief = prompt.trim() || 'Make a short video based on “' + d.name + '”.'
        if (!chat.draft.startsWith(brief))
          chat.draft = chat.draft.trim() ? brief + '\n' + chat.draft : brief
      })
    }
    focusComposer()
  }
  async function animateImage(target: Target) {
    const image = getElement(parse(b.html), target.id)
    if (image?.tagName !== 'IMG') return
    const src = image.getAttribute('src') ?? ''
    const key = src.match(/^@asset\(([\w-]+)\)$/)?.[1]
    const asset = references(w.data.assets).find((a) => a.id === key)
    const files: Attachment[] = [{ kind: 'frame', id: b.id, name: b.name }]
    if (asset || src.startsWith('data:image/')) {
      const file = await referenceImage(asset ?? { id: uid(), name: 'Selected image', data: src })
      if (file.kind === 'image' && !asset) file.linked = false
      files.push(file)
    }
    if (current().c.id !== c.id || current().d !== d) return
    const name = image.getAttribute('alt')?.trim().slice(0, 100)
    makeVideo(
      'Animate ' + (name ? '“' + name + '”' : 'this image') + ' from “' + b.name + '” in a short video.',
      files,
    )
  }
  function action(type: string, id = b.id) {
    if (['settings', 'models', 'support', 'connectors'].includes(type)) return showSettings(type)
    if (settings) return
    if (systemOpen && type === 'chat') return showSystemChat((open) => !open)
    if (setupProject) return
    if (type === 'systems') {
      if (libraryOpen) {
        if (!systemOpen) libraryBack.current?.()
        return
      }
      rememberOrigin(composing ? dialog : '')
      open('systems')
      return
    }
    if (type === 'system') {
      showSystemChat(true)
      if (!side) toggle()
      setChatOnly(false)
    }
    if (type === 'implement' && !starting && !c.creating && d.kind !== 'video') {
      close()
      setChatOnly(false)
      setChat(true)
      if (!side) toggle()
      update((state) => {
        const { w, d } = current(state)
        startCodingChat(w, d)
      })
      return
    }
    if (libraryOpen && type === 'new') {
      open(starting ? '' : 'new')
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.nd-root textarea')?.focus())
      return
    }
    if (composing && type === 'new') {
      if (dialog === 'import') open('new')
      document.querySelector<HTMLTextAreaElement>('.nd-root textarea')?.focus()
      return
    }
    if (dialog === 'design-files' && document.querySelector('dialog[open]')) return
    if (starting) {
      if (type === 'new') {
        document.querySelector<HTMLTextAreaElement>('.start textarea')?.focus()
        return
      }
      // Everything else acts on a design, and there is none yet. A chat can
      // still start in another design from the sidebar.
      if (
        !startActions.has(type) &&
        !(type === 'newchat' && w.data.designs.some((a) => a.id === id && a !== d))
      )
        return
    }
    if (waitingForDesign && (type === 'chat' || type === 'close-preview')) return
    if (type === 'close-preview') {
      setChatOnly(true)
      return
    }
    if (chatOnly && ['chat', 'media', 'inspect', 'fit', 'compare', 'focus'].includes(type))
      setChatOnly(false)
    if (c.creating && type === 'versions') return notice('Open a design to view its history.')
    if (c.creating && type === 'export') {
      notice('Open a finished design to export it.')
      setChat(true)
      return
    }
    if (d.kind === 'video' && !c.creating) {
      if (type === 'media') {
        setVideoOpen({ kind: 'video' })
        return
      }
      if (type === 'export') {
        notice('Select a clip and choose Save file.')
        return
      }
      if (
        [
          'undo',
          'redo',
          'fit',
          'blank',
          'copy',
          'versions',
          'source',
          'assets',
          'inspect',
          'delete',
          'focus',
        ].includes(type)
      )
        return
    }
    if (
      comparing &&
      ['focus', 'fit', 'inspect', 'copy', 'blank', 'delete', 'clone', 'remove'].includes(type)
    )
      return
    const frame = d.frames.find((f) => f.id === id) ?? b
    if (type.startsWith('insert-animation:') && d.kind === 'prototype') {
      const source = w.data.designs.find(
        (item) => item.kind === 'animation' && item.id === type.slice('insert-animation:'.length),
      )
      if (!source?.frames[0]) return
      let layer = ''
      edit((design) => {
        layer = insertAnimation(
          design.frames.find((f) => f.id === frame.id)!,
          source.frames[0],
          source.name,
        )
      })
      select(frame.id, layer)
      return
    }
    if (frame.id !== b.id) select(id)
    switch (type) {
      case 'use-slides':
      case 'use-website':
        setTool('select')
        edit((design) => {
          design.kind = type === 'use-slides' ? 'slides' : 'website'
          design.manualFormat = true
          let x = 0
          const stack = design.frames.every((f) => f.x === design.frames[0].x && f.y === design.frames[0].y)
          for (const f of design.frames) {
            if (design.kind === 'slides') {
              if (f.deviceLayout) Object.assign(f, originalLayout(f))
              delete f.device
              delete f.deviceLayout
            } else if (stack) {
              f.x = x
              x += f.w + 80
            }
          }
        })
        select(frame.id)
        panel(false)
        fit((n) => n + 1)
        notice((type === 'use-slides' ? 'Switched to slides' : 'Switched to website') + ' · ⌘Z to undo')
        break
      case 'from-start':
        show(d.frames[0].id)
        break
      case 'render-scene':
        renderScene()
        break
      case 'make-video':
        makeVideo()
        break
      case 'animate-image':
        if (single) void animateImage(single).catch(fail)
        break
      case 'rename-design':
        rename('Rename design', d.name)
        break
      case 'delete-design':
        deleteDesign(w.id, d.id)
        break
      case 'edit-text': {
        const doc = document.querySelector<HTMLIFrameElement>(
          '.canvas .board[data-frame="' + CSS.escape(b.id) + '"] iframe',
        )?.contentDocument
        const el = doc && getElement(doc, node)
        if (el)
          placeText({
            id: node,
            value:
              el.tagName === 'INPUT'
                ? el.getAttribute('value') || ''
                : (el.innerText ?? el.textContent ?? ''),
          })
        break
      }
      case 'interact':
        select(frame.id)
        if (frame.w <= 540 && frame.h >= frame.w * 1.65) {
          center(frame.id)
          fit((n) => n + 1)
        }
        setTool('select')
        setAlignment(false)
        checkSpacing(false)
        panel(false)
        break
      case 'device-target':
        select(frame.id)
        center(frame.id)
        fit((n) => n + 1)
        break
      case 'frame-settings':
        select(frame.id)
        setTool('select')
        setAlignment(false)
        checkSpacing(false)
        panel(true)
        break
      case 'compare':
        if (!canCompare(d)) return
        select(frame.id)
        setTool('select')
        setAlignment(false)
        panel(false)
        checkSpacing(false)
        setCompare(true)
        break
      case 'folder-settings':
        setSettingsFolder(id)
        open(type)
        break
      case 'project-system':
        if (project.path) showProjectSetup(true)
        break
      case 'new-project':
      case 'folder':
        void folder(undefined, type === 'new-project')
        break
      case 'newchat':
        if (c.creating && !w.data.designs.some((a) => a.id === id)) {
          notice('Open a design to start another chat.')
          return
        }
        if (libraryOpen) open('')
        else if (composing) close()
        newChat(id === b.id ? d.id : id)
        setChat(true)
        break
      case 'import':
        showImport()
        break
      case 'samples':
        void samples().catch(fail)
        break
      case 'save':
        document.querySelector<HTMLElement>('.canvas-annotations :focus')?.blur()
        void save().then((ok) => {
          if (ok)
            notice(
              saveError() ||
                (project.storage === 'file'
                  ? 'Saved on this Mac and in ' + project.name + '/sorolla.json'
                  : 'Saved on this Mac'),
            )
        })
        break
      case 'sidebar':
        toggle()
        break
      case 'chat':
        setChat((open) => !open)
        break
      case 'ask':
        ask()
        break
      case 'focus':
        center(id)
        fit((n) => n + 1)
        break
      case 'fit':
        center('')
        fit((n) => n + 1)
        break
      case 'inspect':
        panel(true)
        break
      case 'source':
        // A component's source has its own editor, with a drawn preview.
        if (frame.dc) {
          select(frame.id)
          open('design-files')
        } else rename('source', frame.html)
        break
      case 'heading':
        rename('heading', d.heading)
        break
      case 'copy':
      case 'blank': {
        const index = d.frames.indexOf(frame)
        const f =
          type === 'copy'
            ? copyBoard(frame)
            : board(unitName(d.kind) + ' ' + (d.frames.length + 1), frame.w, frame.h)
        if (type === 'blank' && devicesAllowed(d.kind)) f.device = frame.device
        const system = systemFor(d, w.data.brand)
        if (type === 'blank' && system) applyBrand({ frames: [f] }, system)
        if (!paged) {
          f.x =
            Math.max(...d.frames.map((b) => b.x + b.w)) +
            (f.device === 'macbook' ? Math.ceil(f.w * 0.19) + 60 : 80)
          f.y = frame.y
        }
        edit((d) => {
          d.frames.splice(paged ? index + 1 : d.frames.length, 0, f)
        })
        select(f.id)
        if (!paged) {
          center(f.id)
          fit((n) => n + 1)
        }
        break
      }
      case 'delete': {
        if (d.frames.length === 1) {
          notice('Keep at least one frame.')
          break
        }
        const n = d.frames.indexOf(frame)
        edit((d) => {
          d.frames.splice(n, 1)
        })
        const next = d.frames[n - 1] ?? d.frames[n + 1]
        select(next.id)
        if (!paged) {
          center(next.id)
          fit((n) => n + 1)
        }
        notice(unitName(d.kind) + ' deleted · ⌘Z to undo')
        break
      }
      case 'clone':
      case 'remove':
        if (selection) layerAction(type === 'clone' ? 'duplicate' : 'delete')
        break
      case 'undo':
      case 'redo':
        history(type === 'redo')
        point('')
        break
      default:
        open(type)
    }
  }
  function key(e: KeyboardEvent) {
    if (
      e.defaultPrevented ||
      settings ||
      setupProject ||
      dialog === 'handoff' ||
      dialog === 'design-files' ||
      document.querySelector('.cp-creation-preview, .move-chat') ||
      (e.target as Element).closest?.('[role=separator]')
    )
      return
    const cmd = e.metaKey || e.ctrlKey
    if (coding && !dialog) return
    if (preview || ((chatOnly || c.creating || starting) && !dialog)) return
    if (comparing && !dialog) {
      if (
        (e.target as Element).closest?.(
          'input,textarea,select,[contenteditable],.cp-chat,.sidebar,.popover',
        )
      )
        return
      if (e.key === 'Escape') setCompare(false)
      if (cmd && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        action(e.shiftKey ? 'redo' : 'undo')
      }
      return
    }
    if (e.key === 'Escape') {
      if (libraryOpen) libraryBack.current?.()
      else if (dialog === 'import') open('new')
      else if (dialog) close()
      else if (alignment) setAlignment(false)
      else if (spacing) checkSpacing(false)
      else {
        setTool('select')
        select('')
      }
      return
    }
    // Menus can leave keyboard focus on their trigger outside the popover.
    if (document.querySelector('.popover')) return
    // The composer keeps focus after a reply. With nothing typed, undo and redo
    // belong to the design that the reply just changed.
    const field = e.target as HTMLTextAreaElement
    if (
      cmd &&
      !dialog &&
      e.key.toLowerCase() === 'z' &&
      field.matches?.('.cp-box textarea') &&
      !field.value
    ) {
      e.preventDefault()
      action(e.shiftKey ? 'redo' : 'undo')
      return
    }
    if (
      (e.target as Element).closest(
        'input,textarea,select,[contenteditable],.cp-chat,.sidebar,.popover,.layer-menu',
      ) ||
      dialog
    )
      return
    if (d.kind === 'video') return
    if (cmd) {
      if (e.key.toLowerCase() === 'z') action(e.shiftKey ? 'redo' : 'undo')
      else if (e.key === '0') action('fit')
      else if (e.key === 'd') action(selection ? 'clone' : 'copy')
      else if (e.key === 'Enter') show(true)
      else return
      e.preventDefault()
      return
    }
    const move = (
      { ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowLeft: [-1, 0] } as Record<
        string,
        number[]
      >
    )[e.key]
    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (tool === 'pencil' || tool === 'eraser') {
        e.preventDefault()
        removeSketches(b.id, true)
        return
      }
      if (selection) action('remove')
      else if (active && (inspect || frameSelected)) action('delete')
    } else if (move) {
      e.preventDefault()
      const [x, y] = move,
        n = e.shiftKey ? 10 : 1
      if (selection) {
        if (single) inline(b, node, (el) => translate(el, x * n, y * n))
      } else if (paged) select(d.frames[d.frames.indexOf(b) + x + y]?.id ?? b.id)
    } else {
      const choice = tools.find((t) => t[3] === e.key.toUpperCase())
      if (choice) {
        if (choice[0] === 'frame' && paged) action('blank')
        else chooseTool(choice[0])
      }
    }
  }
  const editorEventsRef = useRef({
    action,
    key,
    focusComposer,
    makeVideo,
    editScene,
    starting,
    dKind: d.kind,
    creating: c.creating,
  })
  editorEventsRef.current = {
    action,
    key,
    focusComposer,
    makeVideo,
    editScene,
    starting,
    dKind: d.kind,
    creating: c.creating,
  }
  // Keep the memoized canvas independent of editor-only state (dialogs,
  // replies, toast timers), while commands still target the current frame.
  const canvasAction = useCallback(
    (type: string, id: string) => editorEventsRef.current.action(type, id),
    [],
  )
  useEffect(() => {
    const run = (e: Event) => editorEventsRef.current.action((e as CustomEvent).detail)
    const media = (e: Event) => {
      const cur = editorEventsRef.current
      if (cur.starting) return
      if (cur.dKind === 'video' && !cur.creating) {
        setChatOnly(false)
        setVideoOpen((e as CustomEvent).detail ?? { kind: 'video' })
        return
      }
      setMedia((e as CustomEvent).detail ?? {})
      open('media')
    }
    const video = (e: Event) => editorEventsRef.current.makeVideo((e as CustomEvent).detail?.prompt)
    const scene = (e: Event) => editorEventsRef.current.editScene((e as CustomEvent).detail)
    const focus = () => editorEventsRef.current.focusComposer()
    const onKey = (e: KeyboardEvent) => editorEventsRef.current.key(e)
    window.addEventListener('edit-scene', scene)
    window.addEventListener('make-video', video)
    window.addEventListener('focus-chat', focus)
    window.addEventListener('open-media', media)
    window.addEventListener('keydown', onKey)
    window.addEventListener('action', run)
    return () => {
      window.removeEventListener('edit-scene', scene)
      window.removeEventListener('make-video', video)
      window.removeEventListener('focus-chat', focus)
      window.removeEventListener('open-media', media)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('action', run)
    }
  }, [])
  useEffect(() => {
    const listener = (e: Event) => {
      tell((e as CustomEvent).detail)
      // Repeating a message keeps it up for its full time again.
      count((n) => n + 1)
    }
    const broken = (e: Event) => error((e as CustomEvent).detail)
    window.addEventListener('notice', listener)
    window.addEventListener('save-error', broken)
    document.querySelector('.tab.chosen')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    return () => {
      window.removeEventListener('notice', listener)
      window.removeEventListener('save-error', broken)
    }
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => tell(''), 3900)
    return () => clearTimeout(timer)
  }, [toast, told])

  const making = {
    projectSetup: () => action('project-system'),
    changeProject,
    generate,
    blank,
    importFile,
    importDialog: showImport,
    models: openModels,
  }
  // Only a library with nothing in it suggests samples. The File menu has them too.
  const samplesOffered =
    starting && db.projects.every((p) => p.workspaces.every((x) => x.data.designs.every(isPlaceholder)))

  const title =
    (
      {
        comment: 'Comment',
        source: 'Edit HTML',
        heading: 'Edit section heading',
      } as Record<string, string>
    )[dialog] || dialog

  return (
    <SystemWindow.Provider
      value={{
        mounted: mountSystem,
        chat: systemChat,
        show: showSystemChat,
        side,
        settings: !!settings,
        openModels,
      }}
    >
      {setupProject && <System projectSetup close={() => showProjectSetup(false)} />}
      <Tabs
        frameId={b?.id}
        chatOnly={fullChat || ((starting || libraryOpen) && !systemOpen)}
        onBack={libraryOpen ? () => libraryBack.current?.() : undefined}
        comparing={comparing}
        side={side}
        toggle={toggle}
        action={action}
        rename={rename}
        chat={systemOpen ? systemChat : showChat || composing || starting || libraryOpen}
      />
      <div className={fullChat ? 'body chat-only' : 'body'}>
        {side && (
          <Sidebar
            systemOpen={systemOpen}
            libraryOpen={libraryOpen}
            chatOpen={showChat && !composing}
            showPreview={() => {
              if (libraryOpen) open('')
              else if (composing) close()
              setChatOnly(false)
            }}
            action={action}
            choose={choose}
            newWorkspace={newWorkspace}
          />
        )}
        {!systemOpen && !coding && !composing && showChat && (
          <ChatPanel
            sidebarOpen={side}
            waitingForDesign={waitingForDesign}
            chatOnly={fullChat}
            openArtifact={(design, frame, jobId, fullscreen) => {
              setChatOnly(false)
              if (design !== d.id)
                update((s) => {
                  const { w, c } = current(s)
                  c.designs = [...new Set([...(c.designs ?? []), d.id, design])]
                  activateDesign(w, design, c.id)
                })
              if (frame || jobId) jump({ folder: w.id, design, frame, jobId, fullscreen })
            }}
            selection={validTarget ? target : undefined}
            attachSelection={selection && !c.creating ? ask : undefined}
            pins={queued}
            setPins={setPins}
            clearSelection={() => attach(undefined)}
            close={() => setChat(false)}
            settings={openModels}
            rename={() => rename('Rename chat', c.name)}
          />
        )}
        {!coding &&
          !fullChat &&
          !systemOpen &&
          !c.creating &&
          !starting &&
          paged &&
          !['motion', 'animation'].includes(d.kind) && (
            <Rail preview={show} d={d} b={b} assets={w.data.assets} select={select} action={action} />
          )}
        {composing ? (
          <NewDesign
            initialDraft={initialDraft}
            close={close}
            {...making}
            importPanel={
              composerPage === 'import' && (
                <ImportDesign
                  close={() => open('new')}
                  choose={importFile}
                  busy={!!busy}
                  error={importError}
                />
              )
            }
          />
        ) : coding ? (
          <ImplementationChat
            project={project.path}
            key={c.id}
            designKey={c.id}
            thread={c}
            chatOpen={!systemOpen && showChat}
            hideChat={() => setChat(false)}
            rename={() => rename('Rename chat', c.name)}
            boards={d.frames}
            assets={w.data.assets}
            name={d.name}
            sizes={d.frames.map(({ name, w, h }) => ({ name, w, h }))}
            selected={d.frames.indexOf(b)}
            close={() =>
              update((state) => {
                const { w, c } = current(state)
                activateDesign(w, d.id, codingSource(w, c)?.id)
              })
            }
            newChat={() => action('implement')}
            count={d.frames.length}
            settings={openModels}
          />
        ) : fullChat ? null : draft ? (
          <DraftStage key={c.id} {...draft} chat={chat} open={() => setChat(true)} />
        ) : starting ? (
          <StartScreen {...making} samples={samplesOffered ? () => action('samples') : undefined} />
        ) : d.kind === 'video' ? (
          <VideoStage key={d.id} open={videoOpen} onOpen={setVideoOpen} onChat={focusComposer} />
        ) : comparing ? (
          <CompareScreens
            d={d}
            b={b}
            assets={w.data.assets}
            select={select}
            ask={askSizes}
            close={() => {
              setCompare(false)
              center(b.id)
            }}
          />
        ) : (
          <main>
            <Canvas
              d={d}
              b={b}
              assets={w.data.assets}
              tool={tool}
              selectTool={setTool}
              selection={selection}
              layers={layers}
              select={select}
              preview={show}
              reset={reset}
              focus={focus}
              action={canvasAction}
              write={placeText}
              comment={placePin}
              inspect={inspect || (frameSelected && !paged)}
              color={color}
              shape={shape}
              stroke={stroke}
            />
            <EditorBar
              design={d}
              board={b}
              removable={!isEmptySlot(w, d)}
              action={action}
              selection={
                tool === 'select' && selection && layerInfo
                  ? { id: selection.id, layers: layerInfo }
                  : undefined
              }
              layer={layerAction}
              panel={alignment ? 'alignment' : inspect ? 'properties' : spacing ? 'spacing' : undefined}
              toggle={(view) => {
                panel(view === 'properties')
                checkSpacing(view === 'spacing')
                setTool('select')
                setAlignment(view === 'alignment')
              }}
              clean={() => {
                setChat(true)
                void send(undefined, [], { kind: 'unslop' }).catch(fail)
              }}
              preview={() => show(true)}
            />
            {!alignment && inspect && (!selection || single) && (
              <Inspector
                key={b.id + (selection?.id || '')}
                d={d}
                b={b}
                id={selection?.id}
                action={action}
                select={select}
                close={() => panel(false)}
              />
            )}
            <Palette
              tool={tool}
              setTool={chooseTool}
              shape={shape}
              changeShape={changeShape}
              color={color}
              ink={ink}
              b={b}
              id={single?.id ?? ''}
              action={action}
              paged={paged}
              comments={pins.length}
              review={reviewComments}
              typography={typography}
              setTypography={setTypography}
              stroke={stroke}
              setStroke={setStroke}
            />
            {alignment && (
              <Alignment
                key={d.id}
                design={d}
                active={b}
                assets={w.data.assets}
                jump={(id) => {
                  select(id)
                  center(id)
                  fit((n) => n + 1)
                }}
                close={() => setAlignment(false)}
                draft={(text, details?: string) => {
                  if (current().d.id !== d.id || current().c.id !== c.id) return
                  if (details)
                    try {
                      const id = 'layout-' + d.id
                      attachFiles(c.id, [{ id, kind: 'text', name: 'Alignment.txt', text: details }], id)
                    } catch (e) {
                      fail(e)
                      return
                    }
                  update((s) => {
                    const chat = current(s).c
                    if (!chat.draft.trimEnd().endsWith(text))
                      chat.draft = [chat.draft.trimEnd(), text].filter(Boolean).join('\n\n')
                  })
                  focusComposer()
                }}
              />
            )}
            {!alignment && single && spacing && !inspect && (
              <Spacing
                b={b}
                id={node}
                close={() => checkSpacing(false)}
                ask={(report) => {
                  if (running.has(c.id)) {
                    notice('Wait for the current response or stop it first.')
                    return
                  }
                  void send(selection, [], { kind: 'spacing', report }).catch(fail)
                  setChat(true)
                }}
              />
            )}
            {(busy || toast || savedError) && <div className="toast">{busy || savedError || toast}</div>}
          </main>
        )}
        <div id="system-host" />
      </div>
      {(coding || chatOnly || comparing || starting || c.creating || d.kind === 'video') &&
        (busy || toast || savedError) && (
          <div className="toast" role="status">
            {busy || savedError || toast}
          </div>
        )}
      {preview && (
        <Preview
          d={d}
          b={d.frames.find((frame) => frame.id === preview) ?? b}
          assets={w.data.assets}
          close={() => show(false)}
        />
      )}
      {dialog === 'search' ? (
        <Search close={close} choose={choose} jump={jump} />
      ) : dialog === 'systems' ? (
        <SystemLibrary
          backRef={libraryBack}
          close={close}
          newFolder={(systemId) => newWorkspace(project.id, systemId)}
        />
      ) : dialog === 'folder-settings' ? (
        <FolderSettings id={settingsFolder} close={close} />
      ) : dialog === 'system' ? (
        <System close={close} />
      ) : dialog === 'versions' ? (
        <Versions frame={b} target={selection} close={close} />
      ) : dialog === 'media' ? (
        <MediaPanel
          frame={b}
          selected={single}
          initial={media}
          close={close}
          select={select}
          focusChat={() => {
            setChat(true)
            requestAnimationFrame(() =>
              document.querySelector<HTMLTextAreaElement>('[aria-label="Message"]')?.focus(),
            )
          }}
        />
      ) : dialog === 'design-files' && d.kind !== 'video' ? (
        <DesignFiles close={close} select={select} initialFrame={b.id} />
      ) : dialog === 'assets' ? (
        <Library b={b} id={single?.id} select={select} close={close} />
      ) : composing ? null : dialog === 'workspace' ? (
        <NewFolder
          project={db.projects.find((p) => p.id === repo)!.name}
          systems={db.systems ?? []}
          projectBrand={db.projects.find((p) => p.id === repo)?.brand}
          initialSystem={initialSystem}
          close={close}
          create={createFolder}
        />
      ) : dialog === 'handoff' ? (
        <HandoffDialog
          close={close}
          back={() => open('export')}
          settings={openModels}
          download={(draft) => download('zip', draft)}
        />
      ) : dialog === 'export' ? (
        <ExportDesign
          design={d}
          board={b}
          assets={w.data.assets}
          busy={!!busy}
          save={(format) => void download(format)}
          prepare={() => open('handoff')}
          implement={() => action('implement')}
          close={close}
        />
      ) : dialog === 'comments' ? (
        <Feedback
          pins={pins}
          queued={queued}
          setPins={setPins}
          close={close}
          send={(direct, ids, route) => {
            if (direct) sendComments(ids, route)
            close()
            select('')
            setChat(true)
          }}
          jump={(id, target, pinID) => {
            setTool('select')
            close()
            action('focus', id)
            select(id, target)
            const pin = pinID && pins.find((p) => p.id === pinID && p.frame === id)
            if (pin) placePin({ id: target, pin: pin.id, x: pin.x, y: pin.y })
          }}
          add={() => {
            chooseTool('comment')
            close()
          }}
        />
      ) : dialog === 'comment' && comment ? (
        <Note frame={b} comment={comment} field={field} value={value} close={close} save={submitPin} />
      ) : dialog === 'text' && request ? (
        <TextEditor
          frame={b.id}
          request={request}
          type={typography}
          color={color}
          save={saveText}
          close={close}
        />
      ) : dialog ? (
        <Modal title={title} close={close} wide={dialog === 'source'}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            {dialog === 'source' && (
              <p>
                Local HTML and CSS only. Scripts and external resources are blocked. Keep data-s attributes
                to preserve anchors.
              </p>
            )}
            {dialog.startsWith('Rename') || dialog === 'heading' ? (
              <input
                className="full"
                aria-label="Name"
                autoFocus
                value={field}
                onChange={(e) => value(e.target.value)}
              />
            ) : (
              <textarea
                autoFocus
                aria-label={title}
                className={dialog === 'source' ? 'source' : ''}
                value={field}
                placeholder={dialog === 'comment' ? 'Leave a note on this element…' : 'Enter text'}
                onChange={(e) => value(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || (!e.shiftKey && dialog !== 'source'))) {
                    e.preventDefault()
                    submit()
                  }
                }}
              />
            )}
            <footer>
              <div className="grow" />
              <Btn title="Cancel" onClick={close}>
                Cancel
              </Btn>

              <button type="submit" className="primary">
                {dialog === 'comment'
                  ? comment?.pin
                    ? 'Save'
                    : 'Add comment'
                  : dialog === 'source'
                    ? 'Apply HTML'
                    : 'Save'}
              </button>
            </footer>
          </form>
        </Modal>
      ) : null}
      {settings && (
        <Preferences
          models={settings === 'models'}
          initialSection={
            settings === 'support'
              ? 'Updates & feedback'
              : settings === 'connectors'
                ? 'Connectors'
                : undefined
          }
          close={() => showSettings('')}
        >
          {(keys) => <ProviderSettings initialKeys={keys} />}
        </Preferences>
      )}
    </SystemWindow.Provider>
  )
}
function App() {
  const pendingProject = useRef<PendingProject | undefined>(undefined)
  const [navigation, jump] = useState<SearchTarget>()
  const { w, d, c } = current(useEditorDB())
  // Keep the conversation expanded even if a reply opens another design.
  const [closedThread, collapse] = useState('')
  const [side, toggle] = useState(() => preferences().sidebar),
    [chat, set] = useState(() => preferences().chatOpen)
  return (
    <Editor
      pendingProject={pendingProject}
      key={w.id + d.id}
      chatOnly={chat && closedThread === c.id && !atStart(d, c)}
      setChatOnly={(closed) => {
        if (closed) set(true)
        collapse(closed ? c.id : '')
      }}
      navigation={navigation}
      jump={jump}
      side={side}
      toggle={() => toggle((prev) => !prev)}
      chat={chat}
      setChat={set}
    />
  )
}
function Studio() {
  // Reveal either the mounted editor or the recovery screen on a render error.
  useLayoutEffect(revealStudio, [])
  return (
    <Recovery>
      <App />
    </Recovery>
  )
}
const root = createRoot(document.getElementById('root')!)
window.studio.onAction((detail) => window.dispatchEvent(new CustomEvent('action', { detail })))
window.studio.onActivity(addActivity)
// Each progress payload replaces its predecessor. Keep the latest text for
// all chats immediately, and wake the visible UI at most once per frame.
let progressFrame = 0
window.studio.onProgress((id, text) => {
  if (running.has(id)) {
    running.set(id, text)
    if (!progressFrame) {
      progressFrame = requestAnimationFrame(() => {
        progressFrame = 0
        if (running.size) window.dispatchEvent(new Event('turn'))
      })
    }
  } else if (!updateSystemProgress(id, text)) childProgress(id, text)
})
boot()
  .then(() => {
    recoverMedia()
    root.render(<Studio />)
  })
  .catch((e) => {
    document.getElementById('launch')?.remove()
    root.render(
      <div className="fatal" role="alert">
        Could not open Sorolla. {cleanError(e)}
      </div>,
    )
  })
