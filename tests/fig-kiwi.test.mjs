import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync, inflateRawSync, zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { decodeFig } from '../src/fig-kiwi.ts'

const calls = []
globalThis.window = {
  studio: {
    async inflateFig(chunk, schema) {
      calls.push(schema)
      const inflate = chunk[0] === 0x28 ? zstdDecompressSync : inflateRawSync
      return inflate(chunk, { maxOutputLength: (schema ? 2 : 48) * 1024 * 1024 })
    },
  },
}
after(() => {
  delete globalThis.window
})

// Independent, small binary fixtures. Field type indices are already ZigZag
// encoded here. Structure and enum tags are distinct from their type indices.
const string = (s) => [...Buffer.from(s), 0]
const definition = (name, kind, fields) => [
  ...string(name),
  kind,
  fields.length,
  ...fields.flatMap(([key, type, tag, list = 0]) => [...string(key), type, list, tag]),
]
const root = definition('Message', 2, [
  ['nodeChanges', 2, 5, 1],
  ['blobs', 8, 7, 1],
])
const schema = [
  5,
  ...root,
  ...definition('NodeChange', 2, [
    ['name', 11, 1],
    ['type', 4, 2],
    ['guid', 6, 3],
    ['opacity', 9, 4],
    ['visible', 1, 5],
    ['delta', 5, 6],
    ['time', 13, 7],
    ['seed', 15, 8],
  ]),
  ...definition('NodeType', 0, [
    ['FRAME', 0, 4],
    ['TEXT', 0, 9],
  ]),
  ...definition('GUID', 1, [
    ['sessionID', 7, 1],
    ['localID', 7, 2],
  ]),
  ...definition('Blob', 1, [['bytes', 3, 1, 1]]),
]
const message = [
  5,
  2,
  3,
  0,
  0xac,
  2,
  1,
  ...string('Montaña 🌊'),
  2,
  4,
  4,
  126,
  0,
  0,
  0,
  5,
  1,
  0,
  2,
  9,
  1,
  ...string('Label'),
  4,
  0,
  5,
  0,
  6,
  5,
  7,
  1,
  8,
  ...Array(9).fill(255),
  0,
  7,
  1,
  3,
  0,
  255,
  42,
  0,
]
function chunk(data) {
  const length = Buffer.alloc(4)
  length.writeUInt32LE(data.length)
  return Buffer.concat([length, data])
}
const canvas = (defs = schema, body = message, compress = deflateRawSync) =>
  Buffer.concat([
    Buffer.from('fig-kiwi'),
    Buffer.from([101, 0, 0, 0]),
    chunk(deflateRawSync(Buffer.from(defs))),
    chunk(compress(Buffer.from(body))),
  ])

for (const compress of [deflateRawSync, zstdCompressSync]) {
  test(
    'Figma reads tagged messages, ordered structs, enums, UTF-8 and blobs with ' + compress.name,
    async () => {
      calls.length = 0
      const bytes = Buffer.concat([
        Buffer.from([1, 2]),
        canvas(schema, message, compress),
        chunk(Buffer.from('extension')),
      ])
      const { nodeChanges, blobs } = await decodeFig(bytes.subarray(2))
      assert.deepEqual(calls, [true, false])
      assert.equal(nodeChanges.length, 2)
      const [frame, text] = nodeChanges
      assert.equal(Object.getPrototypeOf(frame), null)
      assert.equal(frame.name, 'Montaña 🌊')
      assert.equal(frame.type, 'FRAME')
      assert.deepEqual({ ...frame.guid }, { sessionID: 0, localID: 300 })
      assert.equal(frame.opacity, 0.5)
      assert.equal(frame.visible, true)
      assert.deepEqual(
        { ...text },
        {
          type: 'TEXT',
          name: 'Label',
          opacity: 0,
          visible: false,
          delta: -3,
          time: -1n,
          seed: 2n ** 64n - 1n,
        },
      )
      assert.deepEqual([...blobs[0].bytes], [0, 255, 42])
    },
  )
}

test('Figma rejects damaged chunk lengths before sending bytes to the bridge', async () => {
  calls.length = 0
  const valid = canvas()
  for (const bytes of [
    valid.subarray(1),
    valid.subarray(0, 14),
    valid.subarray(0, -1),
    Buffer.concat([valid, Buffer.from([1])]),
  ])
    await assert.rejects(decodeFig(bytes), /damaged/)
  assert.deepEqual(calls, [])
})

test('Untrusted schema names, duplicate properties and invalid type indices cannot define objects or code', async () => {
  const header = definition('Message', 2, [['nodeChanges', 2, 1, 1]])
  for (const fields of [
    [['__proto__', 1, 1]],
    [['constructor', 1, 1]],
    [['prototype', 1, 1]],
    [['someCode()', 1, 1]],
    [
      ['name', 11, 1],
      ['name', 1, 2],
    ],
    [
      ['a', 1, 1],
      ['b', 1, 1],
    ],
    [['badReference', 20, 1]],
  ]) {
    calls.length = 0
    await assert.rejects(
      decodeFig(canvas([2, ...header, ...definition('NodeChange', 2, fields)], [1, 1, 0, 0])),
      /damaged/,
    )
    assert.deepEqual(calls, [true])
  }
})

test('Figma refuses truncated values, unknown tags and incomplete byte arrays', async () => {
  for (const broken of [
    [0],
    [5, 1, 1, 65],
    [5, 1, 99, 0, 0],
    [5, 1, 2, 99, 0, 0],
    [5, 1, 4, 127, 0],
    [5, 1, 5, 1, 5, 0, 0, 0],
    [5, 0, 7, 1, 12, 1, 0],
    [5, 255, 255, 255, 255, 255],
    [...message, 1],
  ])
    await assert.rejects(decodeFig(canvas(schema, broken)), /damaged/)
})

test('The interpreter bounds large arrays and recursive zero-byte structures', async () => {
  const recursive = [
    2,
    ...definition('Message', 2, [['nodeChanges', 2, 1, 1]]),
    ...definition('NodeChange', 1, [['loop', 2, 1]]),
  ]
  await assert.rejects(decodeFig(canvas(recursive, [1, 1, 0])), /too complex/)
  await assert.rejects(decodeFig(canvas(schema, [5, 255, 255, 255, 255, 15])), /too complex/)
  await assert.rejects(decodeFig(canvas([0x81, 0x20])), /too complex/)
})
