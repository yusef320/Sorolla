import { validModel } from '../src/provider-options'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { ActivityEvent } from '../src/provider-options'
import { registerProcess, terminateProcessGroup, trackTempDir, untrackTempDir } from './process'
import { profileEnv } from './account-profiles'

type Status = {
  available: boolean
  status: string
  setup: string
  models: string[]
  identity?: string
  canLogin?: boolean
}
type Data = Record<string, unknown>
type Client = {
  cwd: string
  config: string
  request: (method: string, params?: Data) => Promise<Data>
  receive?: (message: Data) => void
}

const setup =
  'Choose Connect beside GitHub Copilot in Settings → Models. Copilot uses GitHub AI credits and may incur additional charges.'
const update = 'Update GitHub Copilot CLI to support isolated chat.'
const blocked = 'Copilot tools are disabled for design chats.'
const signIn = 'Choose Connect beside GitHub Copilot in Settings → Models.'
const unavailable = 'Choose a model available on your GitHub Copilot account.'
const failed = 'Copilot did not finish. Check your connection, GitHub sign-in and AI credits.'
const timeout = 'Copilot timed out. Check your connection and try again.'
class Issue extends Error {}
const object = (v: unknown): v is Data => typeof v === 'object' && !!v && !Array.isArray(v)
const modelID = (v: unknown): v is string => typeof v === 'string' && validModel('Copilot', v)

function problem(value: unknown) {
  // Never send provider diagnostics, tool inputs or credentials to the renderer.
  const text = object(value) ? String(value.message ?? value.errorType ?? '') : ''
  if (/limit|quota|credits|billing|429/i.test(text))
    return new Issue('Check your GitHub Copilot AI credits or rate limit.')
  if (/authenticat|login|sign.?in|unauthorized|401/i.test(text)) return new Issue(signIn)
  if (/context|too.?long|token.?limit|413/i.test(text))
    return new Issue('The request is too large for this Copilot model. Shorten the message or frames.')
  if (/network|econn|enotfound|offline|dns|502|503|504|overloaded/i.test(text))
    return new Issue('Could not reach GitHub Copilot. Check your connection and try again.')
  if (
    /\b(?:model.*(?:not.found|unavailable|unsupported|invalid|disabled)|unknown.model|invalid.model)\b/i.test(
      text,
    )
  )
    return new Issue(unavailable)
  if (/permission|tool/i.test(text)) return new Issue(blocked)
  return new Issue(object(value) && value.code === -32601 ? update : failed)
}

