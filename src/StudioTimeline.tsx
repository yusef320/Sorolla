import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  AudioLines,
  Copy,
  Crop,
  Eye,
  EyeOff,
  FileUp,
  Film,
  Headphones,
  LoaderCircle,
  Paperclip,
  Pause,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Square,
  StepBack,
  StepForward,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { Btn, Menu } from './ui'
import { Filmstrip } from './Filmstrip'
import { TrackWave } from './MediaTimeline'
import { rememberDuration } from './VideoMixer'
import { OverlayControls } from './VideoCaptions'
import { cutPlan } from './film-plan'
import { cutFilm, stopFilmEdit, useFilmBusy } from './film-session'
import { current, fail, notice, update, useEditorDB } from './store'
import {
  commentTime,
  mediaTitles,
  type AudioLayer,
  type MediaJob,
  type VideoAdjustments,
  type VideoBlock,
} from './media-types'
import {
  MAX_SOURCE_AUDIO_BLOCKS,
  MAX_VIDEO_BLOCKS,
  MIN_BLOCK,
  activeSourceAudioAt,
  cutSpanFromBlocks,
  effectiveSourceAudio,
  effectiveVideoBlocks,
  hasAdjustments,
  normalizeAdjustments,
  roundTime,
  splitBlockAt,
  splitMixLayerAt,
  timelineDuration,
} from './video-timeline-model'
import './film-transport.css'
import './studio-timeline.css'

type Interval = [number, number]
type Selection =
  | { kind: 'video'; id: string }
  | { kind: 'sourceAudio'; id: string }
  | { kind: 'mix'; id: string }
  | undefined

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

// Only a changed level is worth reading on the clip itself.
const level = (clip: { volume: number; muted: boolean }) =>
  clip.muted ? ' · Muted' : clip.volume === 1 ? '' : ' · ' + Math.round(clip.volume * 100) + '%'

function shortClock(seconds: number, digits = 1) {
  const factor = 10 ** digits
  const ticks = Math.round(seconds * factor)
  const mins = Math.floor(ticks / factor / 60)
  const secs = Math.floor(ticks / factor) % 60
  return (
    mins +
    ':' +
    String(secs).padStart(2, '0') +
    (digits ? '.' + String(ticks % factor).padStart(digits, '0') : '')
  )
}

function useMixPlayback(
  player: HTMLVideoElement,
  layer: AudioLayer,
  solo: boolean,
  previewVolume: number,
  stop: () => void,
) {
  const audio = useRef<HTMLAudioElement>(null)
  const latest = useRef({ layer, stop })
  latest.current = { layer, stop }
  useEffect(() => {
    const el = audio.current
    if (!el) return
    el.volume = clamp(layer.volume, 0, 1) * previewVolume
    el.muted = layer.muted
  }, [layer.volume, layer.muted, previewVolume])
  useEffect(() => {
    const el = audio.current
    if (!el) return
    let frame = 0,
      live = true,
      failed = false,
      waiting = false
    const play = () => {
      if (!el.paused || failed) return
      void el.play().catch((e) => {
        if (!live || e?.name === 'AbortError') return
        failed = true
        if (solo) latest.current.stop()
      })
    }
    function sync() {
      if (!live || !el) return
      cancelAnimationFrame(frame)
      const { layer: l } = latest.current
      if (solo) {
        if (el.ended || el.currentTime >= l.trim + l.duration) {
          latest.current.stop()
          return
        }
        frame = requestAnimationFrame(sync)
        return
      }
      const relative = player.currentTime - l.start
      const active = relative >= 0 && relative < l.duration
      const advancing =
        !player.paused && !player.ended && !waiting && !player.seeking && player.readyState >= 2
      if (!active || !advancing) el.pause()
      if (el.readyState >= 1) {
        const position = clamp(l.trim + clamp(relative, 0, l.duration), 0, el.duration)
        if (Math.abs(position - el.currentTime) > (advancing ? 0.075 : 0.005)) el.currentTime = position
        if (advancing && active) {
          el.playbackRate = player.playbackRate
          if (!el.ended) play()
        }
      }
      if (advancing) frame = requestAnimationFrame(sync)
    }
    const resume = () => {
      waiting = false
      failed = false
      sync()
    }
    const stall = () => {
      waiting = true
      sync()
    }
    const cancelSolo = () => {
      if (solo) latest.current.stop()
    }
    const events = ['pause', 'timeupdate', 'seeking', 'seeked', 'ended', 'ratechange']
    if (solo) {
      player.pause()
      el.playbackRate = 1
      el.currentTime = latest.current.layer.trim
      play()
      player.addEventListener('play', cancelSolo)
      player.addEventListener('seeking', cancelSolo)
    } else {
      for (const event of events) player.addEventListener(event, sync)
      player.addEventListener('waiting', stall)
      player.addEventListener('playing', resume)
      el.addEventListener('loadedmetadata', sync)
    }
    sync()
    return () => {
      live = false
      cancelAnimationFrame(frame)
      el.pause()
      for (const event of events) player.removeEventListener(event, sync)
      player.removeEventListener('waiting', stall)
      player.removeEventListener('playing', resume)
      player.removeEventListener('play', cancelSolo)
      player.removeEventListener('seeking', cancelSolo)
      el.removeEventListener('loadedmetadata', sync)
    }
  }, [player, solo, layer.start, layer.trim, layer.duration])
  return audio
}

