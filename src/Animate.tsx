import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  Activity,
  ArrowUpFromLine,
  Blend,
  Clapperboard,
  Maximize,
  MoveRight,
  Play,
  Repeat2,
  Square,
  Trash2,
  Waves,
  X,
} from 'lucide-react'
import { inline } from './Canvas'
import { clamp, inspectHTML, getElement } from './html'
import { isLocked } from './layers'
import type { Board } from './model'
import { fail, notice } from './store'
import { Btn } from './ui'
import './animate.css'

const effects = [
  { name: 'Fade', icon: Blend, frame: { opacity: '0' }, ms: 600, cycle: false },
  { name: 'Lift', icon: ArrowUpFromLine, frame: { translate: '0 24px' }, ms: 600, cycle: false },
  { name: 'Slide', icon: MoveRight, frame: { translate: '-40px 0' }, ms: 650, cycle: false },
  { name: 'Scale', icon: Maximize, frame: { scale: '.84' }, ms: 550, cycle: false },
  { name: 'Float', icon: Waves, frame: { translate: '0 -14px' }, ms: 2400, cycle: true },
  { name: 'Pulse', icon: Activity, frame: { scale: '1.06' }, ms: 1400, cycle: true },
]
type Effect = (typeof effects)[number]
type Motion = { effect: Effect; ms: number; delay: number; repeat: boolean }
type Props = { b: Board; id: string }

function allowSpace(e: KeyboardEvent) {
  if (e.code === 'Space') e.stopPropagation()
}

function read(value?: string): Motion | undefined {
  const match = /^sfx-([a-z]+)-(\d{1,5})-(\d{1,5})-(loop|once)$/.exec(value ?? '')
  if (!match) return
  const effect = effects.find((e) => e.name.toLowerCase() === match[1])
  const ms = +match[2],
    delay = +match[3]
  if (effect && ms >= 100 && ms <= 20000 && delay <= 20000)
    return { effect, ms, delay, repeat: match[4] === 'loop' }
}
function nameFor({ effect, ms, delay, repeat }: Motion) {
  return ['sfx', effect.name.toLowerCase(), ms, delay, repeat ? 'loop' : 'once'].join('-')
}
function timing({ effect, repeat }: Motion) {
  return {
    easing: effect.cycle || repeat ? 'ease-in-out' : 'cubic-bezier(.16,.76,.35,1)',
    direction: repeat && !effect.cycle ? 'alternate' : 'normal',
    composite: effect.name === 'Fade' ? 'replace' : 'add',
  } as const
}

// A single scoped rule per combination of preset and timing. Duplicated
// elements can share it until either copy is edited independently.
function css(config: Motion) {
  const { ms, delay, repeat, effect } = config
  const name = nameFor(config)
  const { easing, direction, composite } = timing(config)
  const [property, value] = Object.entries(effect.frame)[0]
  return `@media (prefers-reduced-motion:no-preference){@keyframes ${name}{${effect.cycle ? '50%' : 'from'}{${property}:${value}}}html:not([data-s-editing]) [data-s-effect="${name}"]{animation:${name} ${ms}ms ${easing} ${delay}ms ${repeat ? 'infinite' : 1} ${direction} backwards!important;animation-composition:${composite}!important}}`
}

function write(node: HTMLElement, next?: Motion) {
  const doc = node.ownerDocument
  const old = read(node.dataset.sEffect)
  if (old) {
    node.removeAttribute('data-s-effect')
    const name = nameFor(old)
    if (!doc.querySelector('[data-s-effect="' + name + '"]')) {
      const style = doc.head.querySelector('style[data-s-effect-rule="' + name + '"]')
      if (style?.textContent === css(old)) style.remove()
    }
  }
  if (!next) return
  const name = nameFor(next)
  node.dataset.sEffect = name
  if (!doc.head.querySelector('style[data-s-effect-rule="' + name + '"]')) {
    const rule = doc.createElement('style')
    rule.dataset.sEffectRule = name
    rule.textContent = css(next)
    doc.head.append(rule)
  }
}

