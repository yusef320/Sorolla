import { motionScore } from './motion-score'
import { normalize, parse, photos } from './html'
import { checkNewFrame } from './markup'
import type { MotionSource } from './media-types'
import type { Workspace } from './model'

// Natural language only opts in to a local, scriptless render. It never grants
// permission to bill a second account or to execute a provider's program.
export function wantsVideo(request: string) {
  return (
    /\b(video|v[ií]deo|film|clip|movie|mp4|reel|trailer|animated 3d(?: render)?|3d (?:animation|flyover|flythrough))\b/i.test(
      request,
    ) &&
    /\b(create|make|want|need|animate|turn|generate|produce|render|build|convert|haz|hacer|crea|crear|convierte|genera|anima)\b/i.test(
      request,
    ) &&
    !/\b(how (do|to|would|can)|teach me|explain|tutorial|(?:don['’]t|do not|never) (?:create|make|generate|render|produce|build)|no quiero|c[oó]mo)\b/i.test(
      request,
    )
  )
}

// Naming a service for narration, or explicitly ruling one out, should
// still let the main model create the visual track locally.
export function wantsExternalVideo(request: string) {
  if (
    /\b(?:without|avoid|never|no|sin|don't|do not|don’t|except)\b.{0,32}\b(?:eleven\s*labs|11labs|veo)\b/i.test(
      request,
    )
  )
    return false
  if (/\bveo\b/i.test(request)) return true
  return (
    /\b(?:eleven\s*labs|11labs)\b/i.test(request) &&
    !/\b(?:voice(?:over)?|narrat(?:or|ion)|audio|music|speech|sound|voz|música)\b/i.test(request)
  )
}

export const motionRules = `For a new video or an editableScene revision return a complete animated scene:
{"answer":"Short description","motion":{"name":"Scene name","w":1280,"h":720,"duration":8,"html":"<html><head><style>…</style></head><body>…</body></html>"}}
Local H.264 at 24 fps, 1–30 seconds, even dimensions up to 1920×1080 or portrait equivalent. Compose for the requested aspect. Choreograph distinct beats with CSS @keyframes and both fill mode. Check poses at start, transitions and end. Use actual reference copy and artwork. For 3D use the native scene described below. Only for CSS effects, model the subject with connected faces in a shared perspective, preserve-3d through every ancestor, correct pivot points, occlusion, directional shading and contact shadows. Move the camera through depth. Keep opacity, filters and clipping off preserve-3d parents to avoid flattening.
You can compose synchronized audio in this same response with motion.score.layers. Each layer has wave (sine, triangle, square, saw or noise), optional attack and release in seconds, and notes as [startSeconds,durationSeconds,Hz,gain0to1,optionalEndHz]. Overlap notes for chords, sweep pitch or noise cutoff for effects. Omitted score preserves existing audio on edits, false clears the score.
Only supplied @asset(id) images, local fonts and inline SVG. No scripts, canvas, embeds, remote URLs, audio/video tags or @inline.`

export function motionContext(w: Workspace) {
  const job = w.media?.find((j) => j.design === w.active && j.id === w.activeVideo?.[w.active])
  if (!job?.motion || job.motion.html.length > 150000) return
  const { w: width, h, name, html } = job.motion
  return { w: width, h, name, html, score: job.motion.score ?? false, duration: job.duration }
}

export function parseMotion(w: Workspace, value: unknown): MotionSource {
  const input = value as Partial<MotionSource> | null
  if (
    !input ||
    typeof input.html !== 'string' ||
    input.html.length > 150000 ||
    typeof input.name !== 'string' ||
    !input.name.trim() ||
    input.name.length > 150
  )
    throw Error('A movie needs a complete, named animation scene.')
  const { w: width = 1280, h: height = 720, html } = input
  if (
    ![width, height].every((n) => Number.isInteger(n) && n >= 100 && n <= 1920) ||
    Math.min(width, height) > 1080
  )
    throw Error('Use up to 1920 × 1080 or 1080 × 1920 for video.')
  const images = w.data.assets.filter((a) => a.data.startsWith('data:image/')).map((a) => a.id)
  checkNewFrame(html, new Set([...Object.keys(photos), ...images]), 1)
  const clean = normalize(html)
  const doc = parse(clean)
  const scenes = doc.querySelectorAll('div[data-sorolla-3d]')
  if (scenes.length) {
    const parts = scenes[0].querySelectorAll('div[data-shape]')
    if (
      scenes.length !== 1 ||
      parts.length > 96 ||
      (!parts.length && scenes[0].getAttribute('data-terrain') !== 'teide')
    )
      throw Error('Use one 3D scene with terrain or up to 96 parts.')
  }
  if (
    doc.querySelector('audio,video,canvas') ||
    !doc.body.innerHTML.trim() ||
    (!scenes.length && (!/@keyframes\s+/i.test(clean) || !/animation(?:-name)?\s*:/i.test(clean)))
  )
    throw Error('The model did not include a playable CSS animation. Ask for a moving scene.')
  // Identity and routing fields are filled by dispatch, not parsed from JSON.
  return {
    score: motionScore(input.score),
    name: input.name.trim(),
    w: width,
    h: height,
    html: clean,
    provider: '',
    model: '',
  }
}
