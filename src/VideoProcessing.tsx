import { useEffect, useState, useSyncExternalStore } from 'react'
import { Square } from 'lucide-react'
import { running, stopReply } from './dispatch'
import { activateChat, type Workspace } from './model'
import type { MediaJob } from './media-types'
import { current, fail, update } from './store'
import { Btn } from './ui'
import './video-processing.css'

function subscribe(tick: () => void) {
  window.addEventListener('turn', tick)
  return () => window.removeEventListener('turn', tick)
}

// Inspect the live turn, not the visibility of the chat panel. A historical
// message can't start a new animation when a project is reopened.
export function useVideoTurn(w: Workspace, design: string) {
  const thread = useSyncExternalStore(subscribe, () => {
    let newest = -1
    let id: string | undefined
    for (const chat of w.chats) {
      if (!running.has(chat.id) || chat.creating) continue
      const index = chat.messages.length - 1
      if (index < (chat.historyThrough ?? 0)) continue
      const request = chat.messages[index]
      if (request?.role !== 'user' || request.videoBrief?.design !== design) continue
      if (request.videoBrief.requested > newest) {
        newest = request.videoBrief.requested
        id = chat.id
      }
    }
    return id
  })
  return w.chats.find((chat) => chat.id === thread)
}

function VideoStatus({ label }: { label: string }) {
  return (
    <span className="vf-status" role="status">
      <svg
        aria-hidden="true"
        viewBox="0 0 28 28"
        width="26"
        height="26"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 11.5h20v10a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 4 21.5z" />
        <path d="M12 15v5.5l4.8-2.75Z" fill="currentColor" strokeWidth="1" />
        <g className="vf-clapper">
          <rect x="4" y="7" width="20" height="4.5" rx="1" />
          <path d="m8 7 3 4.5M14 7l3 4.5M20 7l3 4.5" />
        </g>
      </svg>
      {label}
    </span>
  )
}

export function CreatingVideo({
  space,
  chat,
  onChat,
}: {
  space: Workspace
  chat: Workspace['chats'][number]
  onChat: () => void
}) {
  function reveal() {
    update((s) => {
      const { w } = current(s)
      if (w.id === space.id && w.active === chat.designId) activateChat(w, chat.id)
    })
    onChat()
  }
  return (
    <div className="video-processing vf-creating">
      <div className="vf-controls">
        <Btn title="Open video chat" className="vf-reveal" onClick={reveal}>
          <VideoStatus label="Creating video" />
        </Btn>
        <Btn
          title="Stop creating video"
          className="vf-stop"
          onClick={() => {
            if (running.has(chat.id)) void stopReply(chat.id).catch(fail)
          }}
        >
          <Square size={11} fill="currentColor" />
        </Btn>
      </div>
    </div>
  )
}

export function RenderingVideo({ job }: { space: Workspace; job: MediaJob }) {
  const label =
    job.stage === 'queued' ? 'Video queued' : job.motion ? 'Rendering video' : 'Generating video'
  return (
    <div className="video-processing vf-render">
      <VideoStatus label={label} />
      {job.motion && job.stage === 'generating' && <RenderProgress key={job.id} id={job.id} />}
    </div>
  )
}

function RenderProgress({ id }: { id: string }) {
  const [percent, setPercent] = useState<number>()
  useEffect(
    () =>
      window.studio.onMediaProgress?.((job, fraction) => {
        if (job === id && Number.isFinite(fraction) && fraction >= 0 && fraction <= 1)
          setPercent(Math.floor(fraction * 100))
      }),
    [id],
  )
  if (percent === undefined) return null
  return (
    <span
      className="vf-progress"
      role="progressbar"
      aria-label="Video render progress"
      aria-valuenow={percent}
    >
      <span className="vf-progress-track" aria-hidden="true">
        <i style={{ width: percent + '%' }} />
      </span>
      {percent}%
    </span>
  )
}
