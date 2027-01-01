import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { X } from 'lucide-react'
import { Filmstrip } from './Filmstrip'
import './timeline.css'

type Interval = [number, number]
type Marker = { id: string; at: number; body: string }
type Props = {
  comments?: Marker[]
  activeComment?: string
  onComment?: (id: string) => void
  data: string
  player: HTMLMediaElement | null
  current: number
  track?: 'audio' | 'video'
  range: Interval | undefined
  onRange: (next: Interval | undefined) => void
  onLevels?: (summary: string) => void
}

const stamp = (seconds: number) => {
  const ticks = Math.floor(seconds * 10 + 1e-6)
  return (
    Math.floor(ticks / 600) +
    ':' +
    String(Math.floor(ticks / 10) % 60).padStart(2, '0') +
    '.' +
    (ticks % 10)
  )
}

// Decode one clip at a time. Decoding cannot be aborted once handed to Web
// Audio. Bound the encoded buffer and duration before allocating either.
let queue = Promise.resolve()
async function decodeBuffer(data: string, duration: number, signal: AbortSignal) {
  const header = /^data:(?:audio|video)\/[\w.+-]+;base64,/i.exec(data.slice(0, 100))?.[0]
  if (!header || !duration || duration > 150) return
  const size =
    ((data.length - header.length) * 3) / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
  if (size <= 0 || size > 60 * 1024 * 1024) return
  signal.throwIfAborted()
  const bytes = new Uint8Array(size)
  const chunk = 256 * 1024
  for (let i = header.length, offset = 0; i < data.length; i += chunk) {
    signal.throwIfAborted()
    const encoded = data.slice(i, i + chunk)
    const target = bytes.subarray(offset) as Uint8Array & {
      setFromBase64?: (s: string) => { written: number }
    }
    if (target.setFromBase64) offset += target.setFromBase64(encoded).written
    else {
      const block = atob(encoded)
      for (let n = 0; n < block.length; n++) bytes[offset++] = block.charCodeAt(n)
    }
    if (offset % (chunk * 6) === 0) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  signal.throwIfAborted()
  const buffer = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes.buffer)
  signal.throwIfAborted()
  // With no track or a different audio/video timeline, use a time ruler.
  if (!buffer.length || !buffer.numberOfChannels || Math.abs(buffer.duration - duration) > 0.25) return
  return buffer
}

async function decode(data: string, duration: number, signal: AbortSignal) {
  const buffer = await decodeBuffer(data, duration, signal)
  if (!buffer) return
  // Keep signed extrema and energy in 1 ms buckets. The display can then
  // follow the pixel grid without retaining raw PCM or dropping short peaks.
  const period = buffer.sampleRate / 1000
  const n = Math.ceil(buffer.length / period)
  const high = new Float32Array(n),
    low = new Float32Array(n),
    power = new Float32Array(n)
  const peaks = new Float32Array(Math.ceil(n / 10))
  let max = 0
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const pcm = buffer.getChannelData(c)
    for (let i = 0; i < n; i++) {
      const start = i * period,
        end = Math.min(start + period, pcm.length)
      let top = high[i],
        bottom = low[i],
        energy = 0
      for (let j = start; j < end; j++) {
        const sample = pcm[j]
        top = Math.max(top, sample)
        bottom = Math.min(bottom, sample)
        energy += sample * sample
      }
      high[i] = top
      low[i] = bottom
      power[i] += energy / ((end - start) * buffer.numberOfChannels)
      const bin = Math.floor(i / 10)
      peaks[bin] = Math.max(peaks[bin], top, -bottom)
      max = Math.max(max, peaks[bin])
    }
  }
  return { peaks, max, high, low, power }
}
type Wave = Awaited<ReturnType<typeof decode>>

