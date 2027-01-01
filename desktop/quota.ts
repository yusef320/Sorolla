import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { registerProcess, terminateProcessGroup } from './process'
import { accountEmail } from './account-profiles'
import { codexClientInfo } from './codex-client'

type Provider = 'Codex' | 'Claude'
type Window = { label: string; remaining: number; resetAt?: number }
type Info = { identity?: string; quota?: Window[] }

function percentage(n: unknown): n is number {
  return typeof n === 'number' && n >= 0 && n <= 100
}

function windowLabel(minutes: number, fallback: string) {
  if (!Number.isSafeInteger(minutes) || minutes < 1) return fallback
  if (minutes === 10080) return 'Weekly'
  if (minutes === 1440) return 'Daily'
  if (minutes % 1440 === 0) return minutes / 1440 + ' days'
  if (minutes === 60) return '1 hour'
  if (minutes % 60 === 0) return minutes / 60 + ' hours'
  return minutes + ' min'
}

function codexWindows(data: any) {
  // A legacy single snapshot may describe a different model's pool.
  const snapshot = data?.rateLimitsByLimitId?.codex ?? data?.rateLimits
  const windows: Window[] = []
  if (!snapshot || (snapshot.limitId != null && snapshot.limitId !== 'codex')) return windows
  function add(label: string, remaining: number, seconds: number) {
    const row: Window = { label, remaining }
    if (Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 8640000000000)
      row.resetAt = seconds * 1000
    windows.push(row)
  }
  for (const [bucket, fallback] of [
    ['primary', 'Primary'],
    ['secondary', 'Secondary'],
  ]) {
    const w = snapshot[bucket]
    if (percentage(w?.usedPercent))
      add(windowLabel(w.windowDurationMins, fallback), 100 - w.usedPercent, w.resetsAt)
  }
  // An unlimited individual cap reports 100 as a compatibility placeholder.
  const cap = snapshot.individualLimit
  if (
    percentage(cap?.remainingPercent) &&
    typeof cap.limit === 'string' &&
    /^\d+(?:\.\d+)?$/.test(cap.limit)
  )
    add('Spend limit', cap.remainingPercent, cap.resetsAt)
  return windows
}

function claudeWindows(data: any) {
  const windows: Window[] = []
  if (data?.rate_limits_available !== true || !data.rate_limits) return windows
  function add(label: string, w: any) {
    if (!percentage(w?.utilization)) return
    const row: Window = { label, remaining: 100 - w.utilization }
    const reset =
      typeof w.resets_at === 'string' && /^\d{4}-\d\d-\d\dT/.test(w.resets_at)
        ? Date.parse(w.resets_at)
        : NaN
    if (Number.isFinite(reset)) row.resetAt = reset
    windows.push(row)
  }
  const limits = data.rate_limits
  add('5 hours', limits.five_hour)
  add('Weekly', limits.seven_day)
  add('Weekly Opus', limits.seven_day_opus)
  add('Weekly Sonnet', limits.seven_day_sonnet)
  if (Array.isArray(limits.model_scoped)) {
    for (const w of limits.model_scoped.slice(0, 6)) {
      if (
        typeof w?.display_name === 'string' &&
        /^(?:Claude )?(?:Opus|Sonnet|Haiku)(?: [0-9.]+)?$/i.test(w.display_name)
      )
        add(w.display_name, w)
    }
  }
  return windows
}

export const codexArgs = [
  'app-server',
  '--stdio',
  ...[
    'plugins',
    'hooks',
    'apps',
    'shell_tool',
    'shell_snapshot',
    'browser_use',
    'computer_use',
    'mcp_connection_sharing',
  ].flatMap((x) => ['--disable', x]),
  '--enable',
  'skip_host_skill_discovery',
  '-c',
  'approval_policy="on-request"',
  '-c',
  'mcp_servers={}',
  '-c',
  'project_doc_max_bytes=0',
  '-c',
  'web_search="disabled"',
]
export const claudeArgs = [
  '--print',
  '--safe-mode',
  '--restricted',
  '--tools',
  '',
  '--disable-slash-commands',
  '--strict-mcp-config',
  '--no-session-persistence',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
]

// Use the experimental SDK control message only with a CLI supporting skip_behaviors.
// Older versions may scan local conversations while collecting the usage report.
function supportsUsage(path: string, cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<boolean>((resolve) => {
    execFile(
      path,
      ['--version'],
      { cwd, env, timeout: 1200, killSignal: 'SIGKILL', maxBuffer: 8192 },
      (error, out) => {
        const match = /^(\d+)\.(\d+)\.(\d+)\b/.exec(out.trim())
        if (error || !match) return resolve(false)
        const [, major, minor, patch] = match.map(Number)
        resolve(major > 2 || (major === 2 && (minor > 1 || (minor === 1 && patch >= 312))))
      },
    )
  })
}

