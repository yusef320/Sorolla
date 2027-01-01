import { InlineError } from './InlineError'
import { VideoComments, type VideoCommentSession } from './VideoComments'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  AudioLines,
  ArrowLeft,
  FileUp,
  LocateFixed,
  Maximize,
  Check,
  ChevronDown,
  CircleAlert,
  Download,
  FileImage,
  ImagePlus,
  Share,
  LoaderCircle,
  MessageCircle,
  Mic,
  Music2,
  Plus,
  RotateCcw,
  Undo2,
  Redo2,
  Square,
  X,
} from 'lucide-react'
import { usePreferences, setPreferences } from './preferences'
import { Mark, useProviderInfo } from './HarnessMark'
import { Btn, Menu } from './ui'
import { navigationIcons } from './studio-icons'
import { MediaTimeline } from './MediaTimeline'
import { StudioTimeline } from './StudioTimeline'
import { CinemaControls } from './CinemaControls'
import { resumeAt } from './film-session'
import { CreatingVideo, RenderingVideo, useVideoTurn } from './VideoProcessing'
import { rememberDuration } from './VideoMixer'
import { VideoOverlay, renderCaptions } from './VideoCaptions'
import { ExportVideo, lastOutput } from './ExportVideo'
import { isAudioOutput } from './video-output'
import { activeVideoBlockAt, adjustFilterCSS, renderedDuration } from './video-timeline-model'
import { paintCaption, validateVideoCaption } from './video-caption-draw'
import { attach, referenceImage } from './attachments'
import { cleanError, current, fail, notice, save, update, useEditorDB, useDB } from './store'
import { getElement, parse, photos, uid } from './html'
import {
  commentTime,
  mediaTitles,
  durationFor,
  maxPrompt,
  imageModels,
  usesElevenLabs,
  type ImageModel,
  type MediaJob,
  type MediaOpen,
  type MediaKind,
  type VideoOutput,
} from './media-types'
import { ElevenLabsIcon, ElevenLabsKeyForm, openConnectors, useElevenLabsKey } from './ElevenLabsSetup'
import { enqueue, place, mediaTag, stopJob, resumeJob } from './media-queue'
import type { Board, Target, Attachment } from './model'
import './media.css'

const VideoIcon = navigationIcons.video
const icons = { image: FileImage, video: VideoIcon, speech: Mic, sound: AudioLines, music: Music2 }
const stateName = {
  ready: 'Ready',
  generating: 'Generating',
  stopped: 'Stopped',
  failed: 'Needs attention',
  queued: 'Queued',
  interrupted: 'Interrupted',
}
const hints = {
  image: 'Describe the subject, composition, lighting and style…',
  video: 'Describe the scene, camera movement, timing and sound…',
  music: 'Describe the instrumentation, mood and rhythm…',
  sound: 'Describe the sound, environment and timing…',
  speech: 'Write the exact words to speak…',
}
type Source = { name: string; data: string }
type Brief = MediaOpen & { parent?: string; source?: Source; voice?: string }
const stamp = (time: number) =>
  Math.floor(time / 60) +
  ':' +
  String(Math.floor(time % 60)).padStart(2, '0') +
  '.' +
  (Math.floor(time * 10 + 1e-6) % 10)
const via = (k: MediaKind, model: ImageModel = 'codex') =>
  k === 'image' ? imageModels[model] : k === 'video' ? 'Veo 3.1 Fast via ElevenLabs' : 'ElevenLabs'
