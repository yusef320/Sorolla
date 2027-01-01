import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Btn } from './ui'

export function LibraryPage({
  label,
  title,
  close,
  actions,
  children,
  scroll,
}: {
  label: string
  title: ReactNode
  close: () => void
  actions?: ReactNode
  children: ReactNode
  scroll?: RefObject<number>
}) {
  const panel = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = panel.current
    if (!node) return
    const previous = document.activeElement
    node.focus({ preventScroll: true })
    if (scroll) node.scrollTop = scroll.current
    return () => {
      if (scroll) scroll.current = node.scrollTop
      if (previous instanceof HTMLElement && previous.isConnected && node.contains(document.activeElement))
        previous.focus({ preventScroll: true })
    }
  }, [scroll])
  const host = document.getElementById('system-host')
  const page = (
    <section ref={panel} tabIndex={-1} role="dialog" className="sl-space" aria-label={label}>
      <div className="sl-drag">
        <Btn title="Close" onClick={close}>
          <X />
        </Btn>
      </div>
      <div className="sl-inner">
        <header>
          {title}
          {actions}
        </header>
        {children}
      </div>
    </section>
  )
  return host ? createPortal(page, host) : page
}
