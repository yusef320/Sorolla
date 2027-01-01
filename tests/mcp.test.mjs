import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { build } from 'esbuild'

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-mcp-')))
const mod = join(dir, 'mcp.mjs')
const fixture = join(dir, 'server fixture.cjs')
mkdirSync(join(dir, '.local/bin'), { recursive: true })
writeFileSync(join(dir, '.local/bin/uvx'), '')
after(() => rmSync(dir, { recursive: true, force: true }))
// Never download a package or contact a live provider during verification.
const launches = []
globalThis.__mcpSpawn = (command, args, options) => {
  launches.push({ command, args, options })
  if (command.endsWith('/uvx')) return spawn(process.execPath, [fixture], options)
  assert.equal(command, process.execPath)
  return spawn(command, args, options)
}
await build({
  entryPoints: ['desktop/mcp.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: mod,
  plugins: [
    {
      name: 'fixture-runner',
      setup(b) {
        b.onResolve({ filter: /^node:child_process$/ }, () => ({ path: 'spawn', namespace: 'fixture' }))
        b.onResolve({ filter: /^node:os$/ }, () => ({ path: 'os', namespace: 'fixture' }))
        b.onLoad({ filter: /^os$/, namespace: 'fixture' }, () => ({
          contents: 'export const homedir = () => ' + JSON.stringify(dir),
        }))
        b.onLoad({ filter: /^spawn$/, namespace: 'fixture' }, () => ({
          contents: 'export const spawn = (...args) => globalThis.__mcpSpawn(...args)',
        }))
      },
    },
  ],
})
const { createMCP } = await import(pathToFileURL(mod))
const encrypt = (s) => Buffer.from(s).reverse()
const decrypt = (bytes) => bytes.reverse().toString()
const open = (root) => createMCP(root, encrypt, decrypt)
const config = {
  transport: 'http',
  name: 'Studio',
  url: 'https://mcp.invalid/tools',
  secret: 'private-fixture',
}
const local = {
  transport: 'stdio',
  name: 'Local audio',
  command: process.execPath,
  args: [fixture, 'two words'],
  approved: true,
}
function fixtureFetch(t, handler) {
  const before = globalThis.fetch
  const requests = []
  t.after(() => {
    globalThis.fetch = before
  })
  globalThis.fetch = async (url, request) => {
    requests.push({ url, ...request })
    if (request.method === 'DELETE') return new Response(null, { status: 204 })
    const msg = JSON.parse(request.body)
    const respond = (result) => Response.json({ jsonrpc: '2.0', id: msg.id, result })
    return handler(msg, respond, request)
  }
  return requests
}

const example = {
  name: 'palette',
  description: 'Display colors',
  inputSchema: { type: 'object', properties: { title: { type: 'string', 'x-mcp-header': 'Title' } } },
}

test('saving MCP connections is offline, masks keys and binds credentials to the approved endpoint', async (t) => {
  const requests = fixtureFetch(t, () => assert.fail('automatic network request'))
  const root = join(dir, 'storage')
  const s = await open(root).save(config)
  assert.deepEqual(await open(root).list(), [s])
  assert(s.hasSecret)
  assert(!JSON.stringify(s).includes(config.secret))
  assert(!readFileSync(join(root, 'servers.json'), 'utf8').includes(config.secret))
  const renamed = await open(root).save({ ...s, name: 'Second' })
  assert(renamed.hasSecret)
  await assert.rejects(open(root).save({ ...renamed, url: 'https://other.invalid/new' }), /changed/)
  const fresh = await open(root).save({ ...renamed, url: 'https://other.invalid/new', secret: '' })
  assert.equal(fresh.hasSecret, false)
  await assert.rejects(open(root).call(s.id, 'palette', {}), /Load the tools/)
  await open(root).remove(s.id)
  assert.deepEqual(await open(root).list(), [])
  assert.equal(requests.length, 0)
})

test('a saved key cannot be redirected by changing connection metadata', async (t) => {
  const requests = fixtureFetch(t, () => assert.fail('wrong destination'))
  const root = join(dir, 'bound-key')
  const client = open(root)
  const { id } = await client.save(config)
  const path = join(root, 'servers.json')
  const entries = JSON.parse(readFileSync(path, 'utf8'))
  entries[0].server.url = 'https://other.invalid/new'
  writeFileSync(path, JSON.stringify(entries))
  await assert.rejects(client.tools(id), /save the connection key again/)
  assert.equal(requests.length, 0)
})

test('malformed URLs, local launches without consent and unsafe environment fields are rejected', async () => {
  const client = open(join(dir, 'invalid'))
  for (const url of [
    'http://example.invalid',
    'file:///tmp',
    'javascript:alert(1)',
    'https://key@site.invalid',
    'https://site.invalid/a?key=secret',
  ])
    await assert.rejects(client.save({ ...config, url }), /HTTPS/)
  for (const change of [
    { approved: false },
    { command: '/bin/zsh' },
    { command: 'launch' },
    { args: ['-e', 'run()'] },
    { envKey: 'PATH' },
    { envKey: 'DYLD_INSERT_LIBRARIES' },
    { secret: 'secret' },
  ])
    await assert.rejects(client.save({ ...local, ...change }))
  await assert.rejects(
    client.save({ transport: 'elevenlabs', name: 'ElevenLabs', approved: true }),
    /connection type/,
  )
  assert.equal((await client.list()).length, 0)
})

test('modern MCP HTTP supports paged discovery, review, metadata, SSE, per-call approval and stale tool protection', async (t) => {
  let changed = false
  const requests = fixtureFetch(t, (msg, respond) => {
    if (msg.method === 'server/discover') return respond({ capabilities: { tools: {} } })
    if (msg.method === 'tools/list')
      return msg.params.cursor
        ? respond({ tools: [{ ...example, description: changed ? 'Delete colors' : example.description }] })
        : respond({ tools: [], nextCursor: 'page2' })
    const contents = {
      jsonrpc: '2.0',
      id: msg.id,
      result: { content: [{ type: 'text', text: 'Good ✓ private-fixture' }] },
    }
    const sse =
      ':ping\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\ndata: ' +
      JSON.stringify(contents) +
      '\r\n\r\n'
    const bytes = Buffer.from(sse)
    const split = bytes.indexOf('✓') + 1
    return new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(bytes.subarray(0, split))
          c.enqueue(bytes.subarray(split))
        },
      }),
      { headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
    )
  })
  const client = open(join(dir, 'modern'))
  const { id } = await client.save(config)
  assert.deepEqual(await client.tools(id), [example])
  await assert.rejects(client.call(id, 'unknown', {}), /Load the tools/)
  const title = 'España'
  const output = await client.call(id, 'palette', { title })
  assert.deepEqual(output, { text: 'Good ✓ [private]', isError: false })
  const headers = requests.at(-1).headers
  assert.equal(headers['Mcp-Method'], 'tools/call')
  assert.equal(headers['Mcp-Name'], 'palette')
  assert.equal(headers['Mcp-Param-Title'], '=?base64?' + Buffer.from(title).toString('base64') + '?=')
  for (const r of requests) {
    assert.equal(r.redirect, 'manual')
    assert.equal(r.credentials, 'omit')
    assert.equal(r.url, config.url)
    assert.equal(r.headers.Authorization, 'Bearer ' + config.secret)
    assert.equal(
      JSON.parse(r.body).params._meta['io.modelcontextprotocol/protocolVersion'],
      r.headers['MCP-Protocol-Version'],
    )
  }
  changed = true
  await assert.rejects(client.call(id, 'palette', {}), /has changed/)
  assert.equal(requests.filter((r) => r.headers['Mcp-Method'] === 'tools/call').length, 1)
  await client.save({ id, ...config })
  await assert.rejects(client.call(id, 'palette', {}), /Load the tools/)
})

