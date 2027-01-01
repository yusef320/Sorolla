import { createInterface } from 'node:readline'
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { generateEleven, isolateElevenAudio, listElevenVoices, transcribeEleven } from './eleven-media'

type Data = Record<string, unknown>
const supportedProtocols = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const serverInfo = { name: 'sorolla-elevenlabs', version: '1.0.0' }
const object = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v)

const tools = [
  {
    name: 'text_to_speech',
    description:
      'Generate spoken voiceover audio (MP3) from text using ElevenLabs and save it inside the workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Exact words to speak (up to 4,000 characters).' },
        voice_id: { type: 'string', description: 'Optional ElevenLabs voice ID. Defaults to Eldrin.' },
        model_id: {
          type: 'string',
          description: 'Optional TTS model ID (default eleven_multilingual_v2).',
        },
        output_path: { type: 'string', description: 'Optional relative path for the MP3 file.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'list_voices',
    description: 'List voices available in the connected ElevenLabs account.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Optional text filter on voice name, category or labels.' },
        limit: { type: 'integer', description: 'Maximum voices to return (1–100, default 30).' },
      },
    },
  },
  {
    name: 'sound_generation',
    description:
      'Generate a sound effect (MP3, 0.5–30 seconds) from a description and save it inside the workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Description of the sound effect (up to 450 characters).' },
        duration_seconds: { type: 'number', description: 'Duration in seconds (0.5–30, default 5).' },
        output_path: { type: 'string', description: 'Optional relative path for the MP3 file.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'generate_music',
    description:
      'Generate an original music track (MP3, 3–120 seconds) from a prompt and save it inside the workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Description of instruments, mood, tempo and style.' },
        duration_seconds: { type: 'number', description: 'Duration in seconds (3–120, default 30).' },
        output_path: { type: 'string', description: 'Optional relative path for the MP3 file.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'generate_image',
    description: 'Generate an image using ElevenLabs Flows Image API and save it inside the workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Detailed visual description of the image to generate.' },
        model_id: {
          type: 'string',
          enum: ['gemini-2.5-flash-image', 'gemini-3-pro-image-preview'],
          description: 'Optional ElevenLabs Flows image model.',
        },
        aspect_ratio: {
          type: 'string',
          enum: ['1:1', '16:9', '9:16', '4:3', '3:4'],
          description: 'Optional image aspect ratio.',
        },
        output_path: { type: 'string', description: 'Optional relative path for the generated image.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'generate_video',
    description:
      'Generate an MP4 video with synchronized audio using ElevenLabs Flows Video API (Veo 3.1) and save it inside the workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Scene, camera motion, lighting and audio description.' },
        duration_secs: {
          type: 'integer',
          enum: [4, 6, 8],
          description: 'Video duration in seconds (4, 6 or 8, default 6).',
        },
        aspect_ratio: {
          type: 'string',
          enum: ['16:9', '9:16'],
          description: 'Video aspect ratio (default 16:9).',
        },
        resolution: {
          type: 'string',
          enum: ['720p', '1080p'],
          description: 'Video resolution (default 720p).',
        },
        model_id: {
          type: 'string',
          enum: ['veo-3.1-fast-generate-001', 'veo-3.1-generate-001'],
          description: 'Optional video model (default veo-3.1-fast-generate-001).',
        },
        start_frame_path: {
          type: 'string',
          description: 'Optional workspace-relative PNG, JPEG or WebP image to use as the first frame.',
        },
        output_path: { type: 'string', description: 'Optional relative path for the MP4 video.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'check_video_status',
    description:
      'Check status of an existing ElevenLabs Flows video job ID and download the MP4 when completed without starting a new paid job.',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string', description: 'ElevenLabs Flows video generation ID.' },
        output_path: { type: 'string', description: 'Optional relative path for the MP4 video.' },
      },
      required: ['job_id'],
    },
  },
  {
    name: 'speech_to_text',
    description: 'Transcribe an audio or video file in the workspace using ElevenLabs Scribe.',
    inputSchema: {
      type: 'object',
      properties: {
        input_path: { type: 'string', description: 'Workspace-relative path to the audio or video file.' },
        model_id: { type: 'string', description: 'Optional STT model ID (default scribe_v2).' },
        language_code: { type: 'string', description: 'Optional ISO language code (e.g. en, es).' },
        diarize: { type: 'boolean', description: 'Identify individual speakers.' },
      },
      required: ['input_path'],
    },
  },
  {
    name: 'audio_isolation',
    description: 'Remove background noise and isolate speech from an audio file using ElevenLabs.',
    inputSchema: {
      type: 'object',
      properties: {
        input_path: { type: 'string', description: 'Workspace-relative path to the input audio file.' },
        output_path: { type: 'string', description: 'Optional relative path for the isolated MP3.' },
      },
      required: ['input_path'],
    },
  },
] as const

