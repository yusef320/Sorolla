import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Minimize, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react'
import { Btn } from './ui'
import './cinema.css'

function clock(t: number) {
  const seconds = Math.max(0, Math.floor(t))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

type Props = {
  player: HTMLVideoElement
  name: string
  volume: number
  setVolume: (volume: number) => void
  close: () => void
}

// Keep the decoder, caption canvas and mix on the same clock when expanding.
export function CinemaControls({ player, name, volume, setVolume, close }: Props) {
  const controls = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(!player.paused)
  const [time, setTime] = useState(player.currentTime)
  const [error, warn] = useState('')
  const previous = useRef(1)
  function mute() {
    if (volume) previous.current = volume
    setVolume(volume ? 0 : previous.current)
  }
  function toggle() {
    if (!player.paused) return player.pause()
    if (player.ended) player.currentTime = 0
    warn('')
    void player.play().catch((err) => {
      if (err.name !== 'AbortError') warn('Playback unavailable. Try pressing Play.')
    })
  }
  function seek(t: number) {
    player.currentTime = Math.max(0, Math.min(t, player.duration))
    setTime(player.currentTime)
  }
  useLayoutEffect(() => {
    const bar = controls.current!
    const screen = bar.parentElement!
    const before = document.activeElement
    let disposed = false
    const siblings: HTMLElement[] = []
    for (let node = screen; node.parentElement; node = node.parentElement) {
      for (const other of node.parentElement.children)
        if (other !== node && other instanceof HTMLElement && !other.inert) {
          siblings.push(other)
          other.inert = true
        }
      if (node.parentElement === document.body) break
    }
    function changed() {
      if (document.fullscreenElement !== screen) close()
    }
    function block(e: Event) {
      e.stopImmediatePropagation()
    }
    document.addEventListener('fullscreenchange', changed)
    window.addEventListener('action', block, true)
    bar.focus({ preventScroll: true })
    // A clip opened from chat may finish decoding after the click's native
    // activation expires. The popover top layer still fills the app window.
    void screen.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
      if (disposed || !screen.isConnected) return
      screen.popover = 'manual'
      screen.showPopover()
      bar.focus({ preventScroll: true })
    })
    if (player.paused) toggle()
    return () => {
      disposed = true
      player.pause()
      document.removeEventListener('fullscreenchange', changed)
      window.removeEventListener('action', block, true)
      if (document.fullscreenElement === screen) void document.exitFullscreen().catch(() => {})
      if (screen.matches(':popover-open')) screen.hidePopover()
      screen.removeAttribute('popover')
      for (const node of siblings) node.inert = false
      requestAnimationFrame(() => {
        if (before instanceof HTMLElement && before !== document.body && before.isConnected)
          before.focus({ preventScroll: true })
        else
          screen
            .closest('.mq-result')
            ?.querySelector<HTMLElement>('[title="Preview video full screen"]')
            ?.focus()
      })
    }
  }, [player])
  useEffect(() => {
    const bar = controls.current!
    const screen = bar.parentElement!
    let timer: ReturnType<typeof setTimeout>
    const reveal = () => {
      clearTimeout(timer)
      screen.removeAttribute('data-idle')
      if (!player.paused)
        timer = setTimeout(() => {
          if (!bar.matches(':hover') && !bar.querySelector(':focus-visible'))
            screen.setAttribute('data-idle', '')
        }, 2400)
    }
    const sync = () => {
      setPlaying(!player.paused)
      reveal()
    }
    const tick = () => setTime(player.currentTime)
    const keys = (e: KeyboardEvent) => {
      reveal()
      if (e.metaKey || e.ctrlKey || e.altKey) return
      e.stopPropagation()
      const key = e.key.toLowerCase()
      if (key === 'escape' || key === 'f') close()
      else if (key === ' ' || key === 'k') {
        if (!e.repeat) toggle()
      } else if (key === 'm') mute()
      else if (key === 'home') seek(0)
      else if (key === 'end') seek(player.duration)
      else if (key === 'arrowleft' || key === 'arrowright') {
        if (e.target instanceof HTMLInputElement && e.target.name === 'volume') return
        seek(player.currentTime + (key === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 5))
      } else if (key === 'arrowup' || key === 'arrowdown')
        setVolume(Math.max(0, Math.min(1, volume + (key === 'arrowup' ? 0.05 : -0.05))))
      else if (key === 'tab') {
        const nodes = bar.querySelectorAll<HTMLElement>('button,input')
        if (e.shiftKey && (document.activeElement === nodes[0] || document.activeElement === bar))
          nodes[nodes.length - 1].focus()
        else if (!e.shiftKey && document.activeElement === nodes[nodes.length - 1]) nodes[0].focus()
        else return
      } else return
      e.preventDefault()
    }
    const click = (e: MouseEvent) => {
      if (bar.contains(e.target as Node)) return
      e.stopPropagation()
      toggle()
    }
    window.addEventListener('keydown', keys, true)
    screen.addEventListener('click', click, true)
    screen.addEventListener('pointermove', reveal)
    player.addEventListener('play', sync)
    player.addEventListener('pause', sync)
    player.addEventListener('timeupdate', tick)
    sync()
    return () => {
      clearTimeout(timer)
      screen.removeAttribute('data-idle')
      window.removeEventListener('keydown', keys, true)
      screen.removeEventListener('click', click, true)
      screen.removeEventListener('pointermove', reveal)
      player.removeEventListener('play', sync)
      player.removeEventListener('pause', sync)
      player.removeEventListener('timeupdate', tick)
    }
  }, [player, volume])
  return (
    <div
      className="cinema-controls"
      role="dialog"
      aria-modal="true"
      aria-label="Full screen video"
      tabIndex={-1}
      ref={controls}
    >
      <div className="cinema-title">
        <strong>{name}</strong>
        <Btn title="Exit video full screen" aria-keyshortcuts="Escape" onClick={close}>
          <Minimize />
        </Btn>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="cinema-bar">
        <Btn title={playing ? 'Pause' : 'Play'} onClick={toggle} aria-keyshortcuts="Space">
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </Btn>
        <Btn title="Back 5 seconds" onClick={() => seek(player.currentTime - 5)}>
          <RotateCcw />
        </Btn>
        <Btn title="Forward 5 seconds" onClick={() => seek(player.currentTime + 5)}>
          <RotateCw />
        </Btn>
        <time>
          {clock(time)} / {clock(player.duration)}
        </time>
        <input
          aria-label="Video position"
          type="range"
          min={0}
          step="any"
          max={player.duration}
          value={time}
          aria-valuetext={clock(time)}
          onChange={(e) => seek(Number(e.target.value))}
        />
        <Btn title={volume ? 'Mute preview' : 'Unmute preview'} onClick={mute} aria-keyshortcuts="M">
          {volume ? <Volume2 /> : <VolumeX />}
        </Btn>
        <input
          name="volume"
          aria-label="Preview volume"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          aria-valuetext={Math.round(volume * 100) + '%'}
          onChange={(e) => setVolume(Number(e.target.value))}
        />
      </div>
    </div>
  )
}
