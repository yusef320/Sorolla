import { stageReader, frameUnit, type ActiveFrames } from '../src/output-stage'
import { modelCatalog } from './model-catalog'
import { inspectVibe, askVibe, vibeEnvironment } from './vibe'
import { finishVibeSession } from './vibe-auth'
import { codexRestrictions, streamCodex } from './codex-stream'
import { nativeWorkers } from './native-workers'
import { deadline } from './deadline'
import {
  prepareVibeCleanup,
  registerProcess,
  terminateProcessGroup,
  trackTempDir,
  untrackTempDir,
} from './process'
import {
  accountEmail,
  accountProfile,
  describeProfiles,
  isDisconnected,
  selectedProfile,
  withProfile,
  withAlternative,
  profileEnv,
  profileInfo,
} from './account-profiles'
import { canInstall, managedTool } from './tools'
import { codexIdentity, quotaInfo } from './quota'
import { copilotIdentity, copilotStatus, askCopilot } from './copilot'
import { opencodeStatus, askOpenCode } from './opencode'
import { askDirect, records } from './direct-api'
import {
  externalGoogleModel,
  requiresModelChoice,
  providerNames,
  subscriptions,
  textOnly,
  harnessLabel,
  type Subscription,
  type Api,
  type ProviderStatus as Status,
} from '../src/provider-options'
import { spawn } from 'node:child_process'
import {
  suggestedModels,
  validModel,
  optionIssue,
  type ActivityEvent,
  type TurnOptions,
  type Provider,
} from '../src/provider-options'
import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

export type { Provider, ActivityEvent, TurnOptions } from '../src/provider-options'
type CLI = Subscription
export type BindFollowUp = (send?: (text: string) => Promise<boolean>) => void
type Progress = (text: string) => void
type Attachment = { mimeType: string; data: string }

// Only the explicitly attached thumbnails for this turn cross this boundary.
// Never resolve paths or URLs from the prompt, workspace, or renderer.
function attachments(name: Provider, images: string[]): Attachment[] {
  if (!Array.isArray(images) || images.length > 4) throw Error('Attach up to four images per message.')
  if (textOnly(name) && images.length)
    throw Error(
      (name === 'Gemini' ? 'Gemini CLI' : harnessLabel(name)) +
        ' supports text only. Send the reference colors and dimensions instead.',
    )
  return Array.from(images, (uri) => {
    const invalid = 'Attach a PNG or JPEG thumbnail up to 1.5 MiB.'
    if (typeof uri !== 'string' || uri.length > 2097152 + 23) throw Error(invalid)
    const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(uri)
    if (!match) throw Error(invalid)
    const [, mimeType, data] = match
    const bytes = Buffer.from(data, 'base64')
    if (bytes.length > 1572864 || bytes.toString('base64') !== data) throw Error(invalid)
    const valid =
      mimeType === 'image/png'
        ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
          bytes.subarray(12, 16).toString() === 'IHDR'
        : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' && bytes.subarray(-2).toString('hex') === 'ffd9'
    if (!valid) throw Error(invalid)
    return { mimeType, data }
  })
}
const setup = {
  Copilot: 'Choose Connect beside GitHub Copilot in Settings → Models.',
  Vibe: 'Check your Mistral Vibe installation.',
  Claude: 'Choose Connect beside Claude Code in Settings → Models.',
  Codex: 'Choose Connect beside Codex in Settings → Models.',
  Gemini: 'Choose Connect beside Antigravity in Settings → Models, then sign in with Google.',
  'OpenAI API':
    'Enter an OpenAI API key in Settings → Models. API usage is billed separately from ChatGPT.',
  'Anthropic API':
    'Enter an Anthropic API key in Settings → Models. API usage is billed separately from Claude.',
  'Gemini API':
    'Enter a Google AI Studio key in Provider settings. This uses a separate API quota and may incur charges.',
}
const names = {
  Claude: 'claude',
  Codex: 'codex',
  Gemini: 'agy',
  Copilot: 'copilot',
  OpenCode: 'opencode',
  Vibe: 'vibe',
}
const home = homedir()
function searchPath() {
  const nvm = join(home, '.nvm/versions/node')
  let nodeBins: string[] = []
  try {
    nodeBins = readdirSync(nvm)
      .filter((v) => /^v\d+\.\d+\.\d+$/.test(v))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .map((v) => join(nvm, v, 'bin'))
  } catch {}
  return [
    ...new Set(
      [
        ...(process.env.PATH ?? '').split(':'),
        join(home, 'Library/Application Support/Sorolla/bin'),
        join(home, '.local/bin'),
        join(home, '.opencode/bin'),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        '/usr/bin',
        '/bin',
        join(home, '.volta/bin'),
        join(home, '.npm-global/bin'),
        join(home, '.bun/bin'),
        ...nodeBins,
        '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS',
        '/Applications/Codex.app/Contents/Resources',
      ].filter((d) => isAbsolute(d)),
    ),
  ]
}
export function executable(name: keyof typeof names) {
  const path = process.env['SOROLLA_' + name.toUpperCase()]
  const own = path ? undefined : managedTool(name)
  if (own) return own
  return (path ? [path] : searchPath().map((dir) => join(dir, names[name]))).find((p) => {
    try {
      if (!isAbsolute(p) || !statSync(p).isFile()) return false
      accessSync(p, constants.X_OK)
      return true
    } catch {
      return false
    }
  })
}

