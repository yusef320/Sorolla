import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Columns3, Laptop, RotateCw, Smartphone, Tablet, X } from 'lucide-react'
import type { Board, DeviceKind, Kind } from './model'
import { deviceMetrics, deviceSizes, devicesAllowed, autoDevice } from './device-metrics'
import { originalLayout, setDevice } from './device-layout'
import { edit } from './store'
import { Btn } from './ui'
import './device.css'

// The screen stays in the original sandbox. Only the hardware rotates and
// scales, leaving all layer bounds, pointer coordinates and exports intact.
export function Device({ frame }: { frame: Pick<Board, 'device' | 'w' | 'h'> }) {
  const metrics = deviceMetrics(frame)
  if (!metrics) return null
  const { device, scale, landscape, radius, rim, cutoutW, cutoutH, cutoutInset } = metrics
  if (device === 'macbook') {
    // The chin, hinge and base extend beyond the viewport. The camera is
    // the only part covering content, with a matching inset for the model.
    return (
      <div
        className="sd-device sd-laptop"
        data-device={device}
        aria-hidden="true"
        style={{
          width: frame.w / scale,
          height: frame.h / scale,
          transform: 'translate(-50%, -50%) scale(' + scale + ')',
        }}
      >
        <div className="sd-notch" style={{ width: cutoutW / scale, height: cutoutH / scale }}>
          <svg viewBox="0 0 184 29" preserveAspectRatio="none">
            <path d="M0 0H184V1Q178 1 178 7V17Q178 29 166 29H18Q6 29 6 17V7Q6 1 0 1Z" />
          </svg>
          <div className="sd-lens" />
        </div>
        <div className="sd-hinge" />
        <div className="sd-base" />
      </div>
    )
  }
  const tablet = device === 'ipad'
  const width = Math.min(frame.w, frame.h) / scale
  const height = Math.max(frame.w, frame.h) / scale
  const style = {
    width,
    height,
    transform: 'translate(-50%, -50%) scale(' + scale + ') rotate(' + (landscape ? -90 : 0) + 'deg)',
    '--rim': rim / scale + 'px',
    '--radius': radius / scale + 'px',
  } as CSSProperties
  return (
    <>
      <div className="sd-device" data-device={device} aria-hidden="true" style={style}>
        <div className="sd-metal" />
        <div className="sd-glass" />
        <div className="sd-key sd-volume-up" />
        <div className="sd-key sd-volume-down" />
        <div className="sd-key sd-power" />
        {tablet ? (
          <div className="sd-lens" />
        ) : (
          <>
            <div className="sd-key sd-action" />
            <div className="sd-earpiece" />
            <div
              className={device === 'notch' ? 'sd-notch' : 'sd-island'}
              style={{ width: cutoutW / scale, height: cutoutH / scale, top: cutoutInset / scale }}
            >
              {device === 'notch' && (
                <svg viewBox="0 0 164 32" preserveAspectRatio="none">
                  <path d="M0 0H164V1Q156 1 156 9Q156 32 132 32H32Q8 32 8 9Q8 1 0 1Z" />
                </svg>
              )}
              <div className="sd-lens" />
            </div>
          </>
        )}
      </div>
      <div
        className="sd-home"
        aria-hidden="true"
        style={{ width: (tablet ? 302 : 136) * scale, height: 5 * scale, bottom: (tablet ? 7 : 8) * scale }}
      />
    </>
  )
}

const choices: [DeviceKind, string, string][] = [
  ['none', 'No frame', 'None'],
  ['iphone', 'iPhone', 'iPhone'],
  ['notch', 'iPhone with notch', 'Notch'],
  ['ipad', 'iPad', 'iPad'],
  ['macbook', 'MacBook', 'MacBook'],
]

type Sizing = 'keep' | 'device' | 'custom'
const modes: [Sizing, string][] = [
  ['keep', 'Keep size'],
  ['device', 'Device size'],
  ['custom', 'Custom'],
]

type PickerProps = {
  frame: Board
  kind: Kind
  labelled?: boolean
  embedded?: boolean
  close?: () => void
  screens?: Board[]
  selectScreen?: (id: string) => void
  compare?: () => void
}

const family = (device: DeviceKind) =>
  device === 'iphone' || device === 'notch' ? 'phones' : device === 'ipad' ? 'tablets' : 'laptops'