// Copilot SDK protocol 4. Use the installed runtime directly. Never install a
// runtime, open a TCP port, or use a token from the parent process.
// https://github.com/microsoft/copilot-sdk/blob/main/nodejs/src/client.ts
async function withClient<T>(path: string, signal: AbortSignal, task: (client: Client) => Promise<T>) {
  signal.throwIfAborted()
  if (!isAbsolute(path)) throw new Issue(setup)
  const root = mkdtempSync(join(tmpdir(), 'sorolla-copilot-'))
  trackTempDir(root)
  const cwd = join(root, 'empty')
  const config = join(root, 'session')
  try {
    mkdirSync(cwd)
    mkdirSync(config)
    const registry = join(root, 'providers.json')
    writeFileSync(registry, '{"providers":[],"models":[]}', { mode: 0o600, flag: 'wx' })
    const child = spawn(
      path,
      [
        '--headless',
        '--stdio',
        '--no-auto-update',
        '--sync-session=off',
        '--disable-client-telemetry',
        '--disable-builtin-mcps',
        '--disable-mcp-server=computer-use',
        '--no-custom-instructions',
        '--log-level',
        'none',
      ],
      {
        cwd,
        shell: false,
        detached: true,
        env: {
          // Only the CLI itself accesses its existing account and system keychain.
          HOME: homedir(),
          ...profileEnv('Copilot'),
          TMPDIR: root,
          NO_COLOR: '1',
          PATH: [dirname(path), '/usr/bin', '/bin', '/opt/homebrew/bin', '/usr/local/bin'].join(':'),
          GH_CONFIG_DIR: config,
          COPILOT_PROVIDERS_CONFIG: registry,
          COPILOT_MCP_TOOL_CACHE: 'false',
          COPILOT_CACHE_HOME: join(root, 'cache'),
        },
      },
    )
    registerProcess(child)
    let stop!: (error: Error) => void
    const interrupted = new Promise<never>((_, reject) => {
      stop = reject
    })
    const abort = () =>
      stop(new Issue(signal.reason?.name === 'TimeoutError' ? timeout : 'Copilot cancelled.'))
    signal.addEventListener('abort', abort, { once: true })
    child.stderr.resume()
    child.stdin.on('error', () => stop(new Issue(failed)))
    child.stdout.on('error', () => stop(new Issue(failed)))
    child.once('error', () => stop(new Issue(setup)))
    const closed = new Promise<void>((resolve) =>
      child.once('close', () => {
        stop(new Issue(failed))
        resolve()
      }),
    )
    let stopped = false
    let pending: { id: number; resolve: (value: Data) => void } | undefined
    const queue: {
      method: string
      params: Data
      resolve: (value: Data) => void
      reject: (err: Error) => void
    }[] = []
    let next = 0
    const flushQueue = () => {
      if (pending || stopped || signal.aborted || !queue.length) return
      const item = queue.shift()!
      const id = ++next
      const body = JSON.stringify({ jsonrpc: '2.0', id, method: item.method, params: item.params })
      pending = {
        id,
        resolve: (value) => {
          item.resolve(value)
          flushQueue()
        },
      }
      child.stdin.write('Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body)
    }
    const client: Client = {
      cwd,
      config,
      request(method, params = {}) {
        if (stopped || signal.aborted) throw new Issue(failed)
        return Promise.race([
          interrupted,
          new Promise<Data>((resolve, reject) => {
            queue.push({ method, params, resolve, reject })
            flushQueue()
          }),
        ])
      },
    }
    function dispatch(message: unknown) {
      if (!object(message) || message.jsonrpc !== '2.0') throw new Issue(update)
      if (typeof message.method === 'string') {
        // In particular, never approve permission or client tool requests.
        if (message.id !== undefined) throw new Issue(blocked)
        if (message.method === 'session.event' && object(message.params)) client.receive?.(message.params)
        if (message.method === 'account.authChanged' && client.receive) throw new Issue(signIn)
        return
      }
      if (!pending || pending.id !== message.id) throw new Issue(update)
      if (message.error) throw problem(message.error)
      if (!object(message.result)) throw new Issue(update)
      const current = pending
      pending = undefined
      current.resolve(message.result)
    }
    let chunks: Buffer[] = []
    let bufferedBytes = 0
    let size = 0
    child.stdout.on('data', (chunk: Buffer) => {
      if (stopped || signal.aborted) return
      try {
        size += chunk.length
        if (size > 8_000_000) throw new Issue('Copilot output too large. Request smaller edits.')
        chunks.push(chunk)
        bufferedBytes += chunk.length
        let input = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, bufferedBytes)
        let offset = 0
        while (offset < input.length) {
          const index = input.indexOf('\r\n\r\n', offset)
          const remainingLen = input.length - offset
          if (index < 0 && remainingLen < 1024) break
          if (index < 0 || index - offset >= 1024) throw new Issue(update)
          const header = input.toString('ascii', offset, index)
          const length = Number(/^Content-Length: *(\d{1,7})\s*$/im.exec(header)?.[1])
          if (!length || length > 6_000_000) throw new Issue(update)
          const end = index + 4 + length
          if (input.length < end) break
          dispatch(JSON.parse(input.toString('utf8', index + 4, end)))
          offset = end
        }
        if (offset >= input.length) {
          chunks = []
          bufferedBytes = 0
        } else if (offset > 0) {
          const rest = input.subarray(offset)
          chunks = [rest]
          bufferedBytes = rest.length
        } else {
          chunks = [input]
        }
      } catch (error) {
        stopped = true
        stop(error instanceof Issue ? error : new Issue(update))
      }
    })
    try {
      return await Promise.race([interrupted, task(client)])
    } finally {
      stopped = true
      signal.removeEventListener('abort', abort)
      terminateProcessGroup(child, 0)
      await closed
    }
  } finally {
    untrackTempDir(root)
    rmSync(root, { recursive: true, force: true })
  }
}

