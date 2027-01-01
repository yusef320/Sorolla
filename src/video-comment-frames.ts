import { referenceImage } from './attachments'
import { uid } from './html'
import { commentTime, type VideoComment } from './media-types'
import type { Attachment } from './model'
import { textOnly, type Provider } from './provider-options'

// Sample the footage underneath the pin, before any editable title or comment
// overlays. A matching hue is a useful editing cue, not an object mask.
function sourceColor(player: HTMLVideoElement, note: VideoComment) {
  const { videoWidth: w, videoHeight: h } = player
  if (!w || !h) return
  const pixel = document.createElement('canvas')
  pixel.width = pixel.height = 1
  const ctx = pixel.getContext('2d')
  if (!ctx) return
  const x = Math.min(w - 1, Math.floor(note.x * w))
  const y = Math.min(h - 1, Math.floor(note.y * h))
  ctx.drawImage(player, x, y, 1, 1, 0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}

// Snapshot synchronously before encoding. A still must correspond to this
// exact time and clip, never to the next seek or the user's chat draft.
export async function videoCommentFiles(
  player: HTMLVideoElement,
  note: VideoComment,
  clip: string,
  provider: Provider,
  capture: (name: string) => Promise<{ name: string; data: string }>,
): Promise<Attachment[]> {
  if (
    !player.paused ||
    player.seeking ||
    player.readyState < 2 ||
    Math.abs(player.currentTime - note.at) > 0.001
  )
    throw Error('Wait for the frame to load and send again.')
  const time = commentTime(note.at)
  const color = sourceColor(player, note)
  const files: Attachment[] = [
    {
      kind: 'text',
      name: 'Video at ' + time,
      id: uid(),
      videoClip: clip,
      text: [
        'Comment at ' + time + ' of ' + commentTime(player.duration) + '.',
        'Focus on the point ' +
          (note.x * 100).toFixed(2) +
          '% from the left and ' +
          (note.y * 100).toFixed(2) +
          '% from the top of the video frame.',
        color && 'Source pixel under the pin before text overlays: ' + color + ' (sRGB).',
        textOnly(provider)
          ? 'No image, audio or movie is attached.'
          : 'One still at this timestamp is attached. No audio or movie is attached.',
      ]
        .filter(Boolean)
        .join(' '),
    },
  ]
  if (!textOnly(provider)) {
    const still = await capture('Frame at ' + time)
    const image = await referenceImage({ ...still, id: uid() })
    if (image.kind === 'image') files.push({ ...image, linked: false })
  }
  return files
}
