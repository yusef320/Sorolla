import test from 'node:test'
import assert from 'node:assert/strict'
import timers from 'node:timers/promises'
import { build } from 'esbuild'

const output = await build({
  entryPoints: ['desktop/eleven-media.ts'],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { generateEleven, listElevenVoices, transcribeEleven, isolateElevenAudio } = await import(
  'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64')
)

const secret = 'fixture_private_key'
const prompt = 'Soft waves on the beach.'
const api = 'https://api.elevenlabs.io/v1/'
const id = 'JWr5N6X9ZTqf8jD2LmQb'
const job = { status: 'pending', id }
const finished = {
  status: 'completed',
  id,
  content_mime_type: 'video/mp4',
  content_url: 'https://storage.googleapis.com/generations/' + id + '?X-Goog-Signature=private',
}
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const mp3 = Buffer.from('49443304000000000000fffb9000', 'hex')
const mp4 = Buffer.from('000000146674797069736f6d0000000069736f6d', 'hex')
const binary = (bytes, type) => new Response(bytes, { headers: { 'Content-Type': type } })
const audio = () => binary(mp3, 'audio/mpeg')
const video = () => binary(mp4, 'video/mp4')
const call = (kind, options = {}, text = prompt, key = secret, signal = new AbortController().signal) =>
  generateEleven(kind, text, key, signal, { duration: 4, ...options })

// No request, including a failed retry or an unexpected download, can hit the network.
function fixture(t, ...replies) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, ...init })
    const reply = replies.shift()
    if (!reply) throw Error('Unexpected request')
    return typeof reply === 'function' ? reply(init) : reply
  })
  t.after(() => {
    assert.equal(replies.length, 0)
    for (const { url, redirect, credentials, headers } of calls) {
      assert.equal(redirect, 'error')
      assert.equal(credentials, 'omit')
      assert.equal(new Headers(headers).get('xi-api-key'), url.startsWith(api) ? secret : null)
      assert.ok(!url.includes(secret))
    }
  })
  return calls
}

test('speech, effects and music send only their own inputs and yield MP3 data URLs', async (t) => {
  const calls = fixture(t, audio, audio, audio, audio)
  const expected = 'data:audio/mpeg;base64,' + mp3.toString('base64')
  assert.equal(await call('speech'), expected)
  assert.equal(await call('speech', { voice: 'my_voice', reference: 'NOT_SENT' }), expected)
  assert.equal(await call('sound', { duration: 0.5, voice: 'NOT_SENT' }), expected)
  assert.equal(await call('music', { duration: 10.321 }), expected)
  assert.deepEqual(
    calls.map(({ method, url, body }) => {
      assert.equal(method, 'POST')
      assert.ok(url.startsWith(api))
      assert.equal(new URL(url).search, '?output_format=mp3_44100_128')
      return [new URL(url).pathname, JSON.parse(body)]
    }),
    [
      ['/v1/text-to-speech/6WwXjDDEMyNmFG95zycZ', { model_id: 'eleven_multilingual_v2', text: prompt }],
      ['/v1/text-to-speech/my_voice', { model_id: 'eleven_multilingual_v2', text: prompt }],
      [
        '/v1/sound-generation',
        { model_id: 'eleven_text_to_sound_v3', text: prompt, duration_seconds: 0.5 },
      ],
      ['/v1/music', { model_id: 'music_v2_5', prompt, music_length_ms: 10321 }],
    ],
  )
})

test('video submits one inline first frame, reports its ID, backs off on reads and downloads without API credentials', async (t) => {
  const calls = fixture(
    t,
    Response.json(job),
    Response.json(job),
    new Response(null, { status: 429 }),
    Response.json({ ...job, status: 'generating' }),
    Response.json(finished),
    video,
  )
  const waits = []
  t.mock.method(timers, 'setTimeout', async (ms) => waits.push(ms))
  const jobs = []
  const data = await call('video', {
    duration: 6,
    reference: 'data:image/png;base64,' + png,
    onJob: (job) => jobs.push(job),
  })
  assert.equal(data, 'data:video/mp4;base64,' + mp4.toString('base64'))
  assert.deepEqual(jobs, [id])
  assert.deepEqual(waits, [10000, 20000, 40000, 60000])
  const [submitted, ...reads] = calls
  assert.equal(submitted.url, api + 'flows/video')
  assert.equal(submitted.method, 'POST')
  assert.deepEqual(JSON.parse(submitted.body), {
    model_id: 'veo-3.1-fast-generate-001',
    duration_secs: 6,
    prompt,
    aspect_ratio: '16:9',
    resolution: '720p',
    generate_audio: true,
    start_frame: { type: 'inline_base64', mime_type: 'image/png', content_base64: png },
  })
  assert.deepEqual(
    reads.map(({ method, url, body }) => {
      assert.equal(method, 'GET')
      assert.equal(body, undefined)
      return url
    }),
    [...Array(4).fill(api + 'flows/video/' + id), finished.content_url],
  )
})

