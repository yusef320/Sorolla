import { execFile } from 'node:child_process'
import { realpathSync, existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { parse, stringify, type TomlTable } from 'smol-toml'
import { modelCatalog } from './model-catalog'
import { profileEnv } from './account-profiles'
import { hasVibeSession, stageVibeSession, vibeHome } from './vibe-auth'
import {
  validModel,
  suggestedModels,
  type ActivityEvent,
  type ProviderStatus,
} from '../src/provider-options'

const execute = promisify(execFile)
const install = 'Install Mistral Vibe 3.2.9 or a compatible 3.2.x release.'
const login = 'Choose Connect beside Mistral Vibe in Settings → Models.'
const invalid = 'Mistral Vibe returned an incomplete or unexpected response. No edits were applied.'

// Read only the credential explicitly named by the selected provider.
function fileKey(name = 'MISTRAL_API_KEY') {
  const file = join(vibeHome(), '.env')
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.size > 65536) return
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match =
      /^\s*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*["']?([^\s"'#]+)["']?[ \t]*(?:#.*)?$/.exec(
        line,
      )
    if (match?.[1] === name) return match[2]
  }
}

type Route = { model: Record<string, unknown>; provider?: Record<string, unknown>; key?: string }
function readConfig(): TomlTable {
  const file = join(vibeHome(), 'config.toml')
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.size > 1_000_000) return {}
  return parse(readFileSync(file, 'utf8'))
}

function configuredModels(config: TomlTable) {
  const routes = new Map<string, Route>()
  const providers = new Map<string, Record<string, unknown>>()
  // Copy data only. Never import credential commands, hooks, user agents,
  // MCP servers, or an endpoint override for the built-in Mistral account.
  if (Array.isArray(config.providers))
    for (const item of config.providers) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const { name, api_base, api_key_env_var, credential_command } = item as Record<string, unknown>
      if (
        typeof name !== 'string' ||
        name === 'mistral' ||
        typeof api_base !== 'string' ||
        credential_command
      )
        continue
      if (!URL.canParse(api_base)) continue
      const url = new URL(api_base)
      if (url.username || url.password || url.search || url.hash) continue
      if (
        url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      )
        continue
      if (
        api_key_env_var &&
        (typeof api_key_env_var !== 'string' ||
          api_key_env_var === 'MISTRAL_API_KEY' ||
          !/^\w+$/.test(api_key_env_var))
      )
        continue
      const provider: Record<string, unknown> = { name, api_base, api_key_env_var: api_key_env_var || '' }
      for (const field of [
        'api_style',
        'backend',
        'preserve_api_base',
        'reasoning_field_name',
        'emits_finish_reason',
      ])
        if (Object.hasOwn(item, field)) provider[field] = item[field as keyof typeof item]
      providers.set(name, provider)
    }
  const models = config.models
  if (!models || typeof models !== 'object') return routes
  for (const [id, value] of Object.entries(models)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const alias = Array.isArray(models) ? (value.alias ?? value.name) : id
    if (
      typeof alias !== 'string' ||
      !validModel('Vibe', alias) ||
      typeof value.name !== 'string' ||
      typeof value.provider !== 'string'
    )
      continue
    const provider = providers.get(value.provider)
    if (!provider && value.provider !== 'mistral') continue
    const keyName = provider?.api_key_env_var
    const key = typeof keyName === 'string' && keyName ? fileKey(keyName) : undefined
    if (keyName && !key) continue
    const model: Record<string, unknown> = { alias, name: value.name, provider: value.provider }
    for (const field of [
      'temperature',
      'top_p',
      'max_output_tokens',
      'max_context_length',
      'thinking',
      'thinking_levels',
      'supports_images',
    ])
      if (Object.hasOwn(value, field)) model[field] = value[field]
    routes.set(alias, { model, provider, key })
  }
  return routes
}

