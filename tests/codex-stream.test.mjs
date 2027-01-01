import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

test('Codex design turns use private app-server streams', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-progress-'))
  const original = { ...process.env }
  t.after(() => {
    process.env = original
    rmSync(dir, { recursive: true, force: true })
  })
  const log = join(dir, 'log')
  const binary = join(dir, 'codex')
  const mode = join(dir, 'mode')
  const model = 'gpt-6.3-astra'
  const note = 'I’m revising the five slides about Berlin.'
  const prompt =
    "You are Sorolla's design assistant.\n" +
    JSON.stringify({
      active: 'deck',
      designs: [
        { id: 'other', kind: 'free', frames: [{ id: 'a' }] },
        { id: 'deck', kind: 'slides', frames: 'abcde'.split('').map((id) => ({ id })) },
      ],
    })
  const answer =
    '{"answer":"Updated","revision":{"design":"deck","frames":[{"id":"c","html":"private markup"},{"id":"a"}]}}'
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'
  process.env.HOME = process.env.CODEX_HOME = dir
  process.env.SOROLLA_CODEX = binary
  process.env.OPENAI_API_KEY = 'do-not-forward'
  writeFileSync(join(dir, 'auth.json'), 'fake')
  writeFileSync(join(dir, 'config.toml'), 'private')
  writeFileSync(
    binary,
    `#!${process.execPath}
const fs=require('node:fs'),path=require('node:path')
const args=process.argv.slice(2),mode=fs.readFileSync(${JSON.stringify(mode)},'utf8')
const log=x=>fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(x)+'\\n')
const emit=x=>console.log(JSON.stringify(x))
if(args[0]==='--version'){console.log('codex-cli 0.179.0');return}
if(args[0]==='login'){console.error('Logged in using ChatGPT');return}
if(args[0]==='exec'){
 log({fallback:true})
 fs.readFileSync(0)
 emit({type:'item.completed',item:{type:'agent_message',text:'Fallback'}})
 return
}
const home=process.env.CODEX_HOME
log({args,cwd:process.cwd(),home,link:fs.readlinkSync(path.join(home,'auth.json')),config:fs.existsSync(path.join(home,'config.toml')),api:process.env.OPENAI_API_KEY})
const delay=()=>new Promise(r=>setTimeout(r,240))
const post=(method,params)=>emit({method,params:{threadId:'lead',...params}})
const item=(type,data)=>post('item/'+type,{item:data})
require('node:readline').createInterface({input:process.stdin}).on('line',async line=>{
 const {id,method,params}=JSON.parse(line)
 if(method==='initialize'){
   log({method,params})
   emit({id,result:{}})
 }
 if(method==='account/read')emit({id,result:{account:{type:'chatgpt'}}})
 if(method==='thread/start'){
   log({method,params})
   if(mode==='startup')return emit({id,error:{message:'unavailable'}})
   emit({id,result:{thread:{id:'lead',ephemeral:true},model:params.model,modelProvider:'openai',sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never'}})
 }
 if(method!=='turn/start')return
 log({method,params})
 emit({id,result:{turn:{id:'turn'}}})
 post('turn/started',{turn:{id:'turn'}})
 post('item/completed',{threadId:'child',item:{type:'agentMessage',text:'private child answer'}})
 post('item/reasoning/textDelta',{itemId:'reason',delta:'private reasoning'})
 post('item/reasoning/summaryTextDelta',{itemId:'reason',summaryIndex:0,delta:'Checking '})
 item('completed',{type:'reasoning',id:'reason',summary:['Checking the layout'],content:['private reasoning']})
 item('completed',{type:'agentMessage',id:'note',phase:'commentary',text:${JSON.stringify(note)}})
 item('completed',{type:'agentMessage',id:'bad',phase:'commentary',text:'{"private":"markup"}'})
 post('turn/plan/updated',{plan:[{status:'completed',step:'private plan'}]})
 const worker={type:'collabAgentToolCall',id:'spawn',tool:'spawnAgent',receiverThreadIds:['worker'],senderThreadId:'lead',prompt:'[Task: Check contrast] private task'}
 item('started',worker)
 item('completed',{...worker,agentsStates:{worker:{status:'completed',message:'Review complete'}}})
 const msg={type:'agentMessage',phase:'final_answer',id:'draft'}
 item('started',msg)
 const part=${JSON.stringify(answer)}.split('private')[0]
 post('item/agentMessage/delta',{itemId:'draft',delta:part})
 if(mode==='disconnect')return process.exit(1)
 if(mode==='wait')return
 await delay()
 post('item/agentMessage/delta',{itemId:'draft',delta:'incomplete markup"},{"id":"a"}]}}'})
 item('completed',{...msg,text:${JSON.stringify(answer)}})
 post('thread/tokenUsage/updated',{tokenUsage:{total:{inputTokens:123,cachedInputTokens:80,outputTokens:24}}})
 post('turn/completed',{turn:{id:'turn',status:'completed'}})
})
`,
    { mode: 0o700 },
  )
  const file = join(dir, 'providers.mjs')
  await build({
    entryPoints: ['desktop/providers.ts'],
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile: file,
  })
  const { ask } = await import(pathToFileURL(file))
  const run = (behavior) => {
    writeFileSync(mode, behavior)
    writeFileSync(log, '')
    const events = [],
      texts = [],
      control = new AbortController()
    const result = ask(
      'Codex',
      prompt,
      '',
      control.signal,
      model,
      (value) => {
        texts.push(value)
        if (behavior === 'wait') control.abort(Error('Stopped'))
      },
      [png],
      { effort: 'low', fast: true },
      (e) => events.push(e),
      undefined,
      true,
    )
    return {
      result,
      events,
      texts,
      calls: () =>
        readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((l) => JSON.parse(l)),
    }
  }
  await t.test(
    'streamed slide progress precedes the authoritative reply and ignores private content',
    async () => {
      const { result, events, texts, calls } = run('ok')
      assert.equal(await result, answer)
      const [launch, init, thread, turn] = calls()
      assert.equal(init.method, 'initialize')
      assert.equal(init.params.clientInfo.version, JSON.parse(readFileSync('package.json', 'utf8')).version)
      assert.equal(launch.args[0], 'app-server')
      for (const flag of [
        'shell_tool',
        'apps',
        'plugins',
        'hooks',
        'view_image',
        'image_generation',
        'browser_use',
      ])
        assert.equal(launch.args[launch.args.indexOf(flag) - 1], '--disable')
      assert.ok(!launch.config && !launch.api && !launch.args.join(' ').includes('deck'))
      assert.equal(launch.link, join(dir, 'auth.json'))
      assert.ok(!existsSync(launch.cwd) && !existsSync(launch.home))
      assert.equal(readFileSync(launch.link, 'utf8'), 'fake')
      assert.equal(thread.params.ephemeral, true)
      assert.equal(thread.params.sandbox, 'read-only')
      assert.equal(thread.params.approvalPolicy, 'never')
      assert.equal(thread.params.model, model)
      assert.equal(thread.params.serviceTier, 'fast')
      assert.equal(turn.params.summary, 'auto')
      assert.equal(turn.params.effort, 'low')
      assert.deepEqual(turn.params.input, [
        { type: 'text', text: prompt },
        { type: 'image', url: png },
      ])
      assert.equal(texts[0], answer.split('private')[0])
      assert.equal(texts.at(-1), answer)
      assert.deepEqual(
        events.filter((e) => e.kind === 'commentary').map((e) => e.label),
        [note],
      )
      assert.equal(events.findLast((e) => e.kind === 'thought').label, 'Checking the layout')
      assert.equal(events.findLast((e) => e.worker).worker.report, 'Review complete')
      assert.ok(events.some((e) => e.label === 'Planning' && e.detail === '1 of 1 tasks complete'))
      assert.ok(events.some((e) => e.label === 'Revising design' && e.detail.startsWith('Slide 3 of 5')))
      assert.ok(events.some((e) => e.label === 'Revising design' && e.detail.startsWith('Slide 1 of 5')))
      assert.ok(
        events.some(
          (e) =>
            e.kind === 'usage' &&
            e.inputTokens === 123 &&
            e.outputTokens === 24 &&
            e.detail === '80 cached input',
        ),
      )
      assert.doesNotMatch(JSON.stringify(events), /private|markup|incomplete/)
    },
  )
  await t.test('an unsupported handshake falls back before sending any design', async () => {
    const { result, calls } = run('startup')
    assert.equal(await result, 'Fallback')
    assert.ok(!calls().some((c) => c.method === 'turn/start'))
  })
  for (const mode of ['wait', 'disconnect'])
    await t.test(mode + ' never replays submitted work', async () => {
      const { result, calls } = run(mode)
      await assert.rejects(result, mode === 'wait' ? /Stopped/ : /no usable answer|network|disconnect/)
      assert.equal(calls().filter((c) => c.method === 'turn/start').length, 1)
      assert.ok(!calls().some((c) => c.fallback))
      assert.ok(!existsSync(calls()[0].home))
    })
})
