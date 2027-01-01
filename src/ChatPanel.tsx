import { pasteCaption } from './attachments'
import { InlineError } from './InlineError'
import { sketchCount } from './sketches'
import { ChatComposer, ChatFrame, ChatFeed } from './ChatFrame'
import { agentCommand, delegation } from './subagents'
import { Markdown } from './SystemText'
import { RevisionView } from './RevisionView'
import { ChatSuggestions } from './ChatSuggestions'
import { DraftBack } from './DraftStage'
import { useThumbnail } from './thumbnail-visibility'
import { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  Columns2,
  GitBranch,
  ArrowUpRight,
  ArrowUp,
  Check,
  Copy,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  CornerUpRight,
  Undo2,
  Redo2,
  LoaderCircle,
  MessageSquare,
  PanelRightOpen,
  Maximize2,
  MousePointer2,
  Square,
  SquarePen,
  X,
  Pencil,
  Clapperboard,
  Play,
  Download,
  RotateCcw,
} from 'lucide-react'
import { canPatch } from './chat-edits'
import { partialAnswer } from './answer-json'
import { stageReader } from './output-stage'
import { clipForProposal } from './video-proposal'
import { pauseComments, queueLabel } from './comment-queue'
import { createPortal } from 'react-dom'
import { Artwork, Preview } from './Canvas'
import { photos } from './html'
import { formats } from './templates'
import type { Asset, Board, Design, Message, Proposal, Target } from './model'
import {
  current,
  edit,
  removeSketches,
  update,
  writeChatDraft,
  useDB,
  useEditorDB,
  fail,
  notice,
} from './store'
import { activateChat, activateDesign, codingSource, covers } from './model'
import { usePreferences } from './preferences'
import { AgentMenu, Timeline } from './Activity'
import { ChatQueues, FollowUpDelivery } from './CommentQueue'
import {
  sessions,
  thread,
  newChat,
  running,
  send,
  apply,
  stopReply,
  sendFollowUp,
  queueMessage,
  queuedMessages,
  immediateMode,
} from './dispatch'
import { describeContext, mediaBrief } from './assistant'
import {
  commentTime,
  durationFor,
  imageModels,
  maxPrompt,
  mediaTitles,
  parseMedia,
  usesElevenLabs,
  type MediaJob,
  type MediaSuggestion,
  type MediaOpen,
} from './media-types'
import { enqueue, mediaFrame, place, resumeJob, stopJob } from './media-queue'
import { ElevenLabsIcon, ElevenLabsKeyForm, openConnectors, useElevenLabsKey } from './ElevenLabsSetup'
import { AudioTake, GeneratingStage, InlineVideoPreview } from './MediaWidgets'
import { Btn, Menu, Down, icons } from './ui'
import { unitName } from './design-tools'
import {
  useVoice,
  useAttachments,
  AttachmentMenu,
  ChatTools,
  DraftFiles,
  AttachmentCard,
  ClipCard,
  Mic,
  Reading,
} from './Inputs'
import './chat.css'
import { FavoritePicker, modelLabel } from './FavoritePicker'

import { effectiveModel, textOnly } from './provider-options'
import { Mark, useProviderInfo } from './HarnessMark'
export { Mark, useProviderInfo }
export { ProviderSettings } from './AccountSettings'

