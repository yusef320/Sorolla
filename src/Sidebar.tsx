import { Resizer } from './Activity'
import { Library, ImportArtwork, designIcon, navigationIcons } from './studio-icons'
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  createLucideIcon,
  Ellipsis,
  Folder,
  FolderInput,
  GitBranch,
  PackagePlus,
  SearchCode,
  FolderOpen,
  FolderPlus,
  LoaderCircle,
  MessagesSquare,
  PenLine,
  Plus,
  Search as SearchIcon,
  Settings2,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import { moveChat, running } from './dispatch'
import { queueLabel, queueStatus } from './comment-queue'
import { folderContents, folderLabel } from './library'
import {
  canDeleteFolder,
  deleteChat,
  deleteDesign,
  deleteFolder,
  dismissOffer,
  openDesign,
  rename,
  transferDesign,
  useOffer,
} from './library-actions'
import { startChat } from './model'
import { systemWorking, usesProjectSystem } from './system-session'
import type { Chat, Design, Project, Workspace } from './model'
import { RowMenu, type MenuItem, type MenuRequest } from './RowMenu'
import { current, notice, update, useEditorDB } from './store'
import { Btn, kindIcon } from './ui'
import { Wordmark } from './Wordmark'
import { UsageMeter } from './UsageMeter'
import { SlidersHorizontal } from 'lucide-react'
import './sidebar.css'

export const ChatIcon = createLucideIcon('ChatIcon', [
  [
    'path',
    {
      d: 'M8.2 4.1h7.6c3.45 0 5.55 2.13 5.55 5.5v3.08c0 3.35-2.1 5.48-5.55 5.48h-4.9l-4.05 2.62a.53.53 0 0 1-.82-.45v-2.62C3.9 16.97 2.65 15.26 2.65 12.7V9.6c0-3.37 2.1-5.5 5.55-5.5Z',
      key: 'outline',
    },
  ],
  ['path', { d: 'M7.9 9.3h8.2M7.9 13h5', key: 'text' }],
])
export function projectLocation(project: Project) {
  return project.path ? 'Project · ' + project.name : project.name
}

// Save disclosure choices on this Mac, independent of design edits and undo.
const disclosureKey = 'sorolla:disclosure'
const viewKey = 'sorolla:sidebar-view'
const disclosure = new Map<string, boolean>()
let byDate = false
let disclosureVersion = 0
try {
  byDate = localStorage.getItem(viewKey) === 'recent'
  const saved = JSON.parse(localStorage.getItem(disclosureKey) || '{}')
  for (const [key, value] of Object.entries(saved))
    if (typeof value === 'boolean') disclosure.set(key, value)
} catch {
  /* Navigation still works without local storage. */
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Keep the in-memory state. */
  }
}
const folderKey = (id: string) => 'workspace-' + id
const designKey = (id: string) => 'design-' + id
const chatKey = (id: string) => 'chat-' + id
const chatsKey = (id: string) => 'chats-' + id
function saveDisclosure(keys: string[], open: boolean) {
  disclosureVersion++
  for (const key of keys) disclosure.set(key, open)
  store(disclosureKey, JSON.stringify(Object.fromEntries(disclosure)))
}
export function revealSelection() {
  const { w, d, c } = current()
  const key = folderKey(w.id)
  if (c.coding && !disclosure.get(chatsKey(d.id))) {
    saveDisclosure([key, chatsKey(d.id)], true)
    return true
  }
  if (disclosure.get(key) !== false) return false
  saveDisclosure([key], true)
  return true
}

// The editor remounts for every design. Keep the list where it was, and return
// the keyboard to its row unless another panel has taken the focus.
const last = { location: '', scroll: 0, cursor: '', focused: false }

function focusRow(key = last.cursor) {
  const side = document.getElementById('sidebar')
  const row = side?.querySelector<HTMLElement>('[data-row="' + CSS.escape(key) + '"]')
  ;(row ?? side?.querySelector<HTMLElement>('[role=treeitem][tabindex="0"]'))?.focus({
    preventScroll: true,
  })
}
// The focused row may be gone once a deletion or rename has settled.
const keepFocus = () =>
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) focusRow()
  })

type SideProps = {
  systemOpen?: boolean
  libraryOpen?: boolean
  chatOpen: boolean
  showPreview: () => void
  action: (name: string, id?: string) => void
  choose: (space: string, thread?: string) => void
  newWorkspace: (id: string) => void
}
type Item = { kind: 'design' | 'chat'; id: string; folder: string }
const dragType = 'application/x-sorolla-item'

// Reuse locale data when a large Recent list opens or changes order.
let clock: Intl.DateTimeFormat, day: Intl.DateTimeFormat, fullDate: Intl.DateTimeFormat

export function EditedTime({ at }: { at?: number }) {
  if (!at) return null
  const date = new Date(at)
  if (!Number.isFinite(date.getTime())) return null
  const now = new Date()
  const format =
    date.toDateString() === now.toDateString()
      ? (clock ??= new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }))
      : date.getFullYear() === now.getFullYear()
        ? (day ??= new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }))
        : (fullDate ??= new Intl.DateTimeFormat(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }))
  return <time dateTime={date.toISOString()}>{format.format(date)}</time>
}

