import { AgentMark } from './AgentMark'
import { agentCommand, delegation, harnesses } from './subagents'
import { Mark, useProviderInfo } from './HarnessMark'
import { harnessLabel, isMetered } from './provider-options'
import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from 'react'
import {
  Paperclip,
  Ellipsis,
  FolderOpen,
  Speech,
  Check,
  X,
  MessageSquare as ChatCircleDots,
  MousePointer2,
  ChevronRight as CaretRight,
  ChevronLeft as CaretLeft,
  Files,
  AudioLines as Waveform,
  Images,
  ImagePlay,
  Clapperboard,
  ListVideo,
  Layers2 as StackSimple,
  FileText,
  LoaderCircle as SpinnerGap,
  Languages as Translate,
} from 'lucide-react'
import { Btn, Menu } from './ui'
import { ClipList, isPending } from './MediaPanel'
import { inferMedia } from './media-types'
import { uid } from './html'
import { useDB, current, fail, notice, cleanError } from './store'
import { thread, running } from './dispatch'
import {
  filePreview,
  readAttachment,
  referenceImage,
  attach,
  references,
  accepted,
  attachmentBusy,
} from './attachments'
import type { Attachment, Asset, ClipReference, FilePreview } from './model'

const languages = [
  ['', 'System language'],
  ['en-US', 'English (US)'],
  ['en-GB', 'English (UK)'],
  ['es-ES', 'Español'],
]
const language = () => localStorage.getItem('voiceLanguage') ?? ''
type Recording = { key: string; file: boolean; partial: string; ending: boolean }
export function useVoice(
  chatId: string,
  local?: { insert: (text: string) => void; error: (message: string) => void },
) {
  const [rec, record] = useState<Recording>()
  const key = useRef('')
  const [elapsed, time] = useState(0)
  useEffect(() => {
    record(undefined)
    const off = window.studio.onDictation((id, partial) => {
      if (id === key.current) record((r) => (r?.key === id ? { ...r, partial } : r))
    })
    return () => {
      off()
      if (key.current) void window.studio.endDictation(key.current, true).catch(fail)
      key.current = ''
    }
  }, [chatId])
  useEffect(() => {
    if (!rec || rec.ending) return
    const start = Date.now()
    const timer = setInterval(() => time(Math.floor((Date.now() - start) / 1000)), 500)
    return () => clearInterval(timer)
  }, [rec?.key, rec?.ending])
  async function start(file = false) {
    if (key.current || running.has(chatId)) return
    const id = uid()
    key.current = id
    record({ key: id, file, partial: '', ending: false })
    time(0)
    try {
      const result = (await window.studio.dictate(id, file, language())).trim()
      if (key.current !== id || !result) return
      if (local) return local.insert(result)
      if (current().c.id !== chatId) return
      thread((chat) => {
        chat.draft = [chat.draft.trimEnd(), result].filter(Boolean).join(' ')
      })
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.cp-box textarea')?.focus())
    } catch (error) {
      if (key.current === id) {
        if (local) local.error(cleanError(error))
        else fail(error)
      }
    } finally {
      if (key.current === id) {
        key.current = ''
        record(undefined)
      }
    }
  }
  function stop(discard: boolean) {
    const id = key.current
    if (!id) return
    if (discard) {
      key.current = ''
      record(undefined)
    } else record((r) => r && { ...r, ending: true })
    void window.studio.endDictation(id, discard).catch(fail)
  }
  useEffect(() => {
    if (!rec) return
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        stop(true)
      }
    }
    window.addEventListener('keydown', keydown, true)
    return () => window.removeEventListener('keydown', keydown, true)
  }, [rec?.key])
  const active = !!rec && rec.key === key.current
  const panel = active && rec && (
    <div className="cp-voice">
      <div
        className="cp-transcript"
        data-empty={!rec.partial}
        ref={(el) => {
          if (el) el.scrollTop = el.scrollHeight
        }}
      >
        {rec.partial || (rec.file || rec.ending ? 'Transcribing audio…' : 'Listening…')}
      </div>
      <div className="cp-record">
        <span className="cp-record-state" role="status">
          {rec.ending || rec.file ? <SpinnerGap className="cp-spin" /> : <Waveform />}
          {rec.ending ? 'Finishing' : rec.file ? 'Audio file' : 'Dictating'}
        </span>
        <time>
          {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
        </time>
        <span className="grow" />
        <Btn title="Cancel dictation" onClick={() => stop(true)}>
          <X />
        </Btn>
        {!rec.file && (
          <Btn
            title="Finish dictation"
            className="cp-accept"
            disabled={rec.ending}
            onClick={() => stop(false)}
          >
            <Check strokeWidth={2.2} />
          </Btn>
        )}
      </div>
    </div>
  )
  return { active, start, panel }
}