function CompareChange({ proposal }: { proposal: Proposal }) {
  const { w } = current(useEditorDB())
  const [focus, show] = useState<'before' | 'after'>('after')
  const [expanded, expand] = useState(false)
  const design = w.data.designs.find((d) => d.frames.some((f) => f.id === proposal.frame))
  const original = design?.frames.find((f) => f.id === proposal.frame)
  if (!original || !design) return <p>Original frame unavailable</p>
  const versions = (['before', 'after'] as const).map((key) => ({
    ...original,
    dc: proposal.dc?.[key],
    w: proposal.w ?? original.w,
    h: proposal.h ?? original.h,
    html: proposal[key],
    id: key,
    name: key === 'before' ? 'Before' : 'After',
  }))
  const preview = versions[focus === 'before' ? 0 : 1]
  return (
    <div className="cp-compare">
      <div className="cp-compare-tools">
        <div className="row">
          {versions.map((f) => (
            <Btn key={f.id} title={f.name} aria-pressed={focus === f.id} onClick={() => show(f.id)}>
              {f.name}
            </Btn>
          ))}
        </div>
        <Btn
          title="Compare side by side"
          onClick={() => {
            expand(true)
          }}
        >
          <Columns2 /> Compare
        </Btn>
      </div>
      <Btn
        title="Compare at full size"
        style={{ aspectRatio: preview.w / preview.h }}
        onClick={() => {
          expand(true)
        }}
      >
        <Artwork b={preview} assets={w.data.assets} />
        <Maximize2 />
      </Btn>
      {expanded &&
        createPortal(
          <RevisionView
            name={original.name}
            versions={versions}
            assets={w.data.assets}
            close={() => expand(false)}
          />,
          document.body,
        )}
    </div>
  )
}
function ProposalRow({ proposal, position }: { proposal: Proposal; position?: number }) {
  const [open, toggle] = useState(false)
  return (
    <details
      onToggle={(e) => {
        const row = e.currentTarget
        toggle(row.open)
        if (row.open)
          requestAnimationFrame(() => {
            const group = row.parentElement
            const feed = row.closest('.cp-feed')
            if (group && feed)
              (group.offsetHeight < feed.clientHeight - 24 ? group : row).scrollIntoView({
                block: 'nearest',
              })
          })
      }}
    >
      <summary title={proposal.name}>
        {position && <small>{String(position).padStart(2, '0')}</small>}
        <span>{proposal.name}</span>
        <ChevronRight aria-hidden="true" />
      </summary>
      {open && <CompareChange proposal={proposal} />}
    </details>
  )
}
type OpenArtifact = (design: string, frame?: string, jobId?: string, fullscreen?: boolean) => void
function Creation({ design, openArtifact }: { design: Design; openArtifact: OpenArtifact }) {
  const { w } = current(useEditorDB())
  const [index, go] = useState(0)
  const [expanded, expand] = useState(false)
  const frame = design.frames[index] ?? design.frames[0]
  const accepted = w.data.designs.find((d) => d.id === design.id)
  const count = design.frames.length
  const Icon = icons[design.kind]
  const open = () => {
    if (!accepted) return expand(true)
    const target = accepted.frames.find((f) => f.id === frame.id)
    openArtifact(design.id, target?.id)
  }
  return (
    <div className="cp-creation">
      <Btn
        className="cp-artwork"
        title={accepted ? 'Open design' : 'Preview design'}
        onClick={open}
        style={{ aspectRatio: Math.max(1.25, Math.min(2, frame.w / frame.h)) }}
      >
        <Artwork b={frame} assets={w.data.assets} />
      </Btn>
      <div className="cp-artifact-info">
        <Icon aria-hidden="true" />
        <div>
          <b title={design.name}>{design.name}</b>
          <small>
            {formats[design.kind][0]} · {count > 1 ? frame.name : frame.w + ' × ' + frame.h}
          </small>
        </div>
        {count > 1 && (
          <div className="cp-stepper" role="group" aria-label="Browse design">
            <Btn title="Previous design frame" disabled={!index} onClick={() => go(index - 1)}>
              <ChevronLeft />
            </Btn>
            <output aria-label={unitName(design.kind)}>
              {index + 1} / {count}
            </output>
            <Btn title="Next design frame" disabled={index === count - 1} onClick={() => go(index + 1)}>
              <ChevronRight />
            </Btn>
          </div>
        )}
        {accepted ? (
          <Btn title="Preview design" onClick={() => expand(true)}>
            <Maximize2 />
          </Btn>
        ) : (
          <Btn
            title="Restore design"
            className="primary"
            onClick={() => {
              edit((_, w) => {
                w.data.designs.push(structuredClone(design))
                const thread = w.chats.find((c) => c.id === w.thread)!
                delete thread.creating
                delete thread.device
                delete thread.followSystem
                activateDesign(w, design.id, w.thread)
              })
              openArtifact(design.id)
            }}
          >
            Restore design
          </Btn>
        )}
      </div>
      {expanded &&
        createPortal(
          <div className="cp-creation-preview">
            <Preview
              d={design}
              b={frame}
              assets={w.data.assets}
              close={() => expand(false)}
              select={(id) => go(design.frames.findIndex((f) => f.id === id))}
            />
          </div>,
          document.body,
        )}
    </div>
  )
}
type BoardIndex = {
  frames: Map<string, Board>
  owners: Map<string, Design>
  positions: Map<string, number>
}
function Changes({ msg, index, boards }: { msg: Message; index: number; boards: BoardIndex }) {
  const [expanded, setExpanded] = useState(false)
  const list = msg.proposals
  if (!list?.length || msg.skipped) return null
  const { frames, owners, positions } = boards
  const applied = canPatch(frames, list, true)
  const stale = !applied && !canPatch(frames, list, false)
  const owner = owners.get(list[0].frame)
  const sameDesign = owner && list.every((p) => owners.get(p.frame) === owner)
  const count = list.length
  let summary = applied ? 'Applied' : 'Changes undone'
  if (applied && count > 1)
    summary = sameDesign
      ? count + ' ' + unitName(owner.kind).toLowerCase() + 's updated'
      : count + ' changes applied'
  const collapsible = count > 4
  const visible = collapsible && !expanded ? list.slice(0, 3) : list
  return (
    <div className="cp-changes cp-review">
      {!stale && (
        <div className="cp-done">
          {applied ? <Check aria-hidden="true" /> : <Undo2 aria-hidden="true" />}
          <strong>{summary}</strong>
          <Btn title={applied ? 'Undo changes' : 'Redo changes'} onClick={() => apply(index, !!applied)}>
            {applied ? <Undo2 /> : <Redo2 />}
            {applied ? 'Undo' : 'Redo'}
          </Btn>
        </div>
      )}
      {visible.map((p) => (
        <ProposalRow
          key={p.frame}
          proposal={p}
          position={count > 1 && sameDesign ? positions.get(p.frame) : undefined}
        />
      ))}
      {collapsible && (
        <Btn
          className="cp-more-changes"
          title={expanded ? 'Show fewer changes' : 'Show all changes'}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : 'Show ' + (count - visible.length) + ' more'}
          <ChevronDown />
        </Btn>
      )}
      {stale && (
        <p>
          {msg.applied
            ? 'Applied to an earlier version'
            : 'The design changed. Ask again for an updated proposal.'}
        </p>
      )}
    </div>
  )
}
function TimelineEdits({ index }: { index: number }) {
  const { w, c } = current(useEditorDB())
  const message = c.messages[index],
    proposal = message.timeline!
  const undo = !!message.applied
  const fresh = !!clipForProposal(w, proposal, undo)
  const action = undo ? 'Undo timeline edits' : 'Redo timeline edits'
  return (
    <div className="cp-changes cp-video-edits">
      {proposal.summary.map((text, i) => (
        <div key={i}>{text}</div>
      ))}
      {fresh ? (
        <Btn
          title={action}
          className={undo ? '' : 'primary'}
          onClick={() =>
            update((s) => {
              const cur = current(s),
                msg = cur.c.messages[index]
              if (
                cur.c.id !== c.id ||
                index < (cur.c.historyThrough ?? 0) ||
                !msg?.timeline ||
                !!msg.applied !== undo
              )
                return
              const clip = clipForProposal(cur.w, msg.timeline, undo)
              if (!clip) return
              const state = undo ? msg.timeline.before : msg.timeline.after
              clip.sourceMuted = state.sourceMuted
              clip.sourceVolume = state.sourceVolume
              clip.mix = state.mix.map((l) => ({ ...l }))
              clip.overlays = state.overlays.map((l) => ({ ...l }))
              if (state.clips) clip.clips = state.clips.map((b) => ({ ...b }))
              else delete clip.clips
              if (state.sourceAudio) clip.sourceAudio = state.sourceAudio.map((a) => ({ ...a }))
              else delete clip.sourceAudio
              if (state.adjust) clip.adjust = { ...state.adjust }
              else delete clip.adjust
              msg.applied = !undo
            })
          }
        >
          {action}
        </Btn>
      ) : (
        <p>{undo ? 'Applied earlier.' : 'The clip changed. Ask for an updated edit.'}</p>
      )}
    </div>
  )
}
function openMedia(detail?: MediaOpen) {
  window.dispatchEvent(new CustomEvent('open-media', { detail }))
}
const renderState: Record<MediaJob['stage'], string> = {
  queued: 'Video queued',
  generating: 'Rendering video',
  ready: 'Clip ready',
  stopped: 'Render stopped',
  interrupted: 'Render interrupted',
  failed: 'Render failed',
}
// Capture a frame once, then release the decoder and the full movie. Only
// visible chat results need a thumbnail, and playback stays in the viewer.
function ClipStill({ id }: { id: string }) {
  const { box, visible } = useThumbnail<HTMLCanvasElement>()
  const [captured, setCaptured] = useState(false)
  useEffect(() => {
    const canvas = box.current
    if (!canvas || !visible || captured) return
    const video = document.createElement('video')
    video.muted = true
    let disposed = false
    const release = () => {
      disposed = true
      video.onloadedmetadata = video.onseeked = video.onerror = null
      video.removeAttribute('src')
      video.load()
    }
    video.onloadedmetadata = () => {
      if (!Number.isFinite(video.duration) || !video.duration) return release()
      video.currentTime = video.duration * 0.25
    }
    video.onseeked = () => {
      const ctx = canvas.getContext('2d')
      if (ctx && video.videoWidth && video.videoHeight) {
        const scale = Math.min(1, 900 / video.videoWidth, 540 / video.videoHeight)
        canvas.width = Math.round(video.videoWidth * scale)
        canvas.height = Math.round(video.videoHeight * scale)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        setCaptured(true)
      }
      release()
    }
    video.onerror = release
    void window.studio
      .readMedia(id)
      .then((data) => {
        if (!disposed && /^data:video\/(mp4|webm);base64,/.test(data)) video.src = data
      })
      .catch(release)
    return release
  }, [visible, captured, id, box])
  return <canvas aria-hidden="true" ref={box} />
}

