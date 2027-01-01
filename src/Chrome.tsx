import { ScreenDevices } from './Device'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { designIcon } from './studio-icons'
import { Btn, Down, Menu, kindIcon } from './ui'
import { current, update, useEditorDB } from './store'
import { formats } from './templates'
import { commentTime } from './media-types'
import {
  CornerDownLeft,
  GitBranch,
  MessageSquareText,
  FolderOpen,
  Search as SearchIcon,
  Plus,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  PanelLeftOpen,
  Undo2,
  Redo2,
  X,
} from 'lucide-react'
import {
  activateChat,
  activateDesign,
  type Board,
  type Design,
  type Chat,
  type Project,
  type State,
  type Workspace,
} from './model'
import { isEmptySlot } from './library'
import { ChatIcon, projectLocation, revealSelection } from './Sidebar'
import './chrome.css'
import './chat-motion.css'
type Location = { workspace: string; design: string; thread: string }
type NavigationHistory = { trail: Location[]; position: number }
const history: NavigationHistory = { trail: [], position: -1 }
// Skip designs that were deleted or moved since the visit. The button is
// disabled when nothing in that direction can be opened anymore.
function destination({ trail, position }: NavigationHistory, move: number, state: State) {
  const { w, d, c } = current(state)
  for (let n = position + move; n >= 0 && n < trail.length; n += move) {
    const { workspace, design, thread } = trail[n]
    const space = state.projects.flatMap((p) => p.workspaces).find((item) => item.id === workspace)
    if (!space?.data.designs.some((item) => item.id === design)) continue
    if (space === w && design === d.id && (thread === c.id || !space.chats.some((t) => t.id === thread)))
      continue
    return n
  }
}
function navigate(history: NavigationHistory, target: number) {
  const item = history.trail[target]
  update((state) => {
    state.current = item.workspace
    const { w } = current(state)
    activateDesign(w, item.design, item.thread)
    // Its chat may be gone. Record the one that opened, so this isn't a new visit.
    history.trail[target] = { ...item, thread: w.thread }
    history.position = target
  })
}
export function switchTo(id: string) {
  update((s) => activateDesign(current(s).w, id))
}
function hide(id: string) {
  update((s) => {
    const { w } = current(s)
    const hidden = new Set(w.hidden)
    const visible = w.data.designs.filter((f) => !hidden.has(f.id) && !isEmptySlot(w, f))
    if (visible.length < 2) return
    const index = visible.findIndex((d) => d.id === id)
    w.hidden = [...(w.hidden || []), id]
    if (id === w.active) activateDesign(w, visible[index + 1]?.id || visible[index - 1].id)
  })
}
type Navigate = {
  action: (name: string, id?: string) => void
  rename: (type: string, initial: string) => void
  chat: boolean
}
// Pinch gestures can change the scale every frame. Only the readout needs
// those updates, not the sidebar, chat history and every design in the rail.
function ZoomLabel() {
  const [percent, setPercent] = useState(100)
  useLayoutEffect(() => {
    const changed = (event: Event) => setPercent((event as CustomEvent<number>).detail)
    window.addEventListener('canvas-zoom-changed', changed)
    return () => window.removeEventListener('canvas-zoom-changed', changed)
  }, [])
  return <>{percent}%</>
}
function closeCodeTab(id: string) {
  update((state) => {
    const { w } = current(state)
    const thread = w.chats.find((t) => t.id === id)
    if (!thread?.coding) return
    thread.coding.closed = true
    if (w.thread === id) activateDesign(w, w.active)
  })
}

const CodingTab = memo(function CodingTab({
  id,
  name,
  active,
}: {
  id: string
  name: string
  active: boolean
}) {
  return (
    <div
      className={'tab coding-tab ' + (active ? 'chosen' : '')}
      onAuxClick={(e) => {
        if (e.button === 1) closeCodeTab(id)
      }}
    >
      <Btn
        title={'Coding · ' + name}
        aria-current={active ? 'page' : undefined}
        onClick={() => update((state) => activateChat(current(state).w, id))}
      >
        <GitBranch size={16} />
        <span>{name}</span>
      </Btn>
      <Btn title={'Close coding tab · ' + name} className="close-tab" onClick={() => closeCodeTab(id)}>
        <X size={13} />
      </Btn>
    </div>
  )
})

