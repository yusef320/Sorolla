import { contextBridge, ipcRenderer } from 'electron'
// The invoke reply can arrive before events sent just before it. Wait for a
// marker on that same event stream before persisting a completed chat turn.
function drain() {
  const channel = 'activity-drained-' + crypto.randomUUID()
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      ipcRenderer.off(channel, finish)
      resolve()
    }
    const timer = setTimeout(finish, 2000)
    ipcRenderer.once(channel, finish)
    ipcRenderer.send('drain-activity', channel)
  })
}
function subscribe<Args extends unknown[]>(channel: string, cb: (...args: Args) => void) {
  const listener = (_: unknown, ...args: unknown[]) => cb(...(args as Args))
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.off(channel, listener)
  }
}
if (process.isMainFrame)
  contextBridge.exposeInMainWorld('studio', {
    support: {
      state: () => ipcRenderer.invoke('support-get'),
      designAdded: () => ipcRenderer.invoke('design-added'),
      open: (destination) => ipcRenderer.invoke('support-open', destination),
      change: (key, value) => ipcRenderer.invoke('support-change', key, value),
      subscribe: (cb) => subscribe('support-state', cb),
      check: () => ipcRenderer.invoke('support-check'),
      restart: () => ipcRenderer.invoke('support-restart'),
      fault: (kind) => ipcRenderer.invoke('support-fault', kind),
      feedback: (data) => ipcRenderer.invoke('support-feedback', data),
    } satisfies import('./support').SupportBridge,
    saveKit: (name: string, data: Uint8Array) => ipcRenderer.invoke('save-kit', name, data),
    fullscreen: () => ipcRenderer.invoke('fullscreen'),
    onFullscreen: (cb: (full: boolean) => void) => {
      const listener = (_: unknown, full: boolean) => cb(full)
      ipcRenderer.on('fullscreen-change', listener)
      return () => {
        ipcRenderer.off('fullscreen-change', listener)
      }
    },
    mcp: {
      list: () => ipcRenderer.invoke('mcp-list'),
      save: (config: unknown) => ipcRenderer.invoke('mcp-save', config),
      remove: (id: string) => ipcRenderer.invoke('mcp-remove', id),
      tools: (id: string) => ipcRenderer.invoke('mcp-tools', id),
      call: (id: string, name: string, args: unknown) => ipcRenderer.invoke('mcp-call', id, name, args),
    },
    hasElevenKey: () => ipcRenderer.invoke('media-account'),
    elevenKeySource: () => ipcRenderer.invoke('media-account-source'),
    elevenKey: (value: string) => ipcRenderer.invoke('media-key', value),
    generateMedia: (id: string, request: unknown, imageProfile?: string) =>
      ipcRenderer.invoke('media-generate', id, request, imageProfile),
    designPreview: (frame: unknown) => ipcRenderer.invoke('design-preview', frame),
    renderMotion: (id: string, frame: unknown, duration: number) =>
      ipcRenderer.invoke('motion-render', id, frame, duration),
    onMediaProgress: (cb: (id: string, fraction: number) => void) => {
      const listener = (_: unknown, id: string, fraction: number) => cb(id, fraction)
      ipcRenderer.on('media-progress', listener)
      return () => ipcRenderer.removeListener('media-progress', listener)
    },
    importMedia: () => ipcRenderer.invoke('media-import'),
    ...(process.argv.includes('--sorolla-examples') && {
      exampleVideo: () => ipcRenderer.invoke('example-video'),
    }),
    exportVideo: (request: unknown) => ipcRenderer.invoke('video-export', request),
    onVideoExport: (cb: (fraction: number) => void) => {
      const listener = (_: unknown, fraction: number) => cb(fraction)
      ipcRenderer.on('video-export-progress', listener)
      return () => {
        ipcRenderer.off('video-export-progress', listener)
      }
    },
    stopVideoExport: () => ipcRenderer.invoke('video-export-stop'),
    showVideoExport: () => ipcRenderer.invoke('video-export-show'),
    renderVideoEdit: (request: unknown) => ipcRenderer.invoke('video-edit', request),
    readMedia: (id: string) => ipcRenderer.invoke('media-read', id),
    downloadMedia: (id: string) => ipcRenderer.invoke('media-download', id),
    onMediaTicket: (cb: (id: string, remote: string) => void) => subscribe('media-ticket', cb),
    apiKey: (name: string, value: string) => ipcRenderer.invoke('api-key', name, value),
    accountProfile: (name: string, action: string, value: string) =>
      ipcRenderer.invoke('account-profile', name, action, value),
    onAccountSwitch: (cb: (name: string, profile: unknown) => void) => subscribe('account-switch', cb),
    login: (name: string) => ipcRenderer.invoke('login', name),
    onLoginProgress: (cb: (name: string, percent: number) => void) => {
      const listener = (_: unknown, name: string, percent: number) => cb(name, percent)
      ipcRenderer.on('login-progress', listener)
      return () => {
        ipcRenderer.off('login-progress', listener)
      }
    },
    cancelLogin: (name: string) => ipcRenderer.invoke('login-cancel', name),
    disconnect: (name: string) => ipcRenderer.invoke('disconnect', name),
    installPage: (name: string) => ipcRenderer.invoke('install-page', name),
    extract: (path?: string) => ipcRenderer.invoke('extract', path),
    listProjectFiles: (path: string) => ipcRenderer.invoke('list-project-files', path),
    readProjectFiles: (path: string, files: string[], offsets?: number[]) =>
      ipcRenderer.invoke('read-project-files', path, files, offsets),
    load: () => ipcRenderer.invoke('load'),
    save: (state: string) => ipcRenderer.invoke('save', state),
    folder: (create: boolean, projectFile = false) => ipcRenderer.invoke('folder', create, projectFile),
    importFile: (type: string) => ipcRenderer.invoke('import', type),
    installedAgents: () => ipcRenderer.invoke('installed-agents'),
    implementationRepo: (folder: string, key: string) =>
      ipcRenderer.invoke('implementation-repo', folder, key),
    startImplementation: (job: unknown) => ipcRenderer.invoke('implementation-start', job),
    implementationReference: (key: string, id: string, index: number) =>
      ipcRenderer.invoke('implementation-reference', key, id, index),
    implementationLink: (publication: unknown, branch?: string) =>
      ipcRenderer.invoke('implementation-link', publication, branch),
    inflateFig: (bytes: Uint8Array, schema: boolean) => ipcRenderer.invoke('inflate-fig', bytes, schema),
    implementationDevices: (key: string, id: string, target?: string) =>
      ipcRenderer.invoke('implementation-devices', key, id, target),
    implementationReview: (key: string, cursor?: import('../src/review-progress').ReviewCursor) =>
      ipcRenderer.invoke('implementation-review', key, cursor),
    onChatSearch: (cb: (folder: string, key: string, query: string) => unknown) =>
      subscribe('chat-search', (id: string, folder: string, key: string, query: string) => {
        let results: unknown = []
        try {
          results = cb(folder, key, query)
        } finally {
          void ipcRenderer.invoke('chat-search-reply', id, results).catch(() => {})
        }
      }),
    implementationAction: (key: string, id: string, action: string, address?: string, chatScope?: string) =>
      ipcRenderer.invoke('implementation-action', key, id, action, address, chatScope),
    implementationFolder: (key: string) => ipcRenderer.invoke('implementation-folder', key),
    implement: (job: unknown, key: string) => ipcRenderer.invoke('implement', job, key),
    exportFile: (job: unknown) => ipcRenderer.invoke('export', job),
    providers: (details?: boolean, limits?: string[]) => ipcRenderer.invoke('providers', details, limits),
    key: (key: string) => ipcRenderer.invoke('key', key),
    ask: (
      id: string,
      name: string,
      prompt: string,
      model: string,
      images: string[],
      options?: unknown,
      nativeAgents?: boolean,
    ) => ipcRenderer.invoke('ask', id, name, prompt, model, images, options, nativeAgents).finally(drain),
    followUp: (id: string, token: string, text: string) => ipcRenderer.invoke('follow-up', id, token, text),
    onLiveInput: (cb: (id: string, token: string) => void) => subscribe('live-input', cb),
    onActivity: (cb: (id: string, event: unknown) => void) => subscribe('activity', cb),
    pdfText: (bytes: Uint8Array) => ipcRenderer.invoke('pdf-text', bytes),
    dictate: (id: string, file: boolean, locale?: string) =>
      ipcRenderer.invoke('dictate', id, file, locale),
    endDictation: (id: string, discard: boolean) => ipcRenderer.invoke('end-dictation', id, discard),
    onDictation: (cb: (id: string, text: string) => void) => {
      const send = (_: unknown, id: string, text: string) => cb(id, text)
      ipcRenderer.on('dictation', send)
      return () => {
        ipcRenderer.off('dictation', send)
      }
    },
    onProgress: (cb: (id: string, text: string) => void) => subscribe('progress', cb),
    stop: (id: string) => ipcRenderer.invoke('stop', id),
    onAction: (callback: (name: string) => void) => subscribe('action', callback),
  })