function RenameField({ name, done }: { name: string; done: (value?: string) => void }) {
  const finished = useRef(false)
  const finish = (value?: string) => {
    if (finished.current) return
    finished.current = true
    done(value)
  }
  return (
    <input
      className="sb-rename"
      aria-label="Name"
      autoFocus
      spellCheck={false}
      dir="auto"
      defaultValue={name}
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') finish(e.currentTarget.value)
        if (e.key === 'Escape') finish()
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  )
}

function ItemDialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    // Opening a modal focuses its first control, which is Close.
    ref.current?.querySelector('input')?.focus()
  }, [])
  return (
    <dialog
      ref={ref}
      className="move-chat modal"
      aria-label={title}
      onClose={close}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect()
        if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) close()
      }}
    >
      <header>
        <h2>{title}</h2>
        <Btn title="Close" onClick={close}>
          <X size={16} />
        </Btn>
      </header>
      {children}
    </dialog>
  )
}

function MoveDialog({
  item,
  name,
  close,
  move,
}: {
  item: Item
  name: string
  close: () => void
  move: (id: string) => void
}) {
  const db = useEditorDB()
  const [query, search] = useState('')
  const destinations = db.projects.flatMap((project) =>
    project.workspaces
      .filter((space) => space.id !== item.folder)
      .map((space) => ({ space, project, label: project.name + ' / ' + space.name })),
  )
  const list = destinations.filter((d) => d.label.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <ItemDialog title="Move to folder" close={close}>
      <p>
        {item.kind === 'chat'
          ? 'Move “' +
            name +
            '” with its history. Designs and comments stay here. Previous suggestions become read-only.'
          : 'Move “' + name + '” with its chats, images, media and version history.'}
      </p>
      {destinations.length > 0 && (
        <input
          autoFocus
          aria-label="Find folder"
          className="full"
          placeholder="Find folder"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && list.length && !e.nativeEvent.isComposing) {
              e.preventDefault()
              move(list[0].space.id)
            }
          }}
        />
      )}
      <div className="results">
        {list.map(({ space, project, label }) => (
          <Btn title={label} key={space.id} onClick={() => move(space.id)}>
            <FolderOpen size={18} />
            <span>
              {space.name}
              <small title={project.path || undefined}>{projectLocation(project)}</small>
            </span>
            <ChevronRight size={14} />
          </Btn>
        ))}
        {!list.length && (
          <p>{destinations.length ? 'No matching folders' : 'Create another folder first.'}</p>
        )}
      </div>
    </ItemDialog>
  )
}

type RowProps = {
  id: string
  level?: number
  label: string
  description?: string
  tip?: string
  className?: string
  icon?: ReactNode
  name?: ReactNode
  /** Quiet detail on the trailing edge. */
  trailing?: ReactNode
  expanded?: boolean
  items?: () => MenuItem[]
  open: () => void
  expand?: (open: boolean) => void
  renameTo?: (name: string) => void
  remove?: () => void
  drag?: Item
  data?: Record<`data-${string}`, string>
}

// Keep exiting rows inert until their height reaches zero. Reversing an
// unfinished animation starts at the currently painted height.
function Branch({ open, label, children }: { open: boolean; label: string; children: () => ReactNode }) {
  const node = useRef<HTMLDivElement>(null)
  const [mounted, keep] = useState(open)
  const previous = useRef(open)
  const animation = useRef<Animation | undefined>(undefined)
  useLayoutEffect(() => {
    const el = node.current
    if (!el || previous.current === open) return
    previous.current = open
    // Avoid animating thousands of pixels of layout for long folders.
    const height = el.scrollHeight
    if (height > window.innerHeight || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      animation.current?.cancel()
      animation.current = undefined
      keep(open)
      return
    }
    const from = animation.current ? el.getBoundingClientRect().height : open ? 0 : height
    const opacity = animation.current ? getComputedStyle(el).opacity : open ? '0' : '1'
    animation.current?.cancel()
    keep(true)
    const effect = el.animate(
      [
        { height: from + 'px', opacity, overflow: 'clip' },
        { height: (open ? height : 0) + 'px', opacity: open ? 1 : 0, overflow: 'clip' },
      ],
      { duration: open ? 165 : 125, easing: 'cubic-bezier(.24,.68,.26,1)', fill: 'forwards' },
    )
    animation.current = effect
    effect.onfinish = () => {
      if (animation.current !== effect) return
      animation.current = undefined
      if (open) effect.cancel()
      else keep(false)
    }
  }, [open])
  return open || mounted ? (
    <div ref={node} role="group" aria-label={label} inert={!open}>
      {children()}
    </div>
  ) : null
}

