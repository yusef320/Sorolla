import { randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs'

const readable = (data: string) => {
  try {
    const state = JSON.parse(data)
    return !!state && typeof state === 'object' && Array.isArray(state.projects) && !!state.projects.length
  } catch {
    return false
  }
}
const copy = (from: string, to: string) => copyFileSync(from, to, constants.COPYFILE_FICLONE)

function atomicCopy(from: string, to: string) {
  const temp = to + '.' + randomUUID() + '.tmp'
  try {
    copy(from, temp)
    renameSync(temp, to)
  } finally {
    rmSync(temp, { force: true })
  }
}

// A damaged library must never block the app while a good backup exists, and
// the next save must never replace that backup with the damaged file.
export function loadLibrary(file: string, now = Date.now()): { data: string | null; damaged?: string } {
  const backup = file + '.bak'
  const main = existsSync(file) ? readFileSync(file, 'utf8') : undefined
  if (main !== undefined && readable(main)) return { data: main }
  const saved = existsSync(backup) ? readFileSync(backup, 'utf8') : undefined
  if (main === undefined && saved === undefined) return { data: null }
  let damaged: string | undefined
  if (main !== undefined) {
    damaged = file.replace(/\.json$/, '') + '-damaged-' + now + '.json'
    try {
      copy(file, damaged)
    } catch {
      // Never let a full disk prevent recovery from a good backup.
      damaged = undefined
    }
  }
  if (saved === undefined || !readable(saved))
    throw Error('Your library file is damaged and there is no usable backup. The files are kept in ' + file)
  atomicCopy(backup, file)
  return { data: saved, damaged }
}

const marker = '"samplesRemoved":'
const settled = new Set<string>()

// Each save replaces the previous backup, so an ordinary .bak only survives one
// edit. Before untouched samples leave a library, keep a copy no save overwrites.
function keepOriginal(file: string) {
  // A quote inside saved text is escaped, so this only matches the real field.
  if (readFileSync(file, 'utf8').includes(marker)) return
  for (let n = 1; ; n++) {
    const copy = file.replace(/\.json$/, '') + '.before-cleanup' + (n > 1 ? '-' + n : '') + '.json'
    try {
      copyFileSync(file, copy, constants.COPYFILE_EXCL)
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

/** Replace the library atomically. If a copy fails, the current file stays. */
export function saveLibrary(file: string, data: string) {
  const state = JSON.parse(data)
  if (state.version !== 1 || !state.projects?.length) throw Error('Invalid project data')
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    const fd = openSync(temp, 'w', 0o600)
    try {
      const bytes = Buffer.from(data)
      for (let at = 0; at < bytes.length;) at += writeSync(fd, bytes, at)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    if (existsSync(file)) {
      if (state.samplesRemoved && !settled.has(file)) keepOriginal(file)
      atomicCopy(file, file + '.bak')
    }
    settled.add(file)
    renameSync(temp, file)
    return state
  } finally {
    rmSync(temp, { force: true })
  }
}
