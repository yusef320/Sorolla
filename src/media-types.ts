export const mediaTitles = {
  image: 'Image',
  video: 'Video',
  speech: 'Voiceover',
  sound: 'Sound effect',
  music: 'Music',
}
export type MediaKind = keyof typeof mediaTitles
export type MediaSuggestion = {
  place?: boolean
  reference?: 'latest'
  kind: MediaKind
  prompt: string
  duration?: number
  voice?: string
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:3' | '3:4'
  resolution?: '720p' | '1080p'
  frame?: string
  target?: string
}
export type MediaOrigin = { chat: string; message: number }
export type MediaOpen = Partial<MediaSuggestion> & {
  fullscreen?: boolean
  eleven?: boolean
  origin?: MediaOrigin
  jobId?: string
  commentId?: string
  referenceId?: string
}
export const imageModels = {
  codex: 'Codex',
  'gpt-image-2': 'GPT Image 2',
  'gpt-image-2.5-sunburst': 'GPT Image 2.5 Sunburst',
  elevenlabs: 'ElevenLabs',
} as const
export type ImageModel = keyof typeof imageModels
export const changedImageAccount =
  'The Codex account changed. No image request was sent. Check the account in Settings, then retry.'
export const usesElevenLabs = (kind: MediaKind, imageModel: ImageModel = 'codex') =>
  kind !== 'image' || imageModel === 'elevenlabs'
