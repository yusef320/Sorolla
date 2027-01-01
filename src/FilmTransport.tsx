import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  ChevronDown,
  VolumeX,
  EyeOff,
  StepBack,
  StepForward,
  Scissors,
  X,
  Crop,
  LoaderCircle,
  Square,
} from 'lucide-react'
import { Btn } from './ui'
import { commentTime, type MediaJob } from './media-types'
import { cutPlan } from './film-plan'
import { cutFilm, stopFilmEdit, useFilmBusy } from './film-session'
import { fail } from './store'
import './film-transport.css'

type Track = 'audio' | 'video' | undefined
type Interval = [number, number]

export function FilmTransport({
  job,
  player,
  range,
  track,
  onTrack,
  select,
  undo,
  redo,
}: {
  job: MediaJob
  player: HTMLVideoElement
  track?: Track
  onTrack: (track: Track) => void
  range?: Interval
  select: (range?: Interval) => void
  undo?: () => void
  redo?: () => void
}) {
  const [playing, setPlaying] = useState(!player.paused)
  const busy = useFilmBusy(job.id)
  const clock = useRef<HTMLTimeElement>(null)
  // Keep the millisecond readout synchronized without reconciling the editor
  // tree for every decoded frame.
  const tick = useEffectEvent(() => {
    const t = player.currentTime
    if (clock.current) clock.current.textContent = commentTime(t)
    if (range && !player.paused && t >= range[1]) {
      player.pause()
      player.currentTime = range[1]
    }
  })
  useEffect(() => {
    let raf = 0
    function update() {
      cancelAnimationFrame(raf)
      tick()
      if (!player.paused) raf = requestAnimationFrame(update)
    }
    function sync() {
      setPlaying(!player.paused)
      update()
    }
    const events = ['playing', 'pause', 'seeking', 'seeked', 'ended']
    for (const ev of events) player.addEventListener(ev, sync)
    sync()
    return () => {
      cancelAnimationFrame(raf)
      for (const ev of events) player.removeEventListener(ev, sync)
    }
  }, [player])

  function toggle() {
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
    player.currentTime = Math.max(0, Math.min(player.duration, player.currentTime + delta))
  }
  async function cut(trim: boolean) {
    if (!range || busy) return
    player.pause()
    try {
      const plan = cutPlan(job, range, trim, track)
      await cutFilm(plan)
    } catch (e) {
      fail(e)
    }
  }
  function mark(start: boolean) {
    player.pause()
    const t = player.currentTime
    const other = start ? range?.[1] : range?.[0]
    if (start && player.duration - t >= 0.05)
      select([t, other && other > t + 0.05 ? other : player.duration])
    else if (!start && t >= 0.05) select([other && other < t - 0.05 ? other : 0, t])
  }
  const key = useEffectEvent((e: KeyboardEvent) => {
    const target = e.target as Element
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.ctrlKey ||
      e.altKey ||
      document.fullscreenElement ||
      target.closest?.(
        'input,textarea,select,[contenteditable],.sidebar,.cp-chat,[role=dialog],.mix-list',
      ) ||
      document.querySelector('.veil,.popover,.vm-popover,.layer-menu')
    )
      return
    const k = e.key.toLowerCase()
    if (e.metaKey) {
      if (k !== 'z' || busy) return
      const move = e.shiftKey ? redo : undo
      if (!move) return
      move()
    } else if (k === ' ') {
      if (e.repeat || target.closest?.('button:not(.ft-play)')) return
      toggle()
    } else if (k === 'arrowleft' || k === 'arrowright') {
      step((k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30))
    } else if (k === 'i' || k === 'o') mark(k === 'i')
    else if (k === 'escape' && range) select()
    else if ((k === 'delete' || k === 'backspace') && range && !e.repeat) void cut(false)
    else return
    e.preventDefault()
  })
  useEffect(() => {
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const action = track === 'audio' ? 'Mute' : track === 'video' ? 'Hide' : 'Cut'
  const CutIcon = track === 'audio' ? VolumeX : track === 'video' ? EyeOff : Scissors
  const all = range && range[0] === 0 && range[1] === player.duration
  return (
    <div role="group" aria-label="Video playback" className="film-transport">
      <div className="ft-info">
        {range && !busy && (
          <div className="ft-track">
            <select
              aria-label="Edit track"
              value={track ?? 'both'}
              onChange={(e) => {
                const value = e.currentTarget.value
                onTrack(value === 'audio' || value === 'video' ? value : undefined)
                e.currentTarget.blur()
              }}
            >
              <option value="both">Both tracks</option>
              <option value="video">Video only</option>
              <option value="audio">Audio only</option>
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </div>
        )}
        <div className="ft-time">
          <time ref={clock}>{commentTime(player.currentTime)}</time>
          <span aria-hidden="true">/</span>
          <span>{commentTime(player.duration)}</span>
        </div>
      </div>
      <div className="ft-playback" role="group" aria-label="Playback controls">
        <Btn title="Step backward" aria-keyshortcuts="ArrowLeft" onClick={() => step(-1 / 30)}>
          <StepBack />
        </Btn>
        <Btn
          title={playing ? 'Pause' : 'Play'}
          aria-description={range ? 'Play selection' : 'Play video'}
          aria-keyshortcuts="Space"
          className="ft-play"
          onClick={toggle}
        >
          <svg
            key={playing ? 'pause' : 'play'}
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="currentColor"
            stroke="none"
          >
            {playing ? (
              <>
                <rect x="5" y="4" width="5" height="16" rx="1.8" />
                <rect x="14" y="4" width="5" height="16" rx="1.8" />
              </>
            ) : (
              <path d="M5.5 5.9c0-2.2 1.65-3.1 3.55-2l10.2 6.05c1.86 1.1 1.86 3 0 4.1L9.05 20.1c-1.9 1.1-3.55.2-3.55-2Z" />
            )}
          </svg>
        </Btn>
        <Btn title="Step forward" aria-keyshortcuts="ArrowRight" onClick={() => step(1 / 30)}>
          <StepForward />
        </Btn>
      </div>
      <div className="ft-tools">
        {busy ? (
          <>
            <span className="ft-saving" role="status">
              <LoaderCircle className="cp-spin" size={14} />
              Editing clip
            </span>
            <Btn title="Cancel video edit" onClick={() => void stopFilmEdit(job.id).catch(fail)}>
              <Square fill="currentColor" />
            </Btn>
          </>
        ) : range ? (
          <>
            {all ? (
              <span className="ft-trim-hint">Drag the ends</span>
            ) : (
              <>
                <span className="ft-selection">{Number((range[1] - range[0]).toFixed(3))}s</span>
                <Btn
                  title={
                    track ? action + ' selected ' + track + ' without changing timing' : 'Cut selection'
                  }
                  aria-keyshortcuts="Backspace"
                  onClick={() => void cut(false)}
                >
                  <CutIcon />
                  <span>{action}</span>
                </Btn>
                <Btn
                  title={track ? action + ' ' + track + ' outside selection' : 'Keep selection'}
                  onClick={() => void cut(true)}
                >
                  <Crop />
                  <span>Keep</span>
                </Btn>
              </>
            )}
            <Btn title="Clear selection" aria-keyshortcuts="Escape" onClick={() => select()}>
              <X />
            </Btn>
          </>
        ) : (
          <Btn
            title="Select range to trim"
            aria-description="Drag across the timeline, or use I and O to mark in and out."
            onClick={() => {
              player.pause()
              const at = player.currentTime
              const start = at >= 0.05 && player.duration - at >= 0.05 ? at : 0
              select([start, player.duration])
            }}
          >
            <Scissors />
            <span>Trim</span>
          </Btn>
        )}
      </div>
    </div>
  )
}
