import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { release, tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const unsupported = process.platform !== 'darwin' || Number(release().split('.')[0]) < 25

// All imports of Electron in this test resolve to the shim. The real helper only
// runs against fixture files. The mic test uses a separate, pipe-only executable.
async function isolated(t, permission = 'throw Error("unexpected microphone request")') {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-dictation-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const outfile = join(dir, 'dictation.cjs')
  const helper = join(dir, 'SorollaDictate')
  await build({
    entryPoints: ['desktop/dictation.ts'],
    bundle: true,
    platform: 'node',
    outfile,
    plugins: [
      {
        name: 'no-real-permissions',
        setup(builder) {
          builder.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'mock' }))
          builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
            contents:
              'export const app={isPackaged:false};export const systemPreferences={async askForMediaAccess(){' +
              permission +
              '}}',
          }))
        },
      },
    ],
  })
  return { dir, helper, ...require(outfile) }
}

test(
  'Native on-device dictation via synthetic local audio files',
  { skip: unsupported, timeout: 60000 },
  async (t) => {
    const { dir, helper, startDictation, cancelDictation } = await isolated(t)
    const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
    execFileSync('swiftc', [
      '-parse-as-library',
      '-target',
      arch + '-apple-macos26.0',
      '-O',
      'scripts/dictate.swift',
      '-o',
      helper,
    ])
    const audio = join(dir, 'local recording.aiff')
    execFileSync('/usr/bin/say', [
      '-v',
      'Samantha',
      '-o',
      audio,
      'Change the title to blue. Make this box a little wider.',
    ])
    const noop = () => {}
    await t.test(
      'Rejects unknown locales, broken recordings and invalid paths without falling back to the microphone',
      async () => {
        await assert.rejects(startDictation(noop, audio, 'zz-ZZ'), /No local speech model/)
        await assert.rejects(startDictation(noop, 'relative.wav'), /Choose a WAV/)
        await assert.rejects(startDictation(noop, audio, '--mic'), /supported spoken language/)
        const broken = join(dir, 'broken.wav')
        writeFileSync(broken, 'not audio')
        await assert.rejects(startDictation(noop, broken, 'en-US'), /read the audio file/)
      },
    )
    await t.test('Prevents duplicate sessions and discards cancelled transcripts', async () => {
      const job = startDictation(noop, audio, 'en-US')
      const duplicate = startDictation(noop, audio, 'en-US')
      cancelDictation(true)
      await Promise.all([
        assert.rejects(job, /Dictation cancelled/),
        assert.rejects(duplicate, /already running/),
      ])
    })
    await t.test('Recognizes synthetic English from AIFF, WAV, and AAC in M4A', async (t) => {
      const wav = join(dir, 'voice.wav'),
        m4a = join(dir, 'voice.m4a')
      execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16', audio, wav])
      execFileSync('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', audio, m4a])
      for (const file of [audio, wav, m4a]) {
        const partials = []
        try {
          const result = await startDictation((text) => partials.push(text), file, 'en-US')
          assert.match(result, /title.*blue/i)
          assert.match(result, /wider/i)
          assert.ok(partials.some((text) => text.length))
        } catch (error) {
          if (/No local speech model/.test(error.message))
            return t.skip('English speech assets unavailable')
          throw error
        }
      }
    })
    await t.test('Uses the local Spanish model when installed', async (t) => {
      const spanish = join(dir, 'es.aiff')
      execFileSync('/usr/bin/say', [
        '-v',
        'Mónica',
        '-o',
        spanish,
        'Cambia el título a azul. Haz esta caja un poco más grande.',
      ])
      try {
        const result = await startDictation(noop, spanish, 'es-ES')
        assert.match(result, /azul/i)
      } catch (error) {
        if (/No local speech model/.test(error.message)) return t.skip('Spanish speech assets unavailable')
        throw error
      }
    })
  },
)
test('Microphone permission denial never starts a helper', { skip: unsupported }, async (t) => {
  const { helper, startDictation } = await isolated(t, 'return false')
  writeFileSync(helper, '#!/bin/sh\nexit 1\n', { mode: 0o700 })
  await assert.rejects(
    startDictation(() => {}),
    /Privacy & Security/,
  )
})
test(
  'Finish drains a pending recording, discard drops final text (synthetic pipe only)',
  { skip: unsupported, timeout: 10000 },
  async (t) => {
    const { helper, startDictation, cancelDictation } = await isolated(t, 'return true')
    writeFileSync(
      helper,
      `#!${process.execPath}
 if(process.argv[2]!=='--mic'||process.argv[3]!=='en-US')process.exit(1)
 console.log(JSON.stringify({event:'partial',text:'Turn'}))
 process.stdin.on('data',data=>{
  if(String(data).trim()==='finish')console.log(JSON.stringify({event:'final',text:'Turn it blue.'}))
 })
 `,
      { mode: 0o700 },
    )
    for (const discard of [false, true]) {
      const seen = []
      const job = startDictation(
        (text) => {
          seen.push(text)
          cancelDictation(discard)
        },
        undefined,
        'en-US',
      )
      if (discard) await assert.rejects(job, /Dictation cancelled/)
      else assert.equal(await job, 'Turn it blue.')
      assert.deepEqual(seen, ['Turn'])
    }
  },
)
