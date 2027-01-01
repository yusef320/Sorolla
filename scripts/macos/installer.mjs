import { buildUpdate } from './updates.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readlinkSync,
  readFileSync,
  readdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { bundle } from '../bundle.mjs'

const run = (bin, ...args) => execFileSync(bin, args, { stdio: 'inherit' })
const local = process.argv[2] === '--local'
const cloud = process.argv[2] === '--cloud'
const resume = process.argv[2] === '--finish'
const team = process.env.SOROLLA_TEAM_ID
if (!local && !/^[A-Z0-9]{10}$/.test(team ?? ''))
  throw Error('Set SOROLLA_TEAM_ID to the personal team selected in Xcode.')
const profile = process.env.SOROLLA_NOTARY_PROFILE || 'Sorolla'
const version = basename(dirname(bundle))
const name = 'Sorolla-' + version + '-' + process.arch + (local ? '-local' : '') + '.dmg'
const dmgbuild = '.venv-dmg/bin/dmgbuild'
if (!existsSync(dmgbuild)) throw Error('Set up dmgbuild first. See docs/macos.md.')
let identity = '-'
if (!local && !cloud && !resume) {
  const output = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
    encoding: 'utf8',
  })
  const ids = [...output.matchAll(/\b([A-F0-9]{40}) "Developer ID Application: [^"]+ \(([A-Z0-9]{10})\)"/g)]
    .filter((m) => m[2] === team)
    .map((m) => m[1])
  const selected = process.env.SOROLLA_SIGN_IDENTITY || (ids.length === 1 && ids[0])
  if (!ids.includes(selected))
    throw Error(
      'Select a valid Developer ID Application identity using SOROLLA_SIGN_IDENTITY. See docs/macos.md.',
    )
  identity = selected
  execFileSync('xcrun', ['notarytool', 'history', '--keychain-profile', profile], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
}
if (!resume) run('npm', 'run', 'package')
run('swift', 'scripts/macos/background.swift')
const stage = mkdtempSync(join(dirname(bundle), '.installer-'))
// Only release signing needs a writable copy. dmgbuild reads the local app directly.
const app = local ? bundle : join(stage, 'Sorolla.app')
const dmg = join(stage, name)
const sign = (path, entitlements = false) =>
  run(
    'codesign',
    '--force',
    '--sign',
    identity,
    '--options',
    'runtime',
    ...(cloud ? [] : ['--timestamp']),
    ...(entitlements ? ['--entitlements', 'scripts/macos/runtime.plist'] : []),
    path,
  )
try {
  const archive = join(dirname(bundle), 'Sorolla-' + process.arch + '.xcarchive')
  if (resume) {
    const output = join(dirname(bundle), 'notarized-' + process.arch)
    const notarized = join(output, 'Sorolla.app')
    const archiveTeam = execFileSync(
      'plutil',
      ['-extract', 'ApplicationProperties.Team', 'raw', join(archive, 'Info.plist')],
      { encoding: 'utf8' },
    ).trim()
    if (archiveTeam !== team) throw Error('The archived team does not match SOROLLA_TEAM_ID.')
    if (!existsSync(notarized)) {
      const args = ['-exportNotarizedApp', '-archivePath', archive, '-exportPath', output]
      for (;;) {
        const result = spawnSync('xcodebuild', args, { encoding: 'utf8' })
        if (result.error) throw result.error
        const log = result.stdout + result.stderr
        if (result.status === 0) break
        if (!log.includes('is processing and not ready for distribution')) throw Error(log)
        if (!process.argv.includes('--wait'))
          throw Error('Apple is processing the app. Retry with npm run release:finish -- --wait.')
        console.log(new Date().toISOString(), 'Waiting for Apple to finish notarization…')
        await delay(60000)
      }
    }
    run('ditto', notarized, app)
    run(
      'codesign',
      '--verify',
      '--strict',
      '-R=anchor apple generic and certificate leaf[subject.OU] = "' + team + '"',
      app,
    )
    run('xcrun', 'stapler', 'validate', app)
  } else if (!local) run('ditto', bundle, app)
  // The local package already has an ad hoc signature and no Team ID.
  if (!local && !resume) {
    // Sign nested code first. The Electron helpers and main process run V8.
    const frameworks = join(app, 'Contents/Frameworks')
    for (const entry of readdirSync(frameworks)) {
      const path = join(frameworks, entry)
      if (entry.endsWith('.app')) sign(path, true)
      if (!entry.endsWith('.framework')) continue
      const root = join(path, 'Versions/Current')
      for (const dir of ['Helpers', 'Libraries']) {
        const folder = join(root, dir)
        if (existsSync(folder)) for (const file of readdirSync(folder)) sign(join(folder, file))
      }
      const shipIt = join(root, 'Resources/ShipIt')
      if (existsSync(shipIt)) sign(shipIt)
      sign(path)
    }
    const tools = join(app, 'Contents/MacOS')
    for (const file of readdirSync(tools))
      if (file !== 'Sorolla') sign(join(tools, file), file === 'SorollaDictate')
    sign(app, true)
  }
  run('codesign', '--verify', '--deep', '--strict', app)
  if (cloud) {
    if (existsSync(archive)) throw Error('Move the previous archive before submitting a fresh build.')
    const apps = join(archive, 'Products/Applications')
    mkdirSync(apps, { recursive: true })
    renameSync(app, join(apps, 'Sorolla.app'))
    run('python3', 'scripts/macos/archive.py', archive, team, version, process.arch)
    run(
      'xcodebuild',
      '-exportArchive',
      '-archivePath',
      archive,
      '-exportOptionsPlist',
      archive + '.plist',
      '-exportPath',
      join(stage, 'upload'),
      '-allowProvisioningUpdates',
    )
    console.log('Run npm run release:finish once Apple accepts the submission.')
  } else {
    run(dmgbuild, '-s', 'scripts/macos/layout.py', '-D', 'app=' + app, 'Sorolla', dmg)
    if (!local && !resume) {
      run('codesign', '--sign', identity, '--timestamp', '--identifier', 'studio.sorolla.desktop.dmg', dmg)
      run('xcrun', 'notarytool', 'submit', dmg, '--keychain-profile', profile, '--wait')
      run('xcrun', 'stapler', 'staple', dmg)
      run('xcrun', 'stapler', 'validate', dmg)
      run(
        'spctl',
        '--assess',
        '--type',
        'open',
        '--context',
        'context:primary-signature',
        '--verbose=2',
        dmg,
      )
    }
    run('hdiutil', 'verify', dmg)
    const mount = join(stage, 'mount')
    mkdirSync(mount)
    run('hdiutil', 'attach', '-nobrowse', '-readonly', '-mountpoint', mount, dmg)
    try {
      if (readlinkSync(join(mount, 'Applications')) !== '/Applications')
        throw Error('Missing Applications link')
      run('codesign', '--verify', '--deep', '--strict', join(mount, 'Sorolla.app'))
      if (!local) run('spctl', '--assess', '--type', 'execute', '--verbose=2', join(mount, 'Sorolla.app'))
    } finally {
      run('hdiutil', 'detach', mount)
    }
    const hash = createHash('sha256').update(readFileSync(dmg)).digest('hex')
    const result = join(dirname(bundle), name)
    renameSync(dmg, result)
    if (!local) await buildUpdate(app, dirname(bundle), version)
    writeFileSync(result + '.sha256', hash + '  ' + name + '\n')
    console.log(
      local ? 'Local test image only. No Apple notarization.' : 'Installer with notarized app verified.',
      result,
    )
  }
} finally {
  rmSync(stage, { recursive: true, force: true })
}