test('cancelling a text-only video and resuming its ID never submits a second paid request', async (t) => {
  const calls = fixture(t, Response.json(job), Response.json(finished), video)
  const controller = new AbortController()
  let resume
  await assert.rejects(
    call(
      'video',
      {
        duration: 8,
        onJob: (value) => {
          resume = value
          controller.abort(Error(secret))
        },
      },
      prompt,
      secret,
      controller.signal,
    ),
    /Stopped waiting/,
  )
  assert.equal(resume, id)
  assert.equal(calls.length, 1)
  assert.ok(!Object.hasOwn(JSON.parse(calls[0].body), 'start_frame'))
  assert.match(await call('video', { resume, reference: 'ignored' }, ''), /^data:video\/mp4;base64,/)
  assert.deepEqual(
    calls.map((c) => c.method),
    ['POST', 'GET', 'GET'],
  )
  assert.equal(calls[1].url, api + 'flows/video/' + id)
})

test('invalid inputs never start unrequested or out-of-range generations', async (t) => {
  const calls = fixture(t)
  for (const args of [
    ['other'],
    ['speech', {}, ' '],
    ['speech', {}, 'a'.repeat(4001)],
    ['sound', {}, 'a'.repeat(451)],
    ['speech', {}, prompt, ''],
    ['music', {}, prompt, 'bad\nheader'],
    ['speech', { voice: '../../voices' }],
    ['video', { duration: 5 }],
    ['video', { resume: '' }],
    ['video', { resume: '../jobs' }],
    ['music', { resume: id }],
    ['sound', { duration: 30.1 }],
    ['sound', { duration: 0.1 }],
    ['music', { duration: 2 }],
    ['music', { duration: 121 }],
    ['music', { duration: NaN }],
    ['video', { reference: 'file:///tmp/not-an-image' }],
    ['video', { reference: 'data:image/png;base64,' + mp4.toString('base64') }],
    ['video', { reference: 'data:image/png;base64,' + png + '!' }],
    ['video', { reference: 'data:image/png;base64,' + 'A'.repeat(12 * 1024 * 1024) }],
    ['speech', {}, prompt, secret, AbortSignal.abort()],
  ])
    await assert.rejects(call(...args))
  assert.equal(calls.length, 0)
})

test('rejects untrusted video locations, non-video media, invalid IDs and mismatched jobs', async (t) => {
  const urls = [
    'blob:https://storage.googleapis.com/a',
    'https://storage.googleapis.com/generations/' + secret,
    'https://storage.googleapis.com.example.org/video',
    'http://storage.googleapis.com/video',
    'https://evil@storage.googleapis.com/file',
    'https://storage.googleapis.com:4443/video',
    'http://127.0.0.1:8000',
    'file:///tmp/private',
    'data:video/mp4;base64,test',
  ]
  const results = [
    ...urls.map((content_url) => ({ ...finished, content_url })),
    { ...finished, content_mime_type: 'text/html' },
    { ...finished, id: 'wrong' },
    { ...finished, id: '../unsafe' },
    { ...job, status: 'failed', failure_reason: 'moderated', error_message: secret },
    { ...job, status: 'unrecognized' },
  ]
  const calls = fixture(t, ...results.map((r) => Response.json(r)))
  for (const _ of results)
    await assert.rejects(call('video', { resume: id }), (error) => !error.message.includes(secret))
  assert.equal(calls.length, results.length)
  assert.ok(calls.every(({ method, url }) => method === 'GET' && url === api + 'flows/video/' + id))
})

test('a provider echo of the API key cannot become a persisted job ID', async (t) => {
  const calls = fixture(t, Response.json({ ...job, id: secret }))
  const jobs = []
  await assert.rejects(call('video', { onJob: (value) => jobs.push(value) }), /invalid video status/)
  assert.deepEqual(jobs, [])
  assert.equal(calls.length, 1)
})