export const isPending = (job: MediaJob) => job.stage === 'queued' || job.stage === 'generating'
export function QueueButton({ open }: { open: () => void }) {
  const { w, d } = current(useEditorDB())
  const active = w.media?.filter((j) => j.design === d.id && isPending(j)).length
  if (!active) return null
  return (
    <Btn title="Media queue" aria-description={active + ' pending'} className="mq-open" onClick={open}>
      <LoaderCircle className="cp-spin" size={16} />
      <span>Queue · {active}</span>
    </Btn>
  )
}
export function MediaSettings({ openModels }: { openModels: (keys: boolean) => void }) {
  const { imageModel, automaticImages } = usePreferences()
  const { info } = useProviderInfo()
  const eleven = imageModel === 'elevenlabs'
  const api = !eleven && imageModel !== 'codex'
  return (
    <div className="mq-settings">
      <h3>
        <VideoIcon size={16} aria-hidden="true" />
        Media
      </h3>
      <div className="pref-group">
        <div className="mq-image-setting">
          <label className="pref-line">
            <span className="mq-model-label">
              {eleven ? <ElevenLabsIcon /> : <Mark name={api ? 'OpenAI API' : 'Codex'} />}
              Image model
            </span>
            <span className="pref-choice">
              <select
                aria-label="Image model"
                aria-describedby="image-model-scope"
                value={imageModel}
                onChange={(e) => setPreferences({ imageModel: e.target.value as ImageModel })}
              >
                {Object.entries(imageModels).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </span>
          </label>
          <p id="image-model-scope">
            {eleven
              ? 'Uses your ElevenLabs API key and credits.'
              : api
                ? 'OpenAI bills each generation and edit.'
                : 'Uses your ChatGPT allowance.'}
          </p>
          {!api && !eleven && info.Codex && !info.Codex.available && (
            <Btn
              className="mq-connect-codex"
              title="Open model providers"
              onClick={() => openModels(false)}
            >
              Connect Codex
            </Btn>
          )}
        </div>
        <label className="pref-line">
          <span>
            Generate images automatically
            <small>Start images from chat as soon as the model writes the brief.</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label="Generate images automatically"
            checked={automaticImages}
            onChange={(e) => setPreferences({ automaticImages: e.target.checked })}
          />
        </label>
        {api && (
          <div className="pref-line">
            <span>OpenAI API key</span>
            <Btn title="Manage API keys" onClick={() => openModels(true)}>
              {info['OpenAI API']?.keySource ? 'Manage key' : 'Add key'}
            </Btn>
          </div>
        )}
        <ElevenLabsKeyForm />
      </div>
    </div>
  )
}
async function pixels(
  source: HTMLVideoElement | HTMLImageElement,
  name: string,
  overlays?: MediaJob['overlays'],
): Promise<Source> {
  const video = source instanceof HTMLVideoElement
  const w = video ? source.videoWidth : source.naturalWidth
  const h = video ? source.videoHeight : source.naturalHeight
  if (!w || !h) throw Error('Wait for the preview to load, then try again.')
  const scale = Math.min(1, 1536 / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  if (video)
    for (const entry of overlays ?? []) {
      if (
        validateVideoCaption(entry, Infinity) &&
        source.currentTime >= entry.start &&
        source.currentTime < entry.end
      )
        paintCaption(ctx, entry)
    }
  let data = canvas.toDataURL('image/png')
  if (data.length > 1_800_000) {
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    data = canvas.toDataURL('image/jpeg', 0.84)
  }
  return { name, data }
}
// Range feedback is a handful of labelled frames, never a hidden clip upload.
// Sample in a separate decoder to leave the user's playhead untouched.
async function sampleRange(
  source: HTMLVideoElement,
  range: [number, number],
  capacity: number,
  overlays?: MediaJob['overlays'],
) {
  const [start, end] = range
  const stop = Math.max(start, end - 0.04)
  const middle = (start + stop) / 2
  const times =
    capacity >= 3 && end - start >= 0.3
      ? [start, middle, stop]
      : capacity >= 2 && end - start >= 0.15
        ? [start, stop]
        : [middle]
  const decoder = document.createElement('video')
  decoder.muted = true
  decoder.preload = 'auto'
  const wait = (event: string, time?: number) =>
    new Promise<void>((resolve, reject) => {
      const done = (ok = false) => {
        clearTimeout(timer)
        decoder.onloadeddata = decoder.onseeked = decoder.onerror = null
        if (ok) resolve()
        else reject(Error('Could not read the selected frames. Try another point in the clip.'))
      }
      const timer = setTimeout(() => done(), 7000)
      decoder.onerror = () => done()
      if (event === 'load') {
        decoder.onloadeddata = () => done(true)
        decoder.src = source.currentSrc || source.src
      } else {
        decoder.onseeked = () => done(true)
        decoder.currentTime = time!
      }
    })
  const frames: Source[] = []
  try {
    await wait('load')
    for (const time of times) {
      if (Math.abs(decoder.currentTime - time) > 0.0001) await wait('seek', time)
      frames.push(await pixels(decoder, 'Frame at ' + stamp(time), overlays))
    }
    return frames
  } finally {
    decoder.removeAttribute('src')
    decoder.load()
  }
}
async function reference(source: Source) {
  if (!/^data:image\/(?:png|jpeg|webp);base64,/.test(source.data))
    throw Error('Choose a PNG, JPEG or WebP reference.')
  const image = new Image()
  image.src = source.data
  await image.decode()
  return pixels(image, source.name)
}
function Creator({
  initial,
  frame,
  selected,
  inline,
  onQueued,
}: {
  initial: Brief
  frame: Board
  selected?: Target
  inline?: boolean
  focusChat?: () => void
  onQueued: (id: string) => void
}) {
  const { d, w, c } = current(useDB())
  const { imageModel } = usePreferences()
  const kind: MediaKind = initial.kind || 'image'
  const [description, write] = useState(initial.prompt || (kind === 'video' ? c.draft.trim() : ''))
  const movie = kind === 'video'
  const prompt = description
  const [duration, time] = useState(durationFor(kind, initial.duration))
  const [voice, say] = useState(initial.voice || '')
  const [aspectRatio, setAspectRatio] = useState<Brief['aspectRatio']>(
    initial.aspectRatio ?? (movie ? '16:9' : undefined),
  )
  const [resolution, setResolution] = useState<Brief['resolution']>(
    initial.resolution ?? (movie ? '720p' : undefined),
  )
  const [source, setSource] = useState<Source | undefined>(initial.source)
  const [error, warn] = useState('')
  const [dest, link] = useState(d.frames.find((b) => b.id === initial.frame)?.id ?? frame.id)
  const { connected: eleven } = useElevenLabsKey()
  const [loading, busy] = useState(false)
  const attached = initial.referenceId
    ? w.data.assets.find((a) => a.id === initial.referenceId)?.data
    : undefined
  const visual = kind === 'image' || kind === 'video'
  const usesEleven = usesElevenLabs(kind, imageModel)
  const needsKey = usesEleven && eleven === false
  const limit = maxPrompt(kind)
  const target = inline
    ? undefined
    : initial.frame === dest
      ? initial.target
      : selected?.frame === dest
        ? selected.id
        : undefined
  const board = d.frames.find((f) => f.id === dest)
  const layer = board && target ? getElement(parse(board.html), target) : null
  const src = layer?.getAttribute('src')
  const srcId = src?.match(/^@asset\(([\w-]+)\)$/)?.[1]
  const image =
    layer?.localName === 'img' && src
      ? srcId
        ? (w.data.assets.find((a) => a.id === srcId)?.data ??
          (Object.hasOwn(photos, srcId) ? photos[srcId] : undefined))
        : src
      : undefined
  async function addSource(selected?: string, name = 'Selected image') {
    busy(true)
    warn('')
    try {
      const data = selected ? { name, data: selected } : await window.studio.importFile('image')
      if (data) setSource(await reference(data))
    } catch (e) {
      warn(cleanError(e))
    } finally {
      busy(false)
    }
  }
  function submit() {
    if (movie && !initial.eleven) return
    if (!board || !prompt.trim() || prompt.length > limit || loading || (usesEleven && !eleven)) return
    const id = crypto.randomUUID()
    try {
      enqueue({
        id,
        design: d.id,
        frame: dest,
        kind,
        ...(kind === 'image' && { imageModel }),
        prompt: prompt.trim(),
        duration: durationFor(kind, duration),
        created: Date.now(),
        stage: 'queued',
        parent: initial.parent,
        origin: initial.origin,
        ...(kind === 'speech' && voice.trim() && { voice: voice.trim() }),
        ...(aspectRatio && (movie || (kind === 'image' && imageModel === 'elevenlabs')) && { aspectRatio }),
        ...(movie && resolution && { resolution }),
        ...(src && layer?.localName === mediaTag(kind) && { target, targetSource: src }),
        ...(visual && source && { reference: source.data, referenceLabel: source.name }),
      })
      onQueued(id)
    } catch (e) {
      warn(cleanError(e))
    }
  }
  return (
    <div className="mq-create">
      <div className="mq-edit">
        {kind === 'image' && initial.origin && !initial.parent ? (
          <strong>Image from chat</strong>
        ) : (
          <>
            <label htmlFor="mq-description">
              {kind === 'speech' ? 'Script' : initial.parent ? 'Variation prompt' : 'Prompt'}
            </label>
            <textarea
              id="mq-description"
              aria-label="Media prompt"
              autoFocus
              value={prompt}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.metaKey && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  submit()
                }
              }}
              placeholder={hints[kind]}
            />
          </>
        )}
        {prompt.length > limit && (
          <InlineError message={'Shorten the prompt to ' + limit.toLocaleString() + ' characters.'} />
        )}
        <div className="mq-options">
          {visual &&
            (source ? (
              <div className="mq-source">
                <img src={source.data} />
                <span>{source.name}</span>
                <Btn title="Remove reference" onClick={() => setSource(undefined)}>
                  <X size={14} />
                </Btn>
              </div>
            ) : (
              <>
                <Btn title="Choose reference image" disabled={loading} onClick={() => void addSource()}>
                  <ImagePlus size={16} />
                  {kind === 'image' ? 'Add reference' : 'Add first frame'}
                </Btn>
                {attached && (
                  <Btn
                    title="Use chat image"
                    disabled={loading}
                    onClick={() => void addSource(attached, 'Chat image')}
                  >
                    Use chat image
                  </Btn>
                )}
                {image && !attached && (
                  <Btn title="Use selected image" disabled={loading} onClick={() => void addSource(image)}>
                    Use selected image
                  </Btn>
                )}
              </>
            ))}
          {kind === 'video' && (
            <>
              <label>
                Length
                <select
                  value={duration}
                  aria-label="Video length"
                  onChange={(e) => time(Number(e.target.value))}
                >
                  {[4, 6, 8].map((n) => (
                    <option key={n} value={n}>
                      {n} sec
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Aspect
                <select
                  value={aspectRatio ?? '16:9'}
                  aria-label="Aspect ratio"
                  onChange={(e) => setAspectRatio(e.target.value as '16:9' | '9:16')}
                >
                  <option value="16:9">16:9</option>
                  <option value="9:16">9:16</option>
                </select>
              </label>
              <label>
                Quality
                <select
                  value={resolution ?? '720p'}
                  aria-label="Video resolution"
                  onChange={(e) => setResolution(e.target.value as '720p' | '1080p')}
                >
                  <option value="720p">720p</option>
                  <option value="1080p">1080p</option>
                </select>
              </label>
            </>
          )}
          {kind === 'image' && imageModel === 'elevenlabs' && (
            <label>
              Aspect
              <select
                value={aspectRatio ?? ''}
                aria-label="Aspect ratio"
                onChange={(e) => setAspectRatio((e.target.value || undefined) as Brief['aspectRatio'])}
              >
                <option value="">Auto</option>
                <option value="1:1">1:1</option>
                <option value="16:9">16:9</option>
                <option value="9:16">9:16</option>
                <option value="4:3">4:3</option>
                <option value="3:4">3:4</option>
              </select>
            </label>
          )}
          {(kind === 'music' || kind === 'sound') && (
            <label>
              Length
              <input
                type="number"
                aria-label="Length in seconds"
                min={kind === 'music' ? 3 : 1}
                max={kind === 'music' ? 120 : 30}
                value={duration || ''}
                onChange={(e) => time(Number(e.target.value))}
                onBlur={() => time(durationFor(kind, duration))}
              />
              seconds
            </label>
          )}
          {kind === 'speech' && (
            <label>
              Voice ID
              <input
                value={voice}
                aria-label="Voice ID"
                maxLength={80}
                onChange={(e) => say(e.target.value)}
                placeholder="Eldrin by default"
              />
            </label>
          )}
        </div>
        {!inline && (
          <label className="mq-destination">
            {d.kind === 'slides' ? 'Slide' : 'Frame'}
            <select aria-label="Destination" value={dest} onChange={(e) => link(e.target.value)}>
              {d.frames.map((b, i) => (
                <option key={b.id} value={b.id}>
                  {i + 1} · {b.name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
        )}
        {needsKey && (
          <div className="mq-account">
            <strong>ElevenLabs</strong>
            <p>Connect your ElevenLabs API key to generate this media.</p>
            <ElevenLabsKeyForm compact />
          </div>
        )}
        {usesEleven && eleven && (
          <div className="mq-manage-key">
            <Btn title="Manage ElevenLabs in Settings" onClick={openConnectors}>
              Manage ElevenLabs key in Settings → Connectors
            </Btn>
          </div>
        )}
        {error && <InlineError message={error} />}
      </div>
      <footer>
        <div>
          <strong>{via(kind, imageModel)}</strong>
          <p>
            {kind === 'image'
              ? imageModel === 'codex'
                ? 'Uses your Codex account.'
                : imageModel === 'elevenlabs'
                  ? 'Uses ElevenLabs credits.'
                  : 'Billed to your OpenAI API key.'
              : kind === 'video'
                ? (resolution ?? '720p') + ' with audio · Requires Pro and uses credits.'
                : 'Uses ElevenLabs credits.'}{' '}
            {visual && source ? 'Includes the reference image.' : ''}
          </p>
        </div>
        <Btn
          title={movie ? 'Generate with ElevenLabs' : 'Add to queue'}
          className="primary"
          disabled={
            !board ||
            !prompt.trim() ||
            prompt.length > limit ||
            loading ||
            (usesEleven && !eleven) ||
            (movie && !initial.eleven)
          }
          onClick={submit}
        >
          {movie ? <VideoIcon size={16} /> : <Plus size={16} />}
          {movie ? 'Generate with ElevenLabs' : 'Add to queue'}
        </Btn>
      </footer>
    </div>
  )
}
type PanelProps = {
  frame: Board
  selected?: Target
  initial?: Brief
  close: () => void
  select: (frame: string, id: string) => void
  focusChat: () => void
}
type Review = {
  at: number
  track?: 'audio' | 'video'
  range?: [number, number]
  point?: { x: number; y: number }
  note: string
}
type ResultProps = Pick<PanelProps, 'frame' | 'initial' | 'focusChat'> & {
  job: MediaJob
  create: (brief: Brief) => void
  stageBar?: ReactNode
  undoCut?: () => void
  redoCut?: () => void
  commentSession?: VideoCommentSession
  reviews?: Map<string, Review>
  close?: PanelProps['close']
  select?: PanelProps['select']
  importAudio?: () => Promise<MediaJob | undefined>
}
function Result({
  job,
  create,
  select,
  close,
  focusChat,
  frame,
  initial,
  reviews,
  commentSession,
  stageBar,
  undoCut,
  redoCut,
  importAudio,
}: ResultProps) {
  const inline = !!reviews
  const [active, selectText] = useState<string>()
  const [activeComment, chooseComment] = useState<string>()
  const [exportSheet, openExport] = useState(false)
  const [exporting, setExporting] = useState<{ fraction?: number }>()
  const [exported, setExported] = useState<{ name: string; size: number }>()
  const [exportError, warnExport] = useState('')
  const [fullscreen, setFullscreen] = useState(false)
  const [volume, setVolume] = useState(1)
  const [secondaryData, setSecondaryData] = useState<Record<string, string>>({})
  const secondaryVideo = useRef<HTMLVideoElement>(null)
  function expandFilm() {
    selectText(undefined)
    setPinning(false)
    setFullscreen(true)
  }
  const previous = useRef(reviews?.get(job.id)).current
  const startAt = previous?.at ?? resumeAt(job, job.parent ? reviews?.get(job.parent)?.at : undefined)
  const { d, c, w } = current(useEditorDB())
  const [data, load] = useState('')
  const [error, warn] = useState('')
  const specific = initial?.jobId === job.id && initial.target ? initial : undefined
  const [dest, target] = useState(specific?.frame ?? job.frame)
  const [at, time] = useState(startAt)
  const [range, setRange] = useState(previous?.range)
  const [track, setTrack] = useState(previous?.track)
  function selectRange(next?: [number, number]) {
    if (!next) setTrack(undefined)
    setRange(next)
  }
  const [levels, setLevels] = useState('')
  const [pinning, setPinning] = useState(false)
  const [point, setPoint] = useState(previous?.point)
  const [loaded, didLoad] = useState(false)
  const [size, setSize] = useState<[number, number]>()
  const local = job.local
  const mediaName = local && job.kind === 'speech' ? 'Audio' : mediaTitles[job.kind]
  const reviewOnly = !!local && local.size >= 30 * 1024 * 1024
  const alive = useRef(true)
  const sheetOpen = useRef(false)
  sheetOpen.current = exportSheet
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const location = point
    ? 'Focus on the point ' +
      Math.round(point.x * 100) +
      '% from the left and ' +
      Math.round(point.y * 100) +
      '% from the top of the image.'
    : ''
  const span = range ? stamp(range[0]) + '–' + stamp(range[1]) : ''
  const [note, write] = useState(previous?.note ?? '')
  useEffect(() => {
    reviews?.set(job.id, { at, range, track, point, note })
  }, [reviews, job.id, at, range, track, point, note])
  const [busy, work] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const board = d.frames.find((f) => f.id === dest)
  const playing = job.kind !== 'image'
  const Icon = icons[job.kind]
  const timecode = playing ? stamp(at) : ''
  useEffect(() => {
    let live = true
    if (job.stage === 'ready')
      void window.studio
        .readMedia(job.id)
        .then((result) => {
          if (live) load(result)
        })
        .catch((e) => {
          if (live) warn(cleanError(e))
        })
    return () => {
      live = false
    }
  }, [job.id, job.stage])
  function insert(replace: boolean) {
    if (!select || !close) return
    try {
      const layer = place(job, data, dest, replace)
      select(dest, layer)
      close()
      notice('Placed on ' + board!.name + ' · ⌘Z to undo')
    } catch (e) {
      warn(cleanError(e))
    }
  }
  async function feedback(chat: boolean) {
    work(true)
    try {
      const player = video.current || audio.current
      player?.pause()
      const currentStamp = player ? stamp(player.currentTime) : timecode
      const videoTime = range ? range.map(commentTime).join('–') : commentTime(player?.currentTime ?? at)
      const stampText = playing ? (span ? ' from ' + span : ' at ' + currentStamp) : ''
      const name = mediaName + stampText
      const visual = video.current || image.current
      const free = 3 - (c.attachments?.length || 0)
      if (chat && visual && free < 1) throw Error('Remove an attachment to make room for this selection.')
      const frames =
        chat && range && video.current
          ? await sampleRange(video.current, range, free, job.overlays)
          : visual && data
            ? [await pixels(visual, name, job.overlays)]
            : []
      const still = frames[0]
      if (!alive.current) return
      if (current().c.id !== c.id || current().d.id !== job.design) return
      if (chat) {
        const files: Attachment[] = [
          {
            id: uid(),
            kind: 'text',
            ...(inline && job.kind === 'video' && { videoClip: job.id }),
            name,
            text: [
              inline
                ? 'Review for ' + d.name + '.'
                : 'Media request for ' +
                  d.name +
                  ' · ' +
                  (d.frames.find((b) => b.id === job.frame)?.name || 'Original frame') +
                  '.',
              local
                ? 'Source: local ' + mediaName.toLowerCase() + '.'
                : 'Original ' + mediaName.toLowerCase() + ' prompt: ' + job.prompt,
              playing
                ? (span ? 'Selected interval ' + span : 'Playback time ' + currentStamp) +
                  ' of ' +
                  stamp(player?.duration || job.duration) +
                  '. No audio is attached.'
                : '',
              frames.length && playing
                ? 'Still references: ' + frames.map((f) => f.name).join(', ') + '.'
                : '',
              range && track ? 'Edit the ' + track + ' track only. Keep the other track in sync.' : '',
              location,
              levels && inline && job.kind === 'video' ? 'Original audio before mixing. ' + levels : levels,
              note.trim() ? 'Requested change: ' + note.trim() : '',
            ]
              .filter(Boolean)
              .join('\n'),
          },
        ]
        for (const still of frames)
          files.push(
            await referenceImage({ ...still, id: uid() }).then((f) =>
              f.kind === 'image' ? { ...f, linked: false } : f,
            ),
          )
        if (!alive.current || current().c.id !== c.id || current().d.id !== job.design) return
        if (inline && job.kind === 'video' && files[0].kind === 'text') {
          files[0].clipReference = {
            time: videoTime,
            frames: files.slice(1).map((f) => f.id),
            track: range ? track : undefined,
            note: note.trim() || undefined,
          }
          files[0].text += '\nExact video time: ' + videoTime
        }
        attach(c.id, files)
        if (inline) write('')
        close?.()
        focusChat()
        notice('Added to your draft. Review before sending.')
      } else {
        const retry = job.stage !== 'ready'
        const source =
          still ||
          (job.reference
            ? { name: job.referenceLabel || 'Original reference', data: job.reference }
            : undefined)
        const change = [location, note.trim()].filter(Boolean).join(' ')
        const prompt = local
          ? job.kind === 'speech'
            ? ''
            : change
          : job.prompt +
            (!retry && change && job.kind !== 'speech' ? '\n\nChange' + stampText + ': ' + change : '')
        create({
          kind: job.kind,
          eleven: job.kind === 'video' && !job.motion,
          prompt,
          voice: job.voice,
          duration: job.duration,
          source,
          frame: board?.id || frame.id,
          target: specific?.target || job.placed || job.target,
          parent: retry ? undefined : job.id,
          origin: job.origin,
        })
      }
    } catch (e) {
      warn(cleanError(e))
    } finally {
      work(false)
    }
  }
  const playable =
    job.kind === 'video' &&
    loaded &&
    !!size &&
    !!video.current &&
    Number.isFinite(video.current.duration) &&
    video.current.duration > 0
  const editable = inline && playable
  useEffect(() => {
    if (playable && initial?.fullscreen && initial.jobId === job.id) {
      expandFilm()
      if (inline) create({ ...initial, fullscreen: false })
    }
  }, [playable, initial])
  useEffect(() => {
    const player = video.current
    if (!player || inline || !fullscreen) return
    const saved = player.volume
    player.volume = volume
    return () => {
      player.volume = saved
    }
  }, [inline, fullscreen, volume])
  const activeBlock = editable ? activeVideoBlockAt(job, at) : undefined
  const activeSecondarySource =
    editable && activeBlock && activeBlock.source !== job.id ? activeBlock.source : undefined
  const videoHidden = editable && !!job.clips && !activeBlock
  const filterCSS = job.kind === 'video' ? adjustFilterCSS(job.adjust) : undefined
  useEffect(() => {
    if (!editable || !job.clips?.length) return
    const extraIds = [...new Set(job.clips.map((c) => c.source).filter((id) => id !== job.id))]
    let live = true
    for (const id of extraIds) {
      if (secondaryData[id]) continue
      void window.studio
        .readMedia(id)
        .then((res) => {
          if (live && /^data:video\/(mp4|webm);base64,/.test(res))
            setSecondaryData((prev) => ({ ...prev, [id]: res }))
        })
        .catch(() => {})
    }
    return () => {
      live = false
    }
  }, [editable, job.clips, job.id])
  useEffect(() => {
    const el = secondaryVideo.current
    if (!el || !activeBlock || activeBlock.source === job.id) return
    const targetTime = Math.max(0, activeBlock.trim + (at - activeBlock.start))
    if (el.readyState >= 1 && Math.abs(el.currentTime - targetTime) > 0.12) el.currentTime = targetTime
  }, [activeBlock, at, job.id])
  // The picture under the playhead, with its look and text, for the sheet.
  function exportStill() {
    const player = activeSecondarySource ? secondaryVideo.current : video.current
    if (!player?.videoWidth || videoHidden) return
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = Math.max(1, Math.round((800 * player.videoHeight) / player.videoWidth))
    const ctx = canvas.getContext('2d')!
    if (filterCSS) ctx.filter = filterCSS
    ctx.drawImage(player, 0, 0, canvas.width, canvas.height)
    ctx.filter = 'none'
    for (const layer of job.overlays ?? [])
      if (validateVideoCaption(layer, Infinity) && at >= layer.start && at < layer.end)
        paintCaption(ctx, layer)
    return canvas.toDataURL('image/jpeg', 0.86)
  }
  async function exportMovie(output: VideoOutput) {
    if (!size || exporting || !editable) return
    video.current?.pause()
    setExporting({})
    setExported(undefined)
    warnExport('')
    const off = window.studio.onVideoExport((fraction) => {
      if (alive.current) setExporting({ fraction })
    })
    try {
      const overlays = isAudioOutput(output) ? [] : renderCaptions(job.overlays ?? [], size[0], size[1])
      if (!(await save())) throw Error('Save the project before exporting the video.')
      if (!alive.current) return
      const done = await window.studio.exportVideo({
        id: job.id,
        name: d.name,
        output,
        clips: job.clips,
        sourceAudio: job.sourceAudio,
        adjust: job.adjust,
        mix: job.mix,
        sourceVolume: job.sourceVolume,
        sourceMuted: job.sourceMuted,
        overlays,
      })
      if (!done) return
      setExported(done)
      if (!alive.current || !sheetOpen.current) notice('Exported ' + done.name)
    } catch (error) {
      if (!alive.current || !sheetOpen.current) notice(cleanError(error))
      warnExport(cleanError(error))
    } finally {
      off()
      setExporting(undefined)
    }
  }
  const timestamp = (e: React.SyntheticEvent<HTMLMediaElement>) => time(e.currentTarget.currentTime)
  const metadata = (e: React.SyntheticEvent<HTMLMediaElement>) => {
    const player = e.currentTarget
    rememberDuration(job, player.duration)
    if (startAt && Number.isFinite(player.duration)) player.currentTime = Math.min(startAt, player.duration)
    if (player instanceof HTMLVideoElement && player.videoHeight)
      setSize([player.videoWidth, player.videoHeight])
    didLoad(true)
  }
  const problem = () =>
    warn('Playback unavailable. Save the original file to open it in a different player.')
  const variation = job.motion ? (
    data ? (
      <Btn title="Request a variation in chat" onClick={focusChat}>
        <MessageCircle size={14} /> <span>Ask for a variation</span>
      </Btn>
    ) : job.stage !== 'ready' ? (
      <Btn title="Retry local render" onClick={() => resumeJob(job.id)}>
        <RotateCcw size={14} /> Retry render
      </Btn>
    ) : null
  ) : job.kind === 'video' && data ? (
    <Btn title="Attach frame for a variation in chat" disabled={busy} onClick={() => void feedback(true)}>
      <RotateCcw size={14} /> <span>Use frame in chat</span>
    </Btn>
  ) : (
    <Btn
      title={data ? 'Create variation' : 'Review and retry'}
      disabled={busy}
      onClick={() => void feedback(false)}
    >
      <RotateCcw size={14} />
      <span>
        {data
          ? local
            ? job.kind === 'speech'
              ? 'New voiceover'
              : 'Use frame'
            : 'Variation'
          : 'Review and retry'}
      </span>
    </Btn>
  )
  const pin = data && job.kind !== 'speech' && ['image', 'video'].includes(job.kind) && (
    <Btn
      title={point ? 'Clear focus point' : 'Mark a point'}
      aria-pressed={pinning || !!point}
      onClick={() => {
        video.current?.pause()
        selectText(undefined)
        if (point) setPoint(undefined)
        else setPinning(!pinning)
      }}
    >
      <LocateFixed size={15} />
      <span>{point ? 'Clear point' : 'Pin'}</span>
    </Btn>
  )
  return (
    <div className="mq-result">
      {exportSheet && editable && (
        <ExportVideo
          name={d.name}
          still={exportStill}
          size={size!}
          seconds={renderedDuration(job, video.current!.duration)}
          initial={lastOutput()}
          state={exporting}
          done={exported}
          error={exportError}
          start={(output) => void exportMovie(output)}
          stop={() => void window.studio.stopVideoExport().catch(fail)}
          reveal={() => void window.studio.showVideoExport().catch((e) => warnExport(cleanError(e)))}
          close={() => {
            openExport(false)
            setExported(undefined)
            warnExport('')
          }}
        />
      )}
      <div className={editable ? 'mq-content film-editor' : 'mq-content'}>
        <div className={stageBar ? 'mq-heading mq-stage-bar mq-film-bar' : 'mq-heading'}>
          {stageBar || (
            <>
              <Icon size={17} />
              <strong className="mq-title">{local?.name || mediaName}</strong>
              <span className="mq-origin">
                {inline && size ? size[0] + ' × ' + size[1] + ' · ' : ''}
                {job.motion?.provider ??
                  (local
                    ? local.converted
                      ? 'Playback copy'
                      : 'Original quality'
                    : via(job.kind, job.imageModel))}
                {!local && job.duration ? ' · ' + job.duration + ' sec' : ''}
              </span>
              <span className="grow" />
            </>
          )}
          {inline && data && !editable && variation}
          {playable && (
            <Btn title="Preview video full screen" onClick={expandFilm}>
              <Maximize size={15} />
            </Btn>
          )}
          {!editable && pin}
          {data && !editable && (
            <Btn title="Save original" onClick={() => void window.studio.downloadMedia(job.id).catch(fail)}>
              <Download size={15} /> <span>{local?.converted ? 'Save copy' : 'Save file'}</span>
            </Btn>
          )}
          {editable && (
            <Btn
              title="Export video"
              className="mix-export"
              onClick={() => {
                video.current?.pause()
                if (!exporting) {
                  setExported(undefined)
                  warnExport('')
                }
                openExport(true)
              }}
            >
              {exporting ? <LoaderCircle className="cp-spin" size={15} /> : <Share size={16} />}
              <span>
                {exporting?.fraction === undefined ? 'Export' : Math.round(exporting.fraction * 100) + '%'}
              </span>
            </Btn>
          )}
        </div>
        {data ? (
          <div className={'mq-player mq-' + job.kind + (fullscreen ? ' mq-cinema' : '')}>
            {fullscreen && video.current && (
              <CinemaControls
                player={video.current}
                name={job.local?.name ?? job.motion?.name ?? d.name}
                volume={volume}
                setVolume={setVolume}
                close={() => setFullscreen(false)}
              />
            )}
            <div
              className="mq-picture"
              style={
                (inline || fullscreen) && size
                  ? { width: `min(100cqw, ${(100 * size[0]) / size[1]}cqh)` }
                  : undefined
              }
            >
              {job.kind === 'image' ? (
                <img
                  ref={image}
                  alt="Generated result"
                  src={data}
                  onError={problem}
                  onLoad={(e) => {
                    if (inline) setSize([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])
                  }}
                />
              ) : job.kind === 'video' ? (
                <>
                  <video
                    data-clip={job.id}
                    data-range-start={range?.[0]}
                    data-range-end={range?.[1]}
                    controlsList="nodownload noremoteplayback nofullscreen"
                    disablePictureInPicture
                    controls={!inline && !fullscreen}
                    playsInline
                    src={data}
                    ref={video}
                    data-blank={videoHidden || undefined}
                    style={{
                      ...(filterCSS && { filter: filterCSS }),
                      ...(videoHidden || activeSecondarySource ? { opacity: 0 } : {}),
                    }}
                    onLoadedMetadata={metadata}
                    onTimeUpdate={timestamp}
                    onSeeked={timestamp}
                    onError={problem}
                  />
                  {activeSecondarySource && secondaryData[activeSecondarySource] && (
                    <video
                      ref={secondaryVideo}
                      muted
                      playsInline
                      src={secondaryData[activeSecondarySource]}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        objectFit: 'contain',
                        ...(filterCSS && { filter: filterCSS }),
                      }}
                    />
                  )}
                </>
              ) : (
                <>
                  <AudioLines size={42} />
                  <audio
                    ref={audio}
                    controls
                    src={data}
                    onLoadedMetadata={metadata}
                    onTimeUpdate={timestamp}
                    onSeeked={timestamp}
                    onError={problem}
                  />
                </>
              )}
              {editable && (
                <VideoOverlay
                  job={job}
                  player={video.current}
                  current={at}
                  active={active}
                  select={selectText}
                />
              )}
              {pinning && (
                <button
                  type="button"
                  className="mq-pick-point"
                  aria-label="Choose a focus point"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      setPinning(false)
                    }
                  }}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    setPoint({
                      x: e.detail ? (e.clientX - rect.x) / rect.width : 0.5,
                      y: e.detail ? (e.clientY - rect.y) / rect.height : 0.5,
                    })
                    setPinning(false)
                    document.querySelector<HTMLInputElement>('#mq-note')?.focus()
                  }}
                >
                  <span>Click a detail</span>
                </button>
              )}
              {point && (
                <i
                  aria-hidden
                  className="mq-point"
                  style={{ left: point.x * 100 + '%', top: point.y * 100 + '%' }}
                />
              )}
            </div>
          </div>
        ) : job.kind === 'video' && isPending(job) ? (
          <RenderingVideo space={w} job={job} />
        ) : (
          <div className="mq-pending">
            {isPending(job) || (job.stage === 'ready' && !error) ? (
              <LoaderCircle className="cp-spin" size={22} />
            ) : (
              <CircleAlert size={22} />
            )}
            <strong>
              {job.stage === 'ready'
                ? error
                  ? 'Preview unavailable'
                  : 'Loading preview'
                : stateName[job.stage]}
            </strong>
            {isPending(job) && <span>Keep working while the queue runs.</span>}
            {job.stage === 'interrupted' && <span>No new request has been sent.</span>}
            {job.error && <InlineError message={job.error} />}
          </div>
        )}
        {/* Keep timeline audio mounted while the picture is in full screen. */}
        {editable && video.current && importAudio && (
          <StudioTimeline
            job={job}
            data={data}
            player={video.current}
            previewVolume={fullscreen ? volume : undefined}
            range={range}
            onRange={selectRange}
            activeCaption={active}
            onSelectCaption={(id) => {
              selectText(id)
              setPinning(false)
            }}
            activeComment={activeComment}
            onComment={chooseComment}
            importMedia={importAudio}
            onGenerateAudio={() => {
              video.current?.pause()
              const prompt =
                'Audio for this clip at ' + (span || stamp(video.current?.currentTime ?? at)) + ' — '
              update((s) => {
                const chat = current(s).c
                if (!chat.draft.startsWith(prompt)) chat.draft = prompt + chat.draft
              })
              focusChat()
            }}
            onAttachRange={() => void feedback(true)}
            attaching={busy}
            undoCut={undoCut}
            redoCut={redoCut}
            commentsButton={
              <VideoComments
                key={c.id}
                notebook={commentSession}
                job={job}
                player={video.current}
                currentTime={at}
                active={activeComment}
                choose={chooseComment}
                request={initial}
                prepare={() => {
                  setPinning(false)
                  selectText(undefined)
                }}
                onChat={focusChat}
                capture={(name) => pixels(video.current!, name, job.overlays)}
              />
            }
          />
        )}
        {data && playing && loaded && !editable && (
          <MediaTimeline
            data={data}
            player={video.current || audio.current}
            current={at}
            range={range}
            track={track}
            onRange={selectRange}
            onLevels={setLevels}
          />
        )}
        {!local && !editable && !(job.kind === 'image' && job.origin) && (
          <details open={!data && !(job.kind === 'video' && isPending(job))}>
            <summary>Prompt</summary>
            <p>{job.prompt}</p>
          </details>
        )}
        {data && !editable && ['image', 'video'].includes(job.kind) && (
          <div className="mq-feedback">
            <label htmlFor="mq-note">
              {inline ? 'Feedback' : 'Changes'} {timecode && <time>{span || 'at ' + timecode}</time>}
            </label>
            <div>
              <input
                id="mq-note"
                onFocus={() => {
                  video.current?.pause()
                  audio.current?.pause()
                }}
                value={note}
                onChange={(e) => write(e.target.value)}
                placeholder="What would you like to change?"
              />
              <Btn
                title="Attach to chat"
                className={inline ? 'primary' : undefined}
                disabled={busy}
                onClick={() => void feedback(true)}
              >
                <MessageCircle size={15} /> Attach to chat
              </Btn>
            </div>
            {job.kind === 'video' && (
              <p>
                {span
                  ? 'Attach up to three frames and the selected times.'
                  : 'Attach this frame and its timestamp.'}{' '}
                Audio stays on this Mac.
              </p>
            )}
          </div>
        )}
        {!inline && reviewOnly && (
          <p role="status">Review only. Use a smaller file to place it on the canvas.</p>
        )}
        {error && <InlineError message={error} />}
      </div>
      {(!inline || !data) && (
        <footer>
          {isPending(job) ? (
            <Btn title="Stop job" onClick={() => stopJob(job.id)}>
              <Square size={13} fill="currentColor" />
              {job.stage === 'queued' ? 'Cancel job' : job.motion ? 'Stop render' : 'Stop waiting'}
            </Btn>
          ) : (
            <>
              {variation}
              {!data && job.remoteId && (
                <Btn title="Check video status" onClick={() => resumeJob(job.id)}>
                  Check video status
                </Btn>
              )}
              {!inline && data && (
                <>
                  <span className="grow" />
                  <select aria-label="Place on" value={dest} onChange={(e) => target(e.target.value)}>
                    {!board && <option value={dest}>Choose destination</option>}
                    {d.frames.map((b, i) => (
                      <option key={b.id} value={b.id}>
                        {i + 1} · {b.name}
                      </option>
                    ))}
                  </select>
                  {job.target && job.frame === dest && (
                    <Btn title="Replace original layer" onClick={() => insert(true)}>
                      Replace layer
                    </Btn>
                  )}
                  <Btn
                    title="Insert as new layer"
                    className="primary"
                    disabled={!board || !!c.creating || reviewOnly}
                    onClick={() => insert(false)}
                  >
                    Insert
                  </Btn>
                </>
              )}
            </>
          )}
        </footer>
      )}
    </div>
  )
}
function useImportClip(frame: Board, show: (id: string) => void) {
  const { w, d } = current(useEditorDB())
  const [adding, importing] = useState(false)
  const [importError, report] = useState('')
  async function importClip(activate = true) {
    importing(true)
    report('')
    try {
      const item = await window.studio.importMedia()
      if (!item) return
      const { id, kind, duration, name, size, converted } = item
      update((state) => {
        const space = state.projects.flatMap((p) => p.workspaces).find((s) => s.id === w.id)
        if (!space?.data.designs.find((s) => s.id === d.id))
          throw Error('Reopen the original design to import this clip.')
        space.media ??= []
        space.media.unshift({
          id,
          kind,
          stage: 'ready',
          created: Date.now(),
          duration,
          design: d.id,
          frame: frame.id,
          prompt: name,
          local: { name, size, converted },
        })
      })
      if (current().d.id === d.id && current().w.id === w.id) {
        if (activate) show(id)
        return current().w.media?.find((j) => j.id === id)
      }
    } catch (error) {
      report(cleanError(error))
    } finally {
      importing(false)
    }
  }
  return { adding, importError, importClip }
}

