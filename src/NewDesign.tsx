import { usePainting } from './paintings'
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type RefObject } from 'react'
import {
  ArrowUp,
  ChevronDown,
  MessagesSquare,
  FolderPlus,
  PackagePlus,
  SearchCode,
  Folder,
  SquareDashed,
  FolderOpen,
  Check,
  FileArchive,
  FileText,
  LoaderCircle,
  Paperclip,
  Upload,
  X,
} from 'lucide-react'
import { inheritedModel, type Attachment, type Brand } from './model'
import {
  effectiveModel,
  harnessLabel,
  isMetered,
  isApi,
  providerNames,
  suggestedModels,
  type TurnOptions,
  type Provider,
} from './provider-options'
import { accepted, attachmentBusy, readAttachment, pasteCaption } from './attachments'
import { defaultFavorite } from './favorites'
import { useProviderInfo } from './HarnessMark'
import { Mic, useVoice } from './Inputs'
import { usePreferences } from './preferences'
import { DesignModelPicker } from './FavoritePicker'
import { cleanError, current, history, useDB } from './store'
import { Btn, Menu, Modal, icons, isMobile } from './ui'
import { starterDevices } from './templates'
import { infer, recommend, type Format } from './recommend'
import { isPlaceholder } from './start'
import './new-design.css'

export type DesignBrief = Format & {
  /** No format was picked, so the model chooses one from the conversation. */
  auto: boolean
  text: string
  follow: boolean
  provider: Provider
  model: string
  options: TurnOptions
  files: Attachment[]
  /** An existing design in this folder to work from. */
  sourceId?: string
  /** An imported design to open and change with this brief. */
  design?: File
}
export type ProjectDraft = {
  scene?: { painting: ReturnType<typeof usePainting>; greeting: number }
  origin: string
  idea: string
  files: Attachment[]
  design?: File
  picked?: Choice
}
export type Destination =
  { unfiled: true } | { folder: string } | { create: string } | { link: true | 'new' }

type Actions = {
  projectSetup: () => void
  initialDraft?: ProjectDraft
  changeProject: (to: Destination, draft: ProjectDraft) => void
  generate: (brief: DesignBrief, signal: AbortSignal) => Promise<void>
  blank: (format: Format, follow: boolean) => void
  importFile: (file: File) => void
  importDialog: () => void
  models: () => void
  /** Offered while the library is empty. */
  samples?: () => void
}

const isDesign = (name: string) => /\.(?:zip|design|fig|html?)$/i.test(name)
// An unsent prompt survives closing the dialog or visiting another folder.
const unsent = new Map<string, string>()

type Choice = { provider: Provider; model: string; options: TurnOptions }