function levels(wave: Wave, range?: Interval) {
  if (!wave) return ''
  const { peaks } = wave
  const left = range ? Math.floor(range[0] * 100) : 0
  const right = range ? Math.min(peaks.length, Math.ceil(range[1] * 100)) : peaks.length
  if (left >= right) return ''
  let peak = 0,
    quiet = 0
  for (let i = left; i < right; i++) {
    peak = Math.max(peak, peaks[i])
    if (peaks[i] < 10 ** (-50 / 20)) quiet++
  }
  const scope = range ? 'Selected range' : 'Whole clip'
  const value = peak ? (20 * Math.log10(peak)).toFixed(1) + ' dBFS' : 'zero'
  return (
    scope +
    ' at 16 kHz, peak ' +
    value +
    ', ' +
    Math.round((100 * quiet) / (right - left)) +
    '% of 10 ms windows below −50 dBFS.'
  )
}

// Each polygon encloses real measurements over the same interval. The
// paler outer peaks preserve transients; the core shows sustained energy.
function envelope(wave: NonNullable<Wave>, width: number, trim: number, length: number) {
  const first = Math.max(0, Math.floor(trim * 1000))
  const span = Math.ceil((trim + length) * 1000) - first
  const columns = Math.max(1, Math.min(span, Math.round(width * (window.devicePixelRatio || 1)), 3500))
  const normal = 30 / Math.max(0.05, wave.max)
  const top: string[] = [],
    bottom: string[] = [],
    coreTop: string[] = [],
    coreBottom: string[] = []
  for (let i = 0; i < columns; i++) {
    const left = first + Math.floor((i * span) / columns)
    const right = Math.min(first + Math.floor(((i + 1) * span) / columns), wave.high.length)
    let up = 0,
      down = 0,
      sum = 0
    for (let j = left; j < right; j++) {
      up = Math.max(up, wave.high[j])
      down = Math.max(down, -wave.low[j])
      sum += wave.power[j]
    }
    const rms = Math.sqrt(sum / Math.max(1, right - left))
    const x = i + 0.5 + ' '
    top.push(x + (32 - up * normal).toFixed(2))
    bottom.push(x + (32 + down * normal).toFixed(2))
    coreTop.push(x + (32 - Math.min(rms, up) * normal).toFixed(2))
    coreBottom.push(x + (32 + Math.min(rms, down) * normal).toFixed(2))
  }
  const polygon = (a: string[], b: string[]) =>
    'M0 32L' + a.join(' ') + ' ' + columns + ' 32 ' + b.reverse().join(' ') + 'Z'
  return { columns, peak: polygon(top, bottom), core: polygon(coreTop, coreBottom) }
}

function useMeasuredWidth<T extends Element>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const resize = new ResizeObserver(([entry]) =>
      setWidth(Math.max(1, Math.round(entry.contentRect.width))),
    )
    resize.observe(node)
    return () => resize.disconnect()
  }, [])
  return [ref, width] as const
}
const Waveform = memo(function Waveform({
  wave,
  trim,
  length,
  mixed = false,
}: {
  wave: NonNullable<Wave>
  trim: number
  length: number
  mixed?: boolean
}) {
  const [ref, width] = useMeasuredWidth<SVGSVGElement>()
  const { columns, peak, core } = useMemo(
    () => envelope(wave, width, trim, length),
    [wave, width, trim, length],
  )
  const shape = (
    <>
      <path className="mq-envelope" d={peak} />
      <path className="mq-energy" d={core} />
    </>
  )
  return (
    <svg
      ref={ref}
      className="mq-amplitude"
      viewBox={'0 0 ' + columns + ' 64'}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <g>{shape}</g>
      {!mixed && <g className="mq-progress">{shape}</g>}
    </svg>
  )
})

function clock(seconds: number, digits: number) {
  const units = 10 ** digits
  const ticks = Math.round(seconds * units)
  return (
    Math.floor(ticks / units / 60) +
    ':' +
    String(Math.floor(ticks / units) % 60).padStart(2, '0') +
    (digits ? '.' + String(ticks % units).padStart(digits, '0') : '')
  )
}

