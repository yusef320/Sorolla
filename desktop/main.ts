import { studioArt } from './studio-art.mjs'
import { importMedia } from './import-media'
import { exportVideo, renderVideoEdit } from './video-export'
import { renderMotion } from './motion'
import { accountProfile, profileInfo, setConnected, setProfileRoot } from './account-profiles'
import { createMCP, type AgentMCPServer } from './mcp'
import { analytics } from './analytics'
import { isApi, apiNames, providerNames, type Api } from '../src/provider-options'
import {
  elevenAccount,
  storeElevenKey,
  saveMedia,
  readGenerated,
  exportGenerated,
  generateMedia,
} from './media'
import { bindPresentation } from './presentation'
import {
  config,
  feed,
  preferences,
  reporting,
  supportLinks,
  system,
  updates,
  type SupportState,
} from './support'
import { hasActiveRuns } from './worktree'
import { execFileSync as verifySignature } from 'node:child_process'
import {
  autoUpdater,
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  Menu,
  safeStorage,
  session,
  shell,
} from 'electron'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  realpathSync,
} from 'node:fs'
import { readFile, writeFile, rename, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join, extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cleanupTrackedTempDirs, reapAllProcesses, sweepStaleTempDirs } from './process'
import { ask, providerStatus, requireConnectedAccount, subscriptionLimits } from './providers'
import { cancelLogin, connect, requireLoginIdle } from './login'
import { setToolRoot } from './tools'
import { projectFiles } from './project-files'
import { libraryClient } from './library-client'
import type { ChatExcerpt } from '../src/related-chats'
import type { CodingSearch } from './chat-search'
import { extractDesignSystem, listProjectFiles, readProjectFiles } from './design-system'
import {
  reference,
  followUp,
  repository,
  review,
  reviewUpdate,
  startRun,
  runAction,
  stopRuns,
  type RunRequest,
} from './worktree'
import { publicationURL, type Publication } from '../src/git-host'
import { webViewport } from './preview-targets'
import { capture, previewDevices, openSimulator } from './implementation-preview'
import { inflateFig } from './fig-compression'
import { designExtensions } from '../src/import-formats'
import { readImport } from './import-file'
import { implement, installedAgents, type Implementation } from './implementation'
import { exportFile, renderExport, type Frame } from './export'
import { startDictation, cancelDictation } from './dictation'
import { pdfText } from './pdf-text'

