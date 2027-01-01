import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { AudioLines, ChevronDown, FileUp, Headphones, Pause, Trash2, Volume2, VolumeX } from 'lucide-react'
import { current, update, useEditorDB, cleanError } from './store'
import { type AudioLayer, type MediaJob, mediaTitles } from './media-types'
import { Btn, Menu } from './ui'
import { TrackWave } from './MediaTimeline'
import './mixer.css'

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const hundredth = (n: number) => Math.round(n * 100) / 100
type MixerProps = {
  previewVolume?: number
  job: MediaJob
  player: HTMLVideoElement
  range?: [number, number]
  importAudio: () => Promise<MediaJob | undefined>
  generate: () => void
}
type Change = (fn: (job: MediaJob) => void, draft?: boolean) => void

// Generated speech has no known length until a local decoder opens it.
export function rememberDuration(job: MediaJob, duration: number) {
  if (job.duration || !Number.isFinite(duration) || duration <= 0) return
  update((state) => {
    const { w, d } = current(state)
    const item = w.media?.find((j) => j.id === job.id && j.design === d.id)
    if (item && !item.duration) item.duration = duration
  })
}

function Volume({
  name,
  level,
  muted,
  change,
}: {
  name: string
  level: number
  muted: boolean
  change: (n: number, off: boolean) => void
}) {
  const value = Math.round(level * 100)
  return (
    <>
      <Btn
        title={(muted ? 'Unmute ' : 'Mute ') + name}
        aria-pressed={muted}
        onClick={() => change(level, !muted)}
      >
        {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
      </Btn>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        title={name + ' · ' + value + '%'}
        style={{ '--level': value + '%' } as React.CSSProperties}
        aria-label={name + ' volume'}
        aria-valuetext={value + '%'}
        onChange={(e) => change(Number(e.target.value) / 100, muted)}
      />
      <output>{value}%</output>
    </>
  )
}

// Keep one media element per layer. Video is the clock, including native
// control scrubs, buffering and playback-rate changes. Solo has a local clock.
function usePlayback(
  player: HTMLVideoElement,
  layer: AudioLayer,
  solo: boolean,
  previewVolume: number,
  stop: () => void,
) {
  const audio = useRef<HTMLAudioElement>(null)
  const [problem, warn] = useState('')
  const latest = useRef({ layer, stop })
  latest.current = { layer, stop }
  useEffect(() => {
    const el = audio.current!
    el.volume = clamp(layer.volume, 0, 1) * previewVolume
    el.muted = layer.muted
  }, [layer.volume, layer.muted, previewVolume])
  useEffect(() => {
    const el = audio.current!
    let frame = 0,
      live = true,
      failed = false,
      waiting = false
    const play = () => {
      if (!el.paused || failed) return
      void el.play().catch((e) => {
        if (!live || e?.name === 'AbortError') return
        failed = true
        warn('Could not play this track. Try starting playback again.')
        if (solo) latest.current.stop()
      })
    }
    function sync() {
      if (!live) return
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
      warn('')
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
      warn('')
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
  return { audio, problem }
}

function Seconds({
  label,
  value,
  max,
  min = 0,
  set,
}: {
  label: string
  value: number
  max: number
  min?: number
  set: (v: number) => void
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        aria-label={label === 'Trim in' ? 'Source trim in seconds' : label + ' in seconds'}
        step={0.01}
        min={min}
        max={max}
        key={value}
        defaultValue={hundredth(value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.currentTarget.value = String(hundredth(value))
            e.currentTarget.blur()
          }
        }}
        onBlur={(e) => {
          const n = e.currentTarget.valueAsNumber
          const result = Number.isFinite(n) ? clamp(hundredth(n), min, max) : value
          e.currentTarget.value = String(hundredth(result))
          if (result !== value) set(result)
        }}
      />
    </label>
  )
}

function Track({
  previewVolume,
  player,
  layer,
  source,
  change,
  selected,
  pick,
  solo,
  audition,
  index,
}: {
  player: HTMLVideoElement
  layer: AudioLayer
  source?: MediaJob
  change: Change
  selected: boolean
  pick: () => void
  previewVolume: number
  solo: boolean
  audition: (play: boolean) => void
  index: number
}) {
  const [data, load] = useState('')
  const [duration, setDuration] = useState(0)
  const [error, warn] = useState('')
  const { audio, problem } = usePlayback(player, layer, solo, previewVolume, () => audition(false))
  const drag = useRef<{ x: number; start: number; width: number } | null>(null)
  const { start, trim, volume, muted } = layer
  const length = layer.duration
  const timeline = player.duration
  const name =
    source?.local?.name || (source ? mediaTitles[source.kind] + ' ' + (index + 1) : 'Unavailable track')
  const patch = (values: Partial<AudioLayer>, draft = false) =>
    change((j) => {
      const item = j.mix?.find((x) => x.id === layer.id)
      if (item) Object.assign(item, values)
    }, draft)
  useEffect(() => {
    let live = true
    if (source)
      void window.studio
        .readMedia(source.id)
        .then((result) => {
          if (!live) return
          if (!/^data:audio\/(mpeg|mp4|wav);base64,/.test(result)) throw Error('Unsupported audio track.')
          load(result)
        })
        .catch((e) => {
          if (live) warn(cleanError(e))
        })
    return () => {
      live = false
    }
  }, [source?.id])
  const position = (v: number, draft = false) =>
    patch({ start: clamp(hundredth(v), 0, timeline - length) }, draft)
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (d) position(d.start + ((e.clientX - d.x) / d.width) * timeline, true)
  }
  return (
    <div className="mix-layer" data-active={selected} data-muted={muted}>
      <audio
        hidden
        ref={audio}
        preload="auto"
        src={data || undefined}
        onError={() => warn('The audio source could not be decoded.')}
        onLoadedMetadata={(e) => {
          const seconds = e.currentTarget.duration
          if (!Number.isFinite(seconds) || seconds <= 0) {
            warn('The audio source has no duration.')
            return
          }
          setDuration(seconds)
          if (source) rememberDuration(source, seconds)
          if (seconds < trim + length && trim < seconds)
            patch({ duration: Math.min(timeline - start, seconds - trim) })
        }}
      />
      <div className="mix-row">
        <Btn
          title={solo ? 'Stop solo playback' : 'Play track solo'}
          disabled={!duration}
          aria-pressed={solo}
          onClick={() => audition(!solo)}
        >
          {solo ? <Pause size={14} /> : <Headphones size={14} />}
        </Btn>
        <Btn title={'Edit ' + name} aria-expanded={selected} className="mix-name" onClick={pick}>
          <span>{name}</span>
          <ChevronDown size={12} />
        </Btn>
        <Volume
          name={'track ' + (index + 1)}
          level={volume}
          muted={muted}
          change={(volume, muted) => patch({ volume, muted }, true)}
        />
        <Btn
          title="Remove audio track"
          onClick={() =>
            change((job) => {
              job.mix = job.mix?.filter((item) => item.id !== layer.id)
            })
          }
        >
          <Trash2 size={14} />
        </Btn>
      </div>
      <div className="mix-lane">
        <button
          type="button"
          className="mix-region"
          aria-label={'Position ' + name}
          title="Drag to move · Arrow keys adjust by 0.1 seconds"
          style={{ left: (start / timeline) * 100 + '%', width: (length / timeline) * 100 + '%' }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, start, width: e.currentTarget.parentElement!.clientWidth }
            if (!selected) pick()
          }}
          onPointerMove={move}
          onLostPointerCapture={() => (drag.current = null)}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 1 : 0.1
            if (e.key === 'ArrowRight') position(start + step)
            else if (e.key === 'ArrowLeft') position(start - step)
            else if (e.key === 'Home') position(0)
            else if (e.key === 'End') position(timeline - length)
            else if (e.key === 'Enter' || e.key === ' ') pick()
            else return
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          {!selected && <span>{name}</span>}
          <TrackWave data={data} duration={duration} trim={trim} length={length} />
        </button>
      </div>
      {selected && duration > 0 && (
        <div className="mix-times">
          <Seconds label="Start" value={start} max={timeline - length} set={(v) => patch({ start: v })} />
          <Seconds
            label="Trim in"
            value={trim}
            max={Math.max(0, duration - 0.05)}
            set={(v) => patch({ trim: v, duration: Math.min(length, duration - v) })}
          />
          <Seconds
            label="Length"
            value={length}
            min={Math.min(0.05, duration - trim, timeline - start)}
            max={Math.min(duration - trim, timeline - start)}
            set={(v) => patch({ duration: v })}
          />
          <span>Seconds</span>
        </div>
      )}
      {(error || problem || !source) && (
        <p role="alert">{error || problem || 'This audio file is no longer available.'}</p>
      )}
    </div>
  )
}