export type MediaRequest = {
  imageModel?: ImageModel
  kind: MediaKind
  prompt: string
  duration: number
  voice?: string
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:3' | '3:4'
  resolution?: '720p' | '1080p'
  reference?: string
  resume?: string
}
export type LocalMedia = {
  id: string
  kind: 'video' | 'speech'
  name: string
  size: number
  duration: number
  converted: boolean
}
// Times are seconds. A layer references another local job in this project,
// never a file path or a second copy of the recording.
export type AudioLayer = {
  id: string
  source: string
  start: number
  trim: number
  duration: number
  volume: number
  muted: boolean
}
export type VideoBlock = {
  id: string
  source: string
  start: number
  trim: number
  duration: number
  hidden?: boolean
}
export type SourceAudioBlock = {
  id: string
  start: number
  trim: number
  duration: number
  volume: number
  muted: boolean
}
export type VideoAdjustments = {
  brightness: number
  contrast: number
  saturation: number
  exposure: number
}
export type VideoCaption = {
  id: string
  text: string
  x: number
  y: number
  start: number
  end: number
  color: string
  size: number
  bold: boolean
  align: 'left' | 'center' | 'right'
  background: boolean
}
/** Picture sizes are the shorter side in pixels. Leave one out to keep the original. */
export type VideoOutput = {
  format: 'mp4' | 'mov' | 'gif' | 'm4a' | 'wav'
  codec?: 'h264' | 'hevc' | 'prores'
  side?: number
  quality?: 'high' | 'medium' | 'low'
  fps?: number
  sound?: boolean
}
export type VideoExport = {
  id: string
  name?: string
  output?: VideoOutput
  sourceVolume?: number
  sourceMuted?: boolean
  clips?: VideoBlock[]
  sourceAudio?: SourceAudioBlock[]
  adjust?: VideoAdjustments
  mix?: AudioLayer[]
  overlays?: { start: number; end: number; data: string }[]
}
/** All times use the source clip's clock. Regions use normalized picture coordinates. */
export type VideoEditRequest = {
  id: string
  track?: 'audio' | 'video'
  keep?: { start: number; end: number }[]
  recolor?: {
    from: string
    to: string
    tolerance?: number
    start?: number
    end?: number
    region?: { x: number; y: number; w: number; h: number }
  }[]
}
// Position is relative to the image itself, excluding any letterboxing.
// Only a marker and its text persist. The still is captured for a single turn.
export type VideoComment = {
  id: string
  at: number
  x: number
  y: number
  body: string
  sent?: boolean
}
export function commentTime(seconds: number) {
  const ms = Math.round(seconds * 1000)
  return (
    Math.floor(ms / 60000) +
    ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}
export type MotionSource = {
  score?: import('./motion-score').MotionScore | false
  html: string
  w: number
  h: number
  name: string
  provider: string
  model: string
}
export type MediaJob = MediaRequest & {
  earlierSource?: string
  filmEdit?: VideoEditRequest
  motion?: MotionSource
  comments?: VideoComment[]
  sourceVolume?: number
  sourceMuted?: boolean
  clips?: VideoBlock[]
  sourceAudio?: SourceAudioBlock[]
  adjust?: VideoAdjustments
  mix?: AudioLayer[]
  overlays?: VideoCaption[]
  local?: Pick<LocalMedia, 'name' | 'size' | 'converted'>
  id: string
  design: string
  frame: string
  target?: string
  targetSource?: string
  stage: 'queued' | 'generating' | 'ready' | 'stopped' | 'failed' | 'interrupted'
  created: number
  error?: string
  parent?: string
  referenceLabel?: string
  remoteId?: string
  placed?: string
  origin?: MediaOrigin
}

export const maxPrompt = (kind: MediaKind) => (kind === 'sound' ? 450 : 4000)
export function durationFor(kind: MediaKind, value?: number) {
  const clean = Number.isFinite(value) ? Math.round(value!) : 0
  switch (kind) {
    case 'music':
      return Math.max(3, Math.min(120, clean || 30))
    case 'sound':
      return Math.max(1, Math.min(30, clean || 5))
    case 'video':
      return clean <= 4 && clean > 0 ? 4 : clean === 5 || clean === 6 ? 6 : 8
    default:
      return 0
  }
}
export function parseMedia(value: unknown): MediaSuggestion | undefined {
  if (!value || typeof value !== 'object') return
  const obj = value as Record<string, unknown>
  if (typeof obj.kind !== 'string' || !Object.hasOwn(mediaTitles, obj.kind)) return
  const kind = obj.kind as MediaKind
  if (typeof obj.prompt !== 'string' || !obj.prompt.trim() || obj.prompt.length > 4000) return
  const id = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,60}$/.test(v) ? v : undefined)
  const voice =
    kind === 'speech' && typeof obj.voice === 'string' && /^[\w-]{1,80}$/.test(obj.voice.trim())
      ? obj.voice.trim()
      : undefined
  const aspectRatio =
    typeof obj.aspectRatio === 'string' &&
    (kind === 'video'
      ? ['16:9', '9:16'].includes(obj.aspectRatio)
      : kind === 'image' && ['1:1', '16:9', '9:16', '4:3', '3:4'].includes(obj.aspectRatio))
      ? (obj.aspectRatio as MediaSuggestion['aspectRatio'])
      : undefined
  const resolution =
    kind === 'video' && typeof obj.resolution === 'string' && ['720p', '1080p'].includes(obj.resolution)
      ? (obj.resolution as MediaSuggestion['resolution'])
      : undefined
  return {
    kind,
    prompt: obj.prompt.trim(),
    ...(kind === 'image' && obj.place === true && { place: true }),
    ...(kind === 'image' && obj.reference === 'latest' && { reference: 'latest' as const }),
    ...(typeof obj.duration === 'number' && { duration: durationFor(kind, obj.duration) }),
    ...(voice && { voice }),
    ...(aspectRatio && { aspectRatio }),
    ...(resolution && { resolution }),
    ...(id(obj.frame) && { frame: id(obj.frame) }),
    ...(id(obj.target) && { target: id(obj.target) }),
  }
}
// Only infer a missing brief from a direct request in the current message.
export function inferMedia(text: string): MediaSuggestion | undefined {
  if (
    /\b(how (do|to|would|can)|teach me|explain|tutorial|how much|tool for|landing page|slides?|poster|storyboard|mockup|interface|larger|smaller|bigger|wider|crop|resize|template|website|button|c[oó]mo)\b/i.test(
      text,
    )
  )
    return
  if (
    !/\b(generate|create|make|render|draw|compose|genera|crea|haz|produce|dibuja|renderiza|comp[oó]n)\b/i.test(
      text,
    ) ||
    /\b(don.t|never|not|no|without|sin)\b/i.test(text)
  )
    return
  const kind = /\b(video|clip|v[ií]deo|movie|film)\b/i.test(text)
    ? 'video'
    : /\b(voice[ -]?over|narration|speech|narraci[oó]n|locuci[oó]n)\b/i.test(text)
      ? 'speech'
      : /\b(soundtrack|music|song|m[uú]sica|canci[oó]n)\b/i.test(text)
        ? 'music'
        : /\b(sound effect|sfx|sonido|audio)\b/i.test(text)
          ? 'sound'
          : /\b(image|illustration|photo|picture|imagen|foto|ilustraci[oó]n)\b/i.test(text)
            ? 'image'
            : undefined
  return kind ? parseMedia({ kind, prompt: text }) : undefined
}

// The model understands contextual requests like “another one, in watercolor”.
// Keep explicit opt-outs and requests for instructions out of the automatic queue.
export function allowsChatImage(text: string) {
  const request = text.replace(/\b(?:don['’]?t|do not|never) ask(?: me)? (?:first|before)\b/gi, '')
  return (
    !!request.trim() &&
    !/\b(?:don['’]?t|do not|never|avoid|without|instead of|no|sin)\s+(?:actually\s+)?(?:generat(?:e|ing)|creat(?:e|ing)|mak(?:e|ing)|render(?:ing)?|draw(?:ing)?|paint(?:ing)?|images?|pictures?|generes|generar)\b/i.test(
      request,
    ) &&
    !/\b(?:how (?:to|can i|do i|would i)|explain|tutorial|prompt only|only (?:the |a )?prompt|ask (?:me )?(?:first|before))\b/i.test(
      request,
    ) &&
    !/\b(?:write|create|give|draft|make|generate)\b.{0,30}\b(?:image |art )?prompt\b/i.test(request)
  )
}