function MixTrackRow({
  layer,
  source,
  index,
  total,
  player,
  previewVolume,
  selected,
  solo,
  onSelect,
  onSolo,
  onPatch,
  onRemove,
  onTrimOrMove,
}: {
  layer: AudioLayer
  source?: MediaJob
  index: number
  total: number
  player: HTMLVideoElement
  previewVolume: number
  selected: boolean
  solo: boolean
  onSelect: () => void
  onSolo: (play: boolean) => void
  onPatch: (patch: Partial<AudioLayer>, draft?: boolean) => void
  onRemove: () => void
  onTrimOrMove: (e: PointerEvent<HTMLElement>, mode: 'move' | 'left' | 'right', maxSource: number) => void
}) {
  const [data, setData] = useState('')
  const [sourceDuration, setSourceDuration] = useState(source?.duration ?? 0)
  const audio = useMixPlayback(player, layer, solo, previewVolume, () => onSolo(false))
  const name =
    source?.local?.name ||
    (source
      ? source.prompt.length > 26
        ? source.prompt.slice(0, 26) + '…'
        : source.prompt
      : 'Audio ' + (index + 1))

  useEffect(() => {
    let live = true
    if (source) {
      void window.studio
        .readMedia(source.id)
        .then((res) => {
          if (live && /^data:audio\/(mpeg|mp4|wav);base64,/.test(res)) setData(res)
        })
        .catch(() => {})
    }
    return () => {
      live = false
    }
  }, [source?.id])

  const leftPct = (layer.start / total) * 100
  const widthPct = Math.max(1.2, (layer.duration / total) * 100)
  const volScale = layer.muted ? 0.2 : Math.max(0.18, layer.volume)

  return (
    <div className="st-row st-row-mix" data-muted={layer.muted || undefined}>
      <audio
        hidden
        ref={audio}
        preload="auto"
        src={data || undefined}
        onLoadedMetadata={(e) => {
          const secs = e.currentTarget.duration
          if (!Number.isFinite(secs) || secs <= 0) return
          setSourceDuration(secs)
          if (source) rememberDuration(source, secs)
        }}
      />
      <div className="st-header">
        <span className="st-track-name" title={name}>
          {source?.kind === 'speech' ? 'Voice' : source?.kind === 'music' ? 'Music' : 'Sound'}
        </span>
        <div className="st-header-actions">
          <Btn
            title={solo ? 'Stop solo' : 'Solo track'}
            aria-pressed={solo}
            disabled={!sourceDuration}
            onClick={() => onSolo(!solo)}
          >
            {solo ? <Pause size={12} /> : <Headphones size={12} />}
          </Btn>
          <Btn
            title={layer.muted ? 'Unmute track' : 'Mute track'}
            aria-pressed={layer.muted}
            onClick={() => onPatch({ muted: !layer.muted })}
          >
            {layer.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
          </Btn>
        </div>
      </div>
      <div className="st-lane">
        <div
          className="st-block st-block-mix"
          role="button"
          tabIndex={0}
          aria-label={'Audio block ' + name}
          aria-pressed={selected}
          data-selected={selected || undefined}
          data-muted={layer.muted || undefined}
          style={{ left: leftPct + '%', width: widthPct + '%' }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.stopPropagation()
            onSelect()
            onTrimOrMove(e, 'move', sourceDuration || layer.trim + layer.duration)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect()
            } else if (e.key === 'Backspace' || e.key === 'Delete') {
              e.preventDefault()
              onRemove()
            }
          }}
        >
          <span
            className="st-handle st-handle-l"
            onPointerDown={(e) => {
              e.stopPropagation()
              onSelect()
              onTrimOrMove(e, 'left', sourceDuration || layer.trim + layer.duration)
            }}
          />
          <div className="st-wave-wrap" style={{ transform: `scaleY(${volScale})` }}>
            {data && sourceDuration > 0 && (
              <TrackWave data={data} duration={sourceDuration} trim={layer.trim} length={layer.duration} />
            )}
          </div>
          <span className="st-block-label">
            {name}
            {level(layer)}
          </span>
          <span
            className="st-handle st-handle-r"
            onPointerDown={(e) => {
              e.stopPropagation()
              onSelect()
              onTrimOrMove(e, 'right', sourceDuration || layer.trim + layer.duration)
            }}
          />
        </div>
      </div>
    </div>
  )
}

function AdjustPopover({
  adjust,
  onChange,
  onReset,
}: {
  adjust: VideoAdjustments
  onChange: (patch: Partial<VideoAdjustments>, draft?: boolean) => void
  onReset: () => void
}) {
  const modified = hasAdjustments(adjust)
  const sliders: {
    key: keyof VideoAdjustments
    label: string
    min: number
    max: number
    step: number
    def: number
    format: (v: number) => string
  }[] = [
    {
      key: 'brightness',
      label: 'Brightness',
      min: -0.5,
      max: 0.5,
      step: 0.01,
      def: 0,
      format: (v) => (v > 0 ? '+' : '') + Math.round(v * 100) + '%',
    },
    {
      key: 'contrast',
      label: 'Contrast',
      min: 0.25,
      max: 2,
      step: 0.01,
      def: 1,
      format: (v) => Math.round(v * 100) + '%',
    },
    {
      key: 'saturation',
      label: 'Saturation',
      min: 0,
      max: 2,
      step: 0.01,
      def: 1,
      format: (v) => Math.round(v * 100) + '%',
    },
    {
      key: 'exposure',
      label: 'Exposure',
      min: -1,
      max: 1,
      step: 0.02,
      def: 0,
      format: (v) => (v > 0 ? '+' : '') + v.toFixed(2),
    },
  ]
  return (
    <div className="st-adjust-pop" onClick={(e) => e.stopPropagation()}>
      <div className="st-adjust-head">
        <strong>Look & color</strong>
        <Btn title="Reset adjustments" disabled={!modified} onClick={onReset}>
          <RotateCcw size={12} />
          Reset
        </Btn>
      </div>
      {sliders.map((s) => (
        <label key={s.key} className="st-adjust-row">
          <span>{s.label}</span>
          <input
            type="range"
            aria-label={s.label}
            min={s.min}
            max={s.max}
            step={s.step}
            value={adjust[s.key]}
            onDoubleClick={() => onChange({ [s.key]: s.def })}
            onChange={(e) => onChange({ [s.key]: Number(e.target.value) }, true)}
            onPointerUp={(e) => onChange({ [s.key]: Number((e.currentTarget as HTMLInputElement).value) })}
          />
          <output>{s.format(adjust[s.key])}</output>
        </label>
      ))}
    </div>
  )
}

