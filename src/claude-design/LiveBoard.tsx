import { useEffect, useRef, useState } from 'react'
import { Btn } from '../ui'
import type { Asset, Board, Design } from '../model'
import { frameURL, releaseRenderer, runtimeCode } from './host'
import { playInput } from './render'

const patience = 4000

// Only infer navigation for inert controls during Play. Never rewrite the source.
function destination(label: string, screens: Board[], current: string) {
  const words = (s: string) =>
    s
      .toLowerCase()
      .replace(/^(ios|android)\s+/, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  let key = words(label)
  if (!key) return -1
  if (/^all chats$/.test(key)) key = 'chats'
  if (/^save all\b/.test(key)) key = 'saved ' + key.split(' to ').at(-1)
  if (/^(plan a trip|see the trip)$/.test(key)) key = 'trip planned'
  if (/^show .*home map/.test(key)) key = 'home map'
  if (/^open .*map/.test(key)) key = 'chat map'
  if (key === 'chat') key = 'new chat'
  const candidates = screens
    .map((screen, i) => {
      const title = words(screen.name)
      const exact = title === key
      const path = words(
        (screen.dc?.path ?? '').replace(/\.dc\.html$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2'),
      )
      const primary = path === 'main ' + key || path === key
      const matches = key.split(' ').every((word) => title.split(' ').includes(word))
      return {
        i,
        score:
          screen.id === current
            ? 0
            : exact
              ? 100
              : primary
                ? 90
                : matches
                  ? 50 - title.split(' ').length
                  : 0,
      }
    })
    .sort((a, b) => b.score - a.score)
  return candidates[0]?.score && candidates[0].score !== candidates[1]?.score ? candidates[0].i : -1
}

/** An artboard with its real behavior. It runs in its own sandboxed frame,
 *  so the only way in or out is the short list of messages below. */
export function LiveBoard({
  design,
  frame,
  assets,
  hash,
  go,
  back,
  onKey,
  onPointer,
}: {
  design: Design
  frame: Board
  assets: Asset[]
  hash?: string
  back?: () => void
  go: (frame: number, hash: string) => void
  onKey: (key: string) => void
  onPointer: () => void
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [run, restart] = useState(0)
  const [stopped, stop] = useState(false)
  const [unlinked, choose] = useState<string>()
  const [filter, setFilter] = useState('')
  const [note, setNote] = useState('')
  const latest = useRef({ design, frame, assets, go, back, onKey, onPointer })
  latest.current = { design, frame, assets, go, back, onKey, onPointer }

  useEffect(() => {
    const view = ref.current
    if (stopped || !view) return
    let started = false
    let asked = 0
    const post = (message: object) => view.contentWindow?.postMessage(message, '*')
    function listen(e: MessageEvent) {
      if (!view || e.source !== view.contentWindow || !e.data || typeof e.data !== 'object') return
      const { type } = e.data
      const cur = latest.current
      if (type === 'pong') asked = 0
      else if (type === 'ready' && !started) {
        started = true
        post({ type: 'code', text: runtimeCode })
        post({ type: 'play', input: { ...playInput(cur.design, cur.frame, cur.assets), hash } })
      } else if (type === 'issues') {
        const message = e.data.issues?.[0]?.message
        if (typeof message === 'string') setNote('This artboard has an error: ' + message.slice(0, 160))
      } else if (type === 'unlinked' && typeof e.data.label === 'string') {
        const label = e.data.label.slice(0, 100)
        if (cur.back && /^(go back|back|close|dismiss)\b/i.test(label)) return cur.back()
        const index = destination(label, cur.design.frames, cur.frame.id)
        if (index >= 0) cur.go(index, '')
        else if (cur.design.frames.length > 1) {
          setFilter('')
          choose(label || 'Untitled control')
        } else setNote('This control has no action yet.')
      } else if (type === 'go') {
        const index = cur.design.frames.findIndex((f) => f.dc && f.dc.path === e.data.path)
        if (index >= 0) cur.go(index, String(e.data.hash ?? '').slice(0, 200))
        else setNote('That link leads to a screen that isn’t in this design.')
      } else if (type === 'outside') setNote('Web links don’t open in a preview.')
      else if (type === 'key' && /^(?:Escape|Arrow\w{2,5}|Page\w{2,4}|Home|End)$/.test(e.data.key))
        cur.onKey(e.data.key)
      else if (type === 'pointer') cur.onPointer()
    }
    window.addEventListener('message', listen)
    // The frame has its own process. One that never answers is removed.
    const opened = performance.now()
    const beat = window.setInterval(() => {
      // A frame can land in the process of one that was just stopped. That
      // process ends a moment later, so a second frame starts cleanly.
      if (!started && performance.now() - opened > 2000) restart((n) => n + 1)
      if (!started || document.hidden) {
        asked = 0
        return
      }
      if (asked && performance.now() - asked > patience) {
        stop(true)
        releaseRenderer()
      } else {
        asked ||= performance.now()
        post({ type: 'ping' })
      }
    }, 1000)
    return () => {
      window.removeEventListener('message', listen)
      clearInterval(beat)
    }
  }, [frame.id, frame.dc?.source, frame.w, frame.h, hash, run, stopped])

  useEffect(() => {
    if (!note) return
    const timer = window.setTimeout(() => setNote(''), 6000)
    return () => clearTimeout(timer)
  }, [note])

  if (stopped)
    return (
      <div className="dc-stopped" role="alert">
        <p>This artboard stopped responding.</p>
        <Btn
          title="Restart"
          className="primary"
          onClick={() => {
            stop(false)
            restart((n) => n + 1)
          }}
        >
          Restart
        </Btn>
      </div>
    )
  return (
    <>
      <iframe
        key={run}
        ref={ref}
        title={frame.name}
        className="dc-live"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        src={frameURL}
        style={{ width: frame.w, height: frame.h }}
      />
      {unlinked && (
        <div className="dc-destinations" role="dialog" aria-label="Choose a screen">
          <header>
            <strong>Open a screen</strong>
            <Btn title="Dismiss" onClick={() => choose(undefined)}>
              Close
            </Btn>
          </header>
          <p>“{unlinked}” has no link. Choose a screen to preview.</p>
          {design.frames.length > 12 && (
            <input
              type="search"
              aria-label="Filter screens"
              placeholder="Filter screens…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          )}
          {design.frames
            .map((f, i) => ({ f, i }))
            .filter(
              ({ f }) =>
                f.id !== frame.id &&
                (!filter.trim() || f.name.toLowerCase().includes(filter.trim().toLowerCase())),
            )
            .slice(0, 60)
            .map(({ f, i }) => (
              <Btn
                key={f.id}
                title={f.name}
                onClick={() => {
                  choose(undefined)
                  go(i, '')
                }}
              >
                {f.name}
              </Btn>
            ))}
        </div>
      )}
      {note && (
        <div className="dc-note" role="status">
          {note}
        </div>
      )}
    </>
  )
}
