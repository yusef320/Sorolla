import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { validModel, type ActivityEvent, type ProviderStatus } from '../src/provider-options'
import { registerProcess, terminateProcessGroup, trackTempDir, untrackTempDir } from './process'
import { profileEnv } from './account-profiles'

// OpenCode v1.18 auth list prints the catalog display names, not IDs. Only allow
// built-in routes with an explicit sign-in. In particular, "models" on its own
// also advertises unauthenticated Zen routes. Custom endpoints need user config.
const routes = new Map([
  ['OpenAI', 'openai'],
  ['OpenCode Zen', 'opencode'],
  ['OpenCode Go', 'opencode-go'],
  ['GitHub Copilot', 'github-copilot'],
  ['Anthropic', 'anthropic'],
  ['Google', 'google'],
  ['OpenRouter', 'openrouter'],
  ['DeepSeek', 'deepseek'],
  ['Groq', 'groq'],
  ['Mistral', 'mistral'],
  ['xAI', 'xai'],
])
const install = 'Choose Connect beside OpenCode in Settings → Models.'
const login = 'Choose Connect beside OpenCode in Settings → Models, then pick a built-in provider.'
const billing =
  'Choose an explicit provider/model. Account limits or API charges apply. OpenCode may retry transient errors on this same route.'
const invalid = 'OpenCode returned an incomplete or unexpected response. No edits were applied.'

function errorFor(diagnostic: string) {
  // Never send raw stderr, provider response bodies, file paths or auth output to IPC.
  if (/401|403|unauthori[sz]ed|credential|invalid.api.key|authentication|expired.token/i.test(diagnostic))
    return Error('OpenCode sign-in failed. ' + login)
  if (/402|429|quota|rate.limit|credits|billing/i.test(diagnostic))
    return Error(
      'Check the selected OpenCode provider’s quota, rate limits and billing before trying again.',
    )
  if (/context|too.?long|token.?limit|413/i.test(diagnostic))
    return Error('The request is too large for this OpenCode model. Shorten the message or frames.')
  if (/network|econn|enotfound|offline|dns|502|503|504|overloaded/i.test(diagnostic))
    return Error('Could not reach the selected OpenCode provider. Check your connection and try again.')
  if (/model.*(?:not.found|unavailable|unsupported)/i.test(diagnostic))
    return Error('The selected OpenCode model is unavailable. Refresh models and verify account access.')
  return Error('OpenCode could not complete the request. Check the selected model, connection and sign-in.')
}

function config(providers: string[], model?: string) {
  const block = { permission: { '*': 'deny' }, tools: { '*': false } }
  return JSON.stringify({
    ...block,
    default_agent: 'sorolla',
    model,
    small_model: model,
    enabled_providers: providers,
    // v1.18 calls built-in auth loaders before filtering enabled_providers.
    disabled_providers: [
      ...routes.values(),
      'gitlab',
      'azure',
      'poe',
      'cloudflare-workers-ai',
      'cloudflare-ai-gateway',
      'digitalocean',
      'snowflake-cortex',
      'github-copilot-enterprise',
      'amazon-bedrock',
      'google-vertex',
      'google-vertex-anthropic',
    ].filter((id) => !providers.includes(id)),
    snapshot: false,
    share: 'disabled',
    autoupdate: false,
    lsp: false,
    formatter: false,
    instructions: [],
    plugin: [],
    mcp: {},
    compaction: { auto: false, prune: false },
    agent: {
      sorolla: {
        ...block,
        mode: 'primary',
        model,
        description: 'Sorolla text-only design assistant',
        prompt:
          'Follow the design request and response format in the message. Respond with text only. Never invoke tools or access files.',
      },
      title: { disable: true },
      summary: { disable: true },
    },
  })
}

type Run = (
  args: string[],
  providers?: string[],
  model?: string,
  prompt?: string,
  line?: (s: string) => void,
) => Promise<string>

