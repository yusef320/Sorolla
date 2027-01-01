import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
test('account setup invokes only fixed login commands, with a quoted executable and no API keys', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-login-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const mod = join(dir, 'login.mjs')
  await build({
    entryPoints: ['desktop/login.ts'],
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile: mod,
  })
  const { loginScript } = await import(pathToFileURL(mod))
  const cli = join(dir, "Provider's CLI")
  writeFileSync(cli, '#!/bin/zsh -f\nprint -- "$*|$OPENAI_API_KEY|$ANTHROPIC_API_KEY|$GEMINI_API_KEY"\n', {
    mode: 0o700,
  })
  const command = join(dir, 'Test.command')
  for (const name of ['Claude', 'Codex', 'Gemini']) {
    writeFileSync(command, loginScript(name, cli))
    const output = execFileSync('/bin/zsh', ['-f', command], {
      env: {
        HOME: dir,
        PATH: '/usr/bin:/bin',
        GEMINI_API_KEY: 'probe',
        ANTHROPIC_API_KEY: 'probe',
        OPENAI_API_KEY: 'probe',
      },
      encoding: 'utf8',
    })
    assert.equal(output.split('\n')[0], (name === 'Claude' ? 'auth login' : 'login') + '|||')
  }
  assert.throws(() => loginScript('Gemini API', cli))
})

// A stand-in for the official tool. It records each call and keeps its version
// and sign-in in plain files, so no real account or network is involved.
const fake = `#!/bin/sh
dir="$(dirname "$0")"
echo "$*" >> "$dir/calls"
case "$*" in
  --version) cat "$dir/version" ;;
  *"auth status --json"*)
    if [ -f "$dir/in" ]; then echo '{"loggedIn":true,"authMethod":"claude.ai","email":"a@example.test"}'
    else echo '{"loggedIn":false}'; exit 1; fi ;;
  "auth login") if [ -f "$dir/slow" ]; then sleep 30; else touch "$dir/in"; fi ;;
esac
`
test('Connect sets up its own copy, signs in and reconnects by itself, and Disconnect leaves the CLI signed in', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-connect-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cli = join(dir, 'claude')
  writeFileSync(cli, fake, { mode: 0o700 })
  writeFileSync(join(dir, 'version'), '2.1.284')
  const original = { ...process.env }
  process.env.SOROLLA_CLAUDE = cli
  process.env.PATH = dir + ':' + process.env.PATH
  const { fetch } = globalThis
  t.after(() => {
    process.env = original
    globalThis.fetch = fetch
  })
  // The packaged stand-in keeps its state beside the old one.
  mkdirSync(join(dir, 'package'))
  writeFileSync(join(dir, 'package/claude'), fake.replace('"$(dirname "$0")"', JSON.stringify(dir)))
  execFileSync('/usr/bin/tar', ['-czf', join(dir, 'tool.tgz'), '-C', dir, 'package'])
  const archive = readFileSync(join(dir, 'tool.tgz'))
  const mod = join(dir, 'connect.mjs')
  await build({
    stdin: {
      contents:
        "export * from './desktop/login'; export * from './desktop/account-profiles'; export * from './desktop/tools'; export { inspect, ask } from './desktop/providers'",
      resolveDir: process.cwd(),
    },
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile: mod,
  })
  const app = await import(pathToFileURL(mod))
  app.setProfileRoot(join(dir, 'Accounts'))
  const calls = () => readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n')
  const count = (name) => calls().filter((line) => line === name).length

  app.setToolRoot(join(dir, 'Tools'))
  const pinned = app.pins.Claude[process.arch === 'arm64' ? 'arm64' : 'x64']
  const urls = []
  let body = archive
  globalThis.fetch = async (url) => {
    urls.push(url)
    return new Response(body, { headers: { 'content-length': String(body.length) } })
  }
  assert.equal((await app.inspect('Claude')).outdated, true)
  await assert.rejects(app.connect('Claude'), /SOROLLA_CLAUDE override/)
  assert.equal(urls.length, 0)
  delete process.env.SOROLLA_CLAUDE
  await assert.rejects(app.connect('Claude'), /did not match the official release/)
  assert.equal(count('auth login'), 0)
  assert.deepEqual(readdirSync(join(dir, 'Tools/Claude')), [], 'a mismatched download leaves nothing')

  pinned.integrity = createHash('sha512').update(archive).digest('base64')
  globalThis.fetch = async () => {
    throw TypeError('offline')
  }
  await assert.rejects(app.connect('Claude'), /Check your connection/)
  const seen = []
  globalThis.fetch = async (url) => {
    urls.push(url)
    writeFileSync(join(dir, 'version'), app.pins.Claude.version)
    return new Response(body, { headers: { 'content-length': String(body.length) } })
  }
  assert.equal(await app.connect('Claude', (fraction) => seen.push(fraction)), 'connected')
  assert.equal(seen.at(-1), 1)
  assert.ok(urls.every((url) => url === pinned.url && url.startsWith('https://registry.npmjs.org/')))
  assert.equal(
    app.managedTool('Claude'),
    join(dir, 'Tools/Claude', app.pins.Claude.version, 'package/claude'),
  )
  assert.equal(count('auth login'), 1)
  assert.equal((await app.inspect('Claude')).available, true)

  app.setConnected('Claude', false)
  const before = calls().length
  const off = await app.inspect('Claude')
  assert.deepEqual([off.available, off.disconnected], [false, true])
  await assert.rejects(
    app.ask('Claude', 'Hello', '', new AbortController().signal),
    /Disconnected in Sorolla/,
  )
  assert.equal(calls().length, before, 'a disconnected account is never contacted')
  assert.ok(existsSync(join(dir, 'in')), 'the CLI stays signed in')

  assert.equal(await app.connect('Claude'), 'connected')
  assert.equal(count('auth login'), 1, 'reconnecting needs no second sign-in')
  assert.equal(urls.length, 2, 'the tool is downloaded once')
  assert.ok(!calls().some((line) => line.includes('logout')))

  rmSync(join(dir, 'in'))
  writeFileSync(join(dir, 'slow'), '')
  const waiting = app.connect('Claude')
  waiting.catch(() => {})
  while (count('auth login') < 2) await new Promise((resolve) => setTimeout(resolve, 20))
  await assert.rejects(app.connect('Codex'), /Finish or cancel/)
  app.cancelLogin('Claude')
  await assert.rejects(waiting, /canceled/)

  writeFileSync(join(dir, 'Accounts', 'disconnected.json'), 'broken')
  assert.ok(app.isDisconnected('Claude') && app.isDisconnected('OpenCode'), 'unreadable choices stay off')
  app.setConnected('Claude', true)
  assert.ok(!app.isDisconnected('Claude'))
  assert.throws(() => app.setConnected('OpenAI API', false))
})
