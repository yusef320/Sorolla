import type { ImportSource } from '../archive'

const skip = /^(?:\.|node_modules$|__MACOSX$)/
const tooMany = 'Choose a smaller folder with up to 512 files and 64 MB.'

/** Files of dropped folders. Each keeps its path in `relative`. */
export async function readEntries(entries: FileSystemEntry[]): Promise<File[]> {
  const out: File[] = []
  async function visit(entry: FileSystemEntry, depth: number) {
    if (skip.test(entry.name) || depth > 12) return
    if (out.length >= 512) throw Error(tooMany)
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      )
      out.push(Object.assign(file, { relative: entry.fullPath.replace(/^\//, '') }))
      return
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      )
      if (!batch.length) break
      for (const child of batch) await visit(child, depth + 1)
    }
  }
  for (const entry of entries) await visit(entry, 0)
  return out
}

export async function readFolder(list: File[]): Promise<ImportSource> {
  const files = new Map<string, Uint8Array>()
  let total = 0
  let name = ''
  for (const file of list) {
    const path = (
      (file as File & { relative?: string }).relative ||
      file.webkitRelativePath ||
      file.name
    ).normalize()
    const parts = path.split('/')
    if (parts.some((part) => skip.test(part))) continue
    if (files.has(path))
      throw Error('Two files have the same path. Rename one or drop their parent folder.')
    if ((total += file.size) > 64 * 1024 * 1024 || files.size >= 512) throw Error(tooMany)
    if (parts.length > 1) name ||= parts[0]
    files.set(path, new Uint8Array(await file.arrayBuffer()))
  }
  return { name: name || list[0]?.name || 'Design', files }
}