// v1.18 runs a local in-process client. A newer shared daemon could inherit
// unrelated permissions, project settings or credentials, so fail closed.
async function isolated<T>(path: string, signal: AbortSignal, work: (run: Run) => Promise<T>) {
  signal.throwIfAborted()
  if (!isAbsolute(path)) throw Error(install)
  if (
    process.platform === 'darwin' &&
    [
      '/Library/Application Support/opencode',
      '/Library/Managed Preferences/ai.opencode.managed.plist',
      join('/Library/Managed Preferences', userInfo().username, 'ai.opencode.managed.plist'),
    ].some((p) => existsSync(p))
  )
    throw Error(
      'OpenCode managed configuration takes precedence over isolation. Choose a different provider.',
    )
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-opencode-'))
  trackTempDir(dir)
  try {
    const cwd = join(dir, 'work')
    const data = join(dir, 'data')
    mkdirSync(cwd, { mode: 0o700 })
    const run: Run = async (args, providers = [], model, prompt, line) => {
      signal.throwIfAborted()
      const env = {
        PATH: [
          dirname(path),
          '/usr/bin',
          '/bin',
          '/usr/sbin',
          '/sbin',
          '/opt/homebrew/bin',
          '/usr/local/bin',
        ].join(':'),
        HOME: dir,
        TMPDIR: dir,
        PWD: cwd,
        NO_COLOR: '1',
        LANG: 'en_US.UTF-8',
        XDG_CONFIG_HOME: join(dir, 'config'),
        XDG_STATE_HOME: join(dir, 'state'),
        XDG_CACHE_HOME: join(dir, 'cache'),
        XDG_DATA_HOME: data,
        OPENCODE_DB: join(dir, 'session.db'),
        OPENCODE_PURE: 'true',
        OPENCODE_DISABLE_AUTOUPDATE: 'true',
        OPENCODE_DISABLE_PROJECT_CONFIG: 'true',
        OPENCODE_DISABLE_MODELS_FETCH: 'true',
        OPENCODE_DISABLE_AUTOCOMPACT: 'true',
        OPENCODE_DISABLE_PRUNE: 'true',
        OPENCODE_DISABLE_FFF: 'true',
        OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER: 'true',
        OPENCODE_DISABLE_EXTERNAL_SKILLS: 'true',
        OPENCODE_DISABLE_CLAUDE_CODE: 'true',
        OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: 'true',
        OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: 'true',
        OPENCODE_DISABLE_LSP_DOWNLOAD: 'true',
        OPENCODE_PERMISSION: '{"*":"deny"}',
        OPENCODE_CONFIG_CONTENT: config(providers, model),
      }
      return new Promise<string>((resolve, reject) => {
        const child = spawn(path, args, { cwd, env, detached: true, shell: false })
        registerProcess(child)
        let pending = '',
          diagnostic = '',
          failed: unknown,
          size = 0,
          streamCount = 0,
          logTail = ''
        function stop(reason: unknown) {
          if (failed) return
          failed = reason
          terminateProcessGroup(child, 0)
        }
        const abort = () => stop(signal.reason)
        signal.addEventListener('abort', abort, { once: true })
        child.once('error', () => stop(Error(install)))
        child.stdin.on('error', () =>
          stop(Error('OpenCode closed its input before receiving the request.')),
        )
        child.stderr.setEncoding('utf8').on('data', (s: string) => {
          diagnostic = (diagnostic + s).slice(-4096)
          if (!model || failed) return
          // v1.18 reports stream starts before resolving the model client.
          // Stop a second attempt as soon as the CLI reports it. There isn't
          // a CLI flag that prevents internal retries at the network layer.
          const logs = (logTail + s).split('\n')
          logTail = logs.pop()!.slice(-4096)
          for (const log of logs) {
            if (!/^timestamp=\S+ level=INFO .*\bmessage=stream\s/.test(log)) continue
            const provider = log.match(/\bproviderID="?([^"\s]+)/)?.[1]
            const id = log.match(/\bmodelID="?([^"\s]+)/)?.[1]
            if (provider && id && provider + '/' + id !== model)
              return stop(Error('Stopped an unexpected OpenCode model change.'))
            if (++streamCount > 1)
              return stop(
                Error('Stopped a repeated OpenCode request. Check the selected model and provider limits.'),
              )
          }
        })
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
          if (failed) return
          size += chunk.length
          if (size > 16_000_000) return stop(Error('OpenCode output exceeded the response limit.'))
          pending += chunk
          if (!line) return
          const rows = pending.split('\n')
          pending = rows.pop()!
          try {
            for (const row of rows) if (!failed && row.trim()) line(row)
          } catch (error) {
            stop(error)
          }
        })
        child.once('close', (code) => {
          signal.removeEventListener('abort', abort)
          if (failed) return reject(failed)
          if (code !== 0) return reject(errorFor(diagnostic + '\n' + pending.slice(-2048)))
          try {
            if (line && pending.trim()) line(pending)
            resolve(line ? '' : stripVTControlCharacters(pending).trim())
          } catch (error) {
            reject(error)
          }
        })
        child.stdin.end(prompt)
      })
    }
    const version = await run(['--version'])
    if (!/^1\.18\.\d+$/.test(version))
      throw Error('This OpenCode CLI version is incompatible with text-only isolation. ' + install)
    // Let only the official CLI manage its normal sign-in. Keep its databases,
    // logs, caches and configuration in a fresh private directory for this call.
    const userData =
      profileEnv('OpenCode').XDG_DATA_HOME ||
      process.env.XDG_DATA_HOME ||
      join(homedir(), '.local', 'share')
    if (!isAbsolute(userData)) throw Error('OpenCode requires an absolute XDG_DATA_HOME.')
    mkdirSync(join(data, 'opencode'), { recursive: true, mode: 0o700 })
    symlinkSync(join(userData, 'opencode', 'auth.json'), join(data, 'opencode', 'auth.json'))
    return await work(run)
  } finally {
    untrackTempDir(dir)
    rmSync(dir, { recursive: true, force: true })
  }
}

