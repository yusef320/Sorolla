import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { config, feed } from '../../desktop/support.ts'
import { integrity } from './release-files.mjs'

export function manifest(settings, version, arch) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !['arm64', 'x64'].includes(arch) || !settings.updateUrl)
    throw Error('Invalid update target')
  const name = 'Sorolla-' + version + '-' + arch + '.zip'
  const url = feed(settings, arch) + '/' + name
  return {
    name,
    json: {
      currentRelease: version,
      releases: [
        {
          version,
          updateTo: {
            version,
            name: version,
            notes: 'Sorolla ' + version,
            pub_date: new Date().toISOString(),
            url,
          },
        },
      ],
    },
  }
}

// Read from the signed app, including when completing a previous cloud submission.
export async function buildUpdate(app, output, version) {
  const pkg = JSON.parse(readFileSync(join(app, 'Contents/Resources/app/package.json'), 'utf8'))
  const settings = config(pkg.support)
  if (!settings.updateUrl) return
  if (pkg.version !== version) throw Error('Update version does not match the app')
  const { name, json } = manifest(settings, version, process.arch)
  const dir = join(output, 'updates', settings.channel, 'darwin-' + process.arch)
  mkdirSync(dir, { recursive: true })
  execFileSync('codesign', [
    '--verify',
    '--strict',
    '-R=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists',
    app,
  ])
  execFileSync('spctl', ['--assess', '--type', 'execute', app])
  const archive = join(dir, name)
  execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, archive])
  Object.assign(json.releases[0].updateTo, await integrity(archive))
  writeFileSync(join(dir, 'releases.json'), JSON.stringify(json, null, 2) + '\n')
  console.log('Update files prepared in', dir)
}
