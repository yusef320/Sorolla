import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronsUpDown, LoaderCircle, RefreshCw, UserRoundPlus } from 'lucide-react'
import { Mark, profileChanged, useProviderInfo, watchSignIn } from './HarnessMark'
import {
  harnessLabel,
  isApi,
  isMetered,
  providerNames,
  textOnly,
  requiresModelChoice,
  type Provider,
} from './provider-options'
import { favoriteIssue, setDefaultFavorite } from './favorites'
import { usePreferences, setPreferences } from './preferences'
import { cleanError } from './store'
import { Btn } from './ui'
import './accounts.css'

type Route = Awaited<ReturnType<typeof window.studio.providers>>[string]
type Row = { name: Provider; route?: Route; pending: boolean; refresh: () => Promise<void> }

const captions: Record<Provider, string> = {
  Codex: 'ChatGPT account',
  Claude: 'Claude account',
  Gemini: 'Google account for Gemini',
  Copilot: 'GitHub account',
  OpenCode: 'OpenCode account',
  Vibe: 'Mistral account or API key',
  'Gemini API': 'Google AI Studio',
  'OpenAI API': 'OpenAI Platform',
  'Anthropic API': 'Anthropic Console',
}

const terminalInstructions: Partial<Record<Provider, string>> = {
  Gemini: 'Choose Google in Terminal and approve the account in your browser.',
  OpenCode: 'Choose a built-in provider in Terminal and complete its sign-in.',
  Vibe: 'Choose a Mistral sign-in method in Terminal and finish setup.',
}

const signInName = (item: Profile) => (item.id ? item.name : 'Mac sign-in')
const profileLabel = (item: Profile) => item.identity || signInName(item)

function Quota({ route }: { route: Route }) {
  const limits = route.quota?.filter(
    (item) => Number.isFinite(item.remaining) && item.remaining >= 0 && item.remaining <= 100,
  )
  if (!limits?.length) return null
  return (
    <div className="account-quota">
      {limits.map(({ label, remaining, resetAt }, index) => {
        const reset = resetAt && new Date(resetAt)
        const time =
          reset && Number.isFinite(reset.getTime())
            ? reset.toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })
            : ''
        return (
          <div key={index}>
            <span title={label}>{label}</span>
            <span
              role="meter"
              aria-label={label + ' remaining'}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={remaining}
            >
              {Math.round(remaining * 10) / 10}% left
            </span>
            {time && <small>Resets {time}</small>}
          </div>
        )
      })}
    </div>
  )
}

type Profile = NonNullable<Route['profiles']>[number]

/** Every sign-in for one provider. The checked one answers future requests. */
function Accounts({
  name,
  profiles,
  active,
  connected,
  locked,
  select,
  add,
  disconnect,
}: {
  name: Provider
  profiles: Profile[]
  active: string
  connected: boolean
  locked: boolean
  select: (id: string) => void
  add: () => void
  disconnect: () => void
}) {
  const app = harnessLabel(name)
  return (
    <div className="account-list" role="group" aria-label={app + ' accounts'}>
      {profiles.map((item) => {
        const current = item.id === active
        const label = profileLabel(item)
        const duplicate =
          item.identity && profiles.some((p) => p.id !== item.id && p.identity === item.identity)
        return (
          <div key={item.id} className="account-item">
            <Btn
              title={current ? label : 'Switch to ' + label}
              className="account-pick"
              aria-pressed={current}
              disabled={locked}
              onClick={() => {
                if (!current) select(item.id)
              }}
            >
              <Check aria-hidden="true" />
              <span dir="auto">{label}</span>
              {duplicate && <small>{signInName(item)}</small>}
              {!current && item.available === false && <small>Disconnected</small>}
              {!current && <em>Switch</em>}
            </Btn>
            {current && connected && (
              <Btn
                title={'Disconnect ' + name}
                aria-label={'Disconnect ' + app}
                className="account-disconnect"
                disabled={locked}
                onClick={disconnect}
              >
                Disconnect
              </Btn>
            )}
          </div>
        )
      })}
      {connected && (
        <Btn
          title={'Add ' + name + ' account'}
          aria-label={'Add account for ' + app}
          className="account-add"
          disabled={locked}
          onClick={add}
        >
          <UserRoundPlus aria-hidden="true" /> Add account
        </Btn>
      )}
    </div>
  )
}

