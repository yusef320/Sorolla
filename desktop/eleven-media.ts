import timers from 'node:timers/promises'

export type ElevenKind = 'speech' | 'sound' | 'music' | 'image' | 'video'
export type ElevenOptions = {
  duration: number
  voice?: string
  model?: string
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:3' | '3:4'
  resolution?: '720p' | '1080p'
  reference?: string
  onJob?: (id: string) => void
  resume?: string
}
export type ElevenVoice = {
  voice_id: string
  name: string
  category?: string
  description?: string
  labels?: Record<string, string>
}
export type ElevenTranscript = {
  text: string
  language_code?: string
  words?: { text: string; start: number; end: number; speaker_id?: string }[]
}

const base = 'https://api.elevenlabs.io/v1/'
const videoPath = 'flows/video'
const imagePath = 'flows/image'
const MiB = 1024 * 1024
const defaultVoice = '6WwXjDDEMyNmFG95zycZ' // Eldrin, an Infinity voice
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/
const keyPattern = /^[!-~]{1,512}$/
const videoModels = ['veo-3.1-fast-generate-001', 'veo-3.1-generate-001'] as const
const imageModels = ['gemini-2.5-flash-image', 'gemini-3-pro-image-preview'] as const
const videoRatios = ['16:9', '9:16'] as const
const imageRatios = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const
const videoResolutions = ['720p', '1080p'] as const

// Only locally written messages cross the IPC boundary. Provider responses can
// include the input, signed download URLs, and even values from request headers.
class MediaError extends Error {}

function checkKey(key: string) {
  if (typeof key !== 'string' || !keyPattern.test(key))
    throw new MediaError('Connect ElevenLabs in Settings → Connectors.')
}

function apiError(status: number, kind: ElevenKind | 'voices' | 'stt' | 'isolation') {
  if (status === 401 || status === 402)
    return new MediaError('Check your ElevenLabs API key and available credits.')
  if (status === 403)
    return new MediaError(
      'Check your ElevenLabs API key permissions and plan.' +
        (kind === 'video' || kind === 'image'
          ? ' Image and video require Pro or higher.'
          : kind === 'music'
            ? ' Music requires a paid plan.'
            : ''),
    )
  if (status === 404 && kind === 'speech')
    return new MediaError('Choose a voice ID available in your ElevenLabs account.')
  if (status === 404 && (kind === 'video' || kind === 'image'))
    return new MediaError('This generation is unavailable in the current ElevenLabs workspace.')
  if (status === 429) return new MediaError('ElevenLabs is busy or rate limited. Try again later.')
  if (status === 400 || status === 422)
    return new MediaError('ElevenLabs rejected the request. Check the prompt and media settings.')
  return new MediaError('ElevenLabs could not complete the request. Check your account before retrying.')
}

function redact(text: string, key: string) {
  return key.length >= 8 ? text.replaceAll(key, '[private]') : text
}

