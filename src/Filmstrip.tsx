import { memo, useEffect, useRef } from 'react'

// Use a separate, paused decoder so sampling never seeks the user's video.
// Only small previews survive loading. Resizing reuses these, even while
// dragging the chat divider or entering full screen.
export const Filmstrip = memo(function Filmstrip({ data }: { data: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const strip = ref.current
    const brush = strip?.getContext('2d')
    if (!strip || !brush) return
    brush.clearRect(0, 0, strip.width, strip.height)
    strip.dataset.count = '0'
    strip.dataset.state = 'loading'
    if (
      !/^data:video\/(mp4|webm);base64,/i.test(data.slice(0, 60)) ||
      data.length > 80 * 1024 * 1024 + 64
    ) {
      strip.dataset.state = 'unavailable'
      return
    }

    const decoder = document.createElement('video')
    decoder.muted = true
    decoder.playsInline = true
    decoder.preload = 'auto'
    const frames: HTMLCanvasElement[] = []
    let active = true
    let samples = 0
    let timeout: number
    const draw = () => {
      if (!frames.length || !strip.clientWidth || !strip.clientHeight) return
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      const width = Math.min(4096, Math.round(strip.clientWidth * ratio))
      const height = Math.min(240, Math.round(strip.clientHeight * ratio))
      if (strip.width !== width || strip.height !== height) {
        strip.width = width
        strip.height = height
      }
      const aspect = frames[0].width / frames[0].height
      const cells = Math.min(samples, Math.max(1, Math.round(width / (height * aspect))))
      brush.clearRect(0, 0, width, height)
      for (let i = 0; i < cells; i++) {
        // Pick the nearest sample to this cell's midpoint on the time ruler.
        const frame = frames[Math.floor(((i + 0.5) * samples) / cells)]
        if (!frame) break
        const left = Math.round((i * width) / cells)
        const w = Math.round(((i + 1) * width) / cells) - left
        const scale = Math.max(w / frame.width, height / frame.height)
        const sw = w / scale,
          sh = height / scale
        brush.drawImage(frame, (frame.width - sw) / 2, (frame.height - sh) / 2, sw, sh, left, 0, w, height)
      }
      strip.dataset.count = String(frames.length)
    }
    const observer = new ResizeObserver(draw)
    observer.observe(strip)

    const finish = () => {
      if (!active) return
      active = false
      clearTimeout(timeout)
      decoder.onloadeddata = decoder.onseeked = decoder.onerror = null
      decoder.removeAttribute('src')
      decoder.load()
      strip.dataset.state = frames.length && frames.length === samples ? 'ready' : 'unavailable'
    }
    const seek = () => {
      if (frames.length === samples) return finish()
      decoder.currentTime = ((frames.length + 0.5) / samples) * decoder.duration
    }
    decoder.onloadeddata = () => {
      if (!Number.isFinite(decoder.duration) || decoder.duration <= 0 || !decoder.videoHeight)
        return finish()
      // Bound the number of seeks and decoded thumbnails even for long movies.
      samples = Math.min(36, Math.max(8, Math.ceil(decoder.duration * 20)))
      seek()
    }
    decoder.onseeked = () => {
      if (!active || decoder.seeking || !samples) return
      const frame = document.createElement('canvas')
      const ratio = Math.min(1, 200 / decoder.videoWidth, 112 / decoder.videoHeight)
      frame.width = Math.max(1, Math.round(decoder.videoWidth * ratio))
      frame.height = Math.max(1, Math.round(decoder.videoHeight * ratio))
      const ctx = frame.getContext('2d')
      if (!ctx) return finish()
      ctx.drawImage(decoder, 0, 0, frame.width, frame.height)
      frames.push(frame)
      draw()
      seek()
    }
    decoder.onerror = finish
    timeout = window.setTimeout(finish, 20000)
    decoder.src = data
    return () => {
      observer.disconnect()
      finish()
    }
  }, [data])
  return <canvas className="mq-filmstrip" ref={ref} aria-hidden="true" />
})
