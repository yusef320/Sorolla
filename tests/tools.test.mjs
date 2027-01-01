import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-test tools-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const outfile = join(root, 'tools.mjs')
  await build({ entryPoints: ['desktop/tools.ts'], bundle: true, format: 'esm', platform: 'node', outfile })
  const tools = await import(outfile)
  tools.setToolRoot(join(root, 'Tools'))
  return { root, tools }
}

test('Antigravity verifies the official layout, honors cancellation and preserves an existing copy on errors', async (t) => {
  const { root, tools } = await setup(t)
  const { pins, installTool, managedTool, canInstall } = tools
  for (const name of ['Codex', 'Claude', 'OpenCode', 'Gemini', 'Copilot']) assert.ok(canInstall(name))
  assert.equal(canInstall('Vibe'), process.arch === 'arm64')
  for (const name of ['OpenAI API', '../Codex', '__proto__']) assert.equal(canInstall(name), false)
  const pin = pins.Gemini[process.arch]
  assert.equal(new URL(pin.url).hostname, 'storage.googleapis.com')
  const file = join(root, 'antigravity')
  writeFileSync(file, 'fixture')
  const body = execFileSync('/usr/bin/tar', ['-czf', '-', '-C', root, 'antigravity'])
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(body))
  const control = new AbortController()
  control.abort(Error('Canceled'))
  await assert.rejects(installTool('Gemini', control.signal), /Canceled/)
  assert.equal(fetch.mock.callCount(), 0)
  const signal = new AbortController().signal
  await assert.rejects(installTool('Gemini', signal), /did not match/)
  assert.equal(managedTool('Gemini'), undefined)
  pin.integrity = createHash('sha512').update(body).digest('base64')
  const progress = []
  await installTool('Gemini', signal, (n) => progress.push(n))
  assert.equal(progress.at(-1), 1)
  assert.equal(readFileSync(managedTool('Gemini'), 'utf8'), 'fixture')
  fetch.mock.mockImplementation(async () => new Response('incomplete'))
  await assert.rejects(installTool('Gemini', signal), /did not match/)
  assert.equal(readFileSync(managedTool('Gemini'), 'utf8'), 'fixture')
  assert.equal(existsSync(join(root, 'Tools/Gemini/.setup')), false)
})

test('Vibe bootstrap must verify before executing and all runtime wheels are locked', async (t) => {
  const { root, tools } = await setup(t)
  const lock = JSON.parse(readFileSync('desktop/vibe-requirements.json', 'utf8'))
  assert.ok(lock.requirements.some((r) => r.startsWith('mistral-vibe==' + tools.pins.Vibe.version + ' ')))
  for (const requirement of lock.requirements)
    assert.match(requirement, /^[a-z0-9-]+==[\w.+]+(?: --hash=sha256:[a-f0-9]{64})+$/)
  if (!tools.canInstall('Vibe')) return
  const path = 'uv-0.12.1.data/scripts'
  mkdirSync(join(root, path), { recursive: true })
  writeFileSync(join(root, path, 'uv'), '#!/bin/sh\ntouch "$HOME/../executed"\nexit 1\n')
  const body = execFileSync('/usr/bin/tar', ['-czf', '-', '-C', root, path])
  t.mock.method(globalThis, 'fetch', async () => new Response(body))
  await assert.rejects(tools.installTool('Vibe', new AbortController().signal), /did not match/)
  assert.equal(existsSync(join(root, 'Tools/Vibe/executed')), false)
  assert.equal(tools.managedTool('Vibe'), undefined)
})
