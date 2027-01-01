import type { PointerEvent as Pointer } from 'react'

type DragAction = (x: number, y: number, free: boolean, constrain: boolean) => void
export function drag(e: Pointer, move: DragAction, end: DragAction, cancel?: () => void) {
  const { clientX, clientY } = e
  let dx = 0,
    dy = 0
  function onMove(ev: PointerEvent) {
    if (ev.pointerId !== e.pointerId) return
    dx = ev.clientX - clientX
    dy = ev.clientY - clientY
    move(dx, dy, ev.metaKey, ev.shiftKey)
  }
  function key(ev: KeyboardEvent) {
    if (ev.key === 'Meta' || ev.key === 'Shift') move(dx, dy, ev.metaKey, ev.shiftKey)
    if (ev.key === 'Escape') {
      ev.stopImmediatePropagation()
      stop()
    }
  }
  function stop(ev?: PointerEvent | FocusEvent) {
    if (ev && 'pointerId' in ev && ev.pointerId !== e.pointerId) return
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('keyup', key, true)
    window.removeEventListener('blur', stop)
    if (cancel && ev?.type !== 'pointerup') cancel()
    else if (ev && 'pointerId' in ev)
      end(ev.clientX - clientX, ev.clientY - clientY, ev.metaKey, ev.shiftKey)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
  if (cancel) {
    window.addEventListener('keydown', key, true)
    window.addEventListener('keyup', key, true)
    window.addEventListener('blur', stop)
  }
}
