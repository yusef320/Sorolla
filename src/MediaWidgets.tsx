import { useEffect, useRef, useState } from 'react'
import { Download, Maximize2, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { AudioBars, type AudioSource } from './MediaTimeline'
import { useThumbnail } from './thumbnail-visibility'
import { rememberDuration } from './VideoMixer'
import { InlineError } from './InlineError'
import { fail } from './store'
import type { MediaJob, MediaKind } from './media-types'
import './media-widgets.css'

function formatSec(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return mins + ':' + String(secs).padStart(2, '0')
}

function useElapsed(active: boolean, visible: boolean) {
  const start = useRef(0)
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!active) {
      start.current = 0
      setElapsed(0)
      return
    }
    start.current ||= Date.now()
    if (!visible) return
    const tick = () => setElapsed(Math.floor((Date.now() - start.current) / 1000))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [active, visible])
  return elapsed
}

const bars = [
  0.22, 0.48, 0.34, 0.72, 0.56, 0.92, 0.64, 0.42, 0.86, 0.98, 0.54, 0.76, 0.38, 0.88, 0.62, 0.95, 0.46,
  0.78, 0.35, 0.84, 0.68, 0.92, 0.5, 0.74, 0.4, 0.86, 0.58, 0.9, 0.44, 0.66, 0.36, 0.24,
]

const making: Record<MediaKind, string> = {
  video: 'Generating video',
  image: 'Generating image',
  speech: 'Generating voiceover',
  music: 'Composing music',
  sound: 'Generating sound effect',
}

// Holds the shape of the finished result, so nothing jumps when it arrives.
export function GeneratingStage({
  kind,
  stage,
  aspectRatio,
  label = making[kind],
}: {
  kind: MediaKind
  stage: 'queued' | 'generating'
  aspectRatio?: string
  label?: string
}) {
  const queued = stage === 'queued'
  const { box, visible } = useThumbnail<HTMLDivElement>()
  const elapsed = useElapsed(!queued, visible)
  const visual = kind === 'video' || kind === 'image'
  return (
    <div
      className={'mw-stage ' + (visual ? 'mw-stage-' + kind : 'mw-stage-audio')}
      data-portrait={aspectRatio === '9:16' || undefined}
      ref={box}
      data-queued={queued || undefined}
      data-animated={(!queued && visible) || undefined}
      role="status"
    >
      {!visual && visible && (
        <div className="mw-eq" aria-hidden="true">
          {bars.map((height, index) => (
            <span
              key={index}
              style={{ '--h': height, '--d': ((index * 75) % 900) + 'ms' } as React.CSSProperties}
            />
          ))}
        </div>
      )}
      <span className="mw-stage-label">{queued ? 'Queued' : label}</span>
      {!queued && <time aria-hidden="true">{formatSec(elapsed)}</time>}
    </div>
  )
}

// A generated take is immutable. Share pending reads and retain at most
// eight small previews for scroll-back. Never pin a large recording.
const previews = new Map<string, Promise<AudioSource>>()
function readTake(id: string) {
  const cached = previews.get(id)
  if (cached) {
    previews.delete(id)
    previews.set(id, cached)
    return cached
  }
  const task = window.studio.readMedia(id).then((data) => {
    if (!data) throw Error('Empty audio file')
    if (data.length > 2 * 1024 * 1024 && previews.get(id) === task) previews.delete(id)
    return { data }
  })
  previews.set(id, task)
  if (previews.size > 8) previews.delete(previews.keys().next().value!)
  task.catch(() => {
    if (previews.get(id) === task) previews.delete(id)
  })
  return task
}

type TakeProps = { job: MediaJob; selected: boolean; select: () => void }

