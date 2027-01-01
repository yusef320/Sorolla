import { useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import {
  Camera,
  Bot,
  Play,
  Sparkles,
  ChevronDown,
  ExternalLink,
  Globe,
  Frame,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
} from 'lucide-react'
import type { Review, Target } from '../desktop/worktree'
import type { PreviewDevice } from '../desktop/preview-targets'
import { Btn } from './ui'
import { Mark } from './HarnessMark'
import { harnessLabel } from './provider-options'
import { cleanError } from './store'

export function ReviewEmpty({
  heading,
  children,
  pending = false,
}: {
  heading: string
  children: ReactNode
  pending?: boolean
}) {
  return (
    <div className="impl-empty" role="status" aria-busy={pending}>
      <div className="impl-art" aria-hidden="true" />
      <strong>{heading}</strong>
      <p>{children}</p>
    </div>
  )
}

const presets = [
  { name: 'Desktop', w: 1440, h: 960 },
  { name: 'Tablet', w: 820, h: 1180 },
  { name: 'Phone', w: 390, h: 844 },
]

const platforms: Target[] = ['Web', 'iOS', 'Android']

function sourceOf(v: Review, index: number) {
  const label = v.imageSources?.[index] ?? ''
  const manual = label.startsWith('Manual · ')
  const target =
    platforms.find((t) => label === t || label === 'Manual · ' + t) ?? v.targets?.[0] ?? v.target
  return { target, manual, label: (manual ? 'Manual' : 'Agent') + ' · ' + target }
}

function launchPrompt(
  targets: Target[],
  repository: string | undefined,
  viewport: { w: number; h: number },
  device?: string,
) {
  const first = targets[0]
  const request =
    targets.length > 1
      ? 'Run the suggested previews for ' + targets.join(' and ')
      : first === 'Web'
        ? 'Run a Web preview'
        : 'Run an ' + first + ' preview'
  const project =
    repository && /^[\w.-]{1,120}$/.test(repository) ? ' in ' + JSON.stringify(repository) : ''
  const size = targets.includes('Web') ? ' Use ' + viewport.w + ' × ' + viewport.h + ' for web.' : ''
  const virtualDevice =
    targets.some((t) => t !== 'Web') &&
    device &&
    /^(?:emulator-\d+|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i.test(device)
      ? ' Use virtual device ' + device + '.'
      : ''
  return (
    request + project + ' and return screenshots.' + size + virtualDevice + ' Keep source files unchanged.'
  )
}

export type PreviewPosition = {
  customAddress?: string
  size: string
  chosen?: Target
  device?: string
  capture?: { index: number; label: string }
}

export function ReviewPreview({
  v,
  position,
  designKey,
  repository,
  reference,
  view,
  locked,
  busy,
  act,
  children,
}: {
  v: Review
  position: RefObject<PreviewPosition | undefined>
  designKey: string
  repository?: string
  reference: number
  view: 'design' | 'preview' | 'compare' | 'changes'
  locked: boolean
  busy: string
  act: (action: string, data?: string) => Promise<boolean>
  children: ReactNode
}) {
  const compare = view === 'compare'
  const visible = view === 'preview' || compare
  const suggested = v.targets?.length ? v.targets : [v.target]
  const [saved] = useState(() => position.current)
  const [index, select] = useState(() => {
    if (!saved?.chosen) return 0
    // Another checkout can prepend a capture. Keep an older selection when
    // its source still matches, then fall back to the chosen platform.
    const capture = saved.capture
    if (capture) {
      const matches = (i: number) => sourceOf(v, i).label === capture.label
      if (v.images[capture.index] && matches(capture.index)) return capture.index
      const moved = v.images.findIndex((_, i) => matches(i))
      if (moved >= 0) return moved
    }
    return v.images.findIndex((_, i) => sourceOf(v, i).target === saved.chosen)
  })
  const [chosen, choose] = useState<Target | undefined>(saved?.chosen)
  const source = sourceOf(v, index)
  const target = chosen ?? source.target
  const web = target === 'Web'
  const ios = target === 'iOS'
  const name = web ? 'Web' : ios ? 'iOS Simulator' : 'Android Emulator'
  const ready = v.phase === 'ready'
  const canLaunch =
    (ready || v.phase === 'failed' || v.phase === 'stopped') &&
    !v.pushed &&
    !v.repositories?.some(
      (repo) => repo.pushed || repo.phase === 'published' || repo.phase === 'publishing',
    )
  const capturing = busy === 'capture'
  const [customAddress, setAddress] = useState(saved?.customAddress)
  const address = customAddress ?? v.previewUrl ?? 'http://localhost:5173'
  const [size, chooseSize] = useState(saved?.size ?? 'reference')
  const [devices, setDevices] = useState<PreviewDevice[]>([])
  const [device, selectDevice] = useState(saved?.device)
  const shot = v.images[index]
  useLayoutEffect(() => {
    const capture = shot ? { index, label: source.label } : undefined
    position.current = { customAddress, size, chosen, device, capture }
  }, [position, customAddress, size, chosen, device, shot, index, source.label])
  const [checking, check] = useState(false)
  const [problem, warn] = useState('')
  const [revision, refresh] = useState(0)
  const [zoom, setZoom] = useState(false)
  const [dimensions, measure] = useState('')
  const [broken, setBroken] = useState(false)
  const frame = v.references[reference]
  const canMatch =
    frame &&
    [frame.w, frame.h].every((n) => Number.isInteger(n) && n >= 100 && n <= 2560) &&
    frame.w * frame.h <= 4000000
  const choice = !canMatch && size === 'reference' ? presets[0].name : size
  const viewport = choice === 'reference' ? frame : presets.find((p) => p.name === choice) || presets[0]
  const SizeIcon =
    choice === 'reference'
      ? Frame
      : choice === 'Phone'
        ? Smartphone
        : choice === 'Tablet'
          ? Tablet
          : Monitor
  const TargetIcon = web ? Monitor : Smartphone
  const agent = harnessLabel(v.agent)

  // Query booted virtual devices only when their preview tab is open.
  // Never silently switch from a previously selected device to a new one.
  useEffect(() => {
    if (web || !ready || !visible) return
    let stale = false
    check(true)
    warn('')
    window.studio
      .implementationDevices(designKey, v.id, target)
      .then((list) => {
        if (stale) return
        setDevices(list)
        selectDevice((old) => {
          if (old === undefined) return list.length === 1 ? list[0].id : undefined
          return list.some((d) => d.id === old) ? old : ''
        })
      })
      .catch((e) => {
        if (stale) return
        setDevices([])
        selectDevice((old) => (old === undefined ? undefined : ''))
        warn(cleanError(e))
      })
      .finally(() => {
        if (!stale) check(false)
      })
    return () => {
      stale = true
    }
  }, [target, web, ready, visible, revision, designKey, v.id])

  const show = (next: number, platform = sourceOf(v, next).target) => {
    if (target !== platform) {
      selectDevice(undefined)
      setDevices([])
      warn('')
      check(false)
    }
    choose(platform)
    select(next)
    setZoom(false)
    if (v.images[next] !== shot) measure('')
    setBroken(false)
  }
  function switchTarget(platform: Target) {
    if (platform === target) return
    const latest = v.images.findIndex((_, i) => sourceOf(v, i).target === platform)
    show(latest, platform)
  }
  async function capture() {
    const input = web
      ? JSON.stringify({ url: address.trim(), width: viewport.w, height: viewport.h })
      : device
    if (input && (await act('capture', JSON.stringify({ target, address: input })))) show(0, target)
  }
  if (view === 'changes') return null
  if (view === 'design') return <>{children}</>
  const running = v.phase === 'running'
  const runTitle = 'Run ' + (web ? 'web' : target)
  const combined = suggested.length === 2 ? 'Run both' : 'Run all'
  const launch = (targets: Target[]) =>
    act(
      'follow-up',
      launchPrompt(
        targets,
        repository,
        viewport,
        !web && !checking && targets.includes(target) ? device : undefined,
      ),
    )
  function emptyMessage() {
    if (broken)
      return ['Couldn’t load screenshot', 'Capture the screen again or choose another screenshot.']
    if (capturing) return ['Capturing preview…', 'The screenshot will appear here.']
    if (running)
      return ['Building your preview', agent + ' is working. You can switch chats while you wait.']
    if (!canLaunch && ready)
      return [
        'Capture a running build',
        'A branch has been published. You can still capture a local build or start a new coding session.',
      ]
    if (canLaunch && !ready)
      return ['No preview available', 'Check the agent’s reply, then use ' + runTitle + ' to try again.']
    if (!ready)
      return ['No preview available', 'Check the agent’s reply and inspect the files in the worktree.']
    if (web)
      return [
        'Preview a local build',
        'Run web starts the app with ' +
          agent +
          '. If it’s already running, enter its local URL and choose Capture.',
      ]
    if (checking) return ['Looking for devices…', 'Checking running devices on this Mac.']
    if (devices.length)
      return [
        'Capture the app screen',
        runTitle + ' launches the app with ' + agent + '. Capture saves the current device screen.',
      ]
    if (ios)
      return ['Open an iOS simulator', 'Choose Run iOS or open Simulator and refresh the device list.']
    return [
      'Start an Android emulator',
      'Choose Run Android or start a device in Android Studio and refresh the list.',
    ]
  }
  const [emptyHeading, instructions] = emptyMessage()
  return (
    <>
      {(ready || canLaunch) && (
        <div className="impl-run-row">
          <div className="impl-targets" role="group" aria-label="Preview target">
            {platforms.map((platform) => {
              const Icon = platform === 'Web' ? Monitor : Smartphone
              const recommended = suggested.includes(platform)
              return (
                <Btn
                  key={platform}
                  title={'Preview ' + platform}
                  aria-pressed={target === platform}
                  disabled={locked}
                  onClick={() => switchTarget(platform)}
                >
                  <Icon />
                  {platform}
                  {recommended && (
                    <span
                      className="impl-suggested"
                      title={'Suggested by ' + agent}
                      aria-label={'Suggested by ' + agent}
                    >
                      <Sparkles />
                    </span>
                  )}
                </Btn>
              )
            })}
          </div>
          {canLaunch && (
            <div className="impl-launch">
              <small title={'Starts a new turn with ' + agent}>
                <Mark name={v.agent} /> {agent}
              </small>
              {suggested.length > 1 && suggested.includes(target) && (
                <Btn
                  title={combined}
                  aria-description={'Ask ' + agent + ' to run ' + suggested.join(' and ')}
                  disabled={locked}
                  onClick={() => launch(suggested)}
                >
                  {combined}
                </Btn>
              )}
              <Btn
                className="primary"
                title={runTitle}
                aria-description={'Ask ' + agent + ' to launch the app and return screenshots'}
                disabled={locked}
                onClick={() => launch([target])}
              >
                {busy === 'follow-up' ? <LoaderCircle className="spin" /> : <Play />}
                {runTitle}
              </Btn>
            </div>
          )}
        </div>
      )}
      {ready && (
        <div className="impl-device-row" role="group" aria-label="Capture controls">
          {web ? (
            <>
              <div className="impl-address">
                <Globe />
                <input
                  aria-label="Development URL"
                  placeholder="http://localhost:5173"
                  type="url"
                  disabled={locked}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && address.trim() && !e.nativeEvent.isComposing) void capture()
                  }}
                />
                <Btn
                  title="Open web app"
                  disabled={locked || !address.trim()}
                  onClick={() => act('open-web', address.trim())}
                >
                  <ExternalLink />
                </Btn>
              </div>
              <div className="impl-choice">
                <SizeIcon />
                <select
                  aria-label="Capture size"
                  value={choice}
                  onChange={(e) => chooseSize(e.target.value)}
                  disabled={locked}
                >
                  {canMatch && (
                    <option value="reference">
                      Design · {frame.w} × {frame.h}
                    </option>
                  )}
                  {presets.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name} · {p.w} × {p.h}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </div>
            </>
          ) : (
            <>
              <div className="impl-choice impl-device">
                <Smartphone />
                <select
                  aria-label={name}
                  disabled={checking || locked || !devices.length}
                  value={device ?? ''}
                  onChange={(e) => selectDevice(e.target.value)}
                >
                  {!device && (
                    <option value="">
                      {checking
                        ? 'Checking devices…'
                        : devices.length
                          ? 'Select a device'
                          : ios
                            ? 'No running simulators'
                            : 'No running emulators'}
                    </option>
                  )}
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </div>
              <Btn
                title="Refresh devices"
                disabled={locked || checking}
                onClick={() => refresh((r) => r + 1)}
              >
                <RefreshCw className={checking ? 'spin' : ''} />
              </Btn>
              {ios && (
                <Btn
                  title="Open Simulator"
                  disabled={locked}
                  onClick={async () => {
                    if (await act('simulator')) refresh((r) => r + 1)
                  }}
                >
                  <ExternalLink />
                  <span>Simulator</span>
                </Btn>
              )}
            </>
          )}
          <Btn
            title="Capture screenshot"
            className="impl-manual"
            disabled={locked || (web ? !address.trim() : checking || !device)}
            onClick={capture}
          >
            {capturing ? <LoaderCircle className="spin" /> : <Camera />}
            {capturing ? 'Capturing…' : 'Capture'}
          </Btn>
        </div>
      )}
      {problem && (
        <div className="impl-device-error" role="alert">
          {problem}
        </div>
      )}
      <div className="impl-previews" data-compare={compare}>
        {compare && (
          <div className="impl-preview-pane">
            <div className="impl-preview-label">
              <Frame /> Original design
            </div>
            {children}
          </div>
        )}
        <div className="impl-preview-pane">
          {compare && (
            <div className="impl-preview-label">
              <TargetIcon /> {name} preview
            </div>
          )}
          <div className={'impl-stage impl-result' + (zoom ? ' zoomed' : '')} aria-busy={capturing}>
            {shot && !broken ? (
              <Btn
                className="impl-shot"
                title={zoom ? 'Fit screenshot' : 'Enlarge screenshot'}
                onClick={() => setZoom(!zoom)}
              >
                <img
                  src={shot}
                  alt={name + ' screenshot ' + (index + 1)}
                  onError={() => setBroken(true)}
                  onLoad={(e) =>
                    measure(e.currentTarget.naturalWidth + ' × ' + e.currentTarget.naturalHeight)
                  }
                />
              </Btn>
            ) : (
              <ReviewEmpty pending={capturing || running || checking} heading={emptyHeading}>
                {instructions}
              </ReviewEmpty>
            )}
          </div>
          {!!v.images.length && (
            <div className="impl-history">
              <small className="impl-source-label" title={shot ? source.label : 'Choose a screenshot'}>
                {shot ? source.label : 'Screenshots'}
                {shot && dimensions && <span>{dimensions}</span>}
              </small>
              <div className="impl-thumbnails" role="group" aria-label="Capture history">
                {v.images.map((image, i) => {
                  const record = sourceOf(v, i)
                  const Origin = record.manual ? Camera : Bot
                  return (
                    <Btn
                      key={i}
                      title={i === 0 ? 'Latest capture' : 'Earlier capture ' + (v.images.length - i)}
                      aria-label={record.label + ', screenshot ' + (i + 1)}
                      disabled={locked}
                      aria-pressed={i === index}
                      onClick={() => {
                        if (index !== i) show(i)
                      }}
                    >
                      <img src={image} alt="" />
                      <span>
                        <Origin />
                        {record.target}
                      </span>
                    </Btn>
                  )
                })}
              </div>
              <Btn
                title={zoom ? 'Scale to fit' : 'View actual size'}
                disabled={broken || !shot}
                aria-pressed={zoom}
                onClick={() => setZoom(!zoom)}
              >
                {zoom ? <Minimize2 /> : <Maximize2 />}
              </Btn>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