async function account(client: Client) {
  const connection = await client.request('connect', { clientInfo: { applicationName: 'Sorolla' } })
  if (connection.protocolVersion !== 4) throw new Issue(update)
  const auth = await client.request('auth.getStatus')
  if (auth.isAuthenticated !== true) throw new Issue(signIn)
  // Exclude gh fallback, token auth, BYOK, and non-GitHub account sources.
  if (auth.authType !== 'user' && auth.authType !== 'account')
    throw new Issue('GitHub Copilot account required. ' + signIn)
  return typeof auth.login === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/.test(auth.login)
    ? '@' + auth.login
    : undefined
}

export async function copilotIdentity(path: string, signal: AbortSignal) {
  try {
    const identity = await withClient(path, signal, account)
    return { available: true, identity }
  } catch (error) {
    if (error instanceof Issue && error.message.endsWith(signIn)) return { available: false }
    throw error
  }
}

async function inspect(client: Client, sources?: Map<string, string>): Promise<Status> {
  const identity = await account(client)
  const catalog = await client.request('models.list')
  if (!Array.isArray(catalog.models)) throw new Issue(update)
  const models = [
    ...new Set(
      catalog.models.flatMap((entry) => {
        if (
          !object(entry) ||
          !modelID(entry.id) ||
          /^(auto|fusion)$/i.test(entry.id) ||
          entry.utility ||
          entry.customModel ||
          !object(entry.provider) ||
          entry.provider.kind !== 'copilot' ||
          (object(entry.policy) && entry.policy.state === 'disabled')
        )
          return []
        if (typeof entry.provider.id === 'string') sources?.set(entry.id, entry.provider.id)
        return [entry.id]
      }),
    ),
  ]
  if (!models.length)
    throw new Issue('No verified Copilot models. Update the CLI or check your GitHub plan.')
  return { available: true, status: 'GitHub Copilot sign-in', setup, models, identity, canLogin: false }
}

let cached: { path: string; home?: string; at: number; status: Status } | undefined
export async function copilotStatus(path?: string, signal?: AbortSignal): Promise<Status> {
  if (!path) return { available: false, status: 'CLI missing', setup, models: [], canLogin: false }
  const home = profileEnv('Copilot').COPILOT_HOME
  if (!signal && cached?.path === path && cached.home === home && Date.now() - cached.at < 15000)
    return cached.status
  const deadline = AbortSignal.timeout(7000)
  try {
    const status = await withClient(path, signal ? AbortSignal.any([signal, deadline]) : deadline, inspect)
    if (!signal) cached = { path, home, at: Date.now(), status }
    return status
  } catch (error) {
    signal?.throwIfAborted()
    const status = error instanceof Issue ? error.message : failed
    return { available: false, status, setup, models: [], canLogin: status.endsWith(signIn) }
  }
}

function sessionConfig(client: Client, model: string, sessionId: string) {
  return {
    sessionId,
    model,
    clientName: 'Sorolla',
    workingDirectory: client.cwd,
    configDirectory: client.config,
    enableConfigDiscovery: false,
    systemMessage: {
      mode: 'replace',
      content:
        'You are a text-only design assistant. Follow the requested output format. No tools are available.',
    },
    tools: { availableTools: [], excludedTools: ['builtin:*', 'custom:*', 'mcp:*'], definitions: [] },
    permissions: { request: true },
    agents: { includedBuiltinAgents: [], localDiscoveryOnly: true, definitions: [] },
    filesystem: { trustWorkingDirectory: false, trackFileChanges: false, additionalDirectories: [] },
    extensions: { enabled: false },
    plugins: { directories: [] },
    skills: { enabled: false },
    instructions: { onDemandDiscovery: false },
    mcp: {
      servers: {},
      disabledServers: [
        'github-mcp-server',
        'workiq',
        'browser-use',
        'github-copilot-browser',
        'computer-use',
      ],
      oauthTokenStorage: 'in-memory',
    },
    hooks: { enableRepositoryHooks: false, enableHostHooks: false, hasHandlers: false },
    git: { enableHostGitOperations: false },
    github: { telemetryEnabled: false },
    experiments: { enableExperimentalMode: false },
    state: {
      skipEmbeddingRetrieval: true,
      embeddingCacheStorage: 'in-memory',
      enableCrossSessionStore: false,
      memory: { enabled: false },
      infiniteSessions: { enabled: false },
    },
    events: { streaming: true, includeSubAgentStreamingEvents: false },
  }
}

