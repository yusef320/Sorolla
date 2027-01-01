import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Btn } from './ui'

export type MenuItem =
  { label: string; Icon: LucideIcon; run: () => void; disabled?: boolean; danger?: boolean } | '-'
export type MenuRequest = {
  key: string
  label: string
  items: MenuItem[]
  /** Open below a button, or at the pointer for a context menu. */
  at: DOMRect
}

// In the top layer, so the scrolling list and rounded panel edge never clip it.
export function RowMenu({ label, items, at, close }: MenuRequest & { close: (refocus: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(close)
  latest.current = close
  useLayoutEffect(() => {
    const menu = ref.current!
    menu.showPopover()
    const { width, height } = menu.getBoundingClientRect()
    const below = at.bottom + 4
    const top = below + height > innerHeight - 8 ? Math.max(8, at.top - height - 4) : below
    menu.style.top = top + 'px'
    menu.style.left = Math.max(8, Math.min(at.left, innerWidth - width - 8)) + 'px'
    menu.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true })
    const outside = (e: Event) => {
      if (!menu.contains(e.target as Node)) latest.current(false)
    }
    const dismiss = () => latest.current(false)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('wheel', outside, { capture: true, passive: true })
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('wheel', outside, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
    }
  }, [at])
  function keys(e: KeyboardEvent) {
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      return close(true)
    }
    const buttons = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:enabled')]
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    let next: number | undefined
    if (e.key === 'ArrowDown') next = index + 1
    else if (e.key === 'ArrowUp') next = index < 0 ? -1 : index - 1
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = -1
    if (next === undefined || !buttons.length) return
    e.preventDefault()
    buttons.at(next % buttons.length)?.focus()
  }
  return (
    <div
      ref={ref}
      popover="manual"
      role="menu"
      aria-label={label}
      className="popover sb-menu"
      onKeyDown={keys}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) =>
        item === '-' ? (
          <hr key={i} role="separator" />
        ) : (
          <Btn
            key={item.label}
            title={item.label}
            role="menuitem"
            tabIndex={-1}
            disabled={item.disabled}
            className={item.danger ? 'danger' : undefined}
            onClick={() => {
              close(true)
              item.run()
            }}
          >
            <item.Icon aria-hidden="true" />
            {item.label}
          </Btn>
        ),
      )}
    </div>
  )
}
