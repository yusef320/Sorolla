import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { registerProcess } from './process'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import type { MCPClient, MCPConfig, MCPResult, MCPServer, MCPTool } from '../src/mcp-types'

export type AgentMCPServer =
  | { name: string; transport: 'http'; url: string; bearerToken?: string }
  | { name: string; transport: 'stdio'; command: string; args: string[]; env?: Record<string, string> }
type Data = Record<string, unknown>
type RecordOnDisk = { server: MCPServer; credential?: string }
type Message = { jsonrpc: '2.0'; id?: number; method: string; params: Data }
type Channel = {
  send(message: Message, version: string, extra?: Record<string, string>): Promise<unknown>
  close(): void
}
const modern = '2026-07-28'
const legacy = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const identity = { name: 'sorolla', version: '1.0.0' }
const maxBytes = 2 * 1024 * 1024
const badResponse = 'The server returned an invalid MCP response.'
const toolChanged = 'This tool has changed. Load the tools again and review its inputs.'
const object = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v)
class MCPError extends Error {}
function fail(message: string): never {
  throw new MCPError(message)
}
function boundedString(value: unknown, length: number): value is string {
  return (
    typeof value === 'string' &&
    value.length <= length &&
    !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)
  )
}
function endpoint(config: MCPServer) {
  return JSON.stringify([
    config.id,
    config.transport,
    config.url,
    config.command,
    config.args,
    config.envKey,
  ])
}
function validate(input: MCPConfig, id: string): MCPServer {
  if (!boundedString(input.name, 60) || !input.name.trim()) fail('Enter a connection name.')
  const server: MCPServer = { id, name: input.name.trim(), transport: input.transport, hasSecret: false }
  if (input.transport === 'http') {
    const hint =
      'Use an HTTPS endpoint without a password, query or fragment. HTTP is allowed on localhost.'
    if (!boundedString(input.url, 2048) || /[?#]/.test(input.url) || !URL.canParse(input.url)) fail(hint)
    const url = new URL(input.url)
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (
      url.username ||
      url.password ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
    )
      fail(hint)
    return { ...server, url: url.href }
  }
  if (input.approved !== true) fail('Confirm that you trust this local program before adding it.')
  if (input.transport !== 'stdio') fail('Choose an MCP connection type.')
  const { command, args = [], envKey = '' } = input
  if (
    !boundedString(command, 1024) ||
    (!isAbsolute(command) && command !== 'uvx' && command !== 'npx') ||
    /^(?:sh|zsh|bash|dash|csh|tcsh|fish|env|osascript|sudo|open)$/i.test(basename(command))
  )
    fail('Choose a local MCP executable by its full path, or use uvx or npx.')
  if (
    !Array.isArray(args) ||
    args.length > 40 ||
    !Array.from(args).every(
      (arg) => boundedString(arg, 1024) && !/^(?:-[ce]|--(?:eval|command|shell))(?:=|$)/.test(arg),
    )
  )
    fail('Use individual arguments without shell commands or inline scripts.')
  if (
    envKey !== '' &&
    (typeof envKey !== 'string' || !/^[A-Z][A-Z0-9_]{0,62}_(?:KEY|TOKEN|PASSWORD|SECRET)$/.test(envKey))
  )
    fail('Use an environment name ending in _KEY, _TOKEN, _SECRET or _PASSWORD.')
  return { ...server, command, args: [...args], envKey }
}

// JSON-RPC is strictly client-initiated. Never surface server exceptions or
// stderr, which can include request headers, paths and other private details.
function decode(raw: string): Data {
  try {
    const value: unknown = JSON.parse(raw)
    if (object(value) && value.jsonrpc === '2.0') return value
  } catch {}
  fail(badResponse)
}
function checkSize(size: number) {
  if (size > maxBytes) fail('The MCP response exceeds 2 MB. Try a smaller request.')
}
function checkClientRequest(value: Data) {
  if (value.id !== undefined && value.method !== undefined)
    fail('This tool needs an interactive MCP capability that Sorolla does not provide.')
}

// Stop reading an SSE stream as soon as the requested reply arrives. Waiting
// for the connection to close can hang on servers that send keepalives.
async function httpBody(response: Response, id: number) {
  if (!response.body) fail(badResponse)
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (type !== 'application/json' && type !== 'text/event-stream') {
    await response.body.cancel()
    fail('Expected an MCP endpoint that supports Streamable HTTP.')
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder()
  let size = 0,
    partial = '',
    fields: string[] = []
  try {
    while (true) {
      const { done, value } = await reader.read()
      size += value?.length ?? 0
      checkSize(size)
      partial += decoder.decode(value, { stream: !done })
      if (type === 'text/event-stream') {
        const lines = partial.split('\n')
        partial = lines.pop()!
        if (done) lines.push(partial, '')
        for (const raw of lines) {
          const line = raw.replace(/\r$/, '')
          if (line.startsWith('data:')) fields.push(line.slice(5).trimStart())
          if (!line && fields.length) {
            const data = fields.join('\n')
            fields = []
            if (!data.trim()) continue
            const message = decode(data)
            checkClientRequest(message)
            if (message.id === id) return message
          }
        }
      }
      if (done) break
    }
    return decode(partial)
  } finally {
    await reader.cancel().catch(() => {})
  }
}

function remote(url: string, secret: string, signal: AbortSignal): Channel {
  let session = '',
    negotiated = ''
  const auth: Record<string, string> = secret ? { Authorization: 'Bearer ' + secret } : {}
  return {
    async send(message, version, extra) {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...auth,
      }
      if (version) headers['MCP-Protocol-Version'] = version
      if (session) headers['Mcp-Session-Id'] = session
      if (version === modern) {
        headers['Mcp-Method'] = message.method
        if (message.method === 'tools/call') headers['Mcp-Name'] = String(message.params.name)
        Object.assign(headers, extra)
      }
      const res = await fetch(url, {
        method: 'POST',
        signal,
        headers,
        body: JSON.stringify(message),
        redirect: 'manual',
        credentials: 'omit',
      })
      if (!res.ok) {
        await res.body?.cancel()
        if ([401, 403].includes(res.status))
          fail(
            'Access denied. Check the bearer token and permissions. Browser sign-in is unavailable for custom MCP servers.',
          )
        if (res.status >= 300 && res.status < 400)
          fail('This server redirects. Enter its final MCP endpoint.')
        if (message.method === 'server/discover' && [400, 404, 405, 422].includes(res.status))
          return undefined
        fail('MCP request failed (HTTP ' + res.status + '). Check the endpoint and permissions.')
      }
      if (message.id === undefined) {
        await res.body?.cancel()
        return
      }
      const body = await httpBody(res, message.id)
      if (message.method === 'initialize' && body.id === message.id && object(body.result)) {
        session = res.headers.get('Mcp-Session-Id') || ''
        if (session && !/^[!-~]{1,512}$/.test(session)) {
          session = ''
          fail(badResponse)
        }
        if (typeof body.result.protocolVersion === 'string' && legacy.includes(body.result.protocolVersion))
          negotiated = body.result.protocolVersion
      }
      return body
    },
    close() {
      if (session && negotiated)
        void fetch(url, {
          method: 'DELETE',
          redirect: 'manual',
          credentials: 'omit',
          signal: AbortSignal.timeout(2000),
          headers: { ...auth, 'Mcp-Session-Id': session, 'MCP-Protocol-Version': negotiated },
        })
          .then((r) => r.body?.cancel())
          .catch(() => {})
    },
  }
}

function local(server: MCPServer, secret: string, dir: string, signal: AbortSignal): Channel {
  const command = server.command!
  const dirs = ['/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local/bin'), '/usr/bin', '/bin']
  const binary = isAbsolute(command) ? command : dirs.map((d) => join(d, command)).find(existsSync)
  if (!binary)
    fail(
      command === 'uvx'
        ? 'Install uv from astral.sh/uv to use this connection.'
        : 'Install Node.js to use npx.',
    )
  const files = join(dir, 'Files'),
    home = join(dir, 'Home')
  for (const path of [files, home]) mkdirSync(path, { recursive: true, mode: 0o700 })
  // Give each opted-in local process its own working directory and home.
  // This limits ambient configuration. Native executables still have the
  // user's OS permissions and must be trusted before they are launched.
  const env: NodeJS.ProcessEnv = {
    PATH: [dirname(binary), ...dirs].join(':'),
    HOME: home,
    LANG: 'en_US.UTF-8',
    NO_COLOR: '1',
  }
  if (server.envKey && secret) env[server.envKey] = secret
  const args = server.args!
  const child = spawn(binary, args, {
    cwd: files,
    env,
    detached: true,
    shell: false,
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  registerProcess(child)
  let bytes = 0,
    buffer = '',
    closed = false
  let pending: { id: number; resolve: (value: Data) => void; reject: (reason: Error) => void } | undefined
  const terminate = (
    error = new MCPError('Could not start the MCP server. Check the executable, arguments and key.'),
  ) => {
    closed = true
    pending?.reject(error)
    pending = undefined
  }
  const abort = () => terminate(new MCPError('The local tool took too long to respond.'))
  signal.addEventListener('abort', abort, { once: true })
  child.once('error', () => terminate())
  child.once('close', () => terminate())
  child.stdin.on('error', () => terminate())
  child.stdout.on('error', () => terminate())
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (text: string) => {
    if (closed) return
    try {
      bytes += Buffer.byteLength(text)
      checkSize(bytes)
      const lines = (buffer + text).split('\n')
      buffer = lines.pop()!
      for (const line of lines) {
        if (!line.trim()) continue
        const msg = decode(line)
        checkClientRequest(msg)
        if (pending && msg.id === pending.id) {
          pending.resolve(msg)
          pending = undefined
        }
      }
    } catch (e) {
      terminate(e instanceof MCPError ? e : new MCPError(badResponse))
    }
  })
  return {
    async send(message) {
      signal.throwIfAborted()
      if (closed) fail('The MCP server closed unexpectedly. Check the command and key.')
      const line = JSON.stringify(message) + '\n'
      if (message.id === undefined) {
        child.stdin.write(line)
        return
      }
      return new Promise<Data>((resolve, reject) => {
        pending = { id: message.id!, resolve, reject }
        child.stdin.write(line)
      })
    },
    close() {
      signal.removeEventListener('abort', abort)
      closed = true
      child.stdin.end()
      const pid = child.pid
      if (!pid) return
      const stop = (s: NodeJS.Signals) => {
        try {
          if (child.exitCode === null && child.signalCode === null) process.kill(-pid, s)
        } catch {}
      }
      // Allow a clean stdin EOF shutdown first, then reap any uvx children.
      setTimeout(() => stop('SIGTERM'), 250).unref()
      setTimeout(() => stop('SIGKILL'), 1500).unref()
    },
  }
}

// A modern request carries client metadata per call. Older servers require
// initialize, then initialized and a negotiated protocol version.
// https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
async function openProtocol(channel: Channel, knownLegacy: boolean) {
  let seq = 0,
    version = modern
  const send = async (method: string, params: Data = {}, extra?: Record<string, string>) => {
    const id = ++seq
    if (version === modern)
      params._meta = {
        'io.modelcontextprotocol/protocolVersion': modern,
        'io.modelcontextprotocol/clientInfo': identity,
        'io.modelcontextprotocol/clientCapabilities': {},
      }
    const response = await channel.send({ jsonrpc: '2.0', id, method, params }, version, extra)
    if (response === undefined && method === 'server/discover') return
    if (!object(response) || response.id !== id || response.jsonrpc !== '2.0') fail(badResponse)
    checkClientRequest(response)
    if (object(response.error)) {
      if (method === 'server/discover') return
      if (response.error.code === -32602) fail('Check this tool’s input fields.')
      fail('The MCP server rejected this request. Check the connection and permissions.')
    }
    if (!object(response.result)) fail(badResponse)
    return response.result
  }
  // The compatibility probe is read-only. Never replay a tools/call request.
  // The pinned ElevenLabs server uses Python MCP 1.x and expects initialize
  // first. Avoid sending a pre-initialization method to that specific server.
  const info = knownLegacy ? undefined : await send('server/discover')
  if (!info) {
    version = ''
    const result = await send('initialize', {
      protocolVersion: legacy[0],
      clientInfo: identity,
      capabilities: {},
    })
    if (!result || typeof result.protocolVersion !== 'string' || !legacy.includes(result.protocolVersion))
      fail('This MCP protocol version is unsupported.')
    version = result.protocolVersion
    await channel.send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }, version)
  }
  return {
    modern: version === modern,
    async request(method: string, params: Data, extra?: Record<string, string>) {
      const response = await send(method, params, extra)
      if (!response) fail(badResponse)
      return response
    },
  }
}

