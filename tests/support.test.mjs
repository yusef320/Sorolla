import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { config, feed, preferences, reporting, supportLinks, updates } from '../desktop/support.ts'
import { manifest } from '../scripts/macos/updates.mjs'
const c = config({
  sentryDsn: 'https://abc123@o123.ingest.us.sentry.io/123',
  updateUrl: 'https://updates.example.com/',
})
function folder(t) {
  const path = mkdtempSync(join(tmpdir(), 'sorolla-test-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}
test('About provides the public source and policies without routing through a configurable service', () => {
  const repository = 'https://github.com/yusef320/sorolla'
  assert.equal(supportLinks.repository, repository)
  assert.equal(supportLinks.license, repository + '/blob/main/LICENSE')
  assert.equal(supportLinks.brand, repository + '/blob/main/BRAND.md')
  for (const [name, link] of Object.entries(supportLinks)) {
    const url = new URL(link)
    assert.equal(url.protocol, 'https:', name)
    assert.ok(['github.com', 'www.sorolla.app'].includes(url.hostname))
    assert.equal(url.username + url.password + url.search + url.hash, '')
  }
})

test('only public release settings are packaged and each feed is isolated', () => {
  assert.deepEqual(config({ secret: 'ignore' }), { channel: 'preview', updateUrl: '', sentryDsn: '' })
  for (const updateUrl of [
    'http://example.org',
    'https://user:token@example.org',
    'https://example.org/?token=key',
  ])
    assert.throws(() => config({ updateUrl }))
  assert.throws(() => config({ sentryDsn: 'https://user:token@sentry.io/1' }))
  assert.throws(() => config({ channel: '../stable' }))
  const m = manifest(c, '1.2.3', 'arm64')
  assert.equal(m.json.currentRelease, '1.2.3')
  assert.equal(
    m.json.releases[0].updateTo.url,
    'https://updates.example.com/preview/darwin-arm64/Sorolla-1.2.3-arm64.zip',
  )
  assert.equal(feed({ ...c, channel: 'stable' }, 'x64'), 'https://updates.example.com/stable/darwin-x64')
})
test('unconfigured builds stay offline and reject feedback without writing it to disk', async (t) => {
  const dir = folder(t)
  let calls = 0
  const r = reporting(config(), '1', dir, () => {
    calls++
  })
  r.enable(true)
  r.fault('renderer')
  const u = updates({}, '', () => calls++)
  u.schedule(true)
  u.check()
  assert.equal(u.restart(false), false)
  const data = { message: 'Hello', email: '', diagnostics: false, secret: 'ignore' }
  await assert.rejects(r.feedback(data), /Reporting unavailable/)
  assert.deepEqual(readdirSync(dir), [])
  assert.equal(calls, 0)
})
test('manual feedback shares only selected fields and never silently retries a rejected message', async (t) => {
  const sent = []
  const dir = folder(t)
  const reports = reporting(c, '1.2.3', dir, async (_url, request) => {
    sent.push(
      request.body
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
    )
    assert.equal(request.credentials, 'omit')
    assert.equal(request.redirect, 'error')
    return { ok: false }
  })
  const data = { message: '  Test  ', email: '', diagnostics: false, extra: 'private' }
  await assert.rejects(reports.feedback(data), /Delivery failed/)
  const [, item, event] = sent[0]
  assert.equal(item.type, 'feedback')
  assert.deepEqual(event.contexts, { feedback: { message: 'Test', source: 'custom' } })
  for (const key of ['release', 'tags', 'environment', 'user', 'extra']) assert.ok(!(key in event))
  assert.deepEqual(readdirSync(dir), [])
  assert.equal(sent.length, 1)
})
test('reports require consent, deduplicate and never forward arbitrary strings', async (t) => {
  const dir = folder(t)
  const sent = []
  const r = reporting(c, '1', dir, async (url, { body }) => {
    sent.push({
      url,
      items: body
        .trim()
        .split('\n')
        .map((s) => JSON.parse(s)),
    })
    return { ok: true }
  })
  r.fault('renderer')
  r.enable(true)
  r.fault('renderer')
  r.fault('renderer')
  r.fault('/Users/private/design')
  r.fatal()
  r.enable(true)
  r.enable(true)
  r.enable(false)
  r.fault('view')
  assert.equal(sent.length, 2)
  assert.equal(sent[1].items[2].level, 'fatal')
  assert.equal(sent[0].items[1].type, 'event')
  assert.ok(!JSON.stringify(sent).includes('private'))
  await r.feedback({ message: 'Lost selection', email: '', diagnostics: true })
  const { items, url } = sent[2]
  assert.equal(url, 'https://o123.ingest.us.sentry.io/api/123/envelope/?sentry_version=7&sentry_key=abc123')
  assert.equal(items[1].type, 'feedback')
  assert.equal(items[0].event_id, items[2].event_id)
  assert.equal(items[2].contexts.feedback.message, 'Lost selection')
  assert.equal(items[2].release, 'sorolla@1')
  await assert.rejects(r.feedback({ message: ' ', email: '' }), /Check your message/)
  await assert.rejects(r.feedback({ message: 'Text', email: 'invalid' }), /Check your message/)
  const prefs = preferences(dir)
  assert.equal(prefs.reports, false)
  prefs.save(false, true)
  assert.equal(preferences(dir).reports, true)
  assert.equal(preferences(dir).automatic, false)
})
test('feedback allows one pending send and three attempts per rolling minute', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const dir = folder(t)
  let calls = 0
  const r = reporting(c, '1', dir, async () => {
    calls++
    return new Response(null, { status: 200 })
  })
  const data = { message: 'Hello', email: '', diagnostics: false }
  const first = r.feedback(data)
  assert.equal(await r.feedback(data), 'limited')
  await first
  t.mock.timers.tick(5000)
  await r.feedback(data)
  await r.feedback(data)
  t.mock.timers.tick(54999)
  assert.equal(await r.feedback(data), 'limited')
  assert.equal(calls, 3)
  t.mock.timers.tick(1)
  assert.equal(await r.feedback(data), undefined)
  assert.equal(await r.feedback(data), 'limited')
  assert.equal(calls, 4)
  assert.deepEqual(readdirSync(dir), [])
})
test('Sentry backoff pauses automatic reports and feedback without replaying either', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  let calls = 0
  const r = reporting(c, '1', folder(t), async () => {
    calls++
    return new Response(null, { status: 429, headers: { 'Retry-After': '120' } })
  })
  const data = { message: 'Test', email: '', diagnostics: false }
  r.enable(true)
  assert.equal(await r.feedback(data), 'limited')
  t.mock.timers.tick(119999)
  r.fault('renderer')
  assert.equal(await r.feedback(data), 'limited')
  t.mock.timers.tick(1)
  assert.equal(calls, 1)
  await r.feedback(data)
  assert.equal(calls, 2)
})
test('automatic checks run at launch and every six hours until switched off', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const fake = new EventEmitter()
  let checks = 0
  fake.setFeedURL = () => {}
  fake.checkForUpdates = () => {
    checks++
    fake.emit('update-not-available')
  }
  const u = updates(fake, feed(c, 'arm64'), () => {})
  u.schedule(preferences(folder(t)).automatic)
  assert.equal(checks, 1)
  const interval = 6 * 60 * 60 * 1000
  t.mock.timers.tick(interval - 1)
  assert.equal(checks, 1)
  t.mock.timers.tick(1)
  assert.equal(checks, 2)
  u.schedule(false)
  t.mock.timers.tick(interval)
  assert.equal(checks, 2)
  u.check()
  assert.equal(checks, 3)
})
test('downloads do not overlap and restart requires an idle app and a ready update', () => {
  const fake = new EventEmitter()
  let checks = 0,
    restarts = 0,
    state
  fake.checkForUpdates = () => checks++
  fake.quitAndInstall = () => restarts++
  fake.setFeedURL = (value) =>
    assert.deepEqual(value, {
      url: 'https://updates.example.com/preview/darwin-arm64/releases.json',
      serverType: 'json',
    })
  const u = updates(fake, feed(c, 'arm64'), (s) => (state = s))
  u.schedule(true)
  u.check()
  assert.equal(checks, 1)
  fake.emit('error', new Error('offline'))
  assert.equal(state, 'failed')
  u.check()
  fake.emit('update-not-available')
  assert.equal(state, 'current')
  u.check()
  fake.emit('update-available')
  u.check()
  assert.equal(checks, 3)
  assert.equal(u.restart(false), false)
  fake.emit('update-downloaded')
  assert.equal(u.restart(true), false)
  assert.equal(u.restart(false), true)
  assert.equal(restarts, 1)
  u.schedule(false)
})
