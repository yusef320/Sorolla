// The Kiwi schema is part of the untrusted file. Interpret its numeric types
// and tags directly, never compile definitions or run code from the document.
type Field = { name: string; type: number; array: boolean }
type Definition = { kind: number; fields: Map<number, Field> }
type FigMessage = { nodeChanges: Record<string, any>[]; blobs?: { bytes: Uint8Array }[] }

const MB = 1024 * 1024
const invalid = 'This Figma canvas is damaged or unsupported. Save a new local copy from Figma.'
const large = 'This Figma canvas is too complex. Save fewer pages or layers in a local copy.'
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

class Reader {
  private at = 0
  private view: DataView
  private data: Uint8Array
  constructor(data: Uint8Array) {
    this.data = data
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  }
  get remaining() {
    return this.data.length - this.at
  }
  byte() {
    if (!this.remaining) throw Error(invalid)
    return this.data[this.at++]
  }
  bytes(length: number) {
    if (length > this.remaining) throw Error(invalid)
    const start = this.at
    this.at += length
    return this.data.subarray(start, this.at)
  }
  word() {
    if (this.remaining < 4) throw Error(invalid)
    const value = this.view.getUint32(this.at, true)
    this.at += 4
    return value
  }
  uint() {
    let n = 0
    for (let shift = 0; shift <= 28; shift += 7) {
      const b = this.byte()
      if (shift === 28 && b > 15) throw Error(invalid)
      n |= (b & 127) << shift
      if (b < 128) break
    }
    return n >>> 0
  }
  int() {
    const n = this.uint()
    return (n >>> 1) ^ -(n & 1)
  }
  uint64() {
    let n = 0n
    // Unlike LEB128, the ninth byte uses all eight bits.
    for (let shift = 0n; shift < 56n; shift += 7n) {
      const b = this.byte()
      n |= BigInt(b & 127) << shift
      if (b < 128) return n
    }
    return n | (BigInt(this.byte()) << 56n)
  }
  float() {
    // Kiwi puts the exponent first and encodes zero in one byte.
    if (this.data[this.at] === 0) return this.byte()
    const bits = this.word()
    floatBits.setUint32(0, (bits >>> 9) | (bits << 23))
    const n = floatBits.getFloat32(0)
    if (!Number.isFinite(n)) throw Error(invalid)
    return n
  }
  string(limit = 4 * MB) {
    const end = this.data.indexOf(0, this.at)
    if (end < 0) throw Error(invalid)
    if (end - this.at > limit) throw Error(large)
    const bytes = this.bytes(end - this.at)
    this.at++
    try {
      return utf8.decode(bytes)
    } catch {
      throw Error(invalid)
    }
  }
  identifier() {
    const name = this.string(160)
    if (!/^[A-Za-z_]\w*$/.test(name) || /^(?:__proto__|constructor|prototype)$/.test(name))
      throw Error(invalid)
    return name
  }
}

const floatBits = new DataView(new ArrayBuffer(4))
const ENUM = 0
const STRUCT = 1
const MESSAGE = 2
const BYTE = -2

function schema(reader: Reader) {
  const count = reader.uint()
  if (count > 4096) throw Error(large)
  const definitions: Definition[] = []
  const names = new Map<string, number>()
  let remaining = 50000
  for (let i = 0; i < count; i++) {
    const name = reader.identifier()
    const kind = reader.byte()
    if (kind > MESSAGE || names.has(name)) throw Error(invalid)
    names.set(name, i)
    const fields = new Map<number, Field>()
    const keys = new Set<string>()
    const length = reader.uint()
    remaining -= length
    if (remaining < 0) throw Error(large)
    for (let j = 0; j < length; j++) {
      const key = reader.identifier()
      const type = reader.int()
      const array = !!(reader.byte() & 1)
      const tag = reader.uint()
      if (kind !== ENUM && (type < -8 || type >= count)) throw Error(invalid)
      if (keys.has(key) || fields.has(tag) || (kind === MESSAGE && !tag)) throw Error(invalid)
      keys.add(key)
      fields.set(tag, { name: key, type, array })
    }
    definitions.push({ kind, fields })
  }
  const root = names.get('Message')
  if (reader.remaining || root === undefined || definitions[root].kind !== MESSAGE) throw Error(invalid)
  return { definitions, root }
}

