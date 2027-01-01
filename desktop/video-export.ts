import { app, dialog, type BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants, lstatSync } from 'node:fs'
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { promisify } from 'node:util'
import type { State } from '../src/model'
import type { LocalMedia, VideoEditRequest, VideoExport } from '../src/media-types'
import { readGenerated, saveMedia } from './media'
import { validateEdit, VideoEditError } from '../src/validate-film'
import { exportFormats, isAudioOutput, outputBits, validOutput } from '../src/video-output'

const MiB = 1024 * 1024
const invalid = 'Check video, audio layers and text timing before exporting.'
const invalidEdit = 'Check the clip, cut times and replacement colors.'
const existing = 'Choose a new file name to keep the original recording.'
const errors: Record<number, string> = {
  10: 'The original video is unreadable. Import it again.',
  11: 'An audio layer falls outside the available recording.',
  12: 'Check the text layer and its start time.',
  13: 'Could not render this mix. Check the clips and available disk space.',
  14: invalidEdit,
  15: 'This edit exceeds 60 MB. Try a shorter range.',
  16: 'This video has no sound to export.',
  17: 'This GIF is too long. Choose a smaller size or a lower frame rate.',
}
class ExportError extends Error {}
const bounded = (n: number, max = 86400) => Number.isFinite(n) && n >= 0 && n <= max
const uuid = (id: string) => typeof id === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(id)

async function activeWorkspace() {
  const db: State = JSON.parse(await readFile(join(app.getPath('userData'), 'studio.json'), 'utf8'))
  return db.projects.flatMap((p) => p.workspaces).find((s) => s.id === db.current)
}

async function validate(request: VideoExport) {
  if (
    !request ||
    !uuid(request.id) ||
    !bounded(request.sourceVolume ?? 1, 1) ||
    (request.name !== undefined && typeof request.name !== 'string') ||
    (request.output !== undefined && !validOutput(request.output)) ||
    (request.sourceMuted !== undefined && typeof request.sourceMuted !== 'boolean')
  )
    throw new ExportError(invalid)
  const { mix = [], overlays = [], clips, sourceAudio, adjust } = request
  if (!Array.isArray(mix) || !Array.isArray(overlays) || mix.length > 8 || overlays.length > 24)
    throw new ExportError(invalid)
  if (clips !== undefined && (!Array.isArray(clips) || clips.length === 0 || clips.length > 32))
    throw new ExportError(invalid)
  if (sourceAudio !== undefined && (!Array.isArray(sourceAudio) || sourceAudio.length > 32))
    throw new ExportError(invalid)
  if (adjust !== undefined) {
    if (
      !adjust ||
      typeof adjust !== 'object' ||
      !Number.isFinite(adjust.brightness) ||
      adjust.brightness < -0.5 ||
      adjust.brightness > 0.5 ||
      !Number.isFinite(adjust.contrast) ||
      adjust.contrast < 0.25 ||
      adjust.contrast > 2 ||
      !Number.isFinite(adjust.saturation) ||
      adjust.saturation < 0 ||
      adjust.saturation > 2 ||
      !Number.isFinite(adjust.exposure) ||
      adjust.exposure < -1 ||
      adjust.exposure > 1
    )
      throw new ExportError(invalid)
  }
  const w = await activeWorkspace()
  const jobs = w?.media?.filter((j) => j.design === w.active && j.stage === 'ready') ?? []
  if (!jobs.some((j) => j.id === request.id && j.kind === 'video'))
    throw new ExportError('Reopen the original video project before exporting.')
  for (const clip of clips ?? []) {
    if (
      !clip ||
      !uuid(clip.source) ||
      !bounded(clip.start) ||
      !bounded(clip.trim) ||
      !bounded(clip.duration) ||
      clip.duration === 0 ||
      !jobs.some((j) => j.id === clip.source && j.kind === 'video')
    )
      throw new ExportError(invalid)
  }
  for (const block of sourceAudio ?? []) {
    if (
      !block ||
      !bounded(block.volume, 1) ||
      typeof block.muted !== 'boolean' ||
      !bounded(block.start) ||
      !bounded(block.trim) ||
      !bounded(block.duration) ||
      block.duration === 0
    )
      throw new ExportError(invalid)
  }
  for (const layer of mix) {
    if (
      !layer ||
      !uuid(layer.source) ||
      !bounded(layer.volume, 1) ||
      typeof layer.muted !== 'boolean' ||
      !bounded(layer.start) ||
      !bounded(layer.trim) ||
      !bounded(layer.duration) ||
      layer.duration === 0 ||
      !jobs.some((j) => j.id === layer.source && ['speech', 'sound', 'music'].includes(j.kind))
    )
      throw new ExportError(invalid)
  }
  let total = 0
  for (const overlay of overlays) {
    if (
      !overlay ||
      !bounded(overlay.start) ||
      !bounded(overlay.end) ||
      overlay.end <= overlay.start ||
      typeof overlay.data !== 'string' ||
      overlay.data.length > 4 * MiB + 32 ||
      !overlay.data.startsWith('data:image/png;base64,')
    )
      throw new ExportError(invalid)
    total += overlay.data.length
  }
  if (total > 34 * MiB) throw new ExportError('Use fewer text layers for this export.')
}