// The editor recreates callbacks for selection and pointer updates. Forward
// events to the latest committed handlers without rebuilding the entire tree.
export function Sidebar(props: SideProps) {
  const handlers = useRef(props)
  useLayoutEffect(() => {
    handlers.current = props
  })
  const actions = useMemo(
    () => ({
      action: (...args: Parameters<SideProps['action']>) => handlers.current.action(...args),
      choose: (...args: Parameters<SideProps['choose']>) => handlers.current.choose(...args),
      newWorkspace: (id: string) => handlers.current.newWorkspace(id),
      showPreview: () => handlers.current.showPreview(),
    }),
    [],
  )
  return <SidebarTree {...props} {...actions} disclosureVersion={disclosureVersion} />
}

// Immer preserves workspace identity when another folder is edited.
const contents = new WeakMap<Workspace, ReturnType<typeof folderContents>>()
function indexedFolder(space: Workspace) {
  let index = contents.get(space)
  if (!index) {
    index = folderContents(space)
    contents.set(space, index)
  }
  return index
}

function tabIndex(row: HTMLElement, value: number) {
  if (row.tabIndex !== value) row.tabIndex = value
  for (const button of row.querySelectorAll<HTMLElement>('.sb-more,.sb-chat-toggle'))
    if (button.tabIndex !== value) button.tabIndex = value
}

// Only pass the state of this row to memoized designs and conversations.
// Selection, inline renaming and menu state change independently in a large tree.
type RowState = {
  active: boolean
  editing: boolean
  menuOpen: boolean
  actions: Pick<SideProps, 'choose' | 'showPreview'> & {
    canMove: boolean
    recent: boolean
    showMenu: (menu: MenuRequest) => void
    setRenaming: (key: string) => void
    showMove: (item: Item) => void
    drag: (item: Item) => void
    reset: () => void
    moveStop: (row: HTMLElement) => void
    setOpen: (keys: string[], value: boolean) => void
  }
}
function newDesignChat(folder: string, design: string, choose: SideProps['choose']) {
  let next = ''
  update((s) => {
    s.current = folder
    const { w } = current(s)
    w.active = design
    if (w.hidden) w.hidden = w.hidden.filter((id) => id !== design)
    next = startChat(w).id
  })
  choose(folder, next)
}

function renderRow(
  { editing, active, menuOpen, actions: { setRenaming, showMenu, drag, reset, moveStop } }: RowState,
  {
    id,
    level = 1,
    label,
    description,
    tip = label,
    className = '',
    icon,
    name = <span className="sb-name">{label}</span>,
    trailing,
    expanded,
    items,
    open,
    expand,
    renameTo,
    remove,
    drag: item,
    data,
  }: RowProps,
) {
  const popup = (at: DOMRect) => items && showMenu({ key: id, label, items: items(), at })
  return (
    <div
      key={id}
      role="treeitem"
      aria-level={level}
      aria-label={label}
      aria-description={description}
      aria-keyshortcuts={items ? 'Shift+F10' : undefined}
      aria-expanded={expanded}
      aria-selected={active}
      aria-current={active ? 'page' : undefined}
      title={editing ? undefined : tip}
      tabIndex={-1}
      className={'sb-row ' + className}
      data-row={id}
      data-highlight={active ? '' : undefined}
      data-menu={menuOpen ? '' : undefined}
      {...data}
      draggable={!!item && !editing}
      onDragStart={(e) => {
        if (!item) return
        e.dataTransfer.setData(dragType, item.id)
        e.dataTransfer.effectAllowed = 'move'
        drag(item)
      }}
      onDragEnd={reset}
      onFocus={(event) => {
        last.cursor = id
        moveStop(event.currentTarget)
      }}
      onClick={open}
      onDoubleClick={(e) => {
        if (renameTo && !(e.target as Element).closest('button')) setRenaming(id)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        if (!editing) popup(new DOMRect(e.clientX, e.clientY - 4, 0, 4))
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') open()
        else if (e.key === 'ArrowRight' && expanded === false) expand?.(true)
        else if (e.key === 'ArrowLeft' && expanded) expand?.(false)
        else if (e.key === 'F2' && renameTo) setRenaming(id)
        else if (e.key === 'Backspace' && e.metaKey && remove) {
          remove()
          keepFocus()
        } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))
          popup(e.currentTarget.getBoundingClientRect())
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {icon}
      {editing && renameTo ? (
        <RenameField
          name={label}
          done={(value) => {
            if (value !== undefined && value.trim() !== label) renameTo(value)
            setRenaming('')
            keepFocus()
          }}
        />
      ) : (
        <>
          {name}
          {trailing}
          {items && item?.kind !== 'design' && (
            <Btn
              title="More"
              className="sb-more"
              aria-label={'More for ' + label}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation()
                popup(e.currentTarget.getBoundingClientRect())
              }}
            >
              <Ellipsis aria-hidden="true" />
            </Btn>
          )}
        </>
      )}
    </div>
  )
}