function ClipName({ name }: { name: string }) {
  // Keep the edit label and extension visible when similar filenames get truncated.
  const split = name.lastIndexOf(' · ')
  if (split < 1) return <>{name}</>
  return (
    <>
      <span>{name.slice(0, split)}</span>
      <span>{name.slice(split)}</span>
    </>
  )
}

export function ClipList({
  jobs,
  currentID,
  picker = false,
  show,
}: {
  jobs: MediaJob[]
  currentID?: string
  picker?: boolean
  show: (id: string) => void
}) {
  return (
    <>
      {jobs.map((j) => {
        const Icon = icons[j.kind]
        const name =
          j.local?.name ?? j.motion?.name ?? (j.kind === 'image' && j.origin ? 'Chat image' : j.prompt)
        const detail = [
          j.local && j.kind === 'speech' ? 'Audio' : mediaTitles[j.kind],
          j.duration > 0 ? (j.local ? stamp(j.duration) : j.duration + 's') : '',
          j.local || (picker && j.stage === 'ready') ? '' : stateName[j.stage],
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <Btn
            title={name}
            aria-description={detail}
            className="mq-item"
            aria-current={currentID === j.id ? 'true' : undefined}
            key={j.id}
            onClick={() => show(j.id)}
          >
            <Icon size={picker ? 20 : 16} />
            <span>
              <strong>{picker ? <ClipName name={name} /> : name}</strong>
              <small>{detail}</small>
            </span>
            {j.stage === 'generating' ? (
              <LoaderCircle className="cp-spin" size={14} />
            ) : j.stage === 'failed' || j.stage === 'interrupted' ? (
              <CircleAlert size={14} />
            ) : (picker ? currentID === j.id : j.stage === 'ready') ? (
              <Check size={14} />
            ) : null}
          </Btn>
        )
      })}
    </>
  )
}
export function MediaPanel(props: PanelProps) {
  const { w, d } = current(useEditorDB())
  const jobs = (w.media || []).filter((job) => job.design === d.id)
  const [selected, show] = useState(props.initial?.jobId ?? (props.initial ? '' : jobs[0]?.id || ''))
  const [draft, compose] = useState<Brief>(props.initial?.jobId ? {} : props.initial || {})
  const [rev, reset] = useState(0)
  const sheet = useRef<HTMLDivElement>(null)
  const job = jobs.find((j) => j.id === selected)
  const create = (brief: Brief) => {
    compose(brief)
    reset((n) => n + 1)
    show('')
  }
  const pending = jobs.filter(isPending).length
  const { adding, importError, importClip } = useImportClip(props.frame, show)
  useEffect(() => {
    const prev = document.activeElement
    if (!sheet.current?.contains(prev)) sheet.current?.querySelector('button')?.focus()
    return () => {
      if (prev instanceof HTMLElement && prev.isConnected) prev.focus({ preventScroll: true })
    }
  }, [])
  function trap(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      props.close()
      return
    }
    if (e.key !== 'Tab') return
    const focusable = sheet.current!.querySelectorAll<HTMLElement>(
      'button:enabled,input:enabled,textarea:enabled,summary,select:enabled,audio,video',
    )
    const first = focusable[0],
      last = focusable[focusable.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last?.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first?.focus()
    }
  }
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) props.close()
      }}
    >
      <div
        ref={sheet}
        className="mq-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Media queue"
        onKeyDown={trap}
      >
        <aside>
          <div className="mq-nav">
            <strong>Media queue</strong>
          </div>
          <Btn title="Create media" className="mq-new" aria-pressed={!job} onClick={() => show('')}>
            <ImagePlus size={16} />
            Generate image
          </Btn>
          <Btn
            title="Import video or audio"
            disabled={adding}
            className="mq-new"
            onClick={() => void importClip()}
          >
            {adding ? <LoaderCircle className="cp-spin" size={16} /> : <FileUp size={16} />}
            {adding ? 'Preparing clip…' : 'Import video or audio'}
          </Btn>
          {importError && <InlineError message={importError} />}
          <div className="mq-caption">In this design {pending > 0 && <span>{pending} pending</span>}</div>
          <section>
            {!jobs.length && <p>Imported and generated files will appear here.</p>}
            <ClipList jobs={jobs} currentID={job?.id} show={show} />
          </section>
        </aside>
        <section>
          <header>
            <h2>{job ? 'Review media' : draft.parent ? 'Create variation' : 'Generate media'}</h2>
            <span>{d.name}</span>
            <Btn title="Close" onClick={props.close}>
              <X size={16} />
            </Btn>
          </header>
          {job ? (
            <Result key={job.id} {...props} job={job} create={create} />
          ) : (
            <Creator
              key={rev}
              initial={draft}
              frame={props.frame}
              selected={props.selected}
              onQueued={(id) => {
                show(id)
                compose({})
              }}
            />
          )}
        </section>
      </div>
    </div>
  )
}

