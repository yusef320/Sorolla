import { BrowserWindow, dialog, session } from 'electron'
import { lstat, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import PptxGenJS from 'pptxgenjs'
import { ArrayBufferTarget, Muxer } from 'webm-muxer'
import * as render from './export-renderer'
import { screenPath, type Handoff } from '../src/bundle-files'

const formats = {
  html: 'HTML',
  zip: 'HTML bundle',
  claude: 'Claude Design',
  png: 'PNG image',
  pdf: 'PDF',
  pptx: 'PowerPoint',
  webm: 'WebM video',
}
export type Frame = { name: string; w: number; h: number; html: string }
/** One file of a Claude Design project, as text or base64. */
export type ProjectFile = { path: string; text?: string; data?: string }
export interface ExportJob {
  format: keyof typeof formats
  name: string
  kind: string
  duration: number
  frames: Frame[]
  handoff?: Handoff
  files?: ProjectFile[]
}

// The renderer names these files, so check them again before writing a ZIP.
export function validateProject(files: unknown): asserts files is ProjectFile[] {
  const bad = Error('This design could not be packed for Claude. Try exporting it again.')
  if (!Array.isArray(files) || !files.length || files.length > 1024) throw bad
  const seen = new Set<string>()
  let total = 0
  for (const file of files) {
    const { path, text, data } = file ?? {}
    if (
      typeof path !== 'string' ||
      path.length > 700 ||
      /[\\:\x00-\x1f]|^\/|\/\/|(?:^|\/)\.{1,2}(?:\/|$)|\/$/.test(path) ||
      !path ||
      seen.has(path.toLowerCase()) ||
      (text === undefined
        ? typeof data !== 'string' || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)
        : typeof text !== 'string' || data !== undefined)
    )
      throw bad
    seen.add(path.toLowerCase())
    if ((total += (text ?? data).length) > 256 * 1024 * 1024)
      throw Error('This design is too large to pack.')
  }
  if (!seen.has('project/canvas.json')) throw bad
}

function validate({ name, frames, format, duration, handoff, files }: ExportJob) {
  if (typeof name !== 'string' || !Object.hasOwn(formats, format))
    throw Error('Choose an export format and a frame.')
  if (format === 'claude') {
    validateProject(files)
    return
  }
  if (!Array.isArray(frames) || !frames.length) throw Error('Choose an export format and a frame.')
  if (frames.length > 500) throw Error('Export at most 500 frames at once.')
  if (format === 'webm' && (!Number.isFinite(duration) || duration < 1 || duration > 60))
    throw Error('Choose a duration between 1 and 60 seconds.')
  if (handoff !== undefined) {
    const files = handoff?.manifest?.files
    if (
      format !== 'zip' ||
      typeof handoff?.markdown !== 'string' ||
      !handoff.markdown.trim() ||
      handoff.markdown.length > 160000 ||
      !Array.isArray(files) ||
      files.length !== frames.length ||
      JSON.stringify(handoff.manifest).length > 350000 ||
      files.some(
        (file, i) =>
          file?.path !== screenPath(i) || file.width !== frames[i].w || file.height !== frames[i].h,
      )
    )
      throw Error('This handoff no longer matches the export. Generate a new prompt.')
  }
  for (const f of frames) {
    if (typeof f.html !== 'string' || [f.w, f.h].some((n) => !Number.isInteger(n) || n < 1 || n > 4096))
      throw Error('Each frame must be at most 4096 × 4096 pixels.')
  }
}

