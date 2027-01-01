import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

test('Account usage uses metadata-only interfaces and never starts a model turn', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-quota-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const outfile = join(dir, 'quota.mjs')
  await build({ entryPoints: ['desktop/quota.ts'], platform: 'node', bundle: true, format: 'esm', outfile })
  const { quotaInfo, codexIdentity } = await import(pathToFileURL(outfile))
  function mock(name, config = {}) {
    const work = mkdtempSync(join(dir, 'fixture-'))
    const binary = join(work, 'test-cli')
    const log = join(work, 'calls')
    const key = name === 'Codex' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR'
    const env = {
      HOME: dir,
      PATH: '/usr/bin:/bin',
      [key]: join(work, 'fixture-home'),
      OPENAI_API_KEY: 'fake',
      ANTHROPIC_API_KEY: 'fake',
      CLAUDE_CODE_OAUTH_TOKEN: 'fake',
      CODEX_API_KEY: 'fake',
      CODEX_BASE_URL: 'https://example.invalid',
      ANTHROPIC_BASE_URL: 'https://example.invalid',
      [name === 'Claude' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR']: 'other-provider',
    }
    writeFileSync(
      binary,
      `#!${process.execPath}
const config=${JSON.stringify(config)}
const write=value=>require('node:fs').appendFileSync(${JSON.stringify(log)},JSON.stringify(value)+'\\n')
const args=process.argv.slice(2)
write({args,cwd:process.cwd(),env:process.env})
const emit=row=>process.stdout.write(JSON.stringify(row)+'\\n')
if (args[0]==='--version') {
  console.log(config.version || '2.1.312 (Claude Code)')
  process.exit(0)
}
if (config.hang) setInterval(()=>{},1000)
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  const row=JSON.parse(line)
  write({row})
  if (config.hang) return
  if (config.invalid) return process.stdout.write('malformed response\\n')
  if (row.method==='initialize') {
    emit({method:'irrelevant/status',params:{data:'not-for-ui'}})
    emit({id:1,result:{userAgent:'test'}})
  }
  if (row.method==='account/read')
    emit({id:2,result:{account:config.account || {type:'chatgpt',email:'studio@example.org',private:'not-for-ui'}}})
  if (row.method==='account/rateLimits/read') {
    if(config.error) return emit({id:3,error:{message:'not-for-ui'}})
    emit({id:3,result:config.result})
  }
  if (row.type==='control_request') {
    emit({type:'control_response',response:{request_id:'other',subtype:'success',response:{}}})
    emit({type:'control_response',response:{request_id:'usage',subtype:'success',response:config.result}})
  }
})
`,
      { mode: 0o700 },
    )
    return {
      get: (profile) => quotaInfo(name, binary, profile ? { ...env, [key]: join(work, profile) } : env),
      identity: () => codexIdentity(binary, env, AbortSignal.timeout(3000)),
      calls: () =>
        readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((l) => JSON.parse(l)),
      verify: (call) => {
        assert.equal(existsSync(call.cwd), false)
        assert.equal(call.env[key], env[key])
        assert.equal(call.env.HOME, dir)
        assert.doesNotMatch(JSON.stringify(call.env), /fake|other-provider|example\.invalid/)
      },
    }
  }

  await t.test(
    'Inactive Codex accounts are checked without requesting limits or refreshing tokens',
    async () => {
      const cli = mock('Codex')
      assert.deepEqual(await cli.identity(), { identity: 'studio@example.org' })
      const [call, ...wire] = cli.calls()
      cli.verify(call)
      assert.deepEqual(
        wire.map(({ row }) => row.method),
        ['initialize', 'initialized', 'account/read'],
      )
      assert.deepEqual(wire.at(-1).row.params, { refreshToken: false })
    },
  )
  await t.test(
    'Codex chooses the main allowance, converts Unix seconds and used percent, and caches by profile',
    async () => {
      const cli = mock('Codex', {
        result: {
          rateLimitsByLimitId: {
            codex: {
              limitId: 'codex',
              primary: { windowDurationMins: 300, usedPercent: 35, resetsAt: 1810000000 },
              secondary: { windowDurationMins: 10080, usedPercent: 100, resetsAt: null },
              individualLimit: { limit: 'unlimited', remainingPercent: 100 },
            },
          },
          rateLimits: { limitId: 'other', primary: { usedPercent: 17 } },
          credits: { balance: 'private' },
        },
      })
      const expected = {
        identity: 'studio@example.org',
        quota: [
          { label: '5 hours', remaining: 65, resetAt: 1810000000000 },
          { label: 'Weekly', remaining: 0 },
        ],
      }
      assert.deepEqual(await Promise.all([cli.get(), cli.get()]), [expected, expected])
      assert.deepEqual(await cli.get(), expected)
      const [call, ...wire] = cli.calls()
      cli.verify(call)
      assert.deepEqual(call.args.slice(0, 2), ['app-server', '--stdio'])
      for (const flag of ['plugins', 'hooks', 'apps', 'shell_tool'])
        assert.equal(call.args[call.args.indexOf(flag) - 1], '--disable')
      assert.ok(call.args.includes('mcp_servers={}'))
      assert.deepEqual(
        wire.map(({ row }) => row.method),
        ['initialize', 'initialized', 'account/read', 'account/rateLimits/read'],
      )
      assert.deepEqual(wire[2].row.params, { refreshToken: false })
      await cli.get('other-profile')
      assert.equal(cli.calls().filter((c) => c.args).length, 2)
    },
  )
  await t.test(
    'Codex legacy windows preserve real caps, discard invalid values and avoid guessing durations',
    async () => {
      const cli = mock('Codex', {
        result: {
          rateLimits: {
            primary: { usedPercent: 0 },
            secondary: { usedPercent: '4' },
            individualLimit: { limit: '23.5', remainingPercent: 67, resetsAt: 1810000000 },
          },
        },
      })
      assert.deepEqual((await cli.get()).quota, [
        { label: 'Primary', remaining: 100 },
        { label: 'Spend limit', remaining: 67, resetAt: 1810000000000 },
      ])
      const other = mock('Codex', {
        result: { rateLimits: { limitId: 'other', primary: { usedPercent: 5 } } },
      })
      assert.deepEqual(await other.get(), { identity: 'studio@example.org' })
    },
  )
  await t.test('Codex stops before querying quotas on API sessions and withholds raw errors', async () => {
    const cli = mock('Codex', { account: { type: 'apiKey', email: 'ignore@example.org' } })
    assert.deepEqual(await cli.get(), {})
    assert.equal(cli.calls().at(-1).row.method, 'account/read')
    assert.deepEqual(await mock('Codex', { error: true }).get(), { identity: 'studio@example.org' })
    assert.deepEqual(await mock('Codex', { invalid: true }).get(), {})
    assert.deepEqual(
      await mock('Codex', {
        account: { type: 'chatgpt', email: 'bad\nname@example.org' },
        error: true,
      }).get(),
      {},
    )
  })
  await t.test(
    'Claude SDK control request skips transcript analysis, ignores paid overages, and uses ISO resets',
    async () => {
      const cli = mock('Claude', {
        result: {
          rate_limits_available: true,
          rate_limits: {
            five_hour: { utilization: 17.5, resets_at: '2027-01-01T10:00:00+02:00' },
            seven_day: { utilization: 100, resets_at: null },
            seven_day_sonnet: { utilization: 201 },
            extra_usage: { utilization: 10 },
            model_scoped: [
              { display_name: 'Opus 4.7', utilization: 7 },
              { display_name: 'private', utilization: 2 },
            ],
          },
        },
      })
      assert.deepEqual(await cli.get(), {
        quota: [
          { label: '5 hours', remaining: 82.5, resetAt: Date.UTC(2027, 0, 1, 8) },
          { label: 'Weekly', remaining: 0 },
          { label: 'Opus 4.7', remaining: 93 },
        ],
      })
      const [version, call, ...wire] = cli.calls()
      assert.deepEqual(version.args, ['--version'])
      cli.verify(version)
      cli.verify(call)
      for (const flag of [
        '--safe-mode',
        '--restricted',
        '--strict-mcp-config',
        '--no-session-persistence',
        '--disable-slash-commands',
      ])
        assert.ok(call.args.includes(flag))
      assert.equal(call.args[call.args.indexOf('--tools') + 1], '')
      assert.deepEqual(wire, [
        {
          row: {
            type: 'control_request',
            request_id: 'usage',
            request: { subtype: 'get_usage', skip_behaviors: true },
          },
        },
      ])
    },
  )
  await t.test('Unsupported or unavailable Claude usage stays absent', async () => {
    const old = mock('Claude', { version: '2.1.311' })
    assert.deepEqual(await old.get(), {})
    assert.equal(old.calls().length, 1)
    const unsupported = mock('Claude', {
      result: { rate_limits_available: false, rate_limits: { five_hour: { utilization: 1 } } },
    })
    assert.deepEqual(await unsupported.get(), {})
    assert.deepEqual(await unsupported.get(), {})
    assert.equal(unsupported.calls().length, 3)
  })
  await t.test('A hung CLI is stopped and its temporary directory removed', { timeout: 6000 }, async () => {
    const cli = mock('Codex', { hang: true })
    assert.deepEqual(await cli.get(), {})
    cli.verify(cli.calls()[0])
  })
})
