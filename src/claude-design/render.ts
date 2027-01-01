import { linkScreens, paths, resourceLoader, stillHTML, embedded, mediaType, type Files } from '../archive'
import { parse, photos } from '../html'
import type { Asset, Board, Design } from '../model'
import { draw } from './draw'
import type { DCInput, DCIssue } from './runtime'
import { closure, isComponent, type ClaudeProject, type ProjectFile } from './source'

type Drawable = Pick<Design, 'frames' | 'claude'>
export type Still = {
  html: string
  issues: DCIssue[]
  failed?: string
  /** Project files that became workspace assets because this still shows them. */
  assets: { path: string; asset: Asset }[]
}

const bytesOf = (file: ProjectFile) =>
  file.data !== undefined
    ? Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))
    : new TextEncoder().encode(file.text ?? '')
const decoded = new WeakMap<object, Files>()
function projectBytes(project?: ClaudeProject) {
  if (!project) return new Map<string, Uint8Array<ArrayBuffer>>() as Files
  let files = decoded.get(project)
  if (!files) {
    files = new Map()
    for (const [path, file] of Object.entries(project.files))
      if (!isComponent(path)) files.set(path, file.asset ? new Uint8Array() : bytesOf(file))
    decoded.set(project, files)
  }
  return files
}

function resources(design: Drawable, assets: Asset[], warnings: Set<string>) {
  const files: Files = new Map(projectBytes(design.claude))
  // Keeps the project folder itself as the root of absolute paths.
  files.set('canvas.json', new Uint8Array())
  for (const { dc } of design.frames) if (dc) files.set(dc.path, new Uint8Array())
  const byId = new Map(assets.map((a) => [a.id, a]))
  const known = new Map<string, Asset>()
  for (const [path, { asset }] of Object.entries(design.claude?.files ?? {})) {
    const found = asset && byId.get(asset)
    if (found) known.set(path, found)
  }
  const resolve = paths(files)
  const allowed = (id: string) => byId.has(id) || Object.hasOwn(photos, id)
  return {
    files,
    known,
    resolve,
    allowed,
    loader: resourceLoader(files, resolve, warnings, known, allowed),
  }
}

export async function renderStill(design: Drawable, frame: Board, assets: Asset[]): Promise<Still> {
  const { path } = frame.dc!
  const still = await draw({
    entry: path,
    files: closure(design, path),
    width: frame.w,
    height: frame.h,
  })
  const { known, allowed, loader } = resources(design, assets, new Set())
  const before = new Set(known.keys())
  const doc = parse(still.html.replace(/@asset\(([\w-]+)\)/g, (token, id) => (allowed(id) ? token : '')))
  loader.embed(doc, path)
  linkScreens(doc, (target) => design.frames.findIndex((f) => f.dc?.path === target))
  return {
    html: stillHTML(doc),
    issues: still.issues,
    failed: still.failed,
    assets: [...known].filter(([p]) => !before.has(p)).map(([p, asset]) => ({ path: p, asset })),
  }
}

/** Everything the sandbox needs to play one artboard. It never sees more. */
export function playInput(design: Drawable, frame: Board, assets: Asset[]): DCInput {
  const { path } = frame.dc!
  const files = closure(design, path)
  const { files: bytes, known, loader } = resources(design, assets, new Set())
  const out: Record<string, string> = {}
  let remaining = 40 * 1024 * 1024
  const add = (key: string, data: string) => {
    if (Object.hasOwn(out, key) || data.length > remaining) return
    remaining -= data.length
    out[key] = data
  }
  const source = Object.values(files)
    .map((f) => f.source)
    .join('\n')
  for (const [file, data] of bytes) {
    const asset = known.get(file)
    if (asset) add(file, asset.data)
    else if (/\.css$/i.test(file)) add(file, loader.sheet(file))
    else {
      const mime = data.length ? mediaType(data) : undefined
      if (mime) add(file, embedded(data, mime))
    }
    // Uploads are named /_blob/<id> in the source and stored under _blobs/.
    if (out[file] && /^_blobs\//.test(file)) out[file.replace('_blobs/', '_blob/')] = out[file]
  }
  const byId = new Map<string, string>()
  for (const a of assets) byId.set(a.id, a.data)
  for (const a of known.values()) if (!byId.has(a.id)) byId.set(a.id, a.data)
  const styles = Object.values(out).join('\n')
  for (const [, id] of (source + styles).matchAll(/@asset\(([\w-]+)\)/g)) {
    const data = byId.get(id) ?? (Object.hasOwn(photos, id) ? photos[id] : '')
    if (data) add('@asset(' + id + ')', data)
  }
  return { entry: path, files, assets: out, width: frame.w, height: frame.h }
}
