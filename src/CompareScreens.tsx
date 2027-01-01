import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Laptop,
  Link2,
  Maximize,
  Maximize2,
  Minimize2,
  MessageCircle,
  Minus,
  MonitorSmartphone,
  Plus,
  Smartphone,
  Tablet,
  Unlink2,
} from 'lucide-react'
import { FrameView } from './Canvas'
import { useCompareZoom } from './compare-zoom'
import { Device } from './Device'
import { phoneViewport, autoDevice, deviceMetrics, devicePresets, devicesAllowed } from './device-metrics'
import { Btn } from './ui'
import type { Board, Design, Asset, DeviceKind } from './model'
import { adaptViewport } from './prototype'
import './compare-screens.css'

type Props = {
  d: Design
  b: Board
  assets: Asset[]
  select: (frameId: string) => void
  close: () => void
  ask: () => void
}
type Preset = { label: string; w: number; h: number; device: DeviceKind }
type Choice = number | 'original'
type Plan = { family: Family; choices: Choice[]; custom?: boolean }
const families = {
  phones: { label: 'iPhones', icon: Smartphone, sizes: [375, 390, 430] },
  tablets: { label: 'iPads', icon: Tablet, sizes: [744, 820, 1024] },
  laptops: { label: 'MacBooks', icon: Laptop, sizes: [1280, 1440, 1728] },
  responsive: { label: 'Responsive', icon: MonitorSmartphone, sizes: [390, 820, 1440] },
}
type Family = keyof typeof families
const groups = [
  { label: 'iPhone', presets: devicePresets.filter((p) => p.device === 'iphone' || p.device === 'notch') },
  { label: 'iPad', presets: devicePresets.filter((p) => p.device === 'ipad') },
  { label: 'MacBook', presets: devicePresets.filter((p) => p.device === 'macbook') },
]
const dimensions = (p: Pick<Board, 'w' | 'h'>) => p.w + ' × ' + p.h
const outer = (p: Preset) => {
  const hardware = deviceMetrics(p)
  const { top, right, bottom, left } = hardware?.outset ?? { top: 0, right: 0, bottom: 0, left: 0 }
  return { w: p.w + left + right, h: p.h + top + bottom, left, top, radius: hardware?.radius }
}

function initialPlan(b: Board): Plan {
  const device = b.device && b.device !== 'none' ? b.device : autoDevice(b)
  const family = device === 'macbook' ? 'responsive' : device === 'ipad' ? 'tablets' : 'phones'
  const choices: Choice[] = [...families[family].sizes]
  // Use the selected screen, including custom dimensions, as a reference.
  const slot = choices.indexOf(b.w)
  choices[slot >= 0 ? slot : family === 'responsive' ? 2 : 1] = 'original'
  return { family, choices }
}