async function hasCredential(signal: AbortSignal) {
  if (fileKey()) return true
  const profile = profileEnv('Vibe')
  if (profile.VIBE_HOME) return hasVibeSession(profile.VIBE_HOME)
  if (process.platform !== 'darwin') return false
  // Query item metadata only. Vibe itself resolves and refreshes the secret.
  for (const [service, account] of [
    ['ai.mistral.vibe.oidc', 'cli-oidc:v1:tokens'],
    ['ai.mistral.vibe', 'MISTRAL_API_KEY'],
    ['vibe', 'MISTRAL_API_KEY'],
  ]) {
    try {
      await execute('/usr/bin/security', ['find-generic-password', '-s', service, '-a', account], {
        signal,
      })
      return true
    } catch {
      signal.throwIfAborted()
    }
  }
  return false
}

export function vibeEnvironment(
  binary: string,
  dir: string,
  turn: boolean,
  selected?: string,
  discovery?: { signedIn: boolean; routes: Map<string, Route> },
) {
  const env: NodeJS.ProcessEnv = {
    ...profileEnv('Vibe'),
    PATH: [dirname(binary), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].join(':'),
    VIBE_EXPERIMENTAL_SHARED_APP_SERVER: 'false',
    HOME: dir,
    TMPDIR: dir,
    VIBE_HOME: dir,
    NO_COLOR: '1',
    LANG: 'en_US.UTF-8',
  }
  if (!turn) return env
  const config = readConfig()
  const route = selected ? configuredModels(config).get(selected) : undefined
  const custom = route?.provider
  if (custom) {
    // Use a fixed variable name so config can never set PATH or other process controls.
    if (route.key) env.SOROLLA_VIBE_KEY = route.key
  } else if (!discovery || discovery.signedIn) {
    const key = fileKey()
    if (key) env.MISTRAL_API_KEY = key
    const profile = profileEnv('Vibe')
    if (profile.VIBE_HOME) stageVibeSession(dir, profile.VIBE_HOME)
  }
  // The ACP picker sees the same model definitions as the CLI. Keep
  // unrelated provider credentials out of both discovery and chat turns.
  const routes = discovery ? [...discovery.routes.values()] : route ? [route] : []
  const providers = new Map<unknown, Record<string, unknown>>()
  for (const entry of routes) {
    if (entry.provider)
      providers.set(entry.provider.name, {
        ...entry.provider,
        api_key_env_var: entry.key ? 'SOROLLA_VIBE_KEY' : '',
      })
  }
  const mistral = discovery ? discovery.signedIn : !custom
  const active =
    selected ??
    (typeof config.active_model === 'string' && discovery?.routes.has(config.active_model)
      ? config.active_model
      : !mistral
        ? routes[0]?.model.alias
        : undefined)
  const settings = {
    enable_model_catalog: mistral && config.enable_model_catalog !== false,
    enable_builtin_models: mistral && config.enable_builtin_models !== false,
    ...(active ? { active_model: active } : {}),
    ...(Array.isArray(config.allowed_models) ? { allowed_models: config.allowed_models } : {}),
    ...(providers.size ? { providers: [...providers.values()] } : {}),
    ...(routes.length ? { models: routes.map((r) => r.model) } : {}),
  }
  // Vibe 3.2 can advertise tools despite a headless allowlist. Deny
  // execution independently and reject non-message output below.
  const tools = [
    'bash',
    'read_file',
    'write_file',
    'edit',
    'skill',
    'web_fetch',
    'web_search',
    'bash_stdin',
    'bash_output',
    'bash_sessions',
    'bash_log_file',
  ]
  writeFileSync(
    join(dir, 'config.toml'),
    [
      'enable_telemetry = false',
      'enable_update_checks = false',
      'enable_mcp = false',
      'enable_connectors = false',
      'enable_subagents = false',
      'enable_background_processes = false',
      'include_project_context = false',
      'outside_workdir = "deny"',
      'enable_auto_approve = false',
      ...tools.map((tool) => 'tools.' + tool + '.permission = "never"'),
      stringify(settings as Parameters<typeof stringify>[0]),
    ].join('\n'),
    { mode: 0o600, flag: 'wx' },
  )
  writeFileSync(
    join(dir, 'instructions.txt'),
    'Respond directly to the user in the requested format. Do not use any tools.',
    { mode: 0o600, flag: 'wx' },
  )
  return env
}

