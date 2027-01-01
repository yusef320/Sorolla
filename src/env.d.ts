declare module '*.jpg' {
  const src: string
  export default src
}
declare module '*.css'
declare module '*.md' {
  const text: string
  export default text
}
declare module '*.png' {
  const src: string
  export default src
}
declare module '*.svg' {
  const src: string
  export default src
}
interface Window {
  studio: {
    support?: import('../desktop/support').SupportBridge
    saveKit(name: string, data: Uint8Array): Promise<boolean>
    fullscreen(): Promise<boolean>
    onFullscreen(cb: (full: boolean) => void): () => void
    mcp: import('./mcp-types').MCPClient
    hasElevenKey(): Promise<boolean>
    elevenKeySource?(): Promise<'saved' | 'environment' | 'locked' | ''>
    elevenKey(value: string): Promise<void>
    generateMedia(
      id: string,
      request: import('./media-types').MediaRequest,
      imageProfile?: string,
    ): Promise<void>
    designPreview?(frame: { html: string; w: number; h: number; name: string }): Promise<string>
    renderMotion(
      id: string,
      frame: { html: string; w: number; h: number; name: string },
      duration: number,
    ): Promise<void>
    onMediaProgress(cb: (id: string, fraction: number) => void): () => void
    importMedia(): Promise<import('./media-types').LocalMedia | undefined>
    exampleVideo?(): Promise<{ id: string; size: number }>
    exportVideo(
      request: import('./media-types').VideoExport,
    ): Promise<{ name: string; size: number } | false>
    onVideoExport(cb: (fraction: number) => void): () => void
    stopVideoExport(): Promise<void>
    showVideoExport(): Promise<void>
    renderVideoEdit(
      request: import('./media-types').VideoEditRequest,
    ): Promise<import('./media-types').LocalMedia>
    readMedia(id: string): Promise<string>
    downloadMedia(id: string): Promise<boolean>
    onMediaTicket(cb: (id: string, remote: string) => void): () => void
    login(name: string): Promise<'connected' | 'terminal'>
    onLoginProgress(cb: (name: string, percent: number) => void): () => void
    cancelLogin(name: string): Promise<void>
    disconnect(name: string): Promise<void>
    installPage(name: string): Promise<void>
    accountProfile(
      name: string,
      action: 'create' | 'select' | 'remove' | 'auto-switch',
      value: string,
    ): Promise<{
      activeProfile: string
      autoSwitch?: boolean
      profiles: { id: string; name: string }[]
    }>
    onAccountSwitch(
      cb: (
        provider: import('./provider-options').Subscription,
        profile: Awaited<ReturnType<Window['studio']['accountProfile']>>,
      ) => void,
    ): () => void
    apiKey(name: string, key: string): Promise<void>
    extract(
      path?: string,
    ): Promise<(import('../desktop/design-system').ExtractedDesignSystem & { source: string }) | undefined>
    listProjectFiles(path: string): Promise<string[]>
    readProjectFiles(
      path: string,
      files: string[],
      offsets?: number[],
    ): Promise<import('../desktop/design-system').ProjectFile[]>
    load(): Promise<string | null>
    save(data: string): Promise<string | undefined>
    folder(
      create: boolean,
      projectFile?: boolean,
    ): Promise<
      | {
          path: string
          name: string
          snapshot?: {
            brand?: import('./model').Brand
            workspaces: Pick<import('./model').Workspace, 'name' | 'data' | 'active' | 'projectSystem'>[]
          }
        }
      | undefined
    >
    importFile(type: 'image'): Promise<{ name: string; data: string } | undefined>
    importFile(type: 'html'): Promise<{ name: string; data: Uint8Array<ArrayBuffer> } | undefined>
    installedAgents(): Promise<ReturnType<typeof import('../desktop/implementation').installedAgents>>
    implementationRepo(
      folder: string,
      key: string,
    ): ReturnType<typeof import('../desktop/worktree').repository>
    startImplementation(
      job: import('../desktop/worktree').RunRequest,
    ): Promise<import('../desktop/worktree').Review>
    implementationReference(key: string, id: string, index: number): Promise<string>
    implementationLink(publication: import('./git-host').Publication, branch?: string): Promise<void>
    inflateFig(bytes: Uint8Array, schema: boolean): Promise<Uint8Array>
    implementationDevices(
      key: string,
      id: string,
      target?: import('../desktop/worktree').Target,
    ): Promise<{ id: string; name: string }[]>
    implementationReview(key: string): Promise<import('../desktop/worktree').Review | undefined>
    implementationReview(
      key: string,
      cursor: import('./review-progress').ReviewCursor,
    ): Promise<ReturnType<typeof import('../desktop/worktree').reviewUpdate>>
    onChatSearch(
      cb: (folder: string, key: string, query: string) => import('./related-chats').ChatExcerpt[],
    ): () => void
    implementationAction(
      key: string,
      id: string,
      action: string,
      address?: string,
      chatScope?: string,
    ): Promise<import('../desktop/worktree').Review>
    implementationFolder(key: string): Promise<string | undefined>
    implement(job: import('../desktop/implementation').Implementation, key: string): Promise<void>
    exportFile(job: unknown): Promise<string | undefined>
    providers(
      details?: boolean,
      limits?: import('./provider-options').Subscription[],
    ): Promise<Record<string, import('./provider-options').ProviderStatus>>
    key(value: string): Promise<void>
    pdfText(bytes: Uint8Array): Promise<string>
    dictate(id: string, file: boolean, locale?: string): Promise<string>
    endDictation(id: string, discard: boolean): Promise<void>
    onDictation(cb: (id: string, text: string) => void): () => void
    ask(
      id: string,
      name: string,
      prompt: string,
      model: string,
      images: string[],
      options?: import('./provider-options').TurnOptions,
      nativeAgents?: boolean,
    ): Promise<string>
    followUp(id: string, token: string, text: string): Promise<boolean>
    onLiveInput(cb: (id: string, token: string) => void): () => void
    onActivity(cb: (id: string, event: import('./provider-options').ActivityEvent) => void): () => void
    onProgress(cb: (id: string, text: string) => void): () => void
    stop(id: string): Promise<void>
    onAction(cb: (name: string) => void): () => void
  }
}