// Keep the real iframe viewport at the chosen CSS size. Zoom only changes
// how much space it occupies on the comparison canvas.
function Screen({
  d,
  b,
  assets,
  select,
  close,
  preset,
  choice,
  index,
  change,
  scale,
  minWidth,
  focused,
  expand,
  sync,
  zoom,
}: Omit<Props, 'ask'> & {
  preset: Preset
  index: number
  choice: Choice
  change: (choice: Choice) => void
  scale: number
  minWidth: number
  focused?: number
  expand: () => void
  zoom: Pick<ReturnType<typeof useCompareZoom>, 'wheel' | 'key'>
  sync: (doc: Document, init: boolean, source?: Element) => void
}) {
  const frame = useMemo(() => ({ ...b, w: preset.w, h: preset.h, device: preset.device }), [b, preset])
  const [doc, load] = useState<Document>()
  const size = outer(preset)
  const hidden = focused !== undefined && focused !== index
  const label =
    preset.label === 'Original' && preset.device !== 'none'
      ? preset.device === 'macbook'
        ? 'MacBook'
        : preset.device === 'ipad'
          ? 'iPad'
          : 'iPhone'
      : preset.label
  useLayoutEffect(() => {
    if (!doc?.defaultView) return
    const restore = adaptViewport(doc, b)
    sync(doc, true)
    return restore
  }, [doc, preset, b.w, b.h])
  const click = useEffectEvent((e: MouseEvent) => {
    const link = (e.target as Element).closest<HTMLElement>('[data-go],a[href]')
    if (!link) return
    if (link.getAttribute('href')?.startsWith('#') && !link.dataset.go) return
    e.preventDefault()
    const next = d.frames[Number(link.dataset.go) - 1]
    if (next) select(next.id)
  })
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape') close()
    else zoom.key(e)
  })
  const scroll = useEffectEvent((e: Event) => {
    if (doc) sync(doc, false, e.target === doc ? undefined : (e.target as Element))
  })
  useLayoutEffect(() => {
    if (!doc?.defaultView) return
    doc.addEventListener('wheel', zoom.wheel, { passive: false })
    doc.addEventListener('keydown', key)
    doc.addEventListener('click', click)
    doc.addEventListener('scroll', scroll, true)
    return () => {
      doc.removeEventListener('wheel', zoom.wheel)
      doc.removeEventListener('keydown', key)
      doc.removeEventListener('click', click)
      doc.removeEventListener('scroll', scroll, true)
    }
  }, [doc])
  return (
    <section
      className={'cmp-view' + (hidden ? ' cmp-hidden' : '')}
      inert={hidden}
      style={{ width: Math.max(minWidth, size.w * scale) }}
      data-comparison={b.id}
      data-width={frame.w}
      data-height={frame.h}
      data-device={frame.device}
    >
      <div className="cmp-device">
        <label className="cmp-select">
          <span>{label}</span>
          <ChevronDown />
          <select
            aria-label={'Device ' + (index + 1)}
            value={choice}
            title={'Preview size · ' + dimensions(preset)}
            onChange={(e) => change(e.target.value === 'original' ? 'original' : +e.target.value)}
          >
            <option value="original">Original · {dimensions(b)}</option>
            {groups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.presets.map((p) => (
                  <option key={p.w} value={p.w}>
                    {p.label} · {dimensions(p)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <small>{dimensions(preset)}</small>
        <Btn
          title={focused === index ? 'Show all devices' : 'Focus device ' + (index + 1)}
          aria-pressed={focused === index}
          onClick={expand}
        >
          {focused === index ? <Minimize2 /> : <Maximize2 />}
        </Btn>
      </div>
      <div className="cmp-slot" style={{ width: size.w * scale, height: size.h * scale }}>
        <div
          className="cmp-screen"
          style={{
            top: size.top * scale,
            left: size.left * scale,
            width: frame.w,
            height: frame.h,
            borderRadius:
              frame.device === 'macbook' ? size.radius + 'px ' + size.radius + 'px 0 0' : size.radius,
            transform: 'scale(' + scale + ')',
          }}
        >
          <FrameView key={b.id} b={frame} assets={assets} preview load={load} />
          <Device frame={frame} />
        </div>
      </div>
    </section>
  )
}

export function CompareScreens(props: Props) {
  if (!devicesAllowed(props.d.kind)) return null
  return <Comparison key={props.d.id} {...props} />
}

function Comparison({ d, b, assets, select, close, ask }: Props) {
  const stage = useRef<HTMLDivElement>(null)
  // Comparison is a temporary view. Changing a preset never edits a board,
  // duplicates HTML, or affects another page's selected comparison sizes.
  const [plans, setPlans] = useState(() => new Map<string, Plan>())
  const plan = useMemo(() => plans.get(b.id) ?? initialPlan(b), [b, plans])
  const views = useMemo(
    () =>
      plan.choices.map((choice): Preset => {
        const preset = devicePresets.find((p) => p.w === choice)
        if (preset) return preset
        return phoneViewport({ label: 'Original', device: b.device ?? autoDevice(b), w: b.w, h: b.h })
      }),
    [plan, b],
  )
  const FamilyIcon = plan.custom ? MonitorSmartphone : families[plan.family].icon
  const [available, setAvailable] = useState({ w: 0, h: 0 })
  const [focused, setFocused] = useState<number>()
  function focusDevice(index?: number) {
    setFocused(index)
    zoom.reset()
  }
  const exit = () => (focused === undefined ? close() : focusDevice())
  const [linked, link] = useState(true)
  const pos = useRef({ id: b.id, y: 0 })
  const expected = useRef(new WeakMap<Element, number>())
  function changePlan(next: Plan) {
    setPlans((previous) => new Map(previous).set(b.id, next))
    zoom.reset()
  }
  useLayoutEffect(() => {
    const node = stage.current!
    const resize = () => setAvailable({ w: node.clientWidth, h: node.clientHeight })
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    pos.current = { id: b.id, y: 0 }
    zoom.reset()
  }, [b.id])
  // Synchronize progress instead of pixels because responsive layouts wrap
  // differently. Ignore the resulting scroll events to avoid feedback loops.
  function sync(doc: Document, init: boolean, layer?: Element) {
    const source = layer ?? doc.scrollingElement
    const id = layer?.getAttribute('data-s')
    if (!linked || !source || pos.current.id !== b.id || (layer && !id)) return
    let progress = pos.current.y
    if (!init) {
      const target = expected.current.get(source)
      expected.current.delete(source)
      if (target !== undefined && Math.abs(source.scrollTop - target) < 1) return
      const range = source.scrollHeight - source.clientHeight
      if (!range) return
      progress = source.scrollTop / range
      if (!layer) pos.current.y = progress
    }
    for (const frame of stage.current?.querySelectorAll('iframe') ?? []) {
      const dest = id
        ? frame.contentDocument?.querySelector('[data-s="' + CSS.escape(id) + '"]')
        : frame.contentDocument?.scrollingElement
      if (!dest || (init ? dest !== source : dest === source)) continue
      const distance = progress * (dest.scrollHeight - dest.clientHeight)
      if (Math.abs(dest.scrollTop - distance) < 1) continue
      dest.scrollTo({ top: distance, behavior: 'instant' })
      expected.current.set(dest, dest.scrollTop)
    }
  }
  const gap = Math.min(34, Math.max(12, available.w * 0.024))
  const sizes = views.map(outer)
  const laptops = views.every((p) => p.device === 'macbook')
  const mixed = !laptops && views.some((p) => p.device === 'macbook')
  // Every screen uses the same scale, including at Fit. A pinch always
  // preserves relative sizes and 100% is one CSS pixel per design pixel.
  const [first, second, third] = sizes
  const w = available.w
  const h = available.h
  const minWidth = Math.max(0, Math.min(118, (w - gap * 4) / 3))
  const row = {
    layout: 'row',
    width: first.w + second.w + third.w,
    height: Math.max(first.h, second.h, third.h),
    columns: 3,
    rows: 1,
  }
  // Choose whichever arrangement gives the largest readable previews.
  const arrangements = [row]
  if (laptops) {
    arrangements.push(
      {
        layout: 'pair',
        width: Math.max(first.w, second.w) + third.w,
        height: Math.max(first.h + second.h, third.h),
        columns: 2,
        rows: 2,
      },
      {
        layout: 'vertical',
        width: Math.max(first.w, second.w, third.w),
        height: first.h + second.h + third.h,
        columns: 1,
        rows: 3,
      },
    )
  }
  if (mixed && views[2].device === 'macbook') {
    arrangements.push({
      layout: 'shelf',
      width: Math.max(first.w + second.w, third.w),
      height: Math.max(first.h, second.h) + third.h,
      columns: 2,
      rows: 2,
    })
  }
  if (focused !== undefined) {
    const { w: width, h: height } = sizes[focused]
    arrangements.splice(0, arrangements.length, { layout: 'single', width, height, columns: 1, rows: 1 })
  }
  const best = arrangements
    .map((option) => {
      const labels = 38 + option.rows * 46 + gap * (option.rows - 1)
      let room = w - gap * (option.columns + 1)
      let width = option.width
      if (option === row) {
        for (const size of [...sizes].sort((a, b) => a.w - b.w).slice(0, -1)) {
          if (room * size.w >= width * minWidth) break
          room -= minWidth
          width -= size.w
        }
      }
      const fit = Math.max(0.01, Math.min(room / width, (h - labels) / option.height, 1))
      return { ...option, fit }
    })
    .sort((a, b) => b.fit - a.fit)[0]
  const { layout, fit } = best
  const zoom = useCompareZoom(stage, fit, focused, () => focusDevice())
  const { scale } = zoom
  return (
    <main
      className="compare-screens"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          exit()
        }
      }}
    >
      <header className="cmp-header">
        <Btn title="Back to edit" onClick={close}>
          <ArrowLeft />
          <span>Edit</span>
        </Btn>
        <i />
        <label className="cmp-select cmp-page">
          <span>{b.name}</span>
          <ChevronDown />
          <select value={b.id} aria-label="Compare page" onChange={(e) => select(e.target.value)}>
            {d.frames.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label className="cmp-select cmp-family">
          <FamilyIcon />
          <span>{plan.custom ? 'Custom' : families[plan.family].label}</span>
          <ChevronDown />
          <select
            aria-label="Comparison layout"
            title="Compare screen sizes"
            value={plan.custom ? 'custom' : plan.family}
            onChange={(e) => {
              const family = e.target.value as Family
              focusDevice()
              changePlan({ family, choices: [...families[family].sizes] })
            }}
          >
            {plan.custom && (
              <option value="custom" disabled>
                Custom sizes
              </option>
            )}
            {Object.entries(families).map(([key, group]) => (
              <option key={key} value={key}>
                {key === 'responsive' ? 'Phone, tablet and laptop' : group.label}
              </option>
            ))}
          </select>
        </label>
        <div className="grow" />
        <Btn title="Sync scrolling" aria-pressed={linked} onClick={() => link(!linked)}>
          {linked ? <Link2 /> : <Unlink2 />}
          <span>Sync scroll</span>
        </Btn>
        <Btn title="Ask to review" className="primary" onClick={ask}>
          <MessageCircle />
          <span>Ask to review</span>
        </Btn>
      </header>
      <div
        ref={stage}
        className="cmp-stage"
        role="region"
        tabIndex={0}
        aria-label="Device previews"
        data-pan={zoom.pannable || undefined}
        onPointerDown={(e) => {
          if (
            !zoom.pannable ||
            e.pointerType !== 'mouse' ||
            e.button !== 0 ||
            (e.target as Element).closest('button,select')
          )
            return
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' && e.currentTarget.hasPointerCapture(e.pointerId))
            e.currentTarget.scrollBy(-e.movementX, -e.movementY)
        }}
      >
        <div
          className={'cmp-row cmp-' + layout}
          style={{ gap, paddingInline: zoom.pannable ? undefined : gap }}
        >
          {views.map((preset, i) => (
            <Screen
              key={i}
              d={d}
              b={b}
              assets={assets}
              select={select}
              close={exit}
              focused={focused}
              expand={() => focusDevice(focused === i ? undefined : i)}
              index={i}
              preset={preset}
              choice={plan.choices[i]}
              scale={scale}
              zoom={zoom}
              minWidth={minWidth}
              sync={sync}
              change={(choice) =>
                changePlan({
                  family: plan.family,
                  custom: true,
                  choices: plan.choices.map((p, j) => (i === j ? choice : p)),
                })
              }
            />
          ))}
        </div>
      </div>
      <div className="cmp-controls">
        <Btn
          title="Zoom out"
          aria-keyshortcuts="-"
          disabled={scale <= zoom.minZoom}
          onClick={() => zoom.adjust(0.8)}
        >
          <Minus />
        </Btn>
        <Btn
          title="Actual size"
          className="cmp-percent"
          aria-description={Math.round(scale * 100) + '%'}
          onClick={() => zoom.adjust(0)}
        >
          {Math.round(scale * 100) + '%'}
        </Btn>
        <Btn
          title="Zoom in"
          aria-keyshortcuts="= Plus"
          disabled={scale >= zoom.maxZoom}
          onClick={() => zoom.adjust(1.25)}
        >
          <Plus />
        </Btn>
        <i />
        <Btn
          title="Fit"
          aria-keyshortcuts="Meta+0 Control+0"
          aria-pressed={zoom.fitted && focused === undefined}
          onClick={zoom.fitAll}
        >
          <Maximize />
          Fit
        </Btn>
      </div>
    </main>
  )
}