export function AudioTake({ job, selected, select }: TakeProps) {
  const { box, visible } = useThumbnail<HTMLDivElement>()
  const [source, setSource] = useState<AudioSource>()
  const [failed, setFailed] = useState(false)
  const [used, setUsed] = useState(false)
  // Recycle untouched players outside the feed. Keep a playing, paused or
  // focused take mounted so scrolling never interrupts the user's session.
  const active = visible || used
  useEffect(() => {
    if (!active) {
      setSource(undefined)
      return
    }
    let live = true
    readTake(job.id).then(
      (value) => {
        if (live) setSource(value)
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [job.id, active])
  return (
    <div ref={box} className="mw-take">
      {failed ? (
        <InlineError message="Couldn’t load this take. Open the media queue to check the file." />
      ) : source ? (
        <InlineAudioPlayer
          source={source}
          job={job}
          selected={selected}
          select={() => {
            setUsed(true)
            select()
          }}
          onError={() => {
            previews.delete(job.id)
            setFailed(true)
          }}
        />
      ) : (
        <div className="mw-audio" aria-busy={visible}>
          {visible && 'Loading audio…'}
        </div>
      )}
    </div>
  )
}

// Only the moving edge needs frame-rate updates. Keep clocks, controls and
// accessibility values on the media element's native event cadence.
function useProgress(media: React.RefObject<HTMLMediaElement | null>) {
  const progress = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    const el = media.current
    if (!el) return
    let frame = 0
    function paint() {
      if (!el) return
      const fraction = el.duration > 0 && !el.ended ? el.currentTime / el.duration : 0
      progress.current?.style.setProperty('--mw-progress', String(fraction))
      if (!el.paused && !el.ended) frame = requestAnimationFrame(paint)
    }
    const sync = () => {
      cancelAnimationFrame(frame)
      setPlaying(!el.paused && !el.ended)
      paint()
    }
    const events = ['play', 'pause', 'ended', 'seeking', 'loadedmetadata', 'emptied']
    for (const event of events) el.addEventListener(event, sync)
    return () => {
      cancelAnimationFrame(frame)
      for (const event of events) el.removeEventListener(event, sync)
    }
  }, [media])
  return { progress, playing }
}

function InlineAudioPlayer({
  job,
  source,
  onError,
  select,
  selected,
}: TakeProps & { source: AudioSource; onError: () => void }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const { playing, progress } = useProgress(audioRef)
  const [muted, setMuted] = useState(false)
  const [duration, setDuration] = useState(0)
  const [current, setCurrent] = useState(0)

  function toggle() {
    const el = audioRef.current
    if (!el) return
    if (el.paused) void el.play().catch(() => {})
    else el.pause()
  }

  function toggleMute() {
    const el = audioRef.current
    if (!el) return
    el.muted = !el.muted
    setMuted(el.muted)
  }

  function scrub(e: React.PointerEvent<HTMLDivElement>) {
    const el = audioRef.current
    if (!el || !duration) return
    const rect = e.currentTarget.getBoundingClientRect()
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    el.currentTime = frac * duration
    setCurrent(el.currentTime)
  }

  return (
    <div
      className="mw-audio"
      data-playing={playing || undefined}
      data-selected={selected}
      onFocus={select}
      onPointerDown={select}
    >
      <audio
        ref={audioRef}
        src={source.data}
        onTimeUpdate={({ currentTarget: el }) => setCurrent(el.ended ? 0 : el.currentTime)}
        onEnded={() => setCurrent(0)}
        onPlay={(e) => {
          select()
          e.currentTarget
            .closest('.mw-takes')
            ?.querySelectorAll('audio')
            .forEach((other) => {
              if (other !== e.currentTarget) other.pause()
            })
        }}
        onError={onError}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const secs = e.currentTarget.duration
          if (Number.isFinite(secs) && secs > 0) {
            setDuration(secs)
            rememberDuration(job, secs)
          }
        }}
      />
      <button
        type="button"
        className="mw-audio-play"
        data-playing={playing || undefined}
        title={playing ? 'Pause audio' : 'Play audio'}
        aria-label={playing ? 'Pause audio' : 'Play audio'}
        onClick={toggle}
      >
        {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
      </button>
      <span className="mw-audio-time">{formatSec(current)}</span>
      <div
        className="mw-audio-track"
        role="slider"
        tabIndex={0}
        aria-label="Audio playback position"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration * 10) / 10}
        aria-valuenow={Math.round(current * 10) / 10}
        aria-valuetext={formatSec(current) + ' of ' + formatSec(duration)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          scrub(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e)
        }}
        onKeyDown={(e) => {
          const el = audioRef.current
          if (!el || !duration) return
          if (e.key === 'ArrowRight') el.currentTime = Math.min(duration, el.currentTime + 1)
          else if (e.key === 'ArrowLeft') el.currentTime = Math.max(0, el.currentTime - 1)
          else if (e.key === ' ') toggle()
          else return
          e.preventDefault()
          setCurrent(el.currentTime)
        }}
      >
        <div className="mw-audio-wave" ref={progress}>
          <AudioBars source={source} duration={duration} />
        </div>
      </div>
      <span className="mw-audio-time">{formatSec(duration)}</span>
      <button
        type="button"
        className="mw-download"
        title="Save file"
        aria-label="Save file"
        onClick={() => void window.studio.downloadMedia(job.id).catch(fail)}
      >
        <Download />
      </button>
      {(playing || muted) && (
        <button
          type="button"
          className="mw-audio-mute"
          title={muted ? 'Unmute' : 'Mute'}
          aria-label={muted ? 'Unmute' : 'Mute'}
          onClick={toggleMute}
        >
          {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>
      )}
    </div>
  )
}

