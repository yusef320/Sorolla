import { parentPort, workerData } from 'node:worker_threads'
import { join } from 'node:path'
import { loadLibrary, saveLibrary } from './library'
import { projectFiles } from './project-files'
import { hydrate } from './media-files'
import type { State } from '../src/model'

const root: string = workerData
const file = join(root, 'studio.json')
const projects = projectFiles(root)

export type LibraryRequest =
  | { type: 'load' }
  | { type: 'save'; data: string }
  | { type: 'open'; path: string; mode: 'local' | 'file' | 'restore' }

function paths(state?: State) {
  return {
    active: state?.projects.find((p) => p?.workspaces?.some((w) => w?.id === state.current))?.path,
    linked: state?.projects.flatMap((p) => (p?.path && !p.areaId ? [p.path] : [])) ?? [],
  }
}

// One FIFO handles reads, atomic writes and project mirrors. A reload or
// folder reopen must never overtake a pending save or reset its receipt.
function processRequest(request: LibraryRequest) {
  switch (request.type) {
    case 'load': {
      const { data, state, damaged } = loadLibrary(file)
      return { type: request.type, data: data && hydrate(root, data, state), damaged, ...paths(state) }
    }
    case 'save': {
      const state = saveLibrary(file, request.data)
      return { type: request.type, warning: projects.save(state), ...paths(state) }
    }
    case 'open': {
      const data = projects.open(request.path, 'personal', request.mode)
      return { type: request.type, data: data && hydrate(root, data) }
    }
  }
}

export type LibraryResult = ReturnType<typeof processRequest>
parentPort!.on('message', (request: LibraryRequest) => {
  try {
    parentPort!.postMessage(processRequest(request))
  } catch (error) {
    parentPort!.postMessage({ error: error instanceof Error ? error.message : 'Library operation failed.' })
  }
})