type Run = typeof import('./providers').run
export async function inspectVibe(run: Run, path?: string, abort?: AbortSignal): Promise<ProviderStatus> {
  const off = { available: false, models: [], setup: install }
  if (!path) return { ...off, status: 'CLI missing' }
  const timeout = AbortSignal.timeout(10000)
  const signal = abort ? AbortSignal.any([abort, timeout]) : timeout
  try {
    const version = await run('Vibe', path, ['--version'], signal)
    const patch = /^vibe 3\.2\.(\d+)$/i.exec(version.out.trim())
    if (version.code !== 0 || !patch || Number(patch[1]) < 9)
      return { ...off, status: 'Incompatible Vibe CLI', outdated: true }
    const config = readConfig()
    const configured = configuredModels(config)
    const signedIn = await hasCredential(signal)
    if (!signedIn) for (const [id, route] of configured) if (!route.provider) configured.delete(id)
    if (!signedIn && !configured.size)
      return { ...off, status: 'Sign-in required', setup: login, canLogin: true }
    const acp = [path, realpathSync(path)]
      .map((p) => join(dirname(p), 'vibe-acp'))
      .find((p) => existsSync(p))
    const live = acp
      ? await modelCatalog(
          'Vibe',
          acp,
          (dir) => vibeEnvironment(acp, dir, true, undefined, { signedIn, routes: configured }),
          AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        )
      : []
    signal.throwIfAborted()
    const restricted = Array.isArray(config.allowed_models) && config.allowed_models.length > 0
    const fallback = signedIn && config.enable_builtin_models !== false ? suggestedModels('Vibe') : []
    const models = restricted
      ? live
      : [...new Set([...(live.length ? live : fallback), ...configured.keys()])]
    if (!models.length)
      return {
        ...off,
        status: 'No Vibe models available',
        setup: 'Check the allowed models in your Vibe configuration and refresh Models.',
      }
    return {
      available: true,
      status: signedIn ? 'Mistral Vibe credential found' : 'Configured Vibe models',
      setup: 'Your selected Vibe provider may charge for usage.',
      models,
      canLogin: true,
    }
  } catch {
    abort?.throwIfAborted()
    return { ...off, status: 'Could not check Mistral Vibe' }
  }
}

export async function askVibe(
  run: Run,
  path: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
  progress: (text: string) => void,
  activity: (event: ActivityEvent) => void,
) {
  const status = await inspectVibe(run, path, signal)
  if (!status.available) throw Error(status.setup)
  if (!status.models.includes(model))
    throw Error('This Mistral Vibe model is unavailable. Refresh Models and select an available alias.')
  activity({ kind: 'model', id: 'model', state: 'done', label: model })
  activity({ kind: 'status', id: 'phase', state: 'running', label: 'Waiting for Mistral Vibe' })
  const result = await run(
    'Vibe',
    path,
    [
      '--prompt',
      '--output',
      'json',
      '--max-turns',
      '1',
      '--model',
      model,
      '--approval-policy',
      'ask',
      '--enabled-tools',
      'sorolla_none',
      '--system-prompt-file',
      'instructions.txt',
    ],
    signal,
    prompt,
  )
  if (result.code !== 0) {
    if (/401|403|unauthorized|missing mistral_api_key/i.test(result.err))
      throw Error('Mistral Vibe authentication failed. Reconnect in Settings → Models.')
    if (/429|quota|rate limit/i.test(result.err)) throw Error('Check your Mistral quota and rate limits.')
    throw Error('Mistral Vibe could not complete the request. Check your connection and account access.')
  }
  let rows
  try {
    rows = JSON.parse(result.out)
  } catch {
    throw Error(invalid)
  }
  if (
    !Array.isArray(rows) ||
    rows.length < 2 ||
    rows.slice(1, -1).some((row) => row?.type !== 'reasoning') ||
    rows[0]?.type !== 'message' ||
    rows[0].role !== 'user'
  )
    throw Error(invalid)
  const reply = rows.at(-1)
  if (
    reply?.type !== 'message' ||
    reply.role !== 'assistant' ||
    reply.generationStatus !== 'completed' ||
    reply.outcome?.type !== 'committed' ||
    !Array.isArray(reply.content)
  )
    throw Error(invalid)
  let answer = ''
  for (const part of reply.content) {
    if (part?.type !== 'text' || typeof part.text !== 'string') throw Error(invalid)
    answer += part.text
  }
  if (!answer.trim()) throw Error(invalid)
  progress(answer)
  return answer
}
