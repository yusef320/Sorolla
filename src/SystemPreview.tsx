import { LibraryPage } from './LibraryPage'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, Copy, FolderInput, Pencil } from 'lucide-react'
import type { Brand } from './model'
import { compiledTokens, coverPath, filesOf, readTokens, rolesOf, type Roles } from './system-files'
import { PreviewComponents } from './PreviewComponents'
import { SystemCover } from './SystemCover'
import { styleGroups, type Color } from './system-tokens'
import { specimenStyle, useSystemFonts } from './system-fonts'
import { Btn } from './ui'

export function SwatchCard({ brand: b }: { brand: Brand }) {
  if (filesOf(b)[coverPath]) return <SystemCover brand={b} />
  return (
    <div className="sl-art" style={{ background: b.background, color: b.foreground }} aria-hidden>
      <span style={{ fontFamily: b.heading }}>Aa</span>
      <svg viewBox="0 0 100 100" fill={b.accent}>
        {b.radius >= 12
          ? Array.from({ length: 18 }, (_, i) => (
              <rect
                key={i}
                x="45"
                y="2"
                width="10"
                height="48"
                rx="5"
                transform={`rotate(${i * 20} 50 50)`}
              />
            ))
          : b.radius >= 6
            ? Array.from({ length: 8 }, (_, i) => (
                <ellipse
                  key={i}
                  cx="50"
                  cy="50"
                  rx="46"
                  ry="20"
                  transform={`rotate(${i * 22.5} 50 50)`}
                  stroke={b.accent}
                  strokeWidth="2"
                  fill="none"
                />
              ))
            : Array.from({ length: 5 }, (_, i) => <path key={i} d={`M${6 + i * 17} 90v-60l14 -20v60Z`} />)}
      </svg>
      <div>
        {[b.foreground, b.accent, b.background].map((color, i) => (
          <i key={i} style={{ background: color }} />
        ))}
      </div>
      <small>{b.heading}</small>
    </div>
  )
}

// Enlarge the shape language of each library card into a full-bleed specimen.
function CoverArt({ accent, radius, foreground }: Roles) {
  return (
    <svg
      aria-hidden
      className="sl-cover-art"
      viewBox="0 0 360 240"
      fill={accent}
      preserveAspectRatio="xMidYMid slice"
    >
      {radius >= 12 ? (
        <g transform="translate(201 118)">
          {Array.from({ length: 20 }, (_, i) => (
            <rect
              key={i}
              x="-17"
              y="-166"
              width="34"
              height="168"
              rx="17"
              transform={'rotate(' + i * 18 + ')'}
            />
          ))}
          <circle r="35" fill={foreground} />
        </g>
      ) : radius >= 6 ? (
        <g transform="translate(195 118)" fill="none" stroke={accent} strokeWidth="2">
          {Array.from({ length: 24 }, (_, i) => (
            <ellipse key={i} rx="166" ry="76" transform={'rotate(' + i * 7.5 + ')'} />
          ))}
        </g>
      ) : (
        Array.from({ length: 6 }, (_, i) => (
          <g key={i} transform={'translate(' + (4 + 62 * i) + ' ' + (92 - 23 * i) + ')'}>
            <path d="M0 72 54 0V179L0 251Z" />
            <path d="M0 251 54 179V343H0Z" fill={foreground} />
          </g>
        ))
      )}
    </svg>
  )
}