export async function askCopilot(
  path: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
  progress: (text: string) => void,
  activity?: (event: ActivityEvent) => void,
  bind?: import('./providers').BindFollowUp,
): Promise<string> {
  if (!modelID(model)) throw new Issue(unavailable)
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 400000)
    throw new Issue('Send a prompt of up to 400,000 characters.')
  const active = AbortSignal.any([signal, AbortSignal.timeout(1_800_000)])
  try {
    return await withClient(path, active, async (client) => {
      activity?.({
        kind: 'status',
        id: 'phase',
        state: 'running',
        label: 'Checking GitHub Copilot sign-in',
      })
      const sources = new Map<string, string>()
      const { models } = await inspect(client, sources)
      if (!models.includes(model)) throw new Issue(unavailable)
      const sessionId = randomUUID()
      const session = { sessionId }
      let partial = '',
        final = '',
        last = 0,
        sent = false
      let finish!: (value: string) => void
      const result = new Promise<string>((resolve) => {
        finish = resolve
      })
      client.receive = ({ sessionId: id, event }) => {
        if (id !== sessionId || !object(event) || typeof event.type !== 'string') return
        const data = object(event.data) ? event.data : {}
        if (/^(?:tool\.|permission\.requested|hook\.start|subagent\.started)/.test(event.type))
          throw new Issue(blocked)
        if (event.type === 'session.error') throw problem(data)
        if (!sent) return
        switch (event.type) {
          case 'assistant.turn_start':
            activity?.({ kind: 'status', id: 'phase', label: 'Processing request', state: 'running' })
            break
          case 'assistant.reasoning_delta':
          case 'assistant.reasoning':
            activity?.({ kind: 'status', id: 'phase', label: 'Thinking', state: 'running' })
            if (typeof data.deltaContent === 'string')
              activity?.({ kind: 'thought', label: data.deltaContent })
            break
          case 'assistant.message_delta':
            if (typeof data.deltaContent === 'string') {
              partial += data.deltaContent
              if (Date.now() - last > 60) {
                last = Date.now()
                progress(partial)
              }
            }
            break
          case 'assistant.message':
            if (Array.isArray(data.toolRequests) && data.toolRequests.length) throw new Issue(blocked)
            if (typeof data.content === 'string') final = data.content.trim()
            break
          case 'assistant.usage': {
            if (data.byokKind || (object(data.provider) && data.provider.kind !== 'copilot'))
              throw new Issue(unavailable)
            const tokens = (value: unknown) =>
              typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
            const inputTokens = tokens(data.inputTokens),
              outputTokens = tokens(data.outputTokens)
            if (inputTokens !== undefined || outputTokens !== undefined)
              activity?.({ kind: 'usage', label: 'Copilot usage', inputTokens, outputTokens })
            break
          }
          case 'session.idle':
            sent = false
            bind?.()
            if (!final || data.aborted) throw new Issue(failed)
            finish(final)
        }
      }
      const created = await client.request('session.create', sessionConfig(client, model, sessionId))
      if (created.sessionId !== sessionId) throw new Issue(update)
      const current = await client.request('session.model.getCurrent', session)
      if (
        !modelID(current.modelId) ||
        !models.includes(current.modelId) ||
        current.modelId !== model ||
        (current.providerId !== undefined && current.providerId !== sources.get(model))
      )
        throw new Issue(unavailable)
      await client.request('session.tools.initializeAndValidate', session)
      const tools = await client.request('session.tools.getCurrentMetadata', session)
      if (!Array.isArray(tools.tools) || tools.tools.length) throw new Issue(blocked)
      activity?.({ kind: 'model', id: 'model', state: 'done', label: current.modelId })
      activity?.({ kind: 'status', id: 'phase', state: 'running', label: 'Waiting for GitHub Copilot' })
      sent = true
      await client.request('session.send', { ...session, prompt, attachments: [] })
      if (sent)
        bind?.(async (text) => {
          if (!sent || active.aborted) return false
          // Reset partial/final buffers so the steered reply doesn't splice onto
          // the interrupted response.
          partial = ''
          final = ''
          last = 0
          const response = await client.request('session.send', {
            ...session,
            prompt: text,
            attachments: [],
            mode: 'immediate',
          })
          return typeof response.messageId === 'string'
        })
      const answer = await result
      active.throwIfAborted()
      progress(answer)
      return answer
    })
  } catch (error) {
    signal.throwIfAborted()
    if (active.aborted) throw new Issue(timeout)
    if (error instanceof Issue) throw error
    throw new Issue(failed)
  }
}