// Allow only necessary process settings. In particular do not inherit API keys,
// access tokens, provider overrides, shared agent sockets, or shell startup hooks.
export function environment(name: CLI | 'Copilot', binary: string) {
  const env: NodeJS.ProcessEnv = {
    PATH: [dirname(binary), ...searchPath()].join(':'),
    HOME: home,
    NO_COLOR: '1',
  }
  for (const key of [
    'TMPDIR',
    'LANG',
    'USER',
    'LOGNAME',
    'LC_ALL',
    ...(name === 'Claude' ? ['CLAUDE_CONFIG_DIR'] : name === 'Codex' ? ['CODEX_HOME'] : []),
  ])
    if (process.env[key]) env[key] = process.env[key]
  // Anthropic bills Fast against separate usage credits, even on a subscription.
  if (name === 'Claude') {
    env.CLAUDE_CODE_DISABLE_FAST_MODE = '1'
    env.DISABLE_AUTOUPDATER = '1'
  }
  return { ...env, ...profileEnv(name) }
}
type Result = { out: string; err: string; code: number | null }
export function run(
  name: CLI | 'Vibe' | 'Copilot',
  binary: string,
  args: string[],
  signal: AbortSignal,
  input = '',
  onLine?: (row: string) => void,
  codexImages: Attachment[] = [],
  stream?: (input: NodeJS.WritableStream) => void,
) {
  signal.throwIfAborted()
  const cwd = mkdtempSync(join(tmpdir(), name === 'Vibe' ? 'sorolla-vibe-' : 'sorolla-turn-'))
  return new Promise<Result>((resolve, reject) => {
    if (codexImages.length) {
      if (name !== 'Codex' || args[0] !== 'exec') throw Error('Unexpected image destination.')
      // mkdtemp creates a private directory. Exclusive creation also guards
      // against clobbering another file if setup is interrupted.
      const flags = codexImages.flatMap(({ mimeType, data }, i) => {
        const path = join(cwd, 'reference-' + (i + 1) + (mimeType === 'image/png' ? '.png' : '.jpg'))
        writeFileSync(path, data, { encoding: 'base64', mode: 0o600, flag: 'wx' })
        return ['--image', path]
      })
      args = ['exec', ...flags, ...args.slice(1)]
    }
    const child = spawn(binary, args, {
      cwd,
      detached: true,
      shell: false,
      env:
        name === 'Vibe'
          ? vibeEnvironment(binary, cwd, args[0] !== '--version', args[args.indexOf('--model') + 1])
          : name === 'Copilot'
            ? { ...environment(name, binary), GH_CONFIG_DIR: cwd }
            : environment(name, binary),
    })
    registerProcess(child)
    trackTempDir(cwd)
    let out = '',
      err = '',
      size = 0,
      failure: unknown
    const stop = () => terminateProcessGroup(child, 0)
    signal.addEventListener('abort', stop, { once: true })
    const line = (row: string) => {
      if (!row.trim() || failure || signal.aborted) return
      try {
        onLine?.(row)
      } catch (e) {
        failure = e
        stop()
      }
    }
    child.stdout.setEncoding('utf8').on('data', (s: string) => {
      // Streamed rows are read and dropped. Each token arrives in its own
      // envelope, so a long design is many times larger here than its text.
      size += s.length
      if (size > (onLine ? 64_000_000 : 6_000_000) || out.length > 8_000_000) {
        failure = Error('Provider output too large. Request smaller edits.')
        stop()
        return
      }
      out += s
      if (onLine) {
        const rows = out.split('\n')
        out = rows.pop()!
        rows.forEach(line)
      }
    })
    child.stderr.setEncoding('utf8').on('data', (s) => {
      err = (err + s).slice(-2000)
    })
    child.on('error', () => {
      failure = Error(name + ' could not start. ' + setup[name])
    })
    child.on('close', (code) => {
      signal.removeEventListener('abort', stop)
      if (onLine) line(out)
      if (signal.aborted) reject(signal.reason)
      else if (failure) reject(failure)
      else resolve({ out, err, code })
    })
    child.stdin.on('error', () => {})
    if (stream) {
      child.stdin.write(input)
      stream(child.stdin)
    } else child.stdin.end(input)
  }).finally(() => {
    if (name === 'Vibe') {
      finishVibeSession(cwd)
      prepareVibeCleanup(cwd)
    }
    untrackTempDir(cwd)
    rmSync(cwd, { recursive: true, force: true })
  })
}

export const vibeStatus = (path?: string, signal?: AbortSignal) => inspectVibe(run, path, signal)

function atLeast(output: string, min: string) {
  const version = output.match(/\b\d+\.\d+\.\d+\b/)?.[0]
  if (!version) return false
  const parts = version.split('.').map(Number)
  for (const [i, n] of min.split('.').map(Number).entries()) {
    if (parts[i] !== n) return parts[i] > n
  }
  return true
}
function parse(s: string) {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}
const googleDefault = suggestedModels('Gemini')[0]
let metadata:
  | {
      expires: number
      path: string
      home: string
      identity?: string
      info: Promise<{ quota: string; models: string[]; limits: Status['quota'] }>
    }
  | undefined
function cachedGoogleInfo(path: string, identity?: string) {
  if (
    metadata &&
    Date.now() < metadata.expires &&
    metadata.identity === identity &&
    metadata.path === path &&
    metadata.home === (profileEnv('Gemini').HOME || home)
  )
    return metadata.info
}
function googleInfo(path: string, identity?: string) {
  const prior = cachedGoogleInfo(path, identity)
  if (prior) return prior
  const probe = (args: string[]) => run('Gemini', path, args, AbortSignal.timeout(6000)).catch(() => null)
  const info = Promise.all([probe(['models']), probe(['usage', '--json'])]).then(([models, usage]) => {
    const names = (models?.out ?? '')
      .split('\n')
      .map((l) => l.trim().split(/\s/)[0])
      .filter(
        (id) => validModel('Gemini', id) && !/^(?:id|model|name|available|models|default):?$/i.test(id),
      )
    const data = parse(usage?.out ?? '')
    const buckets = data?.command?.data?.groups?.find?.(
      (group: any) => group?.name === 'Gemini Models',
    )?.buckets
    const limits: NonNullable<Status['quota']> = []
    if (data?.status === 'SUCCESS' && Array.isArray(buckets)) {
      for (const [window, label] of [
        ['5h', '5 hours'],
        ['weekly', 'Weekly'],
      ]) {
        const bucket = buckets.find((b) => b?.window === window)
        const fraction = bucket?.remaining_fraction
        if (typeof fraction !== 'number' || !(fraction >= 0 && fraction <= 1)) continue
        const resetAt = Date.parse(bucket.reset_time)
        limits.push({
          label,
          remaining: Math.round(fraction * 100),
          ...(Number.isFinite(resetAt) ? { resetAt } : {}),
        })
      }
    }
    const weekly = limits.find((l) => l.label === 'Weekly')
    const quota = weekly ? ' · ' + weekly.remaining + '% weekly left' : ''
    // A failed catalog probe says nothing about a saved model's availability.
    // Leave the list empty so the picker can still offer its offline suggestions,
    // and clear the cache so the next check retries immediately.
    if (metadata?.info === info) {
      if (!names.length && !limits.length) metadata = undefined
      else {
        const now = Date.now()
        for (const { resetAt } of limits)
          if (resetAt && resetAt > now) metadata.expires = Math.min(metadata.expires, resetAt)
      }
    }
    return { models: names, quota, limits }
  })
  metadata = { expires: Date.now() + 120000, path, home: profileEnv('Gemini').HOME || home, identity, info }
  return info
}
// https://code.claude.com/docs/en/model-config#version-history
// This local capability check does not claim organization or plan access.
const claudeMinimum: Record<string, string> = {
  'claude-sonnet-5-6': '2.1.354',
  'claude-opus-5-6': '2.1.354',
  'claude-fable-5-2': '2.1.321',
  'claude-haiku-5-5': '2.1.293',
}
// Older versions reject the options and newer models Sorolla uses.
const codexMinimum = '0.179.0'
const turnedOff = 'Disconnected in Sorolla'
const reconnect = 'Choose Connect in Settings → Models.'
export async function inspect(name: CLI, path = executable(name), abort?: AbortSignal): Promise<Status> {
  const status = (available: boolean, label: string, models: string[] = suggestedModels(name)): Status => ({
    available,
    status: label,
    setup: setup[name],
    models,
  })
  if (isDisconnected(name)) return { ...status(false, turnedOff, []), setup: reconnect, disconnected: true }
  if (!path) return status(false, 'CLI missing')
  const signal = AbortSignal.timeout(8000)
  const probe = (args: string[]) => run(name, path, args, abort ? AbortSignal.any([signal, abort]) : signal)
  try {
    if (name === 'Codex') {
      const version = await probe(['--version'])
      if (/\d+\.\d+\.\d+/.test(version.out) && !atLeast(version.out, codexMinimum))
        return { ...status(false, 'Update Codex to ' + codexMinimum + '+'), outdated: true }
      const login = await probe(['login', 'status'])
      const text = login.out + '\n' + login.err
      if (login.code !== 0) return status(false, 'Sign-in required')
      if (!/^Logged in (using|with) ChatGPT\b/im.test(text) || /api[ _-]?key/i.test(text))
        return status(false, 'ChatGPT sign-in required · API login blocked')
      return status(true, 'ChatGPT sign-in')
    }
    const version = await probe(['--version'])
    if (name === 'Claude') {
      if (!atLeast(version.out, '2.1.286'))
        return { ...status(false, 'Update Claude Code to 2.1.286+'), outdated: true }
      const login = await probe(['--safe-mode', '--restricted', 'auth', 'status', '--json'])
      const auth = parse(login.out)
      if (login.code !== 0 || !auth?.loggedIn) return status(false, 'Sign-in required')
      if (auth.authMethod !== 'claude.ai' || (auth.apiProvider && auth.apiProvider !== 'firstParty'))
        return status(false, 'Claude account required · API login blocked')
      const dir = profileEnv('Claude').CLAUDE_CONFIG_DIR
      if (dir && auth.configDirectory && dir !== auth.configDirectory)
        return status(false, 'Check your Claude profile directory')
      const identity = accountEmail(auth.email)
      const models = suggestedModels('Claude').filter(
        (id) => !claudeMinimum[id] || atLeast(version.out, claudeMinimum[id]),
      )
      return { ...status(true, 'Claude account sign-in', models), identity }
    }
    if (!atLeast(version.out, '1.5.28'))
      return { ...status(false, 'Update Antigravity CLI to 1.5.28+'), outdated: true }
    const login = await probe(['login', '--status'])
    if (login.code !== 0) return status(false, 'Sign-in required')
    const text = login.out + '\n' + login.err
    if (!/Google OAuth/i.test(text) || /api[ _-]?key/i.test(text))
      return status(false, 'Google OAuth required · API login blocked')
    // Hooks can run outside the tool permission system. Avoid loading them into design turns.
    if (existsSync(join(profileEnv(name).HOME || home, '.gemini/config/hooks.json')))
      return {
        ...status(false, 'Global Antigravity hooks detected'),
        setup: 'Disable global hooks in Antigravity, then refresh Models.',
      }
    const identity = accountEmail(/^Signed in as (\S+) \(Google OAuth\)\.?\r?$/im.exec(text)?.[1])
    const info = abort ? { quota: '', models: [], limits: [] } : await googleInfo(path, identity)
    return { ...status(true, 'Google sign-in' + info.quota, info.models), quota: info.limits, identity }
  } catch {
    abort?.throwIfAborted()
    return status(false, 'Could not verify sign-in')
  }
}

