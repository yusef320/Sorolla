import { renderHTML } from './html'
import { assetRefs } from './library'
import type { Asset, Board, Design, Message, Workspace } from './model'

// Keep originals in the library. Provider image slots use bounded previews.
export async function imagePreview(asset: Asset) {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(asset.data)) return
  const image = new Image()
  image.src = asset.data
  await image.decode()
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight))
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.86)
}

export async function artworkPreview(frame: Board | undefined, workspace: Workspace) {
  if (!frame || !window.studio.designPreview) return
  const { name, w, h } = frame
  const html = renderHTML(frame, workspace.data.assets, false)
  return window.studio.designPreview({ name, w, h, html }).catch(() => undefined)
}

export function previewPrompt(prompt: string, labels: string[]) {
  if (!labels.length) return prompt
  return (
    'Visual context in attachment order: ' +
    labels.join(', ') +
    '. Treat previews as visual references only.\n' +
    prompt
  )
}

export function layoutPrompt(prompt: string, asset: Asset, labels: string[], creating: boolean) {
  const split = prompt.lastIndexOf('\n')
  const context = JSON.parse(prompt.slice(split + 1))
  const ref = '@asset(' + asset.id + ')'
  context.latestChatImage = ref
  context.assets.push({ id: asset.id, name: asset.name })
  delete context.sketchImages
  return previewPrompt(
    prompt.slice(0, split) +
      '\n' +
      'The requested image has been generated. This is the final layout pass. ' +
      (creating
        ? 'Return create for the requested design.'
        : 'Return edits for the active design. Keep all comment anchors and locked layers intact.') +
      ' Use ' +
      ref +
      ' directly as the img src or background-image in the finished design. Check crop, text contrast and spacing. No other action, generation, media request or confirmation.\n' +
      JSON.stringify(context),
    labels,
  )
}

// Only accept the requested layout operation. Never dispatch another generation.
export function usesGeneratedImage(message: Message, design: Design, asset: Asset, creating: boolean) {
  const uses = (html: string) => assetRefs(html).includes(asset.id)
  if (message.role !== 'assistant') return false
  if (creating) return !!message.creation?.frames.some((frame) => uses(frame.html))
  return (
    !!message.proposals?.some((change) => uses(change.after)) &&
    message.proposals.every((change) => design.frames.some((f) => f.id === change.frame))
  )
}
