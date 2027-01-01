import { useState, useSyncExternalStore } from 'react'
import { InlineError } from './InlineError'
import elevenlabs from '@lobehub/icons-static-svg/icons/elevenlabs.svg'
import { Btn } from './ui'
import { cleanError } from './store'

export type ElevenKeySource = 'saved' | 'environment' | 'locked' | ''

export function notifyElevenLabs(connected: boolean, source?: ElevenKeySource) {
  window.dispatchEvent(new CustomEvent('elevenlabs-change', { detail: { connected, source } }))
}

export function openConnectors() {
  window.dispatchEvent(new Event('open-connectors'))
}

async function keySource(): Promise<ElevenKeySource> {
  if (window.studio.elevenKeySource) return window.studio.elevenKeySource()
  return (await window.studio.hasElevenKey?.()) ? 'saved' : ''
}

// Share a single Keychain check across the entire transcript. Only the
// source is visible here. A later mount after all cards close checks again.
const listeners = new Set<() => void>()
let snapshot: ElevenKeySource | undefined
let revision = 0
function publish(value: ElevenKeySource) {
  if (value === snapshot) return
  snapshot = value
  listeners.forEach((notify) => notify())
}
function load(event?: Event) {
  const current = ++revision
  const source = (event as CustomEvent<{ source?: ElevenKeySource }> | undefined)?.detail?.source
  if (source !== undefined) return publish(source)
  void keySource()
    .catch(() => '' as const)
    .then((value) => {
      if (revision === current) publish(value)
    })
}
function subscribe(notify: () => void) {
  listeners.add(notify)
  if (listeners.size === 1) {
    window.addEventListener('elevenlabs-change', load)
    load()
  }
  return () => {
    listeners.delete(notify)
    if (!listeners.size) {
      revision++
      snapshot = undefined
      window.removeEventListener('elevenlabs-change', load)
    }
  }
}
export function useElevenLabsKey() {
  const source = useSyncExternalStore(subscribe, () => snapshot)
  const connected = source === undefined ? undefined : source === 'saved' || source === 'environment'
  return { connected, source }
}

export function ElevenLabsIcon() {
  return (
    <span className="mq-eleven-icon" aria-hidden="true">
      <img src={elevenlabs} alt="" draggable={false} />
    </span>
  )
}

export function ElevenLabsKeyForm({
  compact = false,
  onChange,
}: {
  compact?: boolean
  onChange?: (available: boolean) => void
}) {
  const { connected, source } = useElevenLabsKey()
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const locked = source === 'locked'
  const saved = source === 'saved' || locked

  async function save(value: string) {
    setBusy(true)
    setError('')
    try {
      await window.studio.elevenKey(value)
      const next = await keySource()
      const active = next === 'saved' || next === 'environment'
      setKey('')
      setEditing(false)
      notifyElevenLabs(active, next)
      onChange?.(active)
    } catch (e) {
      setError(cleanError(e))
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }

  return (
    <div className={compact ? 'cp-eleven-form' : 'mq-eleven-setting'}>
      {!compact && (
        <>
          <div className="mq-eleven-head">
            <ElevenLabsIcon />
            <span>ElevenLabs</span>
            <span className="mq-eleven-status" data-connected={connected}>
              {connected
                ? source === 'environment'
                  ? 'Environment key'
                  : 'Connected'
                : locked
                  ? 'Key unavailable'
                  : source === undefined
                    ? 'Checking…'
                    : 'Not connected'}
            </span>
            {connected && (
              <Btn
                title="Manage ElevenLabs key"
                disabled={busy}
                aria-expanded={editing}
                onClick={() => {
                  setEditing(!editing)
                  setConfirm(false)
                  setKey('')
                  setError('')
                }}
              >
                {editing ? 'Cancel' : 'Manage'}
              </Btn>
            )}
          </div>
          <p>Generate audio, images and video in chat and with coding agents.</p>
        </>
      )}
      {locked && (
        <InlineError message="Unlock Keychain and try again, or replace the saved ElevenLabs key.">
          <Btn
            title="Retry ElevenLabs connection"
            onClick={() => window.dispatchEvent(new Event('elevenlabs-change'))}
          >
            Try again
          </Btn>
        </InlineError>
      )}
      {(compact || editing || connected === false) && (
        <form
          className="mq-eleven-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy && key.trim()) void save(key.trim())
          }}
        >
          <input
            type="password"
            autoComplete="off"
            maxLength={512}
            disabled={busy}
            placeholder={connected || locked ? 'Replace ElevenLabs API key' : 'Paste ElevenLabs API key'}
            aria-label="ElevenLabs API key"
            value={key}
            onChange={(e) => {
              setKey(e.target.value)
              setConfirm(false)
            }}
          />
          <button className="primary" type="submit" disabled={!key.trim() || busy}>
            Save key
          </button>
          {!compact && saved && (
            <Btn
              title={confirm ? 'Confirm removal' : 'Remove saved key'}
              disabled={busy}
              className="mq-remove"
              onClick={() => (confirm ? void save('') : setConfirm(true))}
            >
              {confirm ? 'Confirm removal' : 'Remove'}
            </Btn>
          )}
        </form>
      )}
      {error && <InlineError message={error} />}
    </div>
  )
}