export function ScreenDevices({
  design,
  frame,
  compare,
  selectScreen,
  labelled,
}: {
  design: import('./model').Design
  frame: Board
  compare: () => void
  selectScreen?: (id: string) => void
  labelled?: boolean
}) {
  if (!devicesAllowed(design.kind)) return null
  return (
    <DevicePicker
      frame={frame}
      kind={design.kind}
      labelled={labelled}
      compare={compare}
      screens={design.frames}
      selectScreen={selectScreen}
    />
  )
}

export function DevicePicker(props: PickerProps) {
  const { frame, kind, embedded, close } = props
  const button = useRef<HTMLButtonElement>(null)
  const [open, show] = useState(false)
  if (!devicesAllowed(kind)) return null
  if (embedded) return <DeviceOptions key={frame.id} {...props} close={close ?? (() => {})} />
  const hardware = frame.device && frame.device !== 'none' ? frame.device : autoDevice(frame)
  const Icon = hardware === 'macbook' ? Laptop : hardware === 'ipad' ? Tablet : Smartphone
  return (
    <>
      <button
        ref={button}
        className={props.selectScreen ? 'sd-toolbar' : undefined}
        aria-description={frame.name + ' · ' + frame.w + ' × ' + frame.h}
        title="Choose device"
        aria-label="Choose device"
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => show(!open)}
      >
        <Icon />
        {props.selectScreen && (
          <>
            <span>
              {frame.w} × {frame.h}
            </span>
            <ChevronDown size={12} />
          </>
        )}
        {props.labelled && 'Device & sizes'}
      </button>
      {open &&
        button.current &&
        createPortal(
          <DeviceOptions
            key={frame.id}
            {...props}
            anchor={button.current}
            close={() => {
              show(false)
              close?.()
            }}
          />,
          document.body,
        )}
    </>
  )
}

