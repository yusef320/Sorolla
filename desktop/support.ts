import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { release } from 'node:os'
import type { AutoUpdater } from 'electron'

export function config(input: Record<string, unknown> = {}) {
  const { channel = 'preview', updateUrl = '', sentryDsn = '' } = input
  if (channel !== 'preview' && channel !== 'stable') throw Error('Expected preview or stable channel')
  if (typeof updateUrl !== 'string' || typeof sentryDsn !== 'string')
    throw Error('Invalid release settings')
  if (updateUrl && !/^https:\/\/[a-z\d.-]+(?::\d+)?(?:\/[\w-]+)*\/?$/i.test(updateUrl))
    throw Error('Use an HTTPS update location without credentials')
  if (updateUrl) new URL(updateUrl)
  if (sentryDsn && !/^https:\/\/[a-z0-9]+@[a-z\d.-]+\.sentry\.io\/\d+$/i.test(sentryDsn))
    throw Error('Use the public Sentry project DSN')
  return { channel, updateUrl: updateUrl.replace(/\/$/, ''), sentryDsn }
}
export type Config = ReturnType<typeof config>
export function feed(c: Config, arch: string) {
  return c.updateUrl ? c.updateUrl + '/' + c.channel + '/darwin-' + arch : ''
}
type Phase = 'disabled' | 'idle' | 'checking' | 'downloading' | 'current' | 'ready' | 'failed'
export type Feedback = { message: string; email: string; diagnostics: boolean }
// The renderer can select a destination, never supply a URL or a file path.
export const supportLinks = {
  website: 'https://www.sorolla.app/',
  repository: 'https://github.com/yusef320/sorolla',
  license: 'https://github.com/yusef320/sorolla/blob/main/LICENSE',
  brand: 'https://github.com/yusef320/sorolla/blob/main/BRAND.md',
  support: 'https://www.sorolla.app/support/',
  terms: 'https://www.sorolla.app/terms/',
  privacy: 'https://www.sorolla.app/privacy/',
} as const
export type SupportDestination = keyof typeof supportLinks | 'notices'
export type SupportState = {
  version: string
  channel: string
  system: string
  phase: Phase
  automatic: boolean
  configured: boolean
  reports: boolean
  analyticsAvailable: boolean
  analytics: boolean
}
export type SupportBridge = {
  state(): Promise<SupportState>
  open(destination: SupportDestination): Promise<void>
  designAdded(): Promise<void>
  change(key: 'automatic' | 'reports' | 'analytics', value: boolean): Promise<void>
  subscribe(cb: (state: SupportState) => void): () => void
  check(): Promise<void>
  restart(): Promise<boolean>
  fault(kind: string): Promise<void>
  feedback(data: Feedback): Promise<void | 'limited'>
}

export function updates(updater: AutoUpdater, url: string, notify: (phase: Phase) => void) {
  let phase: Phase = url ? 'idle' : 'disabled'
  const set = (p: Phase) => {
    phase = p
    notify(p)
  }
  if (url) {
    updater.on('error', () => set('failed'))
    updater.on('update-not-available', () => set('current'))
    updater.on('update-available', () => set('downloading'))
    updater.on('update-downloaded', () => set('ready'))
  }
  let timer: ReturnType<typeof setInterval> | undefined
  function check() {
    if (!url || !['idle', 'current', 'failed'].includes(phase)) return
    set('checking')
    try {
      updater.setFeedURL({ url: url + '/releases.json', serverType: 'json' })
      updater.checkForUpdates()
    } catch {
      set('failed')
    }
  }
  return {
    check,
    schedule(enabled: boolean) {
      clearInterval(timer)
      if (enabled && url) {
        timer = setInterval(check, 6 * 60 * 60 * 1000)
        timer.unref()
        check()
      }
    },
    restart(busy: boolean) {
      if (phase !== 'ready' || busy) return false
      updater.quitAndInstall()
      return true
    },
  }
}

const kinds = [
  'renderer',
  'rejection',
  'view',
  'main',
  'renderer crash',
  'out of memory',
  'child crash',
  'unresponsive',
  'save',
  'update',
  'generation',
  'model',
]
export const system = 'macOS (Darwin ' + release() + ', ' + process.arch + ')'
export function feedbackData(data: Feedback) {
  if (
    typeof data.message !== 'string' ||
    !data.message.trim() ||
    data.message.length > 4000 ||
    typeof data.email !== 'string' ||
    data.email.length > 254 ||
    (data.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim()))
  )
    throw Error('Check your message and email address.')
  return { message: data.message.trim(), contact_email: data.email.trim() || undefined, source: 'custom' }
}