const DesignTab = memo(function DesignTab({
  design,
  active,
  closable,
  close,
  rename,
}: {
  design: Design
  active: boolean
  closable: boolean
  close: (id: string) => void
  rename: Navigate['rename']
}) {
  const Icon = designIcon(design)
  return (
    <div
      className={'tab ' + (active ? 'chosen' : '')}
      onAuxClick={(e) => {
        if (e.button === 1) close(design.id)
      }}
    >
      <Btn
        title={design.name}
        aria-current={active ? 'page' : undefined}
        onClick={() => switchTo(design.id)}
        onDoubleClick={() => rename('Rename design', design.name)}
      >
        <Icon size={16} />
        <span>{design.name}</span>
      </Btn>
      {closable && (
        <Btn title={'Close tab · ' + design.name} className="close-tab" onClick={() => close(design.id)}>
          <X size={13} />
        </Btn>
      )}
    </div>
  )
})

export function Tabs({
  frameId,
  onBack,
  chatOnly,
  comparing,
  side,
  toggle,
  chat,
  action,
  rename,
}: Navigate & {
  frameId?: string
  onBack?: () => void
  chatOnly: boolean
  side: boolean
  toggle: () => void
  comparing?: boolean
}) {
  const state = useEditorDB()
  const { w, c, d } = current(state)
  const [, refresh] = useState(0)
  const designIds = useMemo(() => new Set(w.data.designs.map((design) => design.id)), [w.data.designs])
  const codeTabs = useMemo(
    () =>
      w.chats
        .filter((t) => t.coding && !t.coding.closed && t.designId && designIds.has(t.designId))
        .reverse(),
    [w.chats, designIds],
  )
  // Opening a conversation within a design keeps the same selected tab.
  // Avoid rebuilding every resize observation or moving a scrolled tab strip.
  const selectedTab = c.coding || c.creating ? c.id : d.id
  const strip = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(chat)
  const navigation = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // Closing a focused pane removes its focused node. Keep the keyboard in
    // the same part of the window without stealing focus from the canvas.
    if (wasOpen.current && !chat && document.activeElement === document.body)
      navigation.current?.querySelector<HTMLButtonElement>('.chat-reopen')?.focus({ preventScroll: true })
    wasOpen.current = chat
  }, [chat])
  useLayoutEffect(() => {
    const root = document.documentElement
    // Both the title bar and the adjacent chat header share this inset.
    const apply = (full: boolean) => root.toggleAttribute('data-native-fullscreen', full)
    let awaitingInitial = true
    const unsubscribe = window.studio.onFullscreen?.((full) => {
      awaitingInitial = false
      apply(full)
    })
    // On a reload a native transition may arrive before the first IPC reply.
    // Never let an older snapshot override the live event.
    window.studio
      .fullscreen?.()
      .then((full) => {
        if (awaitingInitial) apply(full)
      })
      .catch(() => {})
    return () => {
      awaitingInitial = false
      unsubscribe?.()
      apply(false)
    }
  }, [])
  useEffect(() => {
    const { trail, position } = history
    const prev = trail[position]
    if (prev?.workspace === w.id && prev.design === d.id && prev.thread === c.id) return
    trail.splice(++history.position, Infinity, { workspace: w.id, design: d.id, thread: c.id })
    if (trail.length > 100) {
      trail.shift()
      history.position--
    }
    refresh((n) => n + 1)
  }, [w.id, c.id, d.id])
  useLayoutEffect(() => {
    const tabs = strip.current!
    const revealActive = () =>
      tabs.querySelector('.tab.chosen')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const fade = () => {
      tabs.toggleAttribute('data-left', tabs.scrollLeft > 1)
      tabs.toggleAttribute('data-right', tabs.scrollWidth - tabs.clientWidth - tabs.scrollLeft > 1)
    }
    const sync = () => {
      revealActive()
      fade()
    }
    sync()
    tabs.addEventListener('scroll', fade)
    const observer = new ResizeObserver(sync)
    observer.observe(tabs)
    for (const tab of tabs.children) observer.observe(tab)
    return () => {
      tabs.removeEventListener('scroll', fade)
      observer.disconnect()
    }
  }, [selectedTab, codeTabs.length, c.creating, chatOnly, w.hidden, w.data.designs.length])
  const visible = useMemo(() => {
    const hidden = new Set(w.hidden)
    return w.data.designs.filter((f) => !isEmptySlot(w, f) && (f.id === d.id || !hidden.has(f.id)))
  }, [w, d.id])
  const closeTab = (id: string) => {
    if (c.coding && visible.length === 1) return
    if (visible.length > 1 || c.creating) hide(id)
    else action('close-preview')
  }
  const DraftIcon = kindIcon(c.creating ?? 'auto')
  const back = destination(history, -1, state)
  const forward = destination(history, 1, state)
  return (
    <div className={'tabs' + (side ? ' has-side' : '') + (chat ? ' has-chat' : '')}>
      <div className="navigator" ref={navigation} role="group" aria-label="Navigation">
        <Btn
          title="Toggle sidebar"
          aria-expanded={side}
          aria-controls={side ? 'sidebar' : undefined}
          aria-keyshortcuts="Meta+B"
          onClick={toggle}
        >
          <PanelLeft size={18} />
        </Btn>
        {side && (
          <>
            <span className="nav-gap" aria-hidden="true" />
            <Btn
              title="Back"
              onClick={onBack ?? (() => navigate(history, back!))}
              disabled={!onBack && back === undefined}
            >
              <ChevronLeft size={16} />
            </Btn>
            <Btn
              title="Forward"
              disabled={!!onBack || forward === undefined}
              onClick={() => navigate(history, forward!)}
            >
              <ChevronRight size={16} />
            </Btn>
          </>
        )}
        {!chat && (
          <Btn
            title="Show chat"
            className="chat-reopen"
            aria-expanded={false}
            aria-keyshortcuts="Meta+J"
            onClick={() => action('chat')}
          >
            <PanelLeftOpen size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>Chat</span>
          </Btn>
        )}
      </div>
      <div
        className="design-tabs"
        hidden={chatOnly}
        role="group"
        aria-label="Design tabs and view controls"
      >
        <div id="system-tab" />
        <div className="scrolltabs" ref={strip}>
          {visible.map((design) => (
            <DesignTab
              key={design.id}
              design={design}
              active={design === d && !c.creating && !c.coding}
              closable={visible.length > 1 || (!c.creating && !c.coding)}
              close={visible.length > 1 ? hide : closeTab}
              rename={rename}
            />
          ))}
          {codeTabs.map((t) => (
            <CodingTab key={t.id} id={t.id} name={t.name} active={t.id === c.id} />
          ))}
          {c.creating && (
            <div className="tab chosen">
              <Btn title="Show design brief" aria-current="page" onClick={() => action('ask')}>
                <DraftIcon size={16} />
                <span>{c.name === 'New chat' ? 'Untitled draft' : c.name}</span>
              </Btn>
              <Btn title="Return to editor" className="close-tab" onClick={() => switchTo(d.id)}>
                <X size={13} />
              </Btn>
            </div>
          )}
        </div>
        <Btn title="New design" onClick={() => action('new')}>
          <Plus size={16} />
        </Btn>
        <div className="grow" />
        {!c.coding && !c.creating && d.kind !== 'video' && (
          <>
            <Btn title="Undo" onClick={() => action('undo')}>
              <Undo2 size={16} />
            </Btn>
            <Btn title="Redo" onClick={() => action('redo')}>
              <Redo2 size={16} />
            </Btn>
            {!comparing && (
              <>
                <i />
                {frameId && (
                  <ScreenDevices
                    key={d.id}
                    design={d}
                    frame={d.frames.find((f) => f.id === frameId) ?? d.frames[0]}
                    compare={() => action('compare', frameId)}
                    selectScreen={(id) => action('device-target', id)}
                  />
                )}
                <Menu
                  title="Zoom"
                  align="right"
                  trigger={
                    <>
                      <ZoomLabel /> <Down />
                    </>
                  }
                >
                  {(hide) => (
                    <>
                      {[
                        ['Zoom in', 1.25],
                        ['Zoom out', 0.8],
                        ['Actual size', 0],
                        ['Fit all frames', -1],
                      ].map(([label, n]) => (
                        <Btn
                          key={label}
                          title={String(label)}
                          onClick={() => {
                            if (n === -1) action('fit')
                            else window.dispatchEvent(new CustomEvent('zoom', { detail: n }))
                            hide()
                          }}
                        >
                          {label}
                        </Btn>
                      ))}
                    </>
                  )}
                </Menu>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
export { Sidebar } from './Sidebar'

const scopes = ['All', 'Designs', 'Chats', 'Comments', 'Folders'] as const
type Scope = (typeof scopes)[number]
export type SearchTarget = {
  folder: string
  design: string
  frame?: string
  jobId?: string
  fullscreen?: boolean
  commentId?: string
}
type SearchItem = {
  id: string
  label: string
  sub: string
  type: string
  Icon: ReturnType<typeof designIcon>
  group: Exclude<Scope, 'All'>
  board?: Board
  chat?: Chat
  target?: SearchTarget
}

function searchable(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

// Keep frame HTML inert. Do not mount it, follow asset references, or index
// style rules, controls, hidden layers, source attributes or media bytes.
function frameText(frame: Board) {
  const template = document.createElement('template')
  template.innerHTML = frame.html
  const root = template.content
  const hidden = (s: CSSStyleDeclaration) =>
    s.display === 'none' ||
    s.visibility === 'hidden' ||
    s.contentVisibility === 'hidden' ||
    s.opacity === '0'
  for (const style of root.querySelectorAll('style')) {
    if (!/display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0/i.test(style.textContent)) continue
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(style.textContent)
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule) || !hidden(rule.style)) continue
      try {
        root.querySelectorAll(rule.selectorText).forEach((node) => node.remove())
      } catch {
        /* Unsupported selector */
      }
    }
  }
  root
    .querySelectorAll(
      'style,script,title,template,textarea,select,iframe,object,embed,noscript,svg defs,svg desc,svg metadata,audio,video,[hidden],[inert],[aria-hidden="true" i]',
    )
    .forEach((node) => node.remove())
  root.querySelectorAll<HTMLElement>('[style]').forEach((node) => {
    if (node.style && hidden(node.style)) node.remove()
  })
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const words: string[] = []
  while (walker.nextNode()) words.push(walker.currentNode.textContent ?? '')
  return words.join(' ').replace(/\s+/g, ' ').trim()
}

function folderItems(location: string, folder: Workspace, details: boolean) {
  const context = location + ' / ' + folder.name
  const items: SearchItem[] = []
  const names = new Map(folder.data.designs.map((d) => [d.id, d.name]))
  for (const design of folder.data.designs) {
    if (isEmptySlot(folder, design)) continue
    const target = { folder: folder.id, design: design.id }
    const Icon = designIcon(design)
    items.push({
      id: design.id,
      label: design.name,
      sub: context,
      type: formats[design.kind][0],
      Icon,
      group: 'Designs',
      target,
    })
    if (!details || design.kind === 'video') continue
    design.frames.forEach((frame, index) => {
      const label = frame.name
      const type =
        (design.kind === 'slides' ? 'Slide ' : design.kind === 'document' ? 'Page ' : 'Frame ') +
        (index + 1)
      const sub = context + ' / ' + design.name
      const destination = { ...target, frame: frame.id }
      items.push({
        id: frame.id,
        label,
        sub,
        type,
        Icon,
        group: 'Designs',
        board: frame,
        target: destination,
      })
      for (const pin of frame.pins)
        items.push({
          id: pin.id,
          label: pin.body,
          sub: sub + ' / ' + label,
          type: 'Comment',
          Icon: MessageSquareText,
          group: 'Comments',
          target: destination,
        })
    })
  }
  for (const chat of folder.chats) {
    const sub = [context, names.get(chat.designId || '')].filter(Boolean).join(' / ')
    items.push({
      id: chat.id,
      label: chat.name,
      sub,
      type: 'Chat',
      Icon: chat.coding ? GitBranch : ChatIcon,
      group: 'Chats',
      chat,
    })
  }
  if (details)
    for (const job of folder.media ?? []) {
      if (job.kind !== 'video' || job.stage !== 'ready' || !names.has(job.design)) continue
      for (const note of job.comments ?? []) {
        const sub = context + ' / ' + names.get(job.design)
        items.push({
          id: note.id,
          label: note.body,
          sub,
          type: 'Video · ' + commentTime(note.at),
          Icon: MessageSquareText,
          group: 'Comments',
          target: { folder: folder.id, design: job.design, jobId: job.id, commentId: note.id },
        })
      }
    }
  items.push({
    id: folder.id,
    label: folder.name,
    sub: location,
    group: 'Folders',
    type: 'Folder',
    Icon: FolderOpen,
  })
  return items.map((item) => {
    const label = searchable(item.label)
    const header = label + ' ' + searchable(item.type)
    return { item, label, header, metadata: header + ' ' + searchable(item.sub) }
  })
}

// The store uses immutable boards. Even if the dialog closes and reopens,
// parsing the same HTML and CSS again is unnecessary.
type TextIndex = { original: string; folded: string }
const frameIndex = new WeakMap<Board, TextIndex>()

function createSearchIndex() {
  // Release the chat text and folder index when the dialog closes.
  const messages = new WeakMap<Chat['messages'][number], TextIndex>()
  type Items = ReturnType<typeof folderItems>
  const folders = new WeakMap<Workspace, { location: string; compact?: Items; detailed?: Items }>()
  return {
    items(project: Project, folder: Workspace, details: boolean) {
      const location = projectLocation(project)
      let index = folders.get(folder)
      if (!index || index.location !== location) {
        index = { location }
        folders.set(folder, index)
      }
      return (index[details ? 'detailed' : 'compact'] ??= folderItems(location, folder, details))
    },
    content(item: SearchItem, missing: string[]) {
      const matches = (entry: TextIndex) => missing.every((term) => entry.folded.includes(term))
      if (item.board) {
        let copy = frameIndex.get(item.board)
        if (!copy) {
          const original = frameText(item.board)
          copy = { original, folded: searchable(original) }
          frameIndex.set(item.board, copy)
        }
        if (matches(copy)) return copy
      }
      if (item.chat) {
        for (const message of item.chat.messages) {
          if (message.role === 'error') continue
          let entry = messages.get(message)
          if (!entry) {
            entry = { original: message.text, folded: searchable(message.text) }
            messages.set(message, entry)
          }
          if (matches(entry)) return entry
        }
      }
    },
  }
}

const SearchResult = memo(function SearchResult({
  entry: { Icon, label, sub, type, snippet },
  highlight,
}: {
  entry: SearchItem & { snippet: string }
  highlight: (text: string) => React.ReactNode
}) {
  return (
    <>
      <Icon size={18} />
      <span>
        <strong>{highlight(label)}</strong>
        <small title={sub}>{highlight(sub)}</small>
        {snippet && <small className="search-snippet">{highlight(snippet)}</small>}
      </span>
      <small>{highlight(type)}</small>
      <CornerDownLeft size={14} aria-hidden="true" />
    </>
  )
})

export function Search({
  close,
  choose,
  jump,
}: {
  close: () => void
  choose: (space: string, thread?: string) => void
  jump?: (target: SearchTarget) => void
}) {
  const db = useEditorDB()
  const ref = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope>('All')
  const [point, select] = useState(0)
  const [allFolders, setAllFolders] = useState(false)
  const here = current(db).w
  const index = useMemo(createSearchIndex, [])
  const phrase = searchable(query.trim())
  const terms = useMemo(() => phrase.split(/\s+/), [phrase])
  const highlight = useCallback(
    (text: string) => {
      if (!phrase) return text
      const source = searchable(text)
      if (source.length !== text.length) return text
      const term = source.includes(phrase) ? phrase : terms.find((word) => source.includes(word))
      if (!term) return text
      const start = source.indexOf(term)
      return (
        <>
          {text.slice(0, start)}
          <mark>{text.slice(start, start + term.length)}</mark>
          {text.slice(start + term.length)}
        </>
      )
    },
    [phrase, terms],
  )
  const { entries, expanded } = useMemo(() => {
    function search(elsewhere: boolean) {
      const found: (SearchItem & { folder: string; snippet: string; rank: number })[] = []
      for (const project of db.projects)
        for (const folder of project.workspaces) {
          if ((folder.id !== here.id) !== elsewhere) continue
          const details = scope === 'Comments' || (!!phrase && (scope === 'All' || scope === 'Designs'))
          for (const { item, label, header, metadata } of index.items(project, folder, details)) {
            if (scope !== 'All' && item.group !== scope) continue
            const missing = terms.filter((t) => !metadata.includes(t))
            // A folder or design name alone shouldn't repeat all of its frames.
            if (item.board && !missing.length && !terms.some((t) => header.includes(t))) continue
            let snippet = ''
            if (missing.length) {
              const match = index.content(item, missing)
              if (!match) continue
              const from = Math.max(0, match.folded.indexOf(missing[0]) - 24)
              snippet = (from ? '…' : '') + match.original.slice(from, from + 130).replace(/\s+/g, ' ')
            }
            const rank =
              label === phrase
                ? 0
                : label.startsWith(phrase)
                  ? 1
                  : terms.every((t) => label.includes(t))
                    ? 2
                    : snippet
                      ? 4
                      : 3
            found.push({ ...item, folder: folder.id, snippet, rank })
          }
        }
      return found
    }
    const local = search(false)
    const expanded = !allFolders && !!phrase && !local.length
    const matches = expanded || allFolders ? local.concat(search(true)) : local
    return { entries: matches.sort((a, b) => a.rank - b.rank), expanded }
  }, [index, db.projects, here.id, scope, phrase, terms, allFolders])
  const [limit, setLimit] = useState(60)
  const visibleEntries = entries.length > limit ? entries.slice(0, limit) : entries
  const active = Math.min(point, visibleEntries.length - 1)
  useLayoutEffect(() => {
    setLimit(60)
  }, [query, scope, allFolders])
  useLayoutEffect(() => {
    ref.current?.showModal()
    field.current?.focus()
  }, [])
  useLayoutEffect(() => {
    ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [active, query, scope, allFolders])
  function open(index: number) {
    const item = entries[index]
    if (!item) return
    const target = item.target
    if (target) {
      update((state) => {
        state.current = target.folder
        activateDesign(current(state).w, target.design)
      })
      if (target.frame || target.jobId) jump?.(target)
    } else choose(item.folder, item.chat?.id)
    // The result may be the already-active folder, folded since it was opened.
    revealSelection()
    close()
  }
  return (
    <dialog
      className="modal search-panel"
      ref={ref}
      aria-label="Search Sorolla"
      onClose={close}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const rect = e.currentTarget.getBoundingClientRect()
        if (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        )
          close()
      }}
    >
      <div className="search-field">
        <SearchIcon size={20} />
        <input
          ref={field}
          aria-label="Search"
          placeholder="Find designs, text, chats and comments"
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          aria-controls="search-results"
          aria-activedescendant={active >= 0 ? 'search-option-' + active : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value)
            select(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !entries.length) return
            if (e.key === 'Enter') {
              e.preventDefault()
              open(active)
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              // Continue into the next page without requiring a mouse click.
              const next =
                e.key === 'ArrowDown'
                  ? (active + 1) % entries.length
                  : active > 0
                    ? active - 1
                    : visibleEntries.length - 1
              if (next >= limit) setLimit(limit + 100)
              select(next)
            }
          }}
        />
        {query && (
          <Btn
            title="Clear search"
            onClick={() => {
              setQuery('')
              select(0)
              field.current?.focus()
            }}
          >
            <X size={15} />
          </Btn>
        )}
        <Btn title="Close" className="search-close" onClick={close}>
          Esc
        </Btn>
      </div>
      <div className="search-scopes" role="group" aria-label="Search in">
        {scopes.map((name) => (
          <Btn
            title={name}
            key={name}
            aria-pressed={scope === name}
            onClick={() => {
              setScope(name)
              select(0)
              field.current?.focus()
            }}
          >
            {name}
          </Btn>
        ))}
        <label className="search-location" title={allFolders ? 'All folders' : here.name}>
          <FolderOpen size={14} />
          <span>{allFolders ? 'All folders' : here.name}</span>
          <Down />
          <select
            aria-label="Search location"
            value={allFolders ? 'all' : 'current'}
            onChange={(event) => {
              setAllFolders(event.target.value === 'all')
              select(0)
              field.current?.focus()
            }}
          >
            <option value="current">{here.name}</option>
            <option value="all">All folders</option>
          </select>
        </label>
        <span role="status">
          {entries.length} {entries.length === 1 ? 'result' : 'results'}
        </span>
      </div>
      {expanded && entries.length > 0 && (
        <div className="search-other" role="status">
          No matches in {here.name}. Showing other folders.
        </div>
      )}
      <div className="search-results" role="listbox" aria-label="Results" id="search-results">
        {visibleEntries.map((entry, i) => (
          <button
            type="button"
            key={entry.folder + '-' + entry.id}
            role="option"
            aria-selected={i === active}
            id={'search-option-' + i}
            tabIndex={-1}
            onMouseMove={() => select(i)}
            onClick={() => open(i)}
          >
            <SearchResult entry={entry} highlight={highlight} />
          </button>
        ))}
        {entries.length > visibleEntries.length && (
          <button type="button" className="search-more" onClick={() => setLimit((n) => n + 100)}>
            Show {Math.min(100, entries.length - visibleEntries.length)} more of {entries.length} results
          </button>
        )}
      </div>
      {!entries.length && (
        <div className="search-empty">
          <SearchIcon size={24} />
          <strong>No matches</strong>
          <span>
            {scope === 'All' ? 'Try a different name or a phrase from a chat.' : 'Try searching in All.'}
          </span>
        </div>
      )}
    </dialog>
  )
}
