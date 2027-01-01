// Run with uv 0.12.1 after reviewing a new Vibe version. Resolve only prebuilt
// Apple silicon wheels. The app passes these exact hashes to uv at install time.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { parse } from 'smol-toml'

const version = '3.2.9'
const lock = execFileSync(
  'uv',
  [
    'pip',
    'compile',
    '--no-config',
    '--no-python-downloads',
    '--only-binary=:all:',
    '--python-platform',
    'aarch64-apple-darwin',
    '--python-version',
    '3.14',
    '--no-annotate',
    '--no-header',
    '--format',
    'pylock.toml',
    '-',
  ],
  { input: 'mistral-vibe==' + version + '\n', encoding: 'utf8' },
)
const requirements = parse(lock).packages.map(({ name, version, wheels }) => {
  if (
    !wheels?.length ||
    wheels.some(
      (wheel) =>
        !wheel.url.startsWith('https://files.pythonhosted.org/') ||
        !/^[a-f0-9]{64}$/.test(wheel.hashes.sha256),
    )
  )
    throw Error('Review the wheel sources for ' + name)
  const hashes = wheels.map((wheel) => '--hash=sha256:' + wheel.hashes.sha256).sort()
  return name + '==' + version + ' ' + hashes.join(' ')
})
writeFileSync('desktop/vibe-requirements.json', JSON.stringify({ version, requirements }, null, 2) + '\n')
