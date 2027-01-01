import { app, systemPreferences } from 'electron'
import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { dirname, extname, isAbsolute, join } from 'node:path'
import { release } from 'node:os'
import { createInterface } from 'node:readline'

const denied = 'Allow Sorolla in System Settings → Privacy & Security → Microphone, then reopen Sorolla.'
const cancelled = 'Dictation cancelled.'
const formats = new Set(['.wav', '.mp3', '.m4a', '.aiff', '.aif', '.caf'])
let active: AbortController | undefined
let finishRecording: (() => void) | undefined

export function cancelDictation(discard: boolean): void {
  if (!discard && finishRecording) finishRecording()
  else active?.abort(Error(cancelled))
}

// Only pass a path chosen by the host's native file dialog. Never accept a path
// or a binary name supplied by the renderer.
export async function startDictation(
  callback: (text: string) => void,
  path?: string,
  locale = '',
): Promise<string> {
  if (active) throw Error('An audio session is already running.')
  if (process.platform !== 'darwin' || Number(release().split('.')[0]) < 25)
    throw Error('On-device transcription requires macOS 26 or newer.')
  if (typeof locale !== 'string' || (locale && !/^[a-z]{2,3}(?:[-_][a-z0-9]{2,8}){0,3}$/i.test(locale)))
    throw Error('Choose a supported spoken language.')
  if (path !== undefined) {
    if (!isAbsolute(path) || !formats.has(extname(path).toLowerCase()))
      throw Error('Choose a WAV, AIFF, CAF, MP3 or M4A audio file.')
    let info
    try {
      info = statSync(path)
    } catch {
      throw Error('The audio file is unavailable. Choose it again.')
    }
    if (!info.isFile() || info.size > 100 * 1024 * 1024) throw Error('Choose an audio file up to 100 MB.')
  }
  const binary = join(app.isPackaged ? dirname(process.execPath) : __dirname, 'SorollaDictate')
  try {
    accessSync(binary, constants.X_OK)
  } catch {
    throw Error('The local dictation helper is missing. Rebuild or reinstall Sorolla.')
  }
  const session = new AbortController()
  active = session
  try {
    if (path === undefined) {
      if (!(await systemPreferences.askForMediaAccess('microphone'))) throw Error(denied)
      session.signal.throwIfAborted()
    }
    return await new Promise<string>((resolve, reject) => {
      const args = path === undefined ? ['--mic', locale] : ['--file', path, locale]
      const child = spawn(binary, args, {
        stdio: ['pipe', 'pipe', 'ignore'],
        shell: false,
        env: {
          HOME: process.env.HOME,
          USER: process.env.USER,
          TMPDIR: process.env.TMPDIR,
          LANG: process.env.LANG,
          PATH: '/usr/bin:/bin',
        },
      })
      const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
      let final = '',
        failure = '',
        finished = false
      const stop = () => {
        child.kill('SIGKILL')
      }
      session.signal.addEventListener('abort', stop, { once: true })
      const timeout = () => session.abort(Error('Transcription timed out. Try a shorter recording.'))
      let timer = setTimeout(timeout, 600000)
      if (path === undefined) {
        const finish = () => {
          if (finished) return
          finished = true
          clearTimeout(timer)
          timer = setTimeout(timeout, 20000)
          child.stdin.end('finish\n')
        }
        finishRecording = finish
        clearTimeout(timer)
        timer = setTimeout(finish, 240000)
      } else child.stdin.end()
      child.stdin.on('error', () => {})
      child.on('error', () => {
        failure = 'Could not start the local speech helper. Rebuild or reinstall Sorolla.'
      })
      lines.on('line', (row) => {
        if (session.signal.aborted) return
        try {
          const { event, text } = JSON.parse(row)
          if (typeof text !== 'string' || text.length > 100000) throw Error()
          if (event === 'partial') callback(text)
          if (event === 'final') final = text.trim()
          if (event === 'error') failure = text
        } catch {
          session.abort(Error('Could not read the local transcript. Please try again.'))
        }
      })
      child.once('close', (code) => {
        clearTimeout(timer)
        session.signal.removeEventListener('abort', stop)
        if (session.signal.aborted) reject(session.signal.reason)
        else if (failure || code !== 0 || !final)
          reject(Error(failure || 'No transcript was returned. Check your audio source and language.'))
        else resolve(final)
      })
    })
  } finally {
    active = undefined
    finishRecording = undefined
  }
}