const ChatRow = memo(function ChatRow({
  folder,
  unfiled,
  chat,
  level,
  busy,
  queue,
  ...state
}: RowState & {
  folder: string
  unfiled?: boolean
  chat: Chat
  level: number
  busy: boolean
  queue: string
}) {
  const { setRenaming, canMove, recent, showMove, choose } = state.actions
  const pending = busy || !!queue
  const conversation = unfiled && chat.creating === 'auto' && !chat.messages.some((m) => m.creation)
  const kind = conversation ? undefined : chat.creating
  const label = chat.name === 'New chat' ? (kind ? 'Untitled draft' : 'New chat') : chat.name
  const Icon = kind && (kind === 'auto' ? kindIcon(kind) : navigationIcons[kind])
  const from: Item = { kind: 'chat', id: chat.id, folder }
  const remove = () => deleteChat(folder, chat.id)
  return renderRow(state, {
    id: chatKey(chat.id),
    level,
    label,
    description: busy ? 'Replying' : chat.coding ? 'Coding chat' : kind ? 'Draft' : 'Chat',
    className: kind || conversation ? 'sb-design' : chat.coding ? 'sb-chat sb-coding' : 'sb-chat',
    icon: chat.coding ? (
      <GitBranch aria-label="Coding chat" className="sb-thread" />
    ) : busy ? (
      <LoaderCircle className="spin" />
    ) : Icon ? (
      <Icon className="sb-format" />
    ) : (
      <ChatIcon className="sb-thread" aria-hidden="true" />
    ),
    trailing:
      chat.coding && busy ? (
        <LoaderCircle className="spin" />
      ) : queue ? (
        <small>{queue}</small>
      ) : (
        kind && <small>Draft</small>
      ),
    items: () => [
      { label: 'Rename', Icon: PenLine, run: () => setRenaming(chatKey(chat.id)) },
      {
        label: 'Move to folder…',
        Icon: FolderInput,
        disabled: pending || !!chat.coding || !canMove,
        run: () => showMove(from),
      },
      '-',
      {
        label: kind ? 'Delete draft' : 'Delete chat',
        Icon: Trash2,
        danger: true,
        disabled: pending,
        run: remove,
      },
    ],
    open: () => choose(folder, chat.id),
    renameTo: (name) => rename(folder, 'chat', chat.id, name),
    remove: pending ? undefined : remove,
    drag: pending || chat.coding || recent ? undefined : from,
    data: { 'data-chat': chat.id },
  })
})

const DesignRow = memo(function DesignRow({
  folder,
  design,
  place,
  open,
  busy,
  spinning,
  ...state
}: RowState & {
  folder: string
  design: Design
  place: string
  open?: boolean
  busy: boolean
  spinning: boolean
}) {
  const { setOpen, setRenaming, canMove, recent, showMove, choose, showPreview } = state.actions
  const id = designKey(design.id)
  const Icon = designIcon(design)
  const item: Item = { kind: 'design', id: design.id, folder }
  const remove = () => deleteDesign(folder, design.id)
  const toggle = (value: boolean) => setOpen([chatsKey(design.id)], value)
  return renderRow(state, {
    id,
    level: recent ? 1 : 2,
    label: design.name,
    description: [recent && place, busy && 'Replying'].filter(Boolean).join('. ') || undefined,
    tip: recent ? design.name + '\n' + place : design.name,
    className: 'sb-design',
    icon: spinning ? (
      <LoaderCircle className="spin" />
    ) : (
      <Icon className="sb-format" aria-label={design.kind} />
    ),
    trailing: (
      <>
        {recent && <EditedTime at={design.updatedAt} />}
        {open !== undefined && (
          <Btn
            title={(open ? 'Hide chats for ' : 'Show chats for ') + design.name}
            className="sb-chat-toggle"
            aria-expanded={open}
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation()
              toggle(!open)
            }}
          >
            <ChevronRight className="sb-chevron" aria-hidden="true" />
          </Btn>
        )}
      </>
    ),
    expanded: open,
    items: () => [
      { label: 'Rename', Icon: PenLine, run: () => setRenaming(id) },
      { label: 'New chat', Icon: SquarePen, run: () => newDesignChat(folder, design.id, choose) },
      ...(open !== undefined
        ? [
            {
              label: open ? 'Hide chats' : 'Show chats',
              Icon: MessagesSquare,
              run: () => toggle(!open),
            },
          ]
        : []),
      {
        label: 'Move to folder…',
        Icon: FolderInput,
        disabled: busy || !canMove,
        run: () => showMove(item),
      },
      '-',
      { label: 'Delete', Icon: Trash2, danger: true, disabled: busy, run: remove },
    ],
    open: () => {
      showPreview()
      openDesign(folder, design.id)
    },
    expand: toggle,
    renameTo: (name) => rename(folder, 'design', design.id, name),
    remove,
    drag: busy || recent ? undefined : item,
  })
})

