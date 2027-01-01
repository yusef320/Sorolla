import { inflateRaw, zstdDecompress, constants } from 'node:zlib'
import { promisify } from 'node:util'

const unzip = promisify(inflateRaw)
const unzstd = promisify(zstdDecompress)
const MB = 1024 * 1024
let active = 0

// Decode a single in-memory Figma chunk. Bound the advertised window as well
// as the actual output, before the document reader walks its schema.
export async function inflateFig(bytes: Uint8Array, schema: boolean) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 2 ||
    bytes.length > 32 * MB ||
    typeof schema !== 'boolean'
  )
    throw Error('Invalid Figma data block.')
  if (active >= 2) throw Error('Wait for the other Figma imports to finish.')
  active++
  try {
    const maxOutputLength = (schema ? 2 : 48) * MB
    const zstd = bytes[0] === 0x28 && bytes[1] === 0xb5 && bytes[2] === 0x2f && bytes[3] === 0xfd
    return zstd
      ? await unzstd(bytes, { maxOutputLength, params: { [constants.ZSTD_d_windowLogMax]: 26 } })
      : await unzip(bytes, { maxOutputLength })
  } catch {
    throw Error('This Figma data block is damaged, too large or uses an unsupported compression format.')
  } finally {
    active--
  }
}