function frameFor(b: Board) {
  return document.querySelector<HTMLIFrameElement>(
    '.canvas .board[data-frame="' + CSS.escape(b.id) + '"] iframe',
  )
}
function frameElement(b: Board, id: string) {
  const frame = frameFor(b)
  return frame?.contentDocument && getElement(frame.contentDocument, id)
}
function Timing({
  label,
  ms,
  min,
  set,
}: {
  label: string
  ms: number
  min: number
  set: (ms: number) => void
}) {
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (field.current !== document.activeElement && field.current) field.current.value = String(ms / 1000)
  }, [ms])
  return (
    <label>
      {label}
      <span>
        <input
          ref={field}
          type="number"
          min={min / 1000}
          max={20}
          step="0.05"
          aria-label={label + ' in seconds'}
          defaultValue={ms / 1000}
          onChange={(e) => {
            const value = e.currentTarget.valueAsNumber
            if (Number.isFinite(value)) set(clamp(Math.round(value * 1000), min, 20000))
          }}
          onBlur={(e) => {
            e.currentTarget.value = String(ms / 1000)
          }}
        />
        s
      </span>
    </label>
  )
}

function Options({
  b,
  id,
  anchor,
  close,
  saved,
}: {
  anchor: RefObject<HTMLButtonElement | null>
  close: (restore: boolean) => void
  saved?: Motion
} & Props) {
  const [config, update] = useState<Motion>(
    saved ?? { effect: effects[0], ms: effects[0].ms, delay: 0, repeat: false },
  )
  const [playing, setPlaying] = useState(false)
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [existing] = useState(() => {
    const layer = frameElement(b, id)
    const name = layer && layer.ownerDocument.defaultView?.getComputedStyle(layer).animationName
    return name && name !== 'none' && name !== layer?.dataset.sEffect
  })
  const pop = useRef<HTMLDivElement>(null)
  const preview = useRef<Animation | null>(null)
  function stop() {
    preview.current?.cancel()
    preview.current = null
    setPlaying(false)
  }
  function change(patch: Partial<Motion>) {
    stop()
    update((v) => ({ ...v, ...patch }))
  }
  function play() {
    const node = frameElement(b, id)
    if (!node || isLocked(node)) return notice('Select an unlocked layer to preview it.')
    const { effect, delay, ms, repeat } = config
    const a = node.animate([{ ...effect.frame, offset: effect.cycle ? 0.5 : 0 }], {
      id: 'sorolla-user-preview',
      ...timing(config),
      duration: ms,
      delay,
      iterations: repeat ? 2 : 1,
      fill: 'backwards',
    })
    preview.current = a
    setPlaying(true)
    a.onfinish = () => {
      if (preview.current === a) stop()
    }
  }
  function save(next?: Motion) {
    stop()
    try {
      inline(b, id, (node) => write(node, next))
      close(true)
    } catch (e) {
      fail(e)
    }
  }
  useLayoutEffect(() => {
    const panel = pop.current!,
      trigger = anchor.current!
    const main = trigger.closest('main')!
    const inspector = trigger.closest('.inspector')!
    const place = () => {
      const at = trigger.getBoundingClientRect()
      const area = main.getBoundingClientRect()
      const side = inspector.getBoundingClientRect().left - panel.offsetWidth - 10
      // Fit beside the inspector, or over it when the canvas is narrow.
      const left = side >= area.left + 8 ? side : area.right - panel.offsetWidth - 10
      panel.style.maxHeight = Math.max(100, area.height - 60) + 'px'
      const top = clamp(
        at.y + at.height / 2 - panel.offsetHeight / 2,
        area.top + 50,
        area.bottom - panel.offsetHeight - 10,
      )
      panel.style.left = Math.round(left) + 'px'
      panel.style.top = Math.round(top) + 'px'
      panel.style.transformOrigin = 'right center'
    }
    const observer = new ResizeObserver(place)
    observer.observe(main)
    observer.observe(trigger)
    observer.observe(panel)
    inspector.addEventListener('scroll', place)
    place()
    panel.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
    function outside(e: Event) {
      if (!panel.contains(e.target as Node) && !trigger.contains(e.target as Node)) close(false)
    }
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    function motion() {
      stop()
      setReduced(mq.matches)
    }
    mq.addEventListener('change', motion)
    window.addEventListener('resize', place)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      preview.current?.cancel()
      observer.disconnect()
      inspector.removeEventListener('scroll', place)
      mq.removeEventListener('change', motion)
      window.removeEventListener('resize', place)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [])
  return createPortal(
    <div
      ref={pop}
      className={'popover animation-picker' + (playing ? ' playing' : '')}
      role="dialog"
      aria-label="Animation"
      onKeyUp={allowSpace}
      onKeyDown={(e) => {
        allowSpace(e)
        const target = e.target as HTMLElement
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close(true)
        } else if (target instanceof HTMLInputElement && target.type === 'number' && e.key === 'Enter') {
          e.preventDefault()
          target.blur()
          save(config)
        } else if (target.closest('.animation-grid') && e.key.startsWith('Arrow')) {
          e.preventDefault()
          e.stopPropagation()
          const buttons = [...pop.current!.querySelectorAll<HTMLButtonElement>('.animation-grid button')]
          const step =
            e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? 3 : -3
          buttons[
            (buttons.indexOf(target as HTMLButtonElement) + step + buttons.length) % buttons.length
          ].focus()
        }
      }}
    >
      <header>
        <b>Animation</b>
        <Btn title="Close animation options" onClick={() => close(true)}>
          <X />
        </Btn>
      </header>
      <div className="animation-grid">
        {effects.map((effect) => (
          <Btn
            key={effect.name}
            title={effect.name}
            aria-pressed={config.effect === effect}
            onClick={() => change({ effect, ms: effect.ms, repeat: effect.cycle })}
          >
            <effect.icon />
            {effect.name}
          </Btn>
        ))}
      </div>
      <div className="animation-timing">
        <Timing label="Duration" ms={config.ms} min={100} set={(ms) => change({ ms })} />
        <Timing label="Delay" ms={config.delay} min={0} set={(delay) => change({ delay })} />
      </div>
      <label className="animation-repeat">
        <Repeat2 />
        Repeat
        <input
          aria-label="Repeat animation"
          type="checkbox"
          checked={config.repeat}
          onChange={(e) => change({ repeat: e.currentTarget.checked })}
        />
      </label>
      {existing && <p>This effect replaces the layer’s existing animation during playback.</p>}
      {reduced && <p>Reduced motion is on. Playback is paused.</p>}
      <footer>
        {saved && (
          <Btn title="Remove animation" onClick={() => save()}>
            <Trash2 />
          </Btn>
        )}
        <div className="grow" />
        <Btn
          title={playing ? 'Stop preview' : 'Preview animation'}
          disabled={reduced}
          onClick={playing ? stop : play}
        >
          {playing ? <Square /> : <Play />}
          {playing ? 'Stop' : 'Preview'}
        </Btn>
        <Btn title="Apply animation" className="primary" onClick={() => save(config)}>
          Apply
        </Btn>
      </footer>
    </div>,
    document.body,
  )
}

export function Animate({ b, id }: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const node = useMemo(() => getElement(inspectHTML(b.html), id), [b.html, id])
  const saved = read(node?.dataset.sEffect)
  if (!node || isLocked(node)) return null
  return (
    <>
      <button
        ref={trigger}
        title="Layer effects"
        aria-label="Layer effects"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={'animate-layer' + (saved ? ' animated' : '')}
        onKeyDown={allowSpace}
        onKeyUp={allowSpace}
        onClick={() => setOpen(!open)}
      >
        <Clapperboard />
        <span>Layer effects</span>
      </button>
      {open && (
        <Options
          b={b}
          id={id}
          anchor={trigger}
          saved={saved}
          close={(restore) => {
            setOpen(false)
            if (restore) trigger.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </>
  )
}
