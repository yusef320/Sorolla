import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

test('Provider contracts using isolated CLI and fetch fixtures', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-'))
  const env = { ...process.env }
  const original = globalThis.fetch
  t.after(() => {
    process.env = env
    globalThis.fetch = original
    rmSync(dir, { recursive: true, force: true })
  })
  process.env.HOME = dir
  process.env.CODEX_HOME = join(dir, 'mac-codex')
  process.env.CLAUDE_CONFIG_DIR = join(dir, 'mac-claude')
  process.env.SOROLLA_VIBE = join(dir, 'missing-vibe')
  process.env.SOROLLA_OPENCODE = join(dir, 'missing-opencode')
  process.env.SOROLLA_COPILOT = join(dir, 'missing-copilot')
  for (const key of [
    'ANTHROPIC_API_KEY',
    'CLAUDE_CODE_OAUTH_TOKEN',
    'OPENAI_API_KEY',
    'CODEX_API_KEY',
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GOOGLE_CLOUD_PROJECT',
    'GOOGLE_GENAI_USE_VERTEXAI',
  ])
    process.env[key] = 'should-stay-private'
  const mod = join(dir, 'providers.mjs')
  await build({
    stdin: {
      contents: "export * from './desktop/providers'; export * from './desktop/account-profiles'",
      resolveDir: process.cwd(),
    },
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile: mod,
  })
  const shared = join(dir, 'options.mjs')
  await build({
    entryPoints: ['src/provider-options.ts'],
    platform: 'browser',
    bundle: true,
    format: 'esm',
    outfile: shared,
  })
  const { controls } = await import(pathToFileURL(shared))
  await t.test('Composer choices match provider effort levels and opt-in speed availability', () => {
    for (const id of ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra']) {
      const { efforts, fast, hint } = controls('Codex', id)
      assert.deepEqual(efforts, ['low', 'medium', 'high', 'xhigh', 'max'])
      assert.equal(fast, true)
      assert.match(hint, /credits/)
    }
    assert.equal(controls('Codex', '').fast, false)
    assert.equal(controls('Claude', 'opus').fast, false)
    assert.deepEqual(controls('Claude', 'sonnet').efforts, ['low', 'medium', 'high', 'xhigh', 'max'])
    assert.deepEqual(controls('Gemini', 'gemini-4-neon-high').efforts, [])
    assert.deepEqual(controls('Gemini API', 'gemini-3.5-flash-lite').efforts, [
      'minimal',
      'low',
      'medium',
      'high',
    ])
    assert.deepEqual(controls('Gemini API', 'gemini-3.8-flash').efforts, ['low', 'medium', 'high'])
    assert.deepEqual(controls('Gemini API', 'unknown').efforts, [])
  })
  const log = join(dir, 'calls')
  const calls = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
  for (const cli of ['Claude', 'Gemini', 'Codex']) {
    const file = join(dir, cli)
    process.env['SOROLLA_' + cli.toUpperCase()] = file
    writeFileSync(
      file,
      `#!${process.execPath}
 const fs=require('node:fs'),args=process.argv.slice(2),name=${JSON.stringify(cli)}
 if(args[0]==='app-server'){
   require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
     const {id,method,params}=JSON.parse(line)
     if(method==='initialize') console.log(JSON.stringify({id,result:{}}))
     else if(method==='account/read') console.log(JSON.stringify({id,result:{account:{type:'chatgpt',email:process.env.CODEX_HOME?.includes('profiles')?'studio@example.org':'home@example.org',private:'should-stay-private'}}}))
     else if(method==='account/rateLimits/read') console.log(JSON.stringify({id,result:{}}))
     else if(method==='model/list') console.log(JSON.stringify({id,result:params.cursor
       ? {data:[{model:'next-model',isDefault:true},{model:'--invalid'}]}
       : {data:[{model:'gpt-future'}],nextCursor:'page2'}}))
     else if(method!=='initialized') process.exit(1)
   })
   return
 }
 if(args.includes('--replay-user-messages')){
   const rl=require('node:readline').createInterface({input:process.stdin})
   const emit=data=>console.log(JSON.stringify(data))
   rl.on('line',line=>{
     const message=JSON.parse(line)
     emit({...message,isReplay:true})
     emit({type:'stream_event',event:{type:'message_start'}})
     setTimeout(()=>emit({type:'result',result:message.message.content[0].text}),80)
   })
   return
 }
 const body=fs.readFileSync(0,'utf-8'),emit=data=>console.log(JSON.stringify(data))
 const mode=fs.existsSync(${JSON.stringify(join(dir, 'mode'))})?fs.readFileSync(${JSON.stringify(join(dir, 'mode'))},'utf-8'):''
 const images = args.flatMap((arg,i) => {
   if(arg!=='--image')return []
   const path=args[i+1]
   if(require('node:path').dirname(fs.realpathSync(path))!==process.cwd())throw Error('Image outside private cwd')
   return [{path,mode:fs.statSync(path).mode&511,data:fs.readFileSync(path,'base64')}]
 })
 const named=process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE==='1'
 fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({name,args,body,images,home:process.env.HOME,named,cwd:process.cwd(),private:Object.values(process.env).includes('should-stay-private'),disabledFast:process.env.CLAUDE_CODE_DISABLE_FAST_MODE})+'\\n')
 if(args.includes('--version'))console.log(mode==='old'?(name==='Codex'?'codex-cli 0.162.1':'1.0.0'):name==='Claude'?'2.1.312 (Claude Code)':'1.6.2')
 else if(name==='Claude' && body.includes('"request_id":"catalog"'))
   emit({type:'control_response',response:{request_id:'catalog',subtype:'success',response:{models:[{value:'future',resolvedModel:'claude-future'},{value:'--invalid'}]}}})
 else if(args.includes('status')&&name==='Claude')emit({loggedIn:true,authMethod:mode==='api'?'api_key':'claude.ai',apiProvider:'firstParty',email:mode==='unsafe'?'invalid\\u202email@example.org':process.env.CLAUDE_CONFIG_DIR?.includes('profiles')?'work@example.org':'personal@example.org',token:'should-stay-private'})
 else if(args.includes('status'))console.error(mode==='api'?'Logged in using an API key':'Logged in using ChatGPT')
 else if(args.includes('--status'))console.log(mode==='api'?'Signed in via API key':mode==='unsafe'?'Warning: foo@example.invalid (Google OAuth).':named?'Signed in as team@example.invalid (Google OAuth).':'Signed in as test@example.invalid (Google OAuth).')
 else if(args[0]==='models')console.log(named ? 'gemini-4-neon-medium Gemini' : 'gemini-4-neon-high  Gemini Neon\\nthird-party-id  Something else')
 else if(args[0]==='usage')emit({status:'SUCCESS',command:{data:{groups:[{name:'Gemini Models',buckets:[{window:'weekly',remaining_fraction:named ? 0.22 : 0.68,reset_time:named ? new Date(Date.now()+30000).toISOString() : undefined}]}]}}})
 else if(mode==='throttle')emit({type:'turn.failed',error:{message:'429 Too many requests'}})
 else if(mode==='tool-limit'||(mode==='plan-limit'&&!process.env.CLAUDE_CONFIG_DIR.includes('profiles'))){
   if(mode==='tool-limit')emit({type:'assistant',message:{content:[{type:'tool_use',name:'Agent'}]}})
   emit({type:'rate_limit_event',rate_limit_info:{status:'rejected',rateLimitType:'five_hour'}})
   emit({type:'result',is_error:true,result:'Rate limited'})
 }
 else if(mode==='partial-limit'){
   emit({type:'item.updated',item:{type:'agent_message',text:'Partial response'}})
   emit({type:'turn.failed',error:{message:'usage limit reached'}})
 }
 else if(mode==='all-limited'||(mode==='limit'&&!(process.env.CODEX_HOME||process.env.CLAUDE_CONFIG_DIR||process.env.HOME).includes('profiles'))){
   if(name==='Codex')emit({type:'turn.failed',error:{message:'You have hit your usage limit.'}})
   else if(name==='Claude')emit({type:'result',is_error:true,result:'You’ve hit your limit · resets at 9am'})
   else emit({event:'result',result:{status:'ERROR',error:'quota exceeded'}})
 }
 else if(mode==='bad-option'){console.error("error: unexpected argument '--no-subagents' found");process.exit(2)}
 else if(mode==='bad-model')emit({type:'turn.failed',error:{message:"The 'gpt-6.3-astra' model is not supported when using Codex with a ChatGPT account. hidden"}})
 else if(mode==='tier-error')emit({type:'turn.failed',error:{message:'unavailable service_tier hidden'}})
 else if(mode==='no-display'&&args.includes('--thinking-display')){console.error("error: unknown option '--thinking-display'");process.exit(1)}
 else if(mode==='native'&&name==='Codex'){
   const spawn={type:'collab_tool_call',id:'s',tool:'spawn_agent',prompt:'[Task: Check title] private assignment',receiver_thread_ids:[],agents_states:{}}
   emit({type:'item.started',item:spawn})
   emit({type:'item.completed',item:{...spawn,status:'completed',receiver_thread_ids:['thread1'],agents_states:{thread1:{status:'running'}}}})
   emit({type:'item.completed',item:{...spawn,id:'s2',status:'completed',receiver_thread_ids:['thread2'],agents_states:{thread2:{status:'pending_init'}}}})
   emit({type:'item.completed',item:{type:'collab_tool_call',tool:'wait',receiver_thread_ids:['thread1','thread2'],agents_states:{thread1:{status:'completed',message:'Review complete'},thread2:{status:'errored',message:'private error'}}}})
   emit({type:'item.completed',item:{type:'agent_message',text:'Answer'}})
 }
 else if(mode==='native'&&name==='Claude'){
   const agent={type:'tool_use',id:'child',name:'Agent',input:{prompt:'private assignment'}}
   emit({type:'stream_event',event:{type:'content_block_start',content_block:agent}})
   emit({type:'assistant',message:{content:[agent]}})
   emit({type:'system',subtype:'task_started',tool_use_id:'child',task_id:'sub',description:'Check title',task_type:'local_agent'})
   emit({type:'user',message:{content:[{type:'tool_result',tool_use_id:'child',content:'private internal metadata'}]},tool_use_result:{status:'async_launched'}})
   emit({type:'stream_event',parent_tool_use_id:'child',event:{delta:{type:'text_delta',text:'private child draft'}}})
   emit({type:'assistant',parent_tool_use_id:'child',message:{model:'claude-sonnet-4-6',content:[{type:'text',text:'Review complete'}]}})
   emit({type:'system',subtype:'task_notification',task_id:'sub',status:'completed',summary:'Review complete',output_file:'private path'})
   emit({type:'result',result:'Answer'})
 }
 else if(mode==='events'&&name==='Claude'){
   emit({type:'system',subtype:'init',model:'claude-opus-5-5',cwd:'/hidden',tools:['hidden']})
   for(const thinking of ['Weighing ','two layouts'])emit({type:'stream_event',event:{delta:{type:'thinking_delta',thinking}}})
   emit({type:'stream_event',event:{delta:{type:'signature_delta',signature:'hidden'}}})
   emit({type:'stream_event',event:{type:'content_block_start',content_block:{type:'tool_use',id:'hidden-1',name:'Read',input:{file_path:'/hidden'}}}})
   emit({type:'assistant',message:{model:'claude-opus-5-5',content:[{type:'tool_use',id:'hidden-1',name:'Read',input:'hidden'}]}})
   emit({type:'user',message:{content:[{type:'tool_result',tool_use_id:'hidden-1',is_error:true,content:'hidden'}]}})
   emit({type:'tool_progress',tool_use_id:'hidden-2',tool_name:'private_hidden_tool'})
   emit({type:'user',message:{content:[{type:'tool_result',tool_use_id:'hidden-2',content:'hidden'}]}})
   emit({type:'result',result:'Answer',usage:{input_tokens:16,cache_read_input_tokens:26,output_tokens:8},modelUsage:{'claude-opus-5-5':{},'/hidden':{}}})
 }
 else if(mode==='events'&&name==='Codex'){
   emit({type:'thread.started',thread_id:'hidden'})
   emit({type:'turn.started',model:'gpt-6.2-sol'})
   emit({type:'item.completed',item:{type:'agent_message',phase:'commentary',text:'hidden'}})
   emit({type:'item.completed',item:{type:'agent_message',phase:'commentary',text:'SOROLLA_PREVIEW {oops'}})
   emit({type:'item.completed',item:{type:'agent_message',phase:'commentary',text:'SOROLLA_PREVIEW '+JSON.stringify({name:'Linen',update:'Using linen on backgrounds.',colors:['#FFFAF1'],fonts:['Georgia'],components:['Card'],files:{unexpected:'hidden'}})}})
   if(body.includes('SOROLLA_PREVIEW')){
     emit({type:'item.updated',item:{type:'agent_message',text:'SOROLLA_PREVIEW {"name":"hidden'}})
     emit({type:'item.completed',item:{type:'agent_message',text:'SOROLLA_PREVIEW '+JSON.stringify({update:'Setting type.'})}})
   }
   emit({type:'item.updated',item:{type:'todo_list',items:[{text:'hidden',completed:true},{text:'hidden',completed:false}]}})
   emit({type:'item.updated',item:{id:'r1',type:'reasoning',text:'Weighing'}})
   emit({type:'item.updated',item:{id:'r1',type:'reasoning',text:'Weighing two'}})
   emit({type:'item.completed',item:{id:'r1',type:'reasoning',text:'Weighing two layouts'}})
   emit({type:'item.started',item:{type:'command_execution',command:'cat /hidden',id:'hidden-1'}})
   emit({type:'item.completed',item:{type:'command_execution',exit_code:1,aggregated_output:'hidden',command:'cat /hidden',id:'hidden-1'}})
   emit({type:'item.completed',item:{type:'agent_message',text:'Answer'}})
   emit({type:'turn.completed',usage:{input_tokens:42,output_tokens:8,cached_input_tokens:30}})
 }
 else if(mode==='events'&&name==='Gemini'){
   emit({event:'init',init:{model:'gemini-4-neon-high',tools:['hidden'],cwd:'/hidden'}})
   emit({event:'step_update',step_update:{step_type:'thought',text_delta:'Weighing two layouts'}})
   emit({event:'step_update',step_update:{step_index:12,state:'ACTIVE',step_type:'tool',tool_name:'run_command',tool_info:{parameters:{CommandLine:'cat /hidden'}}}})
   emit({event:'step_update',step_update:{step_index:12,state:'DONE',step_type:'tool',tool_name:'run_command',tool_info:{error:{message:'hidden'},output:'hidden'}}})
   emit({event:'result',result:{status:'SUCCESS',response:'Answer',usage:{input_tokens:42,output_tokens:8}}})
 }
 else if(mode==='wait'){emit({type:'item.updated',item:{type:'agent_message',text:'WAIT'}});setTimeout(()=>{},60000)}
 else if(mode==='long'&&name==='Claude'){
   const row=JSON.stringify({type:'stream_event',pad:'x'.repeat(900),event:{delta:{type:'text_delta',text:'a'}}})+'\\n'
   for(let i=0;i<8;i++)process.stdout.write(row.repeat(1000))
   emit({type:'result',subtype:'success',result:'Answer'})
 }
 else if(mode==='error')emit({event:'result',result:{status:'ERROR',response:'must not use',error:'quota exceeded'}})
 else if(mode==='bad')console.log('unrecognised')
 else if(name==='Claude'){
   emit({type:'stream_event',event:{delta:{type:'thinking_delta',text:'hidden'}}})
   emit({type:'stream_event',event:{delta:{type:'text_delta',text:'A'}}})
   emit({type:'result',subtype:'success',result:'Answer'})
 }else if(name==='Codex'){
   emit({type:'item.completed',item:{type:'agent_message',text:'A'}})
   emit({type:'item.completed',item:{type:'agent_message',text:'Answer'}})
   emit({type:'turn.completed'})
 }else {
   emit({event:'step_update',step_update:{step_type:'agent_response',text_delta:'A'}})
   // A delayed final event must not cause a stale partial to be sent twice.
   setTimeout(()=>process.stdout.write(JSON.stringify({event:'result',result:{status:'SUCCESS',response:'Answer'}})),120)
 }
 `,
      { mode: 0o700 },
    )
  }
  let fetches = 0
  globalThis.fetch = async () => {
    fetches++
    throw Error('Network forbidden')
  }
  const {
    ask,
    providerStatus,
    subscriptionLimits,
    accountProfile,
    setProfileRoot,
    profileEnv,
    profileInfo,
    requireConnectedAccount,
    setConnected,
  } = await import(pathToFileURL(mod))
  const prompt = 'Private design\n--model @inline(1) & "$(echo test)"'
  const signal = new AbortController().signal
  // Synthetic 1×1 pixels. No repository images or external requests.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const jpeg =
    '/9j/4AAQSkZJRgABAQAASABIAAD/wAALCAABAAEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9sAQwACAgICAgIDAgIDBQMDAwUGBQUFBQYIBgYGBgYICggICAgICAoKCgoKCgoKDAwMDAwMDg4ODg4PDw8PDw8PDw8P/90ABAAB/9oACAEBAAA/APwDr//Z'
  const refs = ['data:image/png;base64,' + png, 'data:image/jpeg;base64,' + jpeg]
  const mode = (value) => writeFileSync(join(dir, 'mode'), value)
  await t.test(
    'Rejects unknown effort, malformed options and unsupported speed before any process or HTTP call',
    async () => {
      for (const [provider, model, options] of [
        ['Claude', 'opus', { fast: true }],
        ['Claude', 'claude-opus-4-6', { effort: 'xhigh' }],
        ['Gemini', 'gemini-4-neon-high', { effort: 'high' }],
        ['Gemini API', 'gemini-3.8-flash', { effort: 'minimal' }],
        ['Codex', '', { fast: true }],
        ['Codex', 'gpt-6.3-astra', { effort: 'ultra' }],
        ['Codex', 'gpt-6.3-astra', { fast: 1 }],
        ['Codex', 'gpt-6.3-astra', { effort: 'high" --dangerously-bypass-approvals-and-sandbox' }],
        ['Codex', 'gpt-6.3-astra', { service_tier: 'ultrafast' }],
        ['Codex', 'gpt-6.3-astra', null],
      ]) {
        await assert.rejects(
          ask(provider, prompt, 'mock', signal, model, undefined, [], options),
          /effort|Fast mode|provider options/,
        )
      }
      assert.equal(existsSync(log), false)
      assert.equal(fetches, 0)
    },
  )
  for (const name of ['Codex', 'Claude']) {
    await t.test(
      name + ' native workers are stable across lifecycle events and isolated from lead output',
      async () => {
        mode('native')
        const events = [],
          texts = []
        const response = await ask(
          name,
          prompt,
          '',
          signal,
          '',
          (text) => texts.push(text),
          [],
          {},
          (e) => events.push(e),
          undefined,
          true,
        )
        assert.equal(response, 'Answer')
        assert.doesNotMatch(JSON.stringify([events, texts]), /private|thread1|thread2/)
        const workers = events.filter((e) => e.worker)
        const unique = new Map(workers.map((e) => [e.id, e]))
        assert.equal(unique.size, name === 'Claude' ? 1 : 2)
        const first = unique.get(workers[0].id)
        assert.equal(workers[0].state, 'running')
        assert.equal(first.state, 'done')
        assert.equal(first.worker.native, 1)
        assert.equal(first.worker.report, 'Review complete')
        assert.equal(
          events.some((e) => e.kind === 'tool'),
          false,
        )
        const { args } = calls().at(-1)
        if (name === 'Codex') {
          assert.equal(first.worker.task, 'Check title')
          assert.ok(args.includes('--subagents') && !args.includes('--no-subagents'))
          assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only')
          assert.equal([...unique.values()][1].state, 'error')
        } else {
          assert.equal(args[args.indexOf('--tools') + 1], 'Agent')
          assert.ok(args.includes('--restricted'))
          assert.equal(first.worker.task, 'Check title')
          assert.equal(first.worker.model, 'claude-sonnet-4-6')
          assert.ok(!events.some((e) => e.kind === 'model'))
        }
      },
    )
  }
  for (const [provider, model, reported, settings] of [
    ['Claude', 'opus', 'claude-opus-5-5', { effort: 'xhigh' }],
    ['Codex', 'gpt-6.2-sol', 'gpt-6.2-sol', { effort: 'max', fast: true }],
    ['Gemini', 'gemini-4-neon-high', 'gemini-4-neon-high', {}],
  ]) {
    await t.test(provider + ' reports only safe activity and applies explicit turn controls', async () => {
      mode('events')
      const events = [],
        texts = []
      const response = await ask(
        provider,
        prompt,
        'unused',
        signal,
        model,
        (text) => texts.push(text),
        [],
        settings,
        (event) => events.push(event),
      )
      assert.equal(response, 'Answer')
      assert.doesNotMatch(JSON.stringify(events), /hidden|Answer|Private|\/|cat |thinking_delta/)
      assert.doesNotMatch(JSON.stringify(texts), /hidden|Linen|oops/)
      assert.equal(events.at(-1).state, 'done')
      assert.deepEqual(
        events.filter((e) => e.kind === 'model').map((e) => e.label),
        [reported],
      )
      const [start, finish, ...other] = events.filter((e) => e.kind === 'tool')
      assert.equal(start.state, 'running')
      assert.equal(finish.state, 'error')
      assert.equal(start.id, finish.id)
      assert.equal(start.label, provider === 'Claude' ? 'Read file' : 'Shell command')
      if (provider === 'Claude')
        assert.deepEqual(
          other.map((e) => [e.label, e.state]),
          [
            ['Tool request', 'running'],
            ['Tool request', 'done'],
          ],
        )
      else assert.deepEqual(other, [])
      const usage = events.find((e) => e.kind === 'usage')
      assert.equal(usage.inputTokens, 42)
      assert.equal(usage.outputTokens, 8)
      assert.ok(events.some((e) => e.kind === 'status' && e.label === 'Thinking'))
      const thoughts = events.filter((e) => e.kind === 'thought')
      if (provider === 'Codex') assert.equal(thoughts[0].label, 'Weighing')
      assert.equal(thoughts.at(-1).label, 'Weighing two layouts')
      assert.ok(
        thoughts.every((e) => e.id === 'thought'),
        'one block that grows',
      )
      assert.ok(
        events.some((e) => e.kind === 'status' && e.label === 'Writing response' && e.detail === '6 B'),
      )
      if (provider === 'Codex') {
        assert.ok(events.some((e) => e.label === 'Planning' && e.detail === '1 of 2 tasks complete'))
        assert.equal(usage.detail, '30 cached input')
      }
      const { args, disabledFast } = calls().at(-1)
      if (provider === 'Claude') {
        assert.equal(disabledFast, '1')
        assert.equal(args[args.indexOf('--effort') + 1], 'xhigh')
        assert.equal(args[args.indexOf('--tools') + 1], '')
        assert.equal(args[args.indexOf('--thinking-display') + 1], 'summarized')
      }
      if (provider === 'Codex') {
        for (const value of [
          'model_reasoning_summary="auto"',
          'model_reasoning_effort="max"',
          'service_tier="fast"',
        ])
          assert.equal(args[args.indexOf(value) - 1], '-c')
        assert.ok(args.includes('--no-subagents'))
      }
      if (provider === 'Gemini') {
        assert.equal(args[args.indexOf('--model') + 1], model)
        assert.equal(JSON.parse(args[args.indexOf('--settings') + 1]).useG1Credits, false)
      }
      mode('')
    })
  }
  await t.test('Claude closes live stdin on result and accepts a follow-up during generation', async () => {
    for (const follow of [false, true]) {
      let pending
      const result = await ask(
        'Claude',
        prompt,
        '',
        AbortSignal.timeout(6000),
        'sonnet',
        undefined,
        [],
        {},
        undefined,
        (send) => {
          if (follow && send && !pending) pending = send('Make it warmer')
        },
      )
      if (follow) assert.equal(await pending, true)
      if (follow)
        assert.match(
          result,
          /complete replacement response in the original required format.*prior work[\s\S]*Make it warmer$/,
        )
      else assert.equal(result, prompt)
    }
  })
  await t.test('Codex can share a public style preview separately from its final reply', async () => {
    mode('events')
    const texts = []
    const answer = await ask(
      'Codex',
      'You are designing a design system with the user in Sorolla. SOROLLA_PREVIEW',
      'unused',
      signal,
      'gpt-6.2-sol',
      (text) => texts.push(text),
    )
    assert.equal(answer, 'Answer')
    assert.deepEqual(JSON.parse(texts[0]), {
      preview: {
        name: 'Linen',
        update: 'Using linen on backgrounds.',
        colors: ['#FFFAF1'],
        fonts: ['Georgia'],
        components: ['Card'],
      },
    })
    assert.doesNotMatch(JSON.stringify(texts), /hidden|oops/)
    assert.deepEqual(JSON.parse(texts[1]), { preview: { update: 'Setting type.' } })
    mode('')
  })
  await t.test('An older Claude that cannot share its reasoning still answers', async () => {
    mode('no-display')
    assert.equal(await ask('Claude', prompt, '', signal), 'Answer')
    assert.ok(!calls().at(-1).args.includes('--thinking-display'))
    assert.ok(!calls().at(-1).args.includes('summarized'))
    mode('')
  })
  await t.test('An old Codex asks to be connected again, and a model error says so', async () => {
    mode('old')
    const before = calls().length
    await assert.rejects(ask('Codex', prompt, '', signal), /Update Codex.*Choose Connect/)
    assert.equal(calls().length, before + 1, 'nothing is sent to an old Codex')
    mode('bad-option')
    await assert.rejects(ask('Codex', prompt, '', signal), /needs a newer Codex/)
    mode('bad-model')
    await assert.rejects(
      ask('Codex', prompt, '', signal),
      (e) => /Choose a model available on your Codex account/.test(e.message) && !/hidden/.test(e.message),
    )
    mode('')
  })
  await t.test('Fast rejection fails once and does not retry or disclose raw errors', async () => {
    mode('tier-error')
    const before = calls().length,
      events = []
    await assert.rejects(
      ask('Codex', prompt, 'unused', signal, 'gpt-6.3-astra', undefined, [], { fast: true }, (e) =>
        events.push(e),
      ),
      (e) => e.message.includes('speed') && !e.message.includes('hidden'),
    )
    assert.equal(events.at(-1).state, 'error')
    assert.doesNotMatch(JSON.stringify(events), /hidden/)
    assert.equal(
      calls()
        .slice(before)
        .filter((c) => c.body).length,
      1,
    )
    mode('')
  })
  await t.test('signed-in identities, dynamic Google models and quota', async () => {
    const p = await providerStatus(false)
    assert.equal(p['Gemini API'].available, false)
    assert.equal(p.Claude.available, true)
    assert.equal(p.Codex.available, true)
    assert.deepEqual(p.Codex.models, ['next-model', 'gpt-future'])
    assert.ok(p.Claude.models.includes('future') && p.Claude.models.includes('claude-future'))
    assert.ok(!p.Claude.models.includes('--invalid'))
    assert.equal(p.Gemini.available, true)
    assert.match(p.Gemini.status, /68%/)
    assert.deepEqual(p.Gemini.models, ['gemini-4-neon-high', 'third-party-id'])
    assert.ok(!JSON.stringify(p).includes('test@example.invalid'))
  })
  await t.test(
    'Antigravity models, usage, status and requests all follow the active account',
    async (t) => {
      setProfileRoot(join(dir, 'profiles'))
      accountProfile('Gemini', 'create', 'Team')
      const start = calls().length
      const home = profileEnv('Gemini').HOME
      const status = await providerStatus(false)
      for (const name of ['Codex', 'Claude', 'Gemini', 'Copilot', 'OpenCode', 'Vibe'])
        assert.equal(status[name].profiles[0].name, 'Default')
      assert.equal(status.Gemini.profiles[1].name, 'Team')
      assert.equal(status.Gemini.quota[0].remaining, 22)
      const limits = await subscriptionLimits(['Gemini', 'Gemini', 'Gemini API', 'OpenCode'])
      assert.deepEqual(Object.keys(limits), ['Gemini'])
      assert.equal(limits.Gemini.activeProfile, status.Gemini.activeProfile)
      assert.deepEqual(limits.Gemini.quota, status.Gemini.quota)
      const usageCalls = () =>
        calls()
          .slice(start)
          .filter((entry) => entry.args[0] === 'usage').length
      assert.equal(usageCalls(), 1)
      const clock = t.mock.method(Date, 'now', () => limits.Gemini.quota[0].resetAt)
      try {
        await subscriptionLimits(['Gemini'])
        assert.equal(usageCalls(), 2, 'The first read at reset must bypass the catalog cache')
      } finally {
        clock.mock.restore()
      }
      assert.deepEqual(status.Gemini.models, ['gemini-4-neon-medium'])
      await assert.rejects(ask('Gemini', prompt, '', signal, 'third-party-id'), /unavailable/)
      assert.equal(await ask('Gemini', prompt, '', signal), 'Answer')
      const requests = calls()
        .slice(start)
        .filter((entry) => entry.name === 'Gemini')
      assert.ok(requests.every((entry) => entry.named && entry.home === home))
      accountProfile('Gemini', 'select', '')
      assert.equal((await providerStatus(false)).Gemini.quota[0].remaining, 68)
    },
  )
  await t.test(
    'Settings account identities follow each profile without persisting or switching them',
    async () => {
      const root = join(dir, 'profiles')
      for (const name of ['Claude', 'Codex']) {
        await requireConnectedAccount(name)
        accountProfile(name, 'create', '')
        assert.equal(profileInfo(name).profiles[1].name, 'Account 2')
      }
      const info = await providerStatus(false, true)
      for (const [name, expected] of [
        ['Claude', ['personal@example.org', 'work@example.org']],
        ['Codex', ['home@example.org', 'studio@example.org']],
        ['Gemini', ['test@example.invalid', 'team@example.invalid']],
      ]) {
        const { profiles, activeProfile, identity } = info[name]
        assert.deepEqual(
          profiles.map((item) => item.identity),
          expected,
        )
        assert.equal(identity, profiles.find((item) => item.id === activeProfile).identity)
        assert.ok(profiles.every((item) => item.available))
        assert.equal(activeProfile, profileInfo(name).activeProfile)
        assert.doesNotMatch(readFileSync(join(root, name, 'profiles.json'), 'utf8'), /@|identity/)
      }
      assert.doesNotMatch(JSON.stringify(info), /should-stay-private/)
      mode('unsafe')
      const unsafe = await providerStatus(false, true)
      assert.doesNotMatch(JSON.stringify(unsafe), /foo@|mail@example|\u202e/)
      assert.equal(unsafe.Claude.identity, undefined)
      assert.equal(unsafe.Gemini.identity, undefined)
      mode('')
      setConnected('Claude', false)
      await assert.rejects(requireConnectedAccount('Claude'), /Connect/)
      const start = calls().length
      accountProfile('Claude', 'select', '')
      const refreshed = await providerStatus(false, true)
      assert.equal(refreshed.Claude.identity, 'personal@example.org')
      assert.equal(refreshed.Claude.profiles[1].available, false)
      assert.equal(refreshed.Claude.profiles[1].identity, undefined)
      assert.equal(
        calls()
          .slice(start)
          .filter((entry) => entry.name === 'Claude' && entry.args.includes('auth')).length,
        1,
      )
      const mac = profileInfo('Codex')
      accountProfile('Codex', 'select', '')
      setConnected('Codex', false)
      accountProfile('Codex', 'select', mac.activeProfile)
      const isolated = await providerStatus(false, true)
      assert.equal(isolated.Codex.identity, 'studio@example.org')
      assert.equal(isolated.Codex.profiles[0].available, false)
      assert.doesNotMatch(JSON.stringify(isolated.Codex), /home@example/)
      accountProfile('Codex', 'select', '')
      await assert.rejects(requireConnectedAccount('Codex'), /Connect/)
      setConnected('Codex', true)
      mode('api')
      await assert.rejects(requireConnectedAccount('Codex'), /Connect/)
      await assert.rejects(requireConnectedAccount('OpenAI API'), /CLI provider/)
      mode('')
    },
  )
  for (const [name, model] of [
    ['Codex', 'gpt-5.4'],
    ['Claude', 'sonnet'],
    ['Gemini', 'gemini-4-neon-high'],
  ]) {
    await t.test(name + ' receives only stdin, model, restricted flags and a temporary cwd', async () => {
      const stream = []
      const result = await ask(name, prompt, 'must not be passed', signal, model, (text) =>
        stream.push(text),
      )
      assert.equal(result, 'Answer')
      assert.deepEqual(stream, ['A', 'Answer'])
      const { args, body, cwd } = calls().at(-1)
      assert.ok(
        !args.some(
          (x) =>
            x.startsWith('service_tier=') || x.startsWith('model_reasoning_effort=') || x === '--effort',
        ),
      )
      assert.equal(args[args.indexOf('--model') + 1], model)
      assert.ok(!args.join(' ').includes('Private'))
      assert.ok(!args.join(' ').includes('must not be passed'))
      assert.ok(!calls().some((c) => c.private))
      assert.equal(existsSync(cwd), false)
      assert.match(cwd, /sorolla-turn-/)
      if (name === 'Gemini') {
        const settings = JSON.parse(args[args.indexOf('--settings') + 1])
        assert.equal(settings.useG1Credits, false)
        assert.equal(settings.modelProvider, '')
        assert.equal(settings.toolPermission, 'strict')
        assert.ok(settings.permissions.deny.includes('command(*)'))
        assert.deepEqual(JSON.parse(body), {
          event: 'user',
          message: { content: prompt },
        })
      } else assert.equal(body, prompt)
      if (name === 'Claude') {
        assert.equal(args[args.indexOf('--tools') + 1], '')
        assert.ok(args.includes('--safe-mode') && args.includes('--strict-mcp-config'))
      }
      if (name === 'Codex')
        assert.ok(
          args.includes('read-only') &&
            args.includes('--ignore-user-config') &&
            args.includes('--ephemeral'),
        )
    })
  }
  await t.test(
    'Codex attaches only private temporary copies and removes them after completion',
    async () => {
      const before = calls().length
      assert.equal(await ask('Codex', prompt, 'unused', signal, '', undefined, refs), 'Answer')
      const probes = calls().slice(before)
      const turn = probes.pop()
      assert.deepEqual(
        probes.map(({ args }) => args.join(' ')),
        ['--version', 'login status'],
      )
      assert.ok(probes.every((probe) => !probe.images.length && !probe.body))
      assert.deepEqual(
        turn.images.map((f) => f.data),
        [png, jpeg],
      )
      assert.ok(turn.images.every((f) => f.mode === 0o600 && !existsSync(f.path)))
      assert.equal(existsSync(turn.cwd), false)
      assert.equal(turn.body, prompt)
      assert.equal(turn.args.at(-1), '-')
      assert.ok(turn.args.includes('view_image') && turn.args.includes('read-only'))
      assert.equal(await ask('Codex', prompt, '', signal), 'Answer')
      assert.deepEqual(calls().at(-1).images, [])
      assert.equal(fetches, 0)
    },
  )
  await t.test(
    'Claude receives a single stream-json message containing only text and explicit images',
    async () => {
      assert.equal(await ask('Claude', prompt, 'unused', signal, 'sonnet', undefined, refs), 'Answer')
      const { args, body, images } = calls().at(-1)
      assert.equal(args[args.indexOf('--input-format') + 1], 'stream-json')
      assert.equal(args[args.indexOf('--output-format') + 1], 'stream-json')
      assert.equal(args[args.indexOf('--tools') + 1], '')
      assert.equal(body.trim().split('\n').length, 1)
      assert.deepEqual(JSON.parse(body), {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } },
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } },
          ],
        },
      })
      assert.deepEqual(images, [])
      assert.ok(!args.join(' ').includes(png))
      assert.equal(fetches, 0)
    },
  )
  await t.test(
    'Unsupported image routes and malformed attachments fail before any data leaves',
    async () => {
      const before = calls().length
      await assert.rejects(ask('Gemini', prompt, 'unused', signal, '', undefined, refs), /text only/)
      for (const bad of [
        ['/etc/hosts'],
        ['https://example.test/x.jpg'],
        ['data:image/png;base64,' + jpeg],
        ['data:image/jpeg;base64,AAAA'],
        [refs[0] + '!'],
        new Array(5).fill(refs[0]),
        [refs[0] + 'A'.repeat(2097152)],
      ]) {
        for (const name of ['Codex', 'Claude', 'Gemini API'])
          await assert.rejects(ask(name, prompt, 'unused', signal, '', undefined, bad), /Attach/)
      }
      assert.equal(calls().length, before)
      assert.equal(fetches, 0)
    },
  )
  await t.test(
    'No automatic metered fallback from any CLI and no prompts sent before verified sign-in',
    async () => {
      mode('api')
      const p = await providerStatus(true)
      assert.equal(p['Gemini API'].available, true)
      const prev = calls().filter((c) => c.body).length
      for (const name of ['Claude', 'Codex', 'Gemini']) {
        assert.equal(p[name].available, false)
        await assert.rejects(ask(name, prompt, 'metered-key', signal), /API login blocked/)
      }
      assert.equal(calls().filter((c) => c.body).length, prev)
      for (const name of ['Codex', 'Claude'])
        await assert.rejects(ask(name, prompt, 'unused', signal, '', undefined, refs), /API login blocked/)
      assert.equal(calls().filter((c) => c.body).length, prev)
      assert.equal(fetches, 0)
      mode('old')
      const old = await providerStatus(false)
      assert.match(old.Claude.status, /2.1.286/)
      assert.match(old.Gemini.status, /1.5.28/)
      mode('')
    },
  )
  await t.test(
    'Exhausted subscriptions move to the next connected account once and retain the same model',
    async () => {
      for (const [name, model] of [
        ['Codex', 'gpt-6.3-astra'],
        ['Claude', 'sonnet'],
        ['Gemini', 'gemini-4-neon-high'],
      ]) {
        const next = profileInfo(name).profiles[1].id
        accountProfile(name, 'select', next)
        setConnected(name, true)
        accountProfile(name, 'select', '')
        const before = calls().length
        const switches = []
        const events = []
        mode('limit')
        assert.equal(
          await ask(
            name,
            prompt,
            '',
            signal,
            model,
            undefined,
            [],
            {},
            (e) => events.push(e),
            undefined,
            false,
            (provider, info) => switches.push([provider, info.activeProfile]),
          ),
          'Answer',
        )
        assert.deepEqual(switches, [[name, next]])
        assert.equal(profileInfo(name).activeProfile, next)
        assert.ok(events.some((e) => e.label.includes('Trying the next')))
        assert.ok(events.some((e) => e.state === 'done' && e.label.includes('Switched to the next')))
        assert.equal(await ask(name, prompt, '', signal, model), 'Answer')
        const requests = calls()
          .slice(before)
          .filter((c) => c.body)
        assert.equal(requests.length, 3)
        assert.ok(requests.every((c) => c.name === name && c.args[c.args.indexOf('--model') + 1] === model))
        assert.ok(requests.every((c) => c.body === requests[0].body))
        accountProfile(name, 'select', '')
      }
      assert.equal(fetches, 0)
      mode('')
    },
  )
  await t.test(
    'No replay for partial output, temporary throttling, disabled switching or disconnected alternatives',
    async () => {
      const limited = async (value, count) => {
        mode(value)
        const start = calls().length
        await assert.rejects(ask('Codex', prompt, '', signal, 'gpt-6.3-astra'), /usage limit/)
        assert.equal(
          calls()
            .slice(start)
            .filter((c) => c.body).length,
          count,
        )
        assert.equal(profileInfo('Codex').activeProfile, '')
        assert.equal(fetches, 0)
      }
      await limited('throttle', 1)
      await limited('partial-limit', 1)
      await limited('all-limited', 2)
      const before = calls().length
      mode('tool-limit')
      await assert.rejects(ask('Claude', prompt, '', signal, 'sonnet'), /usage limit/)
      assert.equal(
        calls()
          .slice(before)
          .filter((c) => c.body).length,
        1,
      )
      assert.equal(profileInfo('Claude').activeProfile, '')
      mode('plan-limit')
      assert.equal(await ask('Claude', prompt, '', signal, 'sonnet'), 'Answer')
      assert.equal(profileInfo('Claude').activeProfile, profileInfo('Claude').profiles[1].id)
      accountProfile('Claude', 'select', '')
      accountProfile('Codex', 'auto-switch', 'off')
      await limited('limit', 1)
      const other = profileInfo('Codex').profiles[1].id
      accountProfile('Codex', 'select', other)
      assert.equal(profileInfo('Codex').autoSwitch, false)
      setConnected('Codex', false)
      accountProfile('Codex', 'select', '')
      accountProfile('Codex', 'auto-switch', 'on')
      await limited('limit', 1)
      mode('')
    },
  )
  await t.test('Cancellation during a turn stops the process and cleans its working folder', async () => {
    mode('wait')
    const cancel = new AbortController()
    const activity = []
    await assert.rejects(
      ask(
        'Codex',
        prompt,
        '',
        cancel.signal,
        '',
        () => cancel.abort(Error('Stopped')),
        refs,
        {},
        (event) => activity.push(event),
      ),
      /Stopped/,
    )
    assert.equal(activity.at(-1).state, 'error')
    assert.equal(activity.at(-1).label, 'Request stopped')
    assert.doesNotMatch(JSON.stringify(activity), /WAIT|Private/)
    assert.equal(existsSync(calls().at(-1).cwd), false)
    mode('')
  })
  await t.test('A long Claude design is not cut off by the size of its stream envelopes', async () => {
    mode('long')
    assert.equal(await ask('Claude', prompt, '', signal), 'Answer')
    mode('')
  })
  await t.test('Rejects partial errors, unsupported CLI output and option injection', async () => {
    mode('error')
    await assert.rejects(ask('Gemini', prompt, '', signal), /usage limit/)
    mode('bad')
    await assert.rejects(ask('Codex', prompt, '', signal), /no usable answer/)
    await assert.rejects(ask('Claude', prompt, '', signal, '--dangerously-skip-permissions'), /valid model/)
    mode('')
  })
  await t.test(
    'Explicit Gemini API path sends JSON to Google alone and returns no hidden reasoning or raw errors',
    async () => {
      await assert.rejects(ask('Gemini API', prompt, '', signal), /Google AI Studio/)
      assert.equal(fetches, 0)
      let request
      globalThis.fetch = async (url, params) => {
        request = { url, params }
        return Response.json({
          modelVersion: 'gemini-3.8-flash',
          usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 4, thoughtsTokenCount: 123 },
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [{ thought: true, text: 'hidden' }, { text: 'Answer' }],
              },
            },
          ],
        })
      }
      assert.equal(await ask('Gemini API', prompt, 'mock', signal, 'gemini-3.5-flash'), 'Answer')
      assert.equal(
        request.url,
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent',
      )
      assert.equal(request.params.headers['x-goog-api-key'], 'mock')
      assert.equal(JSON.parse(request.params.body).generationConfig.thinkingConfig, undefined)
      const events = []
      assert.equal(
        await ask(
          'Gemini API',
          prompt,
          'mock',
          signal,
          'gemini-3.8-flash',
          undefined,
          [],
          { effort: 'low' },
          (e) => events.push(e),
        ),
        'Answer',
      )
      assert.deepEqual(JSON.parse(request.params.body).generationConfig.thinkingConfig, {
        thinkingLevel: 'LOW',
      })
      assert.doesNotMatch(JSON.stringify(events), /mock|hidden|Answer|123/)
      assert.equal(events.find((e) => e.kind === 'model').label, 'gemini-3.8-flash')
      assert.equal(events.find((e) => e.kind === 'usage').outputTokens, 4)
      assert.equal(request.params.redirect, 'error')
      assert.equal(JSON.parse(request.params.body).contents[0].parts[0].text, prompt)
      const count = calls().length
      assert.equal(await ask('Gemini API', prompt, 'mock', signal, '', undefined, refs), 'Answer')
      assert.deepEqual(JSON.parse(request.params.body).contents[0].parts, [
        { inlineData: { mimeType: 'image/png', data: png } },
        { inlineData: { mimeType: 'image/jpeg', data: jpeg } },
        { text: prompt },
      ])
      assert.equal(calls().length, count)
      globalThis.fetch = async () => Response.json({ error: { message: 'do not expose' } }, { status: 400 })
      const rejected = []
      await assert.rejects(
        ask(
          'Gemini API',
          prompt,
          'mock',
          signal,
          'gemini-3.8-flash',
          undefined,
          [],
          { effort: 'low' },
          (e) => rejected.push(e),
        ),
        /thinking level/,
      )
      assert.equal(rejected.at(-1).state, 'error')
      assert.doesNotMatch(JSON.stringify(rejected), /mock|expose|Private/)
      globalThis.fetch = async () => Response.json({ error: { message: 'do not expose' } }, { status: 403 })
      await assert.rejects(
        ask('Gemini API', prompt, 'mock', signal),
        (err) => err.message.includes('403') && !err.message.includes('do not expose'),
      )
    },
  )
})