const SidebarTree = memo(function SidebarTree({
  action,
  choose,
  newWorkspace,
  showPreview,
  chatOpen,
  systemOpen,
  libraryOpen,
}: SideProps & { disclosureVersion: number }) {
  const db = useEditorDB()
  const { project, w, c, d } = current(db)
  const [, redraw] = useState(0)
  const [recent, setRecent] = useState(byDate)
  const [menu, showMenu] = useState<MenuRequest>()
  const [renaming, setRenaming] = useState('')
  const [dragging, drag] = useState<Item>()
  const [over, highlight] = useState('')
  const [moving, showMove] = useState<Item>()
  const [removing, confirmRemoval] = useState('')
  const tabStop = useRef<HTMLElement | null>(null)
  const [, refreshRunning] = useState('')
  const offer = useOffer()
  const root = useRef<HTMLElement>(null)
  const scroll = useRef<HTMLDivElement>(null)

  const folders = useMemo(
    () =>
      db.projects.flatMap((p) =>
        p.workspaces.map((space) => ({
          project: p,
          space,
          label: folderLabel(p, space, db.projects),
          ...indexedFolder(space),
        })),
      ),
    [db.projects],
  )
  const here = folders.find((f) => f.space === w)!
  const empty = folders.every((f) => !f.designs.length && !f.drafts.length)
  const isOpen = (id: string) => disclosure.get(folderKey(id)) ?? true
  // Follow the conversation even when its preview is showing a different artifact.
  // An explicit fold wins over automatic expansion.
  const owner =
    chatOpen && !c.creating
      ? here.designs.find((design) => here.chats.get(design.id)?.includes(c))
      : undefined
  const threadsOpen = (id: string) => disclosure.get(chatsKey(id)) ?? owner?.id === id
  const other = 'loose-' + w.id
  const selected = systemOpen
    ? !recent
      ? 'system-' + w.id
      : folderKey(w.id)
    : c.creating
      ? chatKey(c.id)
      : owner
        ? threadsOpen(owner.id)
          ? chatKey(c.id)
          : designKey(owner.id)
        : chatOpen && !recent && here.loose.includes(c)
          ? disclosure.get(other)
            ? chatKey(c.id)
            : other
          : here.designs.includes(d)
            ? designKey(d.id)
            : 'empty-' + w.id
  const highlighted = recent || isOpen(w.id) ? selected : folderKey(w.id)

  const setOpen = useCallback((keys: string[], value: boolean) => {
    saveDisclosure(keys, value)
    redraw((n) => n + 1)
  }, [])
  function arrange(value: boolean) {
    byDate = value
    store(viewKey, value ? 'recent' : 'folders')
    setRecent(value)
  }

  useLayoutEffect(() => {
    const location = [w.id, d.id, c.id].join('/')
    if (location === last.location) return
    const first = !last.location
    last.location = location
    if ((!first || c.coding) && revealSelection()) redraw((n) => n + 1)
  }, [w.id, c.id, d.id])
  useLayoutEffect(() => {
    // Follow actual navigation only. Folding a section should never jump back
    // to a current item elsewhere in a long list.
    const row = () => scroll.current?.querySelector<HTMLElement>('[data-highlight]')
    scroll.current!.scrollTop = last.scroll
    row()?.scrollIntoView({ block: 'nearest' })
    const frame = requestAnimationFrame(() => row()?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [w.id, d.id, c.id, chatOpen])
  // Roving focus is local to two DOM rows. Do not reconcile the library
  // on every arrow key. Restore the stop after a fold, rename or remount.
  const moveStop = useCallback((next: HTMLElement | null) => {
    if (tabStop.current && tabStop.current !== next) tabIndex(tabStop.current, -1)
    if (next) tabIndex(next, next.querySelector('.sb-rename') ? -1 : 0)
    tabStop.current = next
  }, [])
  useLayoutEffect(() => {
    const tree = scroll.current!
    const cursor = tree.querySelector<HTMLElement>(
      '[data-row="' + CSS.escape(last.cursor) + '"]:not([inert] *)',
    )
    moveStop(
      cursor ??
        tree.querySelector('[data-highlight]') ??
        tree.querySelector('[role=treeitem]:not([inert] *)'),
    )
  })
  useLayoutEffect(() => {
    const side = root.current!
    if (last.focused && document.activeElement === document.body) focusRow()
    last.focused = false
    return () => {
      last.focused = side.matches(':has(:focus-visible)') && !!last.cursor
    }
  }, [])
  useEffect(() => {
    const sync = () => refreshRunning([...running.keys(), ...queueStatus()].join(','))
    sync()
    window.addEventListener('turn', sync)
    return () => window.removeEventListener('turn', sync)
  }, [])
  const reset = useCallback(() => {
    drag(undefined)
    highlight('')
  }, [])
  useEffect(() => {
    if (!dragging) return
    window.addEventListener('dragend', reset)
    window.addEventListener('drop', reset)
    return () => {
      window.removeEventListener('dragend', reset)
      window.removeEventListener('drop', reset)
    }
  }, [dragging, reset])

  function move(item: Item, to: string) {
    reset()
    showMove(undefined)
    if (item.kind === 'design') transferDesign(item.folder, to, item.id)
    else if (moveChat(item.folder, item.id, to)) {
      // Show where it landed, not just a folded design.
      const { designId } = current().w.chats.find((t) => t.id === item.id) ?? {}
      if (designId) saveDisclosure([chatsKey(designId)], true)
      choose(to, item.id)
    }
  }
  function begin(space: Workspace, command = 'new') {
    if (space !== w)
      update((s) => {
        s.current = space.id
      })
    // Another folder mounts a new editor. Let it receive the request.
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('action', { detail: command })))
  }
  const canMove = folders.length > 1
  const actions = useMemo(
    () => ({
      choose,
      showPreview,
      recent,
      canMove,
      setOpen,
      showMenu,
      setRenaming,
      showMove,
      drag,
      reset,
      moveStop,
    }),
    [choose, showPreview, recent, canMove, setOpen, reset, moveStop],
  )
  function rowState(id: string): RowState {
    return {
      active:
        !libraryOpen && highlighted === id && !(empty && folders.length === 1 && id === 'empty-' + w.id),
      editing: renaming === id,
      menuOpen: menu?.key === id,
      actions,
    }
  }
  function row(props: RowProps) {
    return renderRow(rowState(props.id), props)
  }
  function chatRow(space: Workspace, chat: Chat, level: number) {
    const busy =
      running.has(chat.id) || chat.coding?.phase === 'running' || chat.coding?.phase === 'publishing'
    return (
      <ChatRow
        key={chatKey(chat.id)}
        {...rowState(chatKey(chat.id))}
        folder={space.id}
        unfiled={space.unfiled}
        chat={chat}
        level={level}
        busy={busy}
        queue={queueLabel(chat.id)}
      />
    )
  }
  function designRow({ space, project, chats }: (typeof folders)[number], design: Design) {
    const threads = chats.get(design.id) ?? []
    const replying = threads.some((t) => running.has(t.id))
    const busy =
      replying || threads.some((t) => t.coding?.phase === 'running' || t.coding?.phase === 'publishing')
    const open = threads.length ? threadsOpen(design.id) : undefined
    return (
      <div key={design.id} className="sb-group" role="none" data-design={design.id}>
        <DesignRow
          {...rowState(designKey(design.id))}
          folder={space.id}
          design={design}
          place={recent ? projectLocation(project) + ' / ' + space.name : ''}
          open={open}
          busy={busy}
          spinning={busy && (!open || replying)}
        />
        <Branch open={!!open} label={'Chats for ' + design.name}>
          {() => threads.map((thread) => chatRow(space, thread, recent ? 2 : 3))}
        </Branch>
      </div>
    )
  }

  function folder(entry: (typeof folders)[number]) {
    const { space, project: p, label, designs, drafts, loose } = entry
    const id = folderKey(space.id)
    const shared = usesProjectSystem(p, space)
    const system = shared ? p.systemEditor : space.systemEditor
    const open = isOpen(space.id)
    const count = designs.length + drafts.length
    const canDrop = !!dragging && dragging.folder !== space.id
    const removable = canDeleteFolder(db, space.id)
    const last = !!p.path && p.workspaces.length === 1
    const remove = () => {
      if (systemWorking(space.systemEditor) || (last && systemWorking(p.systemEditor))) {
        notice('Finish or stop the design system reply first.')
        return
      }
      if (count || last || space.systemEditor || space.data.brand) confirmRemoval(space.id)
      else deleteFolder(space.id)
    }
    const otherChats = 'loose-' + space.id
    const showOther = disclosure.get(otherChats) ?? false
    const drop = {
      onDragOver: (e: DragEvent) => {
        if (!canDrop || !e.dataTransfer.types.includes(dragType)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        highlight(space.id)
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          highlight((id) => (id === space.id ? '' : id))
      },
      onDrop: (e: DragEvent) => {
        if (!canDrop || e.dataTransfer.getData(dragType) !== dragging!.id) return
        e.preventDefault()
        move(dragging!, space.id)
      },
    }
    return (
      <div
        key={space.id}
        role="none"
        className={'sb-folder' + (canDrop ? ' can-drop' : '') + (over === space.id ? ' drop-here' : '')}
        data-workspace={space.id}
        {...drop}
      >
        {row({
          id,
          label: label.name,
          description: space.unfiled
            ? 'Conversations on this Mac'
            : p.path
              ? 'Project · ' + p.path
              : 'Folder',
          tip: [label.parent ? label.parent + ' / ' + label.name : label.name, p.path]
            .filter(Boolean)
            .join('\n'),
          className: 'sb-heading',
          icon: space.unfiled ? (
            <MessagesSquare aria-hidden="true" />
          ) : open ? (
            <FolderOpen aria-hidden="true" />
          ) : (
            <Folder aria-hidden="true" />
          ),
          name: (
            <span className="sb-name">
              {label.parent && <span className="sb-parent">{label.parent}</span>}
              <span>{label.name}</span>
              <ChevronRight className="sb-chevron" aria-hidden="true" />
            </span>
          ),
          trailing: (
            <>
              {!open && count > 0 && <small>{count}</small>}
              <Btn
                title={space.unfiled ? 'Start a conversation' : 'New design in ' + label.name}
                className="sb-add"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation()
                  begin(space)
                }}
              >
                <Plus aria-hidden="true" />
              </Btn>
            </>
          ),
          expanded: open,
          items: () =>
            space.unfiled
              ? [{ label: 'New design', Icon: Plus, run: () => begin(space) }]
              : [
                  { label: 'New design', Icon: Plus, run: () => begin(space) },
                  {
                    label: 'Open design system',
                    Icon: Library,
                    run: () => begin(space, 'system'),
                  },
                  { label: 'New folder', Icon: FolderPlus, run: () => newWorkspace(p.id) },
                  ...(p.path
                    ? [
                        {
                          label: p.brand ? 'Edit project system' : 'Extract design system',
                          Icon: SearchCode,
                          run: () => begin(space, 'project-system'),
                        },
                      ]
                    : []),
                  '-',
                  { label: 'Rename', Icon: PenLine, run: () => setRenaming(id) },
                  {
                    label: 'Folder settings',
                    Icon: Settings2,
                    run: () => action('folder-settings', space.id),
                  },
                  ...(removable
                    ? ([
                        '-',
                        {
                          label: last ? 'Remove project' : 'Delete folder',
                          Icon: Trash2,
                          danger: true,
                          run: remove,
                        },
                      ] as const)
                    : []),
                ],
          open: () => setOpen([id], !open),
          expand: (value) => setOpen([id], value),
          renameTo: space.unfiled ? undefined : (name) => rename(space.id, 'folder', space.id, name),
          remove: removable ? remove : undefined,
        })}
        <Branch open={open} label={label.name}>
          {() => (
            <>
              {!space.unfiled &&
                row({
                  id: 'system-' + space.id,
                  level: 2,
                  label: 'Design system',
                  tip: 'Design system · ' + label.name,
                  trailing: systemWorking(system) ? (
                    <LoaderCircle aria-label="Replying" className="spin" />
                  ) : system?.draft ? (
                    <small>Draft</small>
                  ) : undefined,
                  className: 'sb-system',
                  icon: <Library aria-hidden />,
                  open: () => begin(space, 'system'),
                })}
              {designs.map((design) => designRow(entry, design))}
              {drafts.map((chat) => chatRow(space, chat, 2))}
              {!count &&
                row({
                  id: 'empty-' + space.id,
                  level: 2,
                  label: space.unfiled ? 'Start a conversation' : 'No designs yet',
                  description: 'Start a design in ' + label.name,
                  tip: 'Start a design in ' + label.name,
                  className: 'sb-design sb-empty',
                  icon: <span className="sb-spacer" />,
                  open: () => begin(space),
                })}
              {loose.length > 0 && (
                <div role="none">
                  {row({
                    id: otherChats,
                    level: 2,
                    label: 'Other chats',
                    tip: 'Chats from deleted designs',
                    className: 'sb-design sb-empty',
                    icon: <ChatIcon />,
                    trailing: <small>{loose.length}</small>,
                    expanded: showOther,
                    open: () => setOpen([otherChats], !showOther),
                    expand: (value) => setOpen([otherChats], value),
                  })}
                  <Branch open={showOther} label="Other chats">
                    {() => loose.map((chat) => chatRow(space, chat, 3))}
                  </Branch>
                </div>
              )}
            </>
          )}
        </Branch>
      </div>
    )
  }

  const dated = useMemo(
    () =>
      recent
        ? folders
            .flatMap((entry) => entry.designs.map((design) => ({ entry, design })))
            .sort((a, b) => (b.design.updatedAt || 0) - (a.design.updatedAt || 0))
        : [],
    [folders, recent],
  )
  function treeKeys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]:not([inert] *)')]
    const index = rows.findIndex((el) => el.contains(document.activeElement))
    if (index < 0) return
    const level = (el: HTMLElement) => Number(el.ariaLevel)
    let next: HTMLElement | undefined
    if (e.key === 'ArrowDown') next = rows[index + 1]
    else if (e.key === 'ArrowUp') next = rows[index - 1]
    else if (e.key === 'Home') next = rows[0]
    else if (e.key === 'End') next = rows.at(-1)
    else if (e.key === 'ArrowLeft')
      next = rows.slice(0, index).findLast((el) => level(el) < level(rows[index]))
    else if (e.key === 'ArrowRight') {
      const child = rows[index + 1]
      if (child && level(child) > level(rows[index])) next = child
    } else if (e.key.length === 1 && e.key.trim() && e.target === rows[index]) {
      const key = e.key.toLocaleLowerCase()
      next = [...rows.slice(index + 1), ...rows.slice(0, index + 1)].find((el) =>
        el.ariaLabel?.toLocaleLowerCase().startsWith(key),
      )
    } else return
    e.preventDefault()
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: 'nearest' })
  }

  const allFolders = folders.map((f) => folderKey(f.space.id))
  const folded = folders.every((f) => !isOpen(f.space.id))
  function listMenu(e: MouseEvent<HTMLButtonElement>) {
    const items: MenuItem[] = [
      { label: 'New folder', Icon: FolderPlus, run: () => newWorkspace(project.id) },
      '-',
      { label: 'New project', Icon: PackagePlus, run: () => action('new-project') },
      { label: 'Open project', Icon: FolderOpen, run: () => action('folder') },
    ]
    if (folders.length > 1 && !recent)
      items.push('-', {
        label: folded ? 'Expand all' : 'Collapse all',
        Icon: folded ? ChevronsUpDown : ChevronsDownUp,
        run: () => setOpen(allFolders, folded),
      })
    showMenu({ key: 'list', label: 'Add', items, at: e.currentTarget.getBoundingClientRect() })
  }
  const movingName =
    moving &&
    (moving.kind === 'design'
      ? folders.flatMap((f) => f.designs).find((x) => x.id === moving.id)
      : folders.flatMap((f) => f.space.chats).find((x) => x.id === moving.id)
    )?.name
  const doomed = folders.find((f) => f.space.id === removing)

  return (
    <aside
      id="sidebar"
      ref={root}
      aria-label="Sidebar"
      className={'sidebar' + (dragging ? ' dragging' : '')}
    >
      <div className="side-heading">
        <Wordmark />
        <Btn
          title="Search"
          aria-keyshortcuts="Meta+K"
          aria-haspopup="dialog"
          onClick={() => action('search')}
        >
          <SearchIcon />
        </Btn>
      </div>
      <div className="side-actions" role="group" aria-label="Quick actions">
        <Btn
          title="New design"
          className="side-new"
          aria-keyshortcuts="Meta+N"
          onClick={() => action('new')}
        >
          <SquarePen />
          <span>New design</span>
          <kbd>⌘N</kbd>
        </Btn>
        <Btn
          title="Design systems"
          aria-current={libraryOpen ? 'page' : undefined}
          onClick={() => action('systems')}
        >
          <Library />
          <span>Design systems</span>
        </Btn>
        <Btn
          title="Import design"
          aria-keyshortcuts="Meta+I"
          aria-haspopup="dialog"
          onClick={() => action('import')}
        >
          <ImportArtwork />
          <span>Import design</span>
          <kbd>⌘I</kbd>
        </Btn>
      </div>
      <div className="side-list-head">
        <div role="group" aria-label="Arrange designs">
          <Btn title="Folders" aria-pressed={!recent} onClick={() => arrange(false)}>
            Folders
          </Btn>
          <Btn title="Recent" aria-pressed={recent} onClick={() => arrange(true)}>
            Recent
          </Btn>
        </div>
        <Btn
          title="Add folder"
          aria-haspopup="menu"
          aria-expanded={menu?.key === 'list'}
          onClick={listMenu}
        >
          <FolderPlus />
        </Btn>
      </div>
      <div
        className="side-scroll"
        ref={scroll}
        onScroll={(e) => {
          last.scroll = e.currentTarget.scrollTop
        }}
      >
        <div
          role="tree"
          aria-label="Designs"
          className={recent ? 'by-date' : undefined}
          onKeyDown={treeKeys}
        >
          {recent ? (
            <>
              {empty && <p className="sb-none">No designs yet</p>}
              {folders.flatMap(({ space, drafts }) => drafts.map((chat) => chatRow(space, chat, 1)))}
              {dated.map(({ entry, design }) => designRow(entry, design))}
            </>
          ) : (
            folders.map(folder)
          )}
        </div>
      </div>
      {offer && (
        <div className="side-undo" role="status">
          <span title={offer.text}>{offer.text}</span>
          <Btn
            title="Undo delete"
            onClick={() => {
              const { undo } = offer
              dismissOffer()
              undo()
            }}
          >
            Undo
          </Btn>
          <Btn title="Dismiss" onClick={dismissOffer}>
            <X />
          </Btn>
        </div>
      )}
      <Resizer sidebar />
      <div className="sidebar-footer">
        <UsageMeter onSettings={() => action('models')} />
        <button
          type="button"
          className="sidebar-settings"
          title="Settings"
          aria-label="Settings"
          aria-haspopup="dialog"
          aria-keyshortcuts="Meta+,"
          onClick={() => action('settings')}
        >
          <SlidersHorizontal size={16} aria-hidden />
        </button>
      </div>
      {menu && (
        <RowMenu
          {...menu}
          close={(refocus) => {
            showMenu(undefined)
            if (!refocus) return
            if (menu.key === 'list')
              root.current?.querySelector<HTMLButtonElement>('.side-list-head > button')?.focus()
            else focusRow(menu.key)
            keepFocus()
          }}
        />
      )}
      {moving && movingName !== undefined && (
        <MoveDialog
          item={moving}
          name={movingName}
          close={() => showMove(undefined)}
          move={(to) => move(moving, to)}
        />
      )}
      {doomed && (
        <ItemDialog
          title={doomed.project.workspaces.length === 1 ? 'Remove project' : 'Delete folder'}
          close={() => confirmRemoval('')}
        >
          <p>
            Delete “{doomed.space.name}” with {doomed.designs.length}{' '}
            {doomed.designs.length === 1 ? 'design' : 'designs'} and their chats?
            {doomed.project.storage === 'file' &&
              doomed.project.workspaces.length === 1 &&
              ' The project’s sorolla.json file stays on disk.'}
          </p>
          <footer>
            <div className="grow" />
            <Btn title="Cancel" onClick={() => confirmRemoval('')}>
              Cancel
            </Btn>
            <Btn
              title="Delete"
              className="primary danger"
              autoFocus
              onClick={() => {
                confirmRemoval('')
                deleteFolder(doomed.space.id)
              }}
            >
              Delete
            </Btn>
          </footer>
        </ItemDialog>
      )}
    </aside>
  )
})