async function prepare(dir: string, source: VideoExport, edits?: VideoEditRequest) {
  const { output } = source
  const silent = output?.format === 'gif' || output?.sound === false
  const request: VideoExport = {
    ...source,
    ...(silent && { sourceMuted: true, sourceAudio: [], mix: [] }),
    ...(output && isAudioOutput(output) && { overlays: [] }),
  }
  const put = (name: string, data: Buffer | string) =>
    writeFile(join(dir, name), data, { flag: 'wx', mode: 0o600 })
  const media = async (id: string, name: string, audio: boolean) => {
    const data = readGenerated(id)
    const header = data.slice(0, data.indexOf(','))
    const mp3 = header === 'data:audio/mpeg;base64'
    if (audio ? !mp3 && header !== 'data:audio/mp4;base64' : header !== 'data:video/mp4;base64')
      throw new ExportError(invalid)
    const bytes = Buffer.from(data.slice(header.length + 1), 'base64')
    if (
      !bytes.length ||
      bytes.length > 60 * MiB ||
      (!mp3 && bytes.toString('latin1', 4, 8) !== 'ftyp') ||
      (mp3 && bytes.toString('latin1', 0, 3) !== 'ID3' && !(bytes[0] === 255 && (bytes[1] & 0xe6) === 0xe2))
    )
      throw new ExportError(invalid)
    await put(name + (audio ? (mp3 ? '.mp3' : '.m4a') : '.mp4'), bytes)
    return mp3
  }
  await media(request.id, 'base', false)
  const videoFiles = new Map<string, string>([[request.id, 'base.mp4']])
  const clips = request.clips
    ? await Promise.all(
        request.clips
          .filter((clip) => !clip.hidden)
          .map(async (clip) => {
            let filename = videoFiles.get(clip.source)
            if (!filename) {
              const name = 'video-' + videoFiles.size
              await media(clip.source, name, false)
              filename = name + '.mp4'
              videoFiles.set(clip.source, filename)
            }
            return { file: filename, start: clip.start, trim: clip.trim, duration: clip.duration }
          }),
      )
    : undefined
  const sourceAudio = request.sourceAudio
    ? request.sourceAudio
        .filter((block) => !block.muted && block.volume > 0)
        .map(({ start, trim, duration, volume }) => ({ start, trim, duration, volume }))
    : undefined
  const layers = []
  for (const { source, start, trim, duration, volume, muted } of request.mix ?? []) {
    if (muted || !volume) continue
    const mp3 = await media(source, 'audio-' + layers.length, true)
    layers.push({ mp3, start, trim, duration, volume })
  }
  const captions = []
  for (const { start, end, data } of request.overlays ?? []) {
    const bytes = Buffer.from(data.slice('data:image/png;base64,'.length), 'base64')
    if (
      bytes.length < 45 ||
      bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
      bytes.toString('latin1', 12, 16) !== 'IHDR'
    )
      throw new ExportError(invalid)
    const width = bytes.readUInt32BE(16),
      height = bytes.readUInt32BE(20)
    if (!width || !height || Math.max(width, height) > 1920 || Math.min(width, height) > 1080)
      throw new ExportError(invalid)
    await put('caption-' + captions.length + '.png', bytes)
    captions.push({ start, end })
  }
  await put(
    'mix.json',
    JSON.stringify({
      volume: request.sourceMuted ? 0 : (request.sourceVolume ?? 1),
      clips,
      sourceAudio,
      adjust: request.adjust,
      layers,
      captions,
      track: edits?.track,
      keep: edits?.keep,
      recolor: edits?.recolor,
      output: output && {
        format: output.format,
        codec: output.codec,
        side: output.side,
        fps: output.fps,
        bits: outputBits(output),
      },
    }),
  )
}

