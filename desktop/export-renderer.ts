// These functions execute in a dedicated sandboxed export window. Keep them
// self-contained. The host passes design markup as a serialized string value.
type ExportHost = Window & { encoder?: VideoEncoder; chunks?: Encoded[]; failure?: string }
type Encoded = { type: 'key' | 'delta'; timestamp: number; data: Uint8Array }

export async function showFrame(html: string, w: number, h: number, snapshot: boolean, still = false) {
  const frame = document.querySelector('iframe')!
  frame.width = String(w)
  frame.height = String(h)
  document.querySelector('style')!.textContent =
    `@page{size:${w}px ${h}px;margin:0}body{margin:0;overflow:hidden}iframe{display:block;border:0}`
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Frame timed out')), 15000)
    frame.onload = () => {
      clearTimeout(timer)
      resolve()
    }
    frame.srcdoc = html
  })
  const doc = frame.contentDocument!
  if (still) doc.documentElement.setAttribute('data-s-editing', '')
  const style = doc.createElement('style')
  style.textContent = 'html{scrollbar-width:none;print-color-adjust:exact;-webkit-print-color-adjust:exact}'
  if (snapshot) style.textContent += 'video::-webkit-media-controls{display:none!important}'
  doc.head.append(style)
  // Capture a decoded first frame without playback chrome for visual exports.
  // Linked HTML bundles keep the native controls and metadata-only preload.
  const stills = snapshot
    ? Array.from(doc.querySelectorAll('video'), async (video) => {
        video.controls = false
        if (video.readyState >= 2 || video.error) return
        await new Promise<void>((resolve) => {
          const finish = () => {
            clearTimeout(timer)
            video.removeEventListener('loadeddata', finish)
            video.removeEventListener('error', finish)
            resolve()
          }
          const timer = setTimeout(finish, 5000)
          video.addEventListener('loadeddata', finish)
          video.addEventListener('error', finish)
          video.preload = 'auto'
        })
      })
    : []
  await Promise.all([
    doc.fonts.ready,
    ...Array.from(doc.images, (img) => img.decode().catch(() => {})),
    ...stills,
  ])
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
}

export async function seek(time: number) {
  const doc = document.querySelector('iframe')!.contentDocument!
  for (const animation of doc.getAnimations()) {
    animation.pause()
    animation.currentTime = time
  }
  await Promise.all(
    Array.from(doc.querySelectorAll('video'), async (video) => {
      if (!video.duration || video.error || video.readyState < 2) return
      // seek(time) receives milliseconds; HTMLMediaElement.currentTime is in seconds.
      const position = Math.min(time / 1000, Math.max(0, video.duration - 0.001))
      if (position === video.currentTime) return
      await new Promise<void>((resolve, reject) => {
        const finish = () => {
          clearTimeout(timer)
          video.removeEventListener('seeked', finish)
          video.removeEventListener('error', finish)
          resolve()
        }
        const timer = setTimeout(
          () => reject(Error('Could not seek an embedded clip. Try a shorter video.')),
          5000,
        )
        video.addEventListener('seeked', finish)
        video.addEventListener('error', finish)
        video.currentTime = position
      })
    }),
  )
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
}

// Rewriting prototype links only needs an inert DOM. Do not navigate an
// iframe, decode embedded media or wait for layout and paint for every page.
export function linkScreens(count: number, html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const style = doc.createElement('style')
  style.textContent = 'html{scrollbar-width:none;print-color-adjust:exact;-webkit-print-color-adjust:exact}'
  doc.head.append(style)
  for (const el of doc.querySelectorAll<HTMLElement>('[data-go]')) {
    const n = Number(el.getAttribute('data-go'))
    if (!Number.isInteger(n) || n < 1 || n > count) continue
    const hash = el.getAttribute('data-go-hash')
    const href =
      (n === 1 ? 'index.html' : `screen-${n}.html`) + (hash ? '#' + encodeURIComponent(hash) : '')
    if (el.tagName === 'A') {
      el.setAttribute('href', href)
      continue
    }
    const link = doc.createElement('a')
    link.setAttribute('href', href)
    link.style.cssText = 'display:contents;color:inherit;text-decoration:none'
    el.replaceWith(link)
    link.append(el)
  }
  return '<!doctype html>' + doc.documentElement.outerHTML
}

