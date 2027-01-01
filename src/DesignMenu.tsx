import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Copy,
  FolderOpen,
  History,
  Images,
  ImagePlay,
  MonitorSmartphone,
  Pencil,
  Play,
  SquarePlus,
  Scaling,
  Trash2,
} from 'lucide-react'
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { current, useEditorDB } from './store'
import { designIcon, Swatches } from './studio-icons'
import { Btn, Menu, icons } from './ui'
import { formats } from './templates'
import { unitName } from './design-tools'
import { devicesAllowed } from './device-metrics'
import type { Board, Design } from './model'
import './design-menu.css'

type Props = {
  design: Design
  board: Board
  action: (type: string, frame?: string) => void
  removable: boolean
  layerSelected: boolean
  image: boolean
  overflow: (close: () => void) => ReactNode
}

export function DesignMenu(props: Props) {
  const { design } = props
  const Icon = design.kind === 'free' ? icons.free : designIcon(design)
  return (
    <Menu
      title="Design menu"
      align="design-popover"
      trigger={
        <>
          <Icon size={16} aria-hidden />
          <span>{formats[design.kind][0]}</span>
          <ChevronDown size={12} aria-hidden />
        </>
      }
    >
      {(close) => <DesignOptions {...props} key={design.id} close={close} />}
    </Menu>
  )
}

