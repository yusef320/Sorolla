import { useState, type CSSProperties } from 'react'
import { Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight } from 'lucide-react'
import { Adjust, fonts, hex, swatches, Swatch, isDark, type Typography } from './Palette'
import { Btn, Modal } from './ui'
import { getElement } from './html'
import type { TextRequest } from './Canvas'
import './text-editor.css'

type Props = {
  frame: string
  request: TextRequest
  type: Typography
  color: string
  save: (value: string, patch: CSSProperties) => void
  close: () => void
}
function initial({ frame, request, type, color }: Props) {
  const doc = document.querySelector<HTMLIFrameElement>(
    '.canvas .board[data-frame="' + CSS.escape(frame) + '"] iframe',
  )?.contentDocument
  const el = doc && request.id ? getElement(doc, request.id) : null
  const css = el ? doc?.defaultView?.getComputedStyle(el) : undefined
  return {
    fontFamily: css?.fontFamily || type.font,
    fontSize: css?.fontSize || type.size + 'px',
    fontWeight: css?.fontWeight || (type.bold ? '700' : '400'),
    fontStyle: css?.fontStyle || (type.italic ? 'italic' : 'normal'),
    textDecorationLine: css?.textDecorationLine || 'none',
    textAlign: (css?.textAlign || 'start') as CSSProperties['textAlign'],
    color: hex(css?.color) ?? color,
  }
}
export function TextEditor(props: Props) {
  const { request, close, save } = props
  const [original] = useState(() => initial(props))
  const [style, set] = useState(original)
  const [value, edit] = useState(request.value)
  const font = style.fontFamily.split(',')[0].replaceAll('"', '')
  const size = parseFloat(style.fontSize)
  const bold = Number(style.fontWeight) >= 600
  const italic = style.fontStyle === 'italic'
  const underline = style.textDecorationLine.includes('underline')
  const patch = (change: Partial<typeof style>) => set({ ...style, ...change })
  function submit() {
    if (request.create && !value.trim()) return
    const changes = Object.fromEntries(
      Object.entries(style).filter(
        ([key, val]) => request.create || original[key as keyof typeof original] !== val,
      ),
    )
    save(value, changes)
  }
  return (
    <Modal title="Edit text" close={close}>
      <div
        className="text-editor"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || !(e.metaKey || e.ctrlKey)) return
          const key = e.key.toLowerCase()
          if (key === 'b') patch({ fontWeight: bold ? '400' : '700' })
          else if (key === 'i') patch({ fontStyle: italic ? 'normal' : 'italic' })
          else if (key === 'u') patch({ textDecorationLine: underline ? 'none' : 'underline' })
          else return
          e.preventDefault()
        }}
      >
        <div className="te-controls">
          <select
            aria-label="Font family"
            value={font}
            onChange={(e) => patch({ fontFamily: e.target.value })}
          >
            {[...new Set([original.fontFamily.split(',')[0].replaceAll('"', ''), ...fonts])].map((f) => (
              <option key={f} style={{ fontFamily: f }}>
                {f}
              </option>
            ))}
          </select>
          <Adjust label="Font size" value={size} max={1024} commit={(n) => patch({ fontSize: n + 'px' })} />
          <div role="group" aria-label="Font style">
            <Btn
              title="Bold"
              aria-pressed={bold}
              onClick={() => patch({ fontWeight: bold ? '400' : '700' })}
            >
              <Bold />
            </Btn>
            <Btn
              title="Italic"
              aria-pressed={italic}
              onClick={() => patch({ fontStyle: italic ? 'normal' : 'italic' })}
            >
              <Italic />
            </Btn>
            <Btn
              title="Underline"
              aria-pressed={underline}
              onClick={() => patch({ textDecorationLine: underline ? 'none' : 'underline' })}
            >
              <Underline />
            </Btn>
          </div>
          <div role="group" aria-label="Text alignment">
            {(
              [
                ['left', AlignLeft],
                ['center', AlignCenter],
                ['right', AlignRight],
              ] as const
            ).map(([align, Icon]) => (
              <Btn
                key={align}
                title={'Align ' + align}
                aria-pressed={
                  style.textAlign === align || (align === 'left' && style.textAlign === 'start')
                }
                onClick={() => patch({ textAlign: align })}
              >
                <Icon />
              </Btn>
            ))}
          </div>
        </div>
        <textarea
          autoFocus
          aria-label="Edit text"
          placeholder="Enter text"
          value={value}
          style={{
            ...style,
            backgroundColor: isDark(style.color) ? '#fff' : '#17232d',
            fontSize: Math.min(72, Math.max(size, 10)) + 'px',
          }}
          onFocus={(e) => {
            if (e.relatedTarget === null) e.target.select()
          }}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && (!e.shiftKey || e.metaKey)) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="te-colors">
          <label title="Text color">
            <input
              type="color"
              aria-label="Text color"
              value={style.color}
              onChange={(e) => patch({ color: e.target.value })}
            />
            {style.color.toUpperCase()}
          </label>
          <div className="palette-colors" role="group" aria-label="Text colors">
            {swatches.map(([name, color]) => (
              <Btn
                title={name}
                key={color}
                aria-pressed={style.color === color}
                onClick={() => patch({ color })}
              >
                <Swatch value={color} picked={style.color === color} />
              </Btn>
            ))}
          </div>
        </div>
        <footer>
          <Btn title="Cancel" onClick={close}>
            Cancel
          </Btn>
          <Btn
            title="Save"
            disabled={!!request.create && !value.trim()}
            className="primary"
            onClick={submit}
          >
            Save
          </Btn>
        </footer>
      </div>
    </Modal>
  )
}
