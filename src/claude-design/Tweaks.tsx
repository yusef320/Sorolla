import { Field } from '../ui'
import { cleanError, edit, fail } from '../store'
import { toHex } from '../system-tokens'
import type { Board } from '../model'
import type { DCProp } from './runtime'
import { parseSource, setTweak } from './source'
import './tweaks.css'

const label = (key: string) => {
  const words = key.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')
  return words[0].toUpperCase() + words.slice(1).toLowerCase()
}

function optionParts(opt: unknown): { value: unknown; label: string } {
  if (opt && typeof opt === 'object' && 'value' in opt) {
    const obj = opt as { value: unknown; label?: unknown }
    return { value: obj.value, label: String(obj.label ?? obj.value) }
  }
  return { value: opt, label: String(opt) }
}

/** The controls an artboard declares in data-props. Each writes its default. */
export function Tweaks({ frame }: { frame: Board }) {
  const props = frame.dc ? parseSource(frame.dc.source).props : {}
  const list = Object.entries(props).filter(([key, p]) => key[0] !== '$' && p && p.editor)
  if (!list.length) return null
  function set(key: string, value: unknown) {
    try {
      edit((d) => {
        const target = d.frames.find((f) => f.id === frame.id)
        const next = target?.dc && setTweak(target.dc, key, value)
        if (!target?.dc || !next) throw Error('This tweak changed. Select the artboard again.')
        target.dc = { ...target.dc, ...next }
      })
    } catch (error) {
      fail(cleanError(error))
    }
  }
  let section = ''
  return (
    <div className="dc-tweaks" role="group" aria-label="Tweaks">
      <hr />
      <b>Tweaks</b>
      {list.map(([key, prop]) => {
        const head = prop.section && prop.section !== section ? (section = prop.section) : ''
        const title = prop.label?.trim() || label(key)
        return (
          <div key={key} className="dc-tweak">
            {head && <small>{head}</small>}
            <label>
              <span>
                {title}
                {prop.unit ? ` (${prop.unit})` : ''}
              </span>
              <Editor name={title} prop={prop} set={(value) => set(key, value)} />
            </label>
          </div>
        )
      })}
    </div>
  )
}

function Editor({ name, prop, set }: { name: string; prop: DCProp; set: (value: unknown) => void }) {
  const value = prop.default
  const kind = String(prop.editor || '').toLowerCase()
  const number = (text: string) => {
    let n = Number(text)
    if (!Number.isFinite(n)) return
    if (kind === 'int') n = Math.round(n)
    set(Math.max(prop.min ?? -Infinity, Math.min(prop.max ?? Infinity, n)))
  }
  if (kind === 'boolean' || kind === 'toggle')
    return (
      <input type="checkbox" aria-label={name} checked={!!value} onChange={(e) => set(e.target.checked)} />
    )
  if (kind === 'enum' || kind === 'select' || kind === 'segmented') {
    const opts = (prop.options ?? []).map(optionParts)
    return (
      <select
        aria-label={name}
        value={String(value)}
        onChange={(e) => {
          const picked = opts.find((o) => String(o.value) === e.target.value)
          if (picked) set(picked.value)
        }}
      >
        {opts.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    )
  }
  if (kind === 'color') {
    const hex = toHex(typeof value === 'string' ? value : undefined)
    if (hex)
      return (
        // Commit once the picker closes, so a drag is one undo step.
        <input
          type="color"
          aria-label={name}
          key={hex}
          defaultValue={hex}
          onBlur={(e) => e.target.value.toLowerCase() !== hex.toLowerCase() && set(e.target.value)}
        />
      )
  }
  if (kind === 'range' || kind === 'slider')
    return (
      <input
        type="range"
        aria-label={name}
        key={String(value)}
        min={prop.min ?? 0}
        max={prop.max ?? 100}
        step={prop.step ?? 1}
        defaultValue={Number(value)}
        onPointerUp={(e) => number(e.currentTarget.value)}
        onKeyUp={(e) => /^Arrow|Page|Home|End/.test(e.key) && number(e.currentTarget.value)}
      />
    )
  const numeric = kind === 'int' || kind === 'float' || kind === 'number'
  return (
    <Field
      label={name}
      type={numeric ? 'number' : 'text'}
      value={String(value ?? '')}
      onChange={numeric ? number : set}
    />
  )
}