// Keep true timestamps anchored to the scale even when adjacent pins need
// to move apart. Dense sets continue on the next line instead of covering one another.
function marks(comments: Marker[], duration: number, width: number) {
  if (!duration) return []
  const ordered = comments
    .filter((c) => Number.isFinite(c.at) && c.at >= 0 && c.at <= duration + 0.001)
    .sort((a, b) => a.at - b.at)
  const rows = Math.max(1, Math.ceil(ordered.length / Math.max(1, Math.floor(width / 20))))
  const layout = ordered.map((comment, i) => {
    const anchor = Math.min(1, comment.at / duration) * width
    return { comment, anchor, x: Math.max(9, anchor), row: i % rows }
  })
  for (let i = rows; i < layout.length; i++) layout[i].x = Math.max(layout[i].x, layout[i - rows].x + 20)
  for (let i = layout.length - 1; i >= 0; i--)
    layout[i].x = Math.min(layout[i].x, layout[i + rows] ? layout[i + rows].x - 20 : width - 9)
  return layout
}

const Ruler = memo(function Ruler({
  duration,
  width,
  markers,
}: {
  duration: number
  width: number
  markers: ReturnType<typeof marks>
}) {
  if (!duration) return null
  const target = (duration * 72) / width
  const step =
    [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1800, 3600].find(
      (n) => n >= target,
    ) ?? Math.ceil(target / 3600) * 3600
  const decimals = step < 0.1 ? 2 : step < 1 ? 1 : 0
  const ticks = []
  let last = -100
  for (let i = 0; (i * step) / 5 <= duration + 1e-6; i++) {
    const x = ((i * step) / 5 / duration) * width
    const major = i % 5 === 0
    const label = clock((i * step) / 5, decimals)
    const start = Math.min(x + 4, width - label.length * 6 - 3)
    const visible =
      major &&
      start > last + 18 &&
      !markers.some((m) => m.row === 0 && m.x > start - 14 && m.x < start + label.length * 6 + 14)
    if (visible) last = start + label.length * 6
    ticks.push(
      <i key={i} className={major ? 'mq-major' : undefined} style={{ left: x }}>
        {visible && <span style={{ left: start - x }}>{label}</span>}
      </i>,
    )
  }
  return (
    <div className="mq-ruler" aria-hidden="true">
      {ticks}
    </div>
  )
})
const noComments: Marker[] = []

function useWave(data: string, duration: number) {
  const [wave, setWave] = useState<Wave>()
  const [pending, setPending] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    setWave(undefined)
    setPending(true)
    if (data && duration)
      queue = queue.then(async () => {
        if (controller.signal.aborted) return
        const result = await decode(data, duration, controller.signal).catch(() => undefined)
        if (controller.signal.aborted) return
        setWave(result)
        setPending(false)
      })
    return () => controller.abort()
  }, [data, duration])
  return { wave, pending }
}

// Cache only compact peak data alongside the immutable chat preview. A
// timeline needs high/low/power at 1 ms resolution, the chat player doesn't.
export type AudioSource = { data: string }
type Peaks = Pick<NonNullable<Wave>, 'peaks' | 'max'>
const chatPeaks = new WeakMap<AudioSource, Peaks>()

async function measurePeaks(source: AudioSource, duration: number, signal: AbortSignal) {
  const buffer = await decodeBuffer(source.data, duration, signal)
  if (!buffer) return
  const stride = buffer.sampleRate / 100
  const peaks = new Float32Array(Math.ceil(buffer.length / stride))
  let max = 0
  let started = performance.now()
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel)
    for (let i = 0; i < peaks.length; i++) {
      const end = Math.min((i + 1) * stride, samples.length)
      let peak = peaks[i]
      for (let j = i * stride; j < end; j++) peak = Math.max(peak, Math.abs(samples[j]))
      peaks[i] = peak
      max = Math.max(max, peak)
      if (i % 512 === 0 && performance.now() - started > 5) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        signal.throwIfAborted()
        started = performance.now()
      }
    }
  }
  return { peaks, max }
}

function useChatPeaks(source: AudioSource, duration: number) {
  const [wave, setWave] = useState(() => chatPeaks.get(source))
  useEffect(() => {
    if (!duration) return
    const cached = chatPeaks.get(source)
    if (cached) return setWave(cached)
    const controller = new AbortController()
    const { signal } = controller
    queue = queue.then(async () => {
      if (signal.aborted) return
      const result =
        chatPeaks.get(source) ?? (await measurePeaks(source, duration, signal).catch(() => undefined))
      if (!result || signal.aborted) return
      chatPeaks.set(source, result)
      setWave(result)
    })
    return () => controller.abort()
  }, [source, duration])
  return wave
}

