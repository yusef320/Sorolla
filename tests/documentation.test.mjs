import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const read = (file) => readFileSync(file, 'utf8')
const guides = [
  'README.md',
  'CONTRIBUTING.md',
  'BRAND.md',
  'THIRD_PARTY.md',
  'GUIDE.md',
  'PROVIDERS.md',
  'VOICE.md',
  'docs/architecture.md',
  'docs/preview.md',
  'docs/macos.md',
  'assets/ICON.md',
]
test('Contributor instructions and local images resolve in a fresh checkout', () => {
  const missing = []
  for (const file of guides) {
    const markdown = read(file).replace(/```[^]*?```/g, '')
    for (const [, path] of markdown.matchAll(/(?:\]\(|<img[^>]*?src=")([^\s)"#]+)/g)) {
      if (/^(?:https?:|mailto:|data:)/i.test(path)) continue
      if (!existsSync(resolve(dirname(file), decodeURIComponent(path)))) missing.push({ file, path })
    }
  }
  assert.deepEqual(missing, [], 'Fix the local paths listed in the diff')
})

test('The advertised pull request checks work from the public package manifest', () => {
  const pkg = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  assert.equal(pkg.version, lock.packages[''].version)
  assert.equal(pkg.license, lock.packages[''].license)
  assert.equal(pkg.license, 'Apache-2.0')
  for (const file of ['README.md', 'CONTRIBUTING.md']) {
    for (const [, command] of read(file).matchAll(/npm run ([\w:-]+)/g))
      assert.ok(Object.hasOwn(pkg.scripts, command), file + ' references missing command ' + command)
  }
})