function VideoRender({ id, openArtifact }: { id: string; openArtifact: OpenArtifact }) {
  const { w, d } = current(useEditorDB())
  const job = w.media?.find((item) => item.id === id && item.kind === 'video')
  const design = w.data.designs.find((item) => item.id === job?.design)
  if (!job || !design || !(job.motion || job.filmEdit)) return null
  const pending = job.stage === 'queued' || job.stage === 'generating'
  const ready = job.stage === 'ready'
  const elsewhere = job.design !== d.id
  const spatial = job.motion?.html.includes('data-sorolla-3d')
  const action = elsewhere ? 'Open video' : ready ? 'Open clip' : 'View render'
  const open = () => openArtifact(job.design, undefined, job.id, ready)
  const name = job.motion?.name || design.name
  return (
    <div className="cp-render" data-stage={job.stage}>
      {ready && (
        <Btn title={action} className="cp-clip-preview" onClick={open}>
          <ClipStill key={id} id={id} />
          <Play fill="currentColor" aria-hidden="true" />
        </Btn>
      )}
      {pending && (
        <div className="cp-render-progress">
          {job.motion && !spatial && (
            <div className="cp-render-scene" style={{ aspectRatio: job.motion.w / job.motion.h }}>
              <Artwork
                b={{
                  id: job.id,
                  name,
                  w: job.motion.w,
                  h: job.motion.h,
                  html: job.motion.html,
                  x: 0,
                  y: 0,
                  pins: [],
                }}
                assets={w.data.assets}
              />
            </div>
          )}
          <GeneratingStage
            kind="video"
            stage={job.stage === 'queued' ? 'queued' : 'generating'}
            label="Rendering video"
          />
        </div>
      )}
      {job.earlierSource && (
        <div className="cp-version-note">
          Based on “{job.earlierSource}” as it was when you sent the request. Your newer edits are
          unchanged.
        </div>
      )}
      <div className="cp-clip-info">
        <div>
          <b title={name}>{name}</b>
          <small role={ready || pending ? undefined : 'status'}>
            <span className="cp-clip-tag">
              {!ready && !pending
                ? renderState[job.stage]
                : spatial
                  ? '3D Scene'
                  : job.filmEdit
                    ? 'Edited take'
                    : 'Video clip'}
            </span>
            {job.duration > 0 && ' · ' + Number(job.duration.toFixed(2)) + 's'}
          </small>
        </div>
        {!ready && (
          <Btn title={action} onClick={open}>
            {action}
          </Btn>
        )}
        {!elsewhere &&
          (job.filmEdit && job.parent ? (
            <Btn title="Compare with previous take" onClick={() => openMedia({ jobId: job.parent })}>
              Previous take
            </Btn>
          ) : (
            <Btn
              title="Edit scene"
              aria-description={spatial ? 'Edit this 3D scene in chat' : 'Open this scene in Motion'}
              onClick={() => {
                if (!spatial) return window.dispatchEvent(new CustomEvent('edit-scene', { detail: job.id }))
                openArtifact(job.design, undefined, job.id, false)
                thread((t) => {
                  if (!t.draft) t.draft = 'Update this 3D scene by '
                })
                requestAnimationFrame(() =>
                  document.querySelector<HTMLTextAreaElement>('.cp-composer textarea')?.focus(),
                )
              }}
            >
              <SquarePen />
              Edit scene
            </Btn>
          ))}
      </div>
      {!ready && !pending && job.error && <p role="alert">{job.error}</p>}
    </div>
  )
}
function ElevenLabsSetupCard() {
  const { connected } = useElevenLabsKey()
  return (
    <div className="cp-media-card cp-eleven-setup" data-connected={connected ? 'true' : 'false'}>
      <div className="cp-media-body">
        <div className="cp-media-top">
          <span className="cp-media-head">
            <strong>
              <ElevenLabsIcon />
              {connected ? 'ElevenLabs connected' : 'Set up ElevenLabs'}
            </strong>
            <small>
              {connected
                ? 'Ready for voiceover, sound effects, music, images and video.'
                : 'Add your API key to make voiceover, sound effects, music, images and video.'}
            </small>
          </span>
          <Btn title="Open Connectors settings" onClick={openConnectors}>
            Connectors
          </Btn>
        </div>
        {connected === false && <ElevenLabsKeyForm compact />}
      </div>
    </div>
  )
}

