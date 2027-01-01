import { useRef, useState, type DragEvent } from 'react'
import { FileCode2 as FileCode, FileArchive as FileZip, LoaderCircle as SpinnerGap } from 'lucide-react'
import { isImport } from './import-formats'
import type { ImportSource } from './archive'
import { readEntries, readFolder } from './claude-design/folder'
import { Btn } from './ui'
import './import-design.css'

export function ImportDesign({
  close,
  choose,
  error,
  busy,
}: {
  close: () => void
  choose: (file?: ImportSource) => void
  error: string
  busy: boolean
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [dropError, setDropError] = useState('')

  function drop(e: DragEvent) {
    e.preventDefault()
    setOver(false)
    if (busy) return
    setDropError('')
    // Entries are only readable while the event is live.
    const entries = [...e.dataTransfer.items].flatMap((item) => item.webkitGetAsEntry?.() ?? [])
    const files = [...e.dataTransfer.files]
    if (files.length === 1 && !entries.some((entry) => entry.isDirectory)) take(files)
    else readEntries(entries).then(take, (error) => setDropError(error.message))
  }
  function take(files: File[]) {
    if (files.length === 1 && isImport(files[0].name)) return choose(files[0])
    if (!files.some((f) => /\.html?$/i.test(f.name))) {
      setDropError('Choose a Figma file, SVG, image, HTML, ZIP, .design bundle or a folder with HTML.')
      return
    }
    void readFolder(files).then(choose, (error) => setDropError(error.message))
  }

  return (
    <div className="nd-inner nd-import">
      <h2>
        Import a <em>design.</em>
      </h2>
      <div
        className="import-design"
        onDragOver={(e) => {
          e.preventDefault()
          const accepts = !busy && e.dataTransfer.types.includes('Files')
          e.dataTransfer.dropEffect = accepts ? 'copy' : 'none'
          setOver(accepts)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
        }}
        onDrop={drop}
      >
        <div className={'import-drop' + (over ? ' over' : '')} aria-busy={busy}>
          <div className="import-art" aria-hidden="true">
            <FileCode size={28} />
            <FileZip size={28} />
          </div>
          <div role="status">
            {busy ? 'Importing design…' : 'Drop a Figma (.fig) file, HTML page, ZIP or design folder here'}
          </div>
          <div className="import-formats">
            <span>Also supports Figma JSON, SVG, PNG, JPEG, WebP, GIF, AVIF and .design files</span>
          </div>
          <div className="import-actions">
            <Btn
              title="Choose file"
              className="primary"
              disabled={busy}
              autoFocus
              onClick={() => {
                setDropError('')
                choose()
              }}
            >
              {busy && <SpinnerGap size={15} aria-hidden="true" />}
              Choose file
            </Btn>
            <Btn title="Choose folder" disabled={busy} onClick={() => picker.current?.click()}>
              Choose folder
            </Btn>
          </div>
          <input
            ref={picker}
            type="file"
            hidden
            aria-label="Design folder"
            {...{ webkitdirectory: '' }}
            onChange={(e) => {
              setDropError('')
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              if (files.length) take(files)
            }}
          />
        </div>
        {!busy && (dropError || error) && <div role="alert">{dropError || error}</div>}
        <p>Figma layers convert locally. For Claude Design, use the exported ZIP to keep interactions.</p>
      </div>
      <Btn title="Close" aria-label="Back to new chat" onClick={close} disabled={busy}>
        Back to new chat
      </Btn>
    </div>
  )
}