type Harness = keyof typeof names
export async function inspectHarness(name: Harness, signal?: AbortSignal): Promise<Status> {
  const path = executable(name)
  if (isDisconnected(name))
    return { available: false, status: turnedOff, setup: reconnect, models: [], disconnected: true }
  if (name === 'Copilot') {
    const info = await copilotStatus(path, signal)
    return { ...info, outdated: info.status.startsWith('Update GitHub Copilot') }
  }
  if (name === 'OpenCode') {
    const info = await opencodeStatus(path, signal)
    return { ...info, outdated: /incompatible/i.test(info.setup) }
  }
  if (name === 'Vibe') return vibeStatus(path, signal)
  return inspect(name, path, signal)
}

// A stale Settings window must not create another account after a sign-out
// or switch. Recheck the selected profile before writing the new directory.
export async function requireConnectedAccount(name: string) {
  if (typeof name !== 'string' || !Object.hasOwn(names, name))
    throw Error('Choose a CLI provider to add an account.')
  const selected = await withProfile(name, async ({ activeProfile }) => {
    profileEnv(name)
    const info = await inspectHarness(name as Harness, AbortSignal.timeout(12000)).catch(() => undefined)
    return info?.available ? activeProfile : undefined
  })
  if (selected !== profileInfo(name).activeProfile || isDisconnected(name))
    throw Error('Connect this account first, then add another account.')
}

function otherAccount(name: Harness, path?: string) {
  // OpenCode lists auth methods, and Vibe reports credential presence. Neither
  // exposes a personal identity. Avoid opening those accounts in the background.
  if (!path || name === 'OpenCode' || name === 'Vibe') return
  return async (signal: AbortSignal) => {
    if (name === 'Copilot') return copilotIdentity(path, signal)
    const info = await inspect(name, path, signal)
    if (!info.available || name !== 'Codex') return info
    const { identity } = await codexIdentity(path, environment(name, path), signal)
    return { available: true, identity }
  }
}

async function harnessStatus(name: Harness, details: boolean | 'limits'): Promise<Status> {
  const path = executable(name)
  const installation = { installed: !!path, canInstall: canInstall(name) }
  try {
    return await withProfile(name, async (profile) => {
      const describe = async (info: Status) => {
        if (details === 'limits') return info
        if (!details) {
          // Keep the summary free of email addresses from CLI text.
          if (name === 'Gemini') delete info.identity
          return info
        }
        return { ...info, profiles: await describeProfiles(name, info, otherAccount(name, path)) }
      }
      try {
        profileEnv(name)
      } catch {
        return describe({
          ...installation,
          ...profile,
          available: false,
          status: 'Account folder unavailable',
          setup: 'Choose a different account or restore this account’s folder and refresh Models.',
          models: [],
        })
      }
      const info = await inspectHarness(name)
      const status = { ...info, ...profile, ...installation, canLogin: info.canLogin ?? !!path }
      if (!path || !info.available || (name !== 'Codex' && name !== 'Claude')) return describe(status)
      const env = environment(name, path)
      if (details === 'limits') return { ...status, ...(await quotaInfo(name, path, env)) }
      const [live, extra] = await Promise.all([
        modelCatalog(name, path, env).catch(() => []),
        details ? quotaInfo(name, path, env).catch(() => ({})) : {},
      ])
      // Claude also supports pinned versions that the SDK does not list.
      const models =
        name === 'Claude'
          ? [
              ...new Set([
                ...live.filter((id) => !Object.hasOwn(claudeMinimum, id) || info.models.includes(id)),
                ...info.models,
              ]),
            ]
          : live.length
            ? live
            : info.models
      return describe({ ...status, ...extra, models })
    })
  } catch {
    return {
      ...installation,
      available: false,
      status: 'Could not verify the account profile',
      setup: 'Check the Sorolla Accounts folder and refresh Models.',
      models: [],
    }
  }
}
// Background usage checks only need the connected subscriptions. Skip
// inactive profiles, model catalog discovery and unrelated CLI providers.
export async function subscriptionLimits(names: unknown[]) {
  const active = subscriptions.filter((name) => names.includes(name))
  return Object.fromEntries(
    await Promise.all(active.map(async (name) => [name, await harnessStatus(name, 'limits')])),
  )
}
type KeySources = Partial<Record<Api, 'saved' | 'environment' | undefined>>
export async function providerStatus(
  keys: boolean | KeySources,
  details = false,
): Promise<Record<Provider, Status>> {
  const sources: KeySources =
    typeof keys === 'boolean' ? { 'Gemini API': keys ? 'saved' : undefined } : keys
  function keyInfo(p: Api): Status {
    const keySource = sources[p]
    return {
      available: !!keySource,
      keySource,
      status: keySource ? 'API key set' : 'API key required',
      setup: setup[p],
      models: suggestedModels(p),
    }
  }
  const [Claude, Codex, Gemini, Copilot, Vibe, OpenCode] = await Promise.all([
    harnessStatus('Claude', details),
    harnessStatus('Codex', details),
    harnessStatus('Gemini', details),
    harnessStatus('Copilot', details),
    harnessStatus('Vibe', details),
    harnessStatus('OpenCode', details),
  ])
  return {
    Claude,
    Codex,
    Gemini,
    Copilot,
    Vibe,
    OpenCode,
    'Gemini API': keyInfo('Gemini API'),
    'OpenAI API': keyInfo('OpenAI API'),
    'Anthropic API': keyInfo('Anthropic API'),
  }
}
const googleSettings = {
  agentMode: '',
  toolPermission: 'strict',
  allowNonWorkspaceAccess: false,
  useG1Credits: false,
  modelProvider: '',
  permissions: {
    deny: [
      'read_file(*)',
      'write_file(*)',
      'read_url(*)',
      'execute_url(*)',
      'download_url(*)',
      'command(*)',
      'mcp(*)',
    ],
  },
}
const thinkingDisplay = ['--thinking-display', 'summarized']
function argumentsFor(name: CLI, model: string, { effort, fast }: TurnOptions, nativeAgents: boolean) {
  const choice = model ? ['--model', model] : []
  if (name === 'Claude')
    return [
      '--print',
      '--safe-mode',
      '--restricted',
      '--tools',
      nativeAgents ? 'Agent' : '',
      ...(nativeAgents ? ['--allowedTools', 'Agent', '--permission-mode', 'dontAsk'] : []),
      '--disable-slash-commands',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      ...thinkingDisplay,
      ...(effort ? ['--effort', effort] : []),
      ...choice,
    ]
  if (name === 'Codex')
    return [
      'exec',
      '--json',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      '--skip-git-repo-check',
      nativeAgents ? '--subagents' : '--no-subagents',
      '--sandbox',
      'read-only',
      ...codexRestrictions,
      ...(effort ? ['-c', 'model_reasoning_effort="' + effort + '"'] : []),
      ...(fast ? ['-c', 'service_tier="fast"'] : []),
      ...choice,
      '-',
    ]
  return [
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--disable-slash-commands',
    '--sandbox',
    '--settings',
    JSON.stringify(googleSettings),
    '--model',
    model || googleDefault,
  ]
}