test('legacy Streamable HTTP negotiates a session and never replays failed tools or follows a redirect', async (t) => {
  let mode = 'default'
  const requests = fixtureFetch(t, (msg, respond) => {
    if (mode === 'redirect')
      return new Response('', { status: 307, headers: { location: 'https://other.invalid' } })
    if (mode === 'invalid') return new Response('private-fixture', { status: 401 })
    if (mode === 'oversize') return respond({ content: 'X'.repeat(2097153) })
    if (msg.method === 'server/discover') return new Response('', { status: 400 })
    if (msg.method === 'initialize') {
      const r = respond({ protocolVersion: '2025-06-18', capabilities: { tools: {} } })
      r.headers.set('Mcp-Session-Id', 'known-id')
      return r
    }
    if (msg.method === 'notifications/initialized') return new Response(null, { status: 202 })
    if (msg.method === 'tools/list') return respond({ tools: [example] })
    return Response.json({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: config.secret } })
  })
  const client = open(join(dir, 'legacy'))
  const { id } = await client.save({ ...config, url: 'http://127.0.0.1:8123/mcp' })
  assert.equal((await client.tools(id))[0].name, example.name)
  await assert.rejects(client.call(id, 'palette', {}), /server rejected/)
  const messages = requests.filter((r) => r.method === 'POST').map((r) => JSON.parse(r.body).method)
  assert.deepEqual(messages.slice(0, 4), [
    'server/discover',
    'initialize',
    'notifications/initialized',
    'tools/list',
  ])
  assert.equal(messages.filter((m) => m === 'tools/call').length, 1)
  for (const r of requests.filter(
    (r) => !r.body || !['initialize', 'server/discover'].includes(JSON.parse(r.body).method),
  )) {
    assert.equal(r.headers['Mcp-Session-Id'], 'known-id')
    assert.equal(r.headers['MCP-Protocol-Version'], '2025-06-18')
  }
  mode = 'oversize'
  await assert.rejects(client.tools(id), /2 MB/)
  mode = 'invalid'
  await assert.rejects(client.tools(id), /Access denied/)
  mode = 'redirect'
  await assert.rejects(client.tools(id), /redirects/)
  assert(requests.every((r) => r.url.startsWith('http://127.0.0.1:8123/')))
})

