import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const defaults = { profiles: [{ id: '', name: 'Default' }], activeProfile: '' }
const harnesses = ['Codex', 'Claude', 'Gemini', 'Copilot', 'OpenCode', 'Vibe']

test('Named CLI profiles isolate sign-ins without inspecting or changing credentials', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-test-accounts-'))
  const root = join(dir, "Accounts' $(touch injected)")
  const bundle = join(dir, 'profiles.mjs')
  const original = { ...process.env }
  t.after(() => {
    process.env = original
    rmSync(dir, { recursive: true, force: true })
  })
  process.env.HOME = dir
  process.env.CODEX_HOME = join(dir, 'default-codex')
  process.env.CLAUDE_CONFIG_DIR = join(dir, 'default-claude')
  process.env.XDG_DATA_HOME = join(dir, 'default-data')
  await build({
    stdin: {
      contents: `export * from './desktop/account-profiles';export * from './desktop/login'`,
      resolveDir: process.cwd(),
    },
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile: bundle,
  })
  const load = (session) => import(pathToFileURL(bundle).href + '?session=' + session)
  const {
    setProfileRoot,
    profileInfo,
    profileEnv,
    accountProfile,
    loginScript,
    withProfile,
    isDisconnected,
    setConnected,
  } = await load(1)
  await t.test('defaults and unsupported providers create no on-disk files', () => {
    for (const name of harnesses) {
      assert.deepEqual(profileInfo(name), defaults)
      assert.deepEqual(profileEnv(name), {})
    }
    assert.throws(() => setProfileRoot('../sample'))
    setProfileRoot(root)
    assert.deepEqual(profileInfo('Codex'), defaults)
    for (const name of ['Gemini API', 'OpenAI API', 'Anthropic API', '../Codex', '__proto__']) {
      assert.throws(() => accountProfile(name, 'create', 'A'))
      assert.deepEqual(profileEnv(name), {})
    }
    assert.ok(!existsSync(root))
  })
  let first, second, claude
  await t.test(
    'a newly selected profile has its own empty directory and metadata survives restart',
    async () => {
      accountProfile('Codex', 'create', '  Studio  ')
      first = profileInfo('Codex').activeProfile
      assert.deepEqual(profileInfo('Codex').profiles, [...defaults.profiles, { id: first, name: 'Studio' }])
      assert.deepEqual(profileEnv('Codex'), { CODEX_HOME: join(root, 'Codex', first) })
      assert.deepEqual(profileEnv('Claude'), {})
      accountProfile('Claude', 'create', 'Studio')
      claude = profileInfo('Claude').activeProfile
      accountProfile('Codex', 'create', "Private's $(touch injected)")
      second = profileInfo('Codex').activeProfile
      assert.equal(new Set([first, second, claude]).size, 3)
      const fresh = await load(2)
      fresh.setProfileRoot(root)
      assert.equal(fresh.profileInfo('Codex').activeProfile, second)
      assert.deepEqual(fresh.profileEnv('Claude'), { CLAUDE_CONFIG_DIR: join(root, 'Claude', claude) })
      for (const [name, id] of [
        ['Codex', first],
        ['Codex', second],
        ['Claude', claude],
      ]) {
        const privateDir = join(root, name, id)
        assert.deepEqual(readdirSync(privateDir), [])
        assert.equal(statSync(privateDir).mode & 0o777, 0o700)
        assert.equal(statSync(join(root, name, 'profiles.json')).mode & 0o777, 0o600)
      }
      assert.equal(process.env.CODEX_HOME, join(dir, 'default-codex'))
      assert.equal(process.env.CLAUDE_CONFIG_DIR, join(dir, 'default-claude'))
    },
  )
  await t.test(
    'duplicate names, malformed values, traversal, removal and cross-provider IDs fail safely',
    () => {
      const before = profileInfo('Codex')
      for (const name of [
        '  ',
        'default',
        'Mac sign-in',
        'STUDIO',
        '\nwork',
        'hello\u0000',
        'x'.repeat(49),
        null,
        {},
      ])
        assert.throws(() => accountProfile('Codex', 'create', name))
      for (const value of [claude, '../other', null, {}])
        assert.throws(() => accountProfile('Codex', 'select', value))
      assert.throws(() => accountProfile('Codex', 'remove', second), /unavailable/)
      assert.throws(() => accountProfile('Codex', 'delete', second))
      assert.deepEqual(profileInfo('Codex'), before)
      assert.ok(existsSync(join(root, 'Codex', second)))
    },
  )
  await t.test(
    'fixed interactive commands run with only the selected app environment and safely quoted paths',
    () => {
      const executable = join(dir, "Provider's $(touch injected)")
      writeFileSync(
        executable,
        `#!${process.execPath}
      const {CODEX_HOME, CLAUDE_CONFIG_DIR, XDG_DATA_HOME, OPENCODE_DISABLE_PROJECT_CONFIG, OPENCODE_DISABLE_CLAUDE_CODE, OPENCODE_DISABLE_MODELS_FETCH}=process.env
      console.log(JSON.stringify({args:process.argv.slice(2),CODEX_HOME,CLAUDE_CONFIG_DIR,XDG_DATA_HOME,OPENCODE_DISABLE_PROJECT_CONFIG,OPENCODE_DISABLE_CLAUDE_CODE,OPENCODE_DISABLE_MODELS_FETCH,leaked:Object.values(process.env).includes('secret-fixture')}))
    `,
        { mode: 0o700 },
      )
      const file = join(dir, 'login.command')
      const invoke = (name) => {
        const script = loginScript(name, executable)
        assert.doesNotMatch(script, /Private's|Studio|secret-fixture/)
        writeFileSync(file, script)
        const environment = { HOME: dir, PATH: '/usr/bin:/bin', TMPDIR: dir }
        for (const key of [
          'CODEX_HOME',
          'CLAUDE_CONFIG_DIR',
          'COPILOT_HOME',
          'XDG_DATA_HOME',
          'CLAUDE_CODE_OAUTH_TOKEN',
          'ANTHROPIC_AUTH_TOKEN',
          'ANTHROPIC_PROFILE',
          'GEMINI_API_KEY',
          'GOOGLE_APPLICATION_CREDENTIALS',
          'OPENAI_API_KEY',
          'CODEX_API_KEY',
          'CODEX_ACCESS_TOKEN',
          'OPENAI_BASE_URL',
          'GH_TOKEN',
          'GITHUB_TOKEN',
          'COPILOT_GITHUB_TOKEN',
          'GH_HOST',
          'OPENCODE_CONFIG_CONTENT',
        ])
          environment[key] = 'secret-fixture'
        const output = execFileSync('/bin/zsh', ['-f', file], {
          env: environment,
          encoding: 'utf8',
          cwd: dir,
        })
        const { leaked, ...result } = JSON.parse(output.split('\n')[0])
        assert.equal(leaked, false)
        return result
      }
      assert.deepEqual(invoke('Codex'), { args: ['login'], CODEX_HOME: join(root, 'Codex', second) })
      assert.deepEqual(invoke('Claude'), {
        args: ['auth', 'login'],
        CLAUDE_CONFIG_DIR: join(root, 'Claude', claude),
      })
      accountProfile('Codex', 'select', first)
      assert.equal(invoke('Codex').CODEX_HOME, join(root, 'Codex', first))
      accountProfile('Codex', 'select', '')
      accountProfile('Claude', 'select', '')
      assert.equal(invoke('Codex').CODEX_HOME, process.env.CODEX_HOME)
      assert.equal(invoke('Claude').CLAUDE_CONFIG_DIR, process.env.CLAUDE_CONFIG_DIR)
      assert.deepEqual(invoke('Gemini'), { args: ['login'] })
      assert.deepEqual(invoke('Vibe'), { args: ['--setup'] })
      assert.deepEqual(invoke('Copilot'), { args: ['login', '--web-flow'] })
      assert.deepEqual(invoke('OpenCode'), {
        args: ['auth', 'login', '--pure'],
        XDG_DATA_HOME: process.env.XDG_DATA_HOME,
        OPENCODE_DISABLE_PROJECT_CONFIG: 'true',
        OPENCODE_DISABLE_CLAUDE_CODE: 'true',
        OPENCODE_DISABLE_MODELS_FETCH: 'true',
      })
      assert.ok(!existsSync(join(dir, 'injected')))
      for (const name of ['__proto__', 'OpenAI API', 'Codex; echo hi', 'copilot'])
        assert.throws(() => loginScript(name, executable))
      assert.throws(() => loginScript('Codex', './codex'))
      assert.throws(() => loginScript('Claude', executable + '\n'))
    },
  )
  await t.test(
    'each CLI uses a separate login home and keeps in-flight profile choices pinned',
    async () => {
      const cli = join(dir, 'show-env')
      writeFileSync(cli, '#!' + process.execPath + '\nconsole.log(JSON.stringify(process.env))', {
        mode: 0o700,
      })
      for (const name of harnesses) {
        accountProfile(name, 'create', 'Team')
        const { activeProfile } = profileInfo(name)
        const env = profileEnv(name)
        const base = join(root, name, activeProfile)
        assert.ok(Object.values(env).includes(base))
        const command = join(dir, 'Login.command')
        writeFileSync(command, loginScript(name, cli))
        const output = execFileSync('/bin/zsh', ['-f', command], {
          env: { HOME: dir, TMPDIR: dir, VIBE_HOME: 'inherited', COPILOT_HOME: 'inherited' },
          encoding: 'utf8',
        })
        const child = JSON.parse(output.split('\n')[0])
        assert.ok(!Object.values(child).includes('inherited'))
        for (const [key, value] of Object.entries(env)) assert.equal(child[key], value)
        if (name === 'Gemini') assert.equal(child.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, '1')
        if (name === 'Vibe') {
          assert.equal(child.VIBE_TOKEN_STORE, 'file')
          assert.equal(child.VIBE_TEST_DISABLE_KEYRING, '1')
        }
        const pending = withProfile(name, async () => {
          await Promise.resolve()
          return profileEnv(name)
        })
        accountProfile(name, 'select', '')
        assert.deepEqual(profileEnv(name), {})
        assert.deepEqual(await pending, env)
        accountProfile(name, 'select', activeProfile)
        const restarted = await load('restart-' + name)
        restarted.setProfileRoot(root)
        assert.deepEqual(restarted.profileEnv(name), env)
        accountProfile(name, 'select', '')
      }
    },
  )
  await t.test('missing, linked and malformed profile storage never redirects requests', () => {
    accountProfile('Vibe', 'create', 'Private')
    symlinkSync(dir, profileEnv('Vibe').VIBE_HOME)
    assert.throws(() => profileEnv('Vibe'), /verify/)
    accountProfile('Vibe', 'select', '')
    accountProfile('Codex', 'select', first)
    const path = join(root, 'Codex', first)
    renameSync(path, path + '-moved')
    assert.throws(() => profileEnv('Codex'), /missing/)
    symlinkSync(join(root, 'Claude', claude), path)
    assert.throws(() => profileEnv('Codex'), /verify/)
    assert.throws(() => loginScript('Codex', join(dir, 'fake-cli')), /verify/)
    accountProfile('Codex', 'select', '')
    const index = join(root, 'Codex', 'profiles.json')
    const metadata = JSON.parse(readFileSync(index, 'utf8'))
    metadata.activeProfile = '../Claude'
    writeFileSync(index, JSON.stringify(metadata))
    assert.throws(() => profileInfo('Codex'), /verify/)
    assert.throws(() => profileEnv('Codex'), /verify/)
    assert.throws(() => accountProfile('Codex', 'create', 'New profile'), /verify/)
    assert.deepEqual(profileEnv('Claude'), {})
  })
  await t.test('disconnect applies to one account and legacy disabled harnesses remain disabled', () => {
    accountProfile('Claude', 'select', claude)
    setConnected('Claude', false)
    assert.ok(isDisconnected('Claude'))
    accountProfile('Claude', 'select', '')
    assert.ok(!isDisconnected('Claude'))
    writeFileSync(join(root, 'disconnected.json'), '["Claude"]')
    assert.ok(isDisconnected('Claude'))
    setConnected('Claude', true)
    assert.ok(!isDisconnected('Claude'))
    accountProfile('Claude', 'select', claude)
    assert.ok(isDisconnected('Claude'))
  })
})