type RenderOptions = { signal?: AbortSignal; extension?: string; progress?: (fraction: number) => void }
async function render(dir: string, { signal, extension, progress }: RenderOptions = {}) {
  const helper = join(
    __dirname,
    basename(__dirname) === 'dist' ? 'SorollaExportVideo' : '../../MacOS/SorollaExportVideo',
  )
  const task = promisify(execFile)(helper, [], {
    signal,
    cwd: dir,
    env: { PATH: '/usr/bin:/bin', HOME: dir, TMPDIR: dir },
    timeout: extension ? 1_800_000 : 600_000,
    killSignal: 'SIGKILL',
    maxBuffer: 65536,
  })
  // The helper writes one fraction per line, then the finished duration.
  if (progress)
    task.child.stdout?.on('data', (chunk) => {
      const at = String(chunk).match(/progress ([\d.]+)\n(?!.*progress)/s)
      if (at) progress(Math.min(1, Number(at[1])))
    })
  const { stdout } = await task.catch((e) => {
    if (signal?.aborted) throw new ExportError('Video edit stopped.')
    if (e.code === 'ENOENT')
      throw new ExportError('Video export unavailable. Rebuild or reinstall Sorolla.')
    if (e.killed) throw new ExportError('Video export timed out. Use a shorter clip.')
    throw new ExportError(errors[e.code] ?? errors[13])
  })
  const file = join(dir, 'movie.' + (extension ?? 'mp4'))
  const result = await stat(file)
  if (!result.isFile() || result.size <= 0 || result.size > (extension ? 32768 : 512) * MiB)
    throw new ExportError(errors[13])
  return { file, size: result.size, duration: Number(stdout.trim().split('\n').at(-1)) }
}

async function activeVideo(id: string) {
  const w = await activeWorkspace()
  const videos = w?.media?.filter((j) => j.design === w.active) ?? []
  const job = videos.find((j) => j.id === id)
  if (
    !w ||
    !w.data.designs.some((d) => d.id === w.active && d.kind === 'video') ||
    (w.activeVideo?.[w.active] ?? videos[0]?.id) !== id ||
    job?.stage !== 'ready' ||
    job.kind !== 'video'
  )
    throw new ExportError('Reopen the original clip before editing.')
  return { workspace: w.id, design: w.active, name: job.local?.name }
}

// Keep edits as a separate video take. Caption and mix layers remain editable
// in the renderer, so this pass only cuts or recolors the source recording.
export async function renderVideoEdit(
  request: VideoEditRequest,
  signal?: AbortSignal,
): Promise<LocalMedia> {
  let dir: string | undefined
  try {
    validateEdit(request)
    const source = await activeVideo(request.id)
    signal?.throwIfAborted()
    dir = await mkdtemp(join(tmpdir(), 'sorolla-video-'))
    await prepare(dir, { id: request.id }, request)
    const { file, size, duration } = await render(dir, { signal })
    if (size > 60 * MiB) throw new ExportError(errors[15])
    if (!bounded(duration) || !duration) throw new ExportError(errors[13])
    const bytes = await readFile(file)
    const current = await activeVideo(request.id)
    if (source.workspace !== current.workspace || source.design !== current.design)
      throw new ExportError('The selected video changed. Return to the original and try again.')
    signal?.throwIfAborted()
    const id = randomUUID()
    await saveMedia(id, 'data:video/mp4;base64,' + bytes.toString('base64'))
    const base = (source.name ?? 'Clip').replace(/\.(mp4|mov|m4v)$/i, '').slice(0, 100)
    return { id, name: base + ' edit.mp4', kind: 'video', duration, size, converted: true }
  } catch (error) {
    if (signal?.aborted) throw new ExportError('Video edit stopped.')
    if (error instanceof ExportError || error instanceof VideoEditError) throw error
    throw Error('Could not edit this video. Check the original and available disk space.')
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}

export async function exportVideo(
  win: BrowserWindow,
  request: VideoExport,
  { signal, progress }: Pick<RenderOptions, 'signal' | 'progress'> = {},
) {
  let dir: string | undefined
  try {
    await validate(request)
    const { label, extension } = exportFormats[request.output?.format ?? 'mp4']
    const audio = request.output && isAudioOutput(request.output)
    const name =
      request.name
        ?.replace(/[^\p{L}\p{N} _.-]/gu, '')
        .replace(/^\.+/, '')
        .trim()
        .slice(0, 100) || 'Sorolla mix'
    const result = await dialog.showSaveDialog(win, {
      title: audio ? 'Export audio' : 'Export video',
      defaultPath: name + '.' + extension,
      filters: [
        { name: label + (audio ? ' audio' : extension === 'gif' ? '' : ' video'), extensions: [extension] },
      ],
    })
    if (result.canceled || !result.filePath) return false
    const destination = result.filePath
    if (extname(destination).toLowerCase() !== '.' + extension)
      throw new ExportError('Use a name that ends in .' + extension + '.')
    if (lstatSync(destination, { throwIfNoEntry: false })) throw new ExportError(existing)
    progress?.(0)
    dir = await mkdtemp(join(tmpdir(), 'sorolla-video-'))
    await prepare(dir, request)
    if (signal?.aborted) return false
    const movie = await render(dir, { signal, progress, extension: request.output && extension })
    if (signal?.aborted) return false
    // Keep the original and refuse a replacement even if another file appears
    // while the render is in progress.
    await copyFile(movie.file, destination, constants.COPYFILE_EXCL)
    return { path: destination, size: movie.size }
  } catch (error) {
    if (signal?.aborted) return false
    if (error instanceof ExportError) throw error
    if ((error as NodeJS.ErrnoException)?.code === 'EEXIST') throw new ExportError(existing)
    throw Error(errors[13])
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
