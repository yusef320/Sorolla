import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { AlignCenter, AlignLeft, AlignRight, Bold, Layers2, Square, Trash2, Type, X } from 'lucide-react'
import { clamp, uid } from './html'
import { current as workspace, update } from './store'
import { Btn } from './ui'
import type { MediaJob, VideoCaption } from './media-types'
import {
  captionResolution,
  paintCaption,
  validateVideoCaption,
  MAX_VIDEO_CAPTIONS,
  MAX_CAPTION_LENGTH,
} from './video-caption-draw'
import './video-captions.css'
export { renderCaptions } from './video-caption-draw'

type Props = {
  job: MediaJob
  player: HTMLVideoElement | null
  current: number
  active?: string
  select: (id: string | undefined) => void
  range?: [number, number]
}
type Box = ReturnType<typeof paintCaption> & { id: string }
type Position = Pick<VideoCaption, 'x' | 'y'>
function modify(job: MediaJob, apply: (layers: VideoCaption[]) => void, draft = false) {
  update((s) => {
    const { w, d } = workspace(s)
    const target = w.media?.find((j) => j.id === job.id && j.design === d.id)
    if (!target || target.kind !== 'video') return
    apply((target.overlays ??= []))
  }, draft)
}
function patch(job: MediaJob, id: string, values: Partial<VideoCaption>, draft = false) {
  modify(
    job,
    (layers) => {
      const layer = layers.find((l) => l.id === id)
      if (layer) Object.assign(layer, values)
    },
    draft,
  )
}
const tick = (n: number) => Math.round(n * 1000) / 1000

export function VideoOverlay({ job, player, current, active, select }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [boxes, setBoxes] = useState<Box[]>([])
  const [drag, dragTo] = useState<Position & { id: string }>()
  const pointer = useRef<{ id: number; start: Position; origin: Position; pos: Position } | undefined>(
    undefined,
  )
  const [playing, setPlaying] = useState(false)
  const overlays = job.overlays
  useLayoutEffect(() => {
    const target = canvas.current
    if (!target || !player?.videoWidth || !player.videoHeight || !overlays?.length) return
    const [w, h] = captionResolution(player.videoWidth, player.videoHeight)
    if (target.width !== w || target.height !== h) {
      target.width = w
      target.height = h
    }
    const ctx = target.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    const valid = overlays.filter((l) => validateVideoCaption(l, Infinity))
    let previous: string | undefined
    function draw(at: number) {
      const shown = valid.filter((l) => at >= l.start && at < l.end)
      const key = shown.map((l) => l.id).join(',')
      if (key === previous) return
      previous = key
      ctx!.clearRect(0, 0, w, h)
      setBoxes(
        shown.map((layer) => ({
          id: layer.id,
          ...paintCaption(ctx!, drag?.id === layer.id ? { ...layer, ...drag } : layer),
        })),
      )
    }
    let handle = 0
    function frame(_: number, meta: VideoFrameCallbackMetadata) {
      draw(meta.mediaTime)
      if (!player!.paused) handle = player!.requestVideoFrameCallback(frame)
    }
    const play = () => {
      setPlaying(!player.paused)
      player.cancelVideoFrameCallback(handle)
      draw(player.currentTime)
      if (!player.paused) handle = player.requestVideoFrameCallback(frame)
    }
    play()
    player.addEventListener('play', play)
    player.addEventListener('pause', play)
    player.addEventListener('seeked', play)
    return () => {
      player.cancelVideoFrameCallback(handle)
      player.removeEventListener('play', play)
      player.removeEventListener('pause', play)
      player.removeEventListener('seeked', play)
    }
  }, [player, overlays, drag, player?.videoWidth, player?.paused ? current : null])
  function move(e: PointerEvent<HTMLButtonElement>, box: Box) {
    const p = pointer.current
    if (!p || p.id !== e.pointerId) return
    const r = canvas.current!.getBoundingClientRect()
    p.pos = {
      x: tick(clamp(p.origin.x + (e.clientX - p.start.x) / r.width, 0.02 + box.w / 2, 0.98 - box.w / 2)),
      y: tick(clamp(p.origin.y + (e.clientY - p.start.y) / r.height, 0.02 + box.h / 2, 0.98 - box.h / 2)),
    }
    dragTo({ id: box.id, ...p.pos })
  }
  if (!overlays?.length) return null
  return (
    <div className="vc-stage">
      <canvas ref={canvas} aria-hidden="true" />
      {boxes.map((box) => {
        const layer = overlays.find((l) => l.id === box.id)
        if (!layer) return null
        return (
          <button
            key={box.id}
            className="vc-hit"
            type="button"
            aria-label={'Move text: ' + layer.text}
            aria-pressed={active === box.id && !playing}
            style={{
              left: box.x * 100 + '%',
              top: box.y * 100 + '%',
              width: box.w * 100 + '%',
              height: box.h * 100 + '%',
            }}
            onPointerDown={(e) => {
              if (e.button) return
              player?.pause()
              select(box.id)
              e.currentTarget.setPointerCapture(e.pointerId)
              const origin = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
              pointer.current = {
                id: e.pointerId,
                start: { x: e.clientX, y: e.clientY },
                origin,
                pos: origin,
              }
            }}
            onClick={() => {
              player?.pause()
              select(box.id)
            }}
            onPointerMove={(e) => move(e, box)}
            onPointerUp={(e) => {
              const p = pointer.current
              if (p?.id !== e.pointerId) return
              if (p.pos !== p.origin) patch(job, box.id, p.pos)
              pointer.current = undefined
              dragTo(undefined)
            }}
            onLostPointerCapture={() => {
              pointer.current = undefined
              dragTo(undefined)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                pointer.current = undefined
                dragTo(undefined)
                select(undefined)
              }
              if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
              e.preventDefault()
              e.stopPropagation()
              player?.pause()
              select(box.id)
              const delta = e.shiftKey ? 0.05 : 0.01
              patch(
                job,
                box.id,
                {
                  x: tick(
                    clamp(
                      box.x +
                        box.w / 2 +
                        (e.key === 'ArrowRight' ? delta : e.key === 'ArrowLeft' ? -delta : 0),
                      0.02 + box.w / 2,
                      0.98 - box.w / 2,
                    ),
                  ),
                  y: tick(
                    clamp(
                      box.y +
                        box.h / 2 +
                        (e.key === 'ArrowDown' ? delta : e.key === 'ArrowUp' ? -delta : 0),
                      0.02 + box.h / 2,
                      0.98 - box.h / 2,
                    ),
                  ),
                },
                true,
              )
            }}
          />
        )
      })}
    </div>
  )
}