function Palette({ colors, theme }: { colors: Color[]; theme: string }) {
  const [expanded, expand] = useState(false)
  const [feedback, report] = useState<{ name: string; ok: boolean }>()
  const attempt = useRef(0)
  useEffect(() => {
    if (!feedback) return
    const id = setTimeout(() => report(undefined), 1800)
    return () => clearTimeout(id)
  }, [feedback])
  async function copy(name: string, value: string) {
    const id = ++attempt.current
    try {
      await navigator.clipboard.writeText(value)
      if (id === attempt.current) report({ name, ok: true })
    } catch {
      if (id === attempt.current) report({ name, ok: false })
    }
  }
  const palette = colors.filter((c) => c.values[theme])
  if (!palette.length) return null
  return (
    <section className="sl-palette-block" aria-label="Colors">
      <header>
        <h3>
          Colors <span>{palette.length}</span>
        </h3>
        <span role="status">
          {feedback && (feedback.ok ? 'Copied ' + feedback.name : 'Couldn’t copy color')}
        </span>
        {palette.length > 16 && (
          <button type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? 'Show fewer' : 'Show all ' + palette.length}
          </button>
        )}
      </header>
      <div className="sl-colors">
        {(expanded ? palette : palette.slice(0, 16)).map(({ name, values, usage }) => {
          const value = values[theme]
          const copied = feedback?.ok && feedback.name === name
          return (
            <button
              type="button"
              key={name}
              aria-label={'Copy ' + name + ' color, ' + value}
              title={[name + ' · ' + value, usage, 'Click to copy'].filter(Boolean).join('\n')}
              onClick={() => void copy(name, value)}
            >
              <i style={{ backgroundColor: value }} aria-hidden>
                {copied ? <Check /> : <Copy />}
              </i>
              <span>{name}</span>
              <code>{value}</code>
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function SystemPreview({
  brand: b,
  back,
  edit,
  useInFolder,
  template,
}: {
  brand: Brand
  back: () => void
  edit: () => void
  useInFolder: () => void
  template?: boolean
}) {
  const files = filesOf(b)
  const { colors, themes } = compiledTokens(files)
  const [theme, setTheme] = useState(themes[0].id)
  const roles = theme === themes[0].id ? b : rolesOf(files, b, theme)
  const custom = !!files[coverPath]
  const tokens = readTokens(files)
  const fontStack = useSystemFonts(files, tokens)
  const groups = styleGroups(tokens)
  const [scale, showScale] = useState(false)
  const [sample, write] = useState('')
  return (
    <LibraryPage
      label="System preview"
      close={back}
      title={
        <div className="sl-trail">
          <Btn title="Back to library" className="sl-return" onClick={back}>
            <ArrowLeft /> Design systems
          </Btn>
          {custom && <h2 title={b.name}>{b.name}</h2>}
        </div>
      }
      actions={
        <div className="sl-body sl-actions">
          {themes.length > 1 && (
            <div className="sl-choice">
              <select aria-label="Preview theme" value={theme} onChange={(e) => setTheme(e.target.value)}>
                {themes.map((t) => (
                  <option value={t.id} key={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
          )}
          <Btn title="Use in folder" onClick={useInFolder}>
            <FolderInput />
            Use in folder
          </Btn>
          <Btn className="primary" title={template ? 'Customize template' : 'Edit system'} onClick={edit}>
            <Pencil />
            {template ? 'Customize template' : 'Edit system'}
          </Btn>
        </div>
      }
    >
      <div className="sl-body sl-preview">
        <div className="sl-proof" style={{ backgroundColor: roles.background, color: roles.foreground }}>
          {custom ? (
            <SystemCover brand={b} theme={theme} />
          ) : (
            <div className="sl-specimen">
              <h2
                style={{
                  fontFamily: fontStack(roles.heading),
                  fontSize: Math.min(8, Math.max(3.2, 70 / b.name.length)) + 'cqw',
                }}
              >
                {b.name}
              </h2>
              <CoverArt {...roles} />
            </div>
          )}
        </div>
        <Palette key={theme} colors={colors} theme={theme} />
        <div className="sl-details">
          <section aria-label="Typography">
            <header>
              <h3>Typography</h3>
              {groups.some((g) => g.styles.length > 0) && (
                <button
                  type="button"
                  className="sl-scale-toggle"
                  aria-expanded={scale}
                  onClick={() => showScale(!scale)}
                >
                  Type scale <ChevronDown />
                </button>
              )}
            </header>
            <div className="sl-pair">
              {(
                [
                  ['Heading', roles.heading],
                  ['Body', roles.font],
                ] as const
              ).map(([label, font]) => (
                <div key={label}>
                  <span className="sl-letter" style={{ fontFamily: fontStack(font) }} aria-hidden>
                    Aa
                  </span>
                  <div>
                    <small>{label}</small>
                    <strong title={font}>{font}</strong>
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section aria-label="Layout">
            <h3>Layout</h3>
            <div className="sl-pair">
              <div>
                <span className="sl-measure" style={{ gap: roles.spacing }} aria-hidden>
                  <i />
                  <i />
                </span>
                <div>
                  <small>Spacing</small>
                  <strong>{roles.spacing} px</strong>
                </div>
              </div>
              <div>
                <span className="sl-corner" style={{ borderTopLeftRadius: roles.radius }} aria-hidden />
                <div>
                  <small>Radius</small>
                  <strong>{roles.radius} px</strong>
                </div>
              </div>
            </div>
          </section>
        </div>
        {scale && (
          <section aria-label="Type scale" className="sl-type-scale">
            <input
              type="text"
              aria-label="Type sample"
              placeholder="Type to preview these styles…"
              maxLength={100}
              value={sample}
              onChange={(e) => write(e.target.value)}
            />
            {groups.map((group) =>
              group.styles.map((style) => (
                <div key={style.name}>
                  <small>
                    {style.name} ·{' '}
                    {typeof style.fontSize === 'number' ? style.fontSize + 'px' : style.fontSize}
                  </small>
                  <span
                    style={specimenStyle(
                      style,
                      fontStack(tokens.type?.families?.[style.family ?? group.family ?? '']),
                    )}
                  >
                    {sample || style.sample || b.name}
                  </span>
                </div>
              )),
            )}
          </section>
        )}
        <PreviewComponents
          files={files}
          theme={theme}
          examples={template}
          roles={{
            ...roles,
            font: fontStack(roles.font) ?? roles.font,
            heading: fontStack(roles.heading) ?? roles.heading,
          }}
        />
      </div>
    </LibraryPage>
  )
}
