import type { CanvasNote } from '../model'

// Claude exports both a keyed boards table and an ordered artboards array.
export function artboardTable(entries: unknown) {
  if (!Array.isArray(entries)) return
  const boards = Object.create(null)
  for (const entry of entries) {
    if (typeof entry?.file !== 'string' || !entry.file) continue
    boards[entry.file] = entry
  }
  return boards
}

export function canvasAnnotations(index?: string): CanvasNote[] {
  if (!index) return []
  let annotations
  try {
    annotations = JSON.parse(index.replace(/^\ufeff/, ''))?.annotations
  } catch {
    return []
  }
  return readAnnotations(annotations)
}

function readAnnotations(annotations: unknown): CanvasNote[] {
  if (!Array.isArray(annotations)) return []
  return annotations.flatMap((note, source) => {
    if (!Number.isFinite(note?.x) || !Number.isFinite(note.y) || typeof note.text !== 'string') return []
    const title = note.kind === 'title1'
    const size = Number.isFinite(note.size) ? Math.min(256, Math.max(10, note.size)) : title ? 128 : 24
    const width = title ? note.maxW : note.w
    const w = Number.isFinite(width) ? Math.min(10000, Math.max(80, width)) : 480
    return [
      {
        id: 'import-' + source,
        source,
        x: Number(note.x),
        y: Number(note.y),
        text: String(note.text),
        title,
        size,
        w,
        fill: typeof note.fill === 'string' ? note.fill : undefined,
      },
    ]
  })
}

// Leave unsupported records, original IDs and unmodified fields intact.
export function writeAnnotations(original: unknown, notes: CanvasNote[]) {
  const records = Array.isArray(original) ? original : []
  const before = new Map(readAnnotations(records).map((n) => [n.source, n]))
  const after = new Map(notes.map((n) => [n.source, n]))
  const result = records.flatMap((raw, i) => {
    const prev = before.get(i)
    if (!prev) return [raw]
    const next = after.get(i)
    if (!next) return []
    const record = { ...raw }
    for (const key of ['text', 'x', 'y', 'size', 'fill'] as const)
      if (prev[key] !== next[key]) record[key] = next[key]
    if (prev.title !== next.title) record.kind = next.title ? 'title1' : 'sticky'
    if (prev.w !== next.w || prev.title !== next.title) record[next.title ? 'maxW' : 'w'] = next.w
    return [record]
  })
  for (const { source, id, x, y, text, title, size, w, fill } of notes) {
    if (source !== undefined) continue
    result.push({
      id,
      x,
      y,
      text,
      size,
      ...(title ? { kind: 'title1', maxW: w } : { kind: 'sticky', w, fill }),
    })
  }
  return result
}