app.setName('Sorolla')
// The opt-in development profile offers the same sample video as a packaged
// build, with its own single-instance lock, files and preferences.
const dev = !app.isPackaged && process.env.SOROLLA_DEV === '1'
const examples = app.isPackaged || dev
if (!app.isPackaged && process.env.SOROLLA_TEST_HOME) {
  app.setPath('userData', process.env.SOROLLA_TEST_HOME)
} else if (dev) {
  const folder = join(app.getPath('appData'), 'Sorolla Development')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  app.setPath('userData', folder)
}
// quit() is asynchronous before ready, so a second copy could still open.
if (!app.requestSingleInstanceLock()) app.exit(0)
const root = app.getPath('userData')
const projects = projectFiles(root)
const library = libraryClient(root)
setProfileRoot(join(root, 'Accounts'))
setToolRoot(join(root, 'Tools'))
const mcp = createMCP(
  join(root, 'MCP'),
  (value) => {
    if (!safeStorage.isEncryptionAvailable()) throw Error('Unlock Keychain to save a tool credential.')
    return safeStorage.encryptString(value)
  },
  (bytes) => safeStorage.decryptString(bytes),
)
const credentials: Record<Api, { path: string; env: string }> = {
  'Gemini API': { path: join(root, 'gemini.enc'), env: 'GEMINI_API_KEY' },
  'Anthropic API': { path: join(root, 'anthropic.enc'), env: 'ANTHROPIC_API_KEY' },
  'OpenAI API': { path: join(root, 'openai.enc'), env: 'OPENAI_API_KEY' },
}
const url = pathToFileURL(join(__dirname, 'index.html')).href
const sandboxURL = pathToFileURL(join(__dirname, 'dc-frame.html')).href
let win: BrowserWindow | null = null
const pending = new Map<string, AbortController>()
function send(channel: string, ...args: unknown[]) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}
function getKey(name: Api) {
  const { path, env } = credentials[name]
  if (!existsSync(path)) return process.env[env] || ''
  try {
    return safeStorage.decryptString(readFileSync(path))
  } catch {
    throw Error('Unlock Keychain or save your ' + name + ' key again.')
  }
}
function saveKey(name: Api, value: string) {
  if (!isApi(name) || typeof value !== 'string' || value.length > 4096 || /\s/.test(value))
    throw Error('Check the API key.')
  const { path } = credentials[name]
  if (!value) {
    if (existsSync(path)) unlinkSync(path)
    return
  }
  if (!safeStorage.isEncryptionAvailable()) throw Error('Unlock Keychain to save an API key.')
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, safeStorage.encryptString(value), { mode: 0o600, flush: true })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}
function handle(name: string, fn: (...params: any[]) => unknown) {
  ipcMain.handle(name, (e, ...args) => {
    if (
      !win ||
      e.sender !== win.webContents ||
      e.senderFrame !== win.webContents.mainFrame ||
      e.senderFrame.url !== url
    )
      throw Error('Unknown caller')
    return fn(...args)
  })
}
handle('save-kit', async (name: string, data: Uint8Array) => {
  if (
    typeof name !== 'string' ||
    !(data instanceof Uint8Array) ||
    data.byteLength < 4 ||
    data.byteLength > 40 * 1024 * 1024 ||
    data[0] !== 0x50 ||
    data[1] !== 0x4b ||
    data[2] !== 3 ||
    data[3] !== 4
  )
    throw Error('Invalid design system package.')
  const base =
    name
      .replace(/[^\p{L}\p{N} _.-]/gu, '')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 100) || 'Design system'
  const result = await dialog.showSaveDialog(win!, {
    title: 'Export design system',
    defaultPath: base + '.zip',
    filters: [{ name: 'Design system ZIP', extensions: ['zip'] }],
  })
  if (result.canceled || !result.filePath) return false
  if (extname(result.filePath).toLowerCase() !== '.zip') throw Error('Choose a ZIP filename.')
  const temp = result.filePath + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temp, data, { mode: 0o600, flush: true })
    await rename(temp, result.filePath)
  } finally {
    await rm(temp, { force: true })
  }
  return true
})
handle('fullscreen', () => !!win?.isFullScreen())
let cachedActivePath: string | undefined
let linkedPaths = new Set<string>()
function updateActivePath({ active, linked }: { active?: string; linked: string[] }) {
  cachedActivePath = active
  linkedPaths = new Set(linked)
}
const load = () => library({ type: 'load' })
let opening: ReturnType<typeof load> | undefined
handle('load', async () => {
  const request = opening ?? load()
  opening = undefined
  const result = await request
  updateActivePath(result)
  const { data, damaged } = result
  if (damaged && win && !win.isDestroyed())
    void dialog.showMessageBox(win, {
      type: 'warning',
      message: 'Sorolla opened your last backup',
      detail: 'The library file was damaged. A copy is kept in ' + damaged,
    })
  return data
})
const release = app.isPackaged ? JSON.parse(readFileSync(join(__dirname, 'package.json'), 'utf8')) : {}
const settings = config(release.support)
const usage = analytics(release.posthogToken, app.getVersion(), settings.channel)
const prefs = preferences(root)
const reports = reporting(settings, app.getVersion(), root)
reports.enable(prefs.reports)
process.on('uncaughtExceptionMonitor', reports.fatal)
app.on('child-process-gone', (_, details) => {
  if (['crashed', 'abnormal-exit', 'oom'].includes(details.reason)) reports.fault('child crash')
})
function updateLocation() {
  if (!settings.updateUrl || !app.isPackaged || process.platform !== 'darwin') return ''
  try {
    verifySignature(
      '/usr/bin/codesign',
      [
        '--verify',
        '-R=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists',
        join(__dirname, '../../..'),
      ],
      { stdio: 'ignore' },
    )
    return feed(settings, process.arch)
  } catch {
    return ''
  }
}
const locationURL = updateLocation()
const support: SupportState = {
  version: app.getVersion(),
  system,
  channel: settings.channel,
  analyticsAvailable: !!release.posthogToken,
  analytics: !!release.posthogToken && !!prefs.analyticsId,
  configured: !!settings.sentryDsn,
  reports: !!settings.sentryDsn && prefs.reports,
  automatic: !!locationURL && prefs.automatic,
  phase: locationURL ? 'idle' : 'disabled',
}
const updater = updates(autoUpdater, locationURL, (phase) => {
  support.phase = phase
  if (phase === 'failed') reports.fault('update')
  send('support-state', support)
})
handle('design-added', () => usage.capture('design_added'))
handle('support-get', () => support)
handle('support-open', (destination: unknown) => {
  if (destination === 'notices') {
    const root = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'dist')
    const file = join(root, 'THIRD_PARTY_NOTICES.txt')
    if (!existsSync(file)) throw Error('Notices unavailable')
    return shell.showItemInFolder(file)
  }
  if (typeof destination !== 'string' || !Object.hasOwn(supportLinks, destination))
    throw Error('Unknown Sorolla link')
  return shell.openExternal(supportLinks[destination as keyof typeof supportLinks])
})
handle('support-change', (key, value) => {
  if (
    typeof value !== 'boolean' ||
    !(
      (key === 'automatic' && locationURL) ||
      (key === 'reports' && support.configured) ||
      (key === 'analytics' && support.analyticsAvailable)
    )
  )
    throw Error('Unavailable setting')
  if (key === 'analytics' && value === support.analytics) return
  prefs.save(
    key === 'automatic' ? value : prefs.automatic,
    key === 'reports' ? value : prefs.reports,
    key === 'analytics' ? value : undefined,
  )
  if (key === 'automatic') {
    support.automatic = prefs.automatic = value
    updater.schedule(value)
  } else if (key === 'analytics') {
    support.analytics = value
    usage.configure(prefs.analyticsId, value)
  } else {
    support.reports = prefs.reports = value
    reports.enable(value)
  }
  send('support-state', support)
})
handle('support-check', () => updater.check())
handle('support-restart', () =>
  updater.restart(
    !!(pending.size || exportingVideo || dictating || saving || saveFailed || hasActiveRuns()),
  ),
)
handle('support-fault', (kind) => {
  if (['renderer', 'rejection', 'view'].includes(kind)) reports.fault(kind)
})
handle('support-feedback', (data, legacyLocal) => {
  // Never send a request from an old renderer that asked to save locally.
  if (!win || legacyLocal !== undefined) throw Error('Feedback unavailable')
  return reports.feedback(data)
})
let saveFailed = false
// Project reads issued just after switching workspaces must see the latest
// successful save. The worker's FIFO makes the last queued write a barrier.
let saving: Promise<string> | undefined
handle('save', async (data: string) => {
  if (typeof data !== 'string') throw Error('Invalid project data')
  const request = library({ type: 'save', data }).then((result) => {
    updateActivePath(result)
    return result.warning
  })
  saving = request
  try {
    const warning = await request
    saveFailed = false
    usage.active()
    return warning
  } catch (error) {
    saveFailed = true
    reports.fault('save')
    throw error
  } finally {
    if (saving === request) saving = undefined
  }
})
handle('media-import', () => importMedia(win!))
if (examples) {
  // Only the bundled movie is available here. The renderer cannot choose a
  // source, destination or ID. saveMedia publishes the asset exclusively.
  handle('example-video', async () => {
    const id = '5c2ada8c-1280-47c0-aa80-47eec1a72936'
    const resources = dev ? join(app.getAppPath(), 'assets', 'samples') : process.resourcesPath
    const bytes = await readFile(join(resources, 'sorolla-studio-loop.mp4'))
    const data = 'data:video/mp4;base64,' + bytes.toString('base64')
    try {
      await saveMedia(id, data)
    } catch (error) {
      // We may have closed after publishing the clip but before saving the
      // library. Reuse an identical clip only, never replace an existing file.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || readGenerated(id) !== data) throw error
    }
    return { id, size: bytes.length }
  })
}
let exportingVideo: AbortController | undefined
// Only the main process knows where the last export went.
let exportedVideo = ''
handle('video-export', async (request) => {
  if (exportingVideo) throw Error('Wait for the current export to finish or stop it.')
  const ctl = (exportingVideo = new AbortController())
  try {
    const result = await exportVideo(win!, request, {
      signal: ctl.signal,
      progress: (fraction) => {
        if (win && !win.isDestroyed()) win.webContents.send('video-export-progress', fraction)
      },
    })
    if (!result) return false
    usage.capture('video_exported')
    exportedVideo = result.path
    return { name: basename(result.path), size: result.size }
  } finally {
    exportingVideo = undefined
  }
})
handle('video-export-stop', () => exportingVideo?.abort())
handle('video-export-show', () => {
  if (!exportedVideo || !existsSync(exportedVideo)) throw Error('The exported file was moved or deleted.')
  shell.showItemInFolder(exportedVideo)
})
let editingVideo = false
handle('video-edit', async (request) => {
  const id = request?.id
  if (typeof id !== 'string') throw Error('Select a clip first.')
  if (editingVideo || pending.has(id)) throw Error('Wait for the current video edit to finish or stop it.')
  const ctl = new AbortController()
  pending.set(id, ctl)
  editingVideo = true
  try {
    return await renderVideoEdit(request, ctl.signal)
  } finally {
    pending.delete(id)
    editingVideo = false
  }
})
function agentMcpServers(): AgentMCPServer[] {
  const servers: AgentMCPServer[] = []
  const { key } = elevenAccount()
  const serverPath = join(__dirname, 'eleven-mcp-server.cjs')
  if (key && existsSync(serverPath)) {
    servers.push({
      name: 'elevenlabs',
      transport: 'stdio',
      command: process.execPath,
      args: [serverPath],
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        ELEVENLABS_API_KEY: key,
      },
    })
  }
  return [...servers, ...mcp.agentServers()]
}
handle('media-account', () => !!elevenAccount().key)
handle('media-account-source', () => elevenAccount().source)
handle('media-key', storeElevenKey)
handle('media-read', readGenerated)
handle('media-download', (id: string) => exportGenerated(win!, id))
let renderingMotion = false
handle('motion-render', async (id: string, frame, duration: number) => {
  if (renderingMotion || pending.has(id)) throw Error('Wait for the current movie to finish or stop it.')
  const ctl = new AbortController()
  pending.set(id, ctl)
  renderingMotion = true
  try {
    await renderMotion(id, frame, duration, ctl.signal, (fraction) => {
      if (!ctl.signal.aborted && win && !win.isDestroyed())
        win.webContents.send('media-progress', id, fraction)
    })
  } finally {
    renderingMotion = false
    pending.delete(id)
  }
})
handle('media-generate', async (id: string, request, imageProfile) => {
  if (pending.has(id)) throw Error('This job is already running.')
  const ctl = new AbortController()
  pending.set(id, ctl)
  try {
    await generateMedia(
      id,
      request,
      ctl.signal,
      (remote: string) => send('media-ticket', id, remote),
      () => getKey('OpenAI API'),
      imageProfile,
    )
  } catch (error) {
    if (!ctl.signal.aborted) reports.fault('generation')
    throw error
  } finally {
    pending.delete(id)
  }
})
handle('folder', async (create = false, projectFile = false) => {
  if (typeof create !== 'boolean' || typeof projectFile !== 'boolean')
    throw Error('Invalid folder request.')
  const message = projectFile
    ? 'New links also save designs and styles to sorolla.json. Git can include this file. Chats stay on this Mac.'
    : 'New links keep designs and chats in Sorolla on this Mac. Change storage in Settings → General.'
  let selected: string | undefined
  if (create) {
    selected = (
      await dialog.showSaveDialog(win!, {
        title: 'New project',
        message,
        buttonLabel: 'Create project',
        defaultPath: 'Untitled project',
      })
    ).filePath
    if (!selected) return
    if (existsSync(selected)) throw Error('Choose a new folder name or use Open project.')
    mkdirSync(selected)
  } else {
    selected = (
      await dialog.showOpenDialog(win!, {
        title: 'Open project',
        message,
        buttonLabel: 'Open project',
        properties: ['openDirectory'],
      })
    ).filePaths[0]
  }
  if (!selected) return
  const path = realpathSync(selected)
  await saving
  const { data } = await library({
    type: 'open',
    path,
    mode: linkedPaths.has(path) ? 'local' : projectFile ? 'file' : 'restore',
  })
  return { name: basename(path) || path, path, snapshot: data && JSON.parse(data) }
})
function checkActiveProject(path: string) {
  if (!path || path !== cachedActivePath) throw Error('Open the project again before reading its files.')
  if (!existsSync(path))
    throw Error('This folder is missing. Reconnect the drive, or open the repository again.')
  if (!projects.approved(path)) throw Error('Open the project again to allow folder access.')
}
handle('list-project-files', async (path: string) => {
  await saving
  checkActiveProject(path)
  return listProjectFiles(path)
})
handle('read-project-files', async (path: string, files: string[], offsets?: number[]) => {
  await saving
  checkActiveProject(path)
  return readProjectFiles(path, files, offsets)
})
handle('extract', async (path?: string) => {
  // A standalone deck can borrow a folder's palette without opening a different project.
  if (!path) {
    const result = await dialog.showOpenDialog(win!, {
      title: 'Extract a design system from local code',
      buttonLabel: 'Extract styles',
      properties: ['openDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return
    const folder = realpathSync(result.filePaths[0])
    return { ...(await extractDesignSystem(folder)), source: basename(folder) }
  }
  await saving
  checkActiveProject(path)
  return { ...(await extractDesignSystem(path, true)), source: basename(path) }
})
handle('login', async (name) => {
  let shown = -1
  const result = await connect(name, (fraction) => {
    const percent = Math.floor(fraction * 100)
    if (percent !== shown) send('login-progress', name, (shown = percent))
  })
  // The browser is in front at the end of a sign-in.
  if (result === 'connected') {
    if (providerNames.includes(name)) usage.capture('provider_connected', name)
    app.focus({ steal: true })
  }
  return result
})
handle('login-cancel', (name) => cancelLogin(name))
handle('disconnect', (name) => {
  if (pending.size) throw Error('Finish or stop the active request before disconnecting.')
  requireLoginIdle(name)
  setConnected(name, false)
})
const downloads: Record<string, string> = {
  Vibe: 'https://docs.mistral.ai/vibe/code/cli/',
  Gemini: 'https://antigravity.google/docs/getting-started/?app=antigravity&tab=cli',
}
handle('install-page', (name) => {
  if (!Object.hasOwn(downloads, name)) throw Error('Choose a subscription provider.')
  return shell.openExternal(downloads[name])
})
handle('pdf-text', (bytes: Uint8Array) => pdfText(bytes))
let dictating = ''
handle('dictate', async (id: string, file: boolean, locale?: string) => {
  if (!id || typeof id !== 'string' || typeof file !== 'boolean') throw Error('Invalid voice request.')
  if (dictating) throw Error('Finish the current dictation first.')
  dictating = id
  try {
    let path: string | undefined
    if (file) {
      const { filePaths } = await dialog.showOpenDialog(win!, {
        title: 'Transcribe a local audio file',
        buttonLabel: 'Transcribe',
        properties: ['openFile'],
        filters: [{ name: 'Audio', extensions: ['aif', 'aiff', 'caf', 'm4a', 'mp3', 'wav'] }],
      })
      if (!filePaths[0] || dictating !== id) return ''
      path = filePaths[0]
    }
    return await startDictation(
      (text) => {
        if (dictating === id) send('dictation', id, text)
      },
      path,
      locale || undefined,
    )
  } finally {
    if (dictating === id) dictating = ''
  }
})
handle('end-dictation', (id: string, discard: boolean) => {
  if (!id || id !== dictating) return
  if (discard) dictating = ''
  cancelDictation(!!discard)
})
handle('inflate-fig', inflateFig)
handle('import', async (type: string) => {
  const image = type === 'image'
  const path = (
    await dialog.showOpenDialog(win!, {
      properties: ['openFile'],
      defaultPath: cachedActivePath,
      filters: [
        {
          name: image ? 'Image' : 'Design',
          extensions: image ? ['jpg', 'jpeg', 'png', 'webp'] : designExtensions,
        },
      ],
    })
  ).filePaths[0]
  if (!path) return
  return readImport(path, image)
})
// A native selection belongs to one unpublished coding chat. Keep grants in
// memory only, and re-check canonical paths at the time of the launch.
const chosenProjects = new Map<string, Set<string>>()
handle('installed-agents', installedAgents)
handle('implementation-folder', async (key: string) => {
  if (typeof key !== 'string' || !key || key.length > 200) throw Error('Open a coding chat first.')
  const { filePaths } = await dialog.showOpenDialog(win!, {
    title: 'Choose a project folder',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (!filePaths[0]) return
  const path = realpathSync(filePaths[0])
  const folders = chosenProjects.get(key) ?? new Set<string>()
  folders.add(path)
  chosenProjects.set(key, folders)
  return path
})
function checkProject(folder: string, key: string, allowLinked = true) {
  if (
    !folder ||
    (!chosenProjects.get(key)?.has(folder) && !(allowLinked && folder === cachedActivePath)) ||
    realpathSync(folder) !== folder
  )
    throw Error('Choose a project folder first.')
}
handle('implementation-repo', async (folder: string, key: string) => {
  await saving
  checkProject(folder, key)
  return repository(folder)
})
// The model supplies only the search term. Pin both the folder and the
// coding chat to the original turn and recheck them in the live renderer.
const chatReplies = new Map<string, (result: ChatExcerpt[]) => void>()
handle('chat-search-reply', (id: string, results: ChatExcerpt[]) => chatReplies.get(id)?.(results))
function codingSearch(scope: string | undefined, key: string): CodingSearch | undefined {
  if (typeof scope !== 'string' || !scope) return
  return (query) =>
    new Promise((resolve) => {
      const id = randomUUID()
      function done(results: ChatExcerpt[]) {
        chatReplies.delete(id)
        clearTimeout(timer)
        resolve(results)
      }
      const timer = setTimeout(() => done([]), 5000)
      chatReplies.set(id, done)
      send('chat-search', id, scope, key, query)
    })
}

handle('implementation-start', async (job: RunRequest) => {
  if (!job || typeof job !== 'object') throw Error('Invalid implementation request.')
  await saving
  checkProject(job.folder, job.key)
  if (job.additional !== undefined) {
    if (!Array.isArray(job.additional) || job.additional.length > 3)
      throw Error('Choose up to four repositories.')
    for (const project of job.additional) checkProject(project?.folder, job.key)
  }
  const view = await startRun(root, job, agentMcpServers(), codingSearch(job.chatScope, job.key))
  usage.capture('implementation_started')
  chosenProjects.delete(job.key)
  return view
})
handle('implementation-link', (publication: Publication, branch?: string) =>
  shell.openExternal(publicationURL(publication, branch)),
)
handle('implementation-reference', reference)
handle('implementation-review', reviewUpdate)
function previewTarget(value: unknown) {
  if (value === 'Web' || value === 'iOS' || value === 'Android') return value
  throw Error('Choose a supported preview target.')
}
handle('implementation-devices', async (key: string, id: string, target?: string) => {
  const v = review(key)
  if (!v || v.id !== id || v.phase !== 'ready') throw Error('Wait for the implementation to finish.')
  return previewDevices(previewTarget(target ?? v.target))
})
handle(
  'implementation-action',
  async (key: string, id: string, action: string, address: string, chatScope?: string) => {
    const v = review(key)
    if (!v || v.id !== id) throw Error('Reopen the implementation.')
    if (action === 'follow-up') return followUp(key, id, address, codingSearch(chatScope, key))
    if (action === 'folder') {
      shell.showItemInFolder(v.path)
      return v
    }
    if (action === 'open-web' && v.phase === 'ready') {
      if (typeof address !== 'string' || !/^https?:\/\//i.test(address))
        throw Error('Enter a local web address.')
      await shell.openExternal(webViewport(address).url)
      return v
    }
    if (action === 'simulator' && v.phase === 'ready') {
      await openSimulator()
      return v
    }
    if (action === 'capture' && v.phase === 'ready') {
      const turns = v.turns.length
      const input = address?.startsWith('{') ? JSON.parse(address) : undefined
      const target = previewTarget(input?.target ?? v.target)
      const source = input?.target ? input.address : address
      if (typeof source !== 'string') throw Error('Choose a preview source.')
      const image = await capture(target, source)
      if (review(key) !== v || v.id !== id || v.phase !== 'ready' || v.turns.length !== turns)
        throw Error('The implementation changed during capture. Capture the updated preview again.')
      const previous = v.images.slice(0, 3)
      v.imageSources = ['Manual · ' + target, ...previous.map((_, i) => v.imageSources?.[i] ?? v.target)]
      v.images = [image, ...previous]
      return v
    }
    return runAction(key, id, action, (url) => shell.openExternal(url), undefined, address)
  },
)
app.on('will-quit', stopRuns)
handle('implement', async (job: Implementation, key: string) => {
  if (!job || typeof job !== 'object') throw Error('Invalid implementation request.')
  checkProject(job.folder, key, false)
  if (await repository(job.folder))
    throw Error('This folder is a Git project. Choose it again to start in a worktree.')
  await implement(job, undefined, codingSearch(job.chatScope, key))
  chosenProjects.delete(key)
})
// The model sees only the requested artwork, never the surrounding desktop.
handle('design-preview', async (frame: Frame) => {
  const png = await renderExport(
    { format: 'png', name: 'Preview', kind: 'poster', duration: 0, frames: [frame] },
    undefined,
    AbortSignal.timeout(15000),
  )
  const image = nativeImage.createFromBuffer(png)
  const scale = Math.min(1, 1200 / Math.max(frame.w, frame.h))
  const preview = scale === 1 ? image : image.resize({ width: Math.max(1, Math.round(frame.w * scale)) })
  return 'data:image/jpeg;base64,' + preview.toJPEG(86).toString('base64')
})
handle('export', async (job) => {
  const path = await exportFile(win!, job)
  if (path) usage.capture('design_exported')
  return path
})
handle('providers', (details = false, limits?: unknown) => {
  if (Array.isArray(limits)) return subscriptionLimits(limits)
  const sources = Object.fromEntries(
    apiNames.map((name) => {
      const { path, env } = credentials[name]
      return [name, existsSync(path) ? 'saved' : process.env[env] ? 'environment' : undefined]
    }),
  )
  return providerStatus(sources, details === true)
})
handle('account-profile', async (name, action, value) => {
  const requireIdle = () => {
    if (pending.size) throw Error('Finish or stop the active request before switching accounts.')
    requireLoginIdle(action === 'create' ? undefined : name)
  }
  requireIdle()
  if (action === 'create') {
    await requireConnectedAccount(name)
    requireIdle()
  }
  accountProfile(name, action, action === 'create' ? '' : value)
  return profileInfo(name)
})
handle('mcp-list', () => mcp.list())
handle('mcp-save', (config) => mcp.save(config))
handle('mcp-remove', (id) => mcp.remove(id))
handle('mcp-tools', (id) => mcp.tools(id))
handle('mcp-call', (id, name, args) => mcp.call(id, name, args))
handle('api-key', saveKey)
handle('key', (value) => saveKey('Gemini API', value))
ipcMain.on('drain-activity', (event, channel) => {
  if (
    event.sender === win?.webContents &&
    event.senderFrame === event.sender.mainFrame &&
    event.senderFrame.url === url &&
    typeof channel === 'string' &&
    /^activity-drained-[0-9a-f-]{36}$/.test(channel)
  )
    event.sender.send(channel)
})
const liveInputs = new Map<string, { token: string; send: (text: string) => Promise<boolean> }>()
handle('follow-up', async (id, token, text) => {
  const input = liveInputs.get(id)
  if (
    !input ||
    input.token !== token ||
    pending.get(id)?.signal.aborted ||
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > 400000
  )
    return false
  return input.send(text)
})
handle('ask', async (id, name, prompt, model, images, options, nativeAgents) => {
  if (typeof id !== 'string' || !id) throw Error('Invalid request ID.')
  if (pending.has(id)) throw Error('This chat already has a request in progress.')
  const ctl = new AbortController()
  pending.set(id, ctl)
  try {
    const deliver = (channel: string, value: unknown) => {
      if (!ctl.signal.aborted && pending.get(id) === ctl && win && !win.isDestroyed())
        win.webContents.send(channel, id, value)
    }
    const reply = await ask(
      name,
      prompt,
      isApi(name) ? getKey(name) : '',
      ctl.signal,
      model,
      (text: string) => deliver('progress', text),
      images,
      options,
      (event) => deliver('activity', event),
      (send) => {
        const token = crypto.randomUUID()
        if (send) liveInputs.set(id, { token, send })
        else liveInputs.delete(id)
        deliver('live-input', send ? token : '')
      },
      nativeAgents === true,
      (provider, profile) => send('account-switch', provider, profile),
    )
    ctl.signal.throwIfAborted()
    if (providerNames.includes(name)) usage.capture('ai_request_completed', name)
    return reply
  } catch (error) {
    if (!ctl.signal.aborted) reports.fault('model')
    throw error
  } finally {
    liveInputs.delete(id)
    pending.delete(id)
  }
})
handle('stop', (id) => pending.get(id)?.abort(Error('Stopped')))
function open() {
  // Test windows manage their own visibility. The desktop window should
  // appear on its first painted frame, including while a library is loading.
  const waitForPaint = app.isPackaged || !process.env.SOROLLA_TEST_HOME
  const w = (win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 940,
    minHeight: 660,
    show: !waitForPaint,
    backgroundColor: '#f4e8d5',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 15 },
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      additionalArguments: examples ? ['--sorolla-examples'] : [],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
    },
  }))
  if (waitForPaint) {
    w.once('ready-to-show', () => {
      if (!w.isDestroyed() && w.isFocusable() && !w.isMinimized()) w.show()
    })
  }
  w.on('focus', usage.active)
  bindPresentation(w)
  const reportFull = (value: boolean) => {
    if (!w.isDestroyed()) w.webContents.send('fullscreen-change', value)
  }
  w.on('enter-full-screen', () => reportFull(true))
  w.on('leave-full-screen', () => reportFull(false))
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // The recovery screen reloads this exact page. Nothing else may navigate.
  w.webContents.on('will-navigate', (e) => {
    if (e.url !== url) e.preventDefault()
  })
  w.webContents.on('will-frame-navigate', (e) => {
    // Reload also arrives here. Design code runs in the one sandboxed page.
    if (e.url !== (e.isMainFrame ? url : sandboxURL)) e.preventDefault()
  })
  // A new page cannot receive replies that the previous one asked for.
  w.webContents.on('did-start-navigation', (e) => {
    if (!e.isMainFrame || e.isSameDocument) return
    dictating = ''
    cancelDictation(true)
    for (const c of pending.values()) c.abort(Error('Stopped'))
  })
  // The page asks to stay open while changes are unsaved. If saving keeps
  // failing, let the person decide instead of trapping them in the app.
  w.webContents.on('will-prevent-unload', (e) => {
    if (saving || !saveFailed) return
    const choice = dialog.showMessageBoxSync(w, {
      type: 'warning',
      message: 'Your latest changes could not be saved',
      detail: 'Free some disk space and save again, or quit and lose the unsaved changes.',
      buttons: ['Keep open', 'Quit without saving'],
      defaultId: 0,
      cancelId: 0,
    })
    if (choice === 1) e.preventDefault()
  })
  w.webContents.on('render-process-gone', async (_, { reason }) => {
    if (reason === 'clean-exit' || w.isDestroyed()) return
    if (reason !== 'killed') reports.fault(reason === 'oom' ? 'out of memory' : 'renderer crash')
    for (const c of pending.values()) c.abort(Error('Stopped'))
    const { response } = await dialog.showMessageBox(w, {
      type: 'warning',
      message: 'Sorolla stopped working',
      detail: 'Your work up to the last save is safe.',
      buttons: ['Reopen', 'Quit'],
      defaultId: 0,
      cancelId: 0,
    })
    if (w.isDestroyed()) return
    if (response === 0) w.loadURL(url)
    else w.destroy()
  })
  let waiting: AbortController | undefined
  w.on('unresponsive', async () => {
    reports.fault('unresponsive')
    if (waiting || w.isDestroyed()) return
    const ctl = (waiting = new AbortController())
    try {
      const { response } = await dialog.showMessageBox(w, {
        type: 'warning',
        message: 'Sorolla is not responding',
        detail: 'You can wait, or reopen the window from the last save.',
        buttons: ['Wait', 'Reopen'],
        defaultId: 0,
        cancelId: 0,
        signal: ctl.signal,
      })
      // Ending the page leads to render-process-gone, which offers to reopen it.
      if (response === 1 && !w.isDestroyed()) w.webContents.forcefullyCrashRenderer()
    } catch {
      // Aborted when the window became responsive again or closed.
    } finally {
      if (waiting === ctl) waiting = undefined
    }
  })
  w.on('responsive', () => waiting?.abort())
  w.on('closed', () => {
    dictating = ''
    cancelDictation(true)
    win = null
    for (const c of pending.values()) c.abort()
  })
  w.loadURL(url)
}
app
  .whenReady()
  .then(() => {
    usage.configure(prefs.analyticsId)
    const s = session.defaultSession
    s.setPermissionRequestHandler((wc, permission, cb, details) =>
      cb(
        permission === 'fullscreen' &&
          wc === win?.webContents &&
          !!details.isMainFrame &&
          details.requestingUrl === url,
      ),
    )
    s.setPermissionCheckHandler(() => false)
    s.on('will-download', (e) => e.preventDefault())
    const allowed = new Set(
      ['index.html', 'app.js', 'app.css', 'dc-frame.html', ...studioArt].map(
        (f) => pathToFileURL(join(__dirname, f)).href,
      ),
    )
    s.webRequest.onBeforeRequest((d, cb) =>
      // The sandbox starts its worker from a blob it made. Blobs stay in memory.
      cb({ cancel: !allowed.has(d.url) && !/^(?:data|about|blob):/.test(d.url) }),
    )
    const action = (id: string) => () => send('action', id)
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'appMenu' },
        {
          label: 'File',
          submenu: [
            { label: 'New chat', accelerator: 'Cmd+Shift+O', click: action('newchat') },
            { label: 'New design…', accelerator: 'Cmd+N', click: action('new') },
            { label: 'New project…', click: action('new-project') },
            { label: 'Open project…', accelerator: 'Cmd+O', click: action('folder') },
            { label: 'Import design…', accelerator: 'Cmd+I', click: action('import') },
            { label: 'Add sample designs', click: action('samples') },
            { label: 'Save', accelerator: 'Cmd+S', click: action('save') },
            { label: 'Export…', accelerator: 'Cmd+Shift+E', click: action('export') },
            { type: 'separator' },
            { role: 'close' },
          ],
        },
        { role: 'editMenu' },
        {
          label: 'View',
          submenu: [
            { label: 'Toggle sidebar', accelerator: 'Cmd+B', click: action('sidebar') },
            { label: 'Toggle chat', accelerator: 'Cmd+J', click: action('chat') },
            { label: 'Find in Sorolla…', accelerator: 'Cmd+K', click: action('search') },
            { label: 'Design system…', click: action('system') },
            { label: 'Media queue…', accelerator: 'Cmd+Shift+M', click: action('media') },
            { label: 'Version history…', click: action('versions') },
            { label: 'Settings…', accelerator: 'Cmd+,', click: action('settings') },
            { role: 'togglefullscreen' },
          ],
        },
        { role: 'windowMenu' },
        { role: 'help', submenu: [{ label: 'Updates & feedback…', click: action('support') }] },
      ]),
    )
    // Overlap disk reads, validation and media recovery with window creation.
    opening = load()
    void opening.catch(() => {}) // The load handler reports failures to the recovery screen.
    open()
    updater.schedule(support.automatic)
    void sweepStaleTempDirs()
    app.on('activate', () => {
      if (!win) open()
    })
    app.on('second-instance', () => {
      if (!win) return open()
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    })
  })
  .catch((err) => {
    console.error('Sorolla failed to start:', err)
    app.exit(1)
  })
app.on('window-all-closed', () => app.quit())
app.on('before-quit', () => {
  dictating = ''
  cancelDictation(true)
  cancelLogin()
  for (const c of pending.values()) c.abort(Error('Stopped'))
  pending.clear()
  stopRuns()
})
app.on('will-quit', (event) => {
  // A crashed renderer cannot run beforeunload. Let an already submitted
  // atomic write finish before Electron tears down its worker threads.
  if (saving) {
    event.preventDefault()
    const quit = () => app.quit()
    void saving.then(quit, quit)
    return
  }
  cancelLogin()
  stopRuns()
  reapAllProcesses()
  cleanupTrackedTempDirs()
})
