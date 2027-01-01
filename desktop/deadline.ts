// Long designs can stream for many minutes. Give up on silence, not on length.
const idle = 5 * 60_000
const total = 30 * 60_000

export function deadline(abort: AbortSignal, name: string, limits = { idle, total }) {
  const ctl = new AbortController()
  const expire = (text: string) => () => ctl.abort(new DOMException(text, 'TimeoutError'))
  const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000))
  const quiet = expire(
    name +
      ' sent nothing for ' +
      minutes(limits.idle) +
      ' minutes. Check your connection and try again, or ask for a smaller change.',
  )
  let silence = setTimeout(quiet, limits.idle)
  const whole = setTimeout(
    expire(name + ' took over ' + minutes(limits.total) + ' minutes. Ask for a smaller change.'),
    limits.total,
  )
  return {
    signal: AbortSignal.any([abort, ctl.signal]),
    touch() {
      clearTimeout(silence)
      if (!ctl.signal.aborted) silence = setTimeout(quiet, limits.idle)
    },
    done() {
      clearTimeout(silence)
      clearTimeout(whole)
    },
  }
}
