import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import type { Project, State } from '../src/model'

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const signature = (data: string) => Buffer.byteLength(data) + '-' + hash(data)
const key = (path: string, area = 'personal') => hash(JSON.stringify([path, area]))

// Only designs and their visual dependencies belong in a checkout. Chats,
// provider settings, undo history and pending jobs stay in the local library.
function snapshot(p: Project) {
  return JSON.stringify({
    version: 1,
    brand: p.brand,
    workspaces: p.workspaces.map(({ name, data, active, projectSystem }) => ({
      name,
      data,
      active,
      projectSystem,
    })),
  })
}

function replace(file: string, data: string) {
  const temp = file + '.' + randomUUID()
  try {
    writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true })
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}

// A chat-only edit has the same snapshot digest even if another program
// replaced the project file. Only skip the full receipt check while the
// original file is still in place and unchanged.
function fileStamp(file: string) {
  const stat = lstatSync(file, { bigint: true, throwIfNoEntry: false })
  if (!stat?.isFile() || stat.nlink !== 1n) return
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('-')
}

// A checkout can contain arbitrary files. Only reopen snapshots this profile
// wrote for this exact directory and workspace. Never overwrite foreign data.
export function projectFiles(home: string) {
  const previous = new Map<string, { digest: string; stamp: string }>()
  function location(path: string, area = 'personal') {
    if (realpathSync(path) !== path) throw Error('Project folder moved.')
    const name = area === 'personal' ? 'sorolla.json' : 'sorolla-' + hash(area).slice(0, 16) + '.json'
    const id = key(path, area)
    // Keep approval for the selected directory separate from the file digest.
    // Earlier versions stored their snapshot receipt at the approval path.
    return {
      file: join(path, name),
      approval: join(home, 'project-' + id),
      receipt: join(home, 'project-file-' + id),
    }
  }
  function read(path: string, area: string) {
    const { file, receipt } = location(path, area)
    let fd: number
    try {
      fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      if ((error as NodeJS.ErrnoException).code === 'ELOOP')
        throw Error(
          'An existing sorolla.json file was left untouched. Choose local storage or move the file aside.',
        )
      throw error
    }
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.nlink !== 1 || !existsSync(receipt))
        throw Error(
          'An existing sorolla.json file was left untouched. Choose local storage or move the file aside.',
        )
      const trusted = readFileSync(receipt, 'utf8').split('\n')
      if (!trusted.some((value) => value.startsWith(stat.size + '-')))
        throw Error('The project file changed outside Sorolla. It has been left untouched.')
      const data = readFileSync(fd, 'utf8')
      if (!trusted.includes(signature(data)))
        throw Error('The project file changed outside Sorolla. It has been left untouched.')
      return data
    } finally {
      closeSync(fd)
    }
  }
  return {
    approved(path: string) {
      return existsSync(location(path).approval)
    },
    open(path: string, area: string, mode: 'local' | 'restore' | 'file' = 'local') {
      const { approval, receipt } = location(path, area)
      if (!existsSync(approval)) writeFileSync(approval, '', { flag: 'wx', mode: 0o600 })
      previous.delete(key(path, area))
      if (mode === 'file') return read(path, area)
      // A removed link can be restored locally without turning mirroring back on.
      // An unknown or changed file must never prevent local-only work.
      if (mode === 'restore' && existsSync(receipt)) {
        try {
          return read(path, area)
        } catch {
          return undefined
        }
      }
      return undefined
    },
    save(state: State) {
      const failures: string[] = []
      // Older libraries can contain two links to one destination. Preserve
      // both locally and leave the shared file alone until one is disabled.
      const writers = new Map<string, Project | undefined>()
      for (const p of state.projects) {
        if (!p.path) continue
        const id = key(p.path, p.areaId ?? 'personal')
        if (p.storage !== 'file') {
          previous.delete(id)
          continue
        }
        if (writers.has(id)) {
          if (writers.get(id))
            failures.push(p.name + ': Two links use the same project file. Turn off one copy in Settings.')
          writers.set(id, undefined)
        } else writers.set(id, p)
      }
      for (const [id, p] of writers) {
        if (!p) continue
        const area = p.areaId ?? 'personal'
        try {
          const data = snapshot(p)
          const digest = signature(data)
          const { approval, file, receipt } = location(p.path, area)
          if (!existsSync(approval)) throw Error('Open the project again to enable saving.')
          const cached = previous.get(id)
          if (cached?.digest === digest && cached.stamp === fileStamp(file)) continue
          previous.delete(id)
          const old = read(p.path, area)
          if (old !== data) {
            // Either version can be on disk if the app stops between renames.
            replace(receipt, old ? signature(old) + '\n' + digest : digest)
            replace(file, data)
            if (old) replace(receipt, digest)
          }
          const stamp = fileStamp(file)
          if (stamp) previous.set(id, { digest, stamp })
        } catch (error) {
          failures.push(p.name + ': ' + (error as Error).message)
        }
      }
      return failures.length ? 'Saved in Sorolla only. ' + failures.join(' · ') : ''
    },
  }
}
