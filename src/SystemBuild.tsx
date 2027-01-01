import { useEffect, useMemo, useState } from 'react'
import { Blocks, LoaderCircle } from 'lucide-react'
import { sourceSample, type SystemProgress } from './system-progress'
import type { Extra } from './system-session'
import { contrast } from './system-tokens'
import './system-build.css'

type Props = {
  extras: Extra[]
  preview?: SystemProgress
  model: string
  started: number
  stopping?: boolean
  saving: boolean
  painting: boolean
  persistent: boolean
  chatVisible: boolean
  stop: () => void
}

export function SystemBuild({
  extras,
  preview,
  model,
  started,
  stopping,
  saving,
  painting,
  persistent,
  chatVisible,
  stop,
}: Props) {
  const local = useMemo(() => sourceSample(extras), [extras])
  const [delayed, delay] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => delay(true), Math.max(0, started + 20_000 - Date.now()))
    return () => clearTimeout(timer)
  }, [started])

  const proposed = !!(
    preview?.colors.length ||
    preview?.fonts.length ||
    preview?.parts.length ||
    preview?.spacing.length
  )
  const sample = proposed ? preview! : local
  const { colors, fonts, parts, spacing } = sample
  const hasSample = !!(colors.length || fonts.length || parts.length || spacing.length)
  const base = colors.find((v) => /^#[0-9a-f]{6}$/i.test(v))
  const inks = base ? colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c) && contrast(base, c) >= 1.6) : []
  const ink =
    base &&
    (inks.find((c) => contrast(base, c) >= 4.5) ??
      (contrast(base, '#ffffff') > contrast(base, '#15181b') ? '#ffffff' : '#15181b'))
  const phase = stopping
    ? 'Stopping…'
    : painting
      ? 'Generating artwork'
      : (preview?.phase ?? 'Creating your design system')
  const source = proposed ? 'Live draft' : local.source ? 'From ' + local.source : 'Starting styles'
  const note = stopping
    ? 'Your request will return to chat.'
    : saving
      ? 'Sorolla will save the finished system and close this editor.'
      : delayed && !preview && persistent
        ? 'Still waiting for ' + model + '. You can switch tabs while it works.'
        : !preview
          ? 'Waiting for ' + model + ' to share the first draft.'
          : (!chatVisible && preview.update) ||
            'You can review and edit the system when the draft is complete.'

  return (
    <main className="sw-build" aria-label="Design system in progress">
      <div className="sw-build-sheet" data-sample={hasSample}>
        <header>
          <div role="status">
            <LoaderCircle className="cp-spin" size={16} />
            {phase}
          </div>
          {hasSample && (
            <span>
              {source}
              {preview?.files ? ' · ' + preview.files + (preview.files === 1 ? ' file' : ' files') : ''}
            </span>
          )}
        </header>
        {hasSample && (
          <section aria-label={source}>
            <div className="sw-build-type" style={{ backgroundColor: base, color: ink }}>
              <div>
                <strong style={{ fontFamily: fonts[0] }}>{preview?.name || 'Aa'}</strong>
                {fonts.length > 0 && (
                  <span style={{ fontFamily: fonts[1] ?? fonts[0] }}>{fonts.slice(0, 3).join(' · ')}</span>
                )}
              </div>
              {inks.length > 1 && (
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <path fill={inks.at(-2)} d="M50 0a50 50 0 0 0-50 50h50Z" />
                  <path fill={inks.at(-1)} d="M50 0a50 50 0 0 1 50 50H50Z" />
                  <path fill={inks[0]} d="M0 50a50 50 0 0 0 50 50V50Z" />
                  <path fill={inks.at(-2)} d="M50 50h50a50 50 0 0 1-50 50Z" />
                  <circle cx="50" cy="50" r="23" fill={base} />
                  <path fill={inks.at(-1)} d="M50 27a23 23 0 0 0 0 46Z" />
                </svg>
              )}
            </div>
            {colors.length > 0 && (
              <div className="sw-build-palette" aria-label="Color palette">
                {colors.slice(0, 8).map((color) => (
                  <div key={color} title={color}>
                    <i style={{ backgroundColor: color }} />
                    <code>{color}</code>
                  </div>
                ))}
              </div>
            )}
            {spacing.length > 0 && (
              <div className="sw-build-row">
                <b>Spacing</b>
                <span>{spacing.slice(0, 7).join(' · ')} px</span>
              </div>
            )}
            {parts.length > 0 && (
              <div className="sw-build-row">
                <b>Components</b>
                <div>
                  {parts.slice(0, 6).map((part) => (
                    <span key={part}>
                      <Blocks size={14} />
                      {part}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
        <footer>
          <p>{note}</p>
          {!stopping && (
            <button type="button" onClick={stop} aria-label="Stop building design system">
              Stop
            </button>
          )}
        </footer>
      </div>
    </main>
  )
}