// Render both layers with a single path each instead of hundreds of SVG
// elements. Stroke caps keep each bar round at every slider width.
export const AudioBars = memo(function AudioBars({
  source,
  duration,
}: {
  source: AudioSource
  duration: number
}) {
  const wave = useChatPeaks(source, duration)
  const [ref, width] = useMeasuredWidth<SVGSVGElement>()
  const count = Math.max(1, Math.floor(width / 4))
  const viewBox = '0 0 ' + count * 4 + ' 32'
  let bars = ''
  for (let i = 0; i < count; i++) {
    let peak = 0
    if (wave?.max) {
      const step = wave.peaks.length / count
      for (let j = Math.floor(i * step); j < Math.ceil((i + 1) * step); j++)
        peak = Math.max(peak, wave.peaks[j] || 0)
      peak /= wave.max
    }
    const half = 0.5 + peak * 14
    bars += 'M' + (i * 4 + 2) + ' ' + (16 - half).toFixed(2) + 'V' + (16 + half).toFixed(2)
  }
  const path = <path d={bars} strokeWidth={2} strokeLinecap="round" />
  return (
    <>
      <svg ref={ref} viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true">
        {path}
      </svg>
      <svg viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true">
        {path}
      </svg>
    </>
  )
})

export function TrackWave({
  data,
  duration,
  trim,
  length,
}: {
  data: string
  duration: number
  trim: number
  length: number
}) {
  const { wave } = useWave(data, duration)
  return wave?.max ? <Waveform wave={wave} trim={trim} length={length} mixed /> : null
}

