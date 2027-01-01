import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AudioLines, CircleCheck, Clapperboard, Film, Repeat, X } from 'lucide-react'
import { Btn } from './ui'
import type { VideoOutput } from './media-types'
import {
  codecNames,
  exportFormats,
  gifRates,
  gifSides,
  gifTooLong,
  isAudioOutput,
  isMovieOutput,
  outputBytes,
  outputSize,
  videoRates,
  videoSides,
} from './video-output'
import './export-sheet.css'
import './export-video.css'

const defaults = {
  MP4: { format: 'mp4', codec: 'h264', quality: 'high', sound: true },
  MOV: { format: 'mov', codec: 'prores', quality: 'high', sound: true },
  GIF: { format: 'gif', side: 480, fps: 15 },
  Audio: { format: 'm4a' },
} satisfies Record<string, VideoOutput>
type Kind = keyof typeof defaults
const kinds = {
  MP4: { Icon: Film, use: 'Sharing' },
  MOV: { Icon: Clapperboard, use: 'Editing' },
  GIF: { Icon: Repeat, use: 'Short loops' },
  Audio: { Icon: AudioLines, use: 'Sound only' },
}
const kindOf = (o: VideoOutput): Kind =>
  isAudioOutput(o) ? 'Audio' : o.format === 'gif' ? 'GIF' : o.format === 'mov' ? 'MOV' : 'MP4'
const qualities = { high: 'High', medium: 'Medium', low: 'Small file' }
const sideNames: Record<number, string> = {
  2160: '4K',
  1440: '1440p',
  1080: '1080p',
  720: '720p',
  480: '480p',
}

// Each format keeps its choices until the app closes.
let remembered: Record<Kind, VideoOutput> = { ...defaults }
let kept: Kind = 'MP4'
export const lastOutput = () => remembered[kept]

const clock = (seconds: number) => {
  const total = Math.max(1, Math.round(seconds))
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0')
}
const weight = (bytes: number) =>
  bytes >= 1e9
    ? (bytes / 1e9).toFixed(1) + ' GB'
    : bytes >= 1e7
      ? Math.round(bytes / 1e6) + ' MB'
      : bytes >= 1e5
        ? (bytes / 1e6).toFixed(1) + ' MB'
        : Math.max(1, Math.round(bytes / 1000)) + ' KB'

