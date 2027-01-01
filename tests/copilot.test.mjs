import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const code = await build({
  stdin: {
    contents:
      "export * from './desktop/copilot'; export * from './desktop/account-profiles'; export { connect } from './desktop/login'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { copilotStatus, copilotIdentity, askCopilot, setProfileRoot, accountProfile, profileEnv, connect } =
  await import(
    'data:text/javascript;base64,' + Buffer.from(code.outputFiles[0].contents).toString('base64')
  )

const input = 'A café sign with a 🌅.\n@/private/synthetic.txt\n!echo text only'
const model = 'gpt-example'
const provider = { id: 'provider-from-github', kind: 'copilot', label: 'Copilot' }
const catalog = [
  { id: model, provider },
  { id: 'claude-example', provider },
  { id: 'example:next', provider },
  { id: model, provider },
  { id: 'disabled', provider, policy: { state: 'disabled' } },
  { id: 'auto', provider },
  { id: 'unattributed' },
  { id: 'other', provider: { kind: 'loki' } },
  { id: 'my-key/model', provider },
  { id: '<html>', provider },
  { id: 'ghp_fixture', provider },
  { id: 'utility', utility: true, provider },
  { id: 'custom', customModel: {}, provider },
]

// Every child executable here is synthetic. Read and write the SDK's real
// byte-length-prefixed JSON-RPC envelopes, including fragmented UTF-8 data.
const server = String.raw`
const fs=require('node:fs')
const log=value=>fs.appendFileSync(file,JSON.stringify(value)+'\n')
if(mode==='sign-in' && process.argv[2]==='login'){
  log({args:process.argv.slice(2),loginHome:process.env.COPILOT_HOME,token:process.env.GH_TOKEN})
  fs.writeFileSync(file+'.connected',process.env.COPILOT_HOME)
  process.exit()
}
log({cwd:process.cwd(),files:fs.readdirSync('.'),env:process.env,args:process.argv.slice(2),
 registry:JSON.parse(fs.readFileSync(process.env.COPILOT_PROVIDERS_CONFIG,'utf8'))})
const packet=message=>{
 const json=JSON.stringify({jsonrpc:'2.0',...message})
 return Buffer.from('Content-Length: '+Buffer.byteLength(json)+'\r\n\r\n'+json)
}
let input=Buffer.alloc(0)
process.stdin.on('data',chunk=>{
 input=Buffer.concat([input,chunk])
 while(input.length){
  const pos=input.indexOf('\r\n\r\n')
  if(pos<0)return
  const length=Number(input.toString('ascii',0,pos).slice('Content-Length: '.length))
  const end=pos+4+length
  if(end>input.length)return
  const request=JSON.parse(input.toString('utf8',pos+4,end))
  input=input.subarray(end)
  handle(request)
 }
})
function handle(r){
 log(r)
 const {id,method,params}=r
 const respond=result=>process.stdout.write(packet({id,result}))
 const event=(type,data={},sessionId=params.sessionId)=>packet({method:'session.event',params:{sessionId,event:{type,data}}})
 switch(method){
  case 'connect':
   if(mode==='overflow')return process.stdout.write('Content-Length: 9700000\r\n\r\n')
   if(mode==='broken')return process.stdout.write('Content-Length: 6\r\n\r\nPRIVATE')
   if(mode==='quit'){console.error('PRIVATE_failure');process.exit(1)}
   return respond({protocolVersion:mode==='old'?3:4})
  case 'auth.getStatus':return respond({isAuthenticated:mode==='sign-in'?fs.existsSync(file+'.connected')&&fs.readFileSync(file+'.connected','utf8')===process.env.COPILOT_HOME:mode!=='logged-out',authType:mode.startsWith('auth-')?mode.slice(5):'user',login:mode==='private'?'PRIVATE_VALUE':'demo-user',statusMessage:'PRIVATE_status'})
  case 'models.list':return respond({models:mode==='none'?[]:catalog})
  case 'session.create':
   if(mode==='permission')return process.stdout.write(packet({id:42,method:'permission.request',params:{reason:'PRIVATE_request'}}))
   return respond({sessionId:mode==='wrong-id'?'wrong':params.sessionId})
  case 'session.model.getCurrent':return respond({modelId:mode==='wrong-model'?'claude-example':'gpt-example',providerId:mode==='wrong-source'?'unknown':'provider-from-github'})
  case 'session.tools.initializeAndValidate':return respond({})
  case 'session.tools.getCurrentMetadata':return respond({tools:mode==='tool'?[{name:'read'}]:mode==='missing'?null:[]})
  case 'session.send':
   respond({messageId:'synthetic'})
   if(mode==='steer' && !params.mode)return
   if(mode==='quota')return process.stdout.write(event('session.error',{message:'PRIVATE_error credit limit'}))
   if(mode==='tool-event')return process.stdout.write(event('tool.execution_start',{arguments:'PRIVATE_tool'}))
   if(mode==='interrupted')return process.stdout.write(Buffer.concat([event('assistant.message_delta',{deltaContent:'start'}), event('session.idle',{aborted:true})]))
   const delta=event('assistant.message_delta',{deltaContent:'🌅 start'})
   const at=delta.indexOf('🌅')+1
   process.stdout.write(delta.subarray(0,at))
   setImmediate(()=>{
    process.stdout.write(delta.subarray(at))
    if(mode==='wait')return
    process.stdout.write(Buffer.concat([
      event('assistant.message_delta',{deltaContent:'PRIVATE_other'},'unrelated'),
      event('assistant.reasoning_delta',{deltaContent:'Weighing two layouts'}),
      event('assistant.usage',{inputTokens:'-1',outputTokens:-2}),
      event('assistant.usage',{inputTokens:123,outputTokens:20,model:'PRIVATE_usage'}),
      event('assistant.message',{content:'🌅 finished',reasoningText:'PRIVATE_reasoning'}),
      event('session.idle')
    ]))
   })
   break
  default:throw Error('Unexpected method')
 }
}
`

function binary(t, mode = 'ok') {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-copilot-'))
  const file = join(dir, 'calls.jsonl')
  const path = join(dir, 'copilot')
  writeFileSync(
    path,
    '#!' +
      process.execPath +
      '\nconst {mode,file,catalog}=' +
      JSON.stringify({ mode, file, catalog }) +
      '\n' +
      server,
    { mode: 0o700 },
  )
  const entries = () =>
    existsSync(file)
      ? readFileSync(file, 'utf8')
          .trim()
          .split('\n')
          .map((s) => JSON.parse(s))
      : []
  t.after(() => {
    try {
      for (const run of entries().filter((row) => row.cwd))
        assert.ok(!existsSync(run.env.TMPDIR), 'temporary session cleanup')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  return { path, entries, requests: () => entries().filter((row) => row.method) }
}
const ask = (path, chosen = model) =>
  askCopilot(path, chosen, input, new AbortController().signal, () => {})

test('Copilot account and model inspection cannot start a session, and successful probes are cached', async (t) => {
  assert.equal((await copilotStatus()).available, false)
  const { path, requests } = binary(t)
  const info = await copilotStatus(path)
  assert.equal(info.available, true)
  assert.equal(info.identity, '@demo-user')
  assert.deepEqual(info.models, [model, 'claude-example', 'example:next'])
  assert.match(info.setup, /credits/)
  assert.deepEqual(await copilotStatus(path), info)
  assert.deepEqual(
    requests().map((r) => r.method),
    ['connect', 'auth.getStatus', 'models.list'],
  )
  assert.equal((await copilotStatus(binary(t, 'private').path)).identity, undefined)
  const inactive = binary(t)
  assert.deepEqual(await copilotIdentity(inactive.path, AbortSignal.timeout(2000)), {
    available: true,
    identity: '@demo-user',
  })
  assert.deepEqual(
    inactive.requests().map((r) => r.method),
    ['connect', 'auth.getStatus'],
  )
})

test('incompatible runtimes, signed-out users and other credentials are never treated as a Copilot account', async (t) => {
  for (const mode of [
    'old',
    'quit',
    'broken',
    'overflow',
    'logged-out',
    'auth-gh-cli',
    'auth-env',
    'auth-api-key',
    'auth-token',
    'none',
  ]) {
    const { path, requests } = binary(t, mode)
    const info = await copilotStatus(path)
    assert.equal(info.available, false, mode)
    assert.doesNotMatch(JSON.stringify(info), /PRIVATE/)
    if (mode === 'logged-out') assert.ok(info.canLogin)
    await assert.rejects(ask(path), (error) => !error.message.includes('PRIVATE'))
    assert.ok(requests().every((r) => !r.method.startsWith('session.')))
  }
})

test('Copilot scopes status cache and fresh turns to the selected home', async (t) => {
  const { path, entries } = binary(t)
  setProfileRoot(join(path, '..', 'profiles'))
  await copilotStatus(path)
  accountProfile('Copilot', 'create', 'Second')
  const selected = profileEnv('Copilot')
  await copilotStatus(path)
  await ask(path)
  accountProfile('Copilot', 'select', '')
  await copilotStatus(path)
  const homes = entries()
    .filter((row) => row.env)
    .map((row) => row.env.COPILOT_HOME)
  assert.deepEqual(homes, [undefined, selected.COPILOT_HOME, selected.COPILOT_HOME, undefined])
})

test('Copilot browser login verifies the same named home without a Terminal handoff', async (t) => {
  const { path, entries } = binary(t, 'sign-in')
  const before = { ...process.env }
  t.after(() => {
    process.env = before
  })
  process.env.SOROLLA_COPILOT = path
  process.env.GH_TOKEN = 'ignored'
  setProfileRoot(join(path, '..', 'profiles'))
  accountProfile('Copilot', 'create', 'Work')
  const home = profileEnv('Copilot').COPILOT_HOME
  assert.equal(await connect('Copilot'), 'connected')
  assert.deepEqual(
    entries().filter((row) => row.loginHome),
    [{ args: ['login', '--web-flow'], loginHome: home }],
  )
  accountProfile('Copilot', 'select', '')
  assert.equal((await copilotStatus(path)).available, false)
})

test('one isolated text turn passes no inherited secrets, plugins or tools and emits only scoped answer and usage', async (t) => {
  const previous = { ...process.env }
  t.after(() => {
    process.env = previous
  })
  for (const key of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'COPILOT_GITHUB_TOKEN',
    'COPILOT_PROVIDER_API_KEY',
    'COPILOT_PROVIDER_API_KEY_COMMAND',
    'COPILOT_PROVIDERS_CONFIG',
    'COPILOT_HOME',
    'COPILOT_ALLOW_ALL',
    'COPILOT_MODEL',
    'COPILOT_SKILLS_DIRS',
    'GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS',
    'NODE_OPTIONS',
    'BASH_ENV',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
  ]) {
    process.env[key] = 'PRIVATE_value'
  }
  const { path, entries, requests } = binary(t)
  const progress = [],
    activity = []
  const result = await askCopilot(
    path,
    model,
    input,
    new AbortController().signal,
    (v) => progress.push(v),
    (v) => activity.push(v),
  )
  assert.equal(result, '🌅 finished')
  assert.ok(activity.some((e) => e.kind === 'status' && e.label === 'Thinking'))
  assert.deepEqual(
    activity.filter((e) => e.kind === 'thought'),
    [{ kind: 'thought', label: 'Weighing two layouts' }],
  )
  assert.deepEqual(progress, ['🌅 start', result])
  assert.deepEqual(
    activity.filter((v) => v.kind === 'usage'),
    [{ kind: 'usage', label: 'Copilot usage', inputTokens: 123, outputTokens: 20 }],
  )
  assert.doesNotMatch(JSON.stringify([activity, progress]), /PRIVATE/)
  const first = entries()[0]
  assert.deepEqual(first.files, [])
  assert.doesNotMatch(JSON.stringify(first), /PRIVATE|synthetic\.txt/)
  assert.deepEqual(first.registry, { providers: [], models: [] })
  for (const flag of [
    '--headless',
    '--stdio',
    '--no-auto-update',
    '--sync-session=off',
    '--disable-client-telemetry',
    '--disable-builtin-mcps',
    '--disable-mcp-server=computer-use',
    '--no-custom-instructions',
  ])
    assert.ok(first.args.includes(flag))
  const calls = requests()
  assert.deepEqual(
    calls.map((r) => r.method),
    [
      'connect',
      'auth.getStatus',
      'models.list',
      'session.create',
      'session.model.getCurrent',
      'session.tools.initializeAndValidate',
      'session.tools.getCurrentMetadata',
      'session.send',
    ],
  )
  const { params: config } = calls[3]
  assert.ok(config.workingDirectory.startsWith(first.env.TMPDIR))
  assert.ok(config.configDirectory.startsWith(first.env.TMPDIR))
  assert.equal(config.model, model)
  assert.equal(config.enableConfigDiscovery, false)
  assert.deepEqual(config.tools, {
    availableTools: [],
    excludedTools: ['builtin:*', 'custom:*', 'mcp:*'],
    definitions: [],
  })
  assert.deepEqual(config.mcp.servers, {})
  assert.ok(config.mcp.disabledServers.includes('computer-use'))
  assert.equal(config.hooks.enableHostHooks, false)
  assert.equal(config.hooks.enableRepositoryHooks, false)
  assert.equal(config.extensions.enabled, false)
  assert.deepEqual(config.plugins.directories, [])
  assert.equal(config.skills.enabled, false)
  assert.equal(config.state.memory.enabled, false)
  assert.equal(config.state.enableCrossSessionStore, false)
  assert.equal(config.git.enableHostGitOperations, false)
  assert.equal(config.filesystem.trustWorkingDirectory, false)
  assert.deepEqual(calls.at(-1).params, { sessionId: config.sessionId, prompt: input, attachments: [] })
  assert.doesNotMatch(JSON.stringify(calls.slice(0, -1)), /synthetic\.txt/)
})

test('no design text goes to an unverified model, tool-enabled runtime, or unexpected session', async (t) => {
  for (const mode of ['wrong-model', 'wrong-source', 'wrong-id', 'permission', 'tool', 'missing']) {
    const { path, requests } = binary(t, mode)
    await assert.rejects(ask(path), (error) => !error.message.includes('PRIVATE'))
    assert.ok(requests().every((r) => r.method !== 'session.send'))
  }
  const { path, requests } = binary(t)
  for (const name of ['', 'not-listed', 'custom', 'byok/other', 'auto', 'disabled'])
    await assert.rejects(ask(path, name))
  assert.ok(!requests().some((r) => r.method === 'session.create'))
})

test('tool events, interrupted partial answers and quota diagnostics fail without leaking data or retrying', async (t) => {
  for (const [mode, pattern] of [
    ['quota', /credits/],
    ['tool-event', /tools/],
    ['interrupted', /finish/],
  ]) {
    const { path, requests } = binary(t, mode)
    await assert.rejects(
      ask(path),
      (error) => pattern.test(error.message) && !error.message.includes('PRIVATE'),
    )
    assert.equal(requests().filter((r) => r.method === 'session.send').length, 1)
  }
})

test(
  'abort terminates the runtime during streaming and cleans its working directory',
  { timeout: 5000 },
  async (t) => {
    const { path, entries } = binary(t, 'wait')
    const controller = new AbortController()
    const seen = []
    await assert.rejects(
      askCopilot(path, model, input, controller.signal, (text) => {
        seen.push(text)
        controller.abort()
      }),
      { name: 'AbortError' },
    )
    assert.deepEqual(seen, ['🌅 start'])
    assert.ok(!existsSync(entries()[0].env.TMPDIR))
  },
)

test('live input steers the active Copilot session and expires on idle', async (t) => {
  const { path, requests } = binary(t, 'steer')
  let pending, active
  const answer = await askCopilot(
    path,
    model,
    input,
    AbortSignal.timeout(6000),
    () => {},
    undefined,
    (send) => {
      if (send) {
        active = send
        pending = send('Use a cooler palette')
      }
    },
  )
  assert.equal(await pending, true)
  assert.equal(answer, '🌅 finished')
  assert.equal(await active('late'), false)
  const sends = requests().filter((req) => req.method === 'session.send')
  assert.equal(sends.length, 2)
  assert.equal(sends[0].params.sessionId, sends[1].params.sessionId)
  assert.equal(sends[1].params.mode, 'immediate')
})
