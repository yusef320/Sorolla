import { AboutPanel, SupportPanel } from './SupportPanel'
import { MediaSettings } from './MediaPanel'
import { McpSettings } from './McpPanel'
import { useAppearance, setAppearance, type Appearance } from './appearance'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  ChevronsUpDown,
  DownloadCloud,
  Info,
  Settings,
  Keyboard,
  Search,
  Frame,
  Layers2,
  SunMoon,
  Plug,
  RotateCcw,
} from 'lucide-react'
import { Btn } from './ui'
import { current, update, useDB } from './store'
import {
  instructionLimit,
  preferenceDefaults,
  setPreferences,
  usePreferences,
  type Preferences as Options,
} from './preferences'
import './preferences.css'

const sections = {
  Models: Layers2,
  General: Settings,
  Appearance: SunMoon,
  Canvas: Frame,
  Connectors: Plug,
  'Keyboard shortcuts': Keyboard,
  'Updates & feedback': DownloadCloud,
  'About Sorolla': Info,
} as const
type Section = keyof typeof sections
const labels = Object.keys(sections) as Section[]

function Switch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (enabled: boolean) => void
}) {
  return (
    <label className="pref-line">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  )
}

function Choice({
  label,
  value,
  onChange,
  children,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <label className="pref-line">
      <span>{label}</span>
      <span className="pref-choice">
        <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
          {children}
        </select>
        <ChevronsUpDown size={13} />
      </span>
    </label>
  )
}

function ProjectStorage() {
  const { project } = current(useDB())
  const { projectFile } = usePreferences()
  return (
    <>
      <h3>Project storage</h3>
      <div className="pref-group">
        {project.path && (
          <Switch
            label="Save a copy in this project"
            hint={
              project.name +
              ' · ' +
              (project.storage === 'file' ? 'Turning this off keeps the last copy.' : 'sorolla.json')
            }
            checked={project.storage === 'file'}
            onChange={(enabled) =>
              update((state) => {
                const selected = state.projects.find((item) => item.id === project.id)
                if (selected?.path) selected.storage = enabled ? 'file' : 'local'
              })
            }
          />
        )}
        <Switch
          label="Save copies in new projects"
          checked={projectFile}
          onChange={(projectFile) => setPreferences({ projectFile })}
        />
      </div>
      <p className="pref-storage-note">
        Git can track designs, comments, styles and embedded assets in sorolla.json. The project copy
        excludes chats and generated media.
      </p>
    </>
  )
}

function General() {
  const p = usePreferences()
  return (
    <>
      <label className="pref-instructions">
        <span>
          Custom instructions
          <small aria-hidden="true">
            {p.customInstructions.length} / {instructionLimit}
          </small>
        </span>
        <textarea
          aria-label="Custom instructions"
          aria-describedby="instruction-scope"
          maxLength={instructionLimit}
          rows={3}
          placeholder="For example, use the workspace palette and keep button labels short."
          value={p.customInstructions}
          onChange={(e) => setPreferences({ customInstructions: e.target.value })}
        />
        <small id="instruction-scope">Sent with chat messages across projects.</small>
      </label>
      <ProjectStorage />
      <h3>Chat &amp; comments</h3>
      <div className="pref-group pref-chat">
        <Choice
          label="Chat history sent to models"
          value={p.includeHistory ? 'recent' : 'latest'}
          onChange={(value) => setPreferences({ includeHistory: value === 'recent' })}
        >
          <option value="recent">Recent messages</option>
          <option value="latest">Latest message only</option>
        </Choice>
        {p.includeHistory && (
          <Switch
            label="Let models search chats in this folder"
            hint="Models can request excerpts from other design and coding chats in the same folder."
            checked={p.relatedChats}
            onChange={(relatedChats) => setPreferences({ relatedChats })}
          />
        )}
        <Choice
          label="Send message with"
          value={p.commandEnter ? 'command' : 'enter'}
          onChange={(value) => setPreferences({ commandEnter: value === 'command' })}
        >
          <option value="enter">Enter</option>
          <option value="command">Command + Enter</option>
        </Choice>
        <Switch
          label="Send comments on Enter"
          checked={p.automaticComments}
          onChange={(automaticComments) => setPreferences({ automaticComments })}
        />
        <Switch
          label="Expand activity"
          checked={p.activity}
          onChange={(activity) => setPreferences({ activity })}
        />
      </div>
    </>
  )
}