export function VideoMixer({ previewVolume, job, player, range, importAudio, generate }: MixerProps) {
  const { w } = current(useEditorDB())
  const choices = (w.media ?? []).filter(
    (j) => j.design === job.design && j.stage === 'ready' && ['music', 'speech', 'sound'].includes(j.kind),
  )
  const [selected, pick] = useState<string>()
  const [solo, audition] = useState<string>()
  const [error, warn] = useState('')
  const [adding, busy] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const layers = job.mix ?? []
  useEffect(() => {
    if (!selected) return
    const dismiss = (e: MouseEvent) => {
      if (e.target instanceof Node && !list.current?.contains(e.target)) pick(undefined)
    }
    document.addEventListener('click', dismiss, true)
    return () => document.removeEventListener('click', dismiss, true)
  }, [selected])
  const change: Change = (fn, draft) =>
    update((state) => {
      const { w, d } = current(state)
      const target = w.media?.find((j) => j.id === job.id && j.design === d.id)
      if (target) fn(target)
    }, draft)
  const sourceMuted = job.sourceMuted ?? false
  const sourceVolume = job.sourceVolume ?? 1
  useEffect(() => {
    player.volume = clamp(sourceVolume, 0, 1) * (previewVolume ?? 1)
    if (job.sourceMuted !== undefined) player.muted = job.sourceMuted
  }, [player, sourceVolume, job.sourceMuted, previewVolume])
  useEffect(() => {
    if (previewVolume !== undefined) return
    const reflect = () =>
      change((j) => {
        if ((j.sourceVolume ?? 1) !== player.volume) j.sourceVolume = player.volume
        if (!!j.sourceMuted !== player.muted) j.sourceMuted = player.muted
      }, true)
    player.addEventListener('volumechange', reflect)
    return () => player.removeEventListener('volumechange', reflect)
  }, [player, job.id, previewVolume])
  useEffect(() => {
    const element = list.current
    if (!element || !layers.length) return
    let frame = 0
    const sync = () => {
      cancelAnimationFrame(frame)
      element.style.setProperty('--mix-time', (player.currentTime / player.duration) * 100 + '%')
      if (!player.paused && !player.ended) frame = requestAnimationFrame(sync)
    }
    const names = ['play', 'seeking', 'seeked', 'timeupdate', 'pause']
    names.forEach((event) => player.addEventListener(event, sync))
    sync()
    return () => {
      cancelAnimationFrame(frame)
      names.forEach((event) => player.removeEventListener(event, sync))
    }
  }, [player, layers.length])
  function add(source: MediaJob) {
    if (source.kind === 'video' || source.kind === 'image') {
      warn('That clip is in the queue. Choose a separate audio file for a track.')
      return
    }
    const start = range?.[0] ?? (player.duration - player.currentTime > 0.1 ? player.currentTime : 0)
    const length = Math.min((range?.[1] ?? player.duration) - start, source.duration || Infinity)
    if (!Number.isFinite(length) || length <= 0) return
    const id = crypto.randomUUID()
    change((target) => {
      if ((target.mix?.length ?? 0) >= 8) return
      target.mix ??= []
      target.mix.push({ id, source: source.id, start, trim: 0, duration: length, volume: 1, muted: false })
    })
    pick(id)
    warn('')
    requestAnimationFrame(() => list.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <div className="video-mixer">
      <div className="mix-row">
        <strong title="The original soundtrack is one combined track">Source</strong>
        <Volume
          name="original audio"
          level={sourceVolume}
          muted={sourceMuted}
          change={(volume, muted) =>
            change((j) => {
              j.sourceVolume = volume
              j.sourceMuted = muted
            }, true)
          }
        />
        {layers.length >= 8 ? (
          <span>8 tracks</span>
        ) : (
          <Menu
            title="Add audio track"
            align="right"
            up
            trigger={
              <>
                <AudioLines size={16} />
                <span>{adding ? 'Importing…' : 'Audio'}</span>
                <ChevronDown size={12} />
              </>
            }
          >
            {(hide) => (
              <>
                <Btn
                  title="Import audio track"
                  disabled={adding}
                  onClick={async () => {
                    hide()
                    busy(true)
                    player.pause()
                    try {
                      const source = await importAudio()
                      if (source) add(source)
                    } finally {
                      busy(false)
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
                    generate()
                  }}
                >
                  <AudioLines size={15} />
                  Generate audio
                </Btn>
                {choices.length > 0 && (
                  <b className="menu-head">{range ? 'Add to selection' : 'Add at playhead'}</b>
                )}
                {choices.map((j) => (
                  <Btn
                    key={j.id}
                    title={j.prompt}
                    onClick={() => {
                      hide()
                      add(j)
                    }}
                  >
                    <AudioLines size={14} />
                    <span>{j.prompt}</span>
                  </Btn>
                ))}
              </>
            )}
          </Menu>
        )}
      </div>
      {!!layers.length && (
        <div
          className="mix-list"
          ref={list}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              pick(undefined)
            }
          }}
        >
          {layers.slice(0, 8).map((layer, index) => (
            <Track
              previewVolume={previewVolume ?? 1}
              key={layer.id + ':' + (choices.find((j) => j.id === layer.source)?.id ?? '')}
              player={player}
              source={choices.find((j) => j.id === layer.source)}
              layer={layer}
              index={index}
              change={change}
              selected={selected === layer.id}
              pick={() => pick(selected === layer.id ? undefined : layer.id)}
              solo={solo === layer.id}
              audition={(value) => audition(value ? layer.id : undefined)}
            />
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
