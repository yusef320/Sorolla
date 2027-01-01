import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { TurnOptions } from '../src/provider-options'
import { codexClientInfo } from './codex-client'
import { registerProcess, terminateProcessGroup, trackTempDir, untrackTempDir } from './process'

type Request = {
  binary: string
  env: NodeJS.ProcessEnv
  prompt: string
  model: string
  options: TurnOptions
  images: { mimeType: string; data: string }[]
  nativeAgents: boolean
  signal: AbortSignal
  event: (data: any) => void
}

const disabled = [
  'shell_tool',
  'shell_snapshot',
  'view_image',
  'image_generation',
  'plugins',
  'apps',
  'hooks',
  'browser_use',
  'computer_use',
  'mcp_connection_sharing',
]

export const codexRestrictions = [
  ...disabled.flatMap((name) => ['--disable', name]),
  '--enable',
  'skip_host_skill_discovery',
  '-c',
  'web_search="disabled"',
  '-c',
  'approval_policy="never"',
  '-c',
  'model_reasoning_summary="auto"',
]

// app-server lacks exec's --ignore-user-config and --ignore-rules. Give it an
// empty home outside the working directory. Only Codex accesses its sign-in.
// Keychain-only profiles stay on exec, where the original home is available.
export async function streamCodex(request: Request) {
  const { env, signal } = request
  signal.throwIfAborted()
  const profile = env.CODEX_HOME || join(env.HOME!, '.codex')
  const auth = join(profile, 'auth.json')
  if (!isAbsolute(profile) || !existsSync(auth)) return
  const root = mkdtempSync(join(tmpdir(), 'sorolla-turn-'))
  trackTempDir(root)
  try {
    const cwd = join(root, 'work')
    const home = join(root, 'profile')
    mkdirSync(cwd, { mode: 0o700 })
    mkdirSync(home, { mode: 0o700 })
    symlinkSync(auth, join(home, 'auth.json'))
    return await session(request, cwd, home)
  } finally {
    untrackTempDir(root)
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}

// Undefined is a safe fallback to exec ONLY before we have sent the prompt.
// A broken stream after turn/start must never submit the same design twice.
function session(
  { binary, env, model, options, images, nativeAgents, signal, prompt, event }: Request,
  cwd: string,
  home: string,
) {
  const args = [
    'app-server',
    '--stdio',
    ...codexRestrictions,
    '-c',
    'mcp_servers={}',
    '-c',
    'project_doc_max_bytes=0',
    ...(nativeAgents ? [] : ['--disable', 'multi_agent', '--disable', 'multi_agent_v2']),
  ]
  return new Promise<{ code: number; err: string; out: string } | undefined>((resolve, reject) => {
    const child = spawn(binary, args, {
      cwd,
      env: { ...env, CODEX_HOME: home },
      detached: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    registerProcess(child)
    let done = false,
      submitted = false,
      thread = '',
      turn = '',
      pending = '',
      bytes = 0
    const startup = setTimeout(() => finish('Codex did not start.'), 10_000)
    const abort = () => finish('Stopped')
    function finish(error = '', success = false) {
      if (done) return
      done = true
      clearTimeout(startup)
      signal.removeEventListener('abort', abort)
      terminateProcessGroup(child, 0)
      if (signal.aborted) reject(signal.reason)
      else if (!submitted) resolve(undefined)
      else resolve({ code: success ? 0 : 1, out: '', err: error })
    }
    function send(method: string, params = {}, id?: number) {
      child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
    }
    const message = (err: any) =>
      (err?.codexErrorInfo === 'usageLimitExceeded' ? 'usage limit ' : '') +
      (typeof err?.message === 'string' ? err.message.slice(0, 2000) : 'Codex request failed.')
    const notify = notifications(event)
    let expected = 1
    function receive({ id, method, result, error, params }: any) {
      if (method && id != null) {
        // No interactive approvals, requests for credentials, or dynamic tools.
        child.stdin.write(
          JSON.stringify({ id, error: { code: -32601, message: 'Unsupported request' } }) + '\n',
        )
        return
      }
      if (!method) {
        if (id !== expected) return
        if (error || !result) return finish(message(error))
        if (id === 1) {
          send('initialized')
          send('account/read', { refreshToken: false }, ++expected)
        } else if (id === 2) {
          if (result.account?.type !== 'chatgpt') return finish('ChatGPT sign-in required.')
          send(
            'thread/start',
            {
              ephemeral: true,
              cwd,
              model: model || undefined,
              modelProvider: 'openai',
              approvalPolicy: 'never',
              sandbox: 'read-only',
              serviceTier: options.fast ? 'fast' : undefined,
            },
            ++expected,
          )
        } else if (id === 3) {
          if (
            typeof result.thread?.id !== 'string' ||
            !result.thread.id ||
            result.thread.ephemeral !== true ||
            result.modelProvider !== 'openai' ||
            result.approvalPolicy !== 'never' ||
            result.sandbox?.type !== 'readOnly' ||
            result.sandbox.networkAccess !== false ||
            (model && model !== result.model)
          )
            return finish()
          thread = result.thread.id
          clearTimeout(startup)
          submitted = true
          send(
            'turn/start',
            {
              threadId: thread,
              effort: options.effort || undefined,
              summary: 'auto',
              input: [
                { type: 'text', text: prompt },
                ...images.map(({ mimeType, data }) => ({
                  type: 'image',
                  url: 'data:' + mimeType + ';base64,' + data,
                })),
              ],
            },
            ++expected,
          )
          event({ type: 'thread.started', model: result.model })
        } else if (id === 4) {
          expected++
          turn = result.turn?.id || turn
        }
        return
      }
      if (!submitted || params?.threadId !== thread) return
      const turnId = params.turnId ?? params.turn?.id
      if (turn && turnId && turnId !== turn) return
      if (method === 'turn/started') {
        turn = params.turn.id
        event({ type: 'turn.started' })
      } else if (method === 'turn/completed') {
        if (params.turn.status !== 'completed') return finish(message(params.turn.error))
        finish('', true)
      } else if (method === 'error') {
        if (!params.willRetry) finish(message(params.error))
      } else notify(method, params)
    }
    const closed = () => finish('Codex connection closed before the response finished.')
    signal.addEventListener('abort', abort, { once: true })
    child.on('error', closed)
    child.on('close', closed)
    child.stdin.on('error', closed)
    child.stdout.on('error', closed)
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      if (done) return
      bytes += Buffer.byteLength(text)
      if (bytes > 64_000_000) return finish('Provider output too large.')
      const rows = (pending + text).split('\n')
      pending = rows.pop()!
      if (pending.length > 12_000_000) return closed()
      for (const row of rows) {
        if (done) break
        if (!row.trim()) continue
        try {
          receive(JSON.parse(row))
        } catch {
          return closed()
        }
      }
    })
    send('initialize', { clientInfo: codexClientInfo }, expected)
  })
}

// Translate only public, root-turn events into the same cumulative snapshots
// as exec. Never forward raw reasoning, user echoes or tool arguments.
function notifications(event: Request['event']) {
  let current: { id: string; phase?: string; text: string } | undefined
  let reasoning = '',
    summary = '',
    index = 0
  const snake = (name: string) => name.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())
  return (method: string, p: any) => {
    if (method === 'thread/tokenUsage/updated') {
      const total = p.tokenUsage?.total
      if (total)
        event({
          type: 'turn.completed',
          usage: {
            input_tokens: total.inputTokens,
            output_tokens: total.outputTokens,
            cached_input_tokens: total.cachedInputTokens,
          },
        })
    } else if (method === 'turn/plan/updated' && Array.isArray(p.plan)) {
      event({
        type: 'item.updated',
        item: {
          type: 'todo_list',
          items: p.plan.map((step: any) => ({ completed: step.status === 'completed' })),
        },
      })
    } else if (
      method === 'item/agentMessage/delta' &&
      current &&
      p.itemId === current.id &&
      typeof p.delta === 'string'
    ) {
      current.text += p.delta
      if (current.phase !== 'commentary')
        event({ type: 'item.updated', item: { type: 'agent_message', ...current } })
    } else if (method === 'item/reasoning/summaryTextDelta' && typeof p.delta === 'string') {
      if (p.itemId !== reasoning) {
        reasoning = p.itemId
        summary = ''
      }
      if (summary && index !== p.summaryIndex) summary += '\n\n'
      index = p.summaryIndex
      summary = (summary + p.delta).slice(-12000)
      event({ type: 'item.updated', item: { type: 'reasoning', id: reasoning, text: summary } })
    } else if (method === 'item/started' || method === 'item/completed') {
      const item = p.item
      const type = method === 'item/started' ? 'item.started' : 'item.completed'
      const id = item.id
      if (item.type === 'agentMessage') {
        if (type === 'item.started') {
          current = { id, phase: item.phase, text: '' }
        } else {
          const phase = item.phase ?? (id === current?.id ? current?.phase : undefined)
          current = undefined
          event({ type, item: { type: 'agent_message', id, phase, text: item.text } })
        }
      } else if (item.type === 'reasoning') {
        const text = Array.isArray(item.summary) ? item.summary.join('\n\n') : ''
        event({ type, item: { type: 'reasoning', id, text } })
      } else if (
        [
          'commandExecution',
          'fileChange',
          'mcpToolCall',
          'webSearch',
          'imageGeneration',
          'imageView',
        ].includes(item.type)
      ) {
        event({
          type,
          item: {
            type: item.type === 'imageView' ? 'view_image' : snake(item.type),
            id,
            status: item.status,
            exit_code: item.exitCode,
          },
        })
      } else if (item.type === 'collabAgentToolCall' || item.type === 'collabToolCall') {
        const states = Object.fromEntries(
          Object.entries<any>(item.agentsStates ?? {}).map(([key, value]) => [
            key,
            { status: snake(value.status), message: value.message },
          ]),
        )
        event({
          type,
          item: {
            type: 'collab_tool_call',
            id,
            tool: snake(item.tool),
            status: item.status,
            receiver_thread_ids: item.receiverThreadIds,
            sender_thread_id: item.senderThreadId,
            agents_states: states,
            prompt: item.prompt,
          },
        })
      }
    }
  }
}
