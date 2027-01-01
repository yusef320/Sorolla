import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { Bookmark, LayoutGrid, List, Maximize2, Minimize2, Search } from 'lucide-react'
import walk from '../assets/Sorolla-walk.jpg'
import terrace from '../assets/Sorolla-terrace.jpg'
import port from '../assets/Sorolla-port.jpg'
import { assetGroups, components, type Roles, type SystemFiles } from './system-files'
import { contrast } from './system-tokens'
import { PreviewFrame } from './SystemCover'
import { Btn } from './ui'
import './preview-collection.css'

const paintings = [
  { title: 'Beach walk', image: walk, alt: 'Two figures in white walking along the shore' },
  { title: 'The terrace', image: terrace, alt: 'Pink flowers on a terrace overlooking the sea' },
  { title: 'In the harbor', image: port, alt: 'Boats moored beside a palm-lined promenade' },
]

function Examples({ roles }: { roles: Roles }) {
  const search = useRef<HTMLInputElement>(null)
  const filter = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState('')
  const [savedOnly, setSavedOnly] = useState(false)
  const [saved, setSaved] = useState<string[]>([])
  const [list, setList] = useState(false)
  const term = query.trim().toLowerCase()
  const matches = paintings.filter(
    ({ title }) => (!savedOnly || saved.includes(title)) && title.toLowerCase().includes(term),
  )
  const noSaved = savedOnly && !saved.length
  const style = {
    '--collection-base': roles.background,
    colorScheme: contrast('#fff', roles.background) >= 4.5 ? 'dark' : 'light',
    color: roles.foreground,
    fontFamily: roles.font,
    '--collection-accent': roles.accent,
    '--collection-focus': contrast(roles.background, roles.accent) >= 3 ? roles.accent : roles.foreground,
    '--collection-ink': contrast('#fff', roles.accent) >= 4.5 ? '#fff' : '#000',
    '--collection-radius': roles.radius + 'px',
    '--collection-space': roles.spacing + 'px',
  } as CSSProperties

  return (
    <div className="sl-collection" style={style}>
      <div className="sl-collection-bar">
        <div className="sl-collection-title">
          <svg viewBox="0 0 42 38" fill="currentColor" aria-hidden>
            <path d="M5 18a16 16 0 0 1 32 0Z" />
            <path d="M1 22h40M5 27h32M12 32h18" stroke="currentColor" strokeWidth="2.5" />
          </svg>
          <div>
            <h4 style={{ fontFamily: roles.heading }}>Seaside collection</h4>
            <span aria-live="polite" aria-atomic="true">
              {matches.length} {matches.length === 1 ? 'painting' : 'paintings'}
            </span>
          </div>
        </div>
        <div className="sl-collection-search">
          <Search aria-hidden />
          <input
            ref={search}
            type="search"
            aria-label="Search paintings"
            placeholder="Search paintings"
            maxLength={100}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.stopPropagation()
                setQuery('')
              }
            }}
          />
        </div>
        <button
          ref={filter}
          type="button"
          className="sl-collection-filter"
          aria-pressed={savedOnly}
          onClick={() => setSavedOnly(!savedOnly)}
        >
          <Bookmark aria-hidden fill={savedOnly ? 'currentColor' : 'none'} /> Saved {saved.length}
        </button>
        <div className="sl-collection-layout" role="group" aria-label="Collection layout">
          <button type="button" aria-label="Grid view" aria-pressed={!list} onClick={() => setList(false)}>
            <LayoutGrid aria-hidden />
          </button>
          <button type="button" aria-label="List view" aria-pressed={list} onClick={() => setList(true)}>
            <List aria-hidden />
          </button>
        </div>
      </div>
      {matches.length ? (
        <ul className="sl-collection-items" data-list={list || undefined}>
          {matches.map(({ title, image, alt }) => {
            const marked = saved.includes(title)
            return (
              <li key={title}>
                <img alt={alt} src={image} loading="lazy" />
                <span>{title}</span>
                <button
                  type="button"
                  aria-label={'Bookmark ' + title}
                  title={marked ? 'Remove bookmark' : 'Save painting'}
                  aria-pressed={marked}
                  onClick={() => {
                    setSaved(marked ? saved.filter((t) => t !== title) : [...saved, title])
                    if (savedOnly) filter.current?.focus()
                  }}
                >
                  <Bookmark aria-hidden fill={marked ? 'currentColor' : 'none'} />
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="sl-collection-empty">
          <strong>{noSaved ? 'No saved paintings yet' : 'No matching paintings'}</strong>
          <span>
            {noSaved
              ? 'Bookmark a painting to see it here.'
              : savedOnly
                ? 'Try another title or turn off Saved.'
                : 'Try another painting title.'}
          </span>
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setSavedOnly(false)
              search.current?.focus()
            }}
          >
            Show all paintings
          </button>
        </div>
      )}
    </div>
  )
}