function DesignOptions({
  design,
  board,
  action,
  removable,
  layerSelected,
  image,
  overflow,
  close,
}: Props & { close: () => void }) {
  const { kind, frames } = design
  const { w } = current(useEditorDB())
  const animations = kind === 'prototype' ? w.data.designs.filter((d) => d.kind === 'animation') : []
  const unit = unitName(kind)
  const noun = unit.toLowerCase()
  const index = frames.findIndex((f) => f.id === board.id)
  const scene = kind === 'motion' || kind === 'animation'
  const multiple = frames.length > 1
  const removeUnit = multiple && !scene
  const position = unit + ' ' + (index + 1) + ' of ' + frames.length
  const title = board.name.trim()
  const [deleting, setDeleting] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = list.current!
    node.parentElement!.scrollTop = 0
    node.focus({ preventScroll: true })
  }, [deleting])

  const run = (type: string) => () => {
    close()
    action(type)
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (deleting) return setDeleting(false)
      list.current?.closest('.menu')?.querySelector('button')?.focus()
      close()
      return
    }
    if (!deleting && !layerSelected && !scene && (event.metaKey || event.ctrlKey) && event.key === 'd') {
      event.preventDefault()
      run('copy')()
      return
    }
    if (
      event.target instanceof HTMLSelectElement ||
      !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
    )
      return
    event.preventDefault()
    const rows = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'),
    ).filter((el) => el.offsetHeight)
    const at = rows.findIndex((el) => el === event.target)
    const up = event.key === 'ArrowUp'
    if (event.key === 'Home' || (at < 0 && event.key === 'ArrowDown')) rows[0]?.focus()
    else if (event.key === 'End' || at < 0) rows.at(-1)?.focus()
    else rows[(at + (up ? -1 : 1) + rows.length) % rows.length]?.focus()
  }

  return (
    <div
      ref={list}
      className="dm-list"
      role="group"
      aria-label="Design actions"
      tabIndex={-1}
      onKeyDown={navigate}
    >
      {deleting ? (
        <>
          <Btn title="Back to design menu" onClick={() => setDeleting(false)}>
            <ArrowLeft /> Back
          </Btn>
          <hr />
          {removeUnit && (
            <Btn title={'Delete ' + noun} className="dm-danger dm-choice" onClick={run('delete')}>
              <Trash2 />
              <span>
                Delete {noun}
                <small>{title || position}</small>
              </span>
            </Btn>
          )}
          {removable && (
            <Btn title="Delete design" className="dm-danger dm-choice" onClick={run('delete-design')}>
              <Trash2 />
              <span>
                Delete design
                <small>
                  {design.name} · {frames.length} {noun}
                  {multiple ? 's' : ''}
                </small>
              </span>
            </Btn>
          )}
        </>
      ) : (
        <>
          <div className="dm-current">
            <div aria-live="polite">
              <strong title={title || position}>{title || unit + ' ' + (index + 1)}</strong>
              <small>
                {board.w} × {board.h} px
              </small>
            </div>
            {multiple && (
              <div role="group" aria-label={'Browse ' + noun + 's'}>
                <Btn
                  title={'Previous ' + noun}
                  disabled={index <= 0}
                  onClick={() => action('focus', frames[index - 1].id)}
                >
                  <ChevronLeft />
                </Btn>
                <div className="dm-jump">
                  <span aria-hidden>
                    {index + 1} / {frames.length}
                  </span>
                  <select
                    title={'Jump to ' + noun}
                    aria-label={'Jump to ' + noun}
                    aria-description={position}
                    value={board.id}
                    onChange={(event) => action('focus', event.currentTarget.value)}
                  >
                    {frames.map((frame, i) => (
                      <option key={frame.id} value={frame.id}>
                        {i + 1}. {frame.name || unit}
                      </option>
                    ))}
                  </select>
                </div>
                <Btn
                  title={'Next ' + noun}
                  disabled={index >= frames.length - 1}
                  onClick={() => action('focus', frames[index + 1].id)}
                >
                  <ChevronRight />
                </Btn>
              </div>
            )}
          </div>
          <hr />
          {!scene && (
            <>
              <Btn title={'Add ' + noun} onClick={run('blank')}>
                <SquarePlus />
                Add {noun}
              </Btn>
              <Btn title={'Duplicate ' + noun} onClick={run('copy')}>
                <Copy />
                Duplicate {noun}
                {!layerSelected && <kbd>⌘D</kbd>}
              </Btn>
            </>
          )}
          <Btn
            title={unit + ' settings'}
            aria-description={'Rename or resize this ' + noun}
            onClick={run('frame-settings')}
          >
            <Scaling />
            {unit} settings
          </Btn>
          {devicesAllowed(kind) && (
            <Btn title="Compare sizes" onClick={run('compare')}>
              <MonitorSmartphone />
              Compare sizes
            </Btn>
          )}
          {kind === 'slides' && (
            <Btn title="Present from start" onClick={run('from-start')}>
              <Play />
              Present from start
            </Btn>
          )}
          {animations.length > 0 && (
            <>
              <hr />
              <b className="menu-head">Insert animation</b>
              {animations.map((a) => (
                <Btn
                  key={a.id}
                  title={'Insert animation · ' + a.name}
                  onClick={run('insert-animation:' + a.id)}
                >
                  <icons.animation />
                  <span>{a.name}</span>
                </Btn>
              ))}
            </>
          )}
          <div className="design-overflow">
            <hr />
            {overflow(close)}
          </div>
          <hr />
          <Btn title="Design system" aria-haspopup="dialog" onClick={run('system')}>
            <Swatches />
            Design system
          </Btn>
          <Btn title="Design files" onClick={run('design-files')}>
            <FolderOpen />
            Design files
          </Btn>
          <Btn title="Reference images" onClick={run('assets')}>
            <Images />
            Reference images
          </Btn>
          <Btn title="Version history" onClick={run('versions')}>
            <History />
            Version history
          </Btn>
          <hr />
          {(kind === 'website' || kind === 'free' || kind === 'prototype') && (
            <Btn title="Switch to slides" onClick={run('use-slides')}>
              <icons.slides />
              Switch to slides
            </Btn>
          )}
          {kind === 'slides' && (
            <Btn title="Switch to website" onClick={run('use-website')}>
              <icons.website />
              Switch to website
            </Btn>
          )}
          {scene ? (
            <Btn title="Render MP4" onClick={run('render-scene')}>
              <Clapperboard />
              Render MP4
            </Btn>
          ) : (
            <Btn title="Draft video prompt" onClick={run('make-video')}>
              <Clapperboard />
              Draft video prompt
            </Btn>
          )}
          {image && (
            <Btn title="Animate selected image" onClick={run('animate-image')}>
              <ImagePlay />
              Animate selected image
            </Btn>
          )}
          <hr />
          <Btn title="Rename design" onClick={run('rename-design')}>
            <Pencil />
            Rename design
          </Btn>
          {(removable || removeUnit) && (
            <Btn
              title={removeUnit ? 'Delete…' : 'Delete design…'}
              className="dm-delete"
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
              {removeUnit ? 'Delete…' : 'Delete design…'}
              <ChevronRight />
            </Btn>
          )}
        </>
      )}
    </div>
  )
}
