import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { setImmediate } from 'node:timers/promises'
import { analytics } from '../desktop/analytics.ts'
import { preferences } from '../desktop/support.ts'

test('only explicit usage consent creates an ID and withdrawal removes it', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-consent-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'support.json')
  writeFileSync(path, JSON.stringify({ reports: true, analyticsId: 'private@example.com' }))
  const prefs = preferences(dir)
  assert.equal(prefs.analyticsId, '')
  prefs.save(false, true)
  assert.equal(preferences(dir).analyticsId, '')
  prefs.save(false, true, true)
  const id = prefs.analyticsId
  assert.ok(id)
  prefs.save(true, false)
  assert.equal(preferences(dir).analyticsId, id)
  prefs.save(true, false, false)
  assert.equal(preferences(dir).analyticsId, '')
  assert.ok(!readFileSync(path, 'utf8').includes(id))
  prefs.save(true, false, true)
  assert.notEqual(prefs.analyticsId, id)
})

test('PostHog EU receives only opt-in events. Withdrawal aborts pending requests', async (t) => {
  const calls = []
  const request = async (url, opts) => {
    const data = opts.headers['Content-Encoding'] === 'gzip' ? gunzipSync(opts.body) : opts.body
    calls.push({ url, signal: opts.signal, event: JSON.parse(data).batch[0] })
    return Response.json({ results: {} })
  }
  const id = '543c55d3-68ac-4de1-b63d-28eddaee57cb'
  const usage = analytics('phc_localtest', '1.2.3', 'preview', request)
  t.after(() => usage.configure(''))
  analytics('', '1.2.3', 'preview', request).configure(id)
  usage.configure('')
  usage.capture('design_added')
  usage.active()
  await setImmediate()
  assert.equal(calls.length, 0)
  usage.configure(id, true)
  usage.active()
  usage.capture('design_exported')
  await t.waitFor(() => assert.equal(calls.length, 3))
  assert.deepEqual(calls.map((c) => c.event.event).sort(), [
    'analytics_enabled',
    'app_active',
    'design_exported',
  ])
  for (const { url, event } of calls) {
    assert.equal(new URL(url).origin, 'https://eu.i.posthog.com')
    assert.equal(event.distinct_id, id)
    assert.equal(event.options.process_person_profile, false)
    const { $lib, $lib_version, ...properties } = event.properties
    assert.deepEqual(properties, {
      surface: 'desktop',
      app_version: '1.2.3',
      channel: 'preview',
      $is_server: true,
      $geoip_disable: true,
    })
  }
  usage.configure('')
  usage.capture('design_added')
  await setImmediate()
  assert.ok(calls.every((c) => c.signal.aborted))
  assert.equal(calls.length, 3)
  usage.configure(id)
  await t.waitFor(() => assert.equal(calls.length, 5))
  assert.ok(calls.some((c) => c.event.event === 'app_opened'))
})
