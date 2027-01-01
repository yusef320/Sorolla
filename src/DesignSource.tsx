import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronDown, FolderOpen, Layers, LockKeyhole, Paperclip, X } from 'lucide-react'
import { blank, type Brand, type Workspace } from './model'
import { extractFolder, folderEvidence } from './folder-styles'
import { useDB } from './store'
import type { Extra } from './system-session'
import { Btn, kindIcon } from './ui'
import './design-source.css'

type Source = Extract<Extra, { kind: 'folder' }>
export type Scope = Source['scope']

export const systemBase = (name: string): Brand => ({
  name,
  background: '#FFFFFF',
  foreground: '#191D25',
  accent: '#235BF4',
  heading: 'Helvetica Neue',
  font: 'Helvetica Neue',
  radius: 8,
  spacing: 8,
  follow: true,
})

function sources(w: Workspace) {
  return w.data.designs.filter((d) => d.kind !== 'video' && d.frames.length && !blank(d))
}

export function folderExtra(scope: Scope): Source {
  const { w, design } = scope
  const designs = sources(w).filter((d) => !design || design === d.id)
  const name = design && designs.length ? w.name + ' / ' + designs[0].name : w.name
  const result = extractFolder({ ...w, data: { ...w.data, designs } }, systemBase('Untitled system'))
  return { ...result, id: crypto.randomUUID(), kind: 'folder', name, scope }
}

function frameCount(n: number) {
  return n + (n === 1 ? ' frame' : ' frames')
}

export function StyleSample({ brand, summary }: { brand: Brand; summary?: string }) {
  const values = folderEvidence(summary)
  const fonts = [...new Set([brand.heading, brand.font])]
  const measures = [
    (!summary || values?.spacing) && brand.spacing + ' px spacing',
    (!summary || values?.radius) && brand.radius + ' px corners',
  ].filter(Boolean)
  const colors = [...new Set([brand.background, brand.foreground, brand.accent])]
  return (
    <div className="ds-sample" style={{ background: brand.background, color: brand.foreground }}>
      <span aria-hidden style={{ fontFamily: brand.heading }}>
        Aa
      </span>
      <div>
        <strong>{fonts.join(' · ')}</strong>
        <small>{measures.join(' · ') || brand.accent}</small>
      </div>
      <div className="ds-swatches" aria-label="Starting palette">
        {colors.map((value) => (
          <i key={value} title={value} style={{ backgroundColor: value }} />
        ))}
      </div>
    </div>
  )
}

export function DesignSource({
  initial,
  attach,
  edit,
  close,
}: {
  initial: Scope
  attach: (source: Source) => void
  edit?: (brand: Brand) => void
  close: () => void
}) {
  const db = useDB()
  const ref = useRef<HTMLDialogElement>(null)
  const [id, pick] = useState(initial.w.id)
  const [choice, choose] = useState(initial.design || '')
  const w = db.projects.flatMap((p) => p.workspaces).find((space) => space.id === id)
  const designs = useMemo(() => (w ? sources(w) : []), [w])
  const design = designs.length === 1 ? designs[0].id : designs.find((d) => d.id === choice)?.id || ''
  const scope = useMemo(() => (w && designs.length ? { w, design } : undefined), [w, design, designs])
  const [result, setResult] = useState<{ scope: Scope; source?: Source }>()
  const ready = scope && result?.scope === scope
  const sample = ready ? result.source : undefined
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector('h2')?.focus()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    if (!scope) return
    // Allow the selection to paint and coalesce fast changes before sampling the frames.
    const timer = window.setTimeout(() => {
      try {
        const source = folderExtra(scope)
        setResult({ scope, source: source.frames ? source : undefined })
      } catch {
        setResult({ scope })
      }
    }, 100)
    return () => clearTimeout(timer)
  }, [scope])
  const rows = designs.map((d) => ({
    id: d.id,
    name: d.name,
    count: frameCount(d.frames.length),
    Icon: kindIcon(d.kind),
  }))
  if (designs.length > 1)
    rows.unshift({ id: '', name: 'All designs', count: designs.length + ' designs', Icon: Layers })
  return (
    <dialog
      className="ds-picker"
      ref={ref}
      aria-labelledby="ds-source-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className="ds-sheet">
        <header>
          <h2 tabIndex={-1} id="ds-source-title">
            Use existing <em>designs</em>
          </h2>
          <Btn title="Close" onClick={close}>
            <X />
          </Btn>
        </header>
        <div className="ds-body">
          <label className="ds-folder">
            <FolderOpen aria-hidden />
            <select
              aria-label="Folder"
              value={w?.id || ''}
              onChange={(e) => {
                pick(e.target.value)
                choose('')
              }}
            >
              {!w && (
                <option value="" disabled>
                  Choose a folder
                </option>
              )}
              {db.projects.map((p) => (
                <optgroup key={p.id} label={p.name}>
                  {p.workspaces.map((space) => (
                    <option key={space.id} value={space.id}>
                      {space.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <ChevronDown aria-hidden />
          </label>
          {rows.length ? (
            <>
              <div className="ds-list" role="radiogroup" aria-label="Design">
                {rows.map(({ id, name, count, Icon }) => (
                  <label key={id}>
                    <input
                      type="radio"
                      name="source-design"
                      aria-label={name}
                      checked={design === id}
                      onChange={() => choose(id)}
                    />
                    <Icon aria-hidden />
                    <span title={name}>{name}</span>
                    <small>{count}</small>
                    <Check aria-hidden />
                  </label>
                ))}
              </div>
              <div className="ds-found" role="status" aria-live="polite">
                {sample ? (
                  <>
                    <div className="ds-caption">
                      Style preview <span>{frameCount(sample.frames)} sampled</span>
                    </div>
                    <StyleSample brand={sample.brand} summary={sample.summary} />
                  </>
                ) : (
                  <p>
                    {ready
                      ? 'No readable styles here. Try a different design or folder.'
                      : 'Reading styles on this Mac…'}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="ds-empty" role="status">
              <Layers aria-hidden />
              <strong>{w ? 'No designs to sample' : 'Folder unavailable'}</strong>
              <p>Choose a folder with screens or slides{edit ? ', or start a new palette here.' : '.'}</p>
            </div>
          )}
        </div>
        <footer>
          {rows.length > 0 && (
            <p>
              <LockKeyhole aria-hidden />
              Only style values and counts are shared when you send a message.
            </p>
          )}
          <div>
            {!rows.length ? (
              <>
                <Btn title="Cancel" className="ds-attach" onClick={close}>
                  Cancel
                </Btn>
                {edit && (
                  <Btn
                    title="Set up by hand"
                    className="primary"
                    onClick={() => edit(systemBase('Untitled system'))}
                  >
                    Set up by hand <ArrowRight />
                  </Btn>
                )}
              </>
            ) : (
              <>
                <Btn
                  title="Add to chat"
                  className={edit ? 'ds-attach' : 'primary'}
                  disabled={!sample}
                  onClick={() => sample && attach(sample)}
                >
                  <Paperclip /> Add to chat
                </Btn>
                {edit && (
                  <Btn
                    title="Edit styles"
                    className="primary"
                    disabled={!sample}
                    onClick={() => sample && edit(sample.brand)}
                  >
                    Edit styles <ArrowRight />
                  </Btn>
                )}
              </>
            )}
          </div>
        </footer>
      </div>
    </dialog>
  )
}