// File reads outlive the panel when a user closes it or changes chats.
const pendingReads = new Set<string>()
const readListeners = new Set<() => void>()
function subscribeReads(listener: () => void) {
  readListeners.add(listener)
  return () => {
    readListeners.delete(listener)
  }
}
export function useAttachments(chatId: string, disabled: boolean) {
  const reading = useSyncExternalStore(subscribeReads, () => pendingReads.has(chatId))
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function read(files: File[], onAccept?: () => void) {
    if (!files.length || disabled) return
    const { w, c, d } = current()
    if (c.id !== chatId) return
    if (pendingReads.has(chatId)) return notice(attachmentBusy)
    onAccept?.()
    if (files.length + (c.attachments ?? []).length > 4)
      return notice('Attach up to four files or frames at once.')
    pendingReads.add(chatId)
    readListeners.forEach((notify) => notify())
    try {
      const added: Attachment[] = []
      for (const file of files) added.push(await readAttachment(file))
      attach({ folder: w.id, chat: chatId, design: d.id }, added)
    } catch (e) {
      fail(e)
    } finally {
      pendingReads.delete(chatId)
      readListeners.forEach((notify) => notify())
    }
  }
  const drop = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
      setOver(!disabled)
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
    },
    onDrop: (e: DragEvent) => {
      setOver(false)
      if (!e.dataTransfer.files.length) return
      e.preventDefault()
      void read([...e.dataTransfer.files])
    },
  }
  return {
    drop,
    over,
    reading,
    read,
    pick: () => input.current?.click(),
    field: (
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={accepted}
        aria-label="Choose attachments"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          void read(files)
        }}
      />
    ),
  }
}
type AttachOptions = {
  attachSelection?: () => void
  pins: string[]
  setPins: (ids: string[]) => void
  files: () => void
  disabled: boolean
}
type ActionOptions = {
  generate: () => void
  audio: () => void
  disabled: boolean
}
export function AttachmentMenu(props: AttachOptions) {
  return (
    <Menu
      title="Attach"
      description="Add files, canvas selection or workspace references"
      up
      align="cp-attach-menu"
      trigger={<Paperclip />}
    >
      {(dismiss) => <AttachmentList {...props} dismiss={dismiss} />}
    </Menu>
  )
}
export function ChatTools(props: ActionOptions) {
  const { w, d } = current(useDB())
  const pending = w.media?.some((job) => job.design === d.id && isPending(job))
  return (
    <div className="cp-tools">
      <Menu
        title="Chat tools"
        description="Subagents, media and voice"
        align="cp-tools-menu"
        trigger={
          <>
            <Ellipsis />
            {pending && <span className="mq-badge" role="status" aria-label="Media in progress" />}
          </>
        }
      >
        {(dismiss) => <ActionList {...props} dismiss={dismiss} />}
      </Menu>
    </div>
  )
}
function ActionList({ dismiss, generate, audio, disabled }: ActionOptions & { dismiss: () => void }) {
  const [mode, show] = useState('')
  const { w, c, d } = current(useDB())
  const { info } = useProviderInfo()
  const team = delegation(c.draft)
  const jobs = (w.media ?? []).filter((job) => job.design === d.id)
  const pending = jobs.filter(isPending).length
  const video = d.kind === 'video'
  function focusMessage() {
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')?.focus(),
    )
  }
  function generateMedia() {
    if (inferMedia(c.draft)?.kind === 'video') return makeVideo()
    dismiss()
    if (video && !c.draft.trim())
      window.dispatchEvent(new CustomEvent('open-media', { detail: { kind: 'image' } }))
    else generate()
  }
  function makeVideo() {
    dismiss()
    const prompt = c.draft.trim()
    if (video) focusMessage()
    else window.dispatchEvent(new CustomEvent('make-video', { detail: { prompt } }))
  }
  // A brief for one chosen format can only become that format.
  const fixed = !!c.creating && c.creating !== 'auto'
  if (mode === '')
    return (
      <>
        <Btn title="Subagents" onClick={() => show('Subagents')}>
          <AgentMark />
          <span>Subagents</span>
          <CaretRight />
        </Btn>
        <Btn title="Make a video" disabled={disabled || fixed} onClick={makeVideo}>
          <Clapperboard />
          <span>Make a video</span>
        </Btn>
        <Btn title="Generate media" disabled={disabled} onClick={generateMedia}>
          <ImagePlay />
          <span>Generate image</span>
        </Btn>
        <Btn title="Media queue" onClick={() => show('Media queue')}>
          {pending ? <SpinnerGap className="cp-spin" /> : <ListVideo />}
          <span>Media queue</span>
          {pending ? pending + ' pending' : jobs.length || ''}
          <CaretRight />
        </Btn>
        <hr />
        <Btn
          title="Transcribe audio"
          disabled={disabled}
          onClick={() => {
            audio()
            dismiss()
          }}
        >
          <Speech />
          <span>Transcribe audio</span>
        </Btn>
        <Btn title="Voice language" onClick={() => show('Voice language')}>
          <Translate />
          <span>Voice language</span>
          <CaretRight />
        </Btn>
      </>
    )
  return (
    <>
      <Btn title="Back to chat tools" className="cp-return" onClick={() => show('')}>
        <CaretLeft />
        <span>{mode}</span>
      </Btn>
      <hr />
      {mode === 'Subagents' && (
        <>
          <small className="menu-head">For this message only</small>
          {harnesses.map((p) => {
            const selected = team?.providers.includes(p)
            const next = selected
              ? team!.providers.filter((name) => name !== p)
              : [...(team?.providers ?? []), p]
            return (
              <Btn
                key={p}
                title={'Subagent · ' + p}
                aria-pressed={!!selected}
                disabled={!selected && !info[p]?.available}
                onClick={() => {
                  thread((chat) => {
                    chat.draft = agentCommand(next, team?.task ?? c.draft)
                  })
                  dismiss()
                  focusMessage()
                }}
              >
                <Mark name={p} />
                <span>
                  {harnessLabel(p)}
                  {!info[p]?.available ? (
                    <small>Connect in Settings</small>
                  ) : isMetered(p) ? (
                    <small>May use paid credits</small>
                  ) : null}
                </span>
                {selected && <Check />}
              </Btn>
            )
          })}
        </>
      )}
      {mode === 'Media queue' &&
        (jobs.length ? (
          <ClipList
            jobs={jobs}
            currentID={video ? w.activeVideo?.[d.id] : undefined}
            show={(jobId) => {
              dismiss()
              window.dispatchEvent(new CustomEvent('open-media', { detail: { jobId } }))
            }}
          />
        ) : (
          <>
            <small className="menu-head">No media in this design yet.</small>
            <Btn title="Make a video" disabled={disabled || fixed} onClick={makeVideo}>
              <Clapperboard /> Make a video
            </Btn>
            <Btn title="Generate media" disabled={disabled} onClick={generateMedia}>
              <ImagePlay /> Generate media
            </Btn>
          </>
        ))}
      {mode === 'Voice language' &&
        languages.map(([locale, name]) => (
          <Btn
            key={locale}
            title={name}
            onClick={() => {
              localStorage.setItem('voiceLanguage', locale)
              dismiss()
            }}
          >
            <span>{name}</span>
            {locale === language() && <Check />}
          </Btn>
        ))}
    </>
  )
}
function AttachmentList({
  dismiss,
  files,
  attachSelection,
  disabled,
  pins,
  setPins,
}: AttachOptions & { dismiss: () => void }) {
  const [mode, show] = useState('')
  const { w, c, d } = current(useDB())
  const images = references(w.data.assets)
  const comments = d.frames.flatMap((b) => b.pins.map((p) => ({ ...p, frame: b.name })))
  const has = (id: string) => c.attachments?.some((f) => f.id === id)
  const choose = (file: Attachment) => {
    if (!has(file.id)) attach(c.id, [file])
    else removeFile(file.id)
  }
  const workspace = mode === 'From workspace'
  if (!mode)
    return (
      <div className="cp-attach-sources">
        <Btn
          title="Add photos or files"
          disabled={disabled}
          onClick={() => {
            files()
            dismiss()
          }}
        >
          <Files />
          <span>
            Add photos or files<small>Images, PDFs, text and data</small>
          </span>
        </Btn>
        {attachSelection && (
          <Btn
            title="Attach selection"
            disabled={disabled}
            onClick={() => {
              attachSelection()
              dismiss()
            }}
          >
            <MousePointer2 />
            <span>
              Attach selection<small>Selected layers on the canvas</small>
            </span>
          </Btn>
        )}
        <Btn title="From workspace" disabled={disabled} onClick={() => show('From workspace')}>
          <FolderOpen />
          <span>
            From workspace
            <small>{comments.length ? 'Designs, images and comments' : 'Designs and images'}</small>
          </span>
          <CaretRight />
        </Btn>
      </div>
    )
  return (
    <>
      <Btn
        title={workspace ? 'Back to attachments' : 'Back to workspace'}
        className="cp-return"
        onClick={() => show(workspace ? '' : 'From workspace')}
      >
        <CaretLeft />
        <span>{mode}</span>
      </Btn>
      <hr />
      {workspace && (
        <>
          {!!images.length && (
            <Btn title="Reference images" disabled={disabled} onClick={() => show('Reference images')}>
              <Images />
              <span>Reference images</span>
              <CaretRight />
            </Btn>
          )}
          <Btn title="Designs and slides" disabled={disabled} onClick={() => show('Designs and slides')}>
            <StackSimple />
            <span>Designs and slides</span>
            <CaretRight />
          </Btn>
          {!!comments.length && (
            <Btn title="Choose comments" onClick={() => show('Comments')} disabled={disabled}>
              <ChatCircleDots />
              <span>Comments</span>
              {comments.length || ''}
              <CaretRight />
            </Btn>
          )}
        </>
      )}
      {mode === 'Reference images' &&
        images.map((asset) => (
          <Btn
            key={asset.id}
            title={asset.name}
            aria-pressed={!!has(asset.id)}
            onClick={async () => {
              try {
                if (has(asset.id)) removeFile(asset.id)
                else {
                  const file = await referenceImage(asset)
                  attach(c.id, [file])
                }
              } catch (e) {
                fail(e)
              }
            }}
          >
            <img src={asset.data} alt="" />
            <span>{asset.name}</span>
            {has(asset.id) && <Check />}
          </Btn>
        ))}
      {mode === 'Designs and slides' &&
        w.data.designs.flatMap((design) =>
          design.frames.map((frame) => (
            <Btn
              title={design.name + ' / ' + frame.name}
              key={frame.id}
              aria-pressed={!!has(frame.id)}
              onClick={() => {
                try {
                  choose({ kind: 'frame', id: frame.id, name: frame.name })
                } catch (e) {
                  fail(e)
                }
              }}
            >
              <StackSimple />
              <span>
                {frame.name}
                <small>{design.name}</small>
              </span>
              {has(frame.id) && <Check />}
            </Btn>
          )),
        )}
      {mode === 'Comments' && (
        <>
          <Btn
            title="Attach all comments"
            onClick={() => {
              setPins([...new Set([...pins, ...comments.map((note) => note.id)])])
              dismiss()
            }}
          >
            <ChatCircleDots />
            Attach all comments
          </Btn>
          {comments.map((note) => (
            <Btn
              title={note.body}
              key={note.id}
              aria-pressed={pins.includes(note.id)}
              onClick={() =>
                setPins(pins.includes(note.id) ? pins.filter((id) => id !== note.id) : [...pins, note.id])
              }
            >
              <span>
                {note.frame}
                <small>{note.body}</small>
              </span>
              {pins.includes(note.id) && <Check />}
            </Btn>
          ))}
        </>
      )}
      {!workspace && (
        <Btn title="Done" className="cp-done-pick" onClick={dismiss}>
          Done
        </Btn>
      )}
    </>
  )
}
function removeFile(id: string) {
  thread((t) => {
    t.attachments = t.attachments?.filter((a) => a.id !== id)
  })
}
export function ClipCard({
  clip,
  images,
  remove,
}: {
  clip: ClipReference
  images: Asset[]
  remove?: string
}) {
  const frames = clip.frames
    .map((id) => images.find((image) => image.id === id))
    .filter((image) => image !== undefined)
  const title =
    clip.track === 'audio'
      ? 'Audio'
      : clip.track === 'video'
        ? 'Video'
        : clip.time.includes('–')
          ? 'Range'
          : 'Frame'
  return (
    <div className="cp-clip-card">
      <div className="cp-clip-label">
        <Clapperboard aria-hidden="true" />
        <strong>{title}</strong>
        <time>{clip.time}</time>
        {remove && (
          <Btn
            title="Remove video reference"
            onClick={() =>
              thread((t) => {
                t.attachments = t.attachments?.filter((f) => f.id !== remove && !clip.frames.includes(f.id))
              })
            }
          >
            <X />
          </Btn>
        )}
      </div>
      {!!frames.length && (
        <div className="cp-clip-stills">
          {frames.map((frame) => (
            <img key={frame.id} src={frame.data} alt={frame.name} />
          ))}
        </div>
      )}
      <small>
        {clip.metadata
          ? 'Frame colors only'
          : clip.frames.length === 1
            ? '1 still frame'
            : clip.frames.length + ' still frames'}{' '}
        · No audio sent
      </small>
      {clip.note && <div className="cp-clip-note">{clip.note}</div>}
    </div>
  )
}