function NumberField({
  label,
  value,
  min,
  max,
  unit,
  commit,
}: {
  label: string
  value: number
  min: number
  max: number
  unit: string
  commit: (n: number) => void
}) {
  return (
    <label className="vc-number">
      {label}
      <span>
        <input
          type="number"
          key={value}
          aria-label={'Text ' + label.toLowerCase()}
          min={min}
          max={max}
          step={unit === '%' ? 0.5 : 0.1}
          defaultValue={value}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              e.currentTarget.value = String(value)
              e.currentTarget.blur()
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            }
          }}
          onBlur={(e) => {
            const n = e.currentTarget.valueAsNumber
            const next = Number.isFinite(n) ? clamp(tick(n), min, max) : value
            e.currentTarget.value = String(next)
            if (next !== value) commit(next)
          }}
        />
        {unit}
      </span>
    </label>
  )
}

export function OverlayControls({ job, player, current, active, select, range }: Props) {
  const layers = job.overlays || []
  const item = layers.find((l) => l.id === active)
  const duration =
    player && Number.isFinite(player.duration) && player.duration > 0 ? player.duration : job.duration
  const field = useRef<HTMLTextAreaElement>(null)
  const alignment = [
    ['left', AlignLeft],
    ['center', AlignCenter],
    ['right', AlignRight],
  ] as const
  const seek = (at: number) => {
    if (player) {
      player.pause()
      player.currentTime = at
    }
  }
  function add() {
    if (!duration || layers.length >= MAX_VIDEO_CAPTIONS) return
    const start = clamp(tick(range?.[0] ?? current), 0, Math.max(0, duration - 0.1))
    const end = clamp(range?.[1] ?? start + 3, start + 0.01, duration)
    const overlaps = layers.filter((l) => l.start < end && l.end > start)
    const slots = [0.68, 0.51, 0.34, 0.17, 0.85]
    const y = slots.find((y) => overlaps.every((l) => Math.abs(l.y - y) > 0.07 + l.size * 0.008))
    const layer: VideoCaption = {
      id: uid(),
      text: 'New text',
      start,
      end,
      x: 0.5,
      y: y ?? slots[overlaps.length % slots.length],
      size: 5.5,
      color: '#ffffff',
      bold: true,
      align: 'center',
      background: false,
    }
    modify(job, (list) => {
      list.push(layer)
    })
    select(layer.id)
    seek(start)
    requestAnimationFrame(() => field.current?.select())
  }
  function change(values: Partial<VideoCaption>, draft = false) {
    if (item) patch(job, item.id, values, draft)
  }
  return (
    <div
      className="vc-controls"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && item && !e.defaultPrevented) {
          e.stopPropagation()
          select(undefined)
        }
      }}
    >
      <div className="vc-line">
        <Btn
          title="Add text layer"
          className="vc-add"
          disabled={!duration || layers.length >= MAX_VIDEO_CAPTIONS}
          onClick={add}
        >
          <Type />
          <span>Text</span>
        </Btn>
        {layers.length > 0 && (
          <label className="vc-layer-menu" title="Text layers">
            <Layers2 size={16} aria-hidden="true" />
            <select
              aria-label="Text layers"
              value={item?.id ?? ''}
              onChange={(e) => {
                const chosen = layers.find((l) => l.id === e.target.value)
                select(chosen?.id)
                if (chosen) seek(chosen.start)
              }}
            >
              <option value="">
                {layers.length} text layer{layers.length === 1 ? '' : 's'}
              </option>
              {layers.map((l, i) => (
                <option key={l.id} value={l.id}>
                  {i + 1} · {l.text.trim().slice(0, 36) || 'Untitled'}
                </option>
              ))}
            </select>
          </label>
        )}
        {item && (
          <>
            <textarea
              key={item.id}
              aria-label="Layer text"
              maxLength={MAX_CAPTION_LENGTH}
              rows={1}
              placeholder="Enter text…"
              value={item.text}
              ref={field}
              onChange={(e) => change({ text: e.target.value }, true)}
              onFocus={() => {
                if (current < item.start || current >= item.end) seek(item.start)
              }}
            />
            <Btn
              title="Delete text layer"
              onClick={() => {
                modify(job, (list) => {
                  const i = list.findIndex((l) => l.id === item.id)
                  if (i !== -1) list.splice(i, 1)
                })
                select(undefined)
              }}
            >
              <Trash2 />
            </Btn>
            <Btn title="Done editing text" onClick={() => select(undefined)}>
              <X />
            </Btn>
          </>
        )}
      </div>
      {item && (
        <div className="vc-line vc-settings" key={item.id}>
          <div className="vc-times">
            <NumberField
              label="Start"
              unit="s"
              value={tick(item.start)}
              min={0}
              max={Math.max(0, item.end - 0.01)}
              commit={(start) => {
                change({ start })
                seek(start)
              }}
            />
            <NumberField
              label="End"
              unit="s"
              value={tick(item.end)}
              min={item.start + 0.01}
              max={duration}
              commit={(end) => {
                change({ end })
                seek(Math.max(item.start, end - 0.05))
              }}
            />
          </div>
          <NumberField
            label="Size"
            unit="%"
            value={item.size}
            min={2}
            max={12}
            commit={(size) => change({ size })}
          />
          <div className="vc-style">
            <label className="vc-color" title="Text color">
              <input
                aria-label="Text color"
                type="color"
                value={item.color}
                onChange={(e) => change({ color: e.target.value }, true)}
              />
            </label>
            <Btn title="Bold text" aria-pressed={item.bold} onClick={() => change({ bold: !item.bold })}>
              <Bold />
            </Btn>
            <Btn
              title="Text background"
              aria-pressed={item.background}
              onClick={() => change({ background: !item.background })}
            >
              <Square fill={item.background ? 'currentColor' : 'none'} />
            </Btn>
            {alignment.map(([align, Icon]) => (
              <Btn
                key={align}
                title={'Align text ' + align}
                aria-pressed={item.align === align}
                onClick={() => change({ align })}
              >
                <Icon />
              </Btn>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