function headerValues(schema: Data, args: Data) {
  // Permit only nested object properties with primitive values. An MCP
  // annotation can only create an Mcp-Param-* header, never an auth header.
  const result: Record<string, string> = {}
  const seen = new Set<string>()
  const walk = (schema: unknown, value: unknown, level: number) => {
    if (!object(schema)) return
    if (level > 12) fail('This tool schema is too deeply nested.')
    if ('x-mcp-header' in schema) {
      const name = schema['x-mcp-header']
      if (
        !level ||
        typeof name !== 'string' ||
        !/^[a-zA-Z0-9._-]{1,80}$/.test(name) ||
        seen.has(name.toLowerCase()) ||
        typeof schema.type !== 'string' ||
        !['integer', 'string', 'boolean'].includes(schema.type)
      )
        fail('Unsupported MCP header.')
      seen.add(name.toLowerCase())
      if (value !== undefined) {
        if (
          (schema.type === 'integer' ? !Number.isSafeInteger(value) : typeof value !== schema.type) ||
          String(value).length > 1024
        )
          fail('Check this tool’s header input.')
        const v = String(value)
        result['Mcp-Param-' + name] =
          /^[!-~]([ -~]*[!-~])?$/.test(v) && !v.startsWith('=?base64?')
            ? v
            : '=?base64?' + Buffer.from(v).toString('base64') + '?='
      }
    }
    if (object(schema.properties))
      for (const [key, child] of Object.entries(schema.properties))
        walk(child, object(value) && Object.hasOwn(value, key) ? value[key] : undefined, level + 1)
  }
  walk(schema, args, 0)
  // Annotations within arrays, unions or references are not static property
  // paths and cannot be mirrored accurately in HTTP headers.
  if ((JSON.stringify(schema).match(/"x-mcp-header":/g)?.length || 0) !== seen.size)
    fail('Unsupported MCP header path.')
  return result
}
function redact(text: string, secret: string) {
  return secret ? text.replaceAll(secret, '[private]') : text
}
async function catalog(session: Awaited<ReturnType<typeof openProtocol>>, secret: string, http: boolean) {
  const found = new Map<string, MCPTool>()
  let cursor,
    bytes = 0
  for (let page = 0; page < 12; page++) {
    const response = await session.request('tools/list', cursor ? { cursor } : {})
    const raw = JSON.stringify(response.tools)
    if (typeof raw !== 'string') fail(badResponse)
    bytes += Buffer.byteLength(raw)
    checkSize(bytes)
    const tools: unknown = JSON.parse(raw, (key, v) => {
      if (['__proto__', 'constructor', 'prototype'].includes(key) || (secret && key.includes(secret)))
        return
      if (typeof v === 'string') return redact(v, secret)
      return v
    })
    if (!Array.isArray(tools)) fail(badResponse)
    for (const entry of tools) {
      if (
        !object(entry) ||
        typeof entry.name !== 'string' ||
        !/^[a-zA-Z0-9_.-]{1,128}$/.test(entry.name) ||
        !object(entry.inputSchema) ||
        entry.inputSchema.type !== 'object'
      )
        continue
      if (found.has(entry.name)) fail('The MCP server listed duplicate tool names.')
      if (http && session.modern) {
        try {
          headerValues(entry.inputSchema, {})
        } catch {
          continue
        }
      }
      found.set(entry.name, {
        name: entry.name,
        description: typeof entry.description === 'string' ? entry.description.slice(0, 2000) : '',
        inputSchema: entry.inputSchema,
      })
      if (found.size > 512) fail('This server offers more than 512 tools. Choose a smaller toolset.')
    }
    if (!response.nextCursor) return found
    if (!boundedString(response.nextCursor, 2048)) fail(badResponse)
    cursor = response.nextCursor
  }
  fail('This MCP server returned too many tool pages.')
}
function result(response: Data, secret: string): MCPResult {
  const parts: string[] = []
  if (Array.isArray(response.content))
    for (const block of response.content) {
      if (!object(block)) continue
      if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
      else parts.push('[Only text and structured data can be displayed.]')
    }
  if (!parts.length && response.structuredContent !== undefined)
    parts.push(JSON.stringify(response.structuredContent))
  const isError = response.isError === true
  const text = redact(
    parts.join('\n') || (isError ? 'The tool did not complete.' : 'The tool returned no text.'),
    secret,
  )
  return { isError, text: text.length <= 65536 ? text : text.slice(0, 65536) + '\n[Result shortened]' }
}