export function StudioTimeline({
  job,
  data,
  player,
  previewVolume,
  range,
  onRange,
  activeCaption,
  onSelectCaption,
  activeComment,
  onComment,
  importMedia,
  onGenerateAudio,
  onAttachRange,
  attaching,
  commentsButton,
  undoCut,
  redoCut,
}: {
  job: MediaJob
  data: string
  player: HTMLVideoElement
  previewVolume?: number
  range?: Interval
  onRange: (next?: Interval) => void
  activeCaption?: string
  onSelectCaption: (id?: string) => void
  activeComment?: string
  onComment?: (id: string) => void
  importMedia: () => Promise<MediaJob | undefined>
  onGenerateAudio: () => void
  onAttachRange: () => void
  attaching: boolean
  commentsButton: ReactNode
  undoCut?: () => void
  redoCut?: () => void
}) {
  const { w } = current(useEditorDB())
  const busy = useFilmBusy(job.id)
  const [playing, setPlaying] = useState(!player.paused)
  const [playhead, setPlayhead] = useState(player.currentTime)
  const [selected, setSelected] = useState<Selection>()
  const [solo, setSolo] = useState<string>()
  const [adding, setAdding] = useState(false)
  const [laneWidth, setLaneWidth] = useState(640)
  const lanesRef = useRef<HTMLDivElement>(null)
  const clockRef = useRef<HTMLTimeElement>(null)
  const hoverRef = useRef<HTMLSpanElement>(null)
  const rulerDrag = useRef<{
    id: number
    x: number
    start: number
    selecting: boolean
    scrubOnly: boolean
  } | null>(null)
  const blockDrag = useRef<{
    kind: 'video' | 'sourceAudio' | 'mix'
    id: string
    mode: 'move' | 'left' | 'right'
    x: number
    width: number
    origStart: number
    origTrim: number
    origDuration: number
    maxSource: number
  } | null>(null)

  const total = timelineDuration(job)
  const videoBlocks = effectiveVideoBlocks(job)
  const sourceAudioBlocks = effectiveSourceAudio(job)
  const mixLayers = job.mix ?? []
  const captions = job.overlays ?? []
  const adjust = normalizeAdjustments(job.adjust)
  const adjusted = hasAdjustments(job.adjust)

  const audioChoices = (w.media ?? []).filter(
    (j) => j.design === job.design && j.stage === 'ready' && ['music', 'speech', 'sound'].includes(j.kind),
  )
  const videoChoices = (w.media ?? []).filter(
    (j) => j.design === job.design && j.stage === 'ready' && j.kind === 'video' && j.duration > 0,
  )

  const change = (fn: (target: MediaJob) => void, draft = false) =>
    update((state) => {
      const { w: space, d } = current(state)
      const target = space.media?.find((j) => j.id === job.id && j.design === d.id)
      if (target) fn(target)
    }, draft)

  // Measure lanes width for crisp ruler tick spacing
  useLayoutEffect(() => {
    const el = lanesRef.current
    if (!el) return
    const obs = new ResizeObserver(([entry]) =>
      setLaneWidth(Math.max(120, Math.round(entry.contentRect.width))),
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // Keep playhead & sourceAudio volume/mute live-synced during playback
  const tick = useEffectEvent(() => {
    const t = player.currentTime
    if (clockRef.current) clockRef.current.textContent = shortClock(t, 2)
    setPlayhead(t)
    const activeAudio = activeSourceAudioAt(job, t)
    const masterPreview = previewVolume ?? 1
    if (!activeAudio || activeAudio.muted || activeAudio.volume <= 0) {
      if (!player.muted) player.muted = true
    } else {
      if (player.muted) player.muted = false
      const targetVol = clamp(activeAudio.volume, 0, 1) * masterPreview
      if (Math.abs(player.volume - targetVol) > 0.005) player.volume = targetVol
    }
    if (range && !player.paused && t >= range[1]) {
      player.pause()
      player.currentTime = range[1]
    }
  })

  useEffect(() => {
    let raf = 0
    function loop() {
      cancelAnimationFrame(raf)
      tick()
      if (!player.paused) raf = requestAnimationFrame(loop)
    }
    function sync() {
      setPlaying(!player.paused)
      loop()
    }
    const events = ['playing', 'pause', 'seeking', 'seeked', 'timeupdate', 'ended']
    for (const ev of events) player.addEventListener(ev, sync)
    sync()
    return () => {
      cancelAnimationFrame(raf)
      for (const ev of events) player.removeEventListener(ev, sync)
    }
  }, [player])

  // Also re-sync source audio volume immediately when user adjusts sliders while paused/playing
  useEffect(() => {
    tick()
  }, [job.sourceAudio, job.sourceVolume, job.sourceMuted, previewVolume])

  // Clear selection if selected block no longer exists
  useEffect(() => {
    if (!selected) return
    if (selected.kind === 'video' && !videoBlocks.some((b) => b.id === selected.id)) setSelected(undefined)
    if (selected.kind === 'sourceAudio' && !sourceAudioBlocks.some((b) => b.id === selected.id))
      setSelected(undefined)
    if (selected.kind === 'mix' && !mixLayers.some((b) => b.id === selected.id)) setSelected(undefined)
  }, [selected, videoBlocks, sourceAudioBlocks, mixLayers])

  // One thing is edited at a time: a clip or a caption, never both.
  const pickClip = useEffectEvent(() => {
    if (selected && activeCaption) onSelectCaption(undefined)
  })
  useEffect(() => pickClip(), [selected])
  useEffect(() => {
    if (activeCaption) setSelected(undefined)
  }, [activeCaption])

  function togglePlay() {
    if (!player.paused) return player.pause()
    if (range && (player.currentTime < range[0] || player.currentTime >= range[1] - 0.001))
      player.currentTime = range[0]
    else if (player.ended) player.currentTime = 0
    void player.play().catch((err) => {
      if (err.name !== 'AbortError') fail(err)
    })
  }

  function step(delta: number) {
    player.pause()
    player.currentTime = clamp(player.currentTime + delta, 0, player.duration || total)
  }

  function seekTo(t: number) {
    player.pause()
    player.currentTime = clamp(roundTime(t), 0, player.duration || total)
    setPlayhead(player.currentTime)
  }

  // Split the selected block (or the block under the playhead) at the current playhead!
  function splitAtPlayhead(explicitKind?: 'video' | 'sourceAudio' | 'mix') {
    player.pause()
    const at = roundTime(player.currentTime)
    const targetKind = explicitKind ?? selected?.kind

    if (targetKind === 'sourceAudio') {
      const blocks = sourceAudioBlocks.map((b) => ({ ...b }))
      const hit =
        (selected?.kind === 'sourceAudio' && blocks.find((b) => b.id === selected.id)) ||
        blocks.find((b) => at > b.start + MIN_BLOCK && at < b.start + b.duration - MIN_BLOCK)
      if (!hit) return notice('Move the playhead inside the audio block to split it.')
      const next = splitBlockAt(blocks, hit.id, at, MAX_SOURCE_AUDIO_BLOCKS)
      if (!next) return notice('Move the playhead further from the block edge to split.')
      change((j) => {
        j.sourceAudio = next
      })
      const right = next.find((b) => Math.abs(b.start - at) < 0.01)
      if (right) setSelected({ kind: 'sourceAudio', id: right.id })
      return
    }

    if (targetKind === 'mix' && selected?.kind === 'mix') {
      const next = splitMixLayerAt(
        mixLayers.map((l) => ({ ...l })),
        selected.id,
        at,
      )
      if (!next) return notice('Move the playhead inside the audio track to split it.')
      change((j) => {
        j.mix = next
      })
      const right = next.find((b) => Math.abs(b.start - at) < 0.01)
      if (right) setSelected({ kind: 'mix', id: right.id })
      return
    }

    if (targetKind === 'video') {
      const blocks = videoBlocks.map((b) => ({ ...b }))
      const hit =
        (selected?.kind === 'video' && blocks.find((b) => b.id === selected.id)) ||
        blocks.find((b) => at > b.start + MIN_BLOCK && at < b.start + b.duration - MIN_BLOCK)
      if (!hit) return notice('Move the playhead inside a video block to split it.')
      const next = splitBlockAt(blocks, hit.id, at, MAX_VIDEO_BLOCKS)
      if (!next) return notice('Move the playhead further from the block edge to split.')
      change((j) => {
        j.clips = next
      })
      const right = next.find((b) => Math.abs(b.start - at) < 0.01)
      if (right) setSelected({ kind: 'video', id: right.id })
      return
    }

    // No block selected: split BOTH video and source audio cleanly into independent blocks at playhead!
    const vBlocks = videoBlocks.map((b) => ({ ...b }))
    const aBlocks = sourceAudioBlocks.map((b) => ({ ...b }))
    const vHit = vBlocks.find((b) => at > b.start + MIN_BLOCK && at < b.start + b.duration - MIN_BLOCK)
    const aHit = aBlocks.find((b) => at > b.start + MIN_BLOCK && at < b.start + b.duration - MIN_BLOCK)
    const vNext = vHit ? splitBlockAt(vBlocks, vHit.id, at, MAX_VIDEO_BLOCKS) : null
    const aNext = aHit ? splitBlockAt(aBlocks, aHit.id, at, MAX_SOURCE_AUDIO_BLOCKS) : null
    if (!vNext && !aNext) return notice('Move the playhead inside a block to split it.')
    change((j) => {
      if (vNext) j.clips = vNext
      if (aNext) j.sourceAudio = aNext
    })
  }

  function deleteSelectedBlock() {
    if (!selected) return
    if (selected.kind === 'sourceAudio') {
      const next = sourceAudioBlocks.filter((b) => b.id !== selected.id)
      change((j) => {
        j.sourceAudio = next
      })
      setSelected(undefined)
      return
    }
    if (selected.kind === 'mix') {
      change((j) => {
        j.mix = (j.mix ?? []).filter((l) => l.id !== selected.id)
      })
      setSelected(undefined)
      return
    }
    if (selected.kind === 'video') {
      if (videoBlocks.length <= 1) {
        notice('Split the video or add another clip before removing a video block.')
        return
      }
      const next = videoBlocks.filter((b) => b.id !== selected.id)
      change((j) => {
        j.clips = next
      })
      setSelected(undefined)
    }
  }

  function cutAudioOnlyRange() {
    if (!range) return
    const [start, end] = range
    change((j) => {
      j.sourceAudio = cutSpanFromBlocks(
        effectiveSourceAudio(j).map((b) => ({ ...b })),
        start,
        end,
        MAX_SOURCE_AUDIO_BLOCKS,
      )
      if (j.mix?.length) {
        j.mix = cutSpanFromBlocks(
          j.mix.map((l) => ({ ...l })),
          start,
          end,
          8,
        )
      }
    })
    onRange(undefined)
    notice('Cut audio from ' + shortClock(start) + ' to ' + shortClock(end) + ' (video unchanged).')
  }

  function cutVideoOnlyRange() {
    if (!range) return
    const [start, end] = range
    const next = cutSpanFromBlocks(
      videoBlocks.map((b) => ({ ...b })),
      start,
      end,
      MAX_VIDEO_BLOCKS,
    )
    if (!next.length) return notice('Keep at least one video block on the timeline.')
    change((j) => {
      j.clips = next
    })
    onRange(undefined)
    notice('Cut video from ' + shortClock(start) + ' to ' + shortClock(end) + ' (audio unchanged).')
  }

  async function cutBothRange(trim: boolean) {
    if (!range || busy) return
    player.pause()
    try {
      const plan = cutPlan(job, range, trim)
      await cutFilm(plan)
      onRange(undefined)
    } catch (e) {
      fail(e)
    }
  }

  function addVideoClip(source: MediaJob) {
    if (source.kind !== 'video' || !source.duration) return
    const blocks = videoBlocks.map((b) => ({ ...b }))
    if (blocks.length >= MAX_VIDEO_BLOCKS) return notice('Maximum 32 video blocks reached.')
    const start = roundTime(blocks.reduce((max, b) => Math.max(max, b.start + b.duration), 0))
    const block: VideoBlock = {
      id: crypto.randomUUID(),
      source: source.id,
      start,
      trim: 0,
      duration: roundTime(source.duration),
    }
    change((j) => {
      j.clips = [...blocks, block]
    })
    setSelected({ kind: 'video', id: block.id })
    notice('Added video block at ' + shortClock(start) + '.')
  }

  function addAudioClip(source: MediaJob) {
    if (source.kind === 'video' || source.kind === 'image') return
    if (mixLayers.length >= 8) return notice('Maximum 8 added audio tracks reached.')
    const start = roundTime(range?.[0] ?? (total - player.currentTime > 0.1 ? player.currentTime : 0))
    const maxLen = (range?.[1] ?? total) - start
    const length = roundTime(Math.min(maxLen, source.duration || maxLen))
    if (!Number.isFinite(length) || length < MIN_BLOCK) return
    const id = crypto.randomUUID()
    change((j) => {
      j.mix ??= []
      j.mix.push({ id, source: source.id, start, trim: 0, duration: length, volume: 1, muted: false })
    })
    setSelected({ kind: 'mix', id })
  }

  // Keyboard shortcuts
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const target = e.target as Element
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.ctrlKey ||
      e.altKey ||
      document.fullscreenElement ||
      target.closest?.('input,textarea,select,[contenteditable],.sidebar,.cp-chat,[role=dialog]') ||
      document.querySelector('.veil,.popover,.vm-popover,.layer-menu')
    )
      return
    const k = e.key.toLowerCase()
    if (e.metaKey) {
      if (k !== 'z' || busy) return
      const move = e.shiftKey ? redoCut : undoCut
      if (!move) return
      move()
    } else if (k === ' ') {
      if (e.repeat || target.closest?.('button:not(.st-play)')) return
      togglePlay()
    } else if (k === 's' && !e.repeat) {
      splitAtPlayhead()
    } else if (k === 'arrowleft' || k === 'arrowright') {
      step((k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30))
    } else if (k === 'i' || k === 'o') {
      player.pause()
      const t = player.currentTime
      const other = k === 'i' ? range?.[1] : range?.[0]
      if (k === 'i' && total - t >= MIN_BLOCK) onRange([t, other && other > t + MIN_BLOCK ? other : total])
      else if (k === 'o' && t >= MIN_BLOCK) onRange([other && other < t - MIN_BLOCK ? other : 0, t])
    } else if (k === 'escape') {
      if (range) onRange(undefined)
      else if (selected) setSelected(undefined)
      else return
    } else if ((k === 'delete' || k === 'backspace') && !e.repeat) {
      if (selected) deleteSelectedBlock()
      else if (range) void cutBothRange(false)
      else return
    } else return
    e.preventDefault()
  })
  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Pointer scrubbing & range selection across the timeline surface
  function timeFromPointer(clientX: number) {
    const rect = lanesRef.current?.getBoundingClientRect()
    if (!rect || !rect.width) return 0
    return clamp(roundTime(((clientX - rect.left) / rect.width) * total), 0, total)
  }

  function startScrub(e: PointerEvent<HTMLDivElement>, scrubOnly = false) {
    if (e.button !== 0 || !e.isPrimary) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const t = timeFromPointer(e.clientX)
    rulerDrag.current = { id: e.pointerId, x: e.clientX, start: t, selecting: false, scrubOnly }
    seekTo(t)
    if (!scrubOnly) setSelected(undefined)
  }

  function moveScrub(e: PointerEvent<HTMLDivElement>) {
    const t = timeFromPointer(e.clientX)
    if (hoverRef.current && e.pointerType !== 'touch') {
      hoverRef.current.style.left = (t / total) * 100 + '%'
      hoverRef.current.dataset.time = shortClock(t, 2)
      hoverRef.current.hidden = false
    }
    const d = rulerDrag.current
    if (!d || d.id !== e.pointerId) return
    if (!d.selecting && Math.abs(e.clientX - d.x) < 4) return
    d.selecting = true
    seekTo(t)
    if (!d.scrubOnly && Math.abs(t - d.start) >= MIN_BLOCK) {
      onRange([Math.min(t, d.start), Math.max(t, d.start)])
    }
  }

  function endScrub(e: PointerEvent<HTMLDivElement>) {
    if (rulerDrag.current?.id === e.pointerId) rulerDrag.current = null
  }

  // Block drag / trim handles
  function startBlockDrag(
    kind: 'video' | 'sourceAudio' | 'mix',
    id: string,
    origStart: number,
    origTrim: number,
    origDuration: number,
    maxSource: number,
    mode: 'move' | 'left' | 'right',
    e: PointerEvent<HTMLElement>,
  ) {
    const width = lanesRef.current?.getBoundingClientRect().width || 640
    e.currentTarget.setPointerCapture(e.pointerId)
    blockDrag.current = {
      kind,
      id,
      mode,
      x: e.clientX,
      width,
      origStart,
      origTrim,
      origDuration,
      maxSource,
    }
  }

  function onGlobalPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = blockDrag.current
    if (!d) return
    const delta = ((e.clientX - d.x) / d.width) * total
    if (Math.abs(delta) < 0.005) return

    let nextStart = d.origStart
    let nextTrim = d.origTrim
    let nextDuration = d.origDuration

    if (d.mode === 'move') {
      nextStart = roundTime(clamp(d.origStart + delta, 0, Math.max(0, total - d.origDuration)))
    } else if (d.mode === 'left') {
      const minDelta = Math.max(-d.origStart, -d.origTrim)
      const maxDelta = d.origDuration - MIN_BLOCK
      const clamped = clamp(delta, minDelta, maxDelta)
      nextStart = roundTime(d.origStart + clamped)
      nextTrim = roundTime(d.origTrim + clamped)
      nextDuration = roundTime(d.origDuration - clamped)
    } else {
      const maxDur = Math.max(MIN_BLOCK, d.maxSource - d.origTrim)
      nextDuration = roundTime(clamp(d.origDuration + delta, MIN_BLOCK, maxDur))
    }

    change((j) => {
      if (d.kind === 'video') {
        const list = (j.clips ?? effectiveVideoBlocks(j)).map((b) => ({ ...b }))
        const item = list.find((b) => b.id === d.id)
        if (item) {
          item.start = nextStart
          item.trim = nextTrim
          item.duration = nextDuration
        }
        j.clips = list
      } else if (d.kind === 'sourceAudio') {
        const list = (j.sourceAudio ?? effectiveSourceAudio(j)).map((b) => ({ ...b }))
        const item = list.find((b) => b.id === d.id)
        if (item) {
          item.start = nextStart
          item.trim = nextTrim
          item.duration = nextDuration
        }
        j.sourceAudio = list
      } else {
        const item = j.mix?.find((l) => l.id === d.id)
        if (item) {
          item.start = nextStart
          item.trim = nextTrim
          item.duration = nextDuration
        }
      }
    }, true)
  }

  function onGlobalPointerUp() {
    if (!blockDrag.current) return
    blockDrag.current = null
    // Commit final state to undo history
    change(() => {})
  }

  // Ruler ticks
  const ticks = useMemo(() => {
    const target = (total * 80) / laneWidth
    const step =
      [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60].find((n) => n >= target) ?? Math.ceil(target / 60) * 60
    const digits = step < 1 ? 1 : 0
    const list: { pct: number; label?: string; major: boolean }[] = []
    for (let i = 0; (i * step) / 4 <= total + 1e-6; i++) {
      const sec = (i * step) / 4
      const major = i % 4 === 0
      list.push({
        pct: (sec / total) * 100,
        major,
        // A label needs room before the end of the ruler.
        label: major && (1 - sec / total) * laneWidth > 36 ? shortClock(sec, digits) : undefined,
      })
    }
    return list
  }, [total, laneWidth])

  // Selected block details for contextual inspector bar
  const selectedVideo =
    selected?.kind === 'video' ? videoBlocks.find((b) => b.id === selected.id) : undefined
  const selectedSourceAudio =
    selected?.kind === 'sourceAudio' ? sourceAudioBlocks.find((b) => b.id === selected.id) : undefined
  const selectedMix = selected?.kind === 'mix' ? mixLayers.find((b) => b.id === selected.id) : undefined

  const allSourceMuted =
    sourceAudioBlocks.length === 0 || sourceAudioBlocks.every((b) => b.muted || b.volume <= 0)
  const splitTitle = selectedSourceAudio
    ? 'Split audio block'
    : selectedMix
      ? 'Split audio track'
      : selectedVideo
        ? 'Split video block'
        : 'Split at playhead'

  const pct = (t: number) => clamp((t / total) * 100, 0, 100) + '%'

  return (
    <div
      className="studio-timeline"
      onPointerMove={onGlobalPointerMove}
      onPointerUp={onGlobalPointerUp}
      onPointerCancel={onGlobalPointerUp}
    >
      {/* Transport */}
      <div className="st-bar" role="group" aria-label="Video playback">
        <div className="st-bar-left">
          <div className="ft-time st-clock">
            <time ref={clockRef}>{shortClock(playhead, 2)}</time>
            <span aria-hidden="true">/</span>
            <span>{shortClock(total, 2)}</span>
          </div>
        </div>

        <div className="st-playback" role="group" aria-label="Playback controls">
          <Btn title="Step backward" aria-keyshortcuts="ArrowLeft" onClick={() => step(-1 / 30)}>
            <StepBack size={15} />
          </Btn>
          <Btn
            title={playing ? 'Pause' : 'Play'}
            aria-keyshortcuts="Space"
            className="st-play"
            onClick={togglePlay}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              {playing ? (
                <>
                  <rect x="6" y="4.5" width="4.5" height="15" rx="1.6" />
                  <rect x="13.5" y="4.5" width="4.5" height="15" rx="1.6" />
                </>
              ) : (
                <path d="M6.5 5.6c0-1.9 1.5-2.8 3.2-1.8l9.2 5.4c1.7 1 1.7 2.6 0 3.6l-9.2 5.4c-1.7 1-3.2.1-3.2-1.8Z" />
              )}
            </svg>
          </Btn>
          <Btn title="Step forward" aria-keyshortcuts="ArrowRight" onClick={() => step(1 / 30)}>
            <StepForward size={15} />
          </Btn>
        </div>

        <div className="st-bar-right">
          <Btn
            title={range ? 'Attach range' : 'Attach frame'}
            aria-description={range ? 'Attach selected range to chat' : 'Attach current frame to chat'}
            disabled={attaching}
            onClick={onAttachRange}
          >
            <Paperclip size={14} />
            <span>{range ? 'Attach range' : 'Attach'}</span>
          </Btn>
          {commentsButton}
        </div>
      </div>

      {/* Editing tools stay put. Controls for the selection appear beside them,
          so choosing a clip never moves the timeline or resizes the picture. */}
      <div className="st-edit">
        <div className="st-tools" role="group" aria-label="Editing tools">
          <Btn title={splitTitle} aria-keyshortcuts="S" onClick={() => splitAtPlayhead()}>
            <Scissors size={14} />
            <span>Split</span>
          </Btn>
          <Menu
            title="Look and color adjustments"
            up
            trigger={
              <span className="st-tool-trigger" data-active={adjusted || undefined}>
                <SlidersHorizontal size={14} />
                <span>Adjust</span>
              </span>
            }
          >
            {() => (
              <AdjustPopover
                adjust={adjust}
                onChange={(patch, draft) =>
                  change((j) => {
                    const next = normalizeAdjustments({ ...normalizeAdjustments(j.adjust), ...patch })
                    if (hasAdjustments(next)) j.adjust = next
                    else delete j.adjust
                  }, draft)
                }
                onReset={() =>
                  change((j) => {
                    delete j.adjust
                  })
                }
              />
            )}
          </Menu>

          <Menu
            title="Add audio track"
            up
            trigger={
              <span className="st-tool-trigger">
                <AudioLines size={14} />
                <span>{adding ? 'Importing…' : 'Audio'}</span>
              </span>
            }
          >
            {(hide) => (
              <>
                <Btn
                  title="Import audio track"
                  disabled={adding}
                  onClick={async () => {
                    hide()
                    setAdding(true)
                    player.pause()
                    try {
                      const source = await importMedia()
                      if (source) {
                        if (source.kind === 'video') addVideoClip(source)
                        else addAudioClip(source)
                      }
                    } finally {
                      setAdding(false)
                    }
                  }}
                >
                  <FileUp size={15} />
                  Import audio…
                </Btn>
                <Btn
                  title="Generate audio"
                  onClick={() => {
                    hide()
                    onGenerateAudio()
                  }}
                >
                  <AudioLines size={15} />
                  Generate audio in chat
                </Btn>
                {audioChoices.length > 0 && (
                  <b className="menu-head">{range ? 'Add to selection' : 'Add at playhead'}</b>
                )}
                {audioChoices.map((j) => (
                  <Btn
                    key={j.id}
                    title={j.prompt}
                    onClick={() => {
                      hide()
                      addAudioClip(j)
                    }}
                  >
                    <AudioLines size={14} />
                    <span>{j.local?.name ?? j.prompt}</span>
                  </Btn>
                ))}
              </>
            )}
          </Menu>

          {!activeCaption && (
            <OverlayControls
              job={job}
              player={player}
              current={playhead}
              active={activeCaption}
              select={onSelectCaption}
              range={range}
            />
          )}
          {activeCaption && (
            <Btn title="Close text editor" aria-pressed="true" onClick={() => onSelectCaption(undefined)}>
              <Type size={14} />
              <span>Text</span>
            </Btn>
          )}
        </div>
        {(busy || range || selectedVideo || selectedSourceAudio || selectedMix) && (
          <div className="st-context" role="region" aria-label="Selection controls">
            {busy ? (
              <>
                <span className="st-badge">
                  <LoaderCircle className="cp-spin" size={13} />
                  Rendering clip…
                </span>
                <Btn title="Cancel video edit" onClick={() => void stopFilmEdit(job.id).catch(fail)}>
                  <Square size={12} fill="currentColor" />
                  Cancel
                </Btn>
              </>
            ) : selectedSourceAudio ? (
              <>
                <span className="st-badge">
                  {shortClock(selectedSourceAudio.start)}–
                  {shortClock(selectedSourceAudio.start + selectedSourceAudio.duration)}
                </span>
                <div className="st-vol-control">
                  <Btn
                    title={selectedSourceAudio.muted ? 'Unmute audio block' : 'Mute audio block'}
                    aria-pressed={selectedSourceAudio.muted}
                    onClick={() =>
                      change((j) => {
                        const list = (j.sourceAudio ?? effectiveSourceAudio(j)).map((b) => ({ ...b }))
                        const item = list.find((b) => b.id === selectedSourceAudio.id)
                        if (item) item.muted = !item.muted
                        j.sourceAudio = list
                      })
                    }
                  >
                    {selectedSourceAudio.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  </Btn>
                  <input
                    type="range"
                    aria-label="Audio block volume"
                    min={0}
                    max={100}
                    value={Math.round(selectedSourceAudio.volume * 100)}
                    style={
                      {
                        '--fill': (selectedSourceAudio.muted ? 0 : selectedSourceAudio.volume * 100) + '%',
                      } as CSSProperties
                    }
                    onChange={(e) => {
                      const vol = Number(e.target.value) / 100
                      change((j) => {
                        const list = (j.sourceAudio ?? effectiveSourceAudio(j)).map((b) => ({ ...b }))
                        const item = list.find((b) => b.id === selectedSourceAudio.id)
                        if (item) {
                          item.volume = vol
                          if (vol > 0 && item.muted) item.muted = false
                        }
                        j.sourceAudio = list
                      }, true)
                    }}
                  />
                  <output>
                    {selectedSourceAudio.muted
                      ? 'Muted'
                      : Math.round(selectedSourceAudio.volume * 100) + '%'}
                  </output>
                </div>
                <Btn title="Cut audio block" onClick={deleteSelectedBlock}>
                  <Trash2 size={13} />
                  Delete
                </Btn>
                <Btn title="Clear selection" onClick={() => setSelected(undefined)}>
                  <X size={13} />
                </Btn>
              </>
            ) : selectedMix ? (
              <>
                <span className="st-badge">
                  {shortClock(selectedMix.start)}–{shortClock(selectedMix.start + selectedMix.duration)}
                </span>
                <div className="st-vol-control">
                  <Btn
                    title={selectedMix.muted ? 'Unmute track' : 'Mute track'}
                    aria-pressed={selectedMix.muted}
                    onClick={() =>
                      change((j) => {
                        const item = j.mix?.find((l) => l.id === selectedMix.id)
                        if (item) item.muted = !item.muted
                      })
                    }
                  >
                    {selectedMix.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  </Btn>
                  <input
                    type="range"
                    aria-label="Track volume"
                    min={0}
                    max={100}
                    value={Math.round(selectedMix.volume * 100)}
                    style={
                      {
                        '--fill': (selectedMix.muted ? 0 : selectedMix.volume * 100) + '%',
                      } as CSSProperties
                    }
                    onChange={(e) => {
                      const vol = Number(e.target.value) / 100
                      change((j) => {
                        const item = j.mix?.find((l) => l.id === selectedMix.id)
                        if (item) {
                          item.volume = vol
                          if (vol > 0 && item.muted) item.muted = false
                        }
                      }, true)
                    }}
                  />
                  <output>
                    {selectedMix.muted ? 'Muted' : Math.round(selectedMix.volume * 100) + '%'}
                  </output>
                </div>
                <Btn title="Remove audio block" onClick={deleteSelectedBlock}>
                  <Trash2 size={13} />
                  Delete
                </Btn>
                <Btn title="Clear selection" onClick={() => setSelected(undefined)}>
                  <X size={13} />
                </Btn>
              </>
            ) : selectedVideo ? (
              <>
                <span className="st-badge">
                  {shortClock(selectedVideo.start)}–
                  {shortClock(selectedVideo.start + selectedVideo.duration)}
                </span>
                <Btn
                  title="Duplicate video block"
                  onClick={() => {
                    const blocks = videoBlocks.map((b) => ({ ...b }))
                    if (blocks.length >= MAX_VIDEO_BLOCKS) return
                    const end = roundTime(blocks.reduce((m, b) => Math.max(m, b.start + b.duration), 0))
                    const copy: VideoBlock = { ...selectedVideo, id: crypto.randomUUID(), start: end }
                    change((j) => {
                      j.clips = [...blocks, copy]
                    })
                    setSelected({ kind: 'video', id: copy.id })
                  }}
                >
                  <Copy size={13} />
                  Duplicate
                </Btn>
                <Btn
                  title={selectedVideo.hidden ? 'Show video block' : 'Hide video block'}
                  onClick={() =>
                    change((j) => {
                      const list = (j.clips ?? effectiveVideoBlocks(j)).map((b) => ({ ...b }))
                      const item = list.find((b) => b.id === selectedVideo.id)
                      if (item) item.hidden = !item.hidden
                      j.clips = list
                    })
                  }
                >
                  {selectedVideo.hidden ? <Eye size={13} /> : <EyeOff size={13} />}
                  {selectedVideo.hidden ? 'Show' : 'Hide'}
                </Btn>
                <Btn
                  title="Cut video block"

                  disabled={videoBlocks.length <= 1}
                  onClick={deleteSelectedBlock}
                >
                  <Trash2 size={13} />
                  Delete
                </Btn>
                <Btn title="Clear selection" onClick={() => setSelected(undefined)}>
                  <X size={13} />
                </Btn>
              </>
            ) : range ? (
              <>
                <span className="st-badge">
                  {shortClock(range[0])}–{shortClock(range[1])} ({Number((range[1] - range[0]).toFixed(2))}
                  s)
                </span>
                <Btn title="Cut audio only (keep video)" onClick={cutAudioOnlyRange}>
                  <VolumeX size={13} />
                  Cut audio
                </Btn>
                <Btn title="Cut video only (keep audio)" onClick={cutVideoOnlyRange}>
                  <EyeOff size={13} />
                  Cut video
                </Btn>
                <Btn title="Cut both video and audio" onClick={() => void cutBothRange(false)}>
                  <Scissors size={13} />
                  Cut both
                </Btn>
                <Btn title="Keep only selected range" onClick={() => void cutBothRange(true)}>
                  <Crop size={13} />
                  Keep
                </Btn>
                <Btn title="Clear range" onClick={() => onRange(undefined)}>
                  <X size={13} />
                </Btn>
              </>
            ) : null}
          </div>
        )}
      </div>

      {activeCaption && (
        <div className="st-caption-panel">
          <OverlayControls
            job={job}
            player={player}
            current={playhead}
            active={activeCaption}
            select={onSelectCaption}
            range={range}
          />
        </div>
      )}

      {/* Tracks */}
      <div className="st-grid">
        {/* Ruler Row */}
        <div className="st-row st-row-ruler">
          <div className="st-header" />
          <div
            ref={lanesRef}
            className="st-ruler"
            role="slider"
            tabIndex={0}
            aria-label="Timeline playhead"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={playhead}
            aria-valuetext={commentTime(playhead)}
            onPointerDown={(e) => startScrub(e, false)}
            onPointerMove={moveScrub}
            onPointerUp={endScrub}
            onPointerCancel={endScrub}
            onPointerLeave={() => {
              if (hoverRef.current) hoverRef.current.hidden = true
            }}
          >
            {ticks.map((t, i) => (
              <i key={i} className={t.major ? 'st-major' : undefined} style={{ left: t.pct + '%' }}>
                {t.label && <span>{t.label}</span>}
              </i>
            ))}
            {(job.comments ?? []).map((note) => (
              <button
                key={note.id}
                type="button"
                className="st-comment-dot"
                data-active={activeComment === note.id || undefined}
                style={{ left: pct(note.at) }}
                title={'Comment at ' + shortClock(note.at) + ' · ' + note.body}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onComment?.(note.id)
                }}
              />
            ))}
            <span ref={hoverRef} hidden className="st-hover-pill" aria-hidden="true" />
          </div>
        </div>

        {/* Overlay Playhead & Range across all track lanes */}
        <div className="st-tracks-body">
          <div className="st-overlay-layer" aria-hidden="true">
            {range && (
              <div
                className="st-range-shade"
                style={{
                  left: pct(range[0]),
                  width: clamp(((range[1] - range[0]) / total) * 100, 0, 100) + '%',
                }}
              />
            )}
            <div className="st-playhead" style={{ left: pct(playhead) }} />
          </div>

          {/* Text / Captions Lane (shown when captions exist) */}
          {captions.length > 0 && (
            <div className="st-row st-row-text">
              <div className="st-header">
                <span className="st-track-name">Text</span>
              </div>
              <div className="st-lane" onPointerDown={(e) => startScrub(e, true)}>
                {captions.map((cap) => (
                  <button
                    key={cap.id}
                    type="button"
                    className="st-block st-block-text"
                    data-selected={activeCaption === cap.id || undefined}
                    style={{
                      left: pct(cap.start),
                      width: Math.max(2, ((cap.end - cap.start) / total) * 100) + '%',
                    }}
                    title={cap.text}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      player.pause()
                      onSelectCaption(cap.id)
                    }}
                  >
                    <span className="st-block-label">{cap.text || 'Text'}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Video Track (V1) */}
          <div className="st-row st-row-video">
            <div className="st-header">
              <span className="st-track-name">Video</span>
              <Menu
                title="Add video block"
                up
                trigger={
                  <span className="st-mini-add" aria-hidden="true">
                    <Plus size={12} />
                  </span>
                }
              >
                {(hide) => (
                  <>
                    <Btn
                      title="Import video clip"
                      onClick={async () => {
                        hide()
                        const imported = await importMedia()
                        if (imported?.kind === 'video') addVideoClip(imported)
                        else if (imported) addAudioClip(imported)
                      }}
                    >
                      <FileUp size={14} />
                      Import video…
                    </Btn>
                    {videoChoices.length > 0 && <b className="menu-head">Clips in project</b>}
                    {videoChoices.map((clip) => (
                      <Btn
                        key={clip.id}
                        title={clip.local?.name ?? clip.motion?.name ?? clip.prompt}
                        onClick={() => {
                          hide()
                          addVideoClip(clip)
                        }}
                      >
                        <Film size={14} />
                        <span>
                          {clip.local?.name ?? clip.motion?.name ?? mediaTitles[clip.kind]} (
                          {shortClock(clip.duration)})
                        </span>
                      </Btn>
                    ))}
                  </>
                )}
              </Menu>
            </div>
            <div className="st-lane" onPointerDown={(e) => startScrub(e, false)}>
              {videoBlocks.map((block, index) => {
                const isSel = selected?.kind === 'video' && selected.id === block.id
                const srcJob = videoChoices.find((v) => v.id === block.source) ?? job
                const label =
                  block.source === job.id
                    ? videoBlocks.length > 1
                      ? 'Clip ' + (index + 1)
                      : (job.local?.name ?? job.motion?.name ?? 'Video')
                    : (srcJob.local?.name ?? srcJob.motion?.name ?? 'Clip ' + (index + 1))
                return (
                  <div
                    key={block.id}
                    className="st-block st-block-video"
                    role="button"
                    tabIndex={0}
                    aria-label={'Video block ' + label}
                    aria-pressed={isSel}
                    data-selected={isSel || undefined}
                    data-hidden={block.hidden || undefined}
                    style={{
                      left: pct(block.start),
                      width: Math.max(1.5, (block.duration / total) * 100) + '%',
                    }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return
                      e.stopPropagation()
                      onRange(undefined)
                      setSelected({ kind: 'video', id: block.id })
                      seekTo(timeFromPointer(e.clientX))
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setSelected({ kind: 'video', id: block.id })
                      }
                    }}
                  >
                    <span
                      className="st-handle st-handle-l"
                      title="Drag to trim start"
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        setSelected({ kind: 'video', id: block.id })
                        startBlockDrag(
                          'video',
                          block.id,
                          block.start,
                          block.trim,
                          block.duration,
                          srcJob.duration || block.trim + block.duration,
                          'left',
                          e,
                        )
                      }}
                    />
                    {block.source === job.id && (
                      <div className="st-film">
                        {/* The strip spans the whole source, so each clip shows only its own frames. */}
                        <div
                          style={{
                            left: (-block.trim / block.duration) * 100 + '%',
                            width: (job.duration / block.duration) * 100 + '%',
                          }}
                        >
                          <Filmstrip data={data} />
                        </div>
                      </div>
                    )}
                    <span className="st-block-label">
                      {block.hidden ? 'Hidden · ' : ''}
                      {label}
                    </span>
                    <span
                      className="st-handle st-handle-r"
                      title="Drag to trim end"
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        setSelected({ kind: 'video', id: block.id })
                        startBlockDrag(
                          'video',
                          block.id,
                          block.start,
                          block.trim,
                          block.duration,
                          srcJob.duration || block.trim + block.duration,
                          'right',
                          e,
                        )
                      }}
                    />
                  </div>
                )
              })}
            </div>
          </div>

          {/* Original Audio Track (A1) — independent, splittable & cuttable without touching video! */}
          <div className="st-row st-row-audio" data-muted={allSourceMuted || undefined}>
            <div className="st-header">
              <span className="st-track-name">Audio</span>
              <div className="st-header-actions">
                <Btn
                  title={allSourceMuted ? 'Unmute original audio' : 'Mute original audio'}
                  aria-pressed={allSourceMuted}
                  onClick={() =>
                    change((j) => {
                      const nextMuted = !allSourceMuted
                      if (j.sourceAudio) {
                        j.sourceAudio = j.sourceAudio.map((b) => ({ ...b, muted: nextMuted }))
                      } else {
                        j.sourceMuted = nextMuted
                      }
                    })
                  }
                >
                  {allSourceMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                </Btn>
              </div>
            </div>
            <div className="st-lane" onPointerDown={(e) => startScrub(e, false)}>
              {sourceAudioBlocks.map((block, index) => {
                const isSel = selected?.kind === 'sourceAudio' && selected.id === block.id
                const volScale = block.muted ? 0.16 : Math.max(0.16, block.volume)
                return (
                  <div
                    key={block.id}
                    className="st-block st-block-audio"
                    role="button"
                    tabIndex={0}
                    aria-label={'Original audio block ' + (index + 1)}
                    aria-pressed={isSel}
                    data-selected={isSel || undefined}
                    data-muted={block.muted || undefined}
                    style={{
                      left: pct(block.start),
                      width: Math.max(1.5, (block.duration / total) * 100) + '%',
                    }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return
                      e.stopPropagation()
                      onRange(undefined)
                      setSelected({ kind: 'sourceAudio', id: block.id })
                      seekTo(timeFromPointer(e.clientX))
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setSelected({ kind: 'sourceAudio', id: block.id })
                      }
                    }}
                  >
                    <span
                      className="st-handle st-handle-l"
                      title="Drag to trim audio start"
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        setSelected({ kind: 'sourceAudio', id: block.id })
                        startBlockDrag(
                          'sourceAudio',
                          block.id,
                          block.start,
                          block.trim,
                          block.duration,
                          job.duration,
                          'left',
                          e,
                        )
                      }}
                    />
                    <div className="st-wave-wrap" style={{ transform: `scaleY(${volScale})` }}>
                      <TrackWave
                        data={data}
                        duration={job.duration}
                        trim={block.trim}
                        length={block.duration}
                      />
                    </div>
                    <span className="st-block-label">
                      {job.local?.name ?? job.motion?.name ?? 'Original audio'}
                      {level(block)}
                    </span>
                    <span
                      className="st-handle st-handle-r"
                      title="Drag to trim audio end"
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        setSelected({ kind: 'sourceAudio', id: block.id })
                        startBlockDrag(
                          'sourceAudio',
                          block.id,
                          block.start,
                          block.trim,
                          block.duration,
                          job.duration,
                          'right',
                          e,
                        )
                      }}
                    />
                  </div>
                )
              })}
              {sourceAudioBlocks.length === 0 && (
                <div className="st-empty-lane">
                  <span>Original audio removed</span>
                  <Btn
                    title="Restore original audio"
                    onClick={() =>
                      change((j) => {
                        delete j.sourceAudio
                        j.sourceMuted = false
                      })
                    }
                  >
                    Restore
                  </Btn>
                </div>
              )}
            </div>
          </div>

          {/* Added Audio Tracks (A2, A3, …) aligned directly inside the timeline */}
          {mixLayers.slice(0, 8).map((layer, index) => (
            <MixTrackRow
              key={layer.id}
              layer={layer}
              source={audioChoices.find((a) => a.id === layer.source)}
              index={index}
              total={total}
              player={player}
              previewVolume={previewVolume ?? 1}
              selected={selected?.kind === 'mix' && selected.id === layer.id}
              solo={solo === layer.id}
              onSelect={() => {
                onRange(undefined)
                setSelected({ kind: 'mix', id: layer.id })
              }}
              onSolo={(on) => setSolo(on ? layer.id : undefined)}
              onPatch={(patch, draft) =>
                change((j) => {
                  const item = j.mix?.find((l) => l.id === layer.id)
                  if (item) Object.assign(item, patch)
                }, draft)
              }
              onRemove={() => {
                change((j) => {
                  j.mix = j.mix?.filter((l) => l.id !== layer.id)
                })
                if (selected?.kind === 'mix' && selected.id === layer.id) setSelected(undefined)
              }}
              onTrimOrMove={(e, mode, maxSource) =>
                startBlockDrag('mix', layer.id, layer.start, layer.trim, layer.duration, maxSource, mode, e)
              }
            />
          ))}
        </div>
      </div>
    </div>
  )
}
