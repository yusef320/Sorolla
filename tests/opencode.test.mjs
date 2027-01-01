import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

test('OpenCode v1.18 CLI contract using only synthetic account and subprocess fixtures', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-test-opencode-'))
  const env = { ...process.env }
  t.after(() => {
    process.env = env
    rmSync(root, { recursive: true, force: true })
  })
  const data = join(root, 'account')
  const auth = join(data, 'opencode', 'auth.json')
  mkdirSync(join(data, 'opencode'), { recursive: true })
  // No synthetic credentials need to be parsed by the app or the fixture.
  writeFileSync(auth, 'unchanged')
  Object.assign(process.env, {
    HOME: root,
    XDG_DATA_HOME: data,
    OPENAI_API_KEY: 'private',
    ANTHROPIC_API_KEY: 'private',
    OPENCODE_CONFIG: 'private',
    OPENCODE_CONFIG_CONTENT: 'private',
    OPENCODE_AUTH_CONTENT: 'private',
    OPENCODE_SERVER_PASSWORD: 'private',
    OPENCODE_SERVER_URL: 'private',
    GITHUB_TOKEN: 'private',
    SOROLLA_UNRELATED: 'private',
    HTTPS_PROXY: 'private',
    NODE_OPTIONS: '--no-warnings',
  })
  const mod = join(root, 'adapter.mjs')
  await build({
    stdin: {
      contents: "export * from './desktop/opencode'; export * from './desktop/account-profiles'",
      resolveDir: process.cwd(),
    },
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile: mod,
  })
  const { opencodeStatus, askOpenCode, setProfileRoot, accountProfile, profileEnv } = await import(
    pathToFileURL(mod)
  )
  const cli = join(root, 'opencode')
  const log = join(root, 'calls')
  const mode = join(root, 'mode')
  const setMode = (m) => {
    writeFileSync(mode, m)
    writeFileSync(log, '')
  }
  const calls = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((s) => JSON.parse(s))
  writeFileSync(
    cli,
    `#!${process.execPath}
const fs = require('node:fs')
const args=process.argv.slice(2)
const mode=fs.readFileSync(${JSON.stringify(mode)},'utf8')
const data=process.env.XDG_DATA_HOME
const link=args[0]==='--version'?undefined:fs.readlinkSync(data+'/opencode/auth.json')
const prompt=fs.readFileSync(0,'utf8')
const log={args,link,prompt,env:process.env,cwd:process.cwd(),private:fs.statSync(process.env.HOME).mode&0o777}
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(log)+'\\n')
if(args[0]==='--version') console.log(mode==='unsupported'?'2.0.0':'1.18.0')
else if(args[0]==='auth') {
  console.log('┌  Credentials \\x1b[90m~/data/opencode/auth.json')
  if(mode!=='missing') {
    console.log('●  OpenAI \\x1b[90moauth')
    console.log('●  OpenRouter \\x1b[90mapi')
    console.log('●  Nonpublic Account api')
    console.log('●  Example AI api')
  }
  if(mode==='remote') console.log('●  https://untrusted.invalid wellknown')
} else if(args[0]==='models'){
  for(const name of ['openai/gpt-5.5','openrouter/company/model:trial','openai/gpt-5.5','openai/image-generator','openrouter/openrouter/auto','openai/invalid..id','opencode/fallback','custom/secret','example-ai/new-text-model']){
    const [providerID,...rest]=name.split('/')
    const metadata={providerID,id:rest.join('/'),capabilities:{input:{text:true},output:{text:true,image:name.includes('image')}}}
    console.log(name)
    console.log(JSON.stringify(metadata,null,2))
  }
} else if(args[0]==='run') {
  const trace='timestamp=2026-01-01T12:00:00Z level=INFO run=fixture message=stream providerID=openrouter modelID='
  console.error(trace+(mode==='reroute'?'different':'company/model:trial'))
  if(mode==='retry') console.error(trace+'company/model:trial')
  function emit(type,part){console.log(JSON.stringify({type,part,sessionID:'hidden',timestamp:0}))}
  emit('step_start',{type:'step-start'})
  emit('reasoning',{text:'Weighing two layouts'})
  if(mode==='malformed') console.log('hidden malformed output')
  else if(mode==='expired') console.log(JSON.stringify({type:'error',error:{name:'Unauthorized',body:'hidden'}}))
  else if(mode==='rate'){console.error('429 hidden');process.exitCode=1}
  else if(mode==='tool') emit('tool_use',{tool:'bash',input:'hidden'})
  else if(mode==='extra') emit('step_start',{type:'step-start'})
  else {
    emit('text',{text:'First '})
    if(mode==='cancel') setInterval(()=>{},1000)
    else if(mode!=='truncated'){
      emit('text',{text:'reply'})
      emit('step_finish',{type:'step-finish',reason:mode==='length'?'length':'stop',tokens:{input:120,output:12,hidden:'hidden'}})
    }
  }
} else process.exitCode=9
`,
    { mode: 0o700 },
  )
  const route = 'openrouter/company/model:trial'
  const prompt = 'Private design\n/command @file --provider other'
  const ask = (
    model = route,
    signal = new AbortController().signal,
    progress = () => {},
    activity = () => {},
  ) => askOpenCode(cli, model, prompt, signal, progress, activity)
  const clean = () => {
    for (const c of calls()) assert.equal(existsSync(c.env.HOME), false)
    assert.equal(readFileSync(auth, 'utf8'), 'unchanged')
  }
  await t.test('both catalogs and turns link only the selected account', async () => {
    setProfileRoot(join(root, 'profiles'))
    accountProfile('OpenCode', 'create', 'Team')
    const selected = join(profileEnv('OpenCode').XDG_DATA_HOME, 'opencode', 'auth.json')
    setMode('ok')
    assert.ok((await opencodeStatus(cli)).available)
    assert.equal(await ask(), 'First reply')
    assert.ok(
      calls()
        .filter((c) => c.link)
        .every((c) => c.link === selected && c.link !== auth),
    )
    accountProfile('OpenCode', 'select', '')
    clean()
  })
  await t.test(
    'rejects missing CLI, incompatible daemon semantics, remote config and no sign-in',
    async () => {
      assert.equal((await opencodeStatus()).available, false)
      assert.equal((await opencodeStatus(join(root, 'nonexistent'))).available, false)
      for (const scenario of ['unsupported', 'remote', 'missing']) {
        setMode(scenario)
        const status = await opencodeStatus(cli)
        assert.equal(status.available, false)
        assert.equal(status.canLogin, scenario === 'missing')
        assert.equal(calls().length, scenario === 'unsupported' ? 1 : 2)
        if (scenario === 'missing') assert.match(status.setup, /Connect beside OpenCode/)
        assert.doesNotMatch(JSON.stringify(status), /untrusted|Nonpublic/)
        clean()
      }
    },
  )
  await t.test(
    'lists signed-in text routes exclusively, filtering duplicates, dynamic routes and media generators',
    async () => {
      setMode('ok')
      const status = await opencodeStatus(cli)
      assert.equal(status.available, true)
      assert.deepEqual(status.models, ['openai/gpt-5.5', route, 'example-ai/new-text-model'])
      assert.match(status.setup, /charges/)
      assert.equal(status.identity, undefined)
      assert.match(status.status, /OAuth \/ API/)
      assert.deepEqual(
        calls().map((c) => c.args[0]),
        ['--version', 'auth', 'models'],
      )
      clean()
    },
  )
  await t.test(
    'fresh isolated single-route plain stdin request, JSON responses and safe usage metadata',
    async () => {
      setMode('ok')
      const progress = [],
        activity = []
      const answer = await ask(
        route,
        undefined,
        (text) => progress.push(text),
        (event) => activity.push(event),
      )
      assert.equal(answer, 'First reply')
      assert.deepEqual(progress, ['First ', 'First reply'])
      assert.equal(activity.find((e) => e.kind === 'usage')?.inputTokens, 120)
      assert.equal(activity.find((e) => e.kind === 'thought')?.label, 'Weighing two layouts')
      assert.equal(activity.find((e) => e.kind === 'model')?.label, route)
      assert.deepEqual(
        activity.filter((e) => e.kind === 'status').map((e) => e.label),
        ['Waiting for OpenCode', 'Processing request', 'Thinking'],
      )
      assert.doesNotMatch(JSON.stringify([activity, progress]), /hidden|private/i)
      const trace = calls()
      assert.deepEqual(
        trace.map((c) => c.args[0]),
        ['--version', 'auth', 'models', 'run'],
      )
      for (const c of trace) {
        assert.equal(c.private, 0o700)
        assert.doesNotMatch(JSON.stringify([c.args, c.env]), /Private design|"private"|--no-warnings/)
        assert.ok(c.cwd.endsWith('/work'))
        assert.notEqual(c.env.HOME, root)
        assert.equal(c.env.OPENCODE_DISABLE_PROJECT_CONFIG, 'true')
        assert.equal(c.env.OPENCODE_DISABLE_MODELS_FETCH, 'true')
        if (c.link) assert.equal(c.link, auth)
        if (c.args[0] !== '--version') assert.ok(c.args.includes('--pure'))
        if (c.args[0] !== 'run') assert.equal(c.prompt, '')
      }
      const turn = trace.at(-1)
      assert.equal(turn.prompt, prompt)
      assert.deepEqual(turn.args, [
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
        route,
      ])
      const cfg = JSON.parse(turn.env.OPENCODE_CONFIG_CONTENT)
      assert.deepEqual(cfg.enabled_providers, ['openrouter'])
      assert.ok(cfg.disabled_providers.includes('openai'))
      assert.equal(cfg.model, route)
      assert.equal(cfg.small_model, route)
      assert.equal(cfg.agent.sorolla.model, route)
      assert.deepEqual(cfg.permission, { '*': 'deny' })
      assert.deepEqual(cfg.agent.sorolla.tools, { '*': false })
      assert.equal(cfg.snapshot, false)
      assert.deepEqual(cfg.mcp, {})
      assert.deepEqual(cfg.plugin, [])
      clean()
    },
  )
  await t.test(
    'requires current exact model, rejects config injection, fallback and malformed routes',
    async () => {
      for (const value of [
        '',
        'gpt-5.5',
        'x/../y',
        '--foo/abc',
        'openai/gpt-5.5\n--share',
        'openai/unknown',
        'opencode/fallback',
        'openai/image-generator',
      ]) {
        setMode('ok')
        await assert.rejects(ask(value))
        assert.equal(
          calls().some((c) => c.args[0] === 'run'),
          false,
        )
        clean()
      }
    },
  )
  await t.test(
    'provider errors, tool attempts, repeated steps and incomplete responses never retry or expose diagnostics',
    async () => {
      for (const [scenario, pattern] of Object.entries({
        expired: /sign-in/,
        rate: /quota/,
        tool: /tool request/,
        malformed: /incomplete/,
        truncated: /incomplete/,
        length: /incomplete/,
        extra: /incomplete/,
        retry: /repeated/,
        reroute: /model change/,
      })) {
        setMode(scenario)
        await assert.rejects(
          ask(),
          (error) => pattern.test(error.message) && !error.message.includes('hidden'),
        )
        assert.equal(calls().filter((c) => c.args[0] === 'run').length, 1)
        clean()
      }
    },
  )
  await t.test('cancelling terminates a running CLI and leaves no session or retry', async () => {
    setMode('cancel')
    const controller = new AbortController()
    await assert.rejects(
      ask(route, controller.signal, () => controller.abort()),
      { name: 'AbortError' },
    )
    assert.equal(calls().filter((c) => c.args[0] === 'run').length, 1)
    clean()
    setMode('ok')
    await assert.rejects(ask(route, controller.signal), { name: 'AbortError' })
    assert.deepEqual(calls(), [])
  })
})
