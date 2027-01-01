import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronUp, ChevronDown, ChevronRight, GripVertical, RefreshCw } from 'lucide-react'
import { Mark } from './HarnessMark'
import { useUsageLimits } from './provider-status'
import { subscriptions, type ProviderStatus, type Subscription } from './provider-options'
import './usage-meter.css'

const percent = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })

function resetText(ms?: number) {
  if (!ms || !Number.isFinite(ms) || ms < 0) return
  const date = new Date(ms)
  if (!Number.isFinite(date.getTime())) return
  const today = new Date()
  const day =
    date.toDateString() === today.toDateString()
      ? 'today'
      : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return day + ', ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function formatAmount(value: number) {
  if (value > 0 && value < 0.1) return '<' + percent.format(0.1)
  if (value < 100 && value > 99.9) return '>' + percent.format(99.9)
  return percent.format(value)
}

const limitsOf = (account?: ProviderStatus) =>
  account?.available
    ? account.quota?.filter(
        (q) =>
          typeof q.label === 'string' &&
          q.label.trim() &&
          Number.isFinite(q.remaining) &&
          q.remaining >= 0 &&
          q.remaining <= 100,
      )
    : undefined

const orderKey = 'sorolla.limit-order'
function savedOrder(): Subscription[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(orderKey) || '[]')
    if (Array.isArray(saved))
      return [...new Set([...saved.filter((name) => subscriptions.includes(name)), ...subscriptions])]
  } catch {}
  return subscriptions
}
type Order = { order: Subscription[]; move: (name: Subscription, other: Subscription) => void }
function Allowance({
  name,
  account,
  order,
  move,
  dragging,
  drag,
  pending,
}: {
  name: Subscription
  account?: ProviderStatus
  dragging?: Subscription
  drag: (name?: Subscription) => void
  pending: boolean
} & Order) {
  const limits = limitsOf(account)
  const [over, setOver] = useState(false)
  const index = order.indexOf(name)
  const draggable = order.length > 1
  const profile =
    account?.activeProfile && account.profiles?.find((p) => p.id === account.activeProfile)?.name
  return (
    <section
      className="usage-account"
      data-provider={name}
      aria-label={name}
      data-dragging={dragging === name || undefined}
      data-drop={dragging && over ? (index < order.indexOf(dragging) ? 'before' : 'after') : undefined}
      onDragOver={(e) => {
        if (!dragging || dragging === name) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!dragging) return
        e.preventDefault()
        setOver(false)
        drag()
        move(dragging, name)
      }}
    >
      <div
        className="usage-name"
        draggable={draggable}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('application/x-sorolla-limit', name)
          drag(name)
        }}
        onDragEnd={() => drag()}
      >
        {draggable && <GripVertical className="usage-grip" size={14} aria-hidden="true" />}
        <Mark name={name} />
        <strong>{name}</strong>
        {draggable && (
          <div
            className="usage-order"
            role="group"
            aria-label={name + ', position ' + (index + 1) + ' of ' + order.length}
          >
            {([-1, 1] as const).map((delta) => {
              const other = order[index + delta]
              const Icon = delta === 1 ? ChevronDown : ChevronUp
              const label = 'Move ' + name + (delta === 1 ? ' down' : ' up')
              return (
                <button
                  type="button"
                  key={delta}
                  aria-label={label}
                  title={label}
                  aria-disabled={!other}
                  onClick={() => other && move(name, other)}
                >
                  <Icon size={14} />
                </button>
              )
            })}
          </div>
        )}
      </div>
      {profile && (
        <small className="usage-detail" title={profile} dir="auto">
          {profile}
        </small>
      )}
      {!limits?.length && (
        <small className="usage-detail">{pending ? 'Checking limits…' : 'Limits unavailable'}</small>
      )}
      {limits?.map(({ label, remaining, resetAt }, index) => {
        const reset = resetText(resetAt)
        const amount = formatAmount(remaining)
        return (
          <div key={label + index} className="usage-window" data-low={remaining <= 15 || undefined}>
            <div className="usage-line">
              <span>{label}</span>
              <strong>{amount}% left</strong>
            </div>
            <div
              className="usage-track"
              role="meter"
              aria-label={name + ' ' + label + ' remaining'}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={remaining}
              aria-valuetext={amount + '% remaining'}
            >
              <div style={{ width: remaining + '%' }} />
            </div>
            {reset && <small>Resets {reset}</small>}
          </div>
        )
      })}
    </section>
  )
}

