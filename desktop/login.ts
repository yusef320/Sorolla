import { execFile } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { trackTempDir, untrackTempDir } from './process'
import { executable, inspectHarness, run } from './providers'
import { profileEnv, setConnected, withProfile } from './account-profiles'
import { canInstall, installTool } from './tools'
import { harnessLabel } from '../src/provider-options'

const open = promisify(execFile)
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
const commands = {
  Claude: 'auth login',
  Codex: 'login',
  Gemini: 'login',
  Copilot: 'login --web-flow',
  OpenCode: 'auth login --pure',
  Vibe: '--setup',
}
function validate(name: string): asserts name is keyof typeof commands {
  if (typeof name !== 'string' || !Object.hasOwn(commands, name))
    throw Error('Choose a subscription provider.')
}

// Terminal can have different credentials and shell startup settings from the
// desktop app. Start the fixed login command with a fresh environment and the
// same CLI home used for account checks. No token, prompt or profile label
// belongs in the temporary script.
export function loginScript(name: string, path: string) {
  validate(name)
  if (typeof path !== 'string' || !isAbsolute(path) || /[\r\n\0]/.test(path))
    throw Error('Choose an installed CLI.')
  const env = profileEnv(name)
  const directory =
    name === 'Codex'
      ? 'CODEX_HOME'
      : name === 'Claude'
        ? 'CLAUDE_CONFIG_DIR'
        : name === 'OpenCode'
          ? 'XDG_DATA_HOME'
          : undefined
  if (directory && !env[directory] && process.env[directory]) env[directory] = process.env[directory]
  if (name === 'OpenCode') {
    env.OPENCODE_DISABLE_PROJECT_CONFIG = 'true'
    env.OPENCODE_DISABLE_CLAUDE_CODE = 'true'
    env.OPENCODE_DISABLE_MODELS_FETCH = 'true'
  }
  const login = [
    '/usr/bin/env -i',
    ...(env.HOME ? [] : ['"HOME=$HOME"']),
    '"USER=$USER" "LOGNAME=$LOGNAME" "TERM=$TERM" "LANG=$LANG" "TMPDIR=$TMPDIR"',
    quote('PATH=' + [dirname(path), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].join(':')),
    ...Object.entries(env).map(([key, value]) => quote(key + '=' + value)),
    quote(path),
    commands[name],
  ].join(' ')
  return [
    '#!/bin/zsh -f',
    'cd -- "${0:h}" || exit 1',
    'umask 077',
    login +
      ' || { printf "\\nSign-in was interrupted. In Sorolla, choose Connect to try again.\\n"; exit 1; }',
    'printf "\\nReturn to Sorolla to check your sign-in.\\n"',
  ].join('\n')
}
// These CLIs support browser sign-in without a terminal or a device code.
const inBrowser = (name: string): name is 'Claude' | 'Codex' | 'Copilot' =>
  name === 'Claude' || name === 'Codex' || name === 'Copilot'
let active: { name: string; control: AbortController } | undefined

export function cancelLogin(name?: string) {
  if (active && (!name || active.name === name)) active.control.abort(Error('Sign-in canceled.'))
}

export function requireLoginIdle(name?: string) {
  if (active && (!name || active.name === name))
    throw Error('Finish or cancel the sign-in to ' + active.name + ' first.')
}

/** Returns 'terminal' when the remaining steps are in a Terminal window. */
export async function connect(
  name: string,
  progress?: (fraction: number) => void,
): Promise<'connected' | 'terminal'> {
  validate(name)
  return withProfile(name, () => connectProfile(name, progress))
}

async function connectProfile(
  name: keyof typeof commands,
  progress?: (fraction: number) => void,
): Promise<'connected' | 'terminal'> {
  requireLoginIdle()
  const control = new AbortController()
  active = { name, control }
  let signal = control.signal
  const check = () => inspectHarness(name, signal)
  const app = harnessLabel(name)
  try {
    profileEnv(name)
    setConnected(name, true)
    let status = await check()
    signal.throwIfAborted()
    if (!executable(name) || status.outdated) {
      const override = 'SOROLLA_' + name.toUpperCase()
      if (process.env[override])
        throw Error('Update or remove the ' + override + ' override and restart Sorolla.')
      if (!canInstall(name)) throw Error(status.setup)
      await installTool(name, signal, (fraction) => progress?.(Math.min(0.99, fraction)))
      status = await check()
      signal.throwIfAborted()
      if (!executable(name) || status.outdated)
        throw Error('Could not start the installed version of ' + app + '. Restart Sorolla and try again.')
      progress?.(1)
    }
    if (!status.available && (status.status.startsWith('Global ') || status.canLogin === false))
      throw Error(status.setup)
    signal = AbortSignal.any([control.signal, AbortSignal.timeout(600_000)])
    if (status.available) return 'connected'
    if (!inBrowser(name)) {
      signal.throwIfAborted()
      await login(name)
      return 'terminal'
    }
    const binary = executable(name)
    if (!binary) throw Error('Install the official CLI first.')
    const result = await run(name, binary, commands[name].split(' '), signal)
    if (result.code !== 0)
      throw Error(app + ' sign-in stopped. Choose Connect and approve access in your browser.')
    status = await check()
    if (!status.available)
      throw Error(
        app + ' could not verify your sign-in. Check your account access and choose Connect again.',
      )
    return 'connected'
  } catch (error) {
    if (!control.signal.aborted && signal.aborted) throw Error('Sign-in timed out. Try again.')
    throw error
  } finally {
    active = undefined
  }
}

export async function login(name: string) {
  validate(name)
  const binary = executable(name)
  if (!binary) throw Error('Install the official CLI first.')
  const script = loginScript(name, binary)
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-login-'))
  trackTempDir(dir)
  const file = join(dir, 'Sign in to ' + name + '.command')
  try {
    writeFileSync(file, script, { mode: 0o700, flag: 'wx' })
    await open('/usr/bin/open', ['-b', 'com.apple.Terminal', file])
  } catch {
    throw Error(
      'Could not open Terminal for ' + harnessLabel(name) + '. Open Terminal and try Connect again.',
    )
  } finally {
    setTimeout(() => {
      untrackTempDir(dir)
      rmSync(dir, { recursive: true, force: true })
    }, 600000).unref()
  }
}
