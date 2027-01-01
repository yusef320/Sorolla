import { createContext, useLayoutEffect, useRef, type ReactNode, type HTMLAttributes } from 'react'
import { PanelLeftClose, SquarePen, SlidersHorizontal } from 'lucide-react'
import { usePreferences } from './preferences'
import { Resizer } from './Activity'
import { Btn } from './ui'

export const SystemWindow = createContext<{
  mounted: (active: boolean) => void
  chat: boolean
  show: (visible: boolean) => void
  side: boolean
  settings: boolean
  openModels: () => void
} | null>(null)

export function ChatFrame({
  label,
  chatOnly,
  close,
  settings,
  start,
  actions,
  extra,
  drop,
  before,
  children,
}: {
  label: string
  chatOnly?: boolean
  close: () => void
  settings: () => void
  start?: () => void
  actions?: ReactNode
  extra?: ReactNode
  drop?: HTMLAttributes<HTMLElement>
  before?: ReactNode
  children: ReactNode
}) {
  const prefs = usePreferences()
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const panel = ref.current!
    const box = panel.querySelector<HTMLElement>('.cp-box')!
    const sync = () => {
      const width = panel.offsetWidth + 'px'
      const room = Math.max(130, box.getBoundingClientRect().top - 58) + 'px'
      document.documentElement.style.setProperty('--chat-width', width)
      box.style.setProperty('--attach-room', room)
    }
    const observer = new ResizeObserver(sync)
    sync()
    observer.observe(panel)
    observer.observe(box)
    return () => {
      observer.disconnect()
      document.documentElement.style.setProperty('--chat-width', '0px')
    }
  }, [])
  return (
    <aside
      ref={ref}
      className="cp-chat"
      id="design-chat"
      aria-label={label}
      {...drop}
      style={{ width: prefs.chatWidth, '--message-size': prefs.chatFont + 'px' } as React.CSSProperties}
    >
      {!chatOnly && <Resizer />}
      {before}
      <header>
        {!chatOnly && (
          <Btn
            title="Close chat"
            className="chat-collapse"
            aria-controls="design-chat"
            aria-keyshortcuts="Meta+J"
            onClick={close}
          >
            <PanelLeftClose aria-hidden="true" strokeWidth={1.8} />
          </Btn>
        )}
        {actions ?? <div className="cp-header-space" />}
        {start && (
          <Btn title="New chat" onClick={start}>
            <SquarePen />
          </Btn>
        )}
        <Btn title="Provider settings" onClick={settings}>
          <SlidersHorizontal />
        </Btn>
        {extra}
      </header>
      {children}
    </aside>
  )
}

export function ChatFeed({
  children,
  feedRef,
  onFollow,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  feedRef: React.Ref<HTMLDivElement>
  onFollow?: (follow: boolean) => void
}) {
  return (
    <div
      {...props}
      className="cp-feed"
      ref={feedRef}
      onScroll={(e) => {
        const box = e.currentTarget
        const { scrollTop, scrollHeight, clientHeight } = box
        const fade = Math.min(16, Math.max(0, scrollTop)) + 'px'
        if (box.style.getPropertyValue('--feed-fade') !== fade) box.style.setProperty('--feed-fade', fade)
        onFollow?.(scrollHeight - scrollTop - clientHeight < 45)
      }}
    >
      {children}
    </div>
  )
}

export function ChatComposer({
  children,
  recording,
  setup,
  controls,
  className = '',
}: {
  children: ReactNode
  recording: boolean
  setup?: ReactNode
  controls: ReactNode
  className?: string
}) {
  return (
    <div className="cp-composer">
      {setup}
      <div className={['cp-box', className, recording && 'recording'].filter(Boolean).join(' ')}>
        {children}
        <div className="cp-actions" role="group" aria-label="Message controls" hidden={recording}>
          {controls}
        </div>
      </div>
    </div>
  )
}
