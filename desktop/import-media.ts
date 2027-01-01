import { dialog, type BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants, createWriteStream } from 'node:fs'
import { lstat, mkdtemp, open, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { saveMedia } from './media'

const video = ['mp4', 'mov', 'm4v']
const extensions = [...video, 'mp3', 'm4a', 'wav']
const mime = { mp4: 'video/mp4', mp3: 'audio/mpeg', m4a: 'audio/mp4' }
const MiB = 1024 * 1024
const invalid = 'Choose a playable MP4, MOV, M4V, MP3, M4A or WAV file.'
const tooLarge = 'The playback copy exceeds 60 MB. Trim the clip and try again.'
const errors: Record<number, string> = {
  10: invalid,
  11: 'Choose a recording without copy protection.',
  12: tooLarge,
  13: 'Could not convert this recording. Try an H.264 MP4 or AAC audio file.',
}
class MediaError extends Error {}

function matchesContainer(header: Buffer, ext: string) {
  const box = header.toString('latin1', 4, 8)
  if (ext === 'mp3')
    return header.toString('latin1', 0, 3) === 'ID3' || (header[0] === 255 && (header[1] & 0xe6) === 0xe2)
  if (ext === 'wav')
    return header.toString('latin1', 0, 4) === 'RIFF' && header.toString('latin1', 8, 12) === 'WAVE'
  return box === 'ftyp' || (ext === 'mov' && ['wide', 'mdat', 'free', 'moov'].includes(box))
}

// Hold the selected file open for the entire bounded copy. The native codec
// helper only sees the snapshot, never the source directory or its contents.
async function snapshot(path: string, dest: string, ext: string) {
  const before = await lstat(path)
  if (!before.isFile()) throw new MediaError(invalid)
  if (before.size > 300 * MiB) throw new MediaError('Choose a clip up to 300 MB.')
  const source = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await source.stat()
    const header = Buffer.alloc(12)
    if (
      !info.isFile() ||
      before.ino !== info.ino ||
      before.dev !== info.dev ||
      before.size !== info.size ||
      (await source.read(header, 0, header.length, 0)).bytesRead !== header.length ||
      !matchesContainer(header, ext)
    )
      throw new MediaError(invalid)
    await pipeline(
      source.createReadStream({ start: 0, end: info.size - 1, autoClose: false }),
      createWriteStream(dest, { flags: 'wx', mode: 0o600 }),
    )
    const after = await source.stat()
    if (
      info.size !== after.size ||
      info.mtimeMs !== after.mtimeMs ||
      (await lstat(dest)).size !== info.size
    )
      throw new MediaError('The recording changed during import. Try again after it finishes saving.')
  } finally {
    await source.close()
  }
}

async function prepare(dir: string, ext: string) {
  const helper = join(
    __dirname,
    basename(__dirname) === 'dist' ? 'SorollaImportMedia' : '../../MacOS/SorollaImportMedia',
  )
  const { stdout } = await promisify(execFile)(helper, [ext], {
    cwd: dir,
    env: { PATH: '/usr/bin:/bin', HOME: dir, TMPDIR: dir },
    timeout: 180_000,
    killSignal: 'SIGKILL',
    maxBuffer: 16_384,
  }).catch((e) => {
    if (e.code === 'ENOENT') throw new MediaError('Media import unavailable. Rebuild or reinstall Sorolla.')
    if (e.killed) throw new MediaError('Import timed out. Try a shorter clip.')
    throw new MediaError(errors[e.code] ?? invalid)
  })
  const result = JSON.parse(stdout) as { format: keyof typeof mime; duration: number; converted: boolean }
  const { format, duration, converted } = result
  if (
    !Object.hasOwn(mime, format) ||
    video.includes(ext) !== (format === 'mp4') ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    typeof converted !== 'boolean'
  )
    throw new MediaError(invalid)
  return result
}

export async function importMedia(win: BrowserWindow) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Import video or audio',
    buttonLabel: 'Import',
    filters: [{ name: 'Video and audio', extensions }],
    properties: ['openFile', 'noResolveAliases'],
  })
  if (canceled || !filePaths.length) return
  const path = filePaths[0]
  const ext = extname(path).slice(1).toLowerCase()
  if (!extensions.includes(ext)) throw Error(invalid)
  const dir = await mkdtemp(join(tmpdir(), 'sorolla-import-'))
  try {
    const source = join(dir, 'source.' + ext)
    await snapshot(path, source, ext)
    const { format, duration, converted } = await prepare(dir, ext)
    const playback = converted ? join(dir, 'playback.' + format) : source
    const stat = await lstat(playback)
    if (!stat.isFile() || !stat.size) throw new MediaError(invalid)
    if (stat.size > 60 * MiB) throw new MediaError(tooLarge)
    const bytes = await readFile(playback)
    if (!matchesContainer(bytes, format)) throw new MediaError(invalid)
    const id = randomUUID()
    await saveMedia(id, 'data:' + mime[format] + ';base64,' + bytes.toString('base64'))
    const name = basename(path).replace(/[\p{Cc}\p{Bidi_Control}]/gu, '')
    const kind: 'video' | 'speech' = format === 'mp4' ? 'video' : 'speech'
    return { id, kind, name, size: bytes.length, duration, converted }
  } catch (e) {
    if (e instanceof MediaError) throw e
    throw Error('Could not import this recording. Check file access and available disk space.')
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