function Account({ name, route, pending, refresh }: Row) {
  const [expanded, expand] = useState(false)
  const [mode, show] = useState<'browser' | 'setup' | 'opening' | 'terminal' | 'install'>()
  const [busy, setBusy] = useState<'login' | 'profile' | 'disconnect'>()
  const [problem, setProblem] = useState('')
  const [percent, setPercent] = useState(0)
  const canceled = useRef(false)
  const row = useRef<HTMLElement>(null)
  const id = useId()
  const label = route?.status || ''
  const missing = route?.installed === false || /CLI missing/i.test(label)
  const off = !!route?.disconnected
  // Only the person can clear these, outside Sorolla.
  const stuck = !missing && !off && !route?.outdated && /^(Update |Global |Account folder)/i.test(label)
  const app = harnessLabel(name)
  const needsSetup = missing || !!route?.outdated
  const external = needsSetup && !route?.canInstall && (name === 'Gemini' || name === 'Vibe')
  const interactive = terminalInstructions[name]
  const next = interactive ? 'opening' : 'browser'
  const action = external ? (route?.outdated ? 'Update' : 'Install') : 'Connect'
  const actionLabel =
    needsSetup && !external ? (missing ? 'Install & sign in' : 'Update & sign in') : action
  const wrongAccount = /API login blocked/i.test(label)
  const active = route?.activeProfile ?? ''
  const profiles = (route?.profiles?.length ? route.profiles : [{ id: '', name: 'Default' }]).map(
    (item: Profile) =>
      item.id === active
        ? { ...item, identity: route?.available ? route.identity || item.identity : undefined }
        : item,
  )
  const multiple = profiles.some((item) => item.id)
  const selected = profiles.find((item) => item.id === active)
  const caption = selected?.identity || (multiple && selected ? signInName(selected) : captions[name])
  const locked = pending || !!busy
  const reason =
    !route?.available &&
    !missing &&
    !off &&
    !route?.outdated &&
    label &&
    !/^(Sign-in required|OpenCode unavailable)$/.test(label)
      ? label
      : ''
  const expandable = !!(route?.available || multiple || reason || off || external)
  const connection = route?.available ? 'connected' : route ? 'disconnected' : 'unknown'
  const details = expanded || !!mode || !!problem
  function stateLabel() {
    if (busy === 'profile') return 'Switching…'
    if (busy === 'disconnect') return 'Disconnecting…'
    if (mode === 'setup') return 'Setting up…'
    if (mode === 'terminal' && !route?.available) return 'Waiting for sign-in'
    if (busy === 'login') return 'Signing in…'
    if (!route) return pending ? 'Checking…' : 'Unavailable'
    if (route.available) return 'Connected'
    if (stuck) return 'Setup needed'
    // The button beside it already says what is missing.
    return off ? 'Disconnected' : ''
  }

  const notice = route?.available
    ? ''
    : mode === 'setup'
      ? 'Setting up ' + app + '… ' + (percent ? percent + '%' : '')
      : mode === 'browser'
        ? multiple
          ? 'Choose the account you want to use in your browser and approve sign-in.'
          : 'Approve the sign-in in your browser. Sorolla connects by itself.'
        : mode === 'opening'
          ? 'Opening Terminal for ' + app + '…'
          : mode === 'terminal'
            ? interactive + ' Return here to check your sign-in.'
            : mode === 'install'
              ? action + ' ' + app + ' from the page that opened, then return and choose Connect.'
              : off
                ? 'You are still signed in to ' + app + ' itself. Connect to use it here again.'
                : stuck
                  ? route?.setup
                  : external
                    ? action + ' ' + app + ' on this Mac, then choose Connect.'
                    : ''
  function toggle() {
    if (busy) return
    if (details) {
      show(undefined)
      setProblem('')
    }
    expand(!details)
  }

  useEffect(() => {
    if (route?.available && !busy) show(undefined)
    if (mode === 'install' && !needsSetup) show(undefined)
  }, [route?.available, mode, needsSetup, busy])
  useEffect(
    () =>
      window.studio.onLoginProgress?.((provider, value) => {
        if (provider !== name) return
        setPercent(value)
        show(value < 100 ? 'setup' : next)
      }),
    [name, next],
  )
  useEffect(() => {
    if (expanded || mode || problem) row.current?.scrollIntoView({ block: 'nearest' })
  }, [expanded, mode, problem])

  async function change(action: 'create' | 'select' | 'auto-switch', value: string) {
    if (locked || (action === 'create' && !route?.available)) return
    setProblem('')
    setBusy('profile')
    try {
      const selected = await window.studio.accountProfile(name, action, value)
      if (action !== 'auto-switch') profileChanged(name, selected)
      show(undefined)
      expand(true)
      if (action === 'create') return await login(true)
      await refresh()
    } catch (error) {
      setProblem(cleanError(error))
      await refresh()
    } finally {
      setBusy(undefined)
    }
  }

  async function login(adding = false) {
    setProblem('')
    setBusy('login')
    // Another account stays in reach while this one signs in.
    expand(adding || multiple)
    canceled.current = false
    const stop = watchSignIn(name)
    try {
      if (external) {
        await window.studio.installPage(name)
        show('install')
        return
      }
      setPercent(0)
      show(needsSetup ? 'setup' : next)
      if ((await window.studio.login(name)) === 'terminal') {
        show('terminal')
        void refresh()
        return
      }
      stop()
      await refresh()
      show(undefined)
    } catch (error) {
      stop()
      show(undefined)
      if (!canceled.current) setProblem(cleanError(error))
      await refresh()
    } finally {
      setBusy(undefined)
    }
  }
  function stopLogin() {
    canceled.current = true
    void window.studio.cancelLogin(name)
  }

  async function disconnect() {
    setProblem('')
    setBusy('disconnect')
    try {
      await window.studio.disconnect(name)
      await refresh()
      expand(true)
    } catch (error) {
      setProblem(cleanError(error))
    } finally {
      setBusy(undefined)
    }
  }

  const state = stateLabel()
  const summary = (
    <>
      <Mark name={name} />
      <span className="account-name">
        <strong>{app}</strong>
        <small id={id + 'account'} title={caption} dir="auto">
          {caption}
        </small>
      </span>
      {multiple && <small className="account-count">{profiles.length} accounts</small>}
      {state && (
        <span id={id + 'state'} className={route?.available ? 'cp-ready' : 'cp-offline'} title={label}>
          {state}
        </span>
      )}
    </>
  )

  return (
    <section aria-label={name} ref={row} data-connection={connection}>
      <div className="cp-account">
        {expandable || details ? (
          <Btn
            title={'Manage ' + name}
            aria-label={'Manage ' + app}
            aria-describedby={id + 'account ' + id + 'state'}
            className="account-summary"
            onClick={toggle}
            aria-expanded={details}
            disabled={!!busy}
          >
            {summary}
            <ChevronDown aria-hidden="true" />
          </Btn>
        ) : (
          <div className="account-summary">{summary}</div>
        )}
        {!route ? null : busy === 'login' ? (
          <Btn
            title={'Cancel ' + name + ' sign-in'}
            aria-label={'Cancel ' + app + ' sign-in'}
            className="account-details-toggle"
            onClick={stopLogin}
          >
            Cancel
          </Btn>
        ) : route.available || stuck ? null : (
          <Btn
            title={action + ' ' + name}
            aria-label={actionLabel + (needsSetup && !external ? ' to ' : ' ') + app}
            className="cp-account-action"
            disabled={locked}
            onClick={() => void login()}
          >
            {actionLabel}
          </Btn>
        )}
      </div>
      {details && (
        <>
          {(route?.available || multiple) && (
            <Accounts
              name={name}
              profiles={profiles}
              active={active}
              connected={!!route?.available}
              locked={locked}
              select={(id) => void change('select', id)}
              add={() => void change('create', '')}
              disconnect={() => void disconnect()}
            />
          )}
          {route?.available && multiple && !isMetered(name) && (
            <label className="pref-line account-auto-switch">
              <span>
                Switch accounts at the usage limit
                <small>
                  Retry the message with the next connected {app} account and keep using it if the reply
                  succeeds.
                </small>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label={'Switch ' + app + ' accounts at the usage limit'}
                checked={route?.autoSwitch ?? true}
                disabled={locked}
                onChange={(e) => void change('auto-switch', e.target.checked ? 'on' : 'off')}
              />
            </label>
          )}
          {route?.available && <Quota route={route} />}
          {!mode && reason && !wrongAccount && <p className="cp-account-note">{reason}</p>}
          {notice && (
            <p role="status" className="cp-account-note">
              {busy === 'login' && <LoaderCircle size={13} className="cp-spin" />}
              {notice}
              {(mode === 'terminal' || mode === 'install') && (
                <Btn title={'Check ' + name + ' sign-in'} disabled={locked} onClick={() => void refresh()}>
                  {pending ? 'Checking…' : 'Check again'}
                </Btn>
              )}
            </p>
          )}
          {wrongAccount && !mode && (
            <p className="cp-account-note">Connecting replaces the API sign-in in {app}.</p>
          )}
          {problem && <p role="alert">{problem}</p>}
        </>
      )}
    </section>
  )
}

