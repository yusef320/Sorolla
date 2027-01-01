// Explicitly online. Each installer and version probe gets a disposable home.
// Running this separately keeps the default test suite offline.
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

if (process.platform !== 'darwin') throw Error('Run this check on macOS.')
const temp = mkdtempSync(join(tmpdir(), 'sorolla-test tools-'))
try {
  const outfile = join(temp, 'tools.mjs')
  await build({ entryPoints: ['desktop/tools.ts'], bundle: true, format: 'esm', platform: 'node', outfile })
  const tools = await import(pathToFileURL(outfile).href)
  tools.setToolRoot(temp)
  const supported = Object.keys(tools.pins).filter(tools.canInstall)
  const names = process.argv.length > 2 ? process.argv.slice(2) : supported
  assert.ok(names.length, 'No managed tools for this architecture')
  for (const name of names) {
    if (!supported.includes(name)) throw Error('Choose from ' + supported.join(', '))
    try {
      await tools.installTool(name, AbortSignal.timeout(720000))
      const cli = tools.managedTool(name)
      assert.ok(cli, 'Missing executable')
      const home = join(temp, name)
      const version = execFileSync(cli, ['--version'], {
        env: { HOME: home, PATH: '/usr/bin:/bin', TMPDIR: home, LANG: 'en_US.UTF-8', NO_COLOR: '1' },
        cwd: home,
        timeout: 30000,
        encoding: 'utf8',
      }).match(/\b\d+\.\d+\.\d+\b/)?.[0]
      assert.equal(version, tools.pins[name].version)
      console.log(name, version)
    } catch (error) {
      console.error(name, error.message)
      process.exitCode = 1
    } finally {
      rmSync(join(temp, name), { recursive: true, force: true })
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
