import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: ['src/video-output.ts'],
  bundle: true,
  format: 'esm',
  write: false,
})
const { validOutput, outputSize, outputBytes, gifTooLong } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)

test('only known formats, codecs, sizes and rates reach the renderer', () => {
  for (const output of [
    { format: 'mp4', codec: 'h264' },
    { format: 'mp4', codec: 'hevc', side: 720, quality: 'low', fps: 24, sound: false },
    { format: 'mov', codec: 'prores' },
    { format: 'gif', side: 480, fps: 15 },
    { format: 'wav' },
  ])
    assert(validOutput(output), JSON.stringify(output))
  for (const output of [
    null,
    'mp4',
    { format: '__proto__' },
    { format: 'mp4' },
    { format: 'mp4', codec: 'prores' },
    { format: 'gif' },
    { format: 'gif', fps: 60 },
    { format: 'mp4', codec: 'h264', side: 1 },
    { format: 'mp4', codec: 'h264', quality: 'best' },
    { format: 'm4a', codec: 'h264' },
  ])
    assert(!validOutput(output), JSON.stringify(output))
})

test('exports keep their proportions, never grow and use even dimensions', () => {
  const mp4 = { format: 'mp4', codec: 'h264' }
  assert.deepEqual(outputSize([1920, 1080], { ...mp4, side: 720 }), [1280, 720])
  assert.deepEqual(outputSize([1080, 1920], { ...mp4, side: 480 }), [480, 854])
  assert.deepEqual(outputSize([1280, 720], { ...mp4, side: 2160 }), [1280, 720])
  assert.deepEqual(outputSize([321, 401], mp4), [322, 402])
  assert.deepEqual(outputSize([7680, 4320], mp4), [4096, 2304])
  assert.deepEqual(outputSize([7680, 4320], { format: 'mp4', codec: 'hevc' }), [7680, 4320])
})

test('estimates follow the choices and a long GIF is caught before rendering', () => {
  const size = [1920, 1080]
  const bytes = (o) => outputBytes(size, 10, { format: 'mp4', codec: 'h264', ...o })
  assert(bytes({ quality: 'low' }) < bytes({ quality: 'medium' }))
  assert(bytes({ codec: 'hevc' }) < bytes({}))
  assert(bytes({ sound: false }) < bytes({}))
  assert.equal(outputBytes(size, 10, { format: 'gif', fps: 15 }), undefined)
  assert(!gifTooLong(size, 10, { format: 'gif', side: 480, fps: 15 }))
  assert(gifTooLong(size, 120, { format: 'gif', side: 720, fps: 20 }))
})
