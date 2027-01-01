// Collect only dependencies whose code or assets made it into an esbuild output.
// Review each new license expression before distributing it.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (file) => readFileSync(file, 'utf8').trim()
const selections = new Map([
  ['MIT', 'MIT'],
  ['ISC', 'ISC'],
  ['BSD-3-Clause', 'BSD-3-Clause'],
  ['0BSD', '0BSD'],
  ['OFL-1.1', 'OFL-1.1'],
  ['Apache-2.0', 'Apache-2.0'],
  ['(MIT AND Zlib)', 'MIT AND Zlib'],
  ['(MPL-2.0 OR Apache-2.0)', 'Apache-2.0'],
  ['(MIT OR GPL-3.0-or-later)', 'MIT'],
])

function licenseText(dir, name) {
  if (name === '@lobehub/icons-static-svg') return read('licenses/lobe-icons.MIT.txt')
  if (name === 'isarray') {
    const [, license] = read(join(dir, 'README.md')).split('## License')
    return license?.trim().replaceAll('&lt;', '<').replaceAll('&gt;', '>')
  }
  const files = readdirSync(dir).filter((file) =>
    /^(license|licence|notice)(\.(md|txt|markdown))?$/i.test(file),
  )
  const notices = files.sort().map((file) => read(join(dir, file)))
  if (name === 'jszip') {
    const [mit, gpl] = notices.join('\n').split('\nGPL version 3')
    if (!gpl) throw Error('Review JSZip license options before packaging')
    return mit.trim()
  }
  if (name === 'pako') {
    const source = read(join(dir, 'lib/zlib/deflate.js'))
    const header = source.match(/^\/\/ \(C\)[\s\S]+?from any source distribution\./m)?.[0]
    if (!header) throw Error('Missing pako zlib notice')
    notices.push(header)
  }
  return notices.join('\n\n')
}

function inputsOf(metafile) {
  const dirs = new Set()
  for (const { inputs } of Object.values(metafile.outputs)) {
    for (const [file, { bytesInOutput }] of Object.entries(inputs)) {
      if (!bytesInOutput || !file.includes('node_modules/')) continue
      const dir = file.match(/^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+\//)?.[0]
      if (!dir) throw Error('Unknown bundled module path ' + file)
      dirs.add(dir.slice(0, -1))
    }
  }
  return [...dirs]
}

export function writeNotices(builds) {
  const packages = new Set(builds.flatMap(inputsOf))
  const notices = new Map()
  for (const dir of packages) {
    const { name, version, license } = JSON.parse(read(join(dir, 'package.json')))
    const selected = selections.get(license)
    if (!selected) throw Error('Review license for ' + name + ' (' + license + ')')
    const body = licenseText(dir, name)
    if (!body) throw Error('Missing license notice for ' + name)
    notices.set(name + ' ' + version + ' · ' + selected, body)
  }
  notices.set('unslop-ui 2.0.0 · Felipe Basurto · MIT', read('licenses/unslop-ui.MIT.txt'))
  const sections = [
    'Sorolla · Third-party notices',
    'See LICENSE and LICENSES.chromium.html for Electron and Chromium notices.',
    read('THIRD_PARTY.md').split('## Engineering references')[0].trim(),
    ...Array.from(notices.keys())
      .sort()
      .map((name) => name + '\n\n' + notices.get(name)),
  ]
  writeFileSync('dist/THIRD_PARTY_NOTICES.txt', sections.join('\n\n' + '-'.repeat(72) + '\n\n') + '\n')
}