// Build reports from a closed list. Never serialize Error objects, URLs or renderer context.
export function reporting(c: Config, version: string, root: string, post = fetch) {
  const path = join(root, 'last-crash.json')
  const details = { release: 'sorolla@' + version, environment: c.channel, tags: { system } }
  let enabled = false
  const recent = new Map<string, number>()
  let remaining = 25
  // Keep only timestamps in the main process. Reopening Settings cannot reset the window.
  const attempts: number[] = []
  let sending = false
  let retryAfter = 0
  async function submit(payload: object) {
    if (!c.sentryDsn) throw Error('Reporting unavailable')
    const dsn = new URL(c.sentryDsn)
    const event_id = randomUUID().replaceAll('-', '')
    const body =
      [
        { event_id, sent_at: new Date().toISOString(), dsn: c.sentryDsn },
        { type: 'type' in payload ? 'feedback' : 'event' },
        { event_id, timestamp: Date.now() / 1000, platform: 'javascript', ...payload },
      ]
        .map((x) => JSON.stringify(x))
        .join('\n') + '\n'
    const result = await post(
      'https://' +
        dsn.host +
        '/api' +
        dsn.pathname +
        '/envelope/?sentry_version=7&sentry_key=' +
        dsn.username,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-sentry-envelope' },
        body,
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.timeout(10000),
      },
    )
    if (result.status === 429) {
      const wait = Number(result.headers.get('retry-after'))
      retryAfter = Date.now() + (Number.isFinite(wait) && wait > 0 ? wait : 60) * 1000
      return 'limited' as const
    }
    if (!result.ok) throw Error('Delivery failed')
  }
  function fault(kind: string) {
    if (
      !enabled ||
      !kinds.includes(kind) ||
      remaining <= 0 ||
      Date.now() < retryAfter ||
      Date.now() - (recent.get(kind) ?? 0) < 60000
    )
      return
    remaining--
    recent.set(kind, Date.now())
    void submit({
      ...details,
      message: 'Sorolla · ' + kind,
      level: kind === 'main' ? 'fatal' : 'error',
      fingerprint: ['sorolla', kind],
    }).catch(() => {})
  }
  return {
    fault,
    enable(value: boolean) {
      enabled = value && !!c.sentryDsn
      try {
        const marker = readFileSync(path, 'utf8')
        rmSync(path)
        if (enabled && marker === JSON.stringify(details)) fault('main')
      } catch {}
    },
    fatal() {
      if (enabled)
        try {
          writeFileSync(path, JSON.stringify(details), { mode: 0o600 })
        } catch {}
    },
    async feedback(data: Feedback): Promise<void | 'limited'> {
      const now = Date.now()
      while (attempts.length && attempts[0] <= now - 60_000) attempts.shift()
      if (sending || now < retryAfter || attempts.length >= 3) return 'limited'
      const feedback = feedbackData(data)
      sending = true
      attempts.push(now)
      try {
        return await submit({
          type: 'feedback',
          contexts: { feedback },
          ...(data.diagnostics === true ? details : {}),
        })
      } finally {
        sending = false
      }
    },
  }
}
export function preferences(root: string) {
  const path = join(root, 'support.json')
  let automatic = true,
    reports = false,
    analyticsId = ''
  try {
    const p = JSON.parse(readFileSync(path, 'utf8'))
    automatic = p.automatic !== false
    reports = p.reports === true
    if (
      typeof p.analyticsId === 'string' &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(p.analyticsId)
    )
      analyticsId = p.analyticsId
  } catch {}
  return {
    automatic,
    reports,
    get analyticsId() {
      return analyticsId
    },
    save(automatic: boolean, reports: boolean, analytics = !!analyticsId) {
      const next = analytics ? analyticsId || randomUUID() : undefined
      writeFileSync(path + '.tmp', JSON.stringify({ automatic, reports, analyticsId: next }), {
        mode: 0o600,
      })
      renameSync(path + '.tmp', path)
      analyticsId = next ?? ''
    },
  }
}