function ChatSize({
  field,
  label,
  min,
  max,
}: {
  field: 'chatFont' | 'chatWidth'
  label: string
  min: number
  max: number
}) {
  const value = usePreferences()[field]
  const percent = ((value - min) / (max - min)) * 100
  return (
    <label className="pref-line">
      <span>{label}</span>
      <span className="pref-range">
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          style={{
            backgroundImage: `linear-gradient(to right, var(--p-blue) ${percent}%, var(--p-edge) 0)`,
          }}
          aria-label={label}
          aria-valuetext={value + ' pixels'}
          onChange={(e) => setPreferences({ [field]: e.target.valueAsNumber })}
        />
        <output>{value} px</output>
      </span>
    </label>
  )
}

function AppearanceSettings() {
  const mode = useAppearance()
  const { chatFont, chatWidth } = usePreferences()
  const options: [Appearance, string][] = [
    ['light', 'Light'],
    ['dark', 'Dark'],
    ['system', 'System'],
  ]
  return (
    <>
      <fieldset className="pref-appearance">
        <legend>Theme</legend>
        <div>
          {options.map(([value, name]) => (
            <label key={value}>
              <input
                type="radio"
                name="theme"
                value={value}
                checked={mode === value}
                onChange={() => setAppearance(value)}
              />
              <span className={'pref-theme ' + value} aria-hidden="true">
                {['day', 'night'].map((tone) => (
                  <span key={tone} className={'pref-demo ' + tone}>
                    <b>Aa</b>
                    <i />
                  </span>
                ))}
              </span>
              <span className="pref-theme-label">{name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <h3>Chat panel</h3>
      <div className="pref-group">
        <div
          className="pref-preview"
          aria-label="Chat preview"
          style={{ width: chatWidth, fontSize: chatFont }}
        >
          <span>Make the title larger.</span>I increased the title size and kept the spacing below it.
        </div>
        <ChatSize field="chatFont" label="Chat text size" min={12} max={20} />
        <ChatSize field="chatWidth" label="Chat width" min={300} max={520} />
      </div>
    </>
  )
}

function CanvasSettings() {
  const p = usePreferences()
  return (
    <>
      <div className={'pref-canvas' + (p.grid ? ' with-grid' : '')} aria-hidden="true">
        <div className="pref-sample-frame">
          <div className="pref-sample-art">{p.guides && <span className="pref-sample-guides" />}</div>
          <span className="pref-sample-lines" />
          {p.showPins && <b>1</b>}
        </div>
      </div>
      <h3>Alignment</h3>
      <div className="pref-group">
        <Switch
          label="Smart guides"
          hint="Hold ⌘ while dragging to ignore snapping."
          checked={p.guides}
          onChange={(guides) => setPreferences({ guides })}
        />
        <Choice
          label="Snap to grid"
          value={String(p.snap)}
          onChange={(value) => setPreferences({ snap: Number(value) })}
        >
          {[1, 4, 8, 16].map((size) => (
            <option key={size} value={size}>
              {size} px
            </option>
          ))}
        </Choice>
      </div>
      <h3>Visibility</h3>
      <div className="pref-group">
        <Switch label="Grid" checked={p.grid} onChange={(grid) => setPreferences({ grid })} />
        <Switch
          label="Show comment pins"
          checked={p.showPins}
          onChange={(showPins) => setPreferences({ showPins })}
        />
      </div>
    </>
  )
}

const shortcuts = {
  Workspace: [
    ['Find in Sorolla', '⌘ K'],
    ['New chat', '⇧ ⌘ O'],
    ['New design', '⌘ N'],
    ['Open project', '⌘ O'],
    ['Import design', '⌘ I'],
    ['Save', '⌘ S'],
    ['Export', '⇧ ⌘ E'],
    ['Settings', '⌘ ,'],
  ],
  Models: [
    ['Select favorite model', '⌃ ⌘ 1–9'],
    ['Toggle Fast mode', '⌃ ⌘ E'],
    ['Cycle thinking effort', '⇧ ⌘ /'],
  ],
  Tools: [
    ['Select', 'V'],
    ['Pan', 'H'],
    ['Frame', 'F'],
    ['Text', 'T'],
    ['Canvas note', 'N'],
    ['Shape', 'R'],
    ['Pencil', 'P'],
    ['Comment', 'C'],
  ],
  Editing: [
    ['Undo', '⌘ Z'],
    ['Redo', '⇧ ⌘ Z'],
    ['Select more layers', '⇧ click'],
    ['Copy layers', '⌘ C'],
    ['Paste layers', '⌘ V'],
    ['Duplicate', '⌘ D'],
    ['Delete', '⌫'],
    ['Group', '⌘ G'],
    ['Ungroup', '⇧ ⌘ G'],
    ['Lock or unlock', '⇧ ⌘ L'],
    ['Bring forward', '⌘ ]'],
    ['Bring to front', '⇧ ⌘ ]'],
    ['Send backward', '⌘ ['],
    ['Send to back', '⇧ ⌘ ['],
    ['Move a selection', 'Arrows'],
    ['Move by 10 px', '⇧ Arrows'],
    ['Measure nearby distances', '⌥ Hover'],
    ['Move without snapping', '⌘ Drag'],
  ],
  View: [
    ['Toggle sidebar', '⌘ B'],
    ['Toggle chat', '⌘ J'],
    ['Fit all frames', '⌘ 0'],
    ['Zoom in or out', '+ −'],
    ['Preview', '⌘ Return'],
    ['Exit preview', 'Esc'],
  ],
}

function Shortcuts() {
  const { commandEnter } = usePreferences()
  const chat = [
    ['Send message', commandEnter ? '⌘ Return' : 'Return'],
    ['New line', commandEnter ? 'Return' : '⇧ Return'],
  ]
  const [query, search] = useState('')
  const term = query
    .trim()
    .toLowerCase()
    .replace(/\b(cmd|command)\b/g, '⌘')
    .replace(/\b(ctrl|control)\b/g, '⌃')
    .replace(/\b(alt|option)\b/g, '⌥')
    .replace(/\bshift\b/g, '⇧')
    .replace(/\benter\b/g, 'return')
  // Match shortcuts written as “cmd+shift+z” or “⇧⌘Z” in either modifier order.
  const chord = /[⌘⌃⌥⇧]/.test(term)
  const keys = term
    .replace(/([⌘⌃⌥⇧])/g, ' $1 ')
    .split(/[\s+]+/)
    .filter(Boolean)
  const results = Object.entries({ ...shortcuts, Chat: chat })
    .map(([title, items]) => ({
      title,
      items: items.filter(([action, combo]) => {
        if (!chord) return (title + ' ' + action + ' ' + combo).toLowerCase().includes(term)
        const parts = combo.toLowerCase().split(' ')
        if (keys.some((key) => !/[⌘⌃⌥⇧]/.test(key)) && parts.length !== keys.length) return false
        return keys.every((key) => parts.includes(key) || (/^[1-9]$/.test(key) && parts.includes('1–9')))
      }),
    }))
    .filter((group) => group.items.length)
  return (
    <>
      <label className="pref-filter">
        <Search size={15} />
        <input
          type="search"
          aria-label="Search shortcuts"
          placeholder="Search by action or key combination"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.stopPropagation()
              search('')
            }
          }}
        />
        <kbd>⌘ F</kbd>
      </label>
      <div className="pref-shortcuts">
        {results.map(({ title, items }) => (
          <div key={title}>
            <h3>{title}</h3>
            {items.map(([action, keys]) => (
              <div key={action} className="pref-combo">
                <span>{action}</span>
                <span>
                  {keys.split(' ').map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {!results.length && <p className="pref-no-match">No matching shortcuts</p>}
    </>
  )
}

export function Preferences({
  close,
  models,
  initialSection,
  children,
}: {
  close: () => void
  models: boolean
  initialSection?: Section
  children: ((keys: boolean) => ReactNode) | null
}) {
  const [showKeys, setShowKeys] = useState(false)
  const [section, choose] = useState<Section>(initialSection ?? 'Models')
  const sheet = useRef<HTMLDialogElement>(null)
  const p = usePreferences()
  const resetKeys: (keyof Options)[] =
    section === 'General'
      ? [
          'customInstructions',
          'includeHistory',
          'relatedChats',
          'commandEnter',
          'activity',
          'automaticComments',
          'projectFile',
        ]
      : section === 'Appearance'
        ? ['chatFont', 'chatWidth']
        : section === 'Canvas'
          ? ['snap', 'grid', 'guides', 'showPins']
          : section === 'Models'
            ? ['defaultProvider', 'defaultFavorite']
            : []
  const mode = useAppearance()
  const [undo, remember] = useState<{ section: Section; patch: Partial<Options>; theme?: Appearance }>()
  function reset() {
    remember({
      section,
      theme: section === 'Appearance' ? mode : undefined,
      patch: Object.fromEntries(resetKeys.map((k) => [k, p[k]])),
    })
    if (section === 'Appearance') setAppearance('system')
    setPreferences(Object.fromEntries(resetKeys.map((k) => [k, preferenceDefaults[k]])))
  }
  const dirty =
    (section === 'Appearance' && mode !== 'system') || resetKeys.some((k) => p[k] !== preferenceDefaults[k])
  useLayoutEffect(() => {
    const dialog = sheet.current!
    dialog.showModal()
    dialog.querySelector<HTMLButtonElement>('[aria-current=page]')?.focus({ preventScroll: true })
    return () => dialog.close()
  }, [])
  useEffect(() => {
    if (initialSection) {
      setShowKeys(false)
      choose(initialSection)
    } else if (models) {
      setShowKeys(false)
      choose('Models')
    }
  }, [models, initialSection])
  function onKey(e: KeyboardEvent<HTMLElement>) {
    e.stopPropagation()
    if (section === 'Keyboard shortcuts' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      sheet.current?.querySelector<HTMLInputElement>('.pref-filter input')?.select()
      return
    }
    if (e.key === 'Tab' && sheet.current) {
      const focusable = [
        ...sheet.current.querySelectorAll<HTMLElement>(
          'button:enabled,input:enabled,textarea:enabled,select:enabled,summary,a[href]',
        ),
      ].filter((el) => el.getClientRects().length)
      const first = focusable.at(0),
        last = focusable.at(-1)
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
  }
  return (
    <dialog
      ref={sheet}
      className="veil pref-overlay"
      aria-label="Settings"
      onKeyDown={onKey}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section className="preferences-sheet">
        <nav
          aria-label="Settings sections"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            e.preventDefault()
            const index =
              (labels.indexOf(section) + (e.key === 'ArrowDown' ? 1 : -1) + labels.length) % labels.length
            choose(labels[index])
            e.currentTarget.querySelectorAll('button')[index].focus()
          }}
        >
          <div className="pref-title">
            <strong>Settings</strong>
          </div>
          {labels.map((label) => {
            const Icon = sections[label]
            return (
              <Btn
                title={label}
                key={label}
                aria-current={section === label ? 'page' : undefined}
                onClick={() => choose(label)}
              >
                <Icon size={18} />
                {label}
              </Btn>
            )
          })}
        </nav>
        <div className="pref-pane">
          <header>
            <h2>{section}</h2>
            <span className="grow" />
            {dirty && (
              <Btn title="Restore defaults for this section" onClick={reset}>
                <RotateCcw size={14} />
                {section === 'Models' ? 'Reset default' : 'Restore defaults'}
              </Btn>
            )}
            {!dirty && undo?.section === section && (
              <Btn
                title="Undo reset"
                onClick={() => {
                  if (undo.theme) setAppearance(undo.theme)
                  setPreferences(undo.patch)
                  remember(undefined)
                }}
              >
                <RotateCcw size={14} />
                Undo reset
              </Btn>
            )}
            <Btn title="Done" className="pref-done" onClick={close}>
              Done
            </Btn>
          </header>
          <div className="pref-body" key={section}>
            {section === 'Updates & feedback' ? (
              <SupportPanel />
            ) : section === 'About Sorolla' ? (
              <AboutPanel />
            ) : section === 'General' ? (
              <General />
            ) : section === 'Appearance' ? (
              <AppearanceSettings />
            ) : section === 'Models' ? (
              children?.(showKeys)
            ) : section === 'Canvas' ? (
              <CanvasSettings />
            ) : section === 'Connectors' ? (
              <McpSettings>
                <MediaSettings
                  openModels={(keys) => {
                    setShowKeys(keys)
                    choose('Models')
                  }}
                />
              </McpSettings>
            ) : (
              <Shortcuts />
            )}
          </div>
        </div>
      </section>
    </dialog>
  )
}
