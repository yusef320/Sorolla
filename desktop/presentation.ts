import type { BrowserWindow } from 'electron'

// On macOS an HTML fullscreen request can succeed even when the transition
// into a new Space failed. In that case use the current Space and only undo
// the fullscreen state we applied, never a user's existing window state.
export function bindPresentation(window: BrowserWindow) {
  if (process.platform !== 'darwin') return
  let pending: ReturnType<typeof setTimeout> | undefined
  let owned = false
  window.on('enter-html-full-screen', () => {
    clearTimeout(pending)
    pending = setTimeout(() => {
      if (
        window.isDestroyed() ||
        !window.isVisible() ||
        window.isFullScreen() ||
        window.isSimpleFullScreen()
      )
        return
      window.setSimpleFullScreen(true)
      owned = window.isSimpleFullScreen()
    }, 650)
  })
  window.on('leave-html-full-screen', () => {
    clearTimeout(pending)
    // Let Electron finish its own fullscreen callback before changing Cocoa state.
    if (owned)
      pending = setTimeout(() => {
        if (!window.isDestroyed() && window.isSimpleFullScreen()) window.setSimpleFullScreen(false)
        owned = false
      }, 0)
  })
  window.on('closed', () => clearTimeout(pending))
}