// Prefer raster fidelity for complex runs. For simple text, get the actual
// line breaks from Chromium so PowerPoint doesn't have to reflow the slide.
export function extractLines() {
  const doc = document.querySelector('iframe')!.contentDocument!
  const lines: {
    text: string
    x: number
    y: number
    w: number
    h: number
    fontFace: string
    size: number
    bold: boolean
    italic: boolean
    spacing: number
    color: string
  }[] = []
  const range = doc.createRange()
  const hidden: HTMLElement[] = []
  const width = doc.documentElement.clientWidth
  const height = doc.documentElement.clientHeight
  const simple = new Set<HTMLElement>()
  let budget = 25000
  for (const el of doc.querySelectorAll<HTMLElement>('body,body *')) {
    if (
      el.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
      [...el.children].some((child) => child.tagName !== 'BR') ||
      !el.textContent?.trim()
    )
      continue
    const cs = getComputedStyle(el)
    const rgb = cs.color.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
    if (
      !rgb ||
      cs.visibility !== 'visible' ||
      cs.display === 'none' ||
      cs.textTransform !== 'none' ||
      cs.writingMode !== 'horizontal-tb' ||
      cs.direction !== 'ltr' ||
      cs.webkitTextFillColor !== cs.color ||
      cs.textShadow !== 'none'
    )
      continue
    let complex = false
    for (let parent: HTMLElement | null = el; parent; parent = parent.parentElement) {
      if (simple.has(parent)) break
      const s = parent === el ? cs : getComputedStyle(parent)
      if (
        s.opacity !== '1' ||
        s.transform !== 'none' ||
        s.rotate !== 'none' ||
        s.scale !== 'none' ||
        s.filter !== 'none' ||
        s.clipPath !== 'none'
      ) {
        complex = true
        break
      }
    }
    if (complex) continue
    for (let parent: HTMLElement | null = el; parent && !simple.has(parent); parent = parent.parentElement)
      simple.add(parent)
    const font = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim()
    const props = {
      fontFace:
        /^[\w .-]{1,60}$/.test(font) && !['sans-serif', 'system-ui'].includes(font) ? font : 'Arial',
      size: parseFloat(cs.fontSize),
      bold: Number(cs.fontWeight) >= 600,
      italic: cs.fontStyle === 'italic',
      spacing: parseFloat(cs.letterSpacing) || 0,
      color: rgb
        .slice(1)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join(''),
    }
    const start = lines.length
    for (const node of el.childNodes) {
      if (node.nodeType !== 3) continue
      const value = node.textContent!
      let prev: (typeof lines)[number] | undefined
      for (const word of value.matchAll(/\S+/g)) {
        if (--budget < 0) {
          complex = true
          break
        }
        range.setStart(node, word.index!)
        range.setEnd(node, word.index! + word[0].length)
        const rects = range.getClientRects()
        const r = rects[0]
        if (
          rects.length !== 1 ||
          r.width <= 0 ||
          r.height <= 0 ||
          r.left < 0 ||
          r.top < 0 ||
          r.bottom > height + 0.1 ||
          r.right > width + 0.1
        ) {
          complex = true
          break
        }
        if (prev && prev.y === r.y && r.x >= prev.x) {
          prev.w = r.right - prev.x
          prev.text += ' ' + word[0]
        } else {
          prev = { ...props, x: r.x, y: r.y, w: r.width, h: r.height, text: word[0] }
          lines.push(prev)
        }
      }
      if (complex) break
    }
    if (complex) lines.length = start
    else if (lines.length > start) hidden.push(el)
    if (budget <= 0) break
  }
  // Finish geometry reads before invalidating style for the raster pass.
  for (const el of hidden) el.style.setProperty('-webkit-text-fill-color', 'transparent', 'important')
  return lines
}

export function startEncoder(width: number, height: number, fps: number) {
  const host = window as ExportHost
  host.chunks = []
  host.encoder = new VideoEncoder({
    output(chunk) {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      host.chunks!.push({ type: chunk.type, timestamp: chunk.timestamp, data })
    },
    error(error) {
      host.failure = error.message
    },
  })
  host.encoder.configure({
    codec: 'vp8',
    width,
    height,
    framerate: fps,
    bitrate: Math.min(16e6, Math.max(1e6, width * height * 6)),
    latencyMode: 'realtime',
  })
}

export async function addSample(data: string, timestamp: number, keyFrame: boolean) {
  const host = window as ExportHost
  if (host.failure) throw Error(host.failure)
  const image = new Image()
  image.src = 'data:image/jpeg;base64,' + data
  await image.decode()
  const frame = new VideoFrame(image, { timestamp })
  try {
    host.encoder!.encode(frame, { keyFrame })
  } finally {
    frame.close()
  }
}
export async function finishEncoder() {
  const host = window as ExportHost
  if (host.failure) throw Error(host.failure)
  await host.encoder!.flush()
  host.encoder!.close()
  return host.chunks!
}
