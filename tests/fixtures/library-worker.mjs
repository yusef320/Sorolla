import { build } from 'esbuild'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function worker(dir) {
  await build({
    entryPoints: ['desktop/library-client.ts', 'desktop/library-worker.ts'],
    outdir: dir,
    outExtension: { '.js': '.cjs' },
    platform: 'node',
    bundle: true,
  })
  const { libraryClient } = (await import(pathToFileURL(join(dir, 'library-client.cjs')))).default
  return libraryClient(dir)
}

// Use a library the renderer can actually open, even in filesystem-only tests.
export function workspace(id) {
  const frame = { id, name: id, w: 100, h: 100, x: 0, y: 0, html: '<body></body>', pins: [] }
  return {
    id,
    name: id,
    active: id,
    thread: id,
    chats: [{ id, designId: id, messages: [], draft: '' }],
    data: { designs: [{ id, name: id, kind: 'poster', frames: [frame] }], assets: [], styles: [] },
  }
}
export function library(extra) {
  return JSON.stringify({
    version: 1,
    current: 'w',
    projects: [{ id: 'p', path: '', name: 'Local', workspaces: [workspace('w')] }],
    ...extra,
  })
}