test('malformed, misleading and oversized responses fail before reaching the renderer', async (t) => {
  const chunk = new Uint8Array(1024 * 1024)
  let reads = 0,
    cancelled = false
  const stream = new ReadableStream({
    pull(controller) {
      reads++
      controller.enqueue(chunk)
      if (reads > 15) controller.close()
    },
    cancel() {
      cancelled = true
    },
  })
  const calls = fixture(
    t,
    binary(mp3, 'text/html'),
    binary(mp4, 'audio/mpeg'),
    binary(stream, 'audio/mpeg'),
    new Response(mp3, { headers: { 'Content-Length': '999999999' } }),
    Response.json(finished),
    binary(mp3, 'video/mp4'),
    new Response('{' + secret),
    Response.json({ ...job, extra: 'a'.repeat(65536) }),
  )
  for (const pattern of [/MP3/, /MP3/, /too large/, /too large/])
    await assert.rejects(call('speech'), pattern)
  assert.equal(cancelled, true)
  assert.ok(reads <= 14)
  await assert.rejects(call('video', { resume: id }), /MP4/)
  await assert.rejects(call('video'), /invalid video status/)
  await assert.rejects(call('video'), /too large/)
  assert.equal(calls.length, 8)
})

test('provider and network errors reveal no keys, signed URLs or raw responses and never retry POSTs', async (t) => {
  const statuses = [401, 402, 403, 404, 429, 422, 503]
  const calls = fixture(
    t,
    ...statuses.map((status) => new Response(secret, { status })),
    () => {
      throw Error(secret + ' ' + finished.content_url)
    },
    Response.json(finished),
    new Response(null, { status: 302, headers: { location: 'https://example.org/' } }),
  )
  const safe = (e) => !e.message.includes(secret) && !e.message.includes('Signature')
  for (const _ of statuses) await assert.rejects(call('speech'), safe)
  await assert.rejects(call('music'), safe)
  await assert.rejects(call('video', { resume: id }), /download failed/)
  assert.equal(calls.length, statuses.length + 3)
})

test('timeout aborts an in-flight API request without exposing the abort reason', async (t) => {
  const deadline = new AbortController()
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.equal(ms, 180000)
    return deadline.signal
  })
  const calls = fixture(t, ({ signal }) => {
    deadline.abort(Error(secret))
    signal.throwIfAborted()
  })
  await assert.rejects(call('music'), /timed out/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].signal.aborted, true)
})

test('image flows, video options, voices, speech-to-text and audio isolation cover the ElevenLabs API', async (t) => {
  const imageFinished = {
    status: 'completed',
    id,
    content_mime_type: 'image/png',
    content_url: 'https://storage.googleapis.com/generations/' + id + '.png?X-Goog-Signature=private',
  }
  const pngBytes = Buffer.from(png, 'base64')
  const calls = fixture(
    t,
    Response.json(job),
    Response.json(imageFinished),
    binary(pngBytes, 'image/png'),
    Response.json(job),
    Response.json(finished),
    video,
    Response.json({
      voices: [
        {
          voice_id: 'v1',
          name: 'Warm Narrator ' + secret,
          category: 'premade',
          labels: { accent: 'british' },
        },
        { voice_id: 'v2', name: 'Quiet Host', category: 'cloned' },
      ],
    }),
    Response.json({
      text: 'Hello world ' + secret,
      language_code: 'en',
      words: [{ text: 'Hello', start: 0, end: 0.4, speaker_id: 'speaker_0' }],
    }),
    audio,
  )
  t.mock.method(timers, 'setTimeout', async () => {})
  const img = await call('image', { aspectRatio: '16:9' })
  assert.equal(img, 'data:image/png;base64,' + png)
  assert.deepEqual(JSON.parse(calls[0].body), {
    model_id: 'gemini-2.5-flash-image',
    prompt,
    aspect_ratio: '16:9',
  })

  const vid = await call('video', {
    duration: 8,
    aspectRatio: '9:16',
    resolution: '1080p',
    model: 'veo-3.1-generate-001',
  })
  assert.equal(vid, 'data:video/mp4;base64,' + mp4.toString('base64'))
  assert.deepEqual(JSON.parse(calls[3].body), {
    model_id: 'veo-3.1-generate-001',
    prompt,
    duration_secs: 8,
    aspect_ratio: '9:16',
    resolution: '1080p',
    generate_audio: true,
  })

  const voices = await listElevenVoices(secret, new AbortController().signal, { search: 'narrator' })
  assert.equal(voices.length, 1)
  assert.equal(voices[0].voice_id, 'v1')
  assert.ok(!voices[0].name.includes(secret))

  const transcript = await transcribeEleven(
    mp3,
    'clip.mp3',
    'audio/mpeg',
    secret,
    new AbortController().signal,
    { languageCode: 'en', diarize: true },
  )
  assert.equal(transcript.text, 'Hello world [private]')
  assert.equal(transcript.language_code, 'en')
  assert.equal(transcript.words?.length, 1)

  const isolated = await isolateElevenAudio(
    mp3,
    'noisy.mp3',
    'audio/mpeg',
    secret,
    new AbortController().signal,
  )
  assert.equal(isolated, 'data:audio/mpeg;base64,' + mp3.toString('base64'))
})