class UsageLimit extends Error {}

function explain(name: CLI, detail: string, canReplay: boolean) {
  if (/(unexpected|unknown|unrecognized|invalid) (argument|option|flag|feature)/i.test(detail))
    return Error('Sorolla needs a newer ' + harnessLabel(name) + '. ' + setup[name])
  if (/service[_ ]tier|fast mode|fast_mode/i.test(detail))
    return Error('The provider rejected the requested speed. Choose standard speed or check your plan.')
  if (/reasoning[_ ]effort|--effort|effort (level|value)/i.test(detail))
    return Error('The provider rejected this effort level. Choose a different level.')
  if (/401|unauthori[sz]ed|expired.?token|invalid.?token|not logged in|authentication/i.test(detail))
    return Error(name + ' sign-in expired. Reconnect in Settings → Models.')
  if (/context.?length|too.?long|token.?limit|413|payload.?too.?large/i.test(detail))
    return Error('The request is too large for ' + name + '. Shorten the message or frames.')
  // A plain 429 or transient throttling is not evidence that the account's
  // allowance ran out. Only explicit provider failures can change the route.
  const exhausted =
    /usage[_ -]?limit|quota[_ -](?:exceeded|exhausted|reached)|(?:exceeded|exhausted).{0,30}quota|out of credits/i.test(
      detail,
    ) ||
    /(?:hit|reached) (?:your |the )?(?:claude (?:code )?|weekly |session |\d+[- ]hour )?limit\b/i.test(
      detail,
    )
  if (exhausted || /quota|rate[_ -]limit|429/i.test(detail)) {
    const message = name + ' has reached a usage limit. Check your account and retry after reset.'
    return exhausted && canReplay ? new UsageLimit(message) : Error(message)
  }
  if (
    /(invalid|unknown|not found|not recognized|unsupported|not available).{0,30}model|model_not_|model.{0,50}(invalid|unknown|unavailable|not found|not recognized|unsupported|not supported|not available)/i.test(
      detail,
    )
  )
    return Error('Choose a model available on your ' + name + ' account.')
  if (/502|503|504|529|overloaded|service unavailable/i.test(detail))
    return Error(name + ' is temporarily overloaded. Try again in a moment.')
  if (/network|connection|fetch failed|offline|dns|timed out/i.test(detail))
    return Error('Could not reach ' + name + '. Check the network and retry.')
  if (/permission|tool call|tool use/i.test(detail))
    return Error('Sorolla blocks agent tools. Ask for a direct design response.')
  return Error(name + ' returned no usable answer. Try again or choose another model.')
}

type Switched = (name: CLI, profile: ReturnType<typeof profileInfo>) => void

async function subscriptionRequest(
  name: CLI,
  model: string,
  signal: AbortSignal,
  events: ReturnType<typeof activityReporter>,
  request: (binary: string, auth: Status) => Promise<string>,
  switched?: Switched,
) {
  events.phase('Checking sign-in')
  const binary = executable(name)
  const auth = await inspect(name, binary, signal)
  if (!binary || !auth.available) throw Error(auth.status + '. ' + auth.setup)
  try {
    return await request(binary, auth)
  } catch (error) {
    if (!(error instanceof UsageLimit) || requiresModelChoice(name, model)) throw error
    const profile = selectedProfile(name)
    if (profile.autoSwitch === false || profile.profiles.length < 2) throw error
    const start = profile.profiles.findIndex((p) => p.id === profile.activeProfile)
    for (let offset = 1; offset < profile.profiles.length; offset++) {
      signal.throwIfAborted()
      const next = profile.profiles[(start + offset) % profile.profiles.length]
      const answer = await withAlternative(name, next.id, async () => {
        const status = await inspect(name, binary, signal)
        if (!status.available || (auth.identity && auth.identity === status.identity)) return
        signal.throwIfAborted()
        events.phase('Usage limit reached. Trying the next ' + harnessLabel(name) + ' account')
        try {
          return await request(binary, status)
        } catch (cause) {
          if (!(cause instanceof UsageLimit)) throw cause
        }
      })
      if (!answer) continue
      signal.throwIfAborted()
      // Another simultaneous request may already have moved the selection.
      // A settings write failure must not discard a completed reply.
      try {
        if (profileInfo(name).activeProfile === profile.activeProfile) {
          accountProfile(name, 'select', next.id)
          switched?.(name, profileInfo(name))
          events.forward({
            kind: 'status',
            state: 'done',
            label: 'Switched to the next ' + harnessLabel(name) + ' account after reaching the usage limit',
          })
        }
      } catch {
        events.forward({ kind: 'status', state: 'error', label: 'Could not save the account switch' })
      }
      return answer
    }
    throw error
  }
}