type StageProps = { open: MediaOpen; onChat: () => void; onOpen: (open: MediaOpen) => void }
export function VideoStage({ open, onChat, onOpen }: StageProps) {
  const { w, d, c } = current(useEditorDB())
  // Keep the user's review while switching clips without retaining media buffers.
  const [reviews] = useState(() => new Map<string, Review>())
  const [commentSession] = useState<VideoCommentSession>(() => ({ placing: false }))
  const jobs = (w.media || []).filter((job) => job.design === d.id)
  const frame = d.frames[0]
  const draft: Brief = open
  const nativeRequest = !open.jobId && open.kind === 'video' && !open.eleven
  const creating =
    !nativeRequest && !open.jobId && !!(open.kind || open.prompt || open.referenceId || draft.parent)
  // Once a clip has been opened from search, the explicit job can outlive
  // a new take. Follow newly queued renders, then allow manual review again.
  const newest = jobs[0]?.id
  const head = useRef(newest)
  const justQueued =
    head.current !== newest && (jobs[0]?.motion || jobs[0]?.filmEdit) && w.activeVideo?.[d.id] === newest
  useEffect(() => {
    head.current = newest
    if (justQueued && open.jobId && open.jobId !== newest) onOpen({})
  }, [newest, justQueued, open.jobId, onOpen])
  const currentID = justQueued ? newest : (open.jobId ?? w.activeVideo?.[d.id])
  const job = creating ? undefined : (jobs.find((j) => j.id === currentID) ?? jobs[0])
  const turn = useVideoTurn(w, d.id)
  useEffect(() => {
    if (!nativeRequest) return
    onOpen({})
    onChat()
  }, [open])
  const last = useRef<string | undefined>(job?.id)
  useEffect(() => {
    if (!job) return
    last.current = job.id
    if (w.activeVideo?.[d.id] !== job.id)
      update((s) => {
        const active = current(s)
        if (active.d.id === d.id) (active.w.activeVideo ??= {})[d.id] = job.id
      })
  }, [job?.id, d.id])
  const show = (jobId: string) => onOpen({ jobId })
  const parent = job?.filmEdit && jobs.find((take) => take.id === job.parent)
  const child = job && jobs.find((take) => take.filmEdit && take.parent === job.id)
  const undoCut = parent ? () => show(parent.id) : undefined
  const redoCut = child ? () => show(child.id) : undefined
  const { adding, importClip, importError } = useImportClip(frame, show)
  const pending = jobs.filter(isPending).length
  const importAction = (
    <Btn title="Import video or audio" disabled={adding} onClick={() => void importClip()}>
      {adding ? <LoaderCircle className="cp-spin" size={16} /> : <FileUp size={16} />}
      <span>{adding ? 'Preparing clip…' : job ? 'Import' : 'Import video or audio'}</span>
    </Btn>
  )
  const actions = (
    <div className="mq-stage-actions">
      {importAction}
      <Btn title="Create video in chat" onClick={onChat}>
        <VideoIcon size={16} />
        <span>New video</span>
      </Btn>
    </div>
  )
  const film = job?.kind === 'video'
  const clipName = film ? (job.local?.name ?? job.motion?.name ?? d.name) : d.name
  const bar = (
    <>
      {creating ? (
        <Btn title="Back to clips" onClick={() => onOpen(last.current ? { jobId: last.current } : {})}>
          <ArrowLeft size={16} />
          {jobs.length ? 'Back to clips' : 'Back to video'}
        </Btn>
      ) : jobs.length ? (
        <Menu
          title="Media queue"
          trigger={
            <>
              {pending ? (
                <LoaderCircle className="cp-spin" size={16} />
              ) : film ? (
                <VideoIcon size={16} />
              ) : (
                <AudioLines size={16} />
              )}
              <span className="mq-clip-name" title={clipName}>
                <ClipName name={clipName} />
              </span>
              {pending > 0 && <small>{pending} active</small>}
              <ChevronDown size={13} />
            </>
          }
        >
          {(hide) => (
            <>
              <div className="mq-clip-header">
                <b>Project clips</b>
                <span>{pending ? pending + ' pending' : jobs.length}</span>
              </div>
              <div className="mq-clip-list">
                <ClipList
                  picker
                  jobs={jobs}
                  currentID={job?.id}
                  show={(id) => {
                    hide()
                    show(id)
                  }}
                />
              </div>
              {job?.kind === 'video' && (
                <>
                  <hr />
                  <Btn
                    title="Create video in chat"
                    onClick={() => {
                      hide()
                      onChat()
                    }}
                  >
                    <Plus size={16} />
                    New video
                  </Btn>
                  {job.stage === 'ready' && (
                    <Btn
                      title="Save original"
                      onClick={() => {
                        hide()
                        void window.studio.downloadMedia(job.id).catch(fail)
                      }}
                    >
                      <Download size={16} />
                      Save source MP4
                    </Btn>
                  )}
                </>
              )}
            </>
          )}
        </Menu>
      ) : (
        <VideoIcon size={17} />
      )}
      {(creating || !jobs.length) && <strong>{d.name}</strong>}
      {film ? (
        <div className="mq-stage-actions">
          {undoCut && (
            <Btn title="Undo video edit" aria-keyshortcuts="Meta+Z" onClick={undoCut}>
              <Undo2 size={16} />
            </Btn>
          )}
          {redoCut && (
            <Btn title="Redo video edit" aria-keyshortcuts="Meta+Shift+Z" onClick={redoCut}>
              <Redo2 size={16} />
            </Btn>
          )}
          {importAction}
        </div>
      ) : (
        job && actions
      )}
    </>
  )
  return (
    <main className="mq-panel mq-video-stage" aria-label="Video project">
      {!film && <div className="mq-stage-bar">{bar}</div>}
      {importError && (
        <div className="mq-import-error">
          <InlineError message={importError} />
        </div>
      )}
      {job ? (
        <Result
          stageBar={film ? bar : undefined}
          undoCut={undoCut}
          redoCut={redoCut}
          reviews={reviews}
          commentSession={commentSession}
          importAudio={() => importClip(false)}
          key={job.id}
          job={job}
          frame={frame}
          initial={open}
          focusChat={onChat}
          create={onOpen}
        />
      ) : !creating && turn ? (
        <CreatingVideo space={w} chat={turn} onChat={onChat} />
      ) : !creating ? (
        <div className="mq-stage-empty">
          <div className="mq-start">
            <h2>{c.draft.trim() ? 'Your video brief is in chat' : 'Start a video'}</h2>
            <div className="mq-local">
              <Btn title="Describe in chat" className="primary" onClick={onChat}>
                <MessageCircle size={16} /> {c.draft.trim() ? 'Open draft' : 'Describe in chat'}
              </Btn>
              {importAction}
            </div>
          </div>
        </div>
      ) : (
        <div className="mq-stage-create">
          <h2>
            {draft.eleven ? 'ElevenLabs video' : draft.parent ? 'Create variation' : 'Generate media'}
          </h2>
          <Creator
            inline
            focusChat={onChat}
            key={JSON.stringify([open.kind, open.prompt, open.referenceId, draft.parent, open.origin])}
            initial={draft}
            frame={frame}
            onQueued={show}
          />
        </div>
      )}
    </main>
  )
}
