import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Ellipsis, ImagePlus, Pipette, Trash2, Type, WandSparkles } from 'lucide-react'
import type { Brand } from './model'
import { PreviewFrame, SystemCover } from './SystemCover'
import { useSystemFonts, specimenStyle } from './system-fonts'
import { Markdown } from './SystemText'
import {
  assetGroups,
  compiledTokens,
  components,
  coverPath,
  docs,
  otherFiles,
  readTokens,
  type AssetFile,
  type Section,
  type SystemFiles,
} from './system-files'
import type { SystemReply } from './system-proposals'
import {
  contrastPairs,
  familyKeys,
  familyLabel,
  isColor,
  isStack,
  pixels,
  rgb,
  styleGroups,
  toHex,
  tokensIn,
  type Color,
} from './system-tokens'
import { Btn, Menu } from './ui'

type Patch = Omit<SystemReply, 'answer'>
export type SystemViewProps = {
  brand: Brand
  files: SystemFiles
  changed: Set<string>
  busy: boolean
  // Returns a message when a value is not valid. Nothing changes then.
  change: (patch: Patch) => string | undefined
  ask: (text: string) => void
  upload: (kind: 'asset' | 'font', files: File[], group?: string) => void
  theme: string
  setTheme: (theme: string) => void
  target?: { section: Section; id: string; at: number }
}

// A quiet text field that keeps the old value until the new one is valid.
function Value({
  value,
  label,
  commit,
  mono,
}: {
  value: string
  label: string
  commit: (value: string) => string | undefined
  mono?: boolean
}) {
  const [draft, edit] = useState<string>()
  const [error, warn] = useState<string>()
  const done = (field: HTMLInputElement) => {
    field.setCustomValidity('')
    if (draft === undefined || draft.trim() === value) {
      edit(undefined)
      return warn(undefined)
    }
    const problem = commit(draft.trim())
    field.setCustomValidity(problem ?? '')
    warn(problem)
    if (!problem) edit(undefined)
  }
  return (
    <span className="sd-value">
      <input
        aria-label={label}
        aria-invalid={!!error || undefined}
        className={mono ? 'mono' : undefined}
        spellCheck={false}
        value={draft ?? value}
        size={Math.max(4, Math.min(34, (draft ?? value).length + 1))}
        onChange={(e) => edit(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => done(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape' && (draft !== undefined || error)) {
            e.stopPropagation()
            e.nativeEvent.stopImmediatePropagation()
            e.currentTarget.setCustomValidity('')
            edit(undefined)
            warn(undefined)
          }
        }}
      />
      {error && (
        <small role="alert" className="sd-error">
          {error}
        </small>
      )}
    </span>
  )
}

const checker = (value: string | undefined) => {
  const c = rgb(value)
  return c && c[3] < 1 ? ' clear' : ''
}
function ColorTile({
  color,
  all,
  theme,
  themes,
  change,
  changed,
}: {
  color: Color
  all: Color[]
  theme: string
  themes: number
  change: SystemViewProps['change']
  changed: boolean
}) {
  const value = color.values[theme] ?? color.values[Object.keys(color.values)[0]]
  const raw = color.raw[theme] ?? Object.values(color.raw)[0]
  const [live, slide] = useState<string>()
  const timer = useRef(0)
  const set = (next: string) => {
    if (!isColor(next) && !/^\{[\w.-]+\}$/.test(next))
      return 'Use a hex, rgb, hsl or oklch color, or another token as {name}.'
    return change({
      tokens: { color: { tokens: [{ name: color.name, value: themes > 1 ? { [theme]: next } : next }] } },
    })
  }
  // The native picker fires on every pixel. Settle before adding an undo step.
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => slide(undefined), [value])
  const pairs = contrastPairs(color, all, theme)
  const low = pairs.find((p) => p.ratio < 4.5)
  const shown = low ?? pairs[0]
  return (
    <div className="sd-color" data-id={'token:' + color.name} data-changed={changed || undefined}>
      <label className={'sd-swatch' + checker(value)}>
        <span style={{ background: live ?? value }} />
        <Pipette aria-hidden />
        <input
          type="color"
          aria-label={color.name + ' color'}
          value={(live ?? toHex(value) ?? '#000000').toLowerCase()}
          onChange={(e) => {
            const next = e.target.value.toUpperCase()
            slide(next)
            clearTimeout(timer.current)
            timer.current = window.setTimeout(() => {
              timer.current = 0
              set(next)
            }, 220)
          }}
          onBlur={(event) => {
            if (!timer.current) return
            clearTimeout(timer.current)
            timer.current = 0
            set(event.currentTarget.value.toUpperCase())
          }}
        />
      </label>
      <strong title={color.name}>{color.name}</strong>
      <Value mono value={raw} label={color.name + ' value'} commit={set} />
      {color.usage && <p title={color.usage}>{color.usage}</p>}
      {shown && (
        <small className={low ? 'sd-low' : undefined}>
          {shown.ratio.toFixed(1)}:1 on {shown.name}
          {low ? ', hard to read' : ''}
        </small>
      )}
    </div>
  )
}

