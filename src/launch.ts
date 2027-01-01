import './shore.css'

// The painting lives in the initial document so it can appear before the
// renderer bundle runs. Never delay mounting the workspace behind it.
export function revealStudio() {
  const launch = document.getElementById('launch')
  if (!launch) return
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
  if (navigation?.type === 'reload' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    launch.remove()
    return
  }

  launch.style.pointerEvents = 'none'
  const fade = launch.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 155,
    easing: 'ease-out',
  })
  const finish = () => {
    window.removeEventListener('keydown', finish, true)
    launch.remove()
  }
  window.addEventListener('keydown', finish, true)
  fade.onfinish = fade.oncancel = finish
}