function readUsage(
  name: Provider,
  path: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  identityOnly?: AbortSignal,
): Promise<Info> {
  return new Promise((resolve) => {
    const codex = name === 'Codex'
    const child = spawn(path, codex ? codexArgs : claudeArgs, {
      cwd,
      env,
      detached: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    registerProcess(child)
    const info: Info = {}
    let done = false
    const timer = setTimeout(finish, 3400)
    const abort = () => finish()
    identityOnly?.addEventListener('abort', abort, { once: true })
    function finish(windows?: Window[]) {
      if (done) return
      done = true
      clearTimeout(timer)
      identityOnly?.removeEventListener('abort', abort)
      if (windows?.length) info.quota = windows
      terminateProcessGroup(child, 0)
      resolve(info)
    }
    const send = (packet: object) => child.stdin.write(JSON.stringify(packet) + '\n')
    let expected = 1
    function receive(row: any) {
      if (!codex) {
        if (row?.type !== 'control_response' || row.response?.request_id !== 'usage') return
        return finish(row.response.subtype === 'success' ? claudeWindows(row.response.response) : undefined)
      }
      if (row?.method || row?.id !== expected) return
      if (!row.result || row.error) return finish()
      if (expected === 1) {
        send({ method: 'initialized' })
        send({ id: ++expected, method: 'account/read', params: { refreshToken: false } })
      } else if (expected === 2) {
        const account = row.result.account
        if (account?.type !== 'chatgpt') return finish()
        const identity = accountEmail(account.email)
        if (identity) info.identity = identity
        if (identityOnly) return finish()
        send({ id: ++expected, method: 'account/rateLimits/read' })
      } else finish(codexWindows(row.result))
    }
    let pending = ''
    let bytes = 0
    child.on('error', () => finish())
    child.on('close', () => finish())
    child.stdin.on('error', () => finish())
    child.stdout.on('error', () => finish())
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      if (done) return
      bytes += Buffer.byteLength(text)
      if (bytes > 1024 * 1024) return finish()
      const lines = (pending + text).split('\n')
      pending = lines.pop()!
      for (const line of lines) {
        if (done) break
        if (!line.trim()) continue
        try {
          receive(JSON.parse(line))
        } catch {
          return finish()
        }
      }
    })
    // Only metadata requests. Never send a user message, start a thread or answer tool requests.
    if (codex)
      send({
        id: 1,
        method: 'initialize',
        params: { clientInfo: codexClientInfo },
      })
    else {
      send({
        type: 'control_request',
        request_id: 'usage',
        request: { subtype: 'get_usage', skip_behaviors: true },
      })
      child.stdin.end()
    }
  })
}

async function probe(
  name: Provider,
  path: string,
  source: NodeJS.ProcessEnv,
  identityOnly?: AbortSignal,
): Promise<Info> {
  identityOnly?.throwIfAborted()
  if (!isAbsolute(path) || !source.HOME || !isAbsolute(source.HOME)) return {}
  const env: NodeJS.ProcessEnv = { NO_COLOR: '1' }
  for (const key of [
    'PATH',
    'HOME',
    'TMPDIR',
    'LANG',
    'USER',
    'LOGNAME',
    'LC_ALL',
    name === 'Claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME',
  ]) {
    if (source[key]) env[key] = source[key]
  }
  if (name === 'Claude') {
    env.CLAUDE_CODE_DISABLE_FAST_MODE = '1'
    // The global nonessential-traffic flag also suppresses get_usage on
    // Claude Code 2.1.312. Opt out of diagnostics and update checks individually.
    env.DISABLE_TELEMETRY = '1'
    env.DISABLE_ERROR_REPORTING = '1'
    env.DISABLE_AUTOUPDATER = '1'
    env.CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY = '1'
  }
  const cwd = mkdtempSync(join(tmpdir(), 'sorolla-quota-'))
  try {
    if (name === 'Claude' && !(await supportsUsage(path, cwd, env))) return {}
    return await readUsage(name, path, cwd, env, identityOnly)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// Inactive accounts need just the local ChatGPT metadata, never a quota request.
export function codexIdentity(path: string, env: NodeJS.ProcessEnv, signal: AbortSignal) {
  return probe('Codex', path, env, signal)
}

const cache = new Map<string, { expires: number; promise: Promise<Info> }>()
export function quotaInfo(name: Provider, path: string, env: NodeJS.ProcessEnv): Promise<Info> {
  const key = JSON.stringify([name, path, env.HOME, env.CODEX_HOME, env.CLAUDE_CONFIG_DIR])
  const prior = cache.get(key)
  if (prior && prior.expires > Date.now()) return prior.promise
  if (cache.size >= 24) cache.delete(cache.keys().next().value!)
  const entry = { expires: Infinity, promise: probe(name, path, env).catch((): Info => ({})) }
  cache.set(key, entry)
  entry.promise.then((info) => {
    const now = Date.now()
    const resets = info.quota?.map((w) => w.resetAt || 0).filter((t) => t > now) ?? []
    entry.expires = Math.min(now + (info.quota ? 30000 : 6000), ...resets)
  })
  return entry.promise
}
