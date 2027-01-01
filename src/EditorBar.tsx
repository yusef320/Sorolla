import { Paintbrush } from './studio-icons'
import { useEffect, useMemo, useState } from 'react'
import {
  AlignStartVertical,
  CodeXml,
  GitBranch,
  Copy,
  Group,
  LockKeyhole,
  LockKeyholeOpen,
  Play,
  Ruler,
  Share,
  SlidersHorizontal,
  Ungroup,
  TextCursorInput,
} from 'lucide-react'
import { DesignMenu } from './DesignMenu'
import { targetName } from './Feedback'
import { QueueButton } from './MediaPanel'
import { inspectHTML, getElement, textOnly } from './html'
import type { LayerAction, layerStatus } from './layers'
import type { Board, Design } from './model'
import { Btn } from './ui'
import './editor-bar.css'

type Panel = 'properties' | 'spacing' | 'alignment'
type Props = {
  design: Design
  board: Board
  removable: boolean
  selection?: { id: string; layers: ReturnType<typeof layerStatus> }
  panel?: Panel
  toggle: (panel?: Panel) => void
  layer: (action: LayerAction) => void
  action: (name: string, frame?: string) => void
  preview: () => void
  clean: () => void
}

function LayerActions({
  layers,
  layer,
}: {
  layers: ReturnType<typeof layerStatus>
  layer: Props['layer']
}) {
  if (layers.locked)
    return (
      <Btn title="Unlock selection" onClick={() => layer('unlock')}>
        <LockKeyholeOpen />
        <span>Unlock</span>
      </Btn>
    )
  return (
    <>
      <span className="layer-count">{layers.count} layers</span>
      {layers.canGroup && (
        <Btn title="Group layers" onClick={() => layer('group')}>
          <Group />
        </Btn>
      )}
      {layers.grouped && (
        <Btn title="Ungroup layers" onClick={() => layer('ungroup')}>
          <Ungroup />
        </Btn>
      )}
      <Btn title="Duplicate layers" onClick={() => layer('duplicate')}>
        <Copy />
      </Btn>
      <Btn title="Lock selection" onClick={() => layer('lock')}>
        <LockKeyhole />
      </Btn>
    </>
  )
}

function ImplementButton({ open }: { open: () => void }) {
  const [hint, showHint] = useState(false)
  useEffect(() => {
    if (!hint) return
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      showHint(false)
    }
    document.addEventListener('keydown', dismiss)
    return () => document.removeEventListener('keydown', dismiss)
  }, [hint])
  return (
    <div className="implement-action" onMouseLeave={() => showHint(false)}>
      <button
        type="button"
        aria-label="Implement in project"
        aria-describedby="implement-hint"
        className="implement-design"
        onMouseEnter={() => showHint(true)}
        onFocus={() => showHint(true)}
        onBlur={() => showHint(false)}
        onClick={() => {
          showHint(false)
          open()
        }}
      >
        <GitBranch />
      </button>
      <div role="tooltip" id="implement-hint" hidden={!hint}>
        <strong>Implement in project</strong>
        Start a coding chat for this design. Review the changes before opening a draft pull request.
      </div>
    </div>
  )
}

export function EditorBar({
  design,
  board,
  removable,
  selection,
  panel,
  toggle,
  layer,
  action,
  preview,
  clean,
}: Props) {
  const single = selection && !selection.layers.locked && selection.layers.count <= 1
  const id = single ? selection.id : undefined
  const element = useMemo(
    () => (id ? getElement(inspectHTML(board.html), id) : undefined),
    [board.html, id],
  )
  const label = design.kind === 'slides' ? 'Present' : 'Preview'
  const switchPanel = (next: Panel) => toggle(panel === next ? undefined : next)
  // The format menu takes the less frequent design actions on narrow canvases.
  const designActions = (close?: () => void) => (
    <>
      <Btn
        title="Unslop"
        className="unslop-control"
        aria-description="Use Felipe Basurto’s Unslop UI skill with the current model to refine this design and explain the changes."
        onClick={() => {
          close?.()
          clean()
        }}
      >
        <Paintbrush />
        <span>Unslop</span>
      </Btn>
      {!close && (
        <Btn
          title="Check alignment"
          className="align-control"
          aria-description="Compare alignment and spacing across the design"
          aria-pressed={panel === 'alignment'}
          aria-expanded={panel === 'alignment'}
          aria-controls={panel === 'alignment' ? 'alignment-review' : undefined}
          onClick={() => switchPanel('alignment')}
        >
          <AlignStartVertical />
          <span>Align</span>
        </Btn>
      )}
    </>
  )
  return (
    <div className="top" role="group" aria-label="Design tools">
      <DesignMenu
        design={design}
        board={board}
        action={action}
        removable={removable}
        layerSelected={!!selection}
        image={element?.tagName === 'IMG'}
        overflow={designActions}
      />
      {selection && (
        <div className="selected-tools" role="group" aria-label="Selection">
          {single ? (
            <>
              <Btn
                title="Selection properties"
                aria-description={targetName(element) || 'Layer'}
                aria-pressed={panel === 'properties'}
                onClick={() => switchPanel('properties')}
              >
                <SlidersHorizontal />
              </Btn>
              {element && textOnly(element) && (element.textContent || element.tagName === 'INPUT') && (
                <Btn title="Edit text" onClick={() => action('edit-text')}>
                  <TextCursorInput />
                  <span>Edit text</span>
                </Btn>
              )}
              <Btn
                title="Check spacing"
                aria-description="Measure this layer against its neighbors"
                aria-pressed={panel === 'spacing'}
                aria-expanded={panel === 'spacing'}
                aria-controls={panel === 'spacing' ? 'spacing-review' : undefined}
                onClick={() => switchPanel('spacing')}
              >
                <Ruler />
              </Btn>
              {panel !== 'properties' && (
                <Btn title="Edit source" onClick={() => action('source')}>
                  <CodeXml />
                </Btn>
              )}
            </>
          ) : (
            <LayerActions layers={selection.layers} layer={layer} />
          )}
        </div>
      )}
      <div className="grow" />
      <div className="workspace-controls">
        <QueueButton open={() => action('media')} />
        <div className="design-actions">{designActions()}</div>
        <Btn title={label} className="preview-design" onClick={preview}>
          <Play fill="currentColor" size={14} />
          <span>{label}</span>
        </Btn>
        {design.kind !== 'video' && <ImplementButton open={() => action('implement')} />}
        <Btn title="Export" className="export-button" onClick={() => action('export')}>
          <Share />
          <span>Export</span>
        </Btn>
      </div>
    </div>
  )
}