test('Streamed activity counts only structural draft objects, never private content', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-output-'))
  const prev = globalThis.fetch
  t.after(() => {
    globalThis.fetch = prev
    rmSync(dir, { recursive: true, force: true })
  })
  const bundle = join(dir, 'providers.mjs')
  await build({
    entryPoints: ['desktop/providers.ts'],
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile: bundle,
  })
  const { ask } = await import(pathToFileURL(bundle))
  const key = 'private-test-key'
  function fixture(parts, finishReason = 'STOP') {
    const rows = [
      {
        modelVersion: 'gemini-3.8-flash',
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: 'hidden' },
                { functionCall: { name: 'hidden', args: { command: 'hidden' } }, text: 'hidden' },
              ],
            },
          },
        ],
      },
      ...parts.map((text) => ({ candidates: [{ content: { parts: [{ text }] } }] })),
      {
        usageMetadata: {
          promptTokenCount: 112,
          candidatesTokenCount: 16,
          cachedContentTokenCount: 33,
          thoughtsTokenCount: 713,
        },
        candidates: [{ finishReason }],
      },
    ]
    const stream = rows.map((row) => 'data: ' + JSON.stringify(row) + '\r\n\r\n').join('')
    const data = new TextEncoder().encode(stream)
    return new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < data.length; i += 7) c.enqueue(data.slice(i, i + 7))
          c.close()
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    )
  }
  function turn(parts, stop, abort = false) {
    const events = [],
      texts = [],
      control = new AbortController()
    let sent = 0
    globalThis.fetch = async (url, req) => {
      sent++
      assert.equal(
        url,
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse',
      )
      assert.equal(req.headers['x-goog-api-key'], key)
      assert.equal(req.redirect, 'error')
      return fixture(parts, stop)
    }
    const result = ask(
      'Gemini API',
      'Private context',
      key,
      control.signal,
      'gemini-3.8-flash',
      (text) => {
        texts.push(text)
        if (abort) control.abort()
      },
      [],
      {},
      (event) => events.push(event),
    )
    return { events, texts, result, sent: () => sent }
  }
  const decoy = JSON.stringify({ answer: 'Example 🔆 \\ "edits": [{},{}], "create": {"frames":[{},{}]}' })
  const start =
    decoy.slice(0, -1) + ',"create":{"kind":"slides","frames":[{"html":"private style{color:red}"}'
  const finish = ',{"html":"<div>private</div>"}]}}'
  const { events, texts, result } = turn([start, finish])
  assert.equal(await result, start + finish)
  assert.deepEqual(texts, [start, start + finish])
  assert.deepEqual(
    events.filter((e) => e.label === 'Drafting slides').map((e) => e.detail),
    [
      'Slide 1 · ' + Buffer.byteLength(start) + ' B',
      'Slide 2 · ' + Buffer.byteLength(start + finish) + ' B',
    ],
  )
  assert.equal(events.at(-1).state, 'done')
  assert.equal(events.find((e) => e.kind === 'usage')?.detail, '33 cached input')
  assert.doesNotMatch(JSON.stringify(events), /hidden|private|713|Example|color|Drafting edits/i)
  assert.doesNotMatch(JSON.stringify(texts), /hidden/)
  for (const [text, stage] of [
    [decoy, 'Writing response'],
    ['{"answer":"ok","edits":[]}', 'Writing response'],
    ['{"edits":[{"style":{"color":"red"}},{"text":"two"}]}', 'Drafting edits'],
    ['{"create":{"kind":"document","frames":[{}]}}', 'Drafting pages'],
    ['{"create":{"kind":"prototype","frames":[{}]}}', 'Drafting screens'],
    ['{"media":{"kind":"video"}}', 'Drafting media brief'],
    ['{"timeline":{"captions":[]}}', 'Drafting timeline changes'],
    ['{"motion":{"html":"<body>hidden</body>"}}', 'Writing video animation'],
    ['{"revision":{"frames":[{"id":"private"}]}}', 'Revising design'],
  ]) {
    const sample = turn([text])
    await sample.result
    assert.deepEqual(
      sample.events.filter((e) => /^(Writing|Drafting|Revising)/.test(e.label)).map((e) => e.label),
      [stage],
    )
  }
  for (const [text, stop, abort, label] of [
    [start, 'MAX_TOKENS', false, 'Request failed'],
    [key, 'STOP', false, 'Request failed'],
    [start, 'STOP', true, 'Request stopped'],
  ]) {
    const sample = turn([text], stop, abort)
    await assert.rejects(sample.result)
    assert.equal(sample.sent(), 1)
    assert.equal(sample.events.at(-1).label, label)
    assert.doesNotMatch(JSON.stringify([sample.events, sample.texts]), /private-test-key|hidden/)
  }
})
