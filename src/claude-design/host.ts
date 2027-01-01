import { dcRuntime, type DCInput, type DCIssue, type DCOutput } from './runtime'

// Component code is untrusted. A still is drawn by a disposable worker inside
// a sandboxed frame with an opaque origin and no network. The frame stops a
// worker that never returns, so an endless loop can't reach the editor. Play
// needs a real page: Chromium gives a sandboxed frame its own process, and
// LiveBoard removes one that stops answering.
export const frameURL = 'dc-frame.html'
export const runtimeCode = dcRuntime.toString()
const limit = 2500
const maxResult = 6_500_000

export class Unavailable extends Error {}

type Waiting = { resolve: (value: DCOutput) => void; reject: (error: Error) => void; timer: number }
type Evaluator = { frame: HTMLIFrameElement; waiting: Map<number, Waiting>; close: () => void }
let evaluator: Promise<Evaluator> | undefined
let missing = false
let next = 0

export function issueList(value: unknown): DCIssue[] {
  if (!Array.isArray(value)) return []
  return value
    .slice(0, 20)
    .filter((i) => typeof i?.path === 'string' && typeof i?.message === 'string')
    .map((i) => ({ path: i.path.slice(0, 300), message: i.message.slice(0, 300) }))
}

export function sandboxFrame() {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.referrerPolicy = 'no-referrer'
  frame.src = frameURL
  return frame
}

function open(attempt = 0): Promise<Evaluator> {
  return new Promise((resolve, reject) => {
    const frame = sandboxFrame()
    frame.title = 'Design renderer'
    frame.tabIndex = -1
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none'
    const waiting = new Map<number, Waiting>()
    const close = () => {
      window.removeEventListener('message', listen)
      frame.remove()
      for (const item of waiting.values()) {
        clearTimeout(item.timer)
        item.reject(Error('The design renderer stopped. Try again.'))
      }
      waiting.clear()
      evaluator = undefined
    }
    let ready = false
    const absent = () => {
      if (ready) return
      close()
      // It may have landed in the process of an artboard that was just
      // stopped. That process ends soon, so try again before giving up.
      if (!loaded && attempt < 3) {
        resolve((evaluator = open(attempt + 1)))
        return
      }
      missing = true
      reject(new Unavailable('The design renderer is unavailable.'))
    }
    let loaded = false
    let grace = window.setTimeout(absent, 3000)
    frame.onload = () => {
      loaded = true
      clearTimeout(grace)
      grace = window.setTimeout(absent, 1500)
    }
    function listen(e: MessageEvent) {
      if (e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return
      if (e.data.type === 'ready' && !ready) {
        ready = true
        clearTimeout(grace)
        frame.contentWindow!.postMessage({ type: 'code', text: runtimeCode }, '*')
        resolve({ frame, waiting, close })
      }
      if (e.data.type !== 'result') return
      const item = waiting.get(e.data.id)
      if (!item) return
      waiting.delete(e.data.id)
      clearTimeout(item.timer)
      const { ok, error } = e.data
      if (typeof ok?.html === 'string' && ok.html.length <= maxResult)
        item.resolve({ html: ok.html, issues: issueList(ok.issues) })
      else
        item.reject(
          Error(
            error === 'timeout'
              ? 'The script never finishes. Check it for an endless loop.'
              : typeof error === 'string'
                ? error.slice(0, 300)
                : 'The artboard could not be drawn.',
          ),
        )
    }
    window.addEventListener('message', listen)
    document.body.append(frame)
  })
}

/** Sandboxed frames share one process. Dropping them all lets the browser end
 *  a process that a live artboard left spinning. The next still opens another. */
export function releaseRenderer() {
  void evaluator?.then((host) => host.close())
}

let active = 0
const queue: (() => void)[] = []
export async function evaluate(input: DCInput): Promise<DCOutput> {
  if (missing) throw new Unavailable('The design renderer is unavailable.')
  if (active >= 4) await new Promise<void>((resolve) => queue.push(resolve))
  active++
  try {
    const host = await (evaluator ??= open())
    return await new Promise<DCOutput>((resolve, reject) => {
      const id = ++next
      // The frame enforces the limit. This one covers a frame that died.
      const timer = window.setTimeout(() => host.close(), limit + 5000)
      host.waiting.set(id, { resolve, reject, timer })
      host.frame.contentWindow!.postMessage({ type: 'evaluate', id, input, limit }, '*')
    })
  } finally {
    active--
    queue.shift()?.()
  }
}