function MediaProposal({
  suggestion,
  index,
  referenceId,
}: {
  suggestion: MediaSuggestion
  index: number
  referenceId?: string
}) {
  const { w, c, d } = current(useEditorDB())
  const jobs =
    w.media?.filter(
      (j) =>
        !j.motion &&
        (j.design === d.id || j.kind === 'image') &&
        j.origin?.chat === c.id &&
        j.origin.message === index,
    ) ?? []
  const job = jobs[0]
  const [takeId, selectTake] = useState('')
  // Restrict inline playback to the latest three takes of the same script.
  // The full queue remains available without decoding every previous file.
  const takes = jobs
    .filter(
      (j) => j.stage === 'ready' && j.kind === job.kind && j.prompt === job.prompt && j.voice === job.voice,
    )
    .slice(0, 3)
  const take = takes.find((j) => j.id === takeId) ?? takes[0]
  const { imageModel } = usePreferences()
  const { connected: elevenConnected } = useElevenLabsKey()
  const media = parseMedia(suggestion)
  const [editing, setEditing] = useState(false)
  const [prompt, setPrompt] = useState(media?.prompt ?? '')
  const [duration, setDuration] = useState(media ? durationFor(media.kind, media.duration) : 0)
  const [voice, setVoice] = useState(media?.voice ?? '')
  const [aspectRatio, setAspectRatio] = useState<MediaSuggestion['aspectRatio']>(
    media?.aspectRatio ?? (media?.kind === 'video' ? '16:9' : undefined),
  )
  const [resolution, setResolution] = useState<MediaSuggestion['resolution']>(
    media?.resolution ?? (media?.kind === 'video' ? '720p' : undefined),
  )
  const inDesign =
    job?.kind === 'image' &&
    job.stage === 'ready' &&
    job.design === d.id &&
    d.frames.some((f) => f.html.includes('@asset(media-' + job.id + ')'))
  const imageId = job?.stage === 'ready' && job.kind === 'image' ? job.id : undefined
  // Generated images already in the workspace are hydrated on open.
  // Avoid a second IPC copy, but retry unresolved disk references.
  const imageAsset = useMemo(() => {
    if (!imageId) return
    const asset = w.data.assets.find((a) => a.generated === imageId && a.id === 'media-' + imageId)
    return asset?.data.startsWith('data:image/') ? asset.data : undefined
  }, [imageId, w.data.assets])
  const [loaded, setLoaded] = useState<{ id: string; data: string }>()
  const data = imageAsset || (loaded?.id === imageId ? loaded?.data : '') || ''
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    if (imageId && !imageAsset && loaded?.id !== imageId) {
      void window.studio
        .readMedia(imageId)
        .then((result) => {
          if (live) setLoaded({ id: imageId, data: result })
        })
        .catch(() => {
          if (live) setError('Couldn’t load the preview. Try saving the image.')
        })
    }
    return () => {
      live = false
    }
  }, [imageId, imageAsset, loaded?.id])
  if (!media) return null
  const kind = job?.kind ?? media.kind
  const label = mediaTitles[kind].toLowerCase()
  const audio = kind === 'speech' || kind === 'sound' || kind === 'music'
  const elevenVideo = kind === 'video'
  const effectiveImageModel = job ? (job.imageModel ?? 'codex') : imageModel
  const needsEleven = usesElevenLabs(kind, effectiveImageModel)
  const missingKey = needsEleven && elevenConnected === false
  const destination = kind === 'image' ? imageModels[effectiveImageModel] : 'ElevenLabs'
  const shownDuration = job?.duration ?? (duration || media.duration)
  const limit = maxPrompt(kind)
  const activeClip =
    d.kind === 'video'
      ? w.media?.find(
          (item) =>
            item.design === d.id &&
            item.kind === 'video' &&
            item.stage === 'ready' &&
            item.id === (w.activeVideo?.[d.id] ?? item.id),
        )
      : undefined
  const addedToClip = !!(take && activeClip?.mix?.some((layer) => layer.source === take.id))
  const audioVoice = job ? job.voice : voice.trim()
  const audioTitle = kind === 'speech' ? audioVoice || 'Eldrin' : mediaTitles[kind]
  const audioModel = kind === 'speech' ? 'Multilingual v2' : kind === 'music' ? 'Music v2.5' : 'SFX v3'
  // One quiet line. Ratio and voice matter while choosing them, not afterwards.
  const details = [
    elevenVideo ? 'ElevenLabs Veo 3.1' : destination,
    shownDuration ? Number(shownDuration.toFixed(1)) + 's' : '',
    elevenVideo && !job ? (aspectRatio ?? '16:9') : '',
    elevenVideo ? (job?.resolution ?? resolution ?? '720p') : '',
  ]
    .filter(Boolean)
    .join(' · ')

  function startGeneration() {
    if (!media) return
    const text = (job && (kind === 'image' || audio) ? job.prompt : prompt).trim()
    if (!text || text.length > limit || (needsEleven && !elevenConnected)) return
    const target = mediaFrame(d, media)
    if (!target) return
    const refAsset = referenceId ? w.data.assets.find((a) => a.id === referenceId) : undefined
    setError('')
    try {
      const id = crypto.randomUUID()
      enqueue({
        id,
        ...target,
        kind,
        ...(kind === 'image' && { imageModel: effectiveImageModel }),
        prompt: text,
        duration: durationFor(kind, audio && job ? job.duration : duration),
        created: Date.now(),
        stage: 'queued',
        origin: { chat: c.id, message: index },
        ...(kind === 'speech' && audioVoice && { voice: audioVoice }),
        ...(aspectRatio &&
          (elevenVideo || (kind === 'image' && effectiveImageModel === 'elevenlabs')) && { aspectRatio }),
        ...(elevenVideo && resolution && { resolution }),
        ...(kind === 'image' && job?.reference
          ? { reference: job.reference, referenceLabel: job.referenceLabel }
          : refAsset &&
            (kind === 'image' || elevenVideo) && {
              reference: refAsset.data,
              referenceLabel: refAsset.name,
            }),
      })
      selectTake(id)
      setEditing(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start generation.')
    }
  }

  function addToClip(job: MediaJob) {
    if (!job || !activeClip) return
    const length = Math.min(activeClip.duration, job.duration || activeClip.duration)
    if (!Number.isFinite(length) || length <= 0) return
    update((state) => {
      const target = current(state).w.media?.find(
        (item) => item.id === activeClip.id && item.design === d.id,
      )
      if (!target || (target.mix?.length ?? 0) >= 8) return
      target.mix ??= []
      if (target.mix.some((layer) => layer.source === job.id)) return
      target.mix.push({
        id: crypto.randomUUID(),
        source: job.id,
        start: 0,
        trim: 0,
        duration: length,
        volume: 1,
        muted: false,
      })
    })
    notice('Added ' + label + ' to clip.')
  }

  async function insertOnCanvas() {
    const item = audio ? take : job
    if (!item) return
    const frame = d.frames.find((f) => f.id === item.frame) ?? d.frames[0]
    if (!frame) return
    try {
      const file = audio ? await window.studio.readMedia(item.id) : data
      if (current().d.id !== d.id) return
      place(item, file, frame.id, false)
      notice('Placed on ' + frame.name + ' · ⌘Z to undo')
    } catch (e) {
      fail(e)
    }
  }

  const pending = job && (job.stage === 'queued' || job.stage === 'generating')
  const failed = job && (job.stage === 'failed' || job.stage === 'stopped' || job.stage === 'interrupted')
  const stage = pending && (
    <GeneratingStage
      kind={kind}
      stage={job.stage === 'queued' ? 'queued' : 'generating'}
      aspectRatio={job.aspectRatio ?? aspectRatio}
    />
  )

  return (
    <div
      className="cp-media-card"
      data-kind={kind}
      data-audio={audio || undefined}
      data-stage={job?.stage ?? 'draft'}
      data-provider={needsEleven ? 'elevenlabs' : effectiveImageModel}
    >
      {pending && !audio && stage}

      {job?.stage === 'ready' && elevenVideo && (
        <InlineVideoPreview key={job.id} job={job} onOpen={() => openMedia({ jobId: job.id })} />
      )}

      {job?.stage === 'ready' && data && kind === 'image' && (
        <Btn
          title={'View ' + label}
          className="cp-media-thumb"
          onClick={() => openMedia({ jobId: job.id })}
        >
          <img src={data} alt="Generated image" decoding="async" loading="lazy" />
        </Btn>
      )}

      <div className="cp-media-body">
        <div className="cp-media-top">
          {audio ? (
            <div className="mw-identity">
              <span className="mw-orb" aria-hidden="true" />
              <strong title={audioTitle}>{audioTitle}</strong>
              <small>ElevenLabs{!job && duration ? ' · ' + duration + 's' : ''}</small>
              <code>{audioModel}</code>
            </div>
          ) : (
            <span className="cp-media-head">
              <strong>
                {kind !== 'image'
                  ? mediaTitles[kind]
                  : failed
                    ? job.stage === 'failed'
                      ? 'Image failed'
                      : 'Image stopped'
                    : job?.stage === 'ready'
                      ? 'Generated image'
                      : 'Image'}
              </strong>
              <small>
                {failed && kind !== 'image' && (
                  <span className="cp-media-failed">
                    {job.stage === 'failed' ? 'Failed' : 'Stopped'} ·{' '}
                  </span>
                )}
                {details}
              </small>
            </span>
          )}
          {!job && kind !== 'image' ? (
            <Btn
              title={editing ? 'Done editing' : 'Edit ' + label}
              aria-pressed={editing}
              onClick={() => setEditing(!editing)}
            >
              {editing ? 'Done' : 'Edit'}
            </Btn>
          ) : pending ? (
            <Btn title="Stop generation" onClick={() => stopJob(job.id)}>
              Stop
            </Btn>
          ) : null}
        </div>

        {kind === 'image' ? null : !job && editing ? (
          <div className="cp-media-edit">
            <textarea
              aria-label="Media prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            {prompt.length > limit && (
              <p className="cp-media-error" role="alert">
                Shorten the prompt to {limit.toLocaleString()} characters.
              </p>
            )}
            <div className="cp-media-fields">
              {elevenVideo && (
                <>
                  <label>
                    Length
                    <select
                      aria-label="Video length"
                      value={duration}
                      onChange={(e) => setDuration(Number(e.target.value))}
                    >
                      {[4, 6, 8].map((n) => (
                        <option key={n} value={n}>
                          {n}s
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Aspect
                    <select
                      aria-label="Aspect ratio"
                      value={aspectRatio ?? '16:9'}
                      onChange={(e) => setAspectRatio(e.target.value as '16:9' | '9:16')}
                    >
                      <option value="16:9">16:9</option>
                      <option value="9:16">9:16</option>
                    </select>
                  </label>
                  <label>
                    Quality
                    <select
                      aria-label="Video resolution"
                      value={resolution ?? '720p'}
                      onChange={(e) => setResolution(e.target.value as '720p' | '1080p')}
                    >
                      <option value="720p">720p</option>
                      <option value="1080p">1080p</option>
                    </select>
                  </label>
                </>
              )}
              {(kind === 'sound' || kind === 'music') && (
                <label>
                  Length
                  <input
                    type="number"
                    aria-label="Length in seconds"
                    min={kind === 'music' ? 3 : 1}
                    max={kind === 'music' ? 120 : 30}
                    value={duration || ''}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    onBlur={() => setDuration(durationFor(kind, duration))}
                  />
                  s
                </label>
              )}
              {kind === 'speech' && (
                <label>
                  Voice ID
                  <input
                    aria-label="Voice ID"
                    maxLength={80}
                    value={voice}
                    onChange={(e) => setVoice(e.target.value)}
                    placeholder="Eldrin by default"
                  />
                </label>
              )}
            </div>
          </div>
        ) : (
          <p className="cp-media-prompt">{job?.prompt ?? prompt}</p>
        )}

        {audio && !!takes.length && (
          <div className="mw-takes" role="group" aria-label="Audio takes">
            {takes.map((item) => (
              <AudioTake
                key={item.id}
                job={item}
                selected={take === item}
                select={() => selectTake(item.id)}
              />
            ))}
          </div>
        )}
        {pending && audio && stage}

        {(!job || failed) && missingKey && (
          <div className="cp-media-setup">
            <div className="cp-media-setup-head">
              <span>Add your ElevenLabs API key to generate this {label}.</span>
              <Btn title="Open Connectors settings" onClick={openConnectors}>
                Settings
              </Btn>
            </div>
            <ElevenLabsKeyForm compact />
          </div>
        )}

        {(error || (failed && job?.error)) && (
          <InlineError
            message={
              error ||
              (kind === 'image' && job?.error?.includes('Could not verify the Codex image response')
                ? 'Codex returned an unexpected response. Retry the image.'
                : job?.error || '')
            }
          />
        )}

        {!pending && (
          <div className="cp-media-actions">
            {!job ? (
              <>
                <Btn
                  className="primary"
                  title={elevenVideo ? 'Generate with ElevenLabs' : 'Generate ' + label}
                  disabled={!prompt.trim() || prompt.length > limit || (needsEleven && !elevenConnected)}
                  onClick={startGeneration}
                >
                  {elevenVideo ? 'Generate with ElevenLabs' : 'Generate ' + label}
                </Btn>
                {((kind === 'image' && effectiveImageModel !== 'codex') || elevenVideo) && (
                  <Btn
                    title={elevenVideo ? 'Review video options' : 'Review ' + label}
                    onClick={() =>
                      openMedia({
                        ...media,
                        prompt: prompt.trim() || media.prompt,
                        duration,
                        ...(aspectRatio && { aspectRatio }),
                        ...(resolution && { resolution }),
                        ...(elevenVideo && { eleven: true }),
                        origin: { chat: c.id, message: index },
                        referenceId,
                      })
                    }
                  >
                    Options
                  </Btn>
                )}
              </>
            ) : job.stage === 'ready' ? (
              <>
                {audio && (
                  <>
                    <Btn
                      title={missingKey ? 'Connect ElevenLabs' : 'Regenerate audio'}
                      aria-description="Generates a new take using ElevenLabs credits"
                      disabled={elevenConnected === undefined}
                      onClick={missingKey ? openConnectors : startGeneration}
                    >
                      <RotateCcw /> {missingKey ? 'Connect' : 'Regenerate'}
                    </Btn>
                    <Btn title="Open in queue" onClick={() => openMedia({ jobId: take.id })}>
                      Open
                    </Btn>
                  </>
                )}
                {audio && activeClip && (
                  <Btn
                    className={addedToClip ? undefined : 'primary'}
                    title={addedToClip ? 'Added to clip' : 'Add to clip'}
                    disabled={addedToClip}
                    onClick={() => addToClip(take)}
                  >
                    {addedToClip ? (
                      <>
                        <Check size={14} /> Added to clip
                      </>
                    ) : (
                      'Add to clip'
                    )}
                  </Btn>
                )}
                {d.kind !== 'video' &&
                  (audio || (kind === 'image' && job.design === d.id && data)) &&
                  (inDesign ? (
                    <span className="cp-in-design">
                      <Check size={14} />
                      In design
                    </span>
                  ) : (
                    <Btn className="primary" title={'Insert ' + label} onClick={insertOnCanvas}>
                      Insert
                    </Btn>
                  ))}
                {elevenVideo && (
                  <Btn className="primary" title="View video" onClick={() => openMedia({ jobId: job.id })}>
                    View video
                  </Btn>
                )}

                {!audio && (
                  <Btn
                    title="Save file"
                    onClick={() => void window.studio.downloadMedia(job.id).catch(fail)}
                  >
                    <Download size={14} />
                    Save
                  </Btn>
                )}
              </>
            ) : (
              <>
                {job.remoteId ? (
                  <Btn className="primary" title="Check status" onClick={() => resumeJob(job.id)}>
                    <RotateCcw size={13} />
                    Check status
                  </Btn>
                ) : (
                  <Btn
                    className="primary"
                    title="Retry"
                    disabled={needsEleven && !elevenConnected}
                    onClick={startGeneration}
                  >
                    <RotateCcw size={13} />
                    Retry
                  </Btn>
                )}
                {kind !== 'image' && (
                  <Btn title="Open in queue" onClick={() => openMedia({ jobId: job.id })}>
                    Details
                  </Btn>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
function MessageActions({ message, latest }: { message: Message; latest: boolean }) {
  const [copied, mark] = useState(false)
  const assistant = message.role === 'assistant'
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => mark(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  async function copy(button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(message.text)
      mark(true)
    } catch {
      const body = button.closest('article')?.querySelector('.cp-message-body')
      if (!body?.isConnected) return
      window.getSelection()?.selectAllChildren(body)
      notice('Press ⌘C to copy the selected text.')
    }
  }
  if (!message.text || (message.media?.kind === 'image' && !message.proposals && !message.creation))
    return null
  return (
    <div
      className="cp-message-tools"
      data-visible={latest || copied}
      role="group"
      aria-label="Message actions"
    >
      <Btn
        title={assistant ? 'Copy response' : 'Copy message'}
        aria-description={copied ? 'Copied' : undefined}
        data-copied={copied}
        onClick={(event) => void copy(event.currentTarget)}
      >
        {copied ? <Check /> : <Copy />}
      </Btn>
    </div>
  )
}

function CodingLink({ id }: { id: string }) {
  const { w } = current(useEditorDB())
  const target = w.chats.find((chat) => chat.id === id && chat.coding)
  if (!target || !w.data.designs.some((d) => d.id === target.designId)) return null
  return (
    <Btn
      className="cp-open-artifact cp-coding-link"
      title="Open coding chat"
      onClick={() => update((s) => activateChat(current(s).w, id))}
    >
      <GitBranch />
      <span>{target.name}</span>
      <ArrowUpRight />
    </Btn>
  )
}

// Keep each completed message independent. A new turn changes only the
// previous reply's copy affordance and the new rows. Attach design state
// only to rows that actually render previews or editable proposals.
const TranscriptRow = memo(function TranscriptRow({
  message: m,
  index: i,
  latest,
  previous,
  movedTo,
  coding,
  jumpToMoment,
  images,
  boards,
  settings,
  openArtifact,
}: {
  message: Message
  index: number
  latest: boolean
  previous: boolean
  movedTo?: string
  coding: boolean
  jumpToMoment: boolean
  images?: Asset[]
  boards?: BoardIndex
  settings: () => void
  openArtifact: OpenArtifact
}) {
  return (
    <article
      className={m.steered ? 'cp-steer' : 'cp-' + m.role}
      aria-label={m.steered ? 'Steered message' : undefined}
    >
      {m.provider && (
        <b>
          <Mark name={m.provider} />
          <span title={m.model}>{m.model ? modelLabel(m.model) : 'Model unknown'}</span>
          <small>{[m.options?.effort, m.options?.fast ? 'Fast' : ''].filter(Boolean).join(' · ')}</small>
        </b>
      )}
      {!!m.activity?.length && (
        <Timeline events={m.activity} durationMs={m.durationMs} failed={m.role === 'error'} />
      )}
      {m.videoMoment &&
        (jumpToMoment ? (
          <Btn
            title={'Jump to ' + commentTime(m.videoMoment.at)}
            className="cp-video-moment"
            onClick={() => openMedia({ jobId: m.videoMoment!.clip, commentId: m.videoMoment!.id })}
          >
            <Clapperboard size={13} />
            {commentTime(m.videoMoment.at)}
          </Btn>
        ) : (
          <time className="cp-video-moment">{commentTime(m.videoMoment.at)}</time>
        ))}
      {images &&
        m.clipReferences?.map((clip) => <ClipCard key={clip.frames[0]} clip={clip} images={images} />)}
      {m.videoSource && (
        <div className="cp-video-source">
          <Clapperboard size={14} />
          <span>{m.videoSource}</span>
        </div>
      )}
      {!!m.files?.length && (
        <div className="cp-files cp-sent-files" aria-label="Attachments">
          {m.files.map((file) => (
            <AttachmentCard
              key={file.id}
              file={file}
              image={
                !previous && file.kind === 'image'
                  ? (images?.find((a) => a.id === file.id)?.data ??
                    (Object.hasOwn(photos, file.id) ? photos[file.id] : undefined))
                  : undefined
              }
            />
          ))}
        </div>
      )}
      {m.context && <div className="cp-context">{m.context}</div>}
      {m.role === 'error' ? (
        <InlineError message={m.text}>
          {!/^(?:Stopped|Could not prepare)/.test(m.text) && (
            <Btn title="View provider settings" onClick={settings}>
              Provider settings
            </Btn>
          )}
        </InlineError>
      ) : (
        <div className="cp-message-body">
          {m.role === 'assistant' ? (
            m.media?.kind === 'image' && !m.skipped && !m.proposals && !m.creation ? null : (
              <Markdown text={m.text} />
            )
          ) : m.role === 'user' && !coding && m.text.startsWith('/agent ') ? (
            delegation(m.text)?.task || m.text
          ) : m.videoSource && m.text.startsWith('Make a short video based on “' + m.videoSource + '”.') ? (
            m.text.replace('Make a short video based on “' + m.videoSource + '”.', 'Make a short video.')
          ) : (
            m.text
          )}
        </div>
      )}
      {previous ? (
        m.creation || m.proposals?.length || m.media || m.timeline ? (
          <small>
            {m.creation?.name || (m.media ? 'Media proposal' : 'Edit proposal')} · Previous folder
          </small>
        ) : null
      ) : (
        <>
          {m.role === 'assistant' && m.codingChat && <CodingLink id={m.codingChat} />}
          {m.creation && <Creation design={m.creation} openArtifact={openArtifact} />}
          {m.role === 'assistant' && m.renderId && (
            <VideoRender id={m.renderId} openArtifact={openArtifact} />
          )}
          {m.role === 'assistant' && !m.skipped && m.media && (
            <MediaProposal suggestion={m.media} index={i} referenceId={m.mediaReference} />
          )}
          {m.role === 'assistant' && !m.skipped && m.setupElevenLabs && !m.media && <ElevenLabsSetupCard />}
          {m.timeline && !m.skipped && <TimelineEdits index={i} />}
          {boards && <Changes msg={m} index={i} boards={boards} />}
          {boards &&
            m.applied &&
            !m.skipped &&
            m.proposals &&
            Array.from(new Set(m.proposals.map((p) => boards.owners.get(p.frame)))).map(
              (owner) =>
                owner && (
                  <Btn
                    key={owner.id}
                    title={'Open ' + owner.name}
                    className="cp-open-artifact"
                    onClick={() =>
                      openArtifact(
                        owner.id,
                        m.proposals?.find((p) => boards.owners.get(p.frame) === owner)?.frame,
                      )
                    }
                  >
                    <span>Open {owner.name}</span>
                    <ArrowUpRight />
                  </Btn>
                ),
            )}
        </>
      )}
      {m.steered && (
        <div className="cp-steer-label" aria-hidden="true">
          <CornerUpRight />
          Steered
        </div>
      )}
      {m.role !== 'error' && <MessageActions message={m} latest={latest} />}
      {movedTo !== undefined && <div className="cp-move-boundary">Moved to {movedTo}</div>}
    </article>
  )
})

const briefPrompts: Record<Design['kind'], string> = {
  website: 'What’s the website for?',
  slides: 'What should the audience take away?',
  video: 'What happens in the video?',
  document: 'What should the document cover?',
  brief: 'What should fit on this page?',
  prototype: 'Which flow should we prototype?',
  mockup: 'Which screen should we design?',
  poster: 'What’s the poster announcing?',
  social: 'What are you sharing?',
  animation: 'What should this interaction do?',
  motion: 'What should move, and how?',
  free: 'What would you like to sketch?',
}

type ChatProps = {
  coding?: {
    setup?: React.ReactNode
    queue?: React.ReactNode
    connection?: React.ReactNode
    controls: React.ReactNode
    turns: import('../desktop/agent-conversation').CodingTurn[]
    progress?: import('../desktop/agent-conversation').CodingTurn
    publishing: boolean
    running: boolean
    disabled: boolean
    label: string
    send: (prompt: string) => Promise<void>
    stop: () => void
    newChat: () => void
    error?: string
    readOnly: boolean
  }
  waitingForDesign: boolean
  sidebarOpen?: boolean
  chatOnly: boolean
  openArtifact: OpenArtifact
  selection?: Target
  attachSelection?: () => void
  pins: string[]
  setPins: (ids: string[]) => void
  clearSelection: () => void
  close: () => void
  settings: () => void
  rename: () => void
}
export function ChatPanel({
  coding,
  waitingForDesign,
  sidebarOpen,
  chatOnly,
  openArtifact,
  selection,
  attachSelection,
  pins,
  setPins,
  clearSelection,
  close,
  settings,
  rename,
}: ChatProps) {
  const { w, c: chat, d } = current(useDB())
  const showSketches = !coding && !chat.creating && d.kind !== 'video'
  const sketches = useMemo(() => (showSketches ? sketchCount(d) : 0), [showSketches, d])
  const pendingTurn =
    coding?.running ||
    (coding?.publishing && coding.turns.at(-1)?.publication && coding.turns.at(-1)?.duration == null)
      ? coding.turns.at(-1)
      : undefined
  const activeTurn = pendingTurn && (coding?.progress ?? pendingTurn)
  const messages = useMemo<Message[]>(() => {
    if (!coding) return chat.messages
    return coding.turns.flatMap((turn) => {
      const list: Message[] = [{ role: 'user', text: turn.prompt }]
      if (turn !== pendingTurn) {
        list.push({
          role: 'assistant',
          provider: chat.provider,
          model: chat.model || turn.activity.find((e) => e.kind === 'model')?.label || chat.provider,
          text: turn.messages.join('\n\n'),
          activity: turn.activity,
          durationMs: turn.duration,
        })
        if (turn.error) list.push({ role: 'error', text: turn.error })
      }
      return list
    })
  }, [coding?.turns, chat.messages, chat.provider, chat.model, pendingTurn])
  const c = coding ? { ...chat, messages, options: undefined } : chat
  const { info, error: statusError } = useProviderInfo()
  const [, render] = useReducer((v) => v + 1, 0)
  useEffect(() => {
    window.addEventListener('turn', render)
    return () => window.removeEventListener('turn', render)
  }, [])
  const scroll = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  // Deleting the last character leaves a native undo/redo history. Sending a
  // message or opening a different chat starts a fresh composer instead.
  const clearedByTyping = useRef(false)
  useLayoutEffect(() => {
    clearedByTyping.current = false
  }, [c.id])
  useLayoutEffect(() => {
    if (c.draft) clearedByTyping.current = false
  }, [c.draft])
  const follow = useRef(true)
  const busy = coding?.running ?? running.has(c.id)
  const prefs = usePreferences()
  const session = sessions.get(c.id)
  const raw = running.get(c.id) ?? ''
  const outputStage = useMemo(stageReader, [c.id])
  const { partial, frameName } = useMemo(() => {
    if (activeTurn) return { partial: activeTurn.messages.join('\n\n') }
    const stage = outputStage(raw)
    // An early answer can say “Updated” long before the revision is valid.
    // Preview the current frame title until the actual edit has been applied.
    return {
      partial: stage.label === 'Writing response' ? partialAnswer(raw) : '',
      frameName: stage.frameName,
    }
  }, [raw, activeTurn, outputStage])
  const activity = activeTurn?.activity ?? session?.events
  const latestActivity = activity?.at(-1)
  const thought = activity?.findLast((e) => e.kind === 'thought')?.label
  const route = info[c.provider]
  const model = c.model || (route?.available ? effectiveModel(c.provider, '', route.models) : '')
  const activeModel = activeTurn
    ? c.model || activeTurn.activity.find((e) => e.kind === 'model')?.label || c.provider
    : session?.events.find((e) => e.kind === 'model')?.label || session?.route?.model || model
  // A comment sent to its own model runs on that one, not the chat's.
  const turn = session?.route ?? c
  const boards = useMemo(() => {
    const owners = new Map<string, Design>()
    const frames = new Map<string, Board>()
    const positions = new Map<string, number>()
    for (const design of w.data.designs)
      for (const [i, frame] of design.frames.entries()) {
        owners.set(frame.id, design)
        frames.set(frame.id, frame)
        positions.set(frame.id, i + 1)
      }
    return { owners, frames, positions }
  }, [w.data.designs])
  const target = useMemo(
    () => describeContext(w, selection, []),
    [w.data, selection?.frame, selection?.id, selection?.ids],
  )
  const available = useMemo(() => d.frames.flatMap((b) => b.pins), [d.frames])
  const queued = pins.length
    ? w.data.designs.flatMap((a) => a.frames.flatMap((b) => b.pins.filter((p) => pins.includes(p.id))))
    : []
  const voice = useVoice(c.id)
  const files = useAttachments(c.id, !!coding || voice.active)
  const showSuggestions = !chatOnly && !busy && !voice.active && !files.reading
  const editingVideo =
    d.kind === 'video' &&
    !!w.media?.some(
      (job) => job.id === w.activeVideo?.[d.id] && job.kind === 'video' && job.stage === 'ready',
    )
  const attachments = coding ? [] : (c.attachments ?? [])
  const team = !coding ? delegation(c.draft) : undefined
  const mode = immediateMode(c.id, !!team || !!queued.length || !!attachments.length)
  const paused = queuedMessages.get(c.id)?.paused
  const canSend = coding
    ? !coding.disabled && !voice.active && !!c.draft.trim()
    : (!team || !!team.task) &&
      !voice.active &&
      !files.reading &&
      (!!c.draft.trim() || queued.length > 0 || attachments.length > 0)
  const latest = useRef({ pins, setPins, selection })
  latest.current = { pins, setPins, selection }
  useLayoutEffect(() => {
    follow.current = true
    input.current?.focus()
    // The queue and multiline composer resize the feed without producing
    // another message. Keep the end visible unless the reader scrolled up.
    const list = scroll.current
    if (!list) return
    const observer = new ResizeObserver(() => {
      if (follow.current) list.scrollTop = list.scrollHeight
    })
    observer.observe(list)
    return () => observer.disconnect()
  }, [c.id])
  useEffect(() => {
    const list = scroll.current
    if (list && follow.current) list.scrollTop = list.scrollHeight
  }, [c.id, c.messages, busy, session?.pendingSteer, partial, activity?.length, latestActivity, thought])
  async function submit(delivery: 'auto' | 'now' | 'queue' = 'auto') {
    if (!canSend || current().c.id !== c.id) return
    follow.current = true
    input.current?.focus()
    if (coding) return coding.send(c.draft.trim())
    const attached = queued.map((p) => p.id)
    function releaseContext() {
      if (current().c.id !== c.id) return
      if (attached.length)
        latest.current.setPins(latest.current.pins.filter((id) => !attached.includes(id)))
      if (selection && latest.current.selection === selection) clearSelection()
    }
    if (busy || running.has(c.id) || delivery === 'queue') {
      if (delivery === 'now' && mode !== 'pending') {
        await sendFollowUp(selection, attached, mode, session)
      } else await queueMessage(selection, attached)
      releaseContext()
      return
    }
    const sent = send(selection, attached)
    // send claims the chat synchronously, after preflight. Let the next draft start clean.
    if (running.has(c.id)) releaseContext()
    await sent
  }
  // The editor recreates these handlers as the canvas changes. Actions in
  // completed replies still need to use the latest committed editor.
  const handlers = useRef({ settings, openArtifact })
  useLayoutEffect(() => {
    handlers.current = { settings, openArtifact }
  }, [settings, openArtifact])
  const actions = useMemo(
    () => ({
      settings: () => handlers.current.settings(),
      openArtifact: (...args: Parameters<OpenArtifact>) => handlers.current.openArtifact(...args),
    }),
    [],
  )
  const source = coding && codingSource(w, c)
  const isCoding = !!coding
  const { transcript, steering } = useMemo(() => {
    const lastReply = messages.findLastIndex((message) => message.role === 'assistant')
    const transcript: React.ReactNode[] = []
    const steering: React.ReactNode[] = []
    // Keep saved indices and prompt order intact. A live instruction belongs
    // below the response it steers, even after the response is committed.
    messages.forEach((message, index) => {
      const previous = index < (c.historyThrough ?? 0)
      const moment = message.videoMoment
      const row = (
        <TranscriptRow
          key={index}
          message={message}
          index={index}
          latest={index === lastReply}
          previous={previous}
          coding={isCoding}
          movedTo={index + 1 === c.historyThrough ? w.name : undefined}
          images={
            message.clipReferences || message.files?.some((f) => f.kind === 'image')
              ? w.data.assets
              : undefined
          }
          boards={message.proposals?.length && !previous ? boards : undefined}
          jumpToMoment={
            !!(
              moment &&
              !previous &&
              !c.creating &&
              w.media?.some(
                (j) =>
                  j.id === moment.clip && j.design === d.id && j.comments?.some((n) => n.id === moment.id),
              )
            )
          }
          {...actions}
        />
      )
      if (message.steered && !previous) {
        steering.push(row)
        return
      }
      if (message.role === 'user' && steering.length) transcript.push(...steering.splice(0))
      transcript.push(row)
      if (steering.length) transcript.push(...steering.splice(0))
    })
    return { transcript, steering }
  }, [
    messages,
    c.historyThrough,
    c.creating,
    isCoding,
    w.media,
    w.data.assets,
    w.name,
    d.id,
    boards,
    actions,
  ])
  return (
    <ChatFrame
      label={coding ? 'Coding chat' : 'Design chat'}
      chatOnly={chatOnly}
      close={close}
      settings={settings}
      drop={coding ? undefined : files.drop}
      before={
        <>
          {files.over && <div className="cp-drop">Drop files to attach</div>}
          {files.field}
        </>
      }
      start={c.creating ? undefined : () => (coding ? coding.newChat() : newChat())}
      actions={
        <>
          {sidebarOpen ? (
            <div className="cp-header-space" />
          ) : (
            <Menu
              title="Switch chat"
              trigger={
                <>
                  <span>{c.name}</span>
                  <Down />
                </>
              }
            >
              {(dismiss) => (
                <>
                  <Btn
                    title="Rename chat"
                    onClick={() => {
                      dismiss()
                      rename()
                    }}
                  >
                    <SquarePen />
                    Rename chat
                  </Btn>
                  <hr />
                  {w.chats
                    .filter((t) =>
                      c.creating ? t.creating : !t.creating && (!t.designId || covers(t, d.id)),
                    )
                    .map((t) => (
                      <Btn
                        title={t.name === c.name && c.name === 'New chat' ? 'Untitled chat' : t.name}
                        key={t.id}
                        onClick={() => {
                          update((s) => {
                            activateChat(current(s).w, t.id)
                          })
                          dismiss()
                        }}
                      >
                        <span>{t.name}</span>
                        {queueLabel(t.id) && <small>{queueLabel(t.id)}</small>}
                        {running.has(t.id) && <LoaderCircle className="cp-spin" />}
                        {t.id === c.id && <Check />}
                      </Btn>
                    ))}
                </>
              )}
            </Menu>
          )}
          {!coding && (
            <ChatTools
              generate={() => {
                const prompt = c.draft.trim()
                openMedia(mediaBrief(w, { kind: 'image', prompt }, selection) ?? { kind: 'image' })
              }}
              audio={() => void voice.start(true)}
              disabled={busy || files.reading}
            />
          )}
          {!coding && (
            <AgentMenu
              key={c.id}
              chat={c.id}
              messages={c.messages}
              live={session?.events}
              reveal={(id) => {
                const worker = scroll.current?.querySelector<HTMLDetailsElement>(
                  '[data-worker-id="' + CSS.escape(id) + '"]',
                )
                if (!worker) return
                follow.current = false
                const timeline = worker.closest<HTMLDetailsElement>('.cp-timeline')
                if (timeline && !timeline.open) timeline.querySelector('summary')?.click()
                const heading = worker.querySelector('summary')
                if (!worker.open) heading?.click()
                requestAnimationFrame(() => {
                  heading?.focus({ preventScroll: true })
                  worker.scrollIntoView({ block: 'nearest' })
                  heading?.scrollIntoView({ block: 'nearest' })
                })
              }}
            />
          )}
        </>
      }
      extra={
        waitingForDesign ? (
          <DraftBack />
        ) : (
          chatOnly && (
            <Btn title="Show preview" onClick={() => openArtifact(d.id)}>
              <PanelRightOpen /> Preview
            </Btn>
          )
        )
      }
    >
      <ChatFeed
        key={c.id}
        feedRef={scroll}
        onFollow={(value) => {
          follow.current = value
        }}
      >
        {source && (
          <Btn className="cp-coding-source" title="Back to design chat" onClick={() => openArtifact(d.id)}>
            <MessageSquare />
            <span>From {source.name && source.name !== 'New chat' ? source.name : d.name}</span>
            <ArrowUpRight />
          </Btn>
        )}
        {coding?.setup}
        {!coding &&
          (showSuggestions || available.length > 0) &&
          !c.messages.length &&
          !sketches &&
          !c.draft &&
          !target &&
          !queued.length &&
          !attachments.length &&
          !c.creating && (
            <div className="cp-empty">
              {showSuggestions && (
                <ChatSuggestions
                  design={d}
                  editingVideo={editingVideo}
                  follow={!!w.data.brand && (d.useSystem ?? w.data.brand.follow)}
                  choose={(draft) => {
                    if (current().c.draft) return
                    writeChatDraft(c.id, draft)
                    input.current?.focus()
                  }}
                />
              )}
              {available.length > 0 && (
                <Btn title="Attach comments" onClick={() => setPins(available.map((p) => p.id))}>
                  <MessageSquare />
                  Attach {available.length === 1 ? '1 comment' : available.length + ' comments'}
                </Btn>
              )}
            </div>
          )}
        {transcript}
        {(busy || activeTurn) && (
          <article className="cp-assistant" aria-label="Response in progress">
            <b>
              <Mark name={turn.provider} />
              <span title={activeModel}>{modelLabel(activeModel) || 'Model unknown'}</span>
              <small>
                {[turn.options?.effort, turn.options?.fast ? 'Fast' : ''].filter(Boolean).join(' · ')}
              </small>
            </b>
            <Timeline
              key={c.id}
              events={activity}
              start={activeTurn?.started ?? session?.started}
              streaming={!!partial}
              frameName={frameName}
            />
            {partial && (
              <div className="cp-message-body">
                <Markdown text={partial} />
              </div>
            )}
          </article>
        )}
        {steering}
        {session?.pendingSteer && (
          <article className="cp-steer" aria-label="Sending follow-up">
            <div className="cp-message-body">{session.pendingSteer}</div>
            <div className="cp-steer-label" role="status">
              <LoaderCircle aria-hidden="true" className="spin" /> Sending…
            </div>
          </article>
        )}
        {coding?.error && (
          <article className="cp-error">
            <InlineError message={coding.error}>
              {/keychain|decrypt/i.test(coding.error) && (
                <Btn title="Open Connectors settings" onClick={openConnectors}>
                  Open Connectors
                </Btn>
              )}
            </InlineError>
          </article>
        )}
      </ChatFeed>
      {coding ? coding.queue : <ChatQueues key={'queue-' + c.id} chat={c.id} />}
      <ChatComposer
        recording={voice.active}
        setup={
          coding
            ? coding.connection
            : ((route && !route.available) || statusError) && (
                <Btn title="Check provider setup" className="cp-setup" onClick={settings}>
                  <span>Check connection in Settings</span>
                  <ChevronRight />
                </Btn>
              )
        }
        controls={
          <>
            {coding ? (
              coding.controls
            ) : (
              <>
                <AttachmentMenu
                  attachSelection={attachSelection}
                  pins={pins}
                  setPins={setPins}
                  files={files.pick}
                  disabled={files.reading}
                />
                <FavoritePicker
                  key={c.id}
                  chat={{ provider: c.provider, model, options: c.options }}
                  info={info}
                  busy={busy}
                  settings={settings}
                />
              </>
            )}
            <span className="grow" />
            {canSend && (busy || (!coding && paused)) && (
              <FollowUpDelivery
                busy={busy}
                interrupt={busy && !coding ? mode : undefined}
                commandEnter={prefs.commandEnter}
                submit={(delivery) => void submit(delivery).catch(fail)}
              />
            )}
            {!busy && !coding?.readOnly && (
              <Mic start={() => void voice.start()} disabled={files.reading} />
            )}
            {busy && (
              <Btn
                title={coding ? 'Stop agent' : 'Stop'}
                className="cp-send"
                onClick={() => {
                  if (coding) return coding.stop()
                  pauseComments(c.id)
                  void stopReply(c.id).catch(fail)
                }}
              >
                <Square fill="currentColor" />
              </Btn>
            )}
            {!busy && (
              <Btn
                title={coding?.label ?? 'Send'}
                aria-description={prefs.commandEnter ? 'Command + Enter' : 'Enter'}
                aria-keyshortcuts={prefs.commandEnter ? 'Meta+Enter' : 'Enter'}
                className="cp-send"
                disabled={!canSend}
                onClick={() => void submit().catch(fail)}
              >
                <ArrowUp aria-hidden="true" strokeWidth={2.25} />
              </Btn>
            )}
          </>
        }
      >
        {team && (
          <div className="cp-team">
            <div>
              {team.providers.map((p) => (
                <Btn
                  key={p}
                  title={'Remove subagent · ' + p}
                  onClick={() => {
                    writeChatDraft(
                      c.id,
                      agentCommand(
                        team.providers.filter((name) => name !== p),
                        team.task,
                      ),
                    )
                    input.current?.focus()
                  }}
                >
                  <Mark name={p} />
                  {p}
                  <X size={12} />
                </Btn>
              ))}
            </div>
            <small>
              {team.providers.some((p) => !info[p]?.available)
                ? 'Connect the selected subagents in Settings.'
                : 'Shares this task and active design. Extra model usage applies.'}
            </small>
          </div>
        )}
        {files.reading && <Reading />}
        {!!attachments.length && <DraftFiles files={attachments} metadata={textOnly(c.provider)} />}
        {(target || queued.length > 0 || sketches > 0) && (
          <div className="cp-links">
            {sketches > 0 && (
              <Btn title="Clear all reference sketches" onClick={() => removeSketches()}>
                <Pencil />
                <span>
                  Reference sketch · {sketches} {sketches === 1 ? 'stroke' : 'strokes'}
                </span>
                <X />
              </Btn>
            )}
            {target && (
              <Btn title={'Remove selection · ' + target} onClick={clearSelection}>
                <MousePointer2 />
                <span>{target}</span>
                <X />
              </Btn>
            )}
            {queued.map((p) => (
              <Btn
                key={p.id}
                title={'Remove comment · ' + p.body}
                onClick={() => setPins(pins.filter((id) => p.id !== id))}
              >
                <MessageSquare />
                <span>{p.body}</span>
                <X />
              </Btn>
            ))}
          </div>
        )}
        {voice.panel}
        <textarea
          ref={input}
          hidden={voice.active}
          onPaste={(e) => {
            if (!coding && e.clipboardData.files.length) {
              e.preventDefault()
              void files.read([...e.clipboardData.files], () =>
                pasteCaption(e.currentTarget, e.clipboardData.getData('text/plain'), (value) =>
                  writeChatDraft(c.id, value),
                ),
              )
            }
          }}
          rows={1}
          aria-label={
            coding ? (coding.turns.length ? 'Follow up with agent' : 'Implementation prompt') : 'Message'
          }
          maxLength={coding ? 8000 : undefined}
          disabled={coding?.readOnly}
          aria-keyshortcuts={prefs.commandEnter ? 'Meta+Enter' : 'Enter'}
          placeholder={
            coding
              ? coding.publishing
                ? 'Publication in progress…'
                : coding.readOnly
                  ? 'This coding session has ended'
                  : busy
                    ? 'Queue a follow-up…'
                    : coding.turns.length
                      ? 'Ask for changes…'
                      : 'Describe the implementation…'
              : busy
                ? 'Add a follow-up…'
                : attachments.some((f) => f.kind === 'text' && f.clipReference)
                  ? 'What should change here?'
                  : attachments.length
                    ? 'How should I use these?'
                    : c.creating
                      ? c.creating === 'auto'
                        ? 'Ask a question or share an idea…'
                        : c.messages.at(-1)?.creation
                          ? 'What would you change in this draft?'
                          : briefPrompts[c.creating]
                      : queued.length && !target
                        ? 'Add a note about the comments…'
                        : editingVideo
                          ? 'Describe a change to this clip…'
                          : d.kind === 'video' && !c.messages.length
                            ? 'Describe a video…'
                            : sketches
                              ? 'Describe what your sketch shows…'
                              : 'Describe a change…'
          }
          value={c.draft}
          onChange={(e) => {
            clearedByTyping.current = !e.target.value
            writeChatDraft(c.id, e.target.value)
          }}
          onKeyDown={(e) => {
            if (clearedByTyping.current && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
              e.stopPropagation()
              return
            }
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            const modifier = e.metaKey || e.ctrlKey
            const now = busy && !coding && modifier && (prefs.commandEnter ? e.shiftKey : !e.shiftKey)
            if (now || (!e.shiftKey && (!prefs.commandEnter || modifier))) {
              e.preventDefault()
              if (!e.repeat) void submit(now ? 'now' : 'auto').catch(fail)
            }
          }}
        />
      </ChatComposer>
    </ChatFrame>
  )
}
