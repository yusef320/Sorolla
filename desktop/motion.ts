import { motionScore } from '../src/motion-score'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { captureMotion, movieSize, unsupportedMotion, type Frame } from './export'
import { saveMedia } from './media'

const MiB = 1024 * 1024
const unavailable = 'The local movie encoder is unavailable. Rebuild or reinstall Sorolla.'
const failed = 'Could not render this movie. Try a simpler scene or a smaller frame.'
const tooLarge = 'This movie is too large to embed. Use a shorter duration or a smaller frame.'
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/

async function encode(
  dir: string,
  frame: Frame & { score?: unknown },
  count: number,
  signal: AbortSignal,
  progress: (fraction: number) => void,
) {
  const helper = join(
    __dirname,
    basename(__dirname) === 'dist' ? 'SorollaMotion' : '../../MacOS/SorollaMotion',
  )
  const { width, height } = movieSize(frame)
  const score = motionScore(frame.score)
  if (score) await writeFile(join(dir, 'score.json'), JSON.stringify(score))
  const child = spawn(helper, [String(width), String(height), String(count)], {
    cwd: dir,
    env: { PATH: '/usr/bin:/bin', HOME: dir, TMPDIR: dir },
    stdio: ['pipe', 'ignore', 'ignore'],
  })
  const done = new Promise<number | null>((resolve) => {
    child.once('error', () => resolve(-1))
    child.once('close', resolve)
  })
  // A stopped encoder can close the pipe during an outstanding write.
  child.stdin.on('error', () => {})
  const stop = () => {
    child.stdin.destroy()
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    signal.throwIfAborted()
    if (!child.pid) throw Error(unavailable)
    let completed = 0
    progress(0)
    await captureMotion(frame, count, signal, async (sample) => {
      signal.throwIfAborted()
      if (sample.length < 4 || sample.length > 8 * MiB) throw Error(failed)
      // One length-prefixed JPEG at a time. Await each write to bound memory
      // even when H.264 compression runs more slowly than Chromium painting.
      const length = Buffer.allocUnsafe(4)
      length.writeUInt32BE(sample.length)
      await new Promise<void>((resolve, reject) => {
        child.stdin.write(Buffer.concat([length, sample]), (error) =>
          error ? reject(Error(failed)) : resolve(),
        )
      })
      if (++completed % 3 === 0 || completed === count) progress((0.97 * completed) / count)
    })
    child.stdin.end()
    const status = await done
    signal.throwIfAborted()
    if (status !== 0) throw Error(status === -1 ? unavailable : failed)
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
    await done
  }
}

export async function renderMotion(
  id: string,
  frame: Frame & { score?: unknown },
  duration: number,
  signal: AbortSignal,
  progress: (fraction: number) => void,
) {
  if (typeof id !== 'string' || !uuid.test(id)) throw Error('Invalid media identifier.')
  if (!Number.isFinite(duration) || duration < 1 || duration > 30)
    throw Error('Choose a movie duration between 1 and 30 seconds.')
  if (
    !frame ||
    typeof frame.name !== 'string' ||
    typeof frame.html !== 'string' ||
    !frame.html.trim() ||
    Buffer.byteLength(frame.html) > 12 * MiB ||
    ![frame.w, frame.h].every((n) => Number.isInteger(n) && n >= 16 && n <= 1920) ||
    Math.min(frame.w, frame.h) > 1080
  )
    throw Error('Choose a scene up to 1920 × 1080 or 1080 × 1920 with under 12 MB of embedded assets.')
  signal.throwIfAborted()
  const timeout = AbortSignal.timeout(240_000)
  const combined = AbortSignal.any([signal, timeout])
  const dir = await mkdtemp(join(tmpdir(), 'sorolla-motion-'))
  try {
    await encode(dir, frame, Math.ceil(duration * 24), combined, progress)
    const path = join(dir, 'movie.mp4')
    const result = await stat(path)
    if (!result.isFile() || result.size < 32) throw Error(failed)
    if (result.size > 29 * MiB) throw Error(tooLarge)
    const bytes = await readFile(path)
    if (bytes.toString('latin1', 4, 8) !== 'ftyp') throw Error(failed)
    combined.throwIfAborted()
    await saveMedia(id, 'data:video/mp4;base64,' + bytes.toString('base64'))
    progress(1)
  } catch (error) {
    signal.throwIfAborted()
    if (timeout.aborted) throw Error('Movie rendering timed out. Shorten the clip or simplify the scene.')
    if (error instanceof Error && [unavailable, tooLarge, unsupportedMotion].includes(error.message))
      throw error
    throw Error(failed)
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