export function createMCP(
  root: string,
  encrypt: (text: string) => Buffer,
  decrypt: (data: Buffer) => string,
): MCPClient & { agentServers(): AgentMCPServer[] } {
  const path = join(root, 'servers.json')
  const listing = new Map<string, Map<string, MCPTool>>()
  const busy = new Set<string>()
  function read(): RecordOnDisk[] {
    if (!existsSync(path)) return []
    try {
      const entries: RecordOnDisk[] = JSON.parse(readFileSync(path, 'utf8'))
      if (Array.isArray(entries))
        return entries
          .filter((entry) => (entry?.server?.transport as string) !== 'elevenlabs')
          .map(({ server, credential }) => {
            if (!/^[a-f0-9-]{36}$/.test(server.id)) fail('Invalid connection ID.')
            const clean = validate({ ...server, approved: true }, server.id)
            return { server: { ...clean, hasSecret: !!credential }, credential }
          })
    } catch {}
    fail('Could not read the saved MCP connections. Check the local settings file.')
  }
  function write(entries: RecordOnDisk[], id: string) {
    const temp = path + '.' + randomUUID() + '.tmp'
    try {
      mkdirSync(root, { recursive: true, mode: 0o700 })
      writeFileSync(temp, JSON.stringify(entries), { mode: 0o600, flush: true })
      renameSync(temp, path)
    } catch {
      try {
        rmSync(temp, { force: true })
      } catch {}
      fail('Could not save your MCP settings on this Mac.')
    }
    listing.delete(id)
  }
  function checkBusy(id: string) {
    if (busy.has(id)) fail('Wait for this connection to finish its current request.')
  }
  function unlock({ server, credential }: RecordOnDisk) {
    if (!credential) return ''
    try {
      const data = JSON.parse(decrypt(Buffer.from(credential, 'base64')))
      if (data.endpoint === endpoint(server) && typeof data.key === 'string') return data.key as string
    } catch {}
    fail('Unlock Keychain or save the connection key again.')
  }
  async function connect<T>(
    id: string,
    call: boolean,
    fn: (session: Awaited<ReturnType<typeof openProtocol>>, secret: string, http: boolean) => Promise<T>,
  ) {
    const entry = read().find(({ server }) => server.id === id)
    if (!entry) fail('Choose a saved connection.')
    checkBusy(id)
    const { server } = entry,
      secret = unlock(entry),
      http = server.transport === 'http'
    const signal = AbortSignal.timeout(call ? 90000 : http ? 15000 : 45000)
    let channel: Channel | undefined
    busy.add(id)
    try {
      channel = http ? remote(server.url!, secret, signal) : local(server, secret, join(root, id), signal)
      const session = await openProtocol(channel, false)
      return await fn(session, secret, http)
    } catch (e) {
      if (signal.aborted) fail('This MCP request timed out. Check the server before retrying.')
      if (e instanceof MCPError) throw e
      fail(
        http
          ? 'Could not reach this MCP server. Check its address and certificate.'
          : 'Could not start this local server. Check its settings.',
      )
    } finally {
      channel?.close()
      busy.delete(id)
    }
  }

  return {
    async list() {
      return read().map(({ server }) => server)
    },
    async save(input) {
      if (!object(input)) fail('Enter MCP connection details.')
      const entries = read()
      const current = entries.find(({ server }) => server.id === input.id)
      if (input.id && !current) fail('This connection has been removed.')
      if (!current && entries.length >= 50) fail('Remove another connection before adding a new one.')
      const id = current?.server.id || randomUUID()
      checkBusy(id)
      const server = validate(input, id)
      if (
        entries.some(
          (entry) =>
            entry.server.id !== id && entry.server.name.toLowerCase() === server.name.toLowerCase(),
        )
      )
        fail('Choose a different connection name.')
      let credential: string | undefined
      if (input.secret === undefined && current?.credential) {
        if (endpoint(server) !== endpoint(current.server))
          fail('The destination has changed. Enter the key again or clear it.')
        credential = current.credential
      } else if (input.secret !== undefined && input.secret !== '') {
        if (typeof input.secret !== 'string' || !/^[!-~]{1,8192}$/.test(input.secret))
          fail('Use a token without whitespace.')
        if (server.transport === 'stdio' && !server.envKey) fail('Enter a variable name for this key.')
        try {
          credential = encrypt(JSON.stringify({ endpoint: endpoint(server), key: input.secret })).toString(
            'base64',
          )
        } catch {
          fail('Unlock Keychain to save a key.')
        }
      }
      server.hasSecret = !!credential
      const next = { server, credential }
      write(current ? entries.map((e) => (e === current ? next : e)) : [...entries, next], id)
      return server
    },
    agentServers() {
      const list: AgentMCPServer[] = []
      let entries: RecordOnDisk[] = []
      try {
        entries = read()
      } catch {
        return list
      }
      for (const entry of entries) {
        let secret = ''
        try {
          secret = unlock(entry)
        } catch {
          continue
        }
        const { server } = entry
        if (server.transport === 'http' && server.url) {
          list.push({
            name: server.name,
            transport: 'http',
            url: server.url,
            ...(secret && { bearerToken: secret }),
          })
        } else if (server.transport === 'stdio' && server.command) {
          const env = server.envKey && secret ? { [server.envKey]: secret } : undefined
          list.push({
            name: server.name,
            transport: 'stdio',
            command: server.command,
            args: [...(server.args ?? [])],
            ...(env && { env }),
          })
        }
      }
      return list
    },
    async remove(id) {
      checkBusy(id)
      const entries = read()
      write(
        entries.filter((e) => e.server.id !== id),
        id,
      )
      if (/^[a-f0-9-]{36}$/.test(id)) {
        try {
          rmSync(join(root, id), { recursive: true, force: true })
        } catch {}
      }
    },
    async tools(id) {
      return connect(id, false, async (session, secret, http) => {
        listing.delete(id)
        const tools = await catalog(session, secret, http)
        listing.set(id, tools)
        return Array.from(tools.values())
      })
    },
    async call(id, name, args) {
      const reviewed = listing.get(id)?.get(name)
      if (!reviewed) fail('Load the tools and choose one to run.')
      if (!object(args)) fail('Enter the tool inputs as an object.')
      try {
        const data = JSON.stringify(args, (key, value) => {
          if (['__proto__', 'constructor', 'prototype'].includes(key)) fail('Unsupported input property.')
          return value
        })
        if (Buffer.byteLength(data) > 65536) fail('Reduce the input size.')
        args = JSON.parse(data)
      } catch {
        fail('Use valid JSON tool inputs under 64 KB.')
      }
      return connect(id, true, async (session, secret, http) => {
        const current = (await catalog(session, secret, http)).get(name)
        const canonical = (value: unknown): unknown => {
          if (Array.isArray(value)) return value.map(canonical)
          if (value && typeof value === 'object') {
            return Object.fromEntries(
              Object.keys(value as Record<string, unknown>)
                .sort()
                .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
            )
          }
          return value
        }
        if (!current || JSON.stringify(canonical(current)) !== JSON.stringify(canonical(reviewed)))
          fail(toolChanged)
        const extra = http && session.modern ? headerValues(current.inputSchema, args) : undefined
        const response = await session.request('tools/call', { name, arguments: args }, extra)
        return result(response, secret)
      })
    },
  }
}
