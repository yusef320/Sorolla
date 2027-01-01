import { useState, useEffect, useRef, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { X, Smartphone, Laptop, Tablet, Frame, ChevronDown, Shapes } from 'lucide-react'
import type { Kind, DeviceKind } from './model'
import { icons } from './studio-icons'
export { icons }
/** The format of a design, or the neutral mark while the model still has to choose one. */
export const kindIcon = (kind: Kind | 'auto') => (kind === 'auto' ? Shapes : icons[kind])
export function Btn({
  title,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { title: string }) {
  return (
    <button type="button" aria-label={title} title={title} {...rest}>
      {children}
    </button>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
  actions,
  label,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  actions?: ReactNode
  label?: string
}) {
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section role="dialog" aria-label={label || title} className={'modal ' + (wide ? 'wide' : '')}>
        <header>
          <h2>{title}</h2>
          {actions}
          <Btn title="Close" onClick={close}>
            <X />
          </Btn>
        </header>
        {children}
      </section>
    </div>
  )
}
export function Field({
  value,
  onChange,
  label,
  type = 'text',
  className = '',
}: {
  value: string | number
  onChange: (v: string) => void
  label: string
  type?: string
  className?: string
}) {
  return (
    <input
      className={className}
      type={type}
      aria-label={label}
      title={label}
      key={value}
      defaultValue={value}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = String(value)
          e.currentTarget.blur()
          e.stopPropagation()
        }
      }}
      onBlur={(e) => {
        if (e.target.value.trim() && e.target.value !== String(value)) onChange(e.target.value)
      }}
    />
  )
}
export function Menu({
  title,
  description,
  trigger,
  children,
  align = '',
  up = false,
}: {
  title: string
  description?: string
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  align?: string
  up?: boolean
}) {
  const [open, toggle] = useState(false),
    ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const out = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        toggle(false)
      }
    }
    if (open) {
      document.addEventListener('pointerdown', out, true)
      document.addEventListener('keydown', esc)
    }
    return () => {
      document.removeEventListener('pointerdown', out, true)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <div className="menu" ref={ref}>
      <Btn title={title} aria-description={description} aria-expanded={open} onClick={() => toggle(!open)}>
        {trigger}
      </Btn>
      {open && (
        <div className={'popover ' + align + (up ? ' up' : '')}>{children(() => toggle(false))}</div>
      )}
    </div>
  )
}
export type DeviceFrame = DeviceKind
export function isMobile(kind?: Kind) {
  return kind === 'prototype' || kind === 'mockup'
}
export function DevicePicker({
  value,
  change,
}: {
  value: DeviceFrame
  change: (device: DeviceFrame) => void
}) {
  const Icon =
    value === 'macbook' ? Laptop : value === 'ipad' ? Tablet : value === 'none' ? Frame : Smartphone
  return (
    <label className="nd-picker-row">
      <Icon aria-hidden="true" />
      Device frame
      <select
        value={value}
        aria-label="Device frame"
        onChange={(e) => change(e.target.value as DeviceFrame)}
      >
        <option value="none">No frame</option>
        <option value="iphone">iPhone · Dynamic Island</option>
        <option value="notch">iPhone · Notch</option>
        <option value="ipad">iPad</option>
        <option value="macbook">MacBook</option>
      </select>
    </label>
  )
}
export const Down = () => <ChevronDown size={12} />
