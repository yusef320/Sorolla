import type { Board, Design } from './model'
import { deviceMetrics, devicesAllowed } from './device-metrics'

// A srcdoc navigation can briefly leave the previous document accessible.
// A measurement is only useful for the exact source the provider receives.
const loaded = new WeakMap<Document, Pick<Board, 'id' | 'html'>>()
export function registerViewport(doc: Document, b: Board) {
  loaded.set(doc, { id: b.id, html: b.html })
}

export function canCompare(design: Design) {
  return devicesAllowed(design.kind)
}

const round = (n: number) => Math.round(n * 10) / 10

function measureScreen(doc: Document, b: Board, device: Board['device'], limit: number) {
  const view = doc.defaultView!
  const w = view.innerWidth,
    h = view.innerHeight
  const root = doc.scrollingElement ?? doc.documentElement
  const hardware = deviceMetrics({ w, h, device })
  const overlapsCamera = (r: DOMRect) => {
    if (!hardware?.cutoutW) return false
    const { cutoutW, cutoutH, cutoutInset } = hardware
    if (hardware.landscape && hardware.device !== 'macbook') {
      return (
        r.left < cutoutInset + cutoutH &&
        r.right > cutoutInset &&
        r.bottom > (h - cutoutW) / 2 &&
        r.top < (h + cutoutW) / 2
      )
    }
    return (
      r.top < cutoutInset + cutoutH &&
      r.bottom > cutoutInset &&
      r.right > (w - cutoutW) / 2 &&
      r.left < (w + cutoutW) / 2
    )
  }
  const hidden: string[] = []
  const layers = []
  const candidates = doc.body.querySelectorAll<HTMLElement>('[data-s]')
  const max = Math.min(candidates.length, 500)
  // Geometry only. Avoid copying anything typed into a live form or
  // serializing runtime markup (which also contains expanded asset data).
  for (let i = 0; i < max; i++) {
    const el = candidates[i]
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue
    const id = el.getAttribute('data-s')!
    const r = el.getBoundingClientRect()
    const style = view.getComputedStyle(el)
    if (!r.width || !r.height || style.visibility === 'hidden' || style.opacity === '0') {
      if (hidden.length < 20) hidden.push(id)
      continue
    }
    const visible = r.bottom > 0 && r.top < h && r.right > 0 && r.left < w
    // Measure tap targets and the actual line boxes. A full-width heading
    // may have all of its text to the left of the camera.
    let underCamera = visible && el.matches('button,a,input,select,textarea,[data-go]') && overlapsCamera(r)
    const excess = el.clientWidth ? el.scrollWidth - el.clientWidth : 0
    const text = el.matches('h1,h2,h3,h4,p,button,a,label,li,span,summary')
    const lines = new Set<number>()
    if (text && visible && el.childElementCount < 15) {
      const range = doc.createRange()
      for (const node of Array.from(el.childNodes).slice(0, 20)) {
        if (node.nodeType !== 3 || !node.textContent?.trim()) continue
        range.selectNodeContents(node)
        for (const rect of range.getClientRects()) {
          if (!rect.width) continue
          lines.add(Math.round(rect.top))
          if (overlapsCamera(rect)) underCamera = true
        }
      }
    }
    const layer = {
      id,
      box: [round(r.left), round(r.top), round(r.width), round(r.height)],
      fontPx: text ? round(parseFloat(style.fontSize)) : undefined,
      lines: lines.size || undefined,
      overflowX: excess > 1 ? excess : undefined,
      underCamera: underCamera || undefined,
      open: el.tagName === 'DETAILS' ? el.hasAttribute('open') : undefined,
    }
    layers.push({
      layer,
      rank:
        (visible ? 0 : 4) +
        (underCamera || excess > 1 || r.right > w + 1 || r.left < -1 ? 0 : text ? 1 : 2),
    })
  }
  return {
    frame: b.id,
    w,
    h,
    device: hardware,
    scroll: [round(view.scrollX), round(view.scrollY)],
    contentSize: [root.scrollWidth, root.scrollHeight],
    hidden: hidden.length ? hidden : undefined,
    layers: layers
      .sort((a, b) => a.rank - b.rank)
      .slice(0, limit)
      .map((entry) => entry.layer),
    partial: layers.length > limit || candidates.length > max || undefined,
  }
}

export function renderedViews(design: Design) {
  if (typeof document === 'undefined' || !canCompare(design)) return
  const comparing = !!document.querySelector('main.compare-screens')
  const sources = document.querySelectorAll<HTMLElement>(
    comparing ? 'main.compare-screens [data-comparison]' : 'main .canvas .board[data-frame]',
  )
  const views = []
  const stage = document.querySelector('main .canvas')?.getBoundingClientRect()
  for (const host of sources) {
    const id = host.dataset.comparison ?? host.dataset.frame
    const b = design.frames.find((f) => f.id === id)
    const frame = host.querySelector<HTMLIFrameElement>('iframe')
    const doc = frame?.contentDocument
    if (!b || !frame || !doc?.body || !doc.defaultView) continue
    const registered = loaded.get(doc)
    if (registered?.id !== b.id || registered.html !== b.html) continue
    // Size changes do not reload srcdoc. Never report stale frame geometry
    // or the CSS scale used to fit a laptop into a small editor window.
    if (
      comparing &&
      (Number(host.dataset.width) !== doc.defaultView.innerWidth ||
        Number(host.dataset.height) !== doc.defaultView.innerHeight)
    )
      continue
    if (!comparing && stage) {
      const r = frame.getBoundingClientRect()
      if (r.right <= stage.left || r.left >= stage.right || r.bottom <= stage.top || r.top >= stage.bottom)
        continue
    }
    const device = comparing ? (host.dataset.device as Board['device']) : b.device
    views.push(measureScreen(doc, b, device, comparing ? 60 : 34))
    if (views.length === 5) break
  }
  if (comparing && views.length !== sources.length)
    throw Error('The screens are still updating. Send again when they finish loading.')
  if (views.length) return { comparing, views }
}