function ApiRoute({ name, route, refresh, pending }: Row) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [problem, setProblem] = useState('')
  const [note, setNote] = useState('')
  const available = !!route?.available
  async function save(value: string) {
    setBusy(true)
    setConfirm(false)
    setKey('')
    setNote('')
    setProblem('')
    try {
      await window.studio.apiKey(name, value)
      setNote(value ? 'Saved on this Mac.' : 'Saved key removed.')
      await refresh()
    } catch {
      // Never echo a native error that might contain the submitted credential.
      setProblem('Could not update the key. Check your key and try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label={name} className="cp-key">
      <div className="cp-account">
        <Mark name={name} />
        <div className="account-name">
          <label htmlFor={'key-' + name.split(' ')[0]}>{name}</label>
          <small>{route?.keySource === 'environment' ? 'Environment key' : captions[name]}</small>
        </div>
        {available ? (
          <span
            className="cp-ready"
            title={route?.keySource === 'environment' ? 'Environment key' : 'Saved on this Mac'}
          >
            Key set
          </span>
        ) : (
          <span className="cp-offline">{route ? 'No key' : pending ? 'Checking…' : 'Unavailable'}</span>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (key.trim() && !busy && !pending) void save(key.trim())
        }}
      >
        <input
          aria-label={name + ' key'}
          id={'key-' + name.split(' ')[0]}
          placeholder={available ? 'Replace key' : 'Paste key'}
          autoComplete="off"
          spellCheck={false}
          type="password"
          value={key}
          disabled={busy}
          onChange={(e) => {
            setConfirm(false)
            setKey(e.target.value)
            setNote('')
            setProblem('')
          }}
        />
        <button type="submit" className="primary" disabled={!key.trim() || busy || pending}>
          Save key
        </button>
        {route?.keySource === 'saved' && (
          <Btn
            title="Remove saved key"
            className="account-remove"
            disabled={busy || pending}
            onClick={() => (confirm ? void save('') : setConfirm(true))}
          >
            {confirm ? 'Confirm removal' : 'Remove'}
          </Btn>
        )}
      </form>
      {note && <p role="status">{note}</p>}
      {problem && <p role="alert">{problem}</p>}
    </section>
  )
}

function DefaultProvider({ info, pending }: { info: Record<string, Route>; pending: boolean }) {
  const p = usePreferences()
  const connected = (name: Provider) => !isMetered(name) && info[name]?.available
  const choices = p.favorites.filter(
    (f) => connected(f.provider) && !requiresModelChoice(f.provider, f.model),
  )
  const current = p.favorites.find((f) => f.id === p.defaultFavorite)
  const name = current?.provider || p.defaultProvider
  const selected = current ? 'favorite:' + current.id : p.defaultProvider
  const unavailable = !!name && !connected(name)
  function changeDefault(value: string) {
    if (value.startsWith('favorite:')) setDefaultFavorite(value.slice('favorite:'.length))
    else setPreferences({ defaultFavorite: '', defaultProvider: value as typeof p.defaultProvider })
  }
  return (
    <div className="pref-group pref-default">
      <label className="pref-line">
        <span>
          Default for new chats
          {unavailable && !pending ? (
            <small>Connect {harnessLabel(name)} or choose another default.</small>
          ) : current ? (
            <small style={{ overflowWrap: 'anywhere' }}>{current.model}</small>
          ) : null}
        </span>
        <span className="pref-choice">
          <select
            aria-label="Default provider"
            value={selected}
            style={{ maxWidth: 180, textOverflow: 'ellipsis' }}
            onChange={(e) => changeDefault(e.target.value)}
          >
            <option value="">Last used</option>
            {unavailable && (
              <option disabled value={selected}>
                {pending ? 'Checking…' : 'Unavailable'}
              </option>
            )}
            {choices.length > 0 && (
              <optgroup label="Favorites">
                {choices.map((item) => (
                  <option
                    key={item.id}
                    value={'favorite:' + item.id}
                    disabled={!!favoriteIssue(item, info[item.provider])}
                  >
                    {item.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Providers">
              {providerNames.filter(connected).map((name) => (
                <option key={name} value={name}>
                  {harnessLabel(name)}
                </option>
              ))}
            </optgroup>
          </select>
          <ChevronsUpDown size={13} />
        </span>
      </label>
    </div>
  )
}

export function ProviderSettings({ initialKeys = false }: { initialKeys?: boolean }) {
  const { info, pending, error, refresh } = useProviderInfo(true)
  const [keys, setKeys] = useState(initialKeys)
  const names = providerNames.filter((p) => isApi(p) === keys)
  const active = names.filter((name) => info[name]?.available).length
  return (
    <>
      <DefaultProvider info={info} pending={pending} />
      <div className="cp-settings">
        <div className="cp-account-heading">
          <div role="group" aria-label="Connection type">
            <Btn title="Providers" aria-pressed={!keys} onClick={() => setKeys(false)}>
              Providers
            </Btn>
            <Btn title="API providers" aria-pressed={keys} onClick={() => setKeys(true)}>
              API keys
            </Btn>
          </div>
          <span className="cp-connected-count" role="status">
            {names.some((p) => info[p])
              ? active + (keys ? (active === 1 ? ' key set' : ' keys set') : ' connected')
              : ''}
          </span>
          <Btn title="Refresh providers" onClick={() => void refresh()} disabled={pending}>
            <RefreshCw size={13} className={pending ? 'cp-spin' : ''} /> Refresh
          </Btn>
        </div>
        {keys && <p className="cp-api-cost">API usage is billed separately.</p>}
        <div className="cp-accounts">
          {names.map((name) => {
            const Connection = keys ? ApiRoute : Account
            return (
              <Connection key={name} name={name} route={info[name]} pending={pending} refresh={refresh} />
            )
          })}
        </div>
        {error && <p role="alert">{error}</p>}
        <details
          className="cp-privacy"
          onToggle={(e) => {
            if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' })
          }}
        >
          <summary>What’s shared when I send?</summary>
          Chat shares your message, instructions, workspace designs, attachments and optional history.
          Design system chat can share relative file names and excerpts from the linked project. For images,{' '}
          {new Intl.ListFormat('en').format(providerNames.filter(textOnly).map(harnessLabel))} receive
          colors and dimensions only. Audio is transcribed on this Mac. Plan limits and overages apply.
        </details>
      </div>
    </>
  )
}
