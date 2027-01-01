import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const uri = 'data:image/png;base64,' + png
const brief = 'A small sailboat, some "clouds" and a --shell flag.'
const fixture = String.raw`
const fs=require('node:fs')
const {join,dirname}=require('node:path')
const home=process.env.CODEX_HOME
const mode=fs.readFileSync(join(home,'mode'),'utf8')
const args=process.argv.slice(2)
const input=fs.readFileSync(0,'utf8')
const emit=value=>console.log(JSON.stringify(value))
const thread=require('node:crypto').randomUUID()
const refs=args.flatMap((arg,i)=>{
  if(arg!=='--image')return []
  const path=args[i+1]
  if(dirname(fs.realpathSync(path))!==process.cwd())throw Error('Escaped temp folder')
  return [{data:fs.readFileSync(path,'base64'),mode:fs.statSync(path).mode&511}]
})
fs.appendFileSync(join(home,'log'),JSON.stringify({
  args,input,refs,thread,cwd:process.cwd(),private:Object.values(process.env).includes('secret-fixture')
})+'\n')
if(args[0]==='login'){
  if(mode==='signed-out')process.exit(1)
  console.error(mode==='api'?'Logged in using an API key':'Logged in using ChatGPT')
  process.exit(0)
}
if(args[0]!=='exec')process.exit(1)
if(mode==='hang'){
  setInterval(()=>{},1000)
}else if(mode==='legacy'){
  console.error('unknown feature flag image_generation secret-fixture')
  process.exit(2)
}else{
  const root=join(home,'generated_images')
  const dir=join(root,thread)
  const output=join(dir,'call_test_1.png')
  const bytes=fs.readFileSync(join(home,'one.png'))
  emit({type:'thread.started',thread_id:mode==='traversal'?'../secret-fixture':thread})
  emit({type:'turn.started'})
  if(mode==='forbidden')emit({type:'item.started',item:{type:'mcp_tool_call',tool:'secret-fixture'}})
  if(['wrapper','empty-wrapper','open-wrapper'].includes(mode))emit({type:'item.started',item:{type:'tool_call',tool:'exec',id:'wrap'}})
  if(mode!=='text' && mode!=='empty-wrapper'){
    emit({type:'item.started',item:{type:'tool_call',tool:'image_generation',id:'item_1'}})
    emit({type:'item.completed',item:{type:'tool_call',tool:'image_generation',id:mode==='mismatch'?'item_2':'item_1'}})
    if(mode==='retry')emit({type:'item.started',item:{type:'tool_call',tool:'image_generation',id:'item_2'}})
  }
  if(['wrapper','empty-wrapper'].includes(mode))emit({type:'item.completed',item:{type:'tool_call',tool:'exec',id:'wrap'}})
  emit({type:'item.completed',item:{type:'agent_message',text:mode==='quota'?'image usage limit secret-fixture':'Done: /secret-fixture/fake.png'}})
  if(!['missing','quota'].includes(mode)){
    fs.mkdirSync(root,{recursive:true})
    if(mode==='folder-link')fs.symlinkSync(home,dir)
    else{
      fs.mkdirSync(dir)
      if(mode==='link')fs.symlinkSync(join(home,'one.png'),output)
      else if(mode==='hardlink')fs.linkSync(join(home,'one.png'),output)
      else fs.writeFileSync(output,mode==='invalid'?bytes.subarray(0,-1):bytes)
      if(mode==='stale')fs.utimesSync(output,1,1)
      if(mode==='double')fs.writeFileSync(join(dir,'call_test_2.png'),bytes)
      if(mode==='huge')fs.truncateSync(output,17*1024*1024)
    }
  }
  if(mode!=='partial')emit({type:mode==='error'?'turn.failed':'turn.completed'})
  if(mode==='failed')process.exitCode=1
}
`
test('Codex image generation via isolated CLI fixtures', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-images-'))
  const home = join(dir, 'test-home'),
    log = join(home, 'log')
  const original = { ...process.env }
  t.after(() => {
    process.env = original
    rmSync(dir, { recursive: true, force: true })
  })
  mkdirSync(home)
  const binary = join(dir, 'codex')
  writeFileSync(binary, '#!' + process.execPath + '\n' + fixture, { mode: 0o700 })
  writeFileSync(join(home, 'one.png'), png, 'base64')
  Object.assign(process.env, {
    HOME: dir,
    CODEX_HOME: home,
    SOROLLA_CODEX: binary,
    OPENAI_API_KEY: 'secret-fixture',
    CODEX_API_KEY: 'secret-fixture',
    OPENAI_BASE_URL: 'secret-fixture',
    CODEX_ACCESS_TOKEN: 'secret-fixture',
    GEMINI_API_KEY: 'secret-fixture',
  })
  const file = join(dir, 'image.mjs')
  await build({
    stdin: {
      contents: "export * from './desktop/image-generation'; export * from './desktop/account-profiles'",
      resolveDir: process.cwd(),
    },
    outfile: file,
    bundle: true,
    platform: 'node',
    format: 'esm',
  })
  const { generateImage, accountProfile, setProfileRoot, profileEnv, profileInfo } = await import(
    pathToFileURL(file)
  )
  setProfileRoot(join(dir, 'Accounts'))
  const mode = (value) => writeFileSync(join(home, 'mode'), value)
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((l) => JSON.parse(l))
      : []
  const signal = new AbortController().signal
  await t.test(
    'rejects invalid prompts, external references and cancelled requests before launching any process',
    async () => {
      for (const invalid of ['', '  ', 'x'.repeat(8001), 42])
        await assert.rejects(generateImage(invalid, undefined, signal), /Describe/)
      for (const invalid of [
        'file:///tmp/image.png',
        'https://invalid',
        'data:image/png;base64,aA==',
        uri + '=',
        null,
      ])
        await assert.rejects(generateImage(brief, invalid, signal), /reference/)
      await assert.rejects(generateImage(brief, undefined, AbortSignal.abort(Error('Stopped'))), /Stopped/)
      assert.equal(calls().length, 0)
    },
  )
  await t.test('requires current ChatGPT sign-in even if API credentials are present', async () => {
    mode('api')
    await assert.rejects(generateImage(brief, uri, signal), /API login blocked/)
    mode('signed-out')
    await assert.rejects(generateImage(brief, uri, signal), /Sign-in required/)
    assert.ok(
      calls().every(
        (c) =>
          ['--version', 'login status'].includes(c.args.join(' ')) &&
          !c.input &&
          !c.private &&
          !c.refs.length,
      ),
    )
  })
  await t.test(
    'returns only the current native image artifact and sends the optional reference privately',
    async () => {
      mode('ok')
      for (const reference of [undefined, uri]) {
        assert.equal(await generateImage(brief, reference, signal), uri)
        const { args, input, cwd, refs, thread, private: leaked } = calls().at(-1)
        assert.equal(args[0], 'exec')
        assert.equal(args.at(-1), '-')
        assert.equal(leaked, false)
        assert.ok(!args.join(' ').includes(brief))
        assert.deepEqual(JSON.parse(input), { visualBrief: brief, referenceAttached: !!reference })
        assert.deepEqual(refs, reference ? [{ data: png, mode: 0o600 }] : [])
        assert.ok(existsSync(join(home, 'generated_images', thread, 'call_test_1.png')))
        assert.ok(!existsSync(cwd))
        for (const flag of [
          '--ephemeral',
          '--ignore-user-config',
          '--ignore-rules',
          '--strict-config',
          '--no-subagents',
          'approval_policy="never"',
          'forced_login_method="chatgpt"',
          'web_search="disabled"',
          'mcp_servers={}',
          'default_permissions="sorollaimages"',
          'permissions.sorollaimages.filesystem={":workspace_roots"="read"}',
          'permissions.sorollaimages.network.enabled=false',
        ])
          assert.ok(args.includes(flag), flag)
        assert.equal(args[args.indexOf('image_generation') - 1], '--enable')
        for (const flag of [
          'plugins',
          'apps',
          'shell_tool',
          'hooks',
          'view_image',
          'browser_use',
          'computer_use',
          'mcp_connection_sharing',
        ])
          assert.equal(args[args.indexOf(flag) - 1], '--disable')
      }
    },
  )
  await t.test('verifies a native image call nested inside Codex exec', async () => {
    mode('wrapper')
    assert.equal(await generateImage(brief, undefined, signal), uri)
  })
  await t.test(
    'rejects incomplete or spoofed responses, unsafe artifacts and prohibited tool activity without disclosing raw output',
    async () => {
      for (const value of [
        'legacy',
        'empty-wrapper',
        'open-wrapper',
        'mismatch',
        'quota',
        'text',
        'traversal',
        'forbidden',
        'link',
        'folder-link',
        'hardlink',
        'stale',
        'double',
        'huge',
        'invalid',
        'missing',
        'partial',
        'retry',
        'error',
        'failed',
      ]) {
        mode(value)
        const before = calls().length
        await assert.rejects(
          generateImage(brief, undefined, signal),
          (e) => {
            assert.doesNotMatch(e.message, /secret-fixture|test-home|fake\.png/)
            if (value === 'quota') assert.match(e.message, /allowance/)
            if (value === 'legacy') assert.match(e.message, /connect Codex again/)
            return true
          },
          value,
        )
        assert.equal(calls().length, before + 3, 'One version check, one status check and one attempt only')
      }
    },
  )
  await t.test(
    'changed accounts block image delivery before any probe and retry pins both auth and output',
    async () => {
      const before = calls().length
      accountProfile('Codex', 'create', 'Work')
      const id = profileInfo('Codex').activeProfile
      const named = profileEnv('Codex').CODEX_HOME
      writeFileSync(join(named, 'mode'), 'ok')
      writeFileSync(join(named, 'one.png'), png, 'base64')
      await assert.rejects(generateImage(brief, uri, signal, ''), /Codex account changed/)
      assert.equal(existsSync(join(named, 'log')), false)
      const retry = generateImage(brief, uri, signal, id)
      accountProfile('Codex', 'select', '')
      assert.equal(await retry, uri)
      await assert.rejects(generateImage(brief, uri, signal, id), /Codex account changed/)
      assert.equal(calls().length, before)
      const rows = readFileSync(join(named, 'log'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      assert.deepEqual(
        rows.map(({ args }) => args[0]),
        ['--version', 'login', 'exec'],
      )
      assert.equal(rows.at(-1).refs.length, 1)
    },
  )
  await t.test('cancellation stops the CLI and cleans the temporary reference', async () => {
    mode('hang')
    const controller = new AbortController()
    const before = calls().length
    const pending = generateImage(brief, uri, controller.signal)
    const end = Date.now() + 5000
    while (calls().length < before + 2 && Date.now() < end) await wait(15)
    controller.abort(Error('Stopped'))
    await assert.rejects(pending, /Stopped/)
    assert.equal(calls().length, before + 2)
    assert.ok(calls().every((c) => !existsSync(c.cwd)))
  })
})

test('OpenAI image generation and reference edits use the selected model and only the approved input', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-api-image-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'api-image.mjs')
  await build({
    entryPoints: ['desktop/api-image.ts'],
    outfile: file,
    bundle: true,
    platform: 'node',
    format: 'esm',
  })
  const { apiImage } = await import(pathToFileURL(file))
  const { signal } = new AbortController()
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ data: [{ b64_json: png }] }),
  )
  await assert.rejects(apiImage('other', 'key', brief, undefined, signal), /supported/)
  await assert.rejects(apiImage('gpt-image-2', '', brief, undefined, signal), /API key/)
  assert.equal(request.mock.callCount(), 0)
  assert.equal(await apiImage('gpt-image-2', 'key', brief, undefined, signal), uri)
  assert.equal(await apiImage('gpt-image-2.5-sunburst', 'key', brief, uri, signal), uri)
  const [[generate, creation], [edit, variation]] = request.mock.calls.map((c) => c.arguments)
  assert.equal(generate, 'https://api.openai.com/v1/images/generations')
  assert.deepEqual(JSON.parse(creation.body), { model: 'gpt-image-2', prompt: brief })
  assert.equal(edit, 'https://api.openai.com/v1/images/edits')
  assert.equal(variation.body.get('model'), 'gpt-image-2.5-sunburst')
  assert.equal(variation.body.get('prompt'), brief)
  assert.equal(Buffer.from(await variation.body.get('image[]').arrayBuffer()).toString('base64'), png)
})