async function catalog(run: Run, selected?: string) {
  // "auth list" runs without creating a project instance. Reject remote
  // .well-known configuration before any model/config bootstrap can fetch it.
  const auth = await run(['auth', 'list', '--pure'])
  if (/\bwellknown\b/i.test(auth))
    throw Error(
      'Remote OpenCode organization configuration cannot be isolated. Choose a different provider.',
    )
  const providers = new Set<string>()
  const types = new Set<string>()
  for (const row of auth.split('\n')) {
    const match = row.trim().match(/^(?:[●•]\s+)?(.+?)\s+(oauth|api)$/i)
    if (!match) continue
    // The catalog grows independently of Sorolla. Use the canonical slug
    // for new built-ins and still require an exact CLI metadata match.
    const id = routes.get(match[1]) ?? match[1].toLowerCase().replace(/ +/g, '-')
    if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(id) || id.includes('..')) continue
    if (!id || (selected && id !== selected)) continue
    providers.add(id)
    types.add(match[2].toLowerCase() === 'api' ? 'API' : 'OAuth')
  }
  if (!providers.size) throw Error(login)
  // --verbose prints an ID line followed by a pretty-printed JSON record.
  // Don't offer audio/image generators, even when they accept text prompts.
  const listing = await run(['models', '--pure', '--verbose'], [...providers])
  const accepted = new Set<string>()
  for (const record of listing.replaceAll('\r\n', '\n').split(/\n(?=[^\s{}])/)) {
    const newline = record.indexOf('\n')
    if (newline < 1) continue
    const id = record.slice(0, newline)
    if (!validModel('OpenCode', id) || !providers.has(id.split('/')[0]) || /\/(?:auto|free)$/.test(id))
      continue
    let meta
    try {
      meta = JSON.parse(record.slice(newline))
    } catch {
      continue
    }
    if (!meta || meta.providerID + '/' + meta.id !== id) continue
    const { input, output } = meta.capabilities ?? {}
    if (input?.text === true && output?.text === true && !output.image && !output.audio && !output.video)
      accepted.add(id)
  }
  const models = [...accepted]
  if (!models.length) throw Error('No compatible OpenCode models found. ' + login)
  return { models, methods: [...types].join(' / ') }
}