export function MediaTimeline({
  data,
  player,
  current,
  range,
  track,
  onRange,
  onLevels,
  comments = noComments,
  activeComment,
  onComment,
}: Props) {
  const [root, width] = useMeasuredWidth<HTMLDivElement>()
  const media = useRef<HTMLMediaElement | null>(null)
  const [film, setFilm] = useState(false)
  const guide = useRef<HTMLSpanElement>(null)
  const drag = useRef<{
    id: number
    x: number
    start: number
    scrub: boolean
    initial?: Interval
    selecting: boolean
  } | null>(null)
  const [duration, setDuration] = useState(0)
  const [position, setPosition] = useState(current)
  const { wave, pending } = useWave(data, duration)
  useLayoutEffect(() => {
    // When the player's ref is assigned in this same commit, its initial prop
    // is null. Resolve only the media element in this result panel.
    const element =
      player ??
      root.current?.closest('.mq-content')?.querySelector<HTMLMediaElement>('.mq-player :is(audio,video)')
    if (!element) return
    media.current = element
    setFilm(element instanceof HTMLVideoElement && !!root.current?.closest('.mq-video-stage'))
    let frame = 0
    function sync() {
      if (!element) return
      setDuration(Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0)
      setPosition(element.currentTime)
      cancelAnimationFrame(frame)
      if (!element.paused && !element.ended) frame = requestAnimationFrame(sync)
    }
    const events = [
      'loadedmetadata',
      'durationchange',
      'play',
      'pause',
      'seeking',
      'seeked',
      'timeupdate',
      'ended',
    ]
    for (const event of events) element.addEventListener(event, sync)
    sync()
    return () => {
      media.current = null
      cancelAnimationFrame(frame)
      for (const event of events) element.removeEventListener(event, sync)
    }
  }, [player, data])
  useEffect(() => {
    setPosition(current)
  }, [current])
  const markers = useMemo(() => marks(comments, duration, width), [comments, duration, width])
  const summary = useMemo(() => levels(wave, range), [wave, range])
  useEffect(() => {
    onLevels?.(summary)
  }, [onLevels, summary, range])
  const state = pending ? 'loading' : !wave ? 'ruler' : wave.max ? 'ready' : 'silent'
  const clamp = (n: number) => Math.max(0, Math.min(duration, n))
  const at = clamp(position)
  const percent = (n: number) => (duration ? (100 * clamp(n)) / duration : 0) + '%'
  const seek = (n: number) => {
    const el = media.current
    if (!el || !duration) return
    el.pause()
    el.currentTime = clamp(n)
    setPosition(el.currentTime)
  }
  function timeFor(e: Pick<PointerEvent<HTMLDivElement>, 'currentTarget' | 'clientX'>) {
    const box = e.currentTarget.getBoundingClientRect()
    const time = ((e.clientX - box.left) / box.width) * duration
    // Display and store the same millisecond. Preserve the final frame if the
    // real media length happens to include a fraction of a millisecond.
    return clamp(film && time < duration ? Math.round(time * 1000) / 1000 : time)
  }
  // The hover guide is independent of playback. Don't re-render the timeline
  // or seek the movie while the pointer is simply travelling over the ruler.
  function hover(e: PointerEvent<HTMLDivElement>, time: number) {
    const node = guide.current
    if (!node || !duration || e.pointerType === 'touch') return
    const x = (width * time) / duration
    const center = Math.min(width - 34, Math.max(34, x))
    node.style.left = percent(time)
    node.style.setProperty('--label-offset', center - x + 'px')
    node.dataset.time = clock(time, 3)
    node.hidden = false
    const handle = range && range.some((t) => (Math.abs(t - time) * width) / duration < 7)
    e.currentTarget.style.cursor = handle ? 'ew-resize' : 'crosshair'
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (!duration || !e.isPrimary || e.button !== 0 || drag.current) return
    // Let native pointer focus distinguish direct manipulation from keyboard
    // navigation, so the focus ring doesn't compete with range handles.
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const time = timeFor(e)
    const left = range ? Math.abs(time - range[0]) : Infinity
    const right = range ? Math.abs(time - range[1]) : Infinity
    const handle = Math.min(left, right) < (duration * 7) / el.clientWidth
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      start: handle && range ? range[left < right ? 1 : 0] : time,
      scrub: e.shiftKey || (film && !handle && e.clientY - el.getBoundingClientRect().top < 15),
      initial: range,
      selecting: false,
    }
    if (guide.current) guide.current.hidden = true
    seek(time)
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return hover(e, timeFor(e))
    if (d.id !== e.pointerId) return
    const time = timeFor(e)
    if (!d.selecting && Math.abs(e.clientX - d.x) < 3) return
    d.selecting = true
    seek(time)
    if (!d.scrub && Math.abs(time - d.start) >= Math.min(film ? 0.05 : 0.1, duration))
      onRange([Math.min(time, d.start), Math.max(time, d.start)])
  }
  function markIn() {
    if (at < duration) onRange([at, range && range[1] > at ? range[1] : duration])
  }
  function markOut() {
    if (at > 0) onRange([range && range[0] < at ? range[0] : 0, at])
  }
  function clear() {
    onRange(undefined)
    root.current?.querySelector<HTMLElement>('.mq-track')?.focus({ preventScroll: true })
  }
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || !duration) return
    const step = e.shiftKey ? 1 : film ? 1 / 30 : 0.1
    switch (e.key.toLowerCase()) {
      case 'arrowleft':
      case 'arrowdown':
        seek(at - step)
        break
      case 'arrowright':
      case 'arrowup':
        seek(at + step)
        break
      case 'home':
        seek(0)
        break
      case 'end':
        seek(duration)
        break
      case 'i':
        markIn()
        break
      case 'o':
        markOut()
        break
      case 'escape':
        if (!range) return
        clear()
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div
      ref={root}
      className="mq-timeline"
      data-track={range && track}
      data-wave={state}
      data-film={film || undefined}
      onKeyDown={key}
    >
      {markers.length > 0 && (
        <div className="mq-markers" style={{ height: 18 * (1 + Math.max(...markers.map((m) => m.row))) }}>
          {markers.map(({ comment, anchor, x, row }) => {
            const label = 'Comment at ' + clock(comment.at, 3) + ' · ' + comment.body.trim().slice(0, 160)
            return (
              <button
                key={comment.id}
                type="button"
                className="mq-comment-marker"
                data-comment-id={comment.id}
                aria-label={label}
                title={label}
                aria-pressed={activeComment === comment.id}
                style={{ left: x - 9, bottom: row * 18 }}
                onClick={() => onComment?.(comment.id)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                  e.preventDefault()
                  e.stopPropagation()
                  const next =
                    e.key === 'ArrowRight'
                      ? e.currentTarget.nextElementSibling
                      : e.currentTarget.previousElementSibling
                  if (next instanceof HTMLElement) next.focus()
                }}
              >
                <svg width="18" height="18" aria-hidden="true">
                  <path
                    d={'M9 10L' + (anchor - x + 9) + ' ' + (17 + row * 18)}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.25"
                  />
                  <rect x="2" y="1" width="14" height="12" rx="4" />
                  <path
                    d="M6 5.5h6M6 8.5h4"
                    fill="none"
                    stroke="white"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            )
          })}
        </div>
      )}
      <div
        className="mq-track"
        style={{ '--mq-at': percent(at) } as React.CSSProperties}
        tabIndex={duration ? 0 : -1}
        role="slider"
        aria-label="Playback position"
        aria-valuenow={at}
        aria-valuetext={film ? clock(at, 3) : stamp(at)}
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-disabled={!duration}
        aria-keyshortcuts="ArrowLeft ArrowRight Home End I O Escape"
        aria-description={
          'Click to seek, drag to select, Shift-drag to scrub. I and O mark a range, Escape clears it.' +
          (film ? ' Double-click a selection to play it.' : '')
        }
        title={
          film
            ? undefined
            : 'Click to seek · Drag to select · Shift-drag to scrub · I and O set range boundaries'
        }
        onDoubleClick={
          film
            ? (e) => {
                const el = media.current
                if (!el || !duration) return
                const t = timeFor(e)
                if (range && t >= range[0] && t <= range[1]) seek(range[0])
                else if (range) onRange(undefined)
                void el.play().catch(() => {
                  /* Keep native playback controls available. */
                })
              }
            : undefined
        }
        onPointerDown={down}
        onPointerMove={move}
        onPointerLeave={() => {
          if (guide.current) guide.current.hidden = true
        }}
        onPointerUp={(e) => {
          move(e)
          drag.current = null
        }}
        onPointerCancel={() => {
          if (drag.current) onRange(drag.current.initial)
          drag.current = null
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      >
        <Ruler width={width} duration={duration} markers={markers} />
        {film && <Filmstrip data={data} />}
        <div className="mq-signal">
          {wave?.max ? <Waveform wave={wave} trim={0} length={duration} /> : null}
        </div>
        {range && (
          <span
            className="mq-selection"
            style={{ left: percent(range[0]), width: percent(range[1] - range[0]) }}
          />
        )}
        {film && <span ref={guide} hidden className="mq-hover-guide" aria-hidden="true" />}
        <span className="mq-playhead" style={{ left: percent(at) }} />
      </div>
      {!film && (
        <div className="mq-readout">
          <time>
            {stamp(at)} <span>/ {duration ? stamp(duration) : '–:––'}</span>
          </time>
          {range ? (
            <span className="mq-range">
              {stamp(range[0])} – {stamp(range[1])}
              <button type="button" aria-label="Clear range" title="Clear range" onClick={clear}>
                <X size={12} />
              </button>
            </span>
          ) : (
            <span className="mq-hint">{duration ? 'Drag to select a range' : 'Waiting for duration'}</span>
          )}
          <button
            type="button"
            disabled={!duration || at >= duration}
            title="Mark in (I)"
            aria-label="Mark in"
            onClick={markIn}
          >
            In <kbd>I</kbd>
          </button>
          <button
            type="button"
            disabled={at <= 0}
            title="Mark out (O)"
            aria-label="Mark out"
            onClick={markOut}
          >
            Out <kbd>O</kbd>
          </button>
        </div>
      )}
    </div>
  )
}
