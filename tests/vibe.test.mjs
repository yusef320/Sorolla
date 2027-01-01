import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

test('Mistral Vibe uses a private, single-turn CLI and accepts only committed text', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-'))
  const env = { ...process.env }
  t.after(() => {
    process.env = env
    rmSync(dir, { recursive: true, force: true })
  })
  const cli = join(dir, 'vibe')
  process.env.HOME = dir
  process.env.SOROLLA_VIBE = cli
  process.env.MISTRAL_API_KEY = 'inherited'
  process.env.VIBE_APP_SERVER_CMD = 'inherited'
  const bundle = join(dir, 'test.mjs')
  await build({
    stdin: {
      contents:
        "export * from './desktop/providers';export * from './src/subagents';export * from './desktop/account-profiles'",
      resolveDir: process.cwd(),
    },
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile: bundle,
  })
  const { ask, vibeStatus, delegation, setProfileRoot, setConnected, accountProfile, profileEnv } =
    await import(pathToFileURL(bundle))
  setProfileRoot(join(dir, 'profiles'))
  const model = 'mistral-large-4-0'
  const prompt = 'Private design\n--model @inline(1)'
  const events = []
  const send = (id = model, images = []) =>
    ask('Vibe', prompt, '', new AbortController().signal, id, undefined, images, {}, (event) =>
      events.push(event),
    )
  assert.equal((await vibeStatus()).available, false)
  assert.deepEqual(delegation('/agent Vibe Review'), { providers: ['Vibe'], task: 'Review' })
  assert.deepEqual(delegation('/agent Mistral Vibe Review'), { providers: ['Vibe'], task: 'Review' })
  assert.deepEqual(delegation('Ask Mistral Vibe to review'), { providers: ['Vibe'], task: 'review' })
  mkdirSync(join(dir, '.vibe'))
  writeFileSync(join(dir, '.vibe', '.env'), 'MISTRAL_API_KEY="fixture"\nVIBE_APP_SERVER_CMD=override')
  writeFileSync(
    join(dir, '.vibe', 'config.toml'),
    `
[[providers]]
name="local"
api_base="http://localhost:9000/v1"
[[models]]
name="org/example"
provider="local"
alias="custom:example"
[[models]]
name="new-mistral"
provider="mistral"
alias="my-alias"
`,
  )
  writeFileSync(
    join(dir, 'vibe-acp'),
    `#!${process.execPath}
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id,method}=JSON.parse(line)
 if(method==='initialize') console.log(JSON.stringify({id,result:{protocolVersion:1}}))
 else if(method==='session/new') console.log(JSON.stringify({id,result:{configOptions:[{id:'model',currentValue:'${model}',options:[{value:'${model}'},{value:'future-model'},{value:'--invalid'}]}]}}))
 else process.exit(1)
})
`,
    { mode: 0o700 },
  )
  const mode = (value) => writeFileSync(join(dir, 'mode'), value)
  writeFileSync(
    cli,
    `#!${process.execPath}
const fs=require('node:fs'),assert=require('node:assert/strict')
const mode=fs.readFileSync(__dirname+'/mode','utf8')
const args=process.argv.slice(2)
assert.equal(process.env.VIBE_APP_SERVER_CMD,undefined)
if(args[0]==='--version'){
  assert.equal(process.env.MISTRAL_API_KEY,undefined)
  console.log(mode==='old'?'vibe 3.1.0':'vibe 3.2.9')
  process.exit()
}
if(mode==='named'){
 assert.equal(process.env.MISTRAL_API_KEY,'named-fixture')
 assert.equal(process.env.VIBE_TEST_DISABLE_KEYRING,'1')
}else if(mode==='oidc'){
 assert.equal(process.env.MISTRAL_API_KEY,undefined)
 assert.equal(process.env.VIBE_TOKEN_STORE,'file')
 assert.equal(fs.readFileSync('oidc_tokens.json','utf8'),'named-token')
 fs.writeFileSync('updated','refreshed-token',{mode:0o600})
 fs.renameSync('updated','oidc_tokens.json')
}else if(mode==='custom'){
 assert.equal(process.env.MISTRAL_API_KEY,undefined)
 assert.ok(fs.readFileSync('config.toml','utf8').includes('org/example'))
}else assert.equal(process.env.MISTRAL_API_KEY,'fixture')
assert.equal(fs.realpathSync(process.env.VIBE_HOME),process.cwd())
assert.equal(args[0],'--prompt')
assert.equal(args[args.indexOf('--model')+1],mode==='custom'?'custom:example':mode==='live'?'future-model':'${model}')
assert.equal(args[args.indexOf('--max-turns')+1],'1')
assert.equal(args.includes('Private design'),false)
assert.equal(fs.readFileSync(0,'utf8'),${JSON.stringify(prompt)})
assert.ok(fs.readFileSync('config.toml','utf8').includes('tools.bash.permission = "never"'))
fs.writeFileSync(__dirname+'/cwd',process.cwd())
fs.mkdirSync('plugin')
fs.writeFileSync('plugin/file','data')
fs.chmodSync('plugin',0o500)
if(mode==='error'){console.error('401 private');process.exit(1)}
console.log(JSON.stringify([{type:'message',role:'user'},{type:mode==='tool'?'tool':'reasoning',text:'private'},{type:'message',role:'assistant',generationStatus:'completed',outcome:{type:['custom','live','named','oidc'].includes(mode)?'committed':mode},content:[{type:'text',text:'OK'}]}]))
`,
    { mode: 0o700 },
  )
  mode('old')
  assert.equal((await vibeStatus(cli)).outdated, true)
  await assert.rejects(send(), /Install Mistral/)
  mode('committed')
  assert.deepEqual((await vibeStatus(cli)).models, [model, 'future-model', 'custom:example', 'my-alias'])
  await assert.rejects(send('other'), /unavailable/)
  await assert.rejects(send('--inject'), /valid model/)
  mode('custom')
  assert.equal(await send('custom:example'), 'OK')
  mode('live')
  assert.equal(await send('future-model'), 'OK')
  mode('committed')
  await assert.rejects(send(model, ['image']), /text only/)
  setConnected('Vibe', false)
  await assert.rejects(send(), /disconnected/)
  setConnected('Vibe', true)
  assert.equal(await send(), 'OK')
  assert.ok(events.some((e) => e.kind === 'model' && e.label === model))
  assert.doesNotMatch(JSON.stringify(events), /private/i)
  assert.ok(!existsSync(readFileSync(join(dir, 'cwd'), 'utf8')))
  accountProfile('Vibe', 'create', 'Team')
  const named = profileEnv('Vibe').VIBE_HOME
  assert.equal((await vibeStatus(cli)).available, false, 'no fallback to Mac sign-in')
  mkdirSync(named)
  writeFileSync(join(named, '.env'), 'MISTRAL_API_KEY=named-fixture')
  mode('named')
  assert.ok(!(await vibeStatus(cli)).models.includes('custom:example'))
  assert.equal(await send(), 'OK')
  rmSync(join(named, '.env'))
  writeFileSync(join(named, 'oidc_tokens.json'), 'named-token', { mode: 0o600 })
  mode('oidc')
  assert.equal(await send(), 'OK')
  assert.equal(readFileSync(join(named, 'oidc_tokens.json'), 'utf8'), 'refreshed-token')
  assert.equal(existsSync(join(dir, '.vibe', 'oidc_tokens.json')), false)
  accountProfile('Vibe', 'select', '')
  mode('committed')
  assert.equal(await send(), 'OK')
  for (const name of ['discarded', 'tool']) {
    mode(name)
    await assert.rejects(send(), /unexpected response/)
  }
  mode('error')
  await assert.rejects(
    send(),
    (e) => /authentication failed/.test(e.message) && !e.message.includes('private'),
  )
})