export function DraftFiles({ files, metadata }: { files: Attachment[]; metadata: boolean }) {
  const grouped = new Set(files.flatMap((f) => (f.kind === 'text' ? (f.clipReference?.frames ?? []) : [])))
  const images = files.filter((f) => f.kind === 'image')
  return (
    <div className="cp-files">
      {files.map((f) =>
        f.kind === 'text' && f.clipReference ? (
          <ClipCard key={f.id} clip={{ ...f.clipReference, metadata }} images={images} remove={f.id} />
        ) : grouped.has(f.id) ? null : (
          <FileChip key={f.id} file={f} metadata={metadata} />
        ),
      )}
    </div>
  )
}

export function FileChip({ file, metadata }: { file: Attachment; metadata: boolean }) {
  return (
    <AttachmentCard
      file={filePreview(file, metadata)}
      image={file.kind === 'image' ? file.data : undefined}
      remove={() => removeFile(file.id)}
    />
  )
}
export function AttachmentCard({
  file,
  image,
  remove,
}: {
  file: FilePreview
  image?: string
  remove?: () => void
}) {
  return (
    <div className="cp-file-chip" data-kind={file.kind}>
      {image ? (
        <img src={image} loading="lazy" alt="" />
      ) : file.kind === 'image' ? (
        <Images />
      ) : file.kind === 'frame' ? (
        <StackSimple />
      ) : (
        <FileText />
      )}
      <span title={file.name}>
        <strong>{file.name}</strong>
        <small>{file.detail}</small>
      </span>
      {remove && (
        <Btn title={'Remove · ' + file.name} onClick={remove}>
          <X />
        </Btn>
      )}
    </div>
  )
}
export function Mic({ start, disabled }: { start: () => void; disabled: boolean }) {
  return (
    <Btn title="Dictate" className="cp-mic" disabled={disabled} onClick={start}>
      <Waveform />
    </Btn>
  )
}
export const Reading = () => (
  <div className="cp-reading">
    <SpinnerGap className="cp-spin" /> Preparing attachments…
  </div>
)
