import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const home = process.env.HOME
const config = JSON.parse(readFileSync(join(home, 'quota-fixture.json'), 'utf8'))
const write = (value) => appendFileSync(join(home, 'calls'), JSON.stringify(value) + '\n')
const args = process.argv.slice(2)
write({ args, cwd: process.cwd(), env: process.env })
const emit = (row) => process.stdout.write(JSON.stringify(row) + '\n')
if (args[0] === '--version') {
  console.log(config.version || '2.1.312 (Claude Code)')
  process.exit(0)
}
if (config.hang) setInterval(() => {}, 1000)
createInterface({ input: process.stdin }).on('line', (line) => {
  const row = JSON.parse(line)
  write({ row })
  if (config.hang) return
  if (config.invalid) return process.stdout.write('malformed response\n')
  if (row.method === 'initialize') {
    emit({ method: 'irrelevant/status', params: { data: 'not-for-ui' } })
    emit({ id: 1, result: { userAgent: 'test' } })
  }
  if (row.method === 'account/read')
    emit({
      id: 2,
      result: {
        account: config.account || { type: 'chatgpt', email: 'studio@example.org', private: 'not-for-ui' },
      },
    })
  if (row.method === 'account/rateLimits/read') {
    if (config.error) return emit({ id: 3, error: { message: 'not-for-ui' } })
    emit({ id: 3, result: config.result })
  }
  if (row.type === 'control_request') {
    emit({ type: 'control_response', response: { request_id: 'other', subtype: 'success', response: {} } })
    emit({
      type: 'control_response',
      response: { request_id: 'usage', subtype: 'success', response: config.result },
    })
  }
})