function DeviceOptions({
  frame,
  anchor,
  close,
  screens,
  selectScreen,
  compare,
}: PickerProps & {
  anchor?: HTMLButtonElement
  close: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [device, pick] = useState<DeviceKind>(frame.device || 'none')
  // Frame selection only changes the shell. Resizing requires separately
  // choosing a preset, entering dimensions, or rotating the viewport.
  const [scope, setScope] = useState('one')
  const group = family(autoDevice(frame))
  const matches = screens?.filter((f) => family(autoDevice(f)) === group).length ?? 1
  const canGroup = matches > 1 && (device === 'none' || family(device) === group)
  const [mode, setMode] = useState<Sizing>('keep')
  const [rotated, rotate] = useState(false)
  const [custom, setCustom] = useState([String(frame.w), String(frame.h)])
  const original = originalLayout(frame)
  const adapted = frame.w !== original.w || frame.h !== original.h
  const removing = device === 'none' && adapted
  const preset = device !== 'none' ? deviceSizes[device] : removing ? [original.w, original.h] : undefined
  let [w, h] = mode === 'device' && preset ? preset : [frame.w, frame.h]
  if (rotated) [w, h] = [h, w]
  const dimensions = mode === 'custom' ? custom : [String(w), String(h)]
  const valid =
    mode !== 'custom' || dimensions.every((n) => Number.isInteger(+n) && +n >= 100 && +n <= 4096)
  const dismiss = () => {
    close()
    anchor?.focus({ preventScroll: true })
  }
  function apply() {
    if (!valid) return
    edit((d) => {
      if (!devicesAllowed(d.kind)) return
      const board = d.frames.find((f) => f.id === frame.id)
      if (!board) return
      if (scope !== 'one' && mode === 'keep') {
        for (const target of d.frames) {
          const type = autoDevice(target)
          if (scope === 'auto') setDevice(target, type, [], 'keep')
          else if (scope === 'clear') setDevice(target, 'none', [], 'keep')
          else if (canGroup && family(type) === group) setDevice(target, device, [], 'keep')
        }
        return
      }
      const size =
        mode === 'keep'
          ? 'keep'
          : removing && mode === 'device'
            ? undefined
            : { w: Number(dimensions[0]), h: Number(dimensions[1]) }
      setDevice(
        board,
        device,
        d.frames.filter((f) => f.id !== board.id),
        size,
      )
    })
    dismiss()
  }
  useLayoutEffect(() => {
    if (!anchor) return
    const panel = ref.current!
    const align = () => {
      const a = anchor.getBoundingClientRect()
      panel.style.left =
        Math.max(10, Math.min(innerWidth - panel.offsetWidth - 10, a.right - panel.offsetWidth + 6)) + 'px'
      const top = a.bottom + 5
      panel.style.top =
        Math.max(10, top + panel.offsetHeight <= innerHeight - 10 ? top : a.top - panel.offsetHeight - 5) +
        'px'
    }
    const outside = (e: PointerEvent) => {
      if (!panel.contains(e.target as Node) && !anchor.contains(e.target as Node)) close()
    }
    align()
    panel.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', align)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', align)
    }
  }, [anchor])
  return (
    <div
      className={anchor ? 'popover sd-options' : 'sd-options sd-inline'}
      role={anchor ? 'dialog' : 'group'}
      aria-label="Device settings"
      ref={ref}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          dismiss()
        }
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) {
          e.preventDefault()
          apply()
        }
      }}
    >
      <header>
        <strong>Screen preview</strong>
        {anchor && (
          <Btn title="Close device settings" onClick={dismiss}>
            <X />
          </Btn>
        )}
      </header>
      {selectScreen && screens && screens.length > 1 && (
        <label className="sd-select">
          Screen
          <select
            aria-label="Preview screen"
            value={frame.id}
            onChange={(e) => selectScreen(e.target.value)}
          >
            {screens.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} · {f.w} × {f.h}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="sd-choices">
        {choices.map(([id, label, name]) => (
          <Btn
            key={id}
            title={label}
            aria-pressed={device === id}
            onClick={() => {
              if (device !== id) {
                if (id === 'none') setMode(adapted ? 'device' : 'keep')
                else if (removing && mode === 'device') setMode('keep')
                rotate(false)
              }
              setScope('one')
              pick(id)
            }}
          >
            <i data-shell={id} aria-hidden="true" />
            {name}
          </Btn>
        ))}
      </div>
      <div className="sd-size">
        {modes.map(([id, label]) => (
          <Btn
            key={id}
            title={id === 'custom' ? 'Custom size' : id === 'device' && removing ? 'Restore size' : label}
            disabled={!preset && id === 'device'}
            aria-pressed={mode === id}
            onClick={() => {
              if (id === 'custom') setCustom(dimensions)
              rotate(false)
              setScope('one')
              setMode(id)
            }}
          >
            {id === 'device' && removing ? 'Restore size' : label}
          </Btn>
        ))}
      </div>
      <div className="sd-fields">
        {['width', 'height'].map((key, i) => (
          <label key={key}>
            {key[0].toUpperCase()}
            <input
              aria-label={'Device ' + key}
              type="number"
              min={100}
              max={4096}
              required
              value={dimensions[i]}
              onChange={(e) => {
                const values = [...dimensions]
                values[i] = e.target.value
                setCustom(values)
                setScope('one')
                setMode('custom')
              }}
            />
          </label>
        ))}
        <Btn
          title="Rotate device"
          disabled={device === 'macbook'}
          onClick={() => {
            if (mode === 'device' && !removing) rotate(!rotated)
            else {
              setCustom([...dimensions].reverse())
              setMode('custom')
            }
          }}
        >
          <RotateCw />
        </Btn>
      </div>
      {!valid && <small role="alert">Use whole pixels from 100 to 4096.</small>}
      {valid && device !== 'none' && (+dimensions[0] !== original.w || +dimensions[1] !== original.h) && (
        <small>
          Remove the frame to return to {original.w} × {original.h}.
        </small>
      )}
      {screens && screens.length > 1 && mode === 'keep' && (
        <label className="sd-select">
          Apply to
          <select aria-label="Apply frame to" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="one">This screen</option>
            {canGroup && (
              <option value="group">
                All {group} ({matches})
              </option>
            )}
            <option value="auto">All screens · Match each device</option>
            <option value="clear">All screens · No frames</option>
          </select>
        </label>
      )}
      <footer>
        {compare && (
          <Btn
            title="Compare sizes"
            className="sd-compare"
            onClick={() => {
              dismiss()
              compare()
            }}
          >
            <Columns3 />
            Compare
          </Btn>
        )}
        {anchor && (
          <Btn title="Cancel" onClick={dismiss}>
            Cancel
          </Btn>
        )}
        <Btn title="Apply device" className="primary" disabled={!valid} onClick={apply}>
          {anchor ? 'Apply' : 'Apply to this screen'}
        </Btn>
      </footer>
    </div>
  )
}