// A full movie can be much larger than the transcript. Reserve its geometry
// immediately, but open the decoder only near the viewport. Keep a preview
// across scrolling once the user has played or focused it.
export function InlineVideoPreview({ job, onOpen }: { job: MediaJob; onOpen: () => void }) {
  const { box, visible } = useThumbnail<HTMLDivElement>()
  const [used, setUsed] = useState(false)
  const [failed, setFailed] = useState(false)
  const [src, setSrc] = useState('')
  const active = visible || used
  useEffect(() => {
    if (!active) {
      setSrc('')
      return
    }
    let live = true
    window.studio.readMedia(job.id).then(
      (data) => {
        if (live) data ? setSrc(data) : setFailed(true)
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [active, job.id])
  return (
    <div ref={box} onFocusCapture={() => setUsed(true)} onPlayCapture={() => setUsed(true)}>
      {failed ? (
        <InlineError message="Couldn’t load the preview. Try saving the video." />
      ) : src ? (
        <VideoPlayer
          src={src}
          aspectRatio={job.aspectRatio}
          onOpen={onOpen}
          onError={() => setFailed(true)}
        />
      ) : (
        <div
          className="mw-video"
          data-portrait={job.aspectRatio === '9:16' || undefined}
          aria-busy={visible}
        />
      )}
    </div>
  )
}

function VideoPlayer({
  onError,
  src,
  aspectRatio,
  onOpen,
}: {
  src: string
  onError: () => void
  aspectRatio?: string
  onOpen: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const { playing, progress } = useProgress(videoRef)
  const [muted, setMuted] = useState(false)

  function togglePlay(e: React.MouseEvent) {
    e.stopPropagation()
    const el = videoRef.current
    if (!el) return
    if (el.paused) {
      el.muted = muted
      void el.play().catch(() => {})
    } else {
      el.pause()
    }
  }

  function toggleMute(e: React.MouseEvent) {
    e.stopPropagation()
    const el = videoRef.current
    if (!el) return
    el.muted = !el.muted
    setMuted(el.muted)
  }

  return (
    <div
      className="mw-video"
      data-playing={playing || undefined}
      data-portrait={aspectRatio === '9:16' || undefined}
      onClick={onOpen}
    >
      <video
        ref={videoRef}
        onError={onError}
        src={src}
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget
          if (Number.isFinite(el.duration) && el.duration > 0) {
            if (el.currentTime === 0 && el.duration > 0.4) {
              el.currentTime = Math.min(0.35, el.duration * 0.15)
            }
          }
        }}
      />
      <button
        type="button"
        className="mw-video-open"
        title="Open video"
        aria-label="Open video"
        onClick={(e) => {
          e.stopPropagation()
          onOpen()
        }}
      >
        <Maximize2 size={14} />
      </button>
      <button
        type="button"
        className="mw-video-play"
        data-playing={playing || undefined}
        title={playing ? 'Pause preview' : 'Play preview'}
        aria-label={playing ? 'Pause preview' : 'Play preview'}
        onClick={togglePlay}
      >
        {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
      </button>
      {playing && (
        <button
          type="button"
          className="mw-video-mute"
          title={muted ? 'Unmute preview' : 'Mute preview'}
          aria-label={muted ? 'Unmute preview' : 'Mute preview'}
          onClick={toggleMute}
        >
          {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>
      )}
      <div className="mw-video-bar" ref={progress} aria-hidden="true" hidden={!playing}>
        <span />
      </div>
    </div>
  )
}
