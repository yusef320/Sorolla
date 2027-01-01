import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Implementation } from './implementation'
import type { AgentMCPServer } from './mcp'
import { trackTempDir, untrackTempDir } from './process'

function slugifyMcp(name: string, used: Set<string>) {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'mcp'
  let candidate = base
  let n = 2
  while (used.has(candidate)) candidate = base + '_' + n++
  used.add(candidate)
  return candidate
}

export async function prepareMcp(
  agent: Implementation['agent'],
  configured: AgentMCPServer[],
  cwd: string,
  chats?: AgentMCPServer,
): Promise<{ args: string[]; extraEnv: Record<string, string>; cleanup: () => Promise<void> }> {
  // Only the app-created server may receive the unattended Claude permission.
  // Put it first so a configured server with the same name gets a distinct slug.
  const servers = chats ? [chats, ...configured] : configured
  if (!servers.length) return { args: [], extraEnv: {}, cleanup: async () => {} }
  const used = new Set<string>()
  const extraEnv: Record<string, string> = {}
  const resolved = servers.map((server) => {
    const slug = slugifyMcp(server.name, used)
    if (server.transport === 'stdio' && slug === 'elevenlabs') {
      return {
        ...server,
        slug,
        env: { ...server.env, ELEVENLABS_MCP_OUTPUT_DIR: cwd },
      }
    }
    return { ...server, slug }
  })
  if (agent === 'Codex') {
    const args: string[] = []
    for (const server of resolved) {
      const prefix = 'mcp_servers.' + server.slug + '.'
      if (server.transport === 'http') {
        args.push('-c', prefix + 'url=' + JSON.stringify(server.url))
        if (server.bearerToken) {
          const envName = 'SOROLLA_MCP_TOKEN_' + server.slug.toUpperCase()
          extraEnv[envName] = server.bearerToken
          args.push('-c', prefix + 'bearer_token_env_var=' + JSON.stringify(envName))
        }
      } else {
        args.push('-c', prefix + 'command=' + JSON.stringify(server.command))
        args.push('-c', prefix + 'args=' + JSON.stringify(server.args))
        if (server.env && Object.keys(server.env).length) {
          const keys = Object.keys(server.env)
          for (const [k, v] of Object.entries(server.env)) extraEnv[k] = v
          args.push('-c', prefix + 'env_vars=' + JSON.stringify(keys))
        }
      }
    }
    return { args, extraEnv, cleanup: async () => {} }
  }
  const mcpServers: Record<string, Record<string, unknown>> = {}
  for (const server of resolved) {
    if (server.transport === 'http') {
      mcpServers[server.slug] = {
        type: 'http',
        url: server.url,
        ...(server.bearerToken && { headers: { Authorization: 'Bearer ' + server.bearerToken } }),
      }
    } else {
      mcpServers[server.slug] = {
        command: server.command,
        args: server.args,
        ...(server.env && Object.keys(server.env).length && { env: server.env }),
      }
    }
  }
  if (agent === 'Claude') {
    const dir = await mkdtemp(join(tmpdir(), 'sorolla-mcp-'))
    trackTempDir(dir)
    const file = join(dir, 'mcp.json')
    const cleanup = async () => {
      await rm(dir, { recursive: true, force: true })
      untrackTempDir(dir)
    }
    try {
      await writeFile(file, JSON.stringify({ mcpServers }), { mode: 0o600, flag: 'wx' })
    } catch (error) {
      await cleanup()
      throw error
    }
    return {
      args: [
        ...(chats ? ['--allowedTools', 'mcp__' + resolved[0].slug + '__search_chats'] : []),
        '--mcp-config',
        file,
      ],
      extraEnv,
      cleanup,
    }
  }
  return {
    args: ['--settings', JSON.stringify({ mcpServers })],
    extraEnv,
    cleanup: async () => {},
  }
}