function message(reader: Reader, { definitions, root }: ReturnType<typeof schema>): FigMessage {
  // A tiny input can describe arrays of empty structs or recursive fields
  // without consuming a single byte per element. Bound work independently.
  let values = 2_000_000
  let records = 250_000
  function read(type: number, depth: number): any {
    if (--values < 0 || depth > 64) throw Error(large)
    switch (type) {
      case -1:
        return !!reader.byte()
      case BYTE:
        return reader.byte()
      case -3:
        return reader.int()
      case -4:
        return reader.uint()
      case -5:
        return reader.float()
      case -6:
        return reader.string()
      case -7: {
        const n = reader.uint64()
        return (n >> 1n) ^ -(n & 1n)
      }
      case -8:
        return reader.uint64()
    }
    const { kind, fields } = definitions[type]
    if (kind === ENUM) {
      const entry = fields.get(reader.uint())
      if (!entry) throw Error(invalid)
      return entry.name
    }
    if (--records < 0) throw Error(large)
    const result = Object.create(null)
    if (kind === STRUCT) {
      // Structs have no wire tags and use declaration order.
      for (const field of fields.values()) result[field.name] = fieldValue(field, depth + 1)
    } else {
      for (let tag = reader.uint(); tag !== 0; tag = reader.uint()) {
        const field = fields.get(tag)
        if (!field || Object.hasOwn(result, field.name)) throw Error(invalid)
        result[field.name] = fieldValue(field, depth + 1)
      }
    }
    return result
  }
  function fieldValue(field: Field, depth: number) {
    if (!field.array) return read(field.type, depth)
    const count = reader.uint()
    if (--values < 0) throw Error(large)
    if (field.type === BYTE) return reader.bytes(count)
    if (count > values || count > 500000) throw Error(large)
    const array = []
    for (let i = 0; i < count; i++) array.push(read(field.type, depth))
    return array
  }
  const { nodeChanges, blobs } = read(root, 0)
  if (
    reader.remaining ||
    !Array.isArray(nodeChanges) ||
    !nodeChanges.every((node) => node && Object.getPrototypeOf(node) === null) ||
    (blobs !== undefined &&
      (!Array.isArray(blobs) || !blobs.every((blob) => blob?.bytes instanceof Uint8Array)))
  )
    throw Error(invalid)
  return blobs === undefined ? { nodeChanges } : { nodeChanges, blobs }
}

export async function decodeFig(bytes: Uint8Array): Promise<FigMessage> {
  if (bytes.length > 64 * MB) throw Error(large)
  const file = new Reader(bytes)
  if (String.fromCharCode(...file.bytes(8)) !== 'fig-kiwi') throw Error(invalid)
  file.word() // Format version. Each file describes its own type table.
  const chunks: Uint8Array[] = []
  while (file.remaining) {
    if (chunks.length >= 64) throw Error(large)
    chunks.push(file.bytes(file.word()))
  }
  if (!chunks[0]?.length || !chunks[1]?.length) throw Error(invalid)
  if (!window.studio?.inflateFig) throw Error('Open the .fig file in the Sorolla desktop app.')
  const expand = async (chunk: Uint8Array, isSchema: boolean) => {
    if (chunk.length > 32 * MB) throw Error(large)
    const data = await window.studio.inflateFig(chunk, isSchema)
    if (data.length > (isSchema ? 2 : 48) * MB) throw Error(large)
    return new Reader(data)
  }
  const types = schema(await expand(chunks[0], true))
  return message(await expand(chunks[1], false), types)
}