function outputRoot() {
  const raw = process.env.ELEVENLABS_MCP_OUTPUT_DIR || process.cwd()
  mkdirSync(raw, { recursive: true })
  return realpathSync(raw)
}

function safePath(root: string, requested: string | undefined, fallbackName: string) {
  const target = requested?.trim() || fallbackName
  if (!target || target.includes('\0') || isAbsolute(target))
    throw Error('Use a relative path inside the workspace.')
  const full = resolve(root, target)
  const rel = relative(root, full)
  if (!rel || rel.startsWith('..') || isAbsolute(rel))
    throw Error('Path must stay inside the workspace directory.')
  return { full, rel }
}

function readWorkspaceFile(root: string, requested: unknown, maxBytes: number) {
  if (typeof requested !== 'string' || !requested.trim())
    throw Error('Provide a workspace-relative input_path.')
  const { full } = safePath(root, requested, '')
  const resolved = realpathSync(full)
  const rel = relative(root, resolved)
  if (!rel || rel.startsWith('..') || isAbsolute(rel))
    throw Error('Input file must stay inside the workspace directory.')
  const stat = statSync(resolved)
  if (!stat.isFile() || stat.size > maxBytes)
    throw Error('Input file is missing or exceeds the size limit.')
  return {
    data: readFileSync(resolved),
    name: rel.split('/').pop() || 'input',
    ext: extname(resolved).toLowerCase(),
  }
}

function mimeForExt(ext: string) {
  return (
    new Map([
      ['.png', 'image/png'],
      ['.jpg', 'image/jpeg'],
      ['.jpeg', 'image/jpeg'],
      ['.webp', 'image/webp'],
      ['.mp3', 'audio/mpeg'],
      ['.wav', 'audio/wav'],
      ['.m4a', 'audio/mp4'],
      ['.ogg', 'audio/ogg'],
      ['.flac', 'audio/flac'],
      ['.mp4', 'video/mp4'],
      ['.mov', 'video/quicktime'],
      ['.webm', 'video/webm'],
    ]).get(ext) || 'application/octet-stream'
  )
}

function extForMime(mime: string) {
  return (
    new Map([
      ['image/png', '.png'],
      ['image/jpeg', '.jpg'],
      ['image/webp', '.webp'],
      ['video/mp4', '.mp4'],
      ['audio/mpeg', '.mp3'],
    ]).get(mime) || '.bin'
  )
}

function saveDataUrl(root: string, dataUrl: string, requested: string | undefined, prefix: string) {
  const comma = dataUrl.indexOf(',')
  const mime = dataUrl.slice(5, dataUrl.indexOf(';'))
  const bytes = Buffer.from(dataUrl.slice(comma + 1), 'base64')
  const ext = extForMime(mime)
  const fallback = join('elevenlabs-assets', prefix + '-' + Date.now() + ext)
  const { full, rel } = safePath(root, requested, fallback)
  mkdirSync(dirname(full), { recursive: true })
  const dirReal = realpathSync(dirname(full))
  const dirRel = relative(root, dirReal)
  if (dirRel.startsWith('..') || isAbsolute(dirRel))
    throw Error('Output path must stay inside the workspace directory.')
  writeFileSync(full, bytes)
  return { path: rel, mime_type: mime, bytes: bytes.byteLength }
}

function redact(text: string, key: string) {
  return key.length >= 8 ? text.replaceAll(key, '[private]') : text
}