function Composer({
  projectSetup,
  initialDraft,
  changeProject,
  generate,
  blank,
  importFile,
  importDialog,
  models,
  samples,
  input,
  placeholder,
  busy: working,
}: Actions & {
  input: RefObject<HTMLTextAreaElement | null>
  placeholder: string
  busy: (value: { over: boolean; locked: boolean }) => void
}) {
  const db = useDB()
  const { project, w, c, d } = current(db)
  const brand = w.data.brand
  const { defaultProvider, commandEnter } = usePreferences()
  const { info, pending, error: offline } = useProviderInfo()
  const [idea, setIdea] = useState(() => initialDraft?.idea ?? unsent.get(w.id) ?? '')

  useEffect(() => {
    if (!initialDraft?.idea.trim()) return
    unsent.delete(initialDraft.origin)
    unsent.set(w.id, initialDraft.idea)
  }, [initialDraft, w.id])

  const [follow, setFollow] = useState(!!brand?.follow)
  useEffect(() => setFollow(!!brand?.follow), [brand])
  const [picked, pick] = useState(initialDraft?.picked)
  const [files, setFiles] = useState<Attachment[]>(initialDraft?.files ?? [])
  const [design, setDesign] = useState(initialDraft?.design)
  const [sourceId, setSource] = useState('')
  const [reading, read] = useState(false)
  const [sending, send] = useState(false)
  const pendingRequest = useRef<AbortController>(undefined)
  const [waiting, wait] = useState(false)
  const [problem, setProblem] = useState('')
  const chooser = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => () => pendingRequest.current?.abort(), [])
  function write(text: string) {
    setIdea(text)
    setProblem('')
    if (text.trim()) unsent.set(w.id, text)
    else unsent.delete(w.id)
  }
  const focus = () => requestAnimationFrame(() => input.current?.focus())
  const voice = useVoice('new-design', {
    insert: (text) => {
      write([idea.trimEnd(), text].filter(Boolean).join(' '))
      focus()
    },
    error: setProblem,
  })

  const designs = w.data.designs.filter((item) => !isPlaceholder(item))
  const source = designs.find((item) => item.id === sourceId)

  // The first route that can answer now. Metered ones are only ever chosen.
  const checking = !Object.keys(info).length && (pending || !offline)
  const connected = providerNames.filter(
    (p) => info[p]?.available && suggestedModels(p, info[p].models).length,
  )
  const favorite = defaultFavorite()
  const usual = defaultProvider || (isMetered(c.provider) ? 'Codex' : c.provider)
  const routes: Choice[] = [
    ...(picked ? [picked] : []),
    ...(favorite ? [{ ...favorite, options: favorite.options ?? {} }] : []),
    { provider: usual, model: usual === c.provider ? inheritedModel(c) : '', options: {} },
    ...connected.filter((p) => !isMetered(p)).map((provider) => ({ provider, model: '', options: {} })),
  ]
  const route = routes.find((r) => connected.includes(r.provider)) ?? routes[0]
  const catalog = suggestedModels(route.provider, info[route.provider]?.models)
  const wanted = effectiveModel(route.provider, route.model, info[route.provider]?.models)
  const model = connected.includes(route.provider) && catalog.includes(wanted) ? wanted : ''
  const disconnected = !checking && !connected.length

  const inferred = infer(idea)
  const kind = source && !recommend(idea, true) ? source.kind : inferred.kind
  const device = isMobile(kind)
    ? ((kind === inferred.kind ? inferred.device : undefined) ??
      starterDevices[kind as keyof typeof starterDevices])
    : undefined
  const format: Format = {
    kind,
    ...(device && { device }),
    ...(kind === inferred.kind && inferred.size && { size: inferred.size }),
  }
  const locked = voice.active || sending
  const empty = !idea.trim() && !files.length && !source && !design

  async function submit() {
    if (pendingRequest.current || locked || reading || empty) return
    // The answer is moments away. Send as soon as it arrives.
    if (checking) return wait(true)
    if (disconnected) return models()
    if (!model) return setProblem('Choose a model to continue.')
    const text =
      idea.trim() ||
      (source
        ? 'Make a new design based on “' + source.name + '”.'
        : design
          ? 'Review this design and suggest what to improve.'
          : 'Create a design from the attached files.')
    setProblem('')
    const request = new AbortController()
    pendingRequest.current = request
    send(true)
    try {
      await generate(
        {
          ...format,
          auto: true,
          text,
          follow: !!brand && follow,
          provider: route.provider,
          model,
          options: route.options,
          files,
          sourceId: source?.id,
          design,
        },
        request.signal,
      )
      if (unsent.get(w.id) === idea) unsent.delete(w.id)
    } catch (error) {
      if (!request.signal.aborted) setProblem(cleanError(error))
    } finally {
      pendingRequest.current = undefined
      if (!request.signal.aborted) send(false)
    }
  }
  useEffect(() => {
    if (!waiting || checking) return
    wait(false)
    submit()
  }, [waiting, checking])

  async function add(list: File[], caption = idea) {
    if (!list.length || locked) return
    if (reading) return setProblem(attachmentBusy)
    setProblem('')
    const found = list.find((file) => isDesign(file.name))
    if (found) {
      if (list.length > 1 || design) return setProblem('Import one design at a time.')
      // On its own a design just opens. With a prompt, it is what to work on.
      if (!caption.trim() && !files.length && !source) return importFile(found)
      setDesign(found)
      return focus()
    }
    if (files.length + list.length > 4) return setProblem('Attach up to four files.')
    read(true)
    try {
      const added: Attachment[] = []
      for (const file of list) added.push(await readAttachment(file))
      const next = [...files, ...added]
      if (next.reduce((n, f) => n + (f.kind === 'text' ? f.text.length : 0), 0) > 80000)
        throw Error('Keep attachments under 80,000 characters in total.')
      setFiles(next)
      focus()
    } catch (error) {
      setProblem(cleanError(error))
    } finally {
      read(false)
    }
  }
  function paste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const items = [...e.clipboardData.files]
    const text = e.clipboardData.getData('text/plain')
    if (items.length) {
      e.preventDefault()
      if (reading) return setProblem(attachmentBusy)
      pasteCaption(e.currentTarget, text, write)
      void add(items, e.currentTarget.value)
    } else if (/^\s*(?:<!doctype html|<html[\s>])/i.test(text)) {
      e.preventDefault()
      void add([new File([text], 'Pasted design.html', { type: 'text/html' })])
    }
  }
  // The whole surface accepts files, not only the text field.
  const target = useRef<HTMLDivElement>(null)
  const dropFiles = useRef(add)
  dropFiles.current = add
  useEffect(() => {
    const surface = target.current!.closest<HTMLElement>('.nd-surface')!
    const carries = (e: globalThis.DragEvent) =>
      !target.current?.closest('[hidden]') && !!e.dataTransfer?.types.includes('Files')
    const over = (e: globalThis.DragEvent) => {
      if (!carries(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = locked ? 'none' : 'copy'
      working({ over: !locked, locked })
    }
    const leave = (e: globalThis.DragEvent) => {
      if (!surface.contains(e.relatedTarget as Node | null)) working({ over: false, locked })
    }
    const drop = (e: globalThis.DragEvent) => {
      working({ over: false, locked })
      if (!carries(e)) return
      e.preventDefault()
      void dropFiles.current([...e.dataTransfer!.files])
    }
    surface.addEventListener('dragover', over)
    surface.addEventListener('dragleave', leave)
    surface.addEventListener('drop', drop)
    working({ over: false, locked })
    return () => {
      surface.removeEventListener('dragover', over)
      surface.removeEventListener('dragleave', leave)
      surface.removeEventListener('drop', drop)
    }
  }, [locked])

  return (
    <>
      <div className="nd-composer" ref={target}>
        {voice.panel}
        <div hidden={voice.active}>
          {(files.length > 0 || source || design) && (
            <div className="nd-files">
              {design && (
                <Btn
                  title={'Remove · ' + design.name}
                  disabled={sending}
                  onClick={() => setDesign(undefined)}
                >
                  <FileArchive />
                  <span>{design.name}</span>
                  <X />
                </Btn>
              )}
              {source && (
                <Btn title={'Remove · ' + source.name} disabled={sending} onClick={() => setSource('')}>
                  {(() => {
                    const Reference = icons[source.kind]
                    return <Reference />
                  })()}
                  <span>{source.name}</span>
                  <X />
                </Btn>
              )}
              {files.map((file) => (
                <Btn
                  key={file.id}
                  title={'Remove · ' + file.name}
                  disabled={sending || reading}
                  onClick={() => setFiles(files.filter((f) => f !== file))}
                >
                  {file.kind === 'image' ? <img src={file.data} alt="" /> : <FileText />}
                  <span>{file.name}</span>
                  <X />
                </Btn>
              ))}
            </div>
          )}
          <textarea
            ref={input}
            autoFocus
            aria-label="Design idea"
            placeholder={design ? 'What should change in this design?' : placeholder}
            value={idea}
            readOnly={sending}
            onChange={(e) => write(e.target.value)}
            onPaste={paste}
            onKeyDown={(e) => {
              // Undo can bring an empty folder back. Redo returns the design.
              if (e.metaKey && e.shiftKey && e.key.toLowerCase() === 'z' && !idea && isPlaceholder(d)) {
                e.preventDefault()
                history(true)
              }
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              if (commandEnter && !e.metaKey) return
              e.preventDefault()
              submit()
            }}
          />
          <div className="nd-row">
            {designs.length ? (
              <Menu title="Attach" trigger={reading ? <LoaderCircle className="cp-spin" /> : <Paperclip />}>
                {(close) => (
                  <>
                    <Btn
                      title="Add files or a design"
                      onClick={() => {
                        close()
                        chooser.current?.click()
                      }}
                    >
                      <Upload />
                      Add files or a design
                    </Btn>
                    <span className="menu-head">Work from a design in this folder</span>
                    {designs.map((item) => {
                      const Reference = icons[item.kind]
                      return (
                        <Btn
                          key={item.id}
                          title={'Work from · ' + item.name}
                          aria-pressed={item.id === sourceId}
                          onClick={() => {
                            setSource(item.id === sourceId ? '' : item.id)
                            close()
                            focus()
                          }}
                        >
                          <Reference />
                          <span>{item.name}</span>
                          {item.id === sourceId && <Check />}
                        </Btn>
                      )
                    })}
                  </>
                )}
              </Menu>
            ) : (
              <Btn title="Attach" disabled={locked || reading} onClick={() => chooser.current?.click()}>
                {reading ? <LoaderCircle className="cp-spin" /> : <Paperclip />}
              </Btn>
            )}
            <input
              ref={chooser}
              type="file"
              hidden
              multiple
              accept={accepted + ',.zip,.design,.fig'}
              aria-label="Choose files"
              onChange={(e) => {
                const list = [...(e.target.files ?? [])]
                e.target.value = ''
                void add(list)
              }}
            />
            <div className="nd-project" inert={locked || reading || waiting}>
              <Menu
                title="Choose a folder"
                up
                trigger={
                  <>
                    {w.unfiled ? <MessagesSquare /> : <Folder />}
                    <span>
                      {project.path ? project.name + (w.name === 'Main' ? '' : ' / ' + w.name) : w.name}
                    </span>
                    <ChevronDown />
                  </>
                }
              >
                {(close) => {
                  const select = (to: Destination) => {
                    close()
                    if (('folder' in to && to.folder === w.id) || ('unfiled' in to && w.unfiled))
                      return focus()
                    changeProject(to, { origin: w.id, idea, files, design, picked })
                  }
                  return (
                    <>
                      <Btn
                        title="No project"
                        aria-pressed={!!w.unfiled}
                        onClick={() => select({ unfiled: true })}
                      >
                        <MessagesSquare />
                        <span>
                          No project<small>Keep this conversation on this Mac</small>
                        </span>
                        {w.unfiled && <Check />}
                      </Btn>
                      <span className="menu-head">Choose a folder</span>
                      <div className="nd-destinations">
                        {db.projects.map((p) =>
                          p.workspaces
                            .filter((space) => !space.unfiled)
                            .map((space) => {
                              const name = p.path ? p.name + ' / ' + space.name : space.name
                              return (
                                <Btn
                                  key={space.id}
                                  title={p.path ? p.path + ' / ' + space.name : name}
                                  aria-label={name}
                                  aria-pressed={space.id === w.id}
                                  onClick={() => select({ folder: space.id })}
                                >
                                  <Folder />
                                  <span>{name}</span>
                                  {space.id === w.id && <Check />}
                                </Btn>
                              )
                            }),
                        )}
                      </div>
                      {source && <small>Changing folders removes the design reference.</small>}
                      <FolderForm
                        parent={project.path ? project.name : 'Sorolla'}
                        create={(create) => select({ create })}
                      />
                      <span className="menu-head nd-on-mac">Projects on this Mac</span>
                      <Btn title="New project" onClick={() => select({ link: 'new' })}>
                        <PackagePlus />
                        New project…
                      </Btn>
                      <Btn title="Open project" onClick={() => select({ link: true })}>
                        <FolderOpen />
                        Open project…
                      </Btn>
                    </>
                  )
                }}
              </Menu>
            </div>
            {project.path && !project.brand && !brand && !design && (
              <Btn
                className="nd-system"
                title="Extract design system from project code"
                disabled={locked || reading || waiting}
                onClick={projectSetup}
              >
                <SearchCode />
                <span>Extract design system</span>
              </Btn>
            )}
            {brand && !design && (
              <Btn
                title={'Use ' + brand.name + ' styles'}
                className="nd-system"
                aria-pressed={follow}
                onClick={() => setFollow(!follow)}
              >
                <Swatches brand={brand} />
                <span>{brand.name}</span>
              </Btn>
            )}
            <div className="grow" />
            {disconnected ? (
              <Btn title="Connect a model" className="primary" onClick={models}>
                Connect a model
              </Btn>
            ) : (
              <>
                {checking ? (
                  <span className="nd-checking" role="status">
                    Checking models…
                  </span>
                ) : (
                  <DesignModelPicker
                    provider={route.provider}
                    model={model}
                    options={route.options}
                    info={info}
                    disabled={sending}
                    settings={models}
                    onChange={(provider, next, options) => {
                      pick({ provider, model: next, options })
                      setProblem('')
                    }}
                  />
                )}
                <Mic
                  disabled={locked}
                  start={() => {
                    setProblem('')
                    void voice.start()
                  }}
                />
                <Btn
                  title="Generate design"
                  className="nd-send"
                  disabled={empty || locked || reading || waiting}
                  onClick={submit}
                >
                  {sending || waiting ? <LoaderCircle className="cp-spin" /> : <ArrowUp />}
                </Btn>
              </>
            )}
          </div>
        </div>
      </div>
      {problem ? (
        <p className="nd-note" role="alert">
          {problem}
        </p>
      ) : disconnected ? (
        <p className="nd-note">
          Prompts need Claude, Codex or another model. A blank canvas and imports work without one.
        </p>
      ) : model && isMetered(route.provider) ? (
        <p className="nd-note">
          {isApi(route.provider)
            ? 'Your API provider may charge for this request.'
            : harnessLabel(route.provider) + ' may bill for usage.'}
        </p>
      ) : null}
      <div className="nd-links">
        <Btn
          title="Blank canvas"
          disabled={locked}
          onClick={() => blank({ kind: 'free' }, !!brand && follow)}
        >
          <SquareDashed size={15} />
          Blank canvas
        </Btn>
        <Btn title="Import design" disabled={locked} onClick={importDialog}>
          <FolderOpen size={15} />
          Import a design
        </Btn>
        {samples && (
          <Btn title="Add sample designs" disabled={locked} onClick={samples}>
            <PackagePlus size={15} /> Add samples
          </Btn>
        )}
      </div>
    </>
  )
}

function FolderForm({ parent, create }: { parent: string; create: (name: string) => void }) {
  const [name, rename] = useState<string>()
  if (name === undefined)
    return (
      <Btn title="New folder" onClick={() => rename('')}>
        <FolderPlus />
        <span>New folder in {parent}</span>
      </Btn>
    )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) create(name.trim())
      }}
    >
      <input
        autoFocus
        aria-label="Folder name"
        placeholder="Folder name"
        maxLength={64}
        value={name}
        onChange={(e) => rename(e.target.value)}
      />
      <button type="submit" className="primary" disabled={!name.trim()}>
        Create
      </button>
    </form>
  )
}

