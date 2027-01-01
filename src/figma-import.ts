import { decodeFig } from './fig-kiwi'
import { importVisual } from './visual-import'
import { importMB } from './import-formats'
import type { Files, unzip } from './archive'
import { convertFigma, type Layer } from './figma-layers'

const fail = 'Choose a local Figma .fig file or a Figma document or nodes JSON export.'
const visible = (n: Layer) => n?.visible !== false && !n?.internalOnly && n?.phase !== 'REMOVED'

function hierarchy(nodes: Layer[]) {
  // Native files store a flat list of changes, ordered within each parent
  // by a fractional position string. Resolve by GUID, never by layer name.
  const key = (guid: Layer) => {
    if (!Number.isInteger(guid?.sessionID) || !Number.isInteger(guid?.localID)) return ''
    return guid.sessionID + ':' + guid.localID
  }
  const registry = new Map<string, Layer>()
  for (const n of nodes) {
    const id = key(n.guid)
    if (!id) throw Error(fail)
    registry.set(id, { ...n, children: [] })
  }
  const roots: Layer[] = []
  for (const n of registry.values()) {
    const parent = registry.get(key(n.parentIndex?.guid))
    if (parent) parent.children.push(n)
    else if (n.type === 'DOCUMENT' || n.type === 'CANVAS') roots.push(n)
  }
  for (const { children } of registry.values()) {
    children.sort((a: Layer, b: Layer) => {
      const left = a.parentIndex?.position
      const right = b.parentIndex?.position
      return left === right ? 0 : left < right ? -1 : 1
    })
  }
  // Resolve local symbols lazily during rendering. A symbol can itself
  // contain instances, so never materialize an expanded tree here.
  const symbols = new WeakMap<Layer, Layer>()
  for (const n of registry.values()) {
    if (n.type !== 'INSTANCE' || n.children.length) continue
    const symbol = registry.get(key(n.symbolData?.symbolID))
    if (symbol?.type === 'SYMBOL') symbols.set(n, symbol)
  }
  return { roots, symbols }
}

function jsonTree(data: Layer): Layer[] {
  if (data?.document) return [data.document]
  if (data?.nodes && typeof data.nodes === 'object')
    return Object.values(data.nodes as Record<string, Layer>).flatMap((node) => node?.document ?? [])
  if (data?.type) return [data]
  throw Error(fail)
}

function artboards(roots: Layer[]) {
  const boards: Layer[] = []
  const visit = (n: Layer, depth: number) => {
    if (depth > 8 || typeof n?.type !== 'string') throw Error(fail)
    if (!visible(n)) return
    if (['DOCUMENT', 'CANVAS', 'PAGE', 'SECTION'].includes(n.type)) {
      if (!Array.isArray(n.children)) throw Error(fail)
      for (const child of n.children) visit(child, depth + 1)
    } else if (
      /^(?:FRAME|GROUP|SYMBOL|COMPONENT|COMPONENT_SET|INSTANCE|SLIDE|TEXT|RECTANGLE|ROUNDED_RECTANGLE|ELLIPSE|VECTOR|BOOLEAN_OPERATION|STAR|REGULAR_POLYGON|LINE|SHAPE_WITH_TEXT)$/.test(
        n.type,
      )
    )
      boards.push(n)
    if (boards.length > 48) throw Error('Export up to 48 Figma frames at a time.')
  }
  for (const root of roots) visit(root, 0)
  if (!boards.length) throw Error('No visible Figma frames found. Save a copy with visible layers.')
  return boards
}

export async function importFigma(file: File, unpack: typeof unzip) {
  const limit = importMB(file.name)
  if (file.size > limit * 1024 * 1024) throw Error('Choose a Figma file under ' + limit + ' MB.')
  const stem = file.name.replace(/\.(fig|json)$/i, '')
  if (/\.json$/i.test(file.name)) {
    let json: Layer
    try {
      json = JSON.parse(await file.text())
    } catch {
      throw Error(fail)
    }
    const boards = artboards(jsonTree(json))
    return convertFigma(json.name || stem, boards)
  }
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const files: Files = bytes[0] === 80 && bytes[1] === 75 ? await unpack(buffer) : new Map()
  const canvas = files.size ? files.get('canvas.fig') : bytes
  if (!canvas) throw Error(fail)
  try {
    const message = await decodeFig(canvas)
    const { roots, symbols } = hierarchy(message.nodeChanges)
    return convertFigma(stem, artboards(roots), files, message.blobs, symbols)
  } catch (error) {
    const preview = files.get('thumbnail.png')
    if (!preview) throw error
    const copy = await importVisual(new File([Uint8Array.from(preview)], stem + ' (preview).png'))
    copy.warnings.unshift(
      'Could only open the Figma thumbnail. Export SVG or Figma JSON for editable layers.',
    )
    return copy
  }
}
