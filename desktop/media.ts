import { app, dialog, safeStorage, type BrowserWindow } from 'electron'
import { constants, existsSync, lstatSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { link, lstat, mkdir, open, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  changedImageAccount,
  durationFor,
  maxPrompt,
  parseMedia,
  type MediaRequest,
} from '../src/media-types'
import { apiImage } from './api-image'
import { generateImage } from './image-generation'
import { generateEleven } from './eleven-media'

const directory = () => join(app.getPath('userData'), 'Media')
const secret = () => join(app.getPath('userData'), 'eleven.enc')
function file(id: string) {
  if (typeof id !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(id))
    throw Error('Invalid media identifier.')
  return join(directory(), id + '.asset')
}
// A saved key takes precedence, even when locked. Never silently charge a
// different account or block a coding session on an optional connector.
export function elevenAccount() {
  if (!existsSync(secret())) {
    const key = process.env.ELEVENLABS_API_KEY || ''
    return { source: key ? 'environment' : '', key } as const
  }
  try {
    const key = safeStorage.decryptString(readFileSync(secret()))
    if (key) return { source: 'saved', key } as const
  } catch {
    // Keep the encrypted file intact so unlocking Keychain can restore it.
  }
  return { source: 'locked', key: '' } as const
}
export function storeElevenKey(value: string) {
  if (typeof value !== 'string' || value.length > 512 || /\s/.test(value))
    throw Error('Enter a valid ElevenLabs key.')
  if (!value) {
    if (existsSync(secret())) unlinkSync(secret())
    return
  }
  if (!safeStorage.isEncryptionAvailable()) throw Error('Unlock Keychain to save a key.')
  writeFileSync(secret(), safeStorage.encryptString(value), { mode: 0o600 })
}
export function readGenerated(id: string) {
  const path = file(id)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.size > 80 * 1024 * 1024 + 128)
    throw Error('This media file is missing or unreadable on this Mac.')
  return readFileSync(path, { encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW })
}
// Publish only complete files. A concurrent import or job can never replace an
// existing asset, even if it supplies the same ID.
export async function saveMedia(id: string, data: string) {
  const path = file(id)
  await mkdir(directory(), { recursive: true, mode: 0o700 })
  if (!(await lstat(directory())).isDirectory()) throw Error('Check the local media folder.')
  const tmp = join(directory(), randomUUID() + '.partial')
  const handle = await open(tmp, 'wx', 0o600)
  try {
    await handle.writeFile(data)
    await handle.sync()
    await link(tmp, path)
  } finally {
    await handle.close()
    await unlink(tmp).catch(() => {})
  }
}
export function hydrateMedia(content: string) {
  if (!content.includes('@media(')) return content
  return JSON.stringify(
    JSON.parse(content, (key, value) => {
      if (key !== 'assets' || !Array.isArray(value)) return value
      for (const a of value) {
        if (a?.generated && a.id === 'media-' + a.generated && a.data === '@media(' + a.generated + ')') {
          try {
            a.data = readGenerated(a.generated)
          } catch {
            /* Keep the pointer intact for file recovery. */
          }
        }
      }
      return value
    }),
  )
}
export async function exportGenerated(win: BrowserWindow, id: string) {
  const data = readGenerated(id)
  const ext = new Map([
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/webp', 'webp'],
    ['video/mp4', 'mp4'],
    ['video/webm', 'webm'],
    ['audio/mpeg', 'mp3'],
    ['audio/mp4', 'm4a'],
  ]).get(data.slice(5, data.indexOf(';')))
  if (!ext) throw Error('This media type cannot be saved.')
  const result = await dialog.showSaveDialog(win, {
    title: 'Save media',
    defaultPath: 'Sorolla-' + id.slice(0, 8) + '.' + ext,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  })
  if (result.canceled || !result.filePath) return false
  writeFileSync(result.filePath, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'))
  return true
}
export async function generateMedia(
  id: string,
  request: MediaRequest,
  signal: AbortSignal,
  onJob: (id: string) => void,
  openAIKey: () => string,
  imageProfile?: string,
) {
  const path = file(id)
  const spec = parseMedia(request)
  if (!spec || spec.prompt.length > maxPrompt(spec.kind))
    throw Error('Check the media type and prompt length.')
  if (existsSync(path)) return
  const { kind, prompt } = spec
  const { reference, resume, voice } = request
  if (
    reference !== undefined &&
    (typeof reference !== 'string' ||
      !['image', 'video'].includes(kind) ||
      reference.length > 12_000_000 ||
      !/^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(reference))
  )
    throw Error('Choose a smaller reference image.')
  if (voice && (typeof voice !== 'string' || !/^[\w-]{1,80}$/.test(voice)))
    throw Error('Check the voice ID.')
  if (
    resume !== undefined &&
    (!['video', 'image'].includes(kind) || typeof resume !== 'string' || !/^[\w-]{1,128}$/.test(resume))
  )
    throw Error('Invalid generation job.')
  signal.throwIfAborted()
  let data: string
  if (kind === 'image' && request.imageModel !== 'elevenlabs') {
    const model = request.imageModel ?? 'codex'
    if (model === 'codex' && typeof imageProfile !== 'string') throw Error(changedImageAccount)
    data =
      model === 'codex'
        ? await generateImage(prompt, reference, signal, imageProfile)
        : await apiImage(model, openAIKey(), prompt, reference, signal)
  } else {
    const { source, key } = elevenAccount()
    if (source === 'locked')
      throw Error('Unlock Keychain or replace your ElevenLabs key in Settings → Connectors.')
    if (!key) throw Error('Connect ElevenLabs in Settings → Connectors.')
    data = await generateEleven(kind, prompt, key, signal, {
      duration: durationFor(kind, request.duration),
      voice,
      aspectRatio: request.aspectRatio,
      resolution: request.resolution,
      reference,
      resume,
      onJob,
    })
  }
  signal.throwIfAborted()
  const validPrefix =
    kind === 'image'
      ? /^data:image\/(?:png|jpeg|webp);base64,/.test(data)
      : data.startsWith('data:' + (kind === 'video' ? 'video/mp4' : 'audio/mpeg') + ';base64,')
  if (data.length > 34_000_000 || !validPrefix) throw Error('The provider returned an unsupported file.')
  await saveMedia(id, data)
}