async function requestCLI(
  name: CLI,
  binary: string,
  auth: Status,
  prompt: string,
  signal: AbortSignal,
  model: string,
  images: Attachment[],
  options: TurnOptions,
  events: ReturnType<typeof activityReporter>,
  progress?: Progress,
  bind?: BindFollowUp,
  nativeAgents = false,
) {
  if (name === 'Claude' && Object.hasOwn(claudeMinimum, model) && !auth.models.includes(model))
    throw Error(
      'This model needs Claude Code ' +
        claudeMinimum[model] +
        ' or later. Run claude update and refresh models.',
    )
  if (externalGoogleModel(name, model) && !(await googleInfo(binary, auth.identity)).models.includes(model))
    throw Error('This model is unavailable on Antigravity. Refresh Models and select an available model.')
  const catalog = name === 'Gemini' && !model && cachedGoogleInfo(binary, auth.identity)
  if (catalog) {
    const { models } = await catalog
    model = models.includes(googleDefault)
      ? googleDefault
      : (models.find((id) => id.startsWith('gemini-') && id.endsWith('-medium')) ??
        models.find((id) => id.startsWith('gemini-')) ??
        googleDefault)
  }
  const args = argumentsFor(name, model, options, nativeAgents)
  const systemPreview =
    name === 'Codex' &&
    prompt.startsWith('You are designing a design system') &&
    prompt.includes('SOROLLA_PREVIEW')
  let input = prompt
  if (name === 'Gemini') input = JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n'
  const live = name === 'Claude' && bind
  if (live) args.push('--replay-user-messages')
  if (name === 'Claude' && (live || images.length)) {
    args.push('--input-format', 'stream-json')
    const content = [
      { type: 'text', text: prompt },
      ...images.map(({ mimeType, data }) => ({
        type: 'image',
        source: { type: 'base64', media_type: mimeType, data },
      })),
    ]
    input =
      JSON.stringify({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null }) + '\n'
    if (Buffer.byteLength(input) > 10000000)
      throw Error('Shorten the message or attach smaller thumbnails for Claude.')
  }
  let final = '',
    partial = '',
    displayed = '',
    detail = '',
    failed = false,
    last = 0
  // Keep the restricted Claude session open while generating. Only one
  // outstanding follow-up per response so the CLI cannot batch user inputs.
  let stdin: NodeJS.WritableStream | undefined
  let awaitingReplay = '',
    offered = false
  let canReplay = true
  const stream = live
    ? (pipe: NodeJS.WritableStream) => {
        stdin = pipe
      }
    : undefined
  const designChat = name === 'Codex' && prompt.startsWith("You are Sorolla's design assistant.")
  const onEvent = (data: any) => {
    if (!data) return
    events.report(name, data)
    if (
      data.parent_tool_use_id ||
      data.type === 'tool_progress' ||
      data.step_update?.step_type === 'tool' ||
      safeTools.has(data.item?.type) ||
      data.event?.content_block?.type === 'tool_use' ||
      (Array.isArray(data.message?.content) &&
        data.message.content.some((part: { type?: string }) => part?.type === 'tool_use')) ||
      data.item?.type === 'collab_tool_call'
    )
      canReplay = false
    // Child deltas, replay acknowledgements and results belong to the child only.
    if (name === 'Claude' && data.parent_tool_use_id) return
    if (name === 'Claude') {
      const limit = data.rate_limit_info
      if (
        data.type === 'rate_limit_event' &&
        limit?.status === 'rejected' &&
        /^(five_hour|seven_day)(?:_|$)/.test(limit.rateLimitType)
      ) {
        detail = 'usage limit reached'
      }
      if (live) {
        if (data.type === 'user' && awaitingReplay && data.uuid === awaitingReplay) {
          awaitingReplay = ''
          partial = displayed = final = ''
          failed = false
          offered = false
        }
        if (
          stdin &&
          !offered &&
          !awaitingReplay &&
          data.type === 'stream_event' &&
          data.event?.type === 'message_start'
        ) {
          offered = true
          live(async (text) => {
            const pipe = stdin
            if (!pipe?.writable || signal.aborted || awaitingReplay) return false
            canReplay = false
            awaitingReplay = crypto.randomUUID()
            text =
              'Incorporate this follow-up into the original request. Return one complete replacement response in the original required format, including all prior work that still applies. Nothing has been applied yet.\n\n' +
              text
            const message = {
              type: 'user',
              uuid: awaitingReplay,
              parent_tool_use_id: null,
              message: { role: 'user', content: [{ type: 'text', text }] },
            }
            live()
            pipe.write(JSON.stringify(message) + '\n')
            return true
          })
        }
        // EOF still drains messages already written. Closing here prevents
        // a lost replay acknowledgement from holding the process open.
        if (data.type === 'result' && stdin) {
          live()
          stdin.end()
          stdin = undefined
        }
      }
      if (
        data.type === 'stream_event' &&
        data.event?.delta?.type === 'text_delta' &&
        typeof data.event.delta.text === 'string'
      )
        partial += data.event.delta.text
      if (data.type === 'result') {
        if (data.is_error || (data.subtype && data.subtype !== 'success')) {
          detail = [detail, data.result].join(' ')
          failed = true
        } else final = data.result
      }
    } else if (name === 'Codex') {
      if (data.type === 'error') detail = String(data.message ?? '')
      // Some Codex versions omit the phase. A marked preview is always
      // separate from the answer, even when incomplete or malformed.
      if (
        systemPreview &&
        data.item?.type === 'agent_message' &&
        typeof data.item.text === 'string' &&
        data.item.text.startsWith('SOROLLA_PREVIEW ')
      ) {
        canReplay = false
        if (data.type !== 'item.completed' || data.item.text.length > 2048) return
        try {
          const { name, colors, fonts, components, update } = JSON.parse(
            data.item.text.slice('SOROLLA_PREVIEW '.length),
          )
          progress?.(JSON.stringify({ preview: { name, colors, fonts, components, update } }))
        } catch {
          // A malformed preview must not interfere with the final reply.
        }
        return
      }
      if (data.item?.type === 'agent_message' && data.item.phase === 'commentary') {
        canReplay = false
        if (designChat && data.type === 'item.completed' && typeof data.item.text === 'string') {
          const note = data.item.text.trim()
          // Public prose only. Structured previews and the design payload have their own channels.
          if (note && note.length <= 600 && !/[{}<>`]|SOROLLA_PREVIEW/.test(note))
            events.forward({ kind: 'commentary', label: note, state: 'done' })
        }
        return
      }
      if (data.type === 'turn.failed') {
        detail = [detail, data.error?.code, data.error?.message].join(' ')
        failed = true
      }
      if (data.item?.type === 'agent_message' && typeof data.item.text === 'string') {
        if (data.type === 'item.completed') final = data.item.text
        if (data.type === 'item.updated' || data.type === 'item.completed') partial = data.item.text
      }
    } else {
      if (
        data.event === 'step_update' &&
        data.step_update?.step_type === 'agent_response' &&
        typeof data.step_update.text_delta === 'string'
      )
        partial += data.step_update.text_delta ?? ''
      if (data.event === 'result') {
        if (data.result?.status !== 'SUCCESS') {
          detail = String(data.result?.error ?? '')
          failed = true
        } else final = data.result.response
      }
    }
    if (partial && partial !== displayed && Date.now() - last >= 80) {
      displayed = partial
      progress?.(partial)
      last = Date.now()
    }
  }
  events.phase('Waiting for ' + name)
  const onLine = (row: string) => onEvent(parse(row))
  const streamed =
    designChat || systemPreview
      ? await streamCodex({
          binary,
          env: environment(name, binary),
          signal,
          prompt,
          model,
          options,
          images,
          nativeAgents,
          event: onEvent,
        })
      : undefined
  let result =
    streamed ??
    (await run(name, binary, args, signal, input, onLine, name === 'Codex' ? images : [], stream))
  // An older Claude Code can't share its reasoning. It can still answer.
  if (
    name === 'Claude' &&
    result.code !== 0 &&
    !final &&
    /unknown option.*thinking-display/i.test(result.err)
  ) {
    final = ''
    partial = ''
    displayed = ''
    detail = ''
    failed = false
    result = await run(
      name,
      binary,
      args.filter((arg) => !thinkingDisplay.includes(arg)),
      signal,
      input,
      onLine,
      [],
      stream,
    )
  }
  signal.throwIfAborted()
  if (awaitingReplay) throw Error('Claude closed before accepting your follow-up. Send it again.')
  if (result.code !== 0 || failed || typeof final !== 'string' || !final.trim())
    throw explain(name, detail + ' ' + result.err, canReplay && !partial && !displayed && !final)
  if (final !== displayed) progress?.(final)
  return final.trim()
}
export async function ask(...args: Parameters<typeof askWithProfile>): Promise<string> {
  return withProfile(args[0], () => askWithProfile(...args))
}
async function askWithProfile(
  name: Provider,
  prompt: string,
  key: string,
  abort: AbortSignal,
  model = '',
  onProgress?: Progress,
  images: string[] = [],
  options: TurnOptions = {},
  activity?: (event: ActivityEvent) => void,
  bind?: BindFollowUp,
  nativeAgents = false,
  switched?: Switched,
): Promise<string> {
  if (!providerNames.includes(name)) throw Error('Unknown provider')
  if (typeof prompt !== 'string' || prompt.length > 400000)
    throw Error('Design context exceeds 400,000 characters. Shorten the HTML or chat.')
  if (model !== '' && !validModel(name, model)) throw Error('Choose a valid model ID.')
  abort.throwIfAborted()
  if (name === 'Gemini API') {
    if (!key) throw Error(setup['Gemini API'])
    model = model || process.env.SOROLLA_GEMINI_MODEL || 'gemini-3.5-flash-lite'
    if (!validModel(name, model)) throw Error('Choose a valid Gemini API model ID.')
  }
  const issue = optionIssue(name, model, options)
  if (issue) throw Error(issue)
  const refs = attachments(name, images)
  const limit = deadline(abort, harnessLabel(name))
  const { signal } = limit
  const reporter = activityReporter(activity, activeFrames(prompt))
  const events: typeof reporter = {
    ...reporter,
    report: (...args) => {
      limit.touch()
      reporter.report(...args)
    },
    forward: (...args) => {
      limit.touch()
      reporter.forward(...args)
    },
  }
  try {
    let text: string
    const progress = (value: string) => {
      if (signal.aborted) return
      limit.touch()
      events.output(value)
      onProgress?.(value)
    }
    if (name === 'Gemini API')
      text = await requestAPI(prompt, key, signal, model, refs, options, events, onProgress && progress)
    else if (name === 'OpenAI API' || name === 'Anthropic API') {
      if (!key) throw Error(setup[name])
      if (!model) throw Error('Choose a model for ' + name + '.')
      text = await askDirect(name, model, prompt, key, signal, progress, events.forward, refs)
    } else if (name === 'Vibe' || name === 'OpenCode' || name === 'Copilot') {
      if (isDisconnected(name)) throw Error(harnessLabel(name) + ' is disconnected. ' + reconnect)
      const path = executable(name)
      if (!path) throw Error('Install ' + harnessLabel(name) + ' and sign in under Settings → Models.')
      if (!model) throw Error('Choose a model for ' + harnessLabel(name) + '.')
      text =
        name === 'Copilot'
          ? await askCopilot(path, model, prompt, signal, progress, events.forward, bind)
          : name === 'Vibe'
            ? await askVibe(run, path, model, prompt, signal, progress, events.forward)
            : await askOpenCode(path, model, prompt, signal, progress, events.forward)
    } else
      text = await subscriptionRequest(
        name,
        model,
        signal,
        events,
        (binary, auth) =>
          requestCLI(
            name,
            binary,
            auth,
            prompt,
            signal,
            model,
            refs,
            options,
            events,
            progress,
            bind,
            nativeAgents,
          ),
        switched,
      )
    signal.throwIfAborted()
    events.output(text, true)
    events.finish('Response received', 'done')
    return text
  } catch (error) {
    events.finish(abort.aborted ? 'Request stopped' : 'Request failed', 'error')
    // Each route words its own cancellation. Silence always reads the same.
    if (!abort.aborted && signal.aborted) throw signal.reason
    throw error
  } finally {
    bind?.()
    limit.done()
  }
}
async function requestAPI(
  prompt: string,
  key: string,
  signal: AbortSignal,
  model: string,
  refs: Attachment[],
  options: TurnOptions,
  events: ReturnType<typeof activityReporter>,
  progress?: Progress,
) {
  events.phase('Waiting for Gemini API')
  let response: Response
  try {
    response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' +
        model +
        (progress ? ':streamGenerateContent?alt=sse' : ':generateContent'),
      {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        signal,
        body: JSON.stringify({
          contents: [
            { role: 'user', parts: [...refs.map((inlineData) => ({ inlineData })), { text: prompt }] },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            ...(options.effort ? { thinkingConfig: { thinkingLevel: options.effort.toUpperCase() } } : {}),
          },
        }),
      },
    )
  } catch {
    signal.throwIfAborted()
    throw Error('Could not reach Gemini API. Check the network and API key.')
  }
  if (response.status === 400 && options.effort)
    throw Error('Gemini API rejected the request. Check the model, thinking level and attachments.')
  if (response.status === 401 || response.status === 403)
    throw Error('Gemini API ' + response.status + '. Check your API key and account access.')
  if (response.status === 404)
    throw Error('Gemini API ' + response.status + '. The selected model is unavailable.')
  if (response.status === 413)
    throw Error('Gemini API 413. Shorten the message or use smaller attachments.')
  if (response.status === 429)
    throw Error('Gemini API 429. Check your rate limit and quota before trying again.')
  if (response.status >= 500)
    throw Error('Gemini API ' + response.status + '. Service is temporarily unavailable. Try again.')
  if (!response.ok) throw Error('Gemini API ' + response.status + '. Check your API key, model and quota.')
  let result = '',
    displayed = '',
    keyTail = '',
    last = 0,
    stopped = false
  const incomplete = Error('Gemini API stopped early. Try a shorter request or rephrase.')
  const sensitive = Error('Gemini API returned sensitive data. Check your key.')
  try {
    for await (const row of records(response, signal)) {
      const data = row as any
      if (data.error) throw incomplete
      events.report('Gemini API', data)
      const candidate = data.candidates?.[0]
      if (!candidate) continue
      if (candidate.finishReason && candidate.finishReason !== 'STOP') throw incomplete
      if (candidate.finishReason === 'STOP') stopped = true
      const parts = candidate.content?.parts
      if (!Array.isArray(parts)) continue
      for (const part of parts) {
        if (part?.thought) events.phase('Thinking')
        else if (typeof part?.text === 'string' && !part.functionCall && !part.functionResponse) {
          if (key.length >= 8) {
            const win = keyTail + part.text
            if (win.includes(key)) throw sensitive
            keyTail = win.slice(-key.length)
          }
          result += part.text
        }
      }
      if (progress && result !== displayed && Date.now() - last >= 80) {
        progress(result)
        displayed = result
        last = Date.now()
      }
    }
  } catch (error) {
    signal.throwIfAborted()
    if (error === incomplete || error === sensitive) throw error
    throw Error('Gemini API returned an unreadable response. Check your connection and retry.')
  }
  signal.throwIfAborted()
  if (progress && !stopped) throw incomplete
  if (!result) throw Error('Gemini API returned no text. Try rephrasing the request.')
  if (displayed !== result) progress?.(result)
  return result
}

// Provider payloads may contain private tool arguments, reasoning, paths or
// credentials. Convert them to a small vocabulary here, before crossing IPC.
const safeTools = new Map([
  ['Read', 'Read file'],
  ['read_file', 'Read file'],
  ['view_file', 'Read file'],
  ['Grep', 'Search files'],
  ['Glob', 'Search files'],
  ['list_dir', 'List files'],
  ['find_by_name', 'Find file'],
  ['list_directory', 'List files'],
  ['search_in_files', 'Search files'],
  ['grep_search', 'Search files'],
  ['WebSearch', 'Web search'],
  ['web_search', 'Web search'],
  ['search_web', 'Web search'],
  ['WebFetch', 'Read web page'],
  ['read_url_content', 'Read web page'],
  ['Write', 'Write file'],
  ['Edit', 'Edit file'],
  ['MultiEdit', 'Edit file'],
  ['apply_patch', 'Apply patch'],
  ['file_change', 'File change'],
  ['write_to_file', 'Write file'],
  ['replace_file_content', 'Edit file'],
  ['Bash', 'Shell command'],
  ['run_shell_command', 'Shell command'],
  ['BashOutput', 'Read command output'],
  ['TaskOutput', 'Read task output'],
  ['ToolSearch', 'Find tools'],
  ['TaskCreate', 'Create task'],
  ['TaskUpdate', 'Update task'],
  ['TaskList', 'List tasks'],
  ['ExitPlanMode', 'Finish plan'],
  ['command_execution', 'Shell command'],
  ['run_command', 'Shell command'],
  ['mcp_tool_call', 'MCP tool'],
  ['collab_tool_call', 'Agent tool'],
  ['Agent', 'Agent tool'],
  ['Task', 'Agent tool'],
  ['TodoWrite', 'Update plan'],
  ['NotebookEdit', 'Edit notebook'],
  ['AskUserQuestion', 'Ask a question'],
  ['ask_permission', 'Request permission'],
  ['image_generation', 'Image generation'],
  ['view_image', 'View image'],
])
// Reduce common build commands to fixed labels before crossing IPC. Never
// include paths, package names, arguments, or terminal output in the label.
function commandLabel(input: unknown) {
  if (typeof input !== 'string') return
  const command = input
    .slice(0, 512)
    .trim()
    .replace(/^(?:\/bin\/)?(?:ba|z)?sh -[lc]+ ['"]/, '')
  const script = /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([\w-]+)(?=\s|['"]|$)/.exec(command)?.[1]
  switch (script) {
    case 'ci':
    case 'install':
      return 'Install dependencies'
    case 'dev':
    case 'start':
    case 'preview':
      return 'Start local server'
    case 'build':
      return 'Build project'
    case 'test':
      return 'Run tests'
    case 'lint':
      return 'Run linter'
    case 'check':
    case 'typecheck':
      return 'Check project'
  }
}
const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined

// Match streamed targets against the send-time design, never the currently
// selected tab. A revision can reorder, insert, remove or keep existing frames.
function activeFrames(prompt: string): ActiveFrames | undefined {
  if (!prompt.startsWith("You are Sorolla's design assistant.")) return
  const context = parse(prompt.slice(prompt.lastIndexOf('\n') + 1))
  const design =
    Array.isArray(context?.designs) && context.designs.find((d: any) => d?.id === context.active)
  if (Array.isArray(design?.frames) && design.frames.length)
    return { unit: frameUnit(design.kind), ids: design.frames.map((f: any) => f?.id) }
}

export function activityReporter(emit?: (event: ActivityEvent) => void, active?: ActiveFrames) {
  const native = emit && nativeWorkers(emit, activityReporter)
  const tools = new Map<unknown, ActivityEvent>()
  const models = new Set<string>()
  let phaseName = '',
    phaseDetail: string | undefined,
    lastOutput = 0,
    thought = '',
    shown = '',
    lastThought = 0
  let flushTimer: ReturnType<typeof setTimeout> | undefined
  let snapshot: { id: string; prefix: string } | undefined
  // The summary a provider chooses to share. Tool arguments never come here.
  function think(text: unknown, separate = false) {
    if (!emit || typeof text !== 'string' || !text) return
    if (separate && thought && !thought.endsWith('\n\n')) thought += '\n\n'
    thought = (thought + text).slice(-12000)
    const delay = 100 - (Date.now() - lastThought)
    if (delay <= 0) settle()
    else if (!flushTimer) flushTimer = setTimeout(settle, delay)
  }
  function settle() {
    clearTimeout(flushTimer)
    flushTimer = undefined
    if (!thought.trim() || thought === shown) return
    shown = thought
    lastThought = Date.now()
    emit?.({ kind: 'thought', id: 'thought', label: thought.trim() })
  }
  function phase(label: string, detail?: string) {
    if (emit && (label !== phaseName || detail !== phaseDetail)) {
      phaseName = label
      phaseDetail = detail
      settle()
      emit({ kind: 'status', label, id: 'phase', state: 'running', detail })
    }
  }
  const outputStage = stageReader()
  function output(text: string, final = false) {
    if (!emit || !text || (!final && Date.now() - lastOutput < 180)) return
    lastOutput = Date.now()
    const { label, amount } = outputStage(text, active)
    const bytes = Buffer.byteLength(text, 'utf8')
    const size = bytes < 1000 ? bytes + ' B' : (bytes / 1000).toFixed(1) + ' kB'
    phase(label, [amount, size].filter(Boolean).join(' · '))
  }
  function forward(event: ActivityEvent) {
    if (event.kind === 'thought') think(event.label)
    else if (event.kind === 'status' && event.state !== 'error' && event.state !== 'done')
      phase(event.label, event.detail)
    else emit?.(event.kind === 'usage' ? { ...event, id: 'usage' } : event)
  }
  function model(value: unknown) {
    if (typeof value !== 'string' || models.has(value) || value.length > 80 || models.size >= 8) return
    // A custom name can itself be sensitive. Only known vendor ID patterns cross IPC.
    const codex = /^gpt-\d(?:\.\d)?(?:-(?:sol|astra|terra|luna|codex|mini|nano|pro))?(?:-\d{4}-\d\d-\d\d)?$/
    const claude = /^claude-(?:haiku|opus|sonnet|fable)(?:[.-]\d{1,8}){1,4}$/
    const gemini =
      /^gemini-(?:[34](?:\.\d)?-(?:flash(?:-lite)?|pro|neon|carbon|argon|hydrogen)|helium)(?:-(?:preview|low|medium|high|xhigh|\d{3}))?$/
    if (!codex.test(value) && !claude.test(value) && !gemini.test(value)) return
    models.add(value)
    emit?.({ kind: 'model', id: 'model-' + models.size, label: value, state: 'done' })
  }
  function usage(input: unknown, output: unknown, cached?: unknown) {
    const inputTokens = count(input),
      outputTokens = count(output)
    if (inputTokens === undefined && outputTokens === undefined) return
    const read = count(cached)
    const detail =
      read && inputTokens && read <= inputTokens
        ? read.toLocaleString('en-US') + ' cached input'
        : undefined
    emit?.({
      kind: 'usage',
      id: 'usage',
      label: 'Token usage',
      inputTokens,
      outputTokens,
      state: 'done',
      detail,
    })
  }
  function tool(
    id: unknown,
    name: unknown,
    state: 'running' | 'done' | 'error',
    seconds?: unknown,
    command?: unknown,
  ) {
    if (typeof id !== 'string' && typeof id !== 'number') return
    const existing = tools.get(id)
    const operation = typeof name === 'string' ? safeTools.get(name) : undefined
    const label =
      (operation === 'Shell command' && commandLabel(command)) ||
      existing?.label ||
      operation ||
      'Tool request'
    const detail =
      typeof seconds === 'number' && seconds > 0 && seconds < 86400
        ? (seconds < 0.1 ? '<0.1' : seconds.toFixed(1)) + 's'
        : undefined
    if (
      (existing && existing.state !== 'running') ||
      (existing?.state === state && existing.label === label && (!detail || existing.detail === detail)) ||
      (!existing && tools.size >= 32)
    )
      return
    const event: ActivityEvent = {
      kind: 'tool',
      id: existing?.id ?? 'tool-' + (tools.size + 1),
      label,
      state,
      detail,
    }
    tools.set(id, event)
    emit?.(event)
  }
  function report(provider: Provider, data: any) {
    if (!emit) return
    if (provider === 'Codex') {
      if (native?.codex(data)) return
      const item = data.item
      if (['thread.started', 'turn.started', 'turn.completed'].includes(data.type)) model(data.model)
      if (data.type === 'turn.started') phase('Processing request')
      if (data.type === 'turn.completed')
        usage(data.usage?.input_tokens, data.usage?.output_tokens, data.usage?.cached_input_tokens)
      if (!item || !['item.started', 'item.updated', 'item.completed'].includes(data.type)) return
      if (item.type === 'reasoning') {
        phase('Thinking')
        // Codex sends cumulative summaries. A final snapshot can repeat
        // or revise the last update, so replace only this item's text.
        if (typeof item.text === 'string' && item.text.trim()) {
          const id = typeof item.id === 'string' ? item.id : ''
          if (!snapshot || snapshot.id !== id) snapshot = { id, prefix: thought }
          thought = snapshot.prefix
          think(item.text, true)
        }
        if (data.type === 'item.completed') {
          snapshot = undefined
          settle()
        }
      }
      if (item.type === 'todo_list' && Array.isArray(item.items)) {
        const total = item.items.length
        if (total && total <= 100)
          phase(
            'Planning',
            item.items.filter((entry: any) => entry?.completed === true).length +
              ' of ' +
              total +
              ' tasks complete',
          )
      }
      if (safeTools.has(item.type)) {
        const failed =
          item.status === 'failed' ||
          item.status === 'declined' ||
          item.status === 'cancelled' ||
          item.status === 'denied' ||
          item.error ||
          (item.exit_code != null && item.exit_code !== 0)
        tool(
          item.id,
          item.type,
          failed ? 'error' : data.type === 'item.completed' ? 'done' : 'running',
          undefined,
          item.command,
        )
      }
    } else if (provider === 'Claude') {
      if (native?.claude(data)) return
      if (data.type === 'system' && data.subtype === 'init') model(data.model)
      if (data.type === 'stream_event') {
        const e = data.event
        if (e?.type === 'message_start') {
          model(e.message?.model)
          phase('Processing request')
        }
        if (
          e?.delta?.type === 'thinking_delta' ||
          (e?.type === 'content_block_start' &&
            ['thinking', 'redacted_thinking'].includes(e.content_block?.type))
        ) {
          phase('Thinking')
          think(e.delta?.thinking ?? e.content_block?.thinking, !e.delta)
          if (!e.delta && thought && !thought.endsWith('\n\n')) thought += '\n\n'
        }
        if (e?.type === 'content_block_start' && e.content_block?.type === 'tool_use')
          tool(e.content_block.id, e.content_block.name, 'running')
      }
      if (data.type === 'tool_progress')
        tool(data.tool_use_id, data.tool_name, 'running', data.elapsed_time_seconds)
      if (data.type === 'assistant' || data.type === 'user') {
        const msg = data.message
        if (data.type === 'assistant') model(msg?.model)
        if (Array.isArray(msg?.content))
          for (const block of msg.content) {
            if (native?.owns(block?.id ?? block?.tool_use_id)) continue
            if (block?.type === 'tool_use')
              tool(block.id, block.name, 'running', undefined, block.input?.command)
            if (block?.type === 'tool_result')
              tool(block.tool_use_id, undefined, block.is_error ? 'error' : 'done')
          }
      }
      if (data.type === 'result') {
        model(data.model)
        const u = data.usage
        const input = count(u?.input_tokens)
        usage(
          input === undefined
            ? undefined
            : input + (count(u.cache_read_input_tokens) ?? 0) + (count(u.cache_creation_input_tokens) ?? 0),
          u?.output_tokens,
          u?.cache_read_input_tokens,
        )
        if (data.modelUsage && typeof data.modelUsage === 'object')
          Object.keys(data.modelUsage).forEach(model)
      }
    } else if (provider === 'Gemini') {
      const step = data.step_update
      if (data.event === 'init') model(data.init?.model)
      if (data.event === 'step_update' && step?.step_type === 'user_input' && step.state === 'DONE')
        phase('Processing request')
      if (data.event === 'step_update' && step?.step_type === 'thought') {
        phase('Thinking')
        think(step.text_delta)
      }
      if (data.event === 'step_update' && step?.step_type === 'tool')
        tool(
          step.step_index,
          step.tool_name ?? step.tool_info?.name,
          step.tool_info?.error || step.state === 'ERROR'
            ? 'error'
            : step.state === 'DONE'
              ? 'done'
              : 'running',
          step.duration_seconds,
          step.tool_info?.parameters?.CommandLine,
        )
      if (data.event === 'result') {
        model(data.result?.model)
        usage(
          data.result?.usage?.input_tokens,
          data.result?.usage?.output_tokens,
          data.result?.usage?.cache_read_tokens,
        )
      }
    } else {
      model(data.modelVersion)
      usage(
        data.usageMetadata?.promptTokenCount,
        data.usageMetadata?.candidatesTokenCount,
        data.usageMetadata?.cachedContentTokenCount,
      )
    }
  }
  function finish(label: string, state: 'done' | 'error') {
    native?.finish(label === 'Request stopped')
    settle()
    for (const event of tools.values())
      if (event.state === 'running')
        emit?.({ ...event, state: state === 'error' ? 'error' : undefined, detail: 'No result reported' })
    emit?.({ kind: 'status', id: 'phase', label, state })
  }
  return { report, phase, finish, output, forward }
}
