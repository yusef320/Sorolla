import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import { current, useDB, update } from './store'
import { FrameView, Preview } from './Canvas'
import { Btn } from './ui'
import { previewDraft } from './assistant'
import { running, sessions } from './dispatch'
import { activateDesign, type Asset, type Chat, type Design } from './model'
import { isPlaceholder } from './start'

// Only split the workspace when a complete frame can be displayed. Keep
// decoding incremental so a long stream doesn't trigger editor renders.
export function useDraft(chat: Chat, assets: Asset[]) {
  const id = chat.creating ? chat.id : undefined
  const [live, setLive] = useState<{ id: string; design: Design }>()
  useLayoutEffect(() => {
    if (!id) {
      setLive(undefined)
      return
    }
    const read = previewDraft(assets)
    let pending = 0
    const updateDraft = () => {
      pending = 0
      const design = read(running.get(id) ?? '')
      setLive((last) =>
        design?.frames.length ? (last?.design === design ? last : { id, design }) : undefined,
      )
    }
    const tick = () => {
      if (!pending) pending = requestAnimationFrame(updateDraft)
    }
    updateDraft()
    window.addEventListener('turn', tick)
    return () => {
      cancelAnimationFrame(pending)
      window.removeEventListener('turn', tick)
    }
  }, [id, assets])
  if (!id) return
  if (live?.id === id) return { draft: live.design, streaming: true }
  const draft = chat.messages.slice(chat.historyThrough ?? 0).findLast((m) => m.creation)?.creation
  if (draft?.frames.length) return { draft, streaming: false }
}

export function DraftBack() {
  const { d } = current(useDB())
  return (
    <Btn
      title={isPlaceholder(d) ? 'Back to start' : 'Back to editor'}
      onClick={() => update((state) => activateDesign(current(state).w, d.id))}
    >
      <ArrowLeft size={15} />
      {isPlaceholder(d) ? 'Start' : 'Editor'}
    </Btn>
  )
}

export function DraftStage({
  chat,
  open,
  draft,
  streaming,
}: {
  chat: boolean
  open: () => void
  draft: Design
  streaming: boolean
}) {
  const { c, w } = current(useDB())
  const box = useRef<HTMLDivElement>(null)
  const [size, measure] = useState([0, 0])
  const [page, go] = useState<number>()
  const [preview, show] = useState(false)
  const [status, setStatus] = useState('')
  useLayoutEffect(() => {
    const refresh = () => {
      const step = sessions.get(c.id)?.events.findLast((event) => event.state === 'running')
      setStatus(step ? [step.label, step.kind === 'status' && step.detail].filter(Boolean).join(' · ') : '')
    }
    refresh()
    window.addEventListener('turn', refresh)
    return () => window.removeEventListener('turn', refresh)
  }, [c.id])
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      measure([entry.contentRect.width, entry.contentRect.height]),
    )
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  const index = Math.min(page ?? (streaming ? Infinity : 0), draft.frames.length - 1)
  const frame = draft.frames[index]
  const z = Math.min(size[0] / frame.w, size[1] / frame.h, 1.3)
  return (
    <main className="draft-stage">
      <header>
        <DraftBack />
        <strong>{draft.name}</strong>
        {streaming && (
          <span className="draft-status" role="status">
            <LoaderCircle className="cp-spin" size={14} />
            <span title={status}>{status || 'Creating design…'}</span>
          </span>
        )}
        {!chat && (
          <Btn title="Review in chat" onClick={open}>
            Chat
          </Btn>
        )}
      </header>
      <div ref={box} className="draft-art">
        <div style={{ width: frame.w * z, height: frame.h * z }}>
          <div style={{ transform: 'scale(' + z + ')', transformOrigin: '0 0' }}>
            <FrameView b={frame} assets={w.data.assets} />
          </div>
        </div>
      </div>
      <footer>
        {draft.frames.length > 1 && (
          <>
            <Btn title="Previous draft frame" disabled={!index} onClick={() => go(index - 1)}>
              <ChevronLeft size={16} />
            </Btn>
            <span aria-live="polite">
              {index + 1} / {draft.frames.length}
            </span>
            <Btn
              title="Next draft frame"
              disabled={index >= draft.frames.length - 1}
              onClick={() => go(index + 1)}
            >
              <ChevronRight size={16} />
            </Btn>
          </>
        )}
        {streaming && page !== undefined && (
          <Btn title="Follow newest frame" onClick={() => go(undefined)}>
            Follow latest
          </Btn>
        )}
        <Btn title="Preview draft" onClick={() => show(true)}>
          Preview
        </Btn>
        {!chat && (
          <Btn title="Review draft" className="primary" onClick={open}>
            Review
          </Btn>
        )}
      </footer>
      {preview && (
        <div className="cp-creation-preview">
          <Preview d={draft} b={frame} assets={w.data.assets} close={() => show(false)} />
        </div>
      )}
    </main>
  )
}
