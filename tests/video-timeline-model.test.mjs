import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { build } from 'esbuild'

const output = await build({
  stdin: {
    contents: `export * from './src/video-timeline-model'
    export * from './src/video-proposal'`,
    resolveDir: process.cwd(),
  },
  loader: { '.jpg': 'empty', '.png': 'empty', '.svg': 'empty' },
  platform: 'node',
  bundle: true,
  write: false,
  format: 'esm',
})
const mod = await import(
  'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64')
)

test('splitting and cutting audio blocks leaves video blocks completely untouched', () => {
  const job = {
    id: randomUUID(),
    kind: 'video',
    design: 'v',
    frame: 'f',
    duration: 10,
    stage: 'ready',
    prompt: 'clip',
    created: 1,
  }
  const audio = mod.effectiveSourceAudio(job)
  assert.equal(audio.length, 1)
  const split = mod.splitBlockAt(audio, audio[0].id, 4, 32)
  assert.equal(split.length, 2)
  assert.deepEqual(
    split.map((b) => [b.start, b.trim, b.duration]),
    [
      [0, 0, 4],
      [4, 4, 6],
    ],
  )
  const cut = mod.cutSpanFromBlocks(audio, 2, 5, 32)
  assert.deepEqual(
    cut.map((b) => [b.start, b.trim, b.duration]),
    [
      [0, 0, 2],
      [5, 5, 5],
    ],
  )
  const updated = { ...job, sourceAudio: cut }
  assert.equal(mod.activeSourceAudioAt(updated, 1)?.start, 0)
  assert.equal(mod.activeSourceAudioAt(updated, 3.5), undefined)
  assert.equal(mod.activeSourceAudioAt(updated, 6)?.start, 5)
  assert.equal(mod.effectiveVideoBlocks(updated).length, 1)
  assert.equal(mod.effectiveVideoBlocks(updated)[0].duration, 10)
})

test('adjustFilterCSS maps brightness, contrast, saturation and exposure cleanly', () => {
  assert.equal(mod.adjustFilterCSS(undefined), undefined)
  assert.equal(mod.adjustFilterCSS(mod.DEFAULT_ADJUSTMENTS), undefined)
  const css = mod.adjustFilterCSS({ brightness: 0.15, contrast: 1.25, saturation: 1.2, exposure: 0 })
  assert.match(css, /brightness\(1\.150\)/)
  assert.match(css, /contrast\(1\.250\)/)
  assert.match(css, /saturate\(1\.200\)/)
})

test('AI timeline proposals support video blocks, audio-only cuts, ducking and color adjustments with undo/redo', () => {
  const clipA = randomUUID()
  const clipB = randomUUID()
  const voice = randomUUID()
  const w = {
    id: 'w',
    name: 'Studio',
    active: 'reel',
    activeVideo: { reel: clipA },
    media: [
      {
        id: clipA,
        design: 'reel',
        kind: 'video',
        stage: 'ready',
        duration: 8,
        prompt: 'Intro',
        local: { name: 'Intro.mp4', size: 1000, converted: false },
      },
      {
        id: clipB,
        design: 'reel',
        kind: 'video',
        stage: 'ready',
        duration: 4,
        prompt: 'Outro',
        local: { name: 'Outro.mp4', size: 1000, converted: false },
      },
      { id: voice, design: 'reel', kind: 'speech', stage: 'ready', duration: 3, prompt: 'Welcome' },
    ],
    data: { designs: [{ id: 'reel', name: 'Reel', kind: 'video', frames: [] }], assets: [] },
    chats: [],
    thread: '',
  }
  const tl = mod.videoTimeline(w)
  assert.equal(tl.availableVideo.length, 2)
  assert.equal(tl.availableAudio.length, 1)
  assert.equal(tl.video.length, 1)
  assert.equal(tl.sourceAudio.length, 1)

  const proposal = mod.timelineProposal(w, {
    clip: clipA,
    adjust: { contrast: 1.2, saturation: 1.15 },
    video: [{ source: clipB, start: 8, trim: 0, duration: 4 }],
    sourceAudio: [
      { id: 'a-main', duration: 2, volume: 0.4 },
      { start: 5, trim: 5, duration: 3, volume: 1, muted: false },
    ],
    audio: [{ source: voice, start: 2, trim: 0, duration: 3, volume: 0.9, muted: false }],
  })
  assert.equal(proposal.after.clips.length, 2)
  assert.equal(proposal.after.sourceAudio.length, 2)
  assert.equal(proposal.after.sourceAudio[0].volume, 0.4)
  assert.equal(proposal.after.adjust.contrast, 1.2)
  assert.equal(proposal.after.mix.length, 1)

  // Apply and verify clipForProposal recognizes undo state
  const target = w.media[0]
  Object.assign(target, structuredClone(proposal.after))
  assert.equal(mod.clipForProposal(w, proposal, true)?.id, clipA)
  assert.equal(mod.clipForProposal(w, proposal, false), undefined)
})