export function sectionsOf(files: SystemFiles): [Section, string][] {
  const tokens = readTokens(files)
  const list: [Section, string, boolean][] = [
    ['colors', 'Colors', compiledTokens(files).colors.length > 0],
    [
      'type',
      'Typography',
      !!styleGroups(tokens).length || !!Object.keys(tokens.type?.families ?? {}).length,
    ],
    [
      'layout',
      'Spacing and shape',
      familyKeys(tokens).some((k) => k !== 'color' && tokensIn(tokens, k).length > 0),
    ],
    ['components', 'Components', components(files).length > 0],
    ['assets', 'Assets', assetGroups(files).length > 0],
    ['guidelines', 'Guidelines', docs(files).length > 0],
    ['files', 'Other files', otherFiles(files).some((p) => !p.startsWith('components/'))],
  ]
  return list.filter(([, , has]) => has).map(([id, label]) => [id, label])
}

function Block({
  id,
  title,
  action,
  children,
}: {
  id: Section
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="sd-section" data-section={id} aria-label={title}>
      <header>
        <h3>{title}</h3>
        {action}
      </header>
      {children}
    </section>
  )
}
function FilePick({
  label,
  accept,
  pick,
  icon,
}: {
  label: string
  accept: string
  pick: (files: File[]) => void
  icon: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Btn title={label} className="sd-add" onClick={() => input.current?.click()}>
        {icon}
        {label}
      </Btn>
      <input
        ref={input}
        hidden
        multiple
        type="file"
        accept={accept}
        aria-label={label + ' files'}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length) pick(files)
        }}
      />
    </>
  )
}