export async function opencodeStatus(path?: string, signal?: AbortSignal): Promise<ProviderStatus> {
  const unavailable = (setup: string, canLogin = false) => ({
    available: false,
    status: 'OpenCode unavailable',
    setup,
    models: [],
    canLogin,
  })
  if (!path) return unavailable(install)
  const timeout = AbortSignal.timeout(12000)
  try {
    const { models, methods } = await isolated(
      path,
      signal ? AbortSignal.any([signal, timeout]) : timeout,
      (run) => catalog(run),
    )
    return {
      models,
      available: true,
      status: 'OpenCode connected · ' + methods,
      setup: billing,
      canLogin: true,
    }
  } catch (error) {
    signal?.throwIfAborted()
    const message = timeout.aborted
      ? 'OpenCode took too long to check. Refresh models.'
      : error instanceof Error && !('code' in error)
        ? error.message
        : 'OpenCode could not start in a private folder.'
    return unavailable(message, message.includes(login))
  }
}

export async function askOpenCode(
  path: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
  progress: (text: string) => void,
  activity?: (e: ActivityEvent) => void,
) {
  if (!validModel('OpenCode', model)) throw Error('Choose an explicit OpenCode provider/model.')
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 400000)
    throw Error('Supply an OpenCode request of up to 400,000 characters.')
  const provider = model.split('/')[0]
  const abort = AbortSignal.any([signal, AbortSignal.timeout(1_800_000)])
  return isolated(path, abort, async (run) => {
    const { models } = await catalog(run, provider)
    if (!models.includes(model))
      throw Error('This OpenCode model is unavailable. Refresh models and select an exact provider/model.')
    activity?.({ kind: 'model', id: 'model', state: 'done', label: model })
    activity?.({
      kind: 'status',
      id: 'phase',
      state: 'running',
      label: 'Waiting for OpenCode',
      detail: 'The CLI may retry transient errors on this route.',
    })
    let answer = '',
      displayed = '',
      lastProgress = 0,
      started = false,
      finished = false
    await run(
      [
        'run',
        '--pure',
        '--print-logs',
        '--log-level',
        'INFO',
        '--format',
        'json',
        '--agent',
        'sorolla',
        '--title',
        'Sorolla',
        '--model',
        model,
      ],
      [provider],
      model,
      prompt,
      (row) => {
        let event
        try {
          event = JSON.parse(row)
        } catch {
          throw Error(invalid)
        }
        if (event?.type === 'error') throw errorFor(row)
        if (event?.type === 'tool_use') throw Error('Stopped an unexpected OpenCode tool request.')
        if (!event?.part || finished) throw Error(invalid)
        const part = event.part
        switch (event.type) {
          case 'step_start':
            if (started) throw Error(invalid)
            started = true
            activity?.({ kind: 'status', id: 'phase', label: 'Processing request', state: 'running' })
            break
          case 'reasoning':
            activity?.({ kind: 'status', id: 'phase', label: 'Thinking', state: 'running' })
            if (typeof part.text === 'string') activity?.({ kind: 'thought', label: part.text })
            break
          case 'text':
            if (!started || typeof part.text !== 'string') throw Error(invalid)
            answer += part.text
            if (Date.now() - lastProgress >= 80) {
              lastProgress = Date.now()
              displayed = answer
              progress(answer)
            }
            break
          case 'step_finish': {
            if (!started || part.reason !== 'stop') throw Error(invalid)
            finished = true
            const { input, output } = part.tokens ?? {}
            if ([input, output].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e9))
              activity?.({
                kind: 'usage',
                id: 'usage',
                state: 'done',
                label: 'Token usage',
                inputTokens: input,
                outputTokens: output,
              })
            break
          }
          default:
            throw Error(invalid)
        }
      },
    )
    abort.throwIfAborted()
    if (!finished || !answer.trim()) throw Error(invalid)
    const trimmed = answer.trim()
    if (displayed !== trimmed) progress(trimmed)
    return trimmed
  })
}
