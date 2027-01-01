import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { importMB, isImport } from '../src/import-formats'

// Keep the main event loop free while a picker reads a large file. Design
// imports use the same raw bytes as drag and drop, including text files.
export async function readImport(path: string, image: boolean) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile()) throw Error('Choose a regular file to import.')
    if (!image && !isImport(path)) throw Error('Choose a supported design file.')
    const limit = image ? 8 : importMB(path)
    if (info.size > limit * 1024 * 1024)
      throw Error('Choose ' + (image ? 'an image' : 'a file') + ' under ' + limit + ' MB.')
    const ext = extname(path).toLowerCase().slice(1).replace(/^jpg$/, 'jpeg')
    if (image && !['jpeg', 'png', 'webp'].includes(ext)) throw Error('Unsupported image type')
    const bytes = Buffer.alloc(info.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset)
      if (!bytesRead) throw Error('The file changed while importing. Try again.')
      offset += bytesRead
    }
    return {
      name: basename(path),
      data: image ? 'data:image/' + ext + ';base64,' + bytes.toString('base64') : bytes,
    }
  } finally {
    await file.close()
  }
}
