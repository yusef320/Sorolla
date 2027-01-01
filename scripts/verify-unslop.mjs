import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

// Git blob IDs from felipebasurto/unslop-ui at 073666a5afcfdf64d9ad890cbc4ed2d7681a3594.
// Check what actually reached the provider, including whitespace and Unicode.
const files = {
  'SKILL.md': '7e62cca0cf16fdfee4d6a98daa2780a087e8d908',
  'references/details.md': '5d6908aa4795c40dd70f7dfc6b2751553bbe7560',
  'references/examples.md': 'a9731eb5d332413e99dbe58942f84dff8ac219b2',
  'references/taste.md': 'd20d9079a3c9517ea71f3a3363f090455a3e03a3',
}

export function verifyUnslop(payload) {
  assert.equal(payload.skill, 'unslop-ui')
  assert.deepEqual(Object.keys(payload.skillReferences).sort(), Object.keys(files).slice(1))
  for (const [file, expected] of Object.entries(files)) {
    const body = file === 'SKILL.md' ? payload.polish : payload.skillReferences[file]
    assert.equal(typeof body, 'string', file)
    const blob = createHash('sha1')
      .update('blob ' + Buffer.byteLength(body) + '\0')
      .update(body)
    assert.equal(blob.digest('hex'), expected, file + ' must match Unslop UI 2.0.0')
  }
}
