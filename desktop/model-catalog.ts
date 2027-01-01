import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  prepareVibeCleanup,
  trackTempDir,
  untrackTempDir,
  registerProcess,
  terminateProcessGroup,
} from './process'
import { claudeArgs, codexArgs } from './quota'
import { codexClientInfo } from './codex-client'
import { validModel } from '../src/provider-options'
import { finishVibeSession } from './vibe-auth'

type Source = 'Claude' | 'Codex' | 'Vibe'

// Ask the installed client for its picker, never a completion. Only model IDs
// survive this boundary. In particular, never forward raw diagnostics or MCP data.
export async function modelCatalog(
  name: Source,
  binary: string,
  environment: NodeJS.ProcessEnv | ((cwd: string) => NodeJS.ProcessEnv),
  signal = AbortSignal.timeout(6000),
) {
  signal.throwIfAborted()
  const cwd = mkdtempSync(join(tmpdir(), name === 'Vibe' ? 'sorolla-vibe-' : 'sorolla-turn-'))
  trackTempDir(cwd)
  try {
    const env = typeof environment === 'function' ? environment(cwd) : environment
    const args = name === 'Claude' ? claudeArgs : name === 'Codex' ? codexArgs : []
    return await new Promise<string[]>((resolve) => {
      const child = spawn(binary, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'ignore'] })
      registerProcess(child)
      const ids = new Set<string>()
      const add = (value: unknown) => {
        if (typeof value === 'string' && validModel(name, value)) ids.add(value)
      }
      let preferred = '',
        done = false
      function finish() {
        if (done) return
        done = true
        signal.removeEventListener('abort', finish)
        terminateProcessGroup(child, 0)
        if (preferred) ids.delete(preferred)
        resolve(preferred ? [preferred, ...ids] : [...ids])
      }
      signal.addEventListener('abort', finish, { once: true })
      child.once('error', finish)
      child.once('close', finish)
      child.stdin.on('error', finish)
      child.stdout.on('error', finish)
      const send = (request: object) => child.stdin.write(JSON.stringify(request) + '\n')
      let id = 1
      const cursors = new Set<string>()
      function receive(row: any) {
        if (name === 'Claude') {
          if (row?.type !== 'control_response' || row.response?.request_id !== 'catalog') return
          const models = row.response.response?.models
          if (row.response.subtype === 'success' && Array.isArray(models))
            for (const item of models) {
              if (item?.value !== 'default') add(item?.value)
              add(item?.resolvedModel)
            }
          return finish()
        }
        if (row?.method || row?.id !== id) return
        const data = row.result
        if (!data || row.error) return finish()
        if (name === 'Vibe') {
          if (id === 1) {
            send({ jsonrpc: '2.0', id: ++id, method: 'session/new', params: { cwd, mcpServers: [] } })
            return
          }
          const picker = data.configOptions?.find(
            (option: any) => option?.id === 'model' || option?.category === 'model',
          )
          add(picker?.currentValue ?? data.models?.currentModelId)
          for (const item of picker?.options ?? []) {
            if (item?.options) for (const entry of item.options) add(entry?.value)
            else add(item?.value)
          }
          for (const item of data.models?.availableModels ?? []) add(item?.modelId)
          return finish()
        }
        if (id === 1) send({ method: 'initialized' })
        else {
          if (!Array.isArray(data.data)) return finish()
          for (const item of data.data) {
            const value = item?.model || item?.id
            if (item?.isDefault && typeof value === 'string' && validModel('Codex', value))
              preferred = value
            add(value)
          }
          if (typeof data.nextCursor !== 'string' || !data.nextCursor || cursors.has(data.nextCursor))
            return finish()
          cursors.add(data.nextCursor)
        }
        send({ method: 'model/list', id: ++id, params: { cursor: data.nextCursor, includeHidden: true } })
      }
      let pending = '',
        size = 0
      child.stdout.setEncoding('utf8').on('data', (text: string) => {
        if (done) return
        size += text.length
        if (size > 4_000_000) return finish()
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
      if (name === 'Claude') {
        send({ type: 'control_request', request_id: 'catalog', request: { subtype: 'initialize' } })
        child.stdin.end()
      } else if (name === 'Vibe')
        send({
          jsonrpc: '2.0',
          id,
          method: 'initialize',
          params: { protocolVersion: 1, clientCapabilities: {} },
        })
      else
        send({
          id,
          method: 'initialize',
          params: { clientInfo: codexClientInfo },
        })
    })
  } finally {
    if (name === 'Vibe') {
      finishVibeSession(cwd)
      prepareVibeCleanup(cwd)
    }
    untrackTempDir(cwd)
    rmSync(cwd, { recursive: true, force: true })
  }
}
