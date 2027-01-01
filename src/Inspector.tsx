import { Tweaks } from './claude-design/Tweaks'
import { ScreenDevices } from './Device'
import { devicesAllowed } from './device-metrics'
import { commonSlideSize, printSizes, unitName } from './design-tools'
import { useEffect, useState } from 'react'
import { CodeXml, Copy, X, Trash2, CornerUpLeft, MessageCircle, ImagePlus, Plus } from 'lucide-react'
import { Animate } from './Animate'
import { current, edit, fail } from './store'
import { Btn, Field, Modal } from './ui'
import { addLayer, inline, translate } from './Canvas'
import { inspectHTML, getElement, modify, photos, size, uid } from './html'
import type { Design, Board, Style } from './model'
type Props = {
  b: Board
  d: Design
  id?: string
  action: (name: string, id: string) => void
  select: (fid: string, id?: string) => void
  close: () => void
}
const fonts = [
  'Helvetica Neue',
  'Arial',
  'Georgia',
  'Avenir Next',
  'Times New Roman',
  'Courier New',
  'Futura',
  'Palatino',
  'Verdana',
]
function hex(str: string, fallback: string) {
  const rgb = str?.match(/^rgba?\((\d+), (\d+), (\d+)/)
  return rgb
    ? '#' +
        rgb
          .slice(1)
          .map((s) => Number(s).toString(16).padStart(2, '0'))
          .join('')
    : fallback
}
export function Inspector({ b, d, id, action, select, close }: Props) {
  const unit = unitName(d.kind)
  const common = d.kind === 'slides' ? commonSlideSize(d.frames) : undefined
  const node = id ? getElement(inspectHTML(b.html), id) : undefined
  const frame = document.querySelector<HTMLIFrameElement>(
    '.board[data-frame="' + CSS.escape(b.id) + '"] iframe',
  )
  const [, measure] = useState(0)
  useEffect(() => {
    const refresh = () => measure((n) => n + 1)
    frame?.addEventListener('load', refresh)
    return () => frame?.removeEventListener('load', refresh)
  }, [frame])
  const live = frame?.contentDocument && id && getElement(frame.contentDocument, id)
  const style = live ? frame!.contentWindow!.getComputedStyle(live) : undefined
  const r = live ? live.getBoundingClientRect() : null
  const [custom, name] = useState('')
  const set = (key: string, value: string) => inline(b, id!, (el) => el.style.setProperty(key, value))
  const num = (key: string, v: number) => (
    <Field type="number" label={key} value={v} onChange={(value) => set(key, value + 'px')} />
  )
  const data = current().w.data
  const color = hex(style?.color || '', '#202020'),
    background = hex(style?.backgroundColor || '', '#ffffff')
  const font = style?.fontFamily.split(',')[0].replaceAll('"', '') || 'Helvetica Neue'
  const styleFields = { font, background, color }
  function apply(s: Style) {
    inline(b, id!, (el) =>
      Object.assign(el.style, { fontFamily: s.font, color: s.color, backgroundColor: s.background }),
    )
  }
  function dimension(prop: 'w' | 'h', value: string) {
    edit((d) => {
      const f = d.frames.find((f) => f.id === b.id)!
      f[prop] = size(+value)
    })
  }
  const parent = node?.parentElement?.dataset.s
  return (
    <aside className="inspector">
      <header>
        <b>{node ? node.tagName.toLowerCase() : unit}</b>
        {parent && (
          <Btn title="Select parent" onClick={() => select(b.id, parent)}>
            <CornerUpLeft />
          </Btn>
        )}
        <div className="grow" />
        <Btn title="Edit source" onClick={() => action('source', b.id)}>
          <CodeXml />
        </Btn>
        <Btn title="Close inspector" onClick={close}>
          <X />
        </Btn>
      </header>
      {!node ? (
        <>
          <Field
            value={b.name}
            className="full"
            label={unit + ' name'}
            onChange={(v) =>
              edit((d) => {
                d.frames.find((f) => f.id === b.id)!.name = v
              })
            }
          />
          <div className="pair">
            W{' '}
            <Field label={unit + ' width'} type="number" value={b.w} onChange={(v) => dimension('w', v)} />{' '}
            H{' '}
            <Field label={unit + ' height'} type="number" value={b.h} onChange={(v) => dimension('h', v)} />
          </div>
          {devicesAllowed(d.kind) ? (
            <ScreenDevices design={d} frame={b} labelled compare={() => action('compare', b.id)} />
          ) : (
            <select
              aria-label="Size preset"
              value=""
              onChange={(e) => {
                if (!e.target.value) return
                const [w, h] = e.target.value.split('×').map(Number)
                edit((d) => {
                  for (const f of d.frames) {
                    if (f.id !== b.id && d.kind !== 'slides') continue
                    f.w = w
                    f.h = h
                  }
                })
              }}
            >
              <option value="">{d.kind === 'slides' ? 'Resize all slides…' : unit + ' size…'}</option>
              {printSizes(d.kind).map(([label, width, height]) => (
                <option key={label} value={width + '×' + height}>
                  {label} · {width} × {height}
                </option>
              ))}
            </select>
          )}
          {common && (common.w !== b.w || common.h !== b.h) && (
            <Btn
              title={'Match other slides at ' + common.w + ' × ' + common.h}
              onClick={() =>
                edit((design) => {
                  const f = design.frames.find((f) => f.id === b.id)!
                  f.w = common.w
                  f.h = common.h
                })
              }
            >
              Match other slides
            </Btn>
          )}
          <Btn
            title="Edit page background"
            onClick={() => select(b.id, inspectHTML(b.html).body.dataset.s)}
          >
            {unit} styles
          </Btn>
          {b.dc && <Tweaks frame={b} />}
        </>
      ) : (
        <>
          {r && (
            <div className="pair">
              X{' '}
              <Field
                type="number"
                label="Left"
                value={Math.round(r.x)}
                onChange={(x) => inline(b, id!, (e) => translate(e, +x - r.x, 0))}
              />{' '}
              Y{' '}
              <Field
                type="number"
                label="Top"
                value={Math.round(r.y)}
                onChange={(y) => inline(b, id!, (e) => translate(e, 0, +y - r.y))}
              />
            </div>
          )}
          {r && (
            <div className="pair">
              W {num('width', Math.round(r.width))} H {num('height', Math.round(r.height))}
            </div>
          )}
          <hr />
          <select aria-label="Font" value={font} onChange={(e) => set('font-family', e.target.value)}>
            {Array.from(new Set([font, ...fonts])).map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <div className="pair">
            Size {num('font-size', parseFloat(style?.fontSize ?? '16'))}{' '}
            <select
              aria-label="Weight"
              value={style?.fontWeight || '400'}
              onChange={(e) => set('font-weight', e.target.value)}
            >
              {[300, 400, 500, 600, 700, 800, 900].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </div>
          <div className="pair">
            Type{' '}
            <input
              type="color"
              aria-label="Text color"
              value={color}
              onChange={(e) => set('color', e.target.value)}
            />{' '}
            Fill{' '}
            <input
              type="color"
              aria-label="Fill"
              value={background}
              onChange={(e) => set('background-color', e.target.value)}
            />
          </div>
          <div className="pair">
            Radius {num('border-radius', parseFloat(style?.borderRadius || '0'))} Pad{' '}
            {num('padding', parseFloat(style?.padding || '0'))}
          </div>
          <select
            aria-label="Link destination"
            value={node.dataset.go || ''}
            onChange={(e) =>
              inline(b, id!, (el) => {
                if (e.target.value) el.dataset.go = e.target.value
                else delete el.dataset.go
              })
            }
          >
            <option value="">Link to frame…</option>
            {d.frames.map((f, i) => (
              <option value={i + 1} key={f.id}>
                {i + 1}. {f.name}
              </option>
            ))}
          </select>
          {id && <Animate b={b} id={id} key={b.id + id} />}
          <hr />
          <b>Workspace styles</b>
          <div className="swatches">
            {data.styles.map((s, i) => (
              <Btn
                title={s.name}
                key={i}
                style={{ color: s.color, backgroundColor: s.background, fontFamily: s.font }}
                onClick={() => apply(s)}
              >
                Aa
              </Btn>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!custom.trim()) return
              edit((_, w) => {
                w.data.styles.push({ ...styleFields, name: custom })
              })
              name('')
            }}
          >
            <input value={custom} placeholder="Save style as…" onChange={(e) => name(e.target.value)} />
            <button title="Save style">
              <Plus />
            </button>
          </form>
        </>
      )}
      <hr />
      <div className="row">
        <Btn title="Ask about selection" onClick={() => action('ask', b.id)}>
          <MessageCircle />
          Ask
        </Btn>
        <div className="grow" />
        <Btn
          title="Duplicate"
          onClick={() => action(node ? 'clone' : 'copy', b.id)}
          disabled={node?.tagName === 'BODY'}
        >
          <Copy />
        </Btn>
        <Btn
          title="Delete"
          onClick={() => action(node ? 'remove' : 'delete', b.id)}
          disabled={node?.tagName === 'BODY' || (!node && d.frames.length === 1)}
        >
          <Trash2 />
        </Btn>
      </div>
    </aside>
  )
}
export function Library({ b, id, select, close }: Omit<Props, 'action' | 'd'>) {
  const { w } = current()
  const all = [
    ...w.data.assets.filter((a) => a.data.startsWith('data:image/')),
    ...Object.entries(photos).map(([id, data]) => ({ id, data, name: id })),
  ]
  const image = id && getElement(inspectHTML(b.html), id)?.tagName === 'IMG'
  async function upload() {
    try {
      const file = await window.studio.importFile('image')
      if (file)
        edit((_, w) => {
          w.data.assets.unshift({ ...file, id: uid() })
        })
    } catch (e) {
      fail(e)
    }
  }
  function use(asset: string) {
    let layer = ''
    edit((d) => {
      const f = d.frames.find((f) => f.id === b.id)!
      const src = '@asset(' + asset + ')'
      if (image) {
        modify(f, id!, (e) => e.setAttribute('src', src))
        layer = id!
      } else
        layer = addLayer(f, '<img src="' + src + '" style="width:44%;max-height:70%;object-fit:cover">', {
          x: b.w * 0.26,
          y: b.h * 0.15,
        })
    })
    select(b.id, layer)
    close()
  }
  return (
    <Modal title="Reference images" close={close}>
      <p>
        {image
          ? 'Choose an image to replace the selection.'
          : 'Choose an image to place it on the current frame.'}{' '}
        Image files stay local.
      </p>
      <div className="library">
        <Btn title="Import image" onClick={upload}>
          <ImagePlus /> Import image
        </Btn>
        {all.map((a) => (
          <Btn title={a.name} key={a.id} onClick={() => use(a.id)}>
            <img alt={a.name} src={a.data} />
            <span>{a.name}</span>
          </Btn>
        ))}
      </div>
    </Modal>
  )
}