function Choice({
  label,
  value,
  options,
  change,
}: {
  label: string
  value: string
  options: [string, string][]
  change: (value: string) => void
}) {
  return (
    <label className="ev-row">
      <span>{label}</span>
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}

export function ExportVideo({
  name,
  still,
  size,
  seconds,
  initial,
  state,
  done,
  error,
  start,
  stop,
  reveal,
  close,
}: {
  name: string
  still: () => string | undefined
  size: [number, number]
  seconds: number
  initial: VideoOutput
  state?: { fraction?: number }
  done?: { name: string; size: number }
  error: string
  start: (output: VideoOutput) => void
  stop: () => void
  reveal: () => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [output, setOutput] = useState(initial)
  const [preview] = useState(still)
  const kind = kindOf(output)
  const short = Math.min(...size)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  function choose(next: VideoOutput) {
    kept = kindOf(next)
    remembered = { ...remembered, [kept]: next }
    setOutput(next)
  }
  const set = (change: Partial<VideoOutput>) => choose({ ...output, ...change })
  const audio = isAudioOutput(output)
  const [w, h] = outputSize(size, output)
  const bytes = outputBytes(size, seconds, output)
  const tooLong = gifTooLong(size, seconds, output)
  const sides = (kind === 'GIF' ? gifSides : videoSides).filter((side) => side < short)
  const original = outputSize(size, { ...output, side: undefined })
  const dimensions = (side: number) => outputSize(size, { ...output, side }).join(' × ')
  const busy = !!state
  const percent = state?.fraction === undefined ? undefined : Math.round(state.fraction * 100)
  let footer: ReactNode
  if (done)
    footer = (
      <>
        <p className="ev-done" role="status">
          <CircleCheck size={16} />
          <span title={done.name}>{done.name}</span>
          <small>{weight(done.size)}</small>
        </p>
        <Btn title="Show in Finder" onClick={reveal}>
          Show in Finder
        </Btn>
        <Btn title="Done" className="primary" onClick={close}>
          Done
        </Btn>
      </>
    )
  else if (percent !== undefined)
    footer = (
      <>
        <div className="ev-progress">
          <progress aria-label="Export progress" max={100} value={percent} />
          <small>{percent}%</small>
        </div>
        <Btn title="Stop export" onClick={stop}>
          Stop
        </Btn>
      </>
    )
  else
    footer = (
      <>
        <Btn title="Cancel" disabled={busy} onClick={close}>
          Cancel
        </Btn>
        <Btn
          title="Choose where to save"
          className="primary"
          disabled={busy || tooLong}
          onClick={() => start(output)}
        >
          Export…
        </Btn>
      </>
    )
  // Outside the video panel, whose own form styles would reach in.
  return createPortal(
    <dialog
      ref={dialog}
      className="modal export-video"
      aria-label="Export video"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        // The timeline behind the sheet has its own shortcuts.
        e.stopPropagation()
      }}
    >
      <header>
        <h2>Export</h2>
        <Btn title={busy ? 'Hide and keep exporting' : 'Close'} onClick={close}>
          <X />
        </Btn>
      </header>
      <div className="xs-panes">
        <aside className="xs-side">
          <div className="xs-preview">
            {audio || !preview ? <AudioLines size={28} /> : <img src={preview} alt="Current frame" />}
          </div>
          <strong title={name}>{name}</strong>
          <dl className="xs-facts">
            <div>
              <dt>Length</dt>
              <dd>{clock(seconds)}</dd>
            </div>
            {!audio && (
              <div>
                <dt>Size</dt>
                <dd>
                  {w} × {h}
                </dd>
              </div>
            )}
            {bytes !== undefined && (
              <div>
                <dt>Estimated file</dt>
                <dd>{weight(bytes)}</dd>
              </div>
            )}
          </dl>
        </aside>
        <fieldset className="xs-main" disabled={busy || !!done}>
          <h3>Format</h3>
          <div className="ev-formats" role="group" aria-label="Format">
            {(Object.keys(defaults) as Kind[]).map((id) => {
              const { Icon, use } = kinds[id]
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={id}
                  aria-pressed={kind === id}
                  onClick={() => choose(remembered[id])}
                >
                  <Icon size={18} />
                  <b>{id}</b>
                  <small>{use}</small>
                </button>
              )
            })}
          </div>
          <h3>Settings</h3>
          <div className="xs-group">
            {audio && (
              <Choice
                label="File type"
                value={output.format}
                options={[
                  ['m4a', 'M4A · Smaller file'],
                  ['wav', 'WAV · Uncompressed'],
                ]}
                change={(format) => choose({ format: format as 'm4a' | 'wav' })}
              />
            )}
            {isMovieOutput(output) && (
              <Choice
                label="Encoding"
                value={output.codec!}
                options={exportFormats[output.format].codecs.map((id) => [id, codecNames[id]])}
                change={(codec) => set({ codec: codec as VideoOutput['codec'] })}
              />
            )}
            {!audio && (
              <Choice
                label={kind === 'GIF' ? 'Size' : 'Resolution'}
                value={String(output.side && output.side < short ? output.side : '')}
                options={[
                  ['', 'Original · ' + original.join(' × ')],
                  ...sides.map((side): [string, string] => [
                    String(side),
                    kind === 'GIF' ? dimensions(side) : sideNames[side] + ' · ' + dimensions(side),
                  ]),
                ]}
                change={(side) => set({ side: side ? Number(side) : undefined })}
              />
            )}
            {isMovieOutput(output) && output.codec !== 'prores' && (
              <Choice
                label="Quality"
                value={output.quality ?? 'high'}
                options={Object.entries(qualities)}
                change={(quality) => set({ quality: quality as VideoOutput['quality'] })}
              />
            )}
            {!audio && (
              <Choice
                label="Frame rate"
                value={String(output.fps ?? '')}
                options={[
                  ...(kind === 'GIF' ? [] : [['', 'Original'] as [string, string]]),
                  ...(kind === 'GIF' ? gifRates : videoRates).map((fps): [string, string] => [
                    String(fps),
                    fps + ' fps',
                  ]),
                ]}
                change={(fps) => set({ fps: fps ? Number(fps) : undefined })}
              />
            )}
            {isMovieOutput(output) && (
              <label className="ev-row">
                <span>Include sound</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={output.sound !== false}
                  onChange={(e) => set({ sound: e.target.checked })}
                />
              </label>
            )}
          </div>
          {tooLong && (
            <p role="alert">This GIF is too long. Choose a smaller size or a lower frame rate.</p>
          )}
          {error && <p role="alert">{error}</p>}
        </fieldset>
      </div>
      <footer>{footer}</footer>
    </dialog>,
    document.body,
  )
}
