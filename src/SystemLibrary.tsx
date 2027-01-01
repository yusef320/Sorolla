import { Swatches } from './studio-icons'
import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { LibraryPage } from './LibraryPage'
import { Btn, Menu, Modal } from './ui'
import { useDB, update, notice, cleanError } from './store'
import { uid } from './html'
import { exportSystem, System } from './System'
import { SwatchCard, SystemPreview } from './SystemPreview'
import { SystemCover } from './SystemCover'
import { starters } from './system-presets'
import { assetGroups, compiledTokens, components, filesOf } from './system-files'
import { importSystemFile, importSystemFolder } from './system-pack'
import { collectSystem, type Brand, type State } from './model'
import {
  Plus,
  Pencil,
  Upload,
  Copy,
  FolderPlus,
  FolderInput,
  Trash2,
  FolderSearch,
  Search,
  Ellipsis,
  ArrowDownToLine,
} from 'lucide-react'
import './system-library.css'

const folders = (state: State) =>
  state.projects.flatMap((p) => p.workspaces.map((w) => ({ w, project: p.name })))
const folder = (s: State, id: string) => folders(s).find((x) => x.w.id === id)!.w
function Sample({ brand: b }: { brand: Brand }) {
  return (
    <span className="sl-sample">
      <span
        className="sl-face"
        style={{ background: b.background, color: b.foreground, fontFamily: b.heading }}
      >
        Aa
      </span>
      <span>
        <strong>{b.name}</strong>
        <span className="sl-palette">
          {[b.background, b.foreground, b.accent].map((color, i) => (
            <i key={i} style={{ background: color }} />
          ))}
          {b.heading}
          {b.heading !== b.font ? ' · ' + b.font : ''}
        </span>
      </span>
    </span>
  )
}
function Folders({
  value,
  change,
  exclude,
}: {
  value: string
  change: (id: string) => void
  exclude?: string
}) {
  const db = useDB()
  return (
    <select aria-label="Folder" value={value} onChange={(e) => change(e.target.value)}>
      {db.projects.map((p) => (
        <optgroup key={p.id} label={p.name}>
          {p.workspaces.map(
            (w) =>
              w.id !== exclude && (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ),
          )}
        </optgroup>
      ))}
    </select>
  )
}
function Transfer({
  brand,
  source,
  mode,
  back,
  close,
}: {
  brand: Brand
  source?: string
  mode: 'Move' | 'Copy' | 'Use'
  back: () => void
  close: () => void
}) {
  const db = useDB()
  const [dest, choose] = useState(
    source ? (folders(db).find((x) => x.w.id !== source)?.w.id ?? '') : db.current,
  )
  const previous = folder(db, dest)?.data.brand
  const title = mode === 'Use' ? 'Use in folder' : mode + ' to folder'
  return (
    <Modal title={title} close={close}>
      <div className="sl-body">
        <Sample brand={brand} />
        <label>
          Folder
          <Folders value={dest} change={choose} exclude={source} />
        </label>
        {previous && <p>The previous system, {previous.name}, will stay in Design systems.</p>}
        {mode === 'Move' && source && (
          <p>{folder(db, source).name} will have no design system. Existing designs stay as they are.</p>
        )}
        <footer>
          <Btn title="Back" onClick={back}>
            Back
          </Btn>
          <Btn
            title={mode + ' system'}
            className="primary"
            disabled={!dest || dest === source}
            onClick={() => {
              update((s) => {
                const target = folder(s, dest)
                if (target.data.brand) collectSystem(s, target.data.brand)
                collectSystem(s, brand)
                target.projectSystem = false
                target.data.brand = { ...brand, follow: true }
                if (source && mode === 'Move') {
                  folder(s, source).projectSystem = false
                  delete folder(s, source).data.brand
                }
              })
              close()
              notice('Using ' + brand.name + ' in ' + folder(db, dest).name)
            }}
          >
            {mode} system
          </Btn>
        </footer>
      </div>
    </Modal>
  )
}
export function FolderSettings({ id, close }: { id: string; close: () => void }) {
  const db = useDB(),
    w = folder(db, id),
    systems = db.systems ?? []
  const [name, rename] = useState(w.name)
  const project = db.projects.find((p) => p.workspaces.some((space) => space.id === id))!
  const [choice, choose] = useState(
    w.projectSystem && project.brand ? 'project' : w.data.brand ? 'current' : '',
  )
  const [mode, setMode] = useState<'Copy' | 'Move'>()
  const selected =
    choice === 'project'
      ? project.brand
      : choice === 'current'
        ? w.data.brand
        : systems.find((x) => x.id === choice)?.brand
  const [start, create] = useState<'fresh' | 'derive' | 'edit'>()
  if (start)
    return (
      <System
        close={close}
        target={id}
        fresh={start === 'fresh'}
        derive={start === 'derive' ? { w } : undefined}
      />
    )
  if (mode && w.data.brand)
    return (
      <Transfer
        brand={w.data.brand}
        source={id}
        mode={mode}
        back={() => setMode(undefined)}
        close={close}
      />
    )
  return (
    <Modal title="Folder settings" close={close}>
      <div className="sl-body">
        {project.path && (
          <small title={project.path}>
            {project.storage === 'file'
              ? 'Designs saved in ' + project.name + '/sorolla.json'
              : 'Saved on this Mac. Change project storage in Settings → General.'}
          </small>
        )}
        <label>
          Folder name
          <input
            aria-label="Folder name"
            value={name}
            onChange={(e) => rename(e.target.value)}
            maxLength={70}
          />
        </label>
        <label>
          Design system
          <select aria-label="Design system" value={choice} onChange={(e) => choose(e.target.value)}>
            {project.brand && <option value="project">{project.brand.name} · Project default</option>}
            <option value="">No design system</option>
            {w.data.brand && <option value="current">{w.data.brand.name} · In this folder</option>}
            {systems.map(({ id, brand }) => (
              <option key={id} value={id}>
                {brand.name}
              </option>
            ))}
          </select>
        </label>
        {selected && <Sample brand={selected} />}
        <div className="sl-options">
          {choice === 'current' && (
            <Btn title="Edit folder system" onClick={() => create('edit')}>
              <Swatches />
              Edit system
            </Btn>
          )}
          <Btn title="Create design system" onClick={() => create('fresh')}>
            <Plus />
            Create design system
          </Btn>
          <Btn title="From folder" onClick={() => create('derive')}>
            <FolderSearch />
            From this folder
          </Btn>
          {choice === 'current' && folders(db).length > 1 && (
            <>
              <Btn title="Copy to folder" onClick={() => setMode('Copy')}>
                <Copy />
                Copy to folder
              </Btn>
              <Btn title="Move to folder" onClick={() => setMode('Move')}>
                <FolderInput />
                Move to folder
              </Btn>
            </>
          )}
        </div>
        <footer>
          <Btn title="Cancel" onClick={close}>
            Cancel
          </Btn>
          <Btn
            title="Save folder"
            className="primary"
            disabled={!name.trim()}
            onClick={() => {
              update((s) => {
                const dest = folder(s, id)
                dest.name = name.trim()
                dest.projectSystem = choice === 'project'
                if (choice === 'current') return
                if (dest.data.brand) collectSystem(s, dest.data.brand)
                if (selected)
                  dest.data.brand = { ...selected, follow: choice === 'project' ? selected.follow : true }
                else delete dest.data.brand
              })
              close()
            }}
          >
            Save
          </Btn>
        </footer>
      </div>
    </Modal>
  )
}
const systemFiles = '.zip,.json,.css,.md,.svg'
// Read a dropped folder in its own layout. Nothing is written to disk.
async function readFolder(root: FileSystemDirectoryEntry) {
  const out: { path: string; file: File }[] = []
  async function walk(entry: FileSystemEntry) {
    if (/^(?:\.git|node_modules|\.DS_Store)$/.test(entry.name)) return
    if (out.length > 4096) throw Error('Choose a design system folder with up to 4,096 files.')
    if (entry.isFile) {
      const file = await new Promise<File>((done, reject) =>
        (entry as FileSystemFileEntry).file(done, reject),
      )
      out.push({ path: entry.fullPath.replace(/^\//, ''), file })
      return
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((done, reject) => reader.readEntries(done, reject))
      if (!batch.length) return
      for (const child of batch) await walk(child)
    }
  }
  await walk(root)
  return out
}
function contents(brand: Brand) {
  const files = filesOf(brand)
  const count = (n: number, one: string) => n && n + ' ' + one + (n === 1 ? '' : 's')
  return [
    count(compiledTokens(files).colors.length, 'color'),
    count(components(files).length, 'component'),
    count(
      assetGroups(files).reduce((n, g) => n + g.files.length, 0),
      'asset',
    ),
  ]
    .filter(Boolean)
    .join(', ')
}
export function SystemLibrary({
  backRef,
  close,
  newFolder,
}: {
  backRef: Ref<() => void>
  close: () => void
  newFolder: (id: string) => void
}) {
  const db = useDB(),
    systems = db.systems ?? []
  const [view, setView] = useState<'new' | 'edit' | 'use' | 'remove' | 'preview'>()
  const [template, selectTemplate] = useState<Brand>()
  const [key, pick] = useState('')
  const [imported, preview] = useState<Brand>()
  const [reading, load] = useState(false)
  const [error, fail] = useState('')
  const files = useRef<HTMLInputElement>(null)
  const [filter, search] = useState('')
  const item = systems.find((s) => s.id === key)
  const back = () => {
    selectTemplate(undefined)
    if (view === 'new') search('')
    setView(undefined)
    preview(undefined)
  }
  useImperativeHandle(backRef, () => (view ? back : close))
  const scroll = useRef(0)
  const query = filter.toLowerCase().trim()
  const rows = useMemo(
    () =>
      query
        ? systems.filter(({ brand }) =>
            [brand.name, ...Object.keys(filesOf(brand))].some((v) => v.toLowerCase().includes(query)),
          )
        : systems,
    [systems, query],
  )
  async function read(work: () => Promise<Brand>) {
    if (reading) return
    fail('')
    load(true)
    try {
      preview(await work())
      search('')
      setView('new')
    } catch (e) {
      fail(cleanError(e))
    } finally {
      load(false)
    }
  }
  const open = (id: string, next: typeof view) => {
    pick(id)
    setView(next)
  }
  const selected = template ?? item?.brand
  if (view === 'preview' && selected)
    return (
      <SystemPreview
        brand={selected}
        back={back}
        template={!!template}
        useInFolder={() => setView('use')}
        edit={() => {
          setView(template ? 'new' : 'edit')
        }}
      />
    )
  if (view === 'new' || view === 'edit')
    return (
      <System
        close={back}
        fresh={view === 'new'}
        library={view === 'edit' ? item : true}
        imported={imported}
        template={template}
      />
    )
  const overlay =
    view === 'use' && selected ? (
      <Transfer brand={selected} mode="Use" back={back} close={close} />
    ) : view === 'remove' && item ? (
      <Modal title="Delete this system?" close={back}>
        <div className="sl-body">
          <Sample brand={item.brand} />
          <p>It is removed from Design systems. Folders that use it keep their own copy.</p>
          <footer>
            <Btn title="Cancel" onClick={back}>
              Cancel
            </Btn>
            <Btn
              title="Delete system"
              className="primary"
              onClick={() => {
                update((s) => {
                  s.systems = s.systems?.filter((x) => x.id !== key)
                })
                setView(undefined)
              }}
            >
              Delete
            </Btn>
          </footer>
        </div>
      </Modal>
    ) : null
  return (
    <>
      <LibraryPage
        label="Design systems"
        title={
          <h2>
            Design <em>systems</em>
          </h2>
        }
        scroll={scroll}
        close={close}
        actions={
          <div className="sl-body sl-actions">
            {systems.length > 0 && (
              <div className="sl-find">
                <Search />
                <input
                  placeholder="Search systems"
                  aria-label="Search systems"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              </div>
            )}
            <Btn title="Import system" disabled={reading} onClick={() => files.current?.click()}>
              <Upload />
              {reading ? 'Reading…' : 'Import'}
            </Btn>
            <Btn
              title="Create design system"
              className="primary"
              disabled={reading}
              onClick={() => setView('new')}
            >
              <Plus />
              New system
            </Btn>
            <input
              ref={files}
              hidden
              type="file"
              accept={systemFiles}
              aria-label="Design system file"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void read(() => importSystemFile(file))
              }}
            />
          </div>
        }
      >
        <div
          className="sl-body sl-library"
          aria-busy={reading}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              e.stopPropagation()
            }
          }}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            const entry = e.dataTransfer.items[0]?.webkitGetAsEntry?.()
            const [file, second] = e.dataTransfer.files
            if (second) fail('Choose one design system at a time.')
            else if (entry?.isDirectory)
              void read(async () => importSystemFolder(await readFolder(entry as FileSystemDirectoryEntry)))
            else if (file) void read(() => importSystemFile(file))
          }}
        >
          {error && (
            <span className="sl-error" role="alert">
              {error}
            </span>
          )}
          {systems.length > 0 && (
            <>
              <h3>
                Your systems <span>{systems.length}</span>
              </h3>
              <div className="sl-grid" inert={reading}>
                {rows.map(({ id, brand }) => (
                  <article key={id}>
                    <button
                      type="button"
                      className="sl-open"
                      aria-label={'Preview ' + brand.name}
                      title="Preview system"
                      onClick={() => open(id, 'preview')}
                    >
                      <SwatchCard brand={brand} />
                    </button>
                    <div>
                      <span>
                        <strong title={brand.name}>{brand.name}</strong>
                        <small>{contents(brand)}</small>
                      </span>
                      <Btn title="Edit system" onClick={() => open(id, 'edit')}>
                        <Pencil />
                      </Btn>
                      <Menu title={brand.name + ' options'} align="right" trigger={<Ellipsis />}>
                        {(done) => (
                          <>
                            {/* A menu on the last row can open past the end of the dialog. */}
                            <i
                              hidden
                              ref={(el) => el?.parentElement?.scrollIntoView({ block: 'nearest' })}
                            />
                            <button type="button" onClick={() => (done(), open(id, 'use'))}>
                              <FolderInput />
                              Use in folder
                            </button>
                            <button type="button" onClick={() => newFolder(id)}>
                              <FolderPlus />
                              New folder with system
                            </button>
                            <button type="button" onClick={() => (done(), open(id, 'edit'))}>
                              <Swatches />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                done()
                                update((s) => {
                                  s.systems!.unshift({
                                    id: uid(),
                                    brand: { ...brand, name: brand.name.slice(0, 58) + ' copy' },
                                  })
                                })
                              }}
                            >
                              <Copy />
                              Duplicate
                            </button>
                            <button type="button" onClick={() => (done(), void exportSystem(brand))}>
                              <ArrowDownToLine />
                              Export for Claude
                            </button>
                            <button type="button" onClick={() => (done(), open(id, 'remove'))}>
                              <Trash2 />
                              Delete
                            </button>
                          </>
                        )}
                      </Menu>
                    </div>
                  </article>
                ))}
                {!rows.length && <p>No matching systems</p>}
              </div>
            </>
          )}
          {!query && (
            <>
              <h3>Start from a template</h3>
              <div className="sl-grid sl-templates" inert={reading}>
                {starters.map(({ brand, purpose }) => (
                  <article key={brand.name}>
                    <button
                      type="button"
                      className="sl-open"
                      aria-label={'Preview template ' + brand.name}
                      title="Preview template"
                      onClick={() => {
                        selectTemplate(brand)
                        setView('preview')
                      }}
                    >
                      <SystemCover brand={brand} />
                    </button>
                    <div>
                      <span>
                        <strong>{brand.name}</strong>
                        <small>{purpose}</small>
                      </span>
                      <Btn
                        title={'Customize ' + brand.name}
                        onClick={() => {
                          selectTemplate(brand)
                          setView('new')
                        }}
                      >
                        <Pencil />
                      </Btn>
                      <Btn
                        title={'Use ' + brand.name + ' in a folder'}
                        className="sl-use"
                        onClick={() => {
                          selectTemplate(brand)
                          setView('use')
                        }}
                      >
                        Use
                      </Btn>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </div>
      </LibraryPage>
      {overlay}
    </>
  )
}