const host = 'https://export.sorolla.invalid/'
function exportWindow() {
  // In-memory session. The only reachable origin is an entirely local document
  // with no preload. The inner sandbox cannot run scripts or navigate the host.
  const partition = session.fromPartition('sorolla-print')
  if (!partition.protocol.isProtocolHandled('https')) {
    partition.protocol.handle(
      'https',
      () =>
        new Response('<!doctype html><style></style><iframe sandbox="allow-same-origin"></iframe>', {
          headers: {
            'Content-Type': 'text/html',
            'Content-Security-Policy':
              "default-src 'none'; frame-src 'self' about:; script-src 'none'; img-src data:; font-src data:; media-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
          },
        }),
    )
  }
  partition.webRequest.onBeforeRequest((d, cb) =>
    cb({ cancel: d.url !== host && !d.url.startsWith('about:') && !d.url.startsWith('data:') }),
  )
  partition.setPermissionRequestHandler((_w, _p, cb) => cb(false))
  partition.setPermissionCheckHandler(() => false)
  const window = new BrowserWindow({
    show: false,
    focusable: false,
    skipTaskbar: true,
    webPreferences: {
      session: partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  const wc = window.webContents
  wc.setAudioMuted(true)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e) => e.preventDefault())
  wc.on('will-frame-navigate', (e) => e.preventDefault())
  return window
}

// Capture the padded viewport directly. Chromium's odd-size JPEG path can
// change the color profile, and H.264 requires an even raster in both axes.
export const movieSize = ({ w, h }: Frame) => ({ width: w + (w % 2), height: h + (h % 2) })

function reader(window: BrowserWindow, snapshot: boolean, still: boolean, pad = false) {
  const wc = window.webContents
  const call = <Args extends unknown[], R>(fn: (...args: Args) => R, ...args: Args): Promise<Awaited<R>> =>
    wc.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`)
  let viewport: { width: number; height: number } | undefined
  const show = async (frame: Frame) => {
    const { html, w, h } = frame
    const size = pad ? movieSize(frame) : { width: w, height: h }
    if (size.width !== viewport?.width || size.height !== viewport.height) {
      await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        ...size,
        mobile: false,
        deviceScaleFactor: 1,
      })
      viewport = size
    }
    await call(render.showFrame, html, w, h, snapshot, still)
    if (pad && (w % 2 || h % 2))
      await call(() => {
        document.body.style.backgroundColor = '#000'
      })
  }
  const screenshot = async (movie = false): Promise<string> =>
    (
      await wc.debugger.sendCommand(
        'Page.captureScreenshot',
        movie ? { format: 'jpeg', quality: 96, optimizeForSpeed: true } : { format: 'png' },
      )
    ).data
  return { call, show, screenshot }
}

type Reader = ReturnType<typeof reader>
type Progress = (fraction: number) => void

// Runs in the trusted outer page. The sandboxed design has no script
// execution, preload, filesystem access or permission to navigate the host.
function motionReady(spatial: boolean) {
  const doc = document.querySelector('iframe')!.contentDocument!
  const animations = doc.getAnimations()
  return (
    !doc.querySelector('script,iframe,object,embed,video,audio') &&
    doc.getElementsByTagName('*').length <= 6000 &&
    (spatial || animations.length > 0) &&
    animations.length <= 512
  )
}

export const unsupportedMotion =
  'Use a simpler scene with visible CSS keyframe animation and no embedded clips.'

export async function captureMotion(
  frame: Frame,
  count: number,
  signal: AbortSignal,
  append: (frame: Buffer) => Promise<void>,
) {
  signal.throwIfAborted()
  const window = exportWindow()
  const wc = window.webContents
  const view = reader(window, true, false, true)
  // Pause before the first paint, including pseudo-elements. Font loading,
  // decoding and encoder backpressure must not advance the animation clock.
  const freeze =
    '<style>*,*::before,*::after{animation-play-state:paused!important;transition:none!important;caret-color:transparent!important}</style>'
  async function capture() {
    wc.debugger.attach()
    await wc.loadURL(host)
    await view.show({ ...frame, html: frame.html + freeze })
    const spatial =
      frame.html.includes('data-sorolla-3d') &&
      (await view.call(
        () => !!document.querySelector('iframe')!.contentDocument!.querySelector('div[data-sorolla-3d]'),
      ))
    if (!(await view.call(motionReady, spatial))) throw Error(unsupportedMotion)
    if (spatial) {
      // Only our bundled renderer executes in the outer page. The model's
      // markup stays in the scriptless iframe and supplies numeric data.
      await wc.executeJavaScript(await readFile(join(__dirname, 'scene3d.js'), 'utf8'))
      await wc.executeJavaScript('window.sceneReady')
    }
    let first = ''
    let changed = false
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted()
      if (spatial)
        await view.call(
          (t: number) =>
            (globalThis as typeof globalThis & { drawScene?: (t: number) => void }).drawScene!(t),
          i / count,
        )
      await view.call(render.seek, (i * 1000) / 24)
      const sample = await view.screenshot(true)
      signal.throwIfAborted()
      if (i === 0) first = sample
      else if (sample !== first) changed = true
      await append(Buffer.from(sample, 'base64'))
    }
    if (!changed) throw Error(unsupportedMotion)
  }
  // Even a renderer blocked by a very expensive layout must be cancellable.
  let stop: () => void = () => {}
  const cancelled = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
  })
  try {
    await Promise.race([capture(), cancelled])
  } finally {
    signal.removeEventListener('abort', stop)
    if (!window.isDestroyed()) window.destroy()
  }
}

async function makeVideo(
  { call, screenshot }: Reader,
  { w, h }: Frame,
  duration: number,
  progress: Progress,
) {
  const width = w + (w % 2)
  const height = h + (h % 2)
  const fps = 24
  const count = Math.ceil(duration * fps)
  await call(render.startEncoder, width, height, fps)
  for (let i = 0; i < count; i++) {
    const t = Math.round((i * 1e6) / fps)
    await call(render.seek, t / 1000)
    await call(render.addSample, await screenshot(true), t, i % fps === 0)
    progress((i + 1) / count)
  }
  const chunks = await call(render.finishEncoder)
  if (!chunks.length) throw Error('Could not encode video.')
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'V_VP8', width, height, frameRate: fps },
  })
  for (const { data, type, timestamp } of chunks) muxer.addVideoChunkRaw(data, type, timestamp)
  muxer.finalize()
  return Buffer.from(muxer.target.buffer)
}

async function makeSlides(view: Reader, frames: Frame[], progress: Progress) {
  const deck = new PptxGenJS()
  const { w, h } = frames[0]
  const width = w / 96,
    height = h / 96
  deck.defineLayout({ name: 'Sorolla', width, height })
  deck.layout = 'Sorolla'
  deck.author = 'Sorolla'
  for (const [i, frame] of frames.entries()) {
    await view.show(frame)
    const lines = await view.call(render.extractLines)
    const data = await view.screenshot()
    const slide = deck.addSlide()
    const scale = Math.min(width / frame.w, height / frame.h)
    const x = (width - frame.w * scale) / 2,
      y = (height - frame.h * scale) / 2
    slide.addImage({ data: 'data:image/png;base64,' + data, x, y, w: frame.w * scale, h: frame.h * scale })
    for (const t of lines)
      slide.addText(t.text, {
        // Quick Look and Keynote may wrap lines despite wrap="none" when
        // their font metrics differ slightly from Chromium's.
        x: x + t.x * scale,
        y: y + t.y * scale,
        w: Math.min(frame.w - t.x, t.w * 1.1 + 4) * scale,
        h: t.h * scale,
        margin: 0,
        paraSpaceAfter: 0,
        paraSpaceBefore: 0,
        valign: 'middle',
        align: 'left',
        wrap: false,
        fit: 'none',
        color: t.color,
        fontFace: t.fontFace,
        fontSize: t.size * scale * 72,
        charSpacing: t.spacing * scale * 72,
        bold: t.bold,
        italic: t.italic,
      })
    progress((i + 1) / frames.length)
  }
  return (await deck.write({ outputType: 'nodebuffer', compression: true })) as Buffer
}

// JSZip encodes string chunks separately, which can split a surrogate pair
// at a chunk boundary. Keep ordinary pages copy-free and encode others once.
function zipText(text: string) {
  return /[\uD800-\uDBFF]/.test(text) ? Buffer.from(text) : text
}

// Keep compression demand-driven. A slow destination pauses the compressor
// and closing the window stops it without accumulating the entire archive.
function archiveStream(zip: JSZip, progress: Progress) {
  const source = zip.generateInternalStream({
    type: 'nodebuffer',
    streamFiles: true,
    compression: 'DEFLATE',
  })
  const output = new Readable({
    read() {
      source.resume()
    },
    destroy(error, done) {
      source.pause()
      done(error)
    },
  })
  let last = 0
  source.on('data', (chunk, { percent }) => {
    // JSZip schedules resumes on the next tick, possibly after a cancel.
    if (output.destroyed) return source.pause()
    if (!output.push(chunk)) source.pause()
    // Avoid thousands of native Dock updates on media-heavy bundles.
    const step = Math.floor(percent)
    if (step > last) {
      last = step
      try {
        progress(step / 100)
      } catch (error) {
        output.destroy(error instanceof Error ? error : Error('Could not update export progress.'))
      }
    }
  })
  source.on('error', (error) => output.destroy(error))
  source.on('end', () => output.push(null))
  return output
}

const linked = /\sdata-go\s*=/i
// Keep the design dimensions on round trips without constraining a browser's
// viewport or adding any private project metadata to the shared page.
function portableHTML({ w, h, html }: Frame, page = html) {
  return page.replace(/<head\b[^>]*>/i, '$&<meta name="sorolla-size" content="' + w + 'x' + h + '">')
}

async function bundlePages(job: ExportJob, progress: Progress, signal?: AbortSignal, view?: Reader) {
  const zip = new JSZip()
  if (job.handoff) {
    zip.file('IMPLEMENTATION.md', zipText(job.handoff.markdown))
    zip.file('design.json', zipText(JSON.stringify(job.handoff.manifest, null, 2)))
  }
  const { frames } = job
  for (const [i, frame] of frames.entries()) {
    signal?.throwIfAborted()
    const html =
      view && linked.test(frame.html)
        ? await view.call(render.linkScreens, frames.length, frame.html)
        : frame.html
    zip.file(screenPath(i), zipText(portableHTML(frame, html)))
    if (view) progress((i + 1) / frames.length / 2)
  }
  return archiveStream(zip, view ? (fraction) => progress((1 + fraction) / 2) : progress)
}

async function renderData(job: ExportJob, progress: Progress, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const { frames = [], format, duration } = job
  if (format === 'claude') {
    const zip = new JSZip()
    for (const { path, text, data } of job.files!)
      zip.file(path, text === undefined ? data! : zipText(text), {
        base64: text === undefined,
        createFolders: false,
      })
    return archiveStream(zip, progress)
  }
  const first = frames[0]
  if (format === 'html') return Buffer.from(portableHTML(first))
  // Static HTML ZIP bundles without interactive data-go links need no Chromium window.
  if (format === 'zip' && !frames.some((f) => linked.test(f.html)))
    return bundlePages(job, progress, signal)
  const window = exportWindow()
  const view = reader(window, format !== 'zip', format !== 'zip' && format !== 'webm', format === 'webm')
  const wc = window.webContents
  let failRender!: (err: Error) => void
  const aborted = new Promise<never>((_, reject) => {
    failRender = reject
  })
  const onGone = () => failRender(Error('The export renderer stopped unexpectedly. Try exporting again.'))
  const onAbort = () => failRender(Error('Export cancelled.'))
  const timeoutMs = Math.max(120_000, frames.length * 15_000)
  const timer = setTimeout(
    () => failRender(Error('Export timed out. Try exporting fewer frames or smaller assets.')),
    timeoutMs,
  )
  wc.once('render-process-gone', onGone)
  signal?.addEventListener('abort', onAbort, { once: true })
  const work = async () => {
    if (format !== 'zip') wc.debugger.attach()
    await wc.loadURL(host)
    if (format === 'zip') return bundlePages(job, progress, signal, view)
    if (format === 'pdf') {
      const pdf = await PDFDocument.create()
      pdf.setCreator('Sorolla')
      for (const f of frames) {
        signal?.throwIfAborted()
        await view.show(f)
        // Chromium enforces a minimum 1-inch PDF page dimension.
        const page = await wc.printToPDF({
          printBackground: true,
          pageSize: { width: Math.max(1, f.w / 96), height: Math.max(1, f.h / 96) },
          preferCSSPageSize: true,
          pageRanges: '1',
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        })
        const source = await PDFDocument.load(page)
        const [copy] = await pdf.copyPages(source, [0])
        pdf.addPage(copy)
        progress(pdf.getPageCount() / frames.length)
      }
      return Buffer.from(await pdf.save())
    }
    if (format === 'pptx') return await makeSlides(view, frames, progress)
    await view.show(first)
    if (format === 'webm') return await makeVideo(view, first, duration, progress)
    return Buffer.from(await view.screenshot(), 'base64')
  }
  try {
    return await Promise.race([work(), aborted])
  } finally {
    clearTimeout(timer)
    wc.removeListener('render-process-gone', onGone)
    signal?.removeEventListener('abort', onAbort)
    if (!window.isDestroyed()) window.destroy()
  }
}

export async function renderExport(job: ExportJob, progress: Progress = () => {}, signal?: AbortSignal) {
  validate(job)
  const data = await renderData(job, progress, signal)
  return Buffer.isBuffer(data) ? data : Buffer.concat(await data.toArray({ signal }))
}

async function revision(path: string) {
  try {
    const { dev, ino, ctimeNs } = await lstat(path, { bigint: true })
    return [dev, ino, ctimeNs].join('-')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}
export async function exportFile(win: BrowserWindow, job: ExportJob) {
  validate(job)
  const { format } = job
  const type = format === 'claude' ? 'zip' : format
  const name =
    job.name
      .replace(/[\x00-\x1f/:\\]/g, '-')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 100) || 'Design'
  const { filePath, canceled } = await dialog.showSaveDialog(win, {
    title: 'Export ' + formats[format],
    defaultPath: name + '.' + type,
    filters: [{ name: formats[format], extensions: [type] }],
  })
  if (canceled || !filePath) return
  if (extname(filePath).toLowerCase() !== '.' + type)
    throw Error('Choose a file with the .' + type + ' extension.')
  const before = await revision(filePath)
  const temp = join(dirname(filePath), '.sorolla-' + randomUUID())
  const progress: Progress = (fraction) => {
    if (!win.isDestroyed()) win.setProgressBar(fraction)
  }
  const ctl = new AbortController()
  const onClosed = () => ctl.abort()
  win.once('closed', onClosed)
  try {
    progress(0)
    const output = await renderData(job, progress, ctl.signal)
    if (win.isDestroyed()) return
    await writeFile(temp, output, { flag: 'wx', flush: true, mode: 0o600, signal: ctl.signal })
    if ((await revision(filePath)) !== before)
      throw Error('The destination changed during export. Choose a new filename to keep both copies.')
    ctl.signal.throwIfAborted()
    await rename(temp, filePath)
  } finally {
    win.removeListener('closed', onClosed)
    progress(-1)
    await rm(temp, { force: true })
  }
  return filePath
}