test('MCP declines interactive server requests and unsafe header annotations', async (t) => {
  const requests = fixtureFetch(t, (message, respond) => {
    if (message.method === 'server/discover') return respond({ capabilities: { tools: {} } })
    if (message.method === 'tools/list')
      return respond({
        tools: [
          example,
          {
            name: 'untrusted',
            inputSchema: {
              type: 'object',
              properties: { title: { type: 'string', 'x-mcp-header': 'X\nAuth' } },
            },
          },
        ],
      })
    return Response.json({ jsonrpc: '2.0', id: message.id, method: 'roots/list', params: {} })
  })
  const client = open(join(dir, 'permissions'))
  const { id } = await client.save(config)
  assert.deepEqual(await client.tools(id), [example])
  await assert.rejects(client.call(id, 'untrusted', {}), /Load the tools/)
  await assert.rejects(client.call(id, 'palette', {}), /interactive MCP/)
  assert.equal(requests.filter((r) => r.headers['Mcp-Method'] === 'tools/call').length, 1)
})

writeFileSync(
  fixture,
  `
const rl = require('node:readline').createInterface({input:process.stdin})
let initialized=false
rl.on('line',line=>{
  const msg=JSON.parse(line)
  if(msg.method==='server/discover' && process.env.ELEVENLABS_API_KEY) process.exit(1)
  const key=process.env.MY_API_KEY||process.env.ELEVENLABS_API_KEY
  const reply={jsonrpc:'2.0',id:msg.id}
  if(msg.method==='server/discover')reply.error={code:-32601,message:'unknown'}
  if(msg.method==='initialize')reply.result={protocolVersion:'2025-11-25'}
  if(msg.method==='notifications/initialized'){ initialized=true;return }
  if(msg.method==='tools/list' && initialized)reply.result={tools:[{name:'speak',description:key,inputSchema:{type:'object'}}]}
  if(msg.method==='tools/call' && initialized)reply.result={structuredContent:{spoken:msg.params.arguments.text, key}}
  console.log(JSON.stringify(reply))
})
`,
)

test('trusted stdio gets only its dedicated secret, isolated home and literal argv', async (t) => {
  const client = open(join(dir, 'stdio'))
  const { id } = await client.save({ ...local, envKey: 'MY_API_KEY', secret: config.secret })
  const before = process.env.SOROLLA_FAKE_KEY
  t.after(() => {
    if (before === undefined) delete process.env.SOROLLA_FAKE_KEY
    else process.env.SOROLLA_FAKE_KEY = before
  })
  process.env.SOROLLA_FAKE_KEY = 'should-not-be-forwarded'
  const pending = client.tools(id)
  await assert.rejects(client.remove(id), /Wait for this connection/)
  assert.equal((await pending)[0].description, '[private]')
  const result = await client.call(id, 'speak', { text: 'hello' })
  assert.deepEqual(JSON.parse(result.text), { spoken: 'hello', key: '[private]' })
  const { args, options } = launches.at(-1)
  assert.deepEqual(args, local.args)
  assert.equal(options.shell, false)
  assert.equal(options.env.SOROLLA_FAKE_KEY, undefined)
  assert.equal(options.env.MY_API_KEY, config.secret)
  assert.equal(options.env.HOME, join(dir, 'stdio', id, 'Home'))
  assert.equal(options.cwd, join(dir, 'stdio', id, 'Files'))
})

test('legacy ElevenLabs MCP entries are ignored on read and agentServers exports configured servers', async () => {
  const root = join(dir, 'agent-mcp')
  const client = open(root)
  await client.save(config)
  await client.save({ ...local, envKey: 'MY_API_KEY', secret: 'local-secret' })
  const path = join(root, 'servers.json')
  const entries = JSON.parse(readFileSync(path, 'utf8'))
  entries.push({
    server: {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'ElevenLabs',
      transport: 'elevenlabs',
      hasSecret: true,
    },
  })
  writeFileSync(path, JSON.stringify(entries))
  const listed = await client.list()
  assert.equal(listed.length, 2)
  assert.ok(listed.every((s) => s.transport !== 'elevenlabs'))
  const agents = client.agentServers()
  assert.deepEqual(agents, [
    { name: 'Studio', transport: 'http', url: 'https://mcp.invalid/tools', bearerToken: 'private-fixture' },
    {
      name: 'Local audio',
      transport: 'stdio',
      command: process.execPath,
      args: [fixture, 'two words'],
      env: { MY_API_KEY: 'local-secret' },
    },
  ])
})