export function SystemView(props: SystemViewProps) {
  const { brand, files, changed, change, ask, upload, theme, setTheme, target, busy } = props
  const tokens = readTokens(files)
  const { colors, themes } = compiledTokens(files)
  const active = themes.some((t) => t.id === theme) ? theme : themes[0].id
  const fontStack = useSystemFonts(files, tokens)
  const groups = useMemo(() => styleGroups(tokens), [tokens])
  const families = (tokens.type?.families ?? {}) as Record<string, string>
  const parts = useMemo(() => components(files), [files])
  const assets = useMemo(() => assetGroups(files), [files])
  const pages = useMemo(() => docs(files), [files])
  const rest = useMemo(() => otherFiles(files).filter((p) => !p.startsWith('components/')), [files])
  const sections = sectionsOf(files)
  const scroller = useRef<HTMLDivElement>(null)
  const jumping = useRef(false)
  const [current, follow] = useState<Section>('overview')
  useEffect(() => {
    const active = scroller.current?.querySelector<HTMLElement>('.sd-nav [aria-current]')
    const strip = active?.parentElement
    if (!active || !strip) return
    const left = active.getBoundingClientRect().left - strip.getBoundingClientRect().left
    if (left < 0) strip.scrollLeft += left
    else if (left + active.offsetWidth > strip.clientWidth)
      strip.scrollLeft += left + active.offsetWidth - strip.clientWidth
  }, [current])
  const [writing, write] = useState<{ path: string; text: string }>()

  // The page color again, as this theme defines it.
  const ground =
    colors.find((c) => toHex(c.values[themes[0].id]) === brand.background)?.values[active] ??
    brand.background
  const jump = (section: Section, id?: string) => {
    const root = scroller.current
    if (!root) return
    const block = root.querySelector<HTMLElement>('[data-section="' + section + '"]')
    const item = id && root.querySelector<HTMLElement>('[data-id="' + CSS.escape(id) + '"]')
    // Keep the heading in view when the selected item fits below it.
    const el =
      item &&
      (!block ||
        item.getBoundingClientRect().bottom - block.getBoundingClientRect().top > root.clientHeight - 80)
        ? item
        : block
    const top =
      section === 'overview' || !el
        ? 0
        : el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 62
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    jumping.current =
      Math.abs(root.scrollTop - Math.max(0, Math.min(top, root.scrollHeight - root.clientHeight))) > 0.5
    follow(section)
    root.scrollTo({ top, behavior: still ? 'auto' : 'smooth' })
  }
  useEffect(() => {
    if (target) jump(target.section, target.id)
  }, [target])
  useEffect(() => {
    const root = scroller.current!
    const update = () => {
      if (jumping.current) return
      const top = root.getBoundingClientRect().top + 130
      let now: Section = 'overview'
      for (const el of root.querySelectorAll<HTMLElement>('[data-section]'))
        if (el.getBoundingClientRect().top <= top) now = el.dataset.section as Section
      if (root.scrollTop > 40 && root.scrollTop + root.clientHeight >= root.scrollHeight - 4)
        now = (root.querySelector('[data-section]:last-of-type') as HTMLElement)?.dataset.section as Section
      follow(now)
    }
    const release = () => {
      jumping.current = false
    }
    root.addEventListener('scroll', update, { passive: true })
    root.addEventListener('scrollend', release)
    return () => {
      root.removeEventListener('scroll', update)
      root.removeEventListener('scrollend', release)
    }
  }, [])

  const styleEdit = (group: string, name: string, key: string) => (value: string) =>
    change({
      tokens: {
        type: {
          groups: [
            {
              name: group,
              styles: [
                { name, [key]: /^\d+$/.test(value) && key === 'fontWeight' ? Number(value) : value },
              ],
            },
          ],
        },
      },
    })
  const tokenEdit = (family: string, name: string) => (value: string) =>
    change({
      tokens: {
        [family]: {
          tokens: [{ name, value: family === 'shadow' && themes.length > 1 ? { [active]: value } : value }],
        },
      },
    })
  const shown = (value: unknown): string =>
    value && typeof value === 'object'
      ? String((value as Record<string, unknown>)[active] ?? Object.values(value)[0] ?? '')
      : String(value ?? '')

  return (
    <div className="sd" ref={scroller} aria-label="Design system preview" data-busy={busy || undefined}>
      <nav className="sd-nav" aria-label="Sections">
        <div>
          <Btn
            title="Overview"
            aria-current={current === 'overview' || undefined}
            onClick={() => jump('overview')}
          >
            Overview
          </Btn>
          {sections.map(([id, label]) => (
            <Btn key={id} title={label} aria-current={current === id || undefined} onClick={() => jump(id)}>
              {label}
            </Btn>
          ))}
        </div>
        {themes.length > 1 && (
          <label className="sd-theme">
            <select aria-label="Theme" value={active} onChange={(e) => setTheme(e.target.value)}>
              {themes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </nav>
      <div className="sd-page" inert={busy}>
        <div className="sd-cover" data-id="cover" data-changed={changed.has('cover') || undefined}>
          <SystemCover brand={brand} theme={active} />
        </div>
        {!!colors.length && (
          <Block id="colors" title="Colors">
            <div className="sd-colors">
              {colors.map((color) => (
                <ColorTile
                  key={color.name}
                  color={color}
                  all={colors}
                  theme={active}
                  themes={themes.length}
                  change={change}
                  changed={changed.has('token:' + color.name)}
                />
              ))}
            </div>
          </Block>
        )}
        {sections.some(([id]) => id === 'type') && (
          <Block
            id="type"
            title="Typography"
            action={
              <FilePick
                label="Add font"
                accept=".woff2,.woff,.ttf,.otf"
                icon={<Type />}
                pick={(list) => upload('font', list)}
              />
            }
          >
            <div className="sd-fonts">
              {Object.entries(families).map(([key, stack]) => (
                <div
                  key={key}
                  data-id={'font:' + key}
                  data-changed={changed.has('font:' + key) || undefined}
                >
                  <span aria-hidden style={{ fontFamily: fontStack(stack) }}>
                    Aa
                  </span>
                  <strong>{key}</strong>
                  <Value
                    value={String(stack)}
                    label={key + ' font stack'}
                    commit={(value) =>
                      isStack(value)
                        ? change({ tokens: { type: { families: { [key]: value } } } })
                        : 'Use font names separated by commas.'
                    }
                  />
                </div>
              ))}
            </div>
            <div className="sd-styles">
              {groups.map((group) =>
                group.styles.map((style) => {
                  const size = pixels(style.fontSize) ?? 16
                  const stack = families[style.family ?? group.family ?? '']
                  return (
                    <div
                      className="sd-style"
                      key={style.name}
                      data-id={'style:' + style.name}
                      data-changed={changed.has('style:' + style.name) || undefined}
                    >
                      <div>
                        <strong>{style.name}</strong>
                        <span className="sd-metrics">
                          <Value
                            value={String(style.fontSize)}
                            label={style.name + ' size'}
                            commit={styleEdit(group.name, style.name, 'fontSize')}
                          />
                          {style.lineHeight !== undefined && (
                            <Value
                              value={String(style.lineHeight)}
                              label={style.name + ' line height'}
                              commit={styleEdit(group.name, style.name, 'lineHeight')}
                            />
                          )}
                          {style.fontWeight !== undefined && (
                            <Value
                              value={String(style.fontWeight)}
                              label={style.name + ' weight'}
                              commit={styleEdit(group.name, style.name, 'fontWeight')}
                            />
                          )}
                        </span>
                        {style.usage && <p>{style.usage}</p>}
                      </div>
                      <span className="sd-specimen" style={specimenStyle(style, fontStack(stack))}>
                        {style.sample ||
                          (size >= 28 ? brand.name : 'The quick brown fox jumps over the lazy dog')}
                      </span>
                    </div>
                  )
                }),
              )}
            </div>
          </Block>
        )}
        {sections.some(([id]) => id === 'layout') && (
          <Block id="layout" title="Spacing and shape">
            {familyKeys(tokens)
              .filter((key) => key !== 'color' && tokensIn(tokens, key).length)
              .map((key) => (
                <div className="sd-family" key={key}>
                  <h4>{familyLabel(key)}</h4>
                  <div
                    className={
                      'sd-scale sd-' + (['spacing', 'radius', 'shadow'].includes(key) ? key : 'other')
                    }
                  >
                    {tokensIn(tokens, key).map((token) => {
                      const value = shown(token.value)
                      const n = pixels(value) ?? 0
                      return (
                        <div
                          key={token.name}
                          data-id={'token:' + token.name}
                          data-changed={changed.has('token:' + token.name) || undefined}
                        >
                          {key === 'spacing' && (
                            <span className="sd-bar" aria-hidden>
                              <i style={{ width: Math.max(1, Math.min(n, 110)) }} />
                            </span>
                          )}
                          {key === 'radius' && (
                            <i aria-hidden style={{ borderRadius: Math.min(n, 36) + 'px 0 0 0' }} />
                          )}
                          {key === 'shadow' && (
                            <i aria-hidden style={{ background: ground, boxShadow: value }} />
                          )}
                          <strong>{token.name}</strong>
                          <Value
                            mono
                            value={value}
                            label={token.name + ' value'}
                            commit={tokenEdit(key, token.name)}
                          />
                          {token.usage && <p title={token.usage}>{token.usage}</p>}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
          </Block>
        )}
        {!!parts.length && (
          <Block id="components" title="Components">
            <div className="sd-parts">
              {parts.map((part) => (
                <article
                  key={part.name}
                  data-id={'component:' + part.name}
                  data-changed={changed.has('component:' + part.name) || undefined}
                  data-wide={part.height > 340 || (part.width ?? 0) > 560 || undefined}
                >
                  <header>
                    <strong>
                      {part.name.replace(/([a-z])([A-Z])/g, (_, a, b) => a + ' ' + b.toLowerCase())}
                    </strong>
                    <Btn
                      title={'Change ' + part.name}
                      className="sd-quiet"
                      onClick={() => ask('In ' + part.name + ', ')}
                    >
                      <WandSparkles />
                      Change
                    </Btn>
                    <Menu title={part.name + ' options'} align="right" trigger={<Ellipsis />}>
                      {(close) => (
                        <button
                          type="button"
                          onClick={() => {
                            close()
                            change({ remove: ['components/' + part.name] })
                          }}
                        >
                          <Trash2 />
                          Remove
                        </button>
                      )}
                    </Menu>
                  </header>
                  <div className="sd-stage">
                    {part.preview ? (
                      <PreviewFrame
                        files={files}
                        name={part.name}
                        theme={active}
                        fallback={
                          <div className="sd-coded">
                            <p>
                              This preview needs code to run, so it isn’t shown here. It works as usual in
                              Claude.
                            </p>
                            <Btn
                              title={'Draw ' + part.name + ' without code'}
                              onClick={() =>
                                ask(
                                  'Give ' +
                                    part.name +
                                    ' a plain HTML and CSS preview that matches its styles.',
                                )
                              }
                            >
                              Draw it without code
                            </Btn>
                          </div>
                        }
                      />
                    ) : (
                      <div className="sd-coded">
                        <p>This component has guidelines and no preview yet.</p>
                        <Btn
                          title={'Draw ' + part.name}
                          onClick={() => ask('Add a preview for ' + part.name + '.')}
                        >
                          Draw a preview
                        </Btn>
                      </div>
                    )}
                  </div>
                  {part.readme && (
                    <details>
                      <summary>{part.summary || 'Guidelines'}</summary>
                      <Markdown text={part.readme} />
                    </details>
                  )}
                </article>
              ))}
            </div>
          </Block>
        )}
        <Block
          id="assets"
          title="Assets"
          action={
            <div className="sd-asset-actions">
              <Btn title="Generate icon" className="sd-add" onClick={() => ask('Generate an icon of ')}>
                <WandSparkles /> Generate icon
              </Btn>
              <FilePick
                label="Add files"
                accept=".svg,.png,.jpg,.jpeg,.webp"
                icon={<ImagePlus />}
                pick={(list) => upload('asset', list)}
              />
            </div>
          }
        >
          {!assets.length && (
            <p className="sd-none">
              No logos, icons or images yet. Add your own, or{' '}
              <button type="button" onClick={() => ask('Draw six icons for ')}>
                ask for icons
              </button>
              .
            </p>
          )}
          {assets.map((group) => (
            <div className="sd-family" key={group.name}>
              <h4>{group.name}</h4>
              {group.note && <Markdown text={group.note} />}
              <div
                className="sd-assets"
                data-small={
                  /^icons?$/i.test(group.name) ||
                  group.files.every((f) => /\.svg$/i.test(f.path) && !/logo|mark/i.test(group.name)) ||
                  undefined
                }
              >
                {group.files.map((file) => (
                  <Asset
                    key={file.path}
                    file={file}
                    ground={brand.background}
                    changed={changed.has('asset:' + file.path)}
                    remove={file.path in files ? () => change({ remove: [file.path] }) : undefined}
                  />
                ))}
              </div>
            </div>
          ))}
        </Block>
        {!!pages.length && (
          <Block id="guidelines" title="Guidelines">
            {pages.map((page) => {
              const editing = writing?.path === page.path
              return (
                <div
                  className="sd-doc"
                  key={page.path}
                  data-id={'doc:' + page.path}
                  data-changed={changed.has('doc:' + page.path) || undefined}
                >
                  <header>
                    {pages.length > 1 && <h4>{page.path === 'README.md' ? 'Brand book' : page.title}</h4>}
                    <Btn
                      title={(editing ? 'Save ' : 'Edit ') + page.title}
                      className="sd-quiet"
                      onClick={() => {
                        if (!editing) return write({ path: page.path, text: page.text })
                        if (writing.text === page.text || !change({ files: { [page.path]: writing.text } }))
                          write(undefined)
                      }}
                    >
                      {editing ? 'Done' : 'Edit'}
                    </Btn>
                  </header>
                  {editing ? (
                    <textarea
                      autoFocus
                      aria-label={page.title + ' text'}
                      value={writing.text}
                      onChange={(e) => write({ path: page.path, text: e.target.value })}
                    />
                  ) : (
                    <Markdown text={page.text} />
                  )}
                </div>
              )
            })}
          </Block>
        )}
        {!!rest.length && (
          <Block id="files" title="Other files">
            <ul className="sd-files">
              {rest.slice(0, 200).map((path) => (
                <li key={path}>{path}</li>
              ))}
            </ul>
          </Block>
        )}
        {!files[coverPath] && colors.length > 0 && (
          <p className="sd-none">
            This system uses a simple cover.{' '}
            <button type="button" onClick={() => ask('Design a cover for this system.')}>
              Design one
            </button>
          </p>
        )}
      </div>
    </div>
  )
}

function Asset({
  file,
  ground,
  changed,
  remove,
}: {
  file: AssetFile
  ground: string
  changed: boolean
  remove?: () => void
}) {
  return (
    <figure data-id={'asset:' + file.path} data-changed={changed || undefined}>
      <span style={{ background: ground }}>
        {file.data && /^data:image\//.test(file.data) ? (
          <img src={file.data} alt="" loading="lazy" draggable={false} />
        ) : (
          file.name.split('.').pop()?.toUpperCase()
        )}
      </span>
      <figcaption title={file.name}>{file.name.replace(/\.[^.]+$/, '')}</figcaption>
      {remove && (
        <Btn title={'Remove ' + file.name} onClick={remove}>
          <Trash2 />
        </Btn>
      )}
    </figure>
  )
}
