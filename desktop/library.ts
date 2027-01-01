import type { State } from '../src/model'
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

function records(value: unknown) {
  return (
    Array.isArray(value) && value.every((item) => item && typeof item === 'object' && !Array.isArray(item))
  )
}

function readable(data: string): State | undefined {
  let state: State
  try {
    state = JSON.parse(data)
  } catch {
    return undefined
  }
  // Never downgrade a library from a newer release by restoring an older backup.
  if (state?.version > 1) throw Error('Open this library with a newer version of Sorolla.')
  if (state?.version !== 1 || typeof state.current !== 'string' || !Array.isArray(state.projects)) return
  // Startup resolves the selected chat and migrates designs across *all*
  // folders. Check those containers before accepting the main file or
  // rotating the backup. Older project records can omit optional fields.
  if (state.systems != null && !records(state.systems)) return
  let selected = false
  for (const project of state.projects) {
    if (!Array.isArray(project?.workspaces)) return
    for (const w of project.workspaces) {
      if (typeof w?.id !== 'string') return
      if (w.versions != null && !records(w.versions.items)) return
      if (w.id === state.current) selected = true
      if (
        !Array.isArray(w.data?.assets) ||
        !Array.isArray(w.data?.designs) ||
        !w.data.designs.length ||
        w.data.designs.some(
          (d) =>
            !Array.isArray(d?.frames) ||
            !d.frames.length ||
            d.frames.some((f) => typeof f?.html !== 'string' || !Array.isArray(f.pins)),
        ) ||
        !Array.isArray(w.chats) ||
        w.chats.some((c) => !Array.isArray(c?.messages)) ||
        typeof w.thread !== 'string' ||
        !w.chats.some((c) => c.id === w.thread)
      )
        return
    }
  }
  return selected ? state : undefined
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
export function loadLibrary(
  file: string,
  now = Date.now(),
): { data: string | null; damaged?: string; state?: State } {
  const backup = file + '.bak'
  const main = existsSync(file) ? readFileSync(file, 'utf8') : undefined
  if (main !== undefined) {
    const state = readable(main)
    if (state) return { data: main, state }
  }
  const saved = existsSync(backup) ? readFileSync(backup, 'utf8') : undefined
  if (main === undefined && saved === undefined) return { data: null }
  const state = saved !== undefined ? readable(saved) : undefined
  if (saved === undefined || !state)
    throw Error('Your library file is damaged and there is no usable backup. The files are kept in ' + file)
  let damaged: string | undefined
  if (main !== undefined) {
    try {
      damaged = preserve(file, '-damaged-' + now)
    } catch (error) {
      // A full disk must not prevent recovery from a good backup.
      if ((error as NodeJS.ErrnoException).code !== 'ENOSPC') throw error
    }
  }
  atomicCopy(backup, file)
  return { data: saved, damaged, state }
}

const marker = '"samplesRemoved":'
const settled = new Set<string>()

// Each save replaces the previous backup, so an ordinary .bak only survives one
// edit. Before untouched samples leave a library, keep a copy no save overwrites.
function keepOriginal(file: string) {
  // A quote inside saved text is escaped, so this only matches the real field.
  if (readFileSync(file, 'utf8').includes(marker)) return
  preserve(file, '.before-cleanup')
}

function preserve(file: string, suffix: string) {
  const base = file.replace(/\.json$/, '') + suffix
  for (let n = 1; ; n++) {
    const path = base + (n > 1 ? '-' + n : '') + '.json'
    try {
      copyFileSync(file, path, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL)
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

/** Replace the library atomically. If a copy fails, the current file stays. */
export function saveLibrary(file: string, data: string) {
  const state = readable(data)
  if (!state) throw Error('Invalid project data')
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
    renameSync(temp, file)
    settled.add(file)
    return state
  } finally {
    rmSync(temp, { force: true })
  }
}