export function PreviewComponents({
  files,
  theme,
  roles,
  examples,
}: {
  files: SystemFiles
  theme: string
  examples?: boolean
  roles: Roles
}) {
  const { parts, assets } = useMemo(
    () => ({
      // Whole screens say the most about a system, so they lead the gallery.
      parts: components(files)
        .filter((part) => part.name !== 'Cover')
        .sort((a, b) => Number(b.group === 'Screens') - Number(a.group === 'Screens')),
      assets: assetGroups(files)
        .flatMap((group) => group.files)
        .filter((file) => file.data?.startsWith('data:image/')),
    }),
    [files],
  )
  const [expanded, expand] = useState('')
  const [limit, show] = useState(6)
  const [allAssets, showAssets] = useState(false)
  return (
    <>
      <section aria-label="Components" className="sl-section">
        <header>
          <h3>Components {parts.length > 0 && <span>{parts.length}</span>}</h3>
          {!parts.length && <strong>Examples using these styles</strong>}
          {parts.length > 6 && (
            <button type="button" onClick={() => show(limit >= parts.length ? 6 : limit + 6)}>
              {limit >= parts.length ? 'Show fewer' : 'Show more'}
            </button>
          )}
        </header>
        {!parts.length ? (
          <Examples roles={roles} />
        ) : (
          <div className="sl-parts">
            {parts.slice(0, limit).map((part) => {
              const label = part.name.replace(/([a-z])([A-Z])/g, '$1 $2')
              const wide = parts.length === 1 || (part.width ?? 0) > 560 || part.height > 340
              const open = expanded === part.name
              const fallback = (
                <p>{part.preview ? 'This preview needs scripts to run.' : 'No visual preview saved.'}</p>
              )
              return (
                <article key={part.name} data-wide={wide || open || undefined}>
                  <header>
                    <span title={label}>{label}</span>
                    {part.preview && !wide && (
                      <Btn
                        title={(open ? 'Shrink ' : 'Expand ') + label}
                        aria-expanded={open}
                        onClick={() => expand(open ? '' : part.name)}
                      >
                        {open ? <Minimize2 /> : <Maximize2 />}
                      </Btn>
                    )}
                  </header>
                  <div
                    className="sl-component"
                    style={{ backgroundColor: roles.background, color: roles.foreground }}
                  >
                    {part.preview ? (
                      <PreviewFrame
                        key={theme}
                        files={files}
                        name={part.name}
                        theme={theme}
                        fallback={fallback}
                      />
                    ) : (
                      fallback
                    )}
                  </div>
                  {(part.subtitle || part.summary) && <p>{part.subtitle || part.summary}</p>}
                </article>
              )
            })}
          </div>
        )}
      </section>
      {examples && parts.length > 0 && (
        <section className="sl-section" aria-label="Examples">
          <header>
            <h3>Try it</h3>
            <strong>Examples using these styles</strong>
          </header>
          <Examples roles={roles} />
        </section>
      )}
      {!!assets.length && (
        <section className="sl-section" aria-label="Assets">
          <header>
            <h3>
              Assets <span>{assets.length}</span>
            </h3>
            {assets.length > 12 && (
              <button type="button" aria-expanded={allAssets} onClick={() => showAssets(!allAssets)}>
                {allAssets ? 'Show fewer' : 'Show all'}
              </button>
            )}
          </header>
          <div className="sl-assets">
            {(allAssets ? assets : assets.slice(0, 12)).map((file) => (
              <figure key={file.path} title={file.path}>
                <img
                  src={file.data}
                  alt=""
                  draggable={false}
                  loading="lazy"
                  style={{ backgroundColor: roles.background }}
                />
                <figcaption>{file.name}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
