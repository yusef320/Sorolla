import {
  ChevronRight,
  Download,
  FileArchive,
  FileCode2,
  FileSliders,
  FileText,
  Film,
  Image,
  Terminal,
} from 'lucide-react'
import { FrameView } from './Canvas'
import { Btn, Modal } from './ui'
import type { Asset, Board, Design } from './model'
import './export-sheet.css'

export const exportNames = {
  html: 'Standalone HTML',
  zip: 'HTML bundle · ZIP',
  claude: 'Claude Design · ZIP',
  png: 'PNG image',
  pdf: 'PDF',
  pptx: 'PowerPoint',
  webm: 'WebM video',
}
export type ExportFormat = keyof typeof exportNames
const icons = {
  html: FileCode2,
  zip: FileArchive,
  claude: FileArchive,
  png: Image,
  pptx: FileSliders,
  pdf: FileText,
  webm: Film,
}

const paper = { w: 236, h: 260 }
function Paper({ board, assets }: { board: Board; assets: Asset[] }) {
  // Fit the width. A long page shows its opening rather than a thin strip.
  const zoom = board.h > board.w * 2.4 ? 132 / board.w : Math.min(paper.w / board.w, paper.h / board.h)
  return (
    <div
      className="xs-paper"
      aria-hidden="true"
      inert
      style={{ width: board.w * zoom, height: Math.min(paper.h, board.h * zoom) }}
    >
      <div style={{ transform: 'scale(' + zoom + ')' }}>
        <FrameView b={board} assets={assets} />
      </div>
    </div>
  )
}

export function ExportDesign({
  design,
  board,
  assets,
  busy,
  save,
  prepare,
  implement,
  close,
}: {
  design: Design
  board: Board
  assets: Asset[]
  busy: boolean
  save: (format: ExportFormat) => void
  prepare: () => void
  implement: () => void
  close: () => void
}) {
  const slides = design.kind === 'slides'
  const unit = slides ? 'slide' : ['brief', 'document'].includes(design.kind) ? 'page' : 'frame'
  const count = design.frames.length
  const details: Record<ExportFormat, string> = {
    html: 'One file with its images included',
    png: board.w + ' × ' + board.h + ' pixels',
    webm: 'Silent clip at 24 frames per second',
    pptx: 'Simple text stays editable',
    pdf: 'One page per ' + unit,
    zip: 'Linked pages that open offline',
    claude: 'Opens as a project in Claude Design',
  }
  const list = (formats: ExportFormat[]) => (
    <div className="xs-group">
      {formats.map((format) => {
        const Icon = icons[format]
        return (
          <Btn title={exportNames[format]} disabled={busy} key={format} onClick={() => save(format)}>
            <Icon />
            <span>
              <b>{exportNames[format]}</b>
              <small>{details[format]}</small>
            </span>
            <Download />
          </Btn>
        )
      })}
    </div>
  )
  return (
    <Modal title="Export" close={close}>
      <div className="xs-panes">
        <aside className="xs-side">
          <div className="xs-preview">
            <Paper board={board} assets={assets} />
          </div>
          <strong title={design.name}>{design.name}</strong>
          <dl className="xs-facts">
            {count > 1 && (
              <div>
                <dt>Selected</dt>
                <dd title={board.name}>{board.name}</dd>
              </div>
            )}
            <div>
              <dt>Size</dt>
              <dd>
                {board.w} × {board.h}
              </dd>
            </div>
            {count > 1 && (
              <div>
                <dt>{unit[0].toUpperCase() + unit.slice(1)}s</dt>
                <dd>{count}</dd>
              </div>
            )}
          </dl>
        </aside>
        <div className="xs-main">
          <h3>{count > 1 ? 'This ' + unit : 'File'}</h3>
          {list(['motion', 'animation'].includes(design.kind) ? ['webm', 'html', 'png'] : ['html', 'png'])}
          <h3>{count > 1 ? 'All ' + count + ' ' + unit + 's' : 'Document'}</h3>
          {list(slides ? ['pptx', 'pdf', 'zip', 'claude'] : ['claude', 'zip', 'pdf', 'pptx'])}
          <h3>For developers</h3>
          <div className="xs-group">
            <Btn title="Prepare ZIP" disabled={busy} onClick={prepare}>
              <FileArchive />
              <span>
                <b>ZIP with implementation prompt</b>
                <small>Adds written instructions and measurements</small>
              </span>
              <ChevronRight />
            </Btn>
            <Btn title="Implement design" disabled={busy} onClick={implement}>
              <Terminal />
              <span>
                <b>Implement in a project</b>
                <small>Start a coding agent on this design</small>
              </span>
              <ChevronRight />
            </Btn>
          </div>
        </div>
      </div>
    </Modal>
  )
}
