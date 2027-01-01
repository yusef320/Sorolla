import { deflateRawSync, zstdCompressSync } from 'node:zlib'
import JSZip from 'jszip'

// A tiny subset of the v101 Kiwi table. Field tags match the native format.
// All identifiers, array lengths and indices in this fixture fit in one byte.
const str = (text) => [...Buffer.from(text), 0]
const type = (name, kind, ...fields) => [...str(name), kind, fields.length, ...fields.flat()]
const field = (name, tag, index, list = 0) => [...str(name), (index << 1) ^ (index >> 31), list, tag]
const structure = (name, index, ...keys) => type(name, 1, ...keys.map((key, i) => field(key, i + 1, index)))
const schema = [
  type('Message', 2, field('nodeChanges', 4, 1, 1)),
  type(
    'NodeChange',
    2,
    field('guid', 1, 2),
    field('parentIndex', 3, 3),
    field('type', 4, 4),
    field('name', 5, -6),
    field('size', 11, 5),
    field('transform', 12, 6),
    field('fillPaints', 38, 7, 1),
    field('fontSize', 21, -5),
    field('fontName', 41, 11),
    field('textData', 42, 12),
    field('cornerRadius', 20, -5),
  ),
  structure('GUID', -4, 'sessionID', 'localID'),
  type('ParentIndex', 1, field('guid', 1, 2), field('position', 2, -6)),
  type(
    'NodeType',
    0,
    field('DOCUMENT', 1, 0),
    field('CANVAS', 2, 0),
    field('FRAME', 4, 0),
    field('RECTANGLE', 10, 0),
    field('TEXT', 13, 0),
  ),
  structure('Vector', -5, 'x', 'y'),
  structure('Matrix', -5, 'm00', 'm01', 'm02', 'm10', 'm11', 'm12'),
  type('Paint', 2, field('type', 1, 8), field('color', 2, 9), field('image', 8, 10)),
  type('PaintType', 0, field('SOLID', 0, 0), field('IMAGE', 5, 0)),
  structure('Color', -5, 'r', 'g', 'b', 'a'),
  type('Image', 2, field('hash', 1, -2, 1)),
  structure('FontName', -6, 'family', 'style', 'postscript'),
  type('TextData', 2, field('characters', 1, -6)),
]
const word = (n) => {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32LE(n >>> 0)
  return [...bytes]
}
const floats = (...values) =>
  values.flatMap((n) => {
    if (!n) return [0]
    const bytes = Buffer.alloc(4)
    bytes.writeFloatLE(n)
    const bits = bytes.readUInt32LE()
    return word((bits << 9) | (bits >>> 23))
  })
const node = (id, parent, kind, name, position = 'a') => [
  1,
  0,
  id,
  4,
  kind,
  5,
  ...str(name),
  ...(parent === null ? [] : [3, 0, parent, ...str(position)]),
]
const box = (x, y, w, h) => [11, ...floats(w, h), 12, ...floats(1, 0, x, 0, 1, y)]
const solid = (r, g, b) => [38, 1, 1, 0, 2, ...floats(r, g, b, 1), 0]
const hash = Buffer.from('0123456789abcdef0123456789abcdef01234567', 'hex')
const image = [38, 1, 1, 5, 8, 1, hash.length, ...hash, 0, 0]
// A 2 x 2 cyan PNG with no metadata.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAD0lEQVR4nGNg+P8fhCAUADPaB/lrca7CAAAAAElFTkSuQmCC',
  'base64',
)
const text = 'Puerto & Sol'
const nodes = [
  node(0, null, 1, 'Document'),
  node(1, 0, 2, 'Screens'),
  // Siblings deliberately arrive out of order. The position string orders them.
  [...node(5, 1, 4, 'Photo', 'b'), ...box(400, 0, 240, 240), ...solid(1, 1, 1)],
  [...node(6, 5, 10, 'Tile'), ...box(20, 20, 200, 200), ...image],
  [...node(2, 1, 4, 'Home'), ...box(0, 0, 320, 200), ...solid(1, 1, 1)],
  [...node(3, 2, 10, 'Banner'), ...box(16, 16, 288, 80), ...solid(0, 0, 1), 20, ...floats(8)],
  [
    ...node(4, 2, 13, 'Headline', 'b'),
    ...box(32, 32, 220, 36),
    ...solid(1, 1, 1),
    21,
    ...floats(24),
    41,
    ...str('Arial'),
    ...str('Bold'),
    ...str('Arial-BoldMT'),
    42,
    1,
    ...str(text),
    0,
  ],
]
const chunk = (data) => [...word(data.length), ...data]
const canvas = Buffer.from([
  ...Buffer.from('fig-kiwi'),
  ...word(101),
  ...chunk(deflateRawSync(Buffer.from([schema.length, ...schema.flat()]))),
  ...chunk(zstdCompressSync(Buffer.from([4, nodes.length, ...nodes.flatMap((node) => [...node, 0]), 0]))),
])
function archive(entries) {
  const zip = new JSZip()
  for (const [path, data] of Object.entries(entries)) zip.file(path, data, { createFolders: false })
  return zip.generateAsync({ type: 'base64', compression: 'DEFLATE' })
}

export { canvas, png, hash, text, archive }
export const figmaSample = () => archive({ 'canvas.fig': canvas, ['images/' + hash.toString('hex')]: png })