// Enforce the limit on decoded bytes even for chunked or compressed responses.
async function bytes(response: Response, limit: number, signal: AbortSignal) {
  if (!response.body) throw new MediaError('ElevenLabs returned an empty response.')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  const tooLarge = new MediaError('The ElevenLabs result is too large to import.')
  try {
    if (Number(response.headers.get('content-length')) > limit) throw tooLarge
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(chunks, length)
      length += value.length
      if (length > limit) throw tooLarge
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

function validImageMagic(data: Buffer, mime: string) {
  if (data.length < 12) return false
  if (mime === 'image/png') return data.toString('hex', 0, 8) === '89504e470d0a1a0a'
  if (mime === 'image/jpeg') return data.toString('hex', 0, 3) === 'ffd8ff'
  if (mime === 'image/webp')
    return data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP'
  return false
}

async function media(
  response: Response,
  format: 'audio' | 'video' | 'image',
  signal: AbortSignal,
  expectedMime?: string,
) {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (format === 'image') {
    const allowed = ['image/png', 'image/jpeg', 'image/webp']
    const invalid = new MediaError('Expected a PNG, JPEG or WebP image from ElevenLabs.')
    const mime =
      expectedMime && allowed.includes(expectedMime)
        ? expectedMime
        : type && allowed.includes(type)
          ? type
          : undefined
    if (type && type !== 'application/octet-stream' && !allowed.includes(type)) {
      await response.body?.cancel()
      throw invalid
    }
    const data = await bytes(response, 16 * MiB, signal)
    const detected =
      mime && validImageMagic(data, mime)
        ? mime
        : allowed.find((candidate) => validImageMagic(data, candidate))
    if (!detected) throw invalid
    return 'data:' + detected + ';base64,' + data.toString('base64')
  }
  const video = format === 'video'
  const mime = video ? 'video/mp4' : 'audio/mpeg'
  const invalid = new MediaError(
    video ? 'Expected an MP4 video from ElevenLabs.' : 'Expected MP3 audio from ElevenLabs.',
  )
  if (type && type !== mime && type !== 'application/octet-stream' && !(type === 'audio/mp3' && !video)) {
    await response.body?.cancel()
    throw invalid
  }
  const data = await bytes(response, (video ? 24 : 12) * MiB, signal)
  const valid = video
    ? data.length >= 12 && data.toString('latin1', 4, 8) === 'ftyp'
    : data.length >= 10 &&
      (data.toString('latin1', 0, 3) === 'ID3' || (data[0] === 255 && (data[1] & 0xe6) === 0xe2))
  if (!valid) throw invalid
  return 'data:' + mime + ';base64,' + data.toString('base64')
}

function audioRequest(
  kind: 'speech' | 'sound' | 'music',
  text: string,
  { duration, voice, model }: ElevenOptions,
) {
  if (kind === 'speech') {
    const id = voice?.trim() || defaultVoice
    if (!idPattern.test(id)) throw new MediaError('Enter an ElevenLabs voice ID.')
    const model_id = model && idPattern.test(model) ? model : 'eleven_multilingual_v2'
    return { path: 'text-to-speech/' + id, body: { text, model_id } }
  }
  if (kind === 'sound') {
    if (!Number.isFinite(duration) || duration < 0.5 || duration > 30)
      throw new MediaError('Choose a sound duration between 0.5 and 30 seconds.')
    return {
      path: 'sound-generation',
      body: { text, model_id: 'eleven_text_to_sound_v3', duration_seconds: duration },
    }
  }
  if (!Number.isFinite(duration) || duration < 3 || duration > 120)
    throw new MediaError('Choose a music duration between 3 and 120 seconds.')
  return {
    path: 'music',
    body: { prompt: text, model_id: 'music_v2_5', music_length_ms: Math.round(duration * 1000) },
  }
}

function startFrame(reference: string) {
  const invalid = new MediaError('Use a PNG, JPEG or WebP first frame up to 8 MB.')
  if (typeof reference !== 'string' || reference.length > Math.ceil((8 * MiB) / 3) * 4 + 32) throw invalid
  const match = /^data:(image\/(?:png|jpeg|webp));base64,/.exec(reference)
  if (!match) throw invalid
  const content = reference.slice(match[0].length)
  const data = Buffer.from(content, 'base64')
  if (data.length > 8 * MiB || data.length < 12 || data.toString('base64') !== content) throw invalid
  const mime = match[1]
  if (!validImageMagic(data, mime)) throw invalid
  return { type: 'inline_base64', content_base64: content, mime_type: mime }
}

async function job(response: Response, signal: AbortSignal, key: string, kind: 'video' | 'image') {
  const invalid = new MediaError(
    kind === 'video'
      ? 'ElevenLabs returned an invalid video status.'
      : 'ElevenLabs returned an invalid image status.',
  )
  const data = await bytes(response, 64 * 1024, signal)
  let result
  try {
    result = JSON.parse(data.toString('utf8'))
  } catch {
    throw invalid
  }
  if (typeof result?.id !== 'string' || !idPattern.test(result.id)) throw invalid
  // An echoed secret must never become a persisted job ID or part of a URL.
  if (
    result.id === key ||
    (key.length >= 8 &&
      (result.id.includes(key) ||
        (typeof result.content_url === 'string' && result.content_url.includes(key))))
  )
    throw invalid
  return result as Record<string, unknown> & { id: string }
}

// The Flows API documents a signed Google Storage URL. Only this origin may
// receive the URL, with no API credentials and no redirects to another host.
async function download(result: Record<string, unknown>, format: 'video' | 'image', signal: AbortSignal) {
  const raw = result.content_url
  const invalid = new MediaError(
    format === 'video'
      ? 'ElevenLabs returned an unsupported video download link.'
      : 'ElevenLabs returned an unsupported image download link.',
  )
  const mime = typeof result.content_mime_type === 'string' ? result.content_mime_type : ''
  const mimeOk =
    format === 'video' ? mime === 'video/mp4' : ['image/png', 'image/jpeg', 'image/webp'].includes(mime)
  if (!mimeOk || typeof raw !== 'string' || raw.length > 8192 || !URL.canParse(raw)) throw invalid
  const url = new URL(raw)
  if (
    url.protocol !== 'https:' ||
    url.host !== 'storage.googleapis.com' ||
    url.username ||
    url.password ||
    url.hash
  )
    throw invalid
  const response = await fetch(url.href, { method: 'GET', signal, redirect: 'error', credentials: 'omit' })
  if (!response.ok) {
    await response.body?.cancel()
    throw new MediaError(
      format === 'video'
        ? 'The video download failed. Check its status to get a new link.'
        : 'The image download failed. Check its status to get a new link.',
    )
  }
  return media(response, format, signal, mime)
}

function flowFailure(reason: unknown, kind: 'video' | 'image') {
  if (reason === 'moderated')
    return new MediaError(
      kind === 'video'
        ? 'ElevenLabs declined this video. Change the prompt or first frame.'
        : 'ElevenLabs declined this image. Change the prompt.',
    )
  if (reason === 'charging_failed') return new MediaError('Check your ElevenLabs credits and plan.')
  if (reason === 'invalid_parameters')
    return new MediaError(
      kind === 'video'
        ? 'ElevenLabs could not use these video settings.'
        : 'ElevenLabs could not use these image settings.',
    )
  return new MediaError(
    kind === 'video'
      ? 'ElevenLabs could not generate this video.'
      : 'ElevenLabs could not generate this image.',
  )
}

type Request = (path: string, body?: object) => Promise<Response>
async function flow(
  kind: 'video' | 'image',
  request: Request,
  signal: AbortSignal,
  prompt: string,
  options: ElevenOptions,
  key: string,
) {
  const endpoint = kind === 'video' ? videoPath : imagePath
  let id = options.resume
  let wait = 0
  if (id === undefined) {
    let payload: Record<string, unknown>
    if (kind === 'video') {
      if (![4, 6, 8].includes(options.duration)) throw new MediaError('Choose a 4, 6 or 8 second video.')
      const model_id = options.model ?? videoModels[0]
      if (!videoModels.includes(model_id as (typeof videoModels)[number]))
        throw new MediaError('Choose a supported ElevenLabs video model.')
      const aspect_ratio = options.aspectRatio ?? '16:9'
      if (!videoRatios.includes(aspect_ratio as (typeof videoRatios)[number]))
        throw new MediaError('Choose a 16:9 or 9:16 video aspect ratio.')
      const resolution = options.resolution ?? '720p'
      if (!videoResolutions.includes(resolution as (typeof videoResolutions)[number]))
        throw new MediaError('Choose a 720p or 1080p video resolution.')
      payload = {
        model_id,
        prompt,
        duration_secs: options.duration,
        aspect_ratio,
        resolution,
        generate_audio: true,
        start_frame: options.reference ? startFrame(options.reference) : undefined,
      }
    } else {
      const model_id = options.model ?? imageModels[0]
      if (!imageModels.includes(model_id as (typeof imageModels)[number]))
        throw new MediaError('Choose a supported ElevenLabs image model.')
      if (options.aspectRatio && !imageRatios.includes(options.aspectRatio as (typeof imageRatios)[number]))
        throw new MediaError('Choose a supported image aspect ratio.')
      payload = {
        model_id,
        prompt,
        ...(options.aspectRatio && { aspect_ratio: options.aspectRatio }),
      }
    }
    const response = await request(endpoint, payload)
    const submitted = await job(response, signal, key, kind)
    if (submitted.status !== 'pending' && submitted.status !== 'generating')
      throw new MediaError(
        kind === 'video'
          ? 'ElevenLabs did not confirm the video request.'
          : 'ElevenLabs did not confirm the image request.',
      )
    id = submitted.id
    options.onJob?.(id)
    wait = kind === 'video' ? 10000 : 3000
  } else if (typeof id !== 'string' || !idPattern.test(id)) {
    throw new MediaError(
      kind === 'video' ? 'Choose a valid ElevenLabs video job.' : 'Choose a valid ElevenLabs image job.',
    )
  }

  // A resume only performs reads. Never retry a billable POST, even on 429.
  while (true) {
    if (wait) await timers.setTimeout(wait, undefined, { signal })
    wait =
      kind === 'video'
        ? Math.min(60000, Math.max(10000, wait * 2))
        : Math.min(15000, Math.max(3000, wait * 2))
    const response = await request(endpoint + '/' + id)
    if (response.status === 429) continue
    const result = await job(response, signal, key, kind)
    if (result.id !== id)
      throw new MediaError(
        kind === 'video'
          ? 'ElevenLabs returned a different video job.'
          : 'ElevenLabs returned a different image job.',
      )
    if (result.status === 'completed') return download(result, kind, signal)
    if (result.status === 'failed') throw flowFailure(result.failure_reason, kind)
    if (result.status !== 'pending' && result.status !== 'generating')
      throw new MediaError(
        kind === 'video'
          ? 'ElevenLabs returned an unknown video status.'
          : 'ElevenLabs returned an unknown image status.',
      )
  }
}

export async function generateEleven(
  kind: ElevenKind,
  prompt: string,
  key: string,
  signal: AbortSignal,
  options: ElevenOptions,
): Promise<string> {
  if (!['speech', 'sound', 'music', 'image', 'video'].includes(kind))
    throw new MediaError('Choose a media type.')
  checkKey(key)
  if (options.resume !== undefined && kind !== 'video' && kind !== 'image')
    throw new MediaError('Only video and image jobs can be resumed.')
  const limit = kind === 'sound' ? 450 : 4000
  if (
    options.resume === undefined &&
    (typeof prompt !== 'string' || prompt.length > limit || !prompt.trim())
  )
    throw new MediaError('Enter between 1 and ' + limit + ' characters.')
  const timeout = AbortSignal.timeout((kind === 'video' ? 15 : 3) * 60000)
  const active = AbortSignal.any([signal, timeout])
  const request: Request = async (path, body) => {
    active.throwIfAborted()
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: active,
      credentials: 'omit',
      redirect: 'error',
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (body || response.status !== 429) throw apiError(response.status, kind)
    }
    return response
  }
  try {
    active.throwIfAborted()
    let result
    if (kind === 'video' || kind === 'image') {
      result = await flow(kind, request, active, prompt, options, key)
    } else {
      const { path, body } = audioRequest(kind, prompt, options)
      const response = await request(path + '?output_format=mp3_44100_128', body)
      result = await media(response, 'audio', active)
    }
    active.throwIfAborted()
    return result
  } catch (error) {
    if (signal.aborted)
      throw new MediaError('Stopped waiting. ElevenLabs may still complete and charge for the request.')
    if (timeout.aborted)
      throw new MediaError('ElevenLabs timed out. Check the generation before starting another request.')
    if (error instanceof MediaError) throw error
    throw new MediaError(
      'Lost connection to ElevenLabs. Check the generation before starting another request.',
    )
  }
}

export async function listElevenVoices(
  key: string,
  signal: AbortSignal,
  options: { search?: string; limit?: number } = {},
): Promise<ElevenVoice[]> {
  checkKey(key)
  const timeout = AbortSignal.timeout(30000)
  const active = AbortSignal.any([signal, timeout])
  try {
    active.throwIfAborted()
    const response = await fetch(base + 'voices', {
      method: 'GET',
      headers: { 'xi-api-key': key },
      signal: active,
      credentials: 'omit',
      redirect: 'error',
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw apiError(response.status, 'voices')
    }
    const raw = await bytes(response, 2 * MiB, active)
    let parsed: unknown
    try {
      parsed = JSON.parse(raw.toString('utf8'))
    } catch {
      throw new MediaError('ElevenLabs returned an invalid voices list.')
    }
    const items = (parsed as { voices?: unknown })?.voices
    if (!Array.isArray(items)) throw new MediaError('ElevenLabs returned an invalid voices list.')
    const query = options.search?.trim().toLowerCase() ?? ''
    const limit = Math.max(1, Math.min(100, Math.round(options.limit ?? 30)))
    const voices: ElevenVoice[] = []
    for (const entry of items) {
      if (!entry || typeof entry !== 'object') continue
      const v = entry as Record<string, unknown>
      if (typeof v.voice_id !== 'string' || !idPattern.test(v.voice_id) || typeof v.name !== 'string')
        continue
      const labels: Record<string, string> = {}
      if (v.labels && typeof v.labels === 'object' && !Array.isArray(v.labels))
        for (const [k, val] of Object.entries(v.labels))
          if (typeof val === 'string') labels[k.slice(0, 40)] = redact(val.slice(0, 120), key)
      const voice: ElevenVoice = {
        voice_id: v.voice_id,
        name: redact(v.name.slice(0, 120), key),
        ...(typeof v.category === 'string' && { category: redact(v.category.slice(0, 60), key) }),
        ...(typeof v.description === 'string' &&
          v.description.trim() && { description: redact(v.description.trim().slice(0, 240), key) }),
        ...(Object.keys(labels).length && { labels }),
      }
      if (query) {
        const haystack = [
          voice.name,
          voice.category ?? '',
          voice.description ?? '',
          ...Object.values(labels),
        ]
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(query)) continue
      }
      voices.push(voice)
      if (voices.length >= limit) break
    }
    return voices
  } catch (error) {
    if (signal.aborted) throw new MediaError('Cancelled listing ElevenLabs voices.')
    if (timeout.aborted) throw new MediaError('ElevenLabs timed out while listing voices.')
    if (error instanceof MediaError) throw error
    throw new MediaError('Lost connection to ElevenLabs while listing voices.')
  }
}

export async function transcribeEleven(
  audioData: Uint8Array,
  filename: string,
  mimeType: string,
  key: string,
  signal: AbortSignal,
  options: { model?: string; languageCode?: string; diarize?: boolean } = {},
): Promise<ElevenTranscript> {
  checkKey(key)
  if (!audioData.byteLength || audioData.byteLength > 25 * MiB)
    throw new MediaError('Provide an audio or video file up to 25 MB.')
  const timeout = AbortSignal.timeout(3 * 60000)
  const active = AbortSignal.any([signal, timeout])
  try {
    active.throwIfAborted()
    const form = new FormData()
    const model = options.model && idPattern.test(options.model) ? options.model : 'scribe_v2'
    form.set('model_id', model)
    if (options.languageCode && /^[a-zA-Z-]{2,12}$/.test(options.languageCode))
      form.set('language_code', options.languageCode)
    if (options.diarize) form.set('diarize', 'true')
    const blobBytes = new Uint8Array(audioData)
    form.set(
      'file',
      new Blob([blobBytes], { type: mimeType || 'application/octet-stream' }),
      filename || 'audio.mp3',
    )
    const response = await fetch(base + 'speech-to-text', {
      method: 'POST',
      headers: { 'xi-api-key': key },
      body: form,
      signal: active,
      credentials: 'omit',
      redirect: 'error',
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw apiError(response.status, 'stt')
    }
    const raw = await bytes(response, 4 * MiB, active)
    let parsed: unknown
    try {
      parsed = JSON.parse(raw.toString('utf8'))
    } catch {
      throw new MediaError('ElevenLabs returned an invalid transcript.')
    }
    if (!parsed || typeof parsed !== 'object' || typeof (parsed as { text?: unknown }).text !== 'string')
      throw new MediaError('ElevenLabs returned an invalid transcript.')
    const data = parsed as Record<string, unknown>
    const words = Array.isArray(data.words)
      ? data.words
          .filter(
            (w): w is Record<string, unknown> =>
              !!w &&
              typeof w === 'object' &&
              typeof (w as Record<string, unknown>).text === 'string' &&
              typeof (w as Record<string, unknown>).start === 'number' &&
              typeof (w as Record<string, unknown>).end === 'number',
          )
          .slice(0, 5000)
          .map((w) => ({
            text: redact(String(w.text), key),
            start: Number(w.start),
            end: Number(w.end),
            ...(typeof w.speaker_id === 'string' && { speaker_id: redact(w.speaker_id, key) }),
          }))
      : undefined
    return {
      text: redact(String(data.text), key),
      ...(typeof data.language_code === 'string' && { language_code: data.language_code }),
      ...(words?.length && { words }),
    }
  } catch (error) {
    if (signal.aborted) throw new MediaError('Stopped waiting for ElevenLabs transcription.')
    if (timeout.aborted) throw new MediaError('ElevenLabs timed out while transcribing audio.')
    if (error instanceof MediaError) throw error
    throw new MediaError('Lost connection to ElevenLabs while transcribing audio.')
  }
}

export async function isolateElevenAudio(
  audioData: Uint8Array,
  filename: string,
  mimeType: string,
  key: string,
  signal: AbortSignal,
): Promise<string> {
  checkKey(key)
  if (!audioData.byteLength || audioData.byteLength > 25 * MiB)
    throw new MediaError('Provide an audio file up to 25 MB.')
  const timeout = AbortSignal.timeout(3 * 60000)
  const active = AbortSignal.any([signal, timeout])
  try {
    active.throwIfAborted()
    const form = new FormData()
    const blobBytes = new Uint8Array(audioData)
    form.set('audio', new Blob([blobBytes], { type: mimeType || 'audio/mpeg' }), filename || 'audio.mp3')
    const response = await fetch(base + 'audio-isolation', {
      method: 'POST',
      headers: { 'xi-api-key': key },
      body: form,
      signal: active,
      credentials: 'omit',
      redirect: 'error',
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw apiError(response.status, 'isolation')
    }
    return await media(response, 'audio', active)
  } catch (error) {
    if (signal.aborted) throw new MediaError('Stopped waiting for ElevenLabs audio isolation.')
    if (timeout.aborted) throw new MediaError('ElevenLabs timed out while isolating audio.')
    if (error instanceof MediaError) throw error
    throw new MediaError('Lost connection to ElevenLabs while isolating audio.')
  }
}