function Swatches({ brand }: { brand: Pick<Brand, 'background' | 'foreground' | 'accent'> }) {
  return (
    <span className="nd-swatches" aria-hidden="true">
      {[brand.background, brand.foreground, brand.accent].map((color, i) => (
        <i key={i} style={{ backgroundColor: color }} />
      ))}
    </span>
  )
}
const Drop = () => (
  <div className="nd-drop">
    <FileArchive />
    Drop images, files or a design
  </div>
)

const greetings = [
  ['Let’s design something', 'beautiful.'],
  ['What’s on your', 'mind?'],
  ['Let’s start with a', 'sketch.'],
  ['What shall we', 'create?'],
  ['Let’s bring your idea to', 'life.'],
]
let nextGreeting = 0

export function NewDesign({
  close,
  importPanel,
  ...actions
}: Actions & { close: () => void; importPanel?: React.ReactNode }) {
  const input = useRef<HTMLTextAreaElement>(null)
  const [state, setState] = useState({ over: false, locked: false })
  const [scene] = useState(actions.initialDraft?.scene)
  const painting = usePainting(scene?.painting)
  const [greeting] = useState(scene?.greeting ?? nextGreeting)
  const [lead, accent] = greetings[greeting]
  useEffect(() => {
    if (importPanel) return
    nextGreeting = (greeting + 1) % greetings.length
    input.current?.focus()
    input.current?.setSelectionRange(input.current.value.length, input.current.value.length)
  }, [greeting, !!importPanel])
  return (
    <dialog
      className="nd-root nd-surface"
      data-painting={painting}
      data-resumed={scene ? true : undefined}
      aria-label={importPanel ? 'Import design' : 'New design'}
      open
      onCancel={(e) => {
        // A cancelled file chooser also bubbles here. Only Escape closes this.
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="nd-top" aria-hidden="true" />
      <div className="nd-inner" hidden={!!importPanel}>
        <h2>
          {lead} <em>{accent}</em>
        </h2>
        <Composer
          {...actions}
          input={input}
          busy={setState}
          changeProject={(to, draft) =>
            actions.changeProject(to, { ...draft, scene: { painting, greeting } })
          }
          placeholder="Share an idea or attach a reference…"
        />
      </div>
      {importPanel || (state.over && <Drop />)}
    </dialog>
  )
}

export function StartScreen(actions: Actions) {
  const painting = usePainting()
  const input = useRef<HTMLTextAreaElement>(null)
  const [state, setState] = useState({ over: false, locked: false })
  return (
    <main className="start nd-root nd-surface" data-painting={painting}>
      <div className="nd-top" aria-hidden="true" />
      <div className="nd-inner">
        <h1>
          What do you want to <em>make?</em>
        </h1>
        <Composer
          {...actions}
          input={input}
          busy={setState}
          placeholder="Share an idea or attach a reference…"
        />
      </div>
      {state.over && <Drop />}
    </main>
  )
}

/** A folder needs a name. What goes in it starts from the same start screen. */
export function NewFolder({
  projectBrand,
  project,
  systems,
  initialSystem,
  close,
  create,
}: {
  project: string
  projectBrand?: Brand
  systems: { id: string; brand: Brand }[]
  initialSystem: string
  close: () => void
  create: (name: string, system: string) => void
}) {
  const [name, rename] = useState('')
  const [system, setSystem] = useState(
    systems.some((s) => s.id === initialSystem) || initialSystem === 'new' || initialSystem === 'project'
      ? initialSystem
      : '',
  )
  return (
    <Modal title={'New folder in ' + project} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          create(name.trim() || 'Untitled folder', system)
        }}
      >
        <input
          autoFocus
          className="full"
          aria-label="Name"
          placeholder="Folder name"
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <label className="nd-picker-row">
          Design system
          <select aria-label="Design system" value={system} onChange={(e) => setSystem(e.target.value)}>
            {projectBrand && <option value="project">{projectBrand.name} · Project default</option>}
            <option value="">No design system</option>
            {systems.map(({ id, brand }) => (
              <option key={id} value={id}>
                {brand.name}
              </option>
            ))}
            <option value="new">Create design system…</option>
          </select>
        </label>
        <footer>
          <Btn title="Cancel" onClick={close}>
            Cancel
          </Btn>
          <button className="primary" type="submit">
            Create folder
          </button>
        </footer>
      </form>
    </Modal>
  )
}
