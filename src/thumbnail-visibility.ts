import { startTransition, useEffect, useRef, useState } from 'react'

type Listener = (visible: boolean) => void
const groups = new WeakMap<Element, { observer: IntersectionObserver; listeners: Map<Element, Listener> }>()

// Mount visible pages first, including after Home/End jumps. Limit the amount
// of HTML sanitized per paint and drop work scrolled past before it started.
const pending = new Map<Element, { show: Listener; nearby: boolean }>()
let scheduled = 0
function flush() {
  scheduled = 0
  let remaining = 2
  for (const nearby of [false, true]) {
    for (const [el, item] of pending) {
      if (!remaining) break
      if (item.nearby !== nearby) continue
      pending.delete(el)
      startTransition(() => item.show(true))
      remaining--
    }
  }
  if (pending.size) scheduled = requestAnimationFrame(flush)
}

function watch(el: Element, root: Element, show: Listener) {
  let group = groups.get(root)
  if (!group) {
    const listeners = new Map<Element, Listener>()
    const observer = new IntersectionObserver(
      (entries) => {
        const bounds = entries.some((e) => e.isIntersecting) ? root.getBoundingClientRect() : undefined
        for (const entry of entries) {
          const target = entry.target
          const update = listeners.get(target)
          if (!update) continue
          if (!entry.isIntersecting) {
            pending.delete(target)
            startTransition(() => update(false))
          } else {
            const box = entry.boundingClientRect
            pending.set(target, {
              show: update,
              nearby: bounds ? box.bottom < bounds.top || box.top > bounds.bottom : false,
            })
          }
        }
        if (pending.size && !scheduled) scheduled = requestAnimationFrame(flush)
      },
      {
        root,
        rootMargin: root.matches('.impl-patch') ? '680px' : root.matches('.sr-rows') ? '60px' : '180px',
      },
    )
    group = { observer, listeners }
    groups.set(root, group)
  }
  group.listeners.set(el, show)
  group.observer.observe(el)
  return () => {
    pending.delete(el)
    group.listeners.delete(el)
    group.observer.unobserve(el)
    if (!group.listeners.size) {
      group.observer.disconnect()
      groups.delete(root)
    }
  }
}

export function useThumbnail<T extends HTMLElement>() {
  const box = useRef<T>(null)
  const [visible, show] = useState(false)
  useEffect(() => {
    const el = box.current!
    const root = el.closest('.thumbs, .cp-feed, .sr-rows, .vh-items, .impl-frame-strip, .impl-patch')
    if (root) return watch(el, root, show)
    show(true)
  }, [])
  return { box, visible }
}