async function runTool(name: string, args: Data, signal: AbortSignal) {
  const key = process.env.ELEVENLABS_API_KEY || ''
  if (!key)
    throw Error('ElevenLabs API key is not configured. Connect ElevenLabs in Settings → Connectors.')
  const root = outputRoot()
  const str = (field: string) => (typeof args[field] === 'string' ? (args[field] as string) : undefined)
  const num = (field: string) => (typeof args[field] === 'number' ? (args[field] as number) : undefined)

  if (name === 'list_voices') {
    const voices = await listElevenVoices(key, signal, { search: str('search'), limit: num('limit') })
    return { voices, count: voices.length }
  }
  if (name === 'text_to_speech') {
    const data = await generateEleven('speech', str('text') ?? '', key, signal, {
      duration: 0,
      voice: str('voice_id'),
      model: str('model_id'),
    })
    return saveDataUrl(root, data, str('output_path'), 'speech')
  }
  if (name === 'sound_generation') {
    const data = await generateEleven('sound', str('text') ?? '', key, signal, {
      duration: num('duration_seconds') ?? 5,
    })
    return saveDataUrl(root, data, str('output_path'), 'sound')
  }
  if (name === 'generate_music') {
    const data = await generateEleven('music', str('prompt') ?? '', key, signal, {
      duration: num('duration_seconds') ?? 30,
    })
    return saveDataUrl(root, data, str('output_path'), 'music')
  }
  if (name === 'generate_image') {
    let jobId: string | undefined
    const data = await generateEleven('image', str('prompt') ?? '', key, signal, {
      duration: 0,
      model: str('model_id'),
      aspectRatio: str('aspect_ratio') as '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | undefined,
      onJob: (id) => {
        jobId = id
      },
    })
    return { ...saveDataUrl(root, data, str('output_path'), 'image'), ...(jobId && { job_id: jobId }) }
  }
  if (name === 'generate_video') {
    let reference: string | undefined
    const startPath = str('start_frame_path')
    if (startPath) {
      const file = readWorkspaceFile(root, startPath, 8 * 1024 * 1024)
      const mime = mimeForExt(file.ext)
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime))
        throw Error('start_frame_path must be a PNG, JPEG or WebP image.')
      reference = 'data:' + mime + ';base64,' + file.data.toString('base64')
    }
    let jobId: string | undefined
    const data = await generateEleven('video', str('prompt') ?? '', key, signal, {
      duration: num('duration_secs') ?? 6,
      aspectRatio: str('aspect_ratio') as '16:9' | '9:16' | undefined,
      resolution: str('resolution') as '720p' | '1080p' | undefined,
      model: str('model_id'),
      reference,
      onJob: (id) => {
        jobId = id
      },
    })
    return { ...saveDataUrl(root, data, str('output_path'), 'video'), ...(jobId && { job_id: jobId }) }
  }
  if (name === 'check_video_status') {
    const id = str('job_id') ?? ''
    const data = await generateEleven('video', '', key, signal, { duration: 6, resume: id })
    return { ...saveDataUrl(root, data, str('output_path'), 'video'), job_id: id }
  }
  if (name === 'speech_to_text') {
    const file = readWorkspaceFile(root, args.input_path, 25 * 1024 * 1024)
    return await transcribeEleven(file.data, file.name, mimeForExt(file.ext), key, signal, {
      model: str('model_id'),
      languageCode: str('language_code'),
      diarize: args.diarize === true,
    })
  }
  if (name === 'audio_isolation') {
    const file = readWorkspaceFile(root, args.input_path, 25 * 1024 * 1024)
    const data = await isolateElevenAudio(file.data, file.name, mimeForExt(file.ext), key, signal)
    return saveDataUrl(root, data, str('output_path'), 'isolated')
  }
  throw Error('Unknown ElevenLabs tool: ' + name)
}

function send(message: Data) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
}

export function startElevenMcpServer() {
  const controller = new AbortController()
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  let pending = Promise.resolve()

  rl.on('close', () => {
    controller.abort()
  })

  rl.on('line', (line) => {
    if (!line.trim()) return
    pending = pending.then(async () => {
      let msg: unknown
      try {
        msg = JSON.parse(line)
      } catch {
        return
      }
      if (!object(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return
      const id = msg.id
      const params = object(msg.params) ? msg.params : {}
      if (msg.method === 'notifications/initialized' || id === undefined) return
      try {
        if (msg.method === 'initialize') {
          const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
          const protocolVersion = supportedProtocols.includes(requested) ? requested : supportedProtocols[0]
          send({ id, result: { protocolVersion, capabilities: { tools: {} }, serverInfo } })
          return
        }
        if (msg.method === 'ping') {
          send({ id, result: {} })
          return
        }
        if (msg.method === 'tools/list') {
          send({ id, result: { tools } })
          return
        }
        if (msg.method === 'tools/call') {
          const name = typeof params.name === 'string' ? params.name : ''
          const args = object(params.arguments) ? params.arguments : {}
          try {
            const output = await runTool(name, args, controller.signal)
            send({
              id,
              result: {
                content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
                structuredContent: output,
              },
            })
          } catch (error) {
            const text = redact(
              error instanceof Error ? error.message : 'Tool failed.',
              process.env.ELEVENLABS_API_KEY || '',
            )
            send({ id, result: { isError: true, content: [{ type: 'text', text }] } })
          }
          return
        }
        send({ id, error: { code: -32601, message: 'Method not found' } })
      } catch (error) {
        const message = redact(
          error instanceof Error ? error.message : 'Internal error',
          process.env.ELEVENLABS_API_KEY || '',
        )
        send({ id, error: { code: -32603, message } })
      }
    })
  })
}

if (typeof require !== 'undefined' && require.main === module) startElevenMcpServer()
