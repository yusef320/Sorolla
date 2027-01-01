import { useEffect, useState } from 'react'
import { ArrowUpRight, FolderOpen } from 'lucide-react'
import type { SupportDestination, SupportState } from '../desktop/support'
import { save } from './store'
import { running, sessions } from './dispatch'
import { queueStatus } from './comment-queue'

export function AboutPanel() {
  const api = window.studio.support
  const [version, setVersion] = useState('')
  const [error, warn] = useState('')
  useEffect(() => {
    api?.state().then(
      (state) => setVersion(`${state.channel === 'preview' ? 'Preview' : 'Version'} ${state.version}`),
      () => warn('Couldn’t load the version.'),
    )
  }, [api])
  function row(destination: SupportDestination, label: string) {
    const local = destination === 'notices'
    const Icon = local ? FolderOpen : ArrowUpRight
    return (
      <button
        className="pref-line about-link"
        disabled={!api}
        title={local ? 'Show licenses in Finder' : 'Open in your browser'}
        onClick={() => {
          warn('')
          api
            ?.open(destination)
            .catch(() => warn(local ? 'Couldn’t find the notices.' : 'Couldn’t open the link.'))
        }}
      >
        <span>{label}</span>
        <Icon size={16} aria-hidden="true" />
      </button>
    )
  }
  return (
    <>
      <div className="about-heading">
        <strong>Sorolla</strong>
        <span>{version}</span>
      </div>
      <div className="pref-group">
        {row('website', 'Sorolla website')}
        {row('repository', 'Source code on GitHub')}
        {row('support', 'Help & contact')}
      </div>
      <p className="about-rights">
        Sorolla is open source. Your work is yours to share, license or sell without paying or crediting
        Sorolla. Third-party content and AI services have their own terms.
      </p>
      <h3>Privacy & licenses</h3>
      <div className="pref-group">
        {row('privacy', 'Privacy Policy')}
        {row('terms', 'Terms of Service')}
        {row('license', 'Apache 2.0 license')}
        {row('brand', 'Name & logo policy')}
        {row('notices', 'Third-party notices')}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  )
}

const status = {
  disabled: 'Install the signed Mac app to get automatic updates.',
  idle: 'Ready to check for updates.',
  checking: 'Checking for updates…',
  downloading: 'Downloading the latest version…',
  current: 'You’re up to date.',
  ready: 'Ready to install when you quit Sorolla.',
  failed: 'Couldn’t check for updates. Try again later.',
}
export function SupportPanel() {
  const api = window.studio.support
  const [state, set] = useState<SupportState>()
  const [error, warn] = useState('')
  const [message, write] = useState('')
  const [email, contact] = useState('')
  const [diagnostics, include] = useState(false)
  const [sending, busy] = useState(false)
  const [result, respond] = useState('')
  useEffect(() => {
    if (!api) return
    let live = true
    const off = api.subscribe(set)
    api
      .state()
      .then((value) => {
        if (live) set(value)
      })
      .catch(() => warn('Couldn’t load settings.'))
    return () => {
      live = false
      off()
    }
  }, [api])
  if (!api || !state) return <p>{error || (api ? 'Loading…' : 'Available in the desktop app.')}</p>
  const { phase, configured } = state
  async function restart() {
    const active = () => running.size || sessions.size || queueStatus().length
    if (active()) return warn('Finish active tasks and clear the queue before restarting.')
    if (!(await save())) return warn('Save your changes before restarting.')
    if (active() || !(await api!.restart())) warn('Finish any active work before restarting.')
  }
  function toggle(key: 'automatic' | 'reports' | 'analytics', label: string, hint: string) {
    return (
      <label className="pref-line">
        <span>
          {label}
          <small>{hint}</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label={label}
          checked={state![key]}
          onChange={(e) => {
            warn('')
            api!.change(key, e.target.checked).catch(() => warn('Couldn’t save this preference.'))
          }}
        />
      </label>
    )
  }
  async function submit() {
    if (!configured || sending || !message.trim()) return
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      respond('Enter a valid email address or leave it blank.')
      return
    }
    busy(true)
    respond('')
    try {
      const delivery = await api!.feedback({ message, email, diagnostics })
      if (delivery === 'limited') {
        respond('Too many reports. Try again later.')
        return
      }
      respond('Thanks for your feedback.')
      write('')
      contact('')
      include(false)
    } catch {
      respond('Couldn’t send feedback. Check your connection and try again.')
    } finally {
      busy(false)
    }
  }
  return (
    <>
      <h3>Feedback</h3>
      <form
        className="pref-group support-group"
        noValidate
        onChange={() => respond('')}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <label>
          What happened, or what could be better?
          <textarea
            rows={3}
            maxLength={4000}
            required
            disabled={sending}
            value={message}
            onChange={(e) => write(e.target.value)}
            placeholder="Please leave out private information."
          />
        </label>
        <input
          aria-label="Contact email"
          placeholder="Email for a reply (optional)"
          type="email"
          maxLength={254}
          disabled={sending}
          value={email}
          onChange={(e) => contact(e.target.value)}
        />
        <div className="pref-line support-actions">
          <label>
            <input
              role="switch"
              type="checkbox"
              disabled={sending}
              checked={diagnostics}
              aria-describedby={diagnostics ? 'feedback-details' : undefined}
              onChange={(e) => include(e.target.checked)}
            />
            Include system details
          </label>
          <button
            type="submit"
            className="support-submit"
            disabled={!configured || sending || !message.trim()}
          >
            {sending ? 'Sending…' : 'Send feedback'}
          </button>
          {diagnostics && (
            <small id="feedback-details">
              Sorolla {state.version} · {state.channel} · {state.system}
            </small>
          )}
          <small role="status">
            {result || (!configured && 'Email hello@ahsini.com to send feedback.')}
          </small>
        </div>
      </form>
      <h3>Crash reports</h3>
      <div className="pref-group">
        {configured ? (
          toggle(
            'reports',
            'Share crash and error reports',
            'Sends error type, version, channel and system details to Sentry.',
          )
        ) : (
          <div className="pref-line">
            <span>
              Off<small>Reporting isn’t connected in this build.</small>
            </span>
          </div>
        )}
      </div>
      {state.analyticsAvailable && (
        <>
          <h3>Usage analytics</h3>
          <div className="pref-group">
            {toggle(
              'analytics',
              'Share usage analytics',
              'Shares a random installation ID, version, activity and provider names with PostHog EU. Excludes designs and prompts.',
            )}
          </div>
        </>
      )}
      <h3>Software updates</h3>
      <div className="pref-group support-group">
        <div className="pref-line">
          <span>
            Sorolla {state.version} · {state.channel === 'preview' ? 'Preview' : 'Stable'}
            <small role="status">{status[phase]}</small>
          </span>
          {phase === 'disabled' ? (
            <button
              type="button"
              onClick={() => api.open('website').catch(() => warn('Couldn’t open the website.'))}
            >
              Visit website
            </button>
          ) : (
            <button
              disabled={phase === 'checking' || phase === 'downloading' || sending}
              onClick={() => {
                warn('')
                void (phase === 'ready' ? restart() : api.check()).catch(() =>
                  warn('Couldn’t start the update.'),
                )
              }}
            >
              {phase === 'ready' ? 'Restart & update' : 'Check now'}
            </button>
          )}
        </div>
        {phase !== 'disabled' &&
          toggle('automatic', 'Automatic updates', 'Updates install when you quit Sorolla.')}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
