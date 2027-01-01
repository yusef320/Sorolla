import { uid, photos } from './html'
import { chatContext, current, update } from './store'
import type { Attachment, Asset, FilePreview } from './model'

export const accepted = '.png,.jpeg,.jpg,.webp,.pdf,.md,.txt,.csv,.tsv,.json,.css,.html,.htm,.yaml,.yml'
const limit = 8 * 1024 * 1024
export const attachmentBusy = 'Wait for files to finish loading, then try again.'

// Taking over a file paste suppresses the browser's normal text insertion.
// Replace the selection and move the caret before starting the async file read.
export function pasteCaption(field: HTMLTextAreaElement, text: string, write: (value: string) => void) {
  if (!text || field.readOnly || field.disabled) return
  field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end')
  write(field.value)
}

// Decode the raster locally and re-encode only pixels. Do not send EXIF.
export async function imageInfo(
  file: Blob,
  name: string,
  linked?: string,
): Promise<Extract<Attachment, { kind: 'image' }>> {
  if (file.size > limit) throw Error('Choose an image under 8 MB.')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error('Choose a valid PNG, JPEG or WebP image.')
  })
  try {
    const { width, height } = bitmap
    const scale = Math.min(1, 1536 / Math.max(width, height))
    const preview = document.createElement('canvas')
    preview.width = Math.max(1, Math.round(width * scale))
    preview.height = Math.max(1, Math.round(height * scale))
    const ctx = preview.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0, preview.width, preview.height)
    let data = preview.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9)
    if (data.length > 1_900_000) {
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, preview.width, preview.height)
      data = preview.toDataURL('image/jpeg', 0.78)
    }
    if (data.length > 1_900_000) throw Error('Please use a smaller image.')
    preview.width = preview.height = 40
    ctx.drawImage(bitmap, 0, 0, 40, 40)
    const rgba = ctx.getImageData(0, 0, 40, 40).data
    const colors = new Map<number, { n: number; r: number; g: number; b: number }>()
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] < 128) continue
      const r = rgba[i],
        g = rgba[i + 1],
        b = rgba[i + 2]
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)
      const group = colors.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
      group.n++
      group.r += r
      group.g += g
      group.b += b
      colors.set(key, group)
    }
    const palette = [...colors.values()]
      .sort((a, b) => b.n - a.n)
      .slice(0, 6)
      .map(
        ({ n, r, g, b }) =>
          '#' +
          [r, g, b]
            .map((x) =>
              Math.round(x / n)
                .toString(16)
                .padStart(2, '0'),
            )
            .join(''),
      )
    return { kind: 'image', id: linked || uid(), name, data, width, height, palette, linked: !!linked }
  } finally {
    bitmap.close()
  }
}
export async function readAttachment(file: File): Promise<Attachment> {
  const name = file.name.replace(/[\u0000-\u001f]/g, '').slice(0, 180)
  if (/\.(png|jpe?g|webp)$/i.test(name)) return imageInfo(file, name)
  if (/\.pdf$/i.test(name)) {
    if (file.size > limit) throw Error('Choose a PDF under 8 MB.')
    const text = await window.studio.pdfText(new Uint8Array(await file.arrayBuffer()))
    return { kind: 'text', name, id: uid(), text }
  }
  if (!/\.(md|txt|csv|tsv|json|css|html?|ya?ml)$/i.test(name))
    throw Error(
      'Choose a picture, PDF, Markdown, plain text or data file. For audio, choose Transcribe audio.',
    )
  if (file.size > 160000) throw Error('Choose a shorter file, up to 40,000 characters.')
  const text = await file.text()
  if (text.length > 40000 || !text.trim() || text.includes('\x00'))
    throw Error('Choose a nonempty text file up to 40,000 characters.')
  return { kind: 'text', name, text, id: uid() }
}
export async function referenceImage(asset: Asset) {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(asset.data)) throw Error('Unsupported image.')
  const bytes = Uint8Array.from(atob(asset.data.split(',')[1]), (c) => c.charCodeAt(0))
  return imageInfo(
    new Blob([bytes], { type: asset.data.slice(5, asset.data.indexOf(';')) }),
    asset.name,
    asset.id,
  )
}
export function attach(
  target: string | { folder: string; chat: string; design: string },
  additions: Attachment[],
  replace?: string,
) {
  update((s) => {
    let chat =
      typeof target === 'string'
        ? current(s).c
        : chatContext(target.folder, target.chat, target.design, s)?.c
    // Moving a chat or its design keeps the chat ID. Only follow a unique
    // match in this library, never the active chat after a move or deletion.
    if (!chat && typeof target !== 'string') {
      for (const project of s.projects)
        for (const folder of project.workspaces)
          for (const candidate of folder.chats) {
            if (candidate.id !== target.chat) continue
            if (chat) return
            chat = candidate
          }
    }
    if (!chat || (typeof target === 'string' && chat.id !== target)) return
    const files = (chat.attachments ?? []).filter((f) => !replace || f.id !== replace)
    for (const item of additions) if (!files.some((f) => f.id === item.id)) files.push(item)
    if (files.length > 4) throw Error('Attach up to four files or frames at once.')
    if (files.reduce((n, f) => n + (f.kind === 'text' ? f.text.length : 0), 0) > 80000)
      throw Error('Keep attachments under 80,000 characters in total.')
    chat.attachments = files
  })
}
export function references(assets: Asset[]) {
  return [
    ...assets.filter((a) => /^data:image\/(png|jpeg|webp);base64,/.test(a.data)),
    ...Object.entries(photos).map(([id, data]) => ({ id, name: id, data })),
  ]
}

export function filePreview(file: Attachment, metadata: boolean): FilePreview {
  const ext = file.name.split('.').at(-1)?.toUpperCase()
  const detail =
    file.kind === 'image'
      ? metadata
        ? 'Palette only'
        : file.width + ' × ' + file.height
      : file.kind === 'frame'
        ? 'Design reference'
        : (ext && ext.length <= 5 ? ext + ' · ' : '') + file.text.length.toLocaleString() + ' characters'
  return { id: file.id, kind: file.kind, name: file.name, detail }
}