test('built-in ElevenLabs MCP server exposes audio, image and video tools and writes strictly inside workspace', async (t) => {
  const { mkdtempSync, readFileSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { spawn } = await import('node:child_process')
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-eleven-mcp-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const serverBundle = join(dir, 'server.cjs')
  await build({
    entryPoints: ['desktop/eleven-mcp-server.ts'],
    bundle: true,
    platform: 'node',
    outfile: serverBundle,
  })
  const preload = join(dir, 'mock-fetch.cjs')
  writeFileSync(
    preload,
    `
    const mp3 = Buffer.from('49443304000000000000fffb9000', 'hex')
    const mp4 = Buffer.from('000000146674797069736f6d0000000069736f6d', 'hex')
    globalThis.fetch = async (url, init) => {
      const u = new URL(url)
      if (u.hostname === 'storage.googleapis.com')
        return new Response(mp4, { headers: { 'content-type': 'video/mp4' } })
      if (u.pathname.startsWith('/v1/text-to-speech/'))
        return new Response(mp3, { headers: { 'content-type': 'audio/mpeg' } })
      if (u.pathname === '/v1/flows/video' && init.method === 'POST')
        return Response.json({ status: 'pending', id: 'vid_123' })
      if (u.pathname === '/v1/flows/video/vid_123')
        return Response.json({
          status: 'completed',
          id: 'vid_123',
          content_mime_type: 'video/mp4',
          content_url: 'https://storage.googleapis.com/generations/vid_123.mp4?sig=ok',
        })
      throw Error('Unexpected fetch: ' + url)
    }
    const timers = require('node:timers/promises')
    timers.setTimeout = async () => {}
    `,
  )
  const child = spawn(process.execPath, ['-r', preload, serverBundle], {
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      ELEVENLABS_API_KEY: secret,
      ELEVENLABS_MCP_OUTPUT_DIR: dir,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  t.after(() => child.kill('SIGKILL'))
  let buf = ''
  const pending = new Map()
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    buf += chunk
    const lines = buf.split('\n')
    buf = lines.pop()
    for (const line of lines) {
      if (!line.trim()) continue
      const msg = JSON.parse(line)
      pending.get(msg.id)?.(msg)
      pending.delete(msg.id)
    }
  })
  let seq = 0
  const rpc = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq
      pending.set(id, resolve)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })

  const init = await rpc('initialize', {
    protocolVersion: '2025-11-25',
    clientInfo: { name: 'test', version: '1' },
  })
  assert.equal(init.result.protocolVersion, '2025-11-25')
  const listed = await rpc('tools/list')
  const names = listed.result.tools.map((tool) => tool.name)
  for (const expected of [
    'text_to_speech',
    'list_voices',
    'sound_generation',
    'generate_music',
    'generate_image',
    'generate_video',
    'check_video_status',
    'speech_to_text',
    'audio_isolation',
  ])
    assert.ok(names.includes(expected), 'Missing tool ' + expected)

  const tts = await rpc('tools/call', {
    name: 'text_to_speech',
    arguments: { text: 'Hello Sorolla', output_path: 'out/hello.mp3' },
  })
  assert.equal(tts.result.isError, undefined)
  assert.equal(tts.result.structuredContent.path, 'out/hello.mp3')
  assert.deepEqual(readFileSync(join(dir, 'out/hello.mp3')), mp3)

  const vid = await rpc('tools/call', {
    name: 'generate_video',
    arguments: { prompt: 'Ocean waves', duration_secs: 4, output_path: 'out/clip.mp4' },
  })
  assert.equal(vid.result.isError, undefined)
  assert.equal(vid.result.structuredContent.path, 'out/clip.mp4')
  assert.equal(vid.result.structuredContent.job_id, 'vid_123')
  assert.deepEqual(readFileSync(join(dir, 'out/clip.mp4')), mp4)

  const escaped = await rpc('tools/call', {
    name: 'text_to_speech',
    arguments: { text: 'Escape', output_path: '../outside.mp3' },
  })
  assert.equal(escaped.result.isError, true)
  assert.match(escaped.result.content[0].text, /inside the workspace/)
})