// A dial with a gap at the bottom. Once limits have been read, the arc and needle
// show the tightest one. Until then the arc is whole and the needle rests to one side.
const dial = 'M4.05 14.75a7 7 0 1 1 9.9 0'
function UsageDial({ left }: { left?: number }) {
  return (
    <svg
      className="usage-dial"
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={dial} opacity={left === undefined ? 1 : 0.24} />
      {!!left && (
        <path
          className={left <= 15 ? 'usage-low' : undefined}
          d={dial}
          pathLength="100"
          strokeDasharray={left + ' 200'}
        />
      )}
      <path d="M9 9.8V6.4" transform={`rotate(${left === undefined ? 42 : left * 2.7 - 135} 9 9.8)`} />
      <circle cx="9" cy="9.8" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}

function Limits({
  status,
  onSettings,
  order,
  save,
}: {
  status: ReturnType<typeof useUsageLimits>
  onSettings: () => void
  order: Subscription[]
  save: (order: Subscription[]) => void
}) {
  const { info, pending, error, refresh } = status
  const [dragging, drag] = useState<Subscription>()
  const connected = order.filter((name) => info[name]?.available)
  function move(name: Subscription, other: Subscription) {
    if (name === other || !connected.includes(name) || !connected.includes(other)) return
    // Keep disconnected accounts in their original slots until they return.
    const reordered = [...connected]
    reordered.splice(connected.indexOf(name), 1)
    reordered.splice(connected.indexOf(other), 0, name)
    let index = 0
    save(order.map((n) => (connected.includes(n) ? reordered[index++] : n)))
  }
  const custom = order.some((name, i) => subscriptions[i] !== name)
  return (
    <>
      <div className="usage-heading">
        <h3>AI limits</h3>
        {custom && (
          <button
            type="button"
            className="usage-reset"
            title="Reset limit order"
            aria-label="Reset limit order"
            onClick={() => save(subscriptions)}
          >
            Reset
          </button>
        )}
        <button
          type="button"
          className="usage-refresh"
          title="Refresh limits"
          aria-label="Refresh limits"
          aria-disabled={pending}
          onClick={() => {
            if (!pending) void refresh()
          }}
        >
          <RefreshCw size={14} aria-hidden="true" />
        </button>
      </div>
      {connected.length > 1 && (
        <div className="usage-hint">Drag or use the arrows. The first two appear in the sidebar.</div>
      )}
      <div className="usage-list" aria-live="polite" aria-busy={pending}>
        {error && (
          <p>
            {connected.length
              ? 'Refresh failed. Showing the last limits.'
              : 'Couldn’t load limits. Try refreshing.'}
          </p>
        )}
        {connected.map((name) => (
          <Allowance
            order={connected}
            move={move}
            key={name}
            name={name}
            account={info[name]}
            pending={pending}
            dragging={dragging}
            drag={drag}
          />
        ))}
        {!error && !connected.length && (
          <p>{pending ? 'Checking limits…' : 'No subscription accounts connected.'}</p>
        )}
      </div>
      <button type="button" className="usage-manage" title="Manage accounts" onClick={onSettings}>
        Manage accounts
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    </>
  )
}

export function UsageMeter({ onSettings }: { onSettings: () => void }) {
  const [open, show] = useState(false)
  const status = useUsageLimits()
  const known = status.info
  const [order, setOrder] = useState(savedOrder)
  const [temporary, setTemporary] = useState(false)
  const pinned = order.filter((name) => known[name]?.available).slice(0, 2)
  function save(next: Subscription[]) {
    setOrder(next)
    try {
      localStorage.setItem(orderKey, JSON.stringify(next))
      setTemporary(false)
    } catch {
      setTemporary(true)
    }
  }
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== orderKey && event.key !== null) return
      setOrder(savedOrder())
      setTemporary(false)
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const amounts = subscriptions.flatMap((name) => limitsOf(known[name])?.map((q) => q.remaining) ?? [])
  const left = amounts.length ? Math.min(...amounts) : undefined
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (open) popup.current?.focus({ preventScroll: true })
  }, [open])
  useEffect(() => {
    if (!open) return
    function outside(e: Event) {
      const node = e.target as Node
      if (!trigger.current?.contains(node) && !popup.current?.contains(node)) show(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      show(false)
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  return (
    <>
      <button
        type="button"
        ref={trigger}
        title="AI limits"
        aria-label="AI limits"
        aria-description={
          left === undefined ? undefined : formatAmount(left) + '% left on the tightest limit'
        }
        className="usage-trigger"
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        {!pinned.length && <UsageDial left={left} />}
        <span>Limits</span>
        {pinned.map((name) => {
          const limits = limitsOf(known[name])
          const remaining = limits?.length ? Math.min(...limits.map((q) => q.remaining)) : undefined
          const value = remaining === undefined ? '—' : formatAmount(remaining) + '%'
          return (
            <span
              className="usage-pinned"
              key={name}
              data-provider={name}
              data-low={(remaining !== undefined && remaining <= 15) || undefined}
              title={name + ' · ' + (remaining === undefined ? 'Limits unavailable' : value + ' left')}
            >
              <Mark name={name} />
              {value}
            </span>
          )
        })}
      </button>
      {open && (
        <div
          ref={popup}
          id={id}
          role="dialog"
          aria-label="AI limits"
          tabIndex={-1}
          className="usage-popover"
        >
          <Limits
            status={status}
            order={order}
            save={save}
            onSettings={() => {
              show(false)
              onSettings()
            }}
          />
          {temporary && (
            <div role="status" className="usage-hint">
              Order saved for this session only.
            </div>
          )}
        </div>
      )}
    </>
  )
}
