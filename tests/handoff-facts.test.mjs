import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('handoff facts read one sandboxed design and clean up', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-handoff-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(join(dir, 'fixture.html'), '<!DOCTYPE html>')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow,session}=require('electron')
    app.whenReady().then(()=>{
      session.defaultSession.webRequest.onBeforeRequest((req,cb)=>cb({cancel:req.url!==require('node:url').pathToFileURL(__dirname+'/fixture.html').href&&!req.url.startsWith('about:')&&!req.url.startsWith('data:')}))
      global.win=new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
      global.win.loadFile(__dirname+'/fixture.html')
    })
  `,
  )
  const fixture = await build({
    entryPoints: ['src/handoff-facts.ts'],
    bundle: true,
    format: 'iife',
    globalName: 'fixture',
    write: false,
    loader: { '.jpg': 'dataurl', '.woff2': 'dataurl' },
  })
  app = await _electron.launch({
    args: [main, '--user-data-dir=' + dir],
    env: { HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin' },
  })
  const page = await app.firstWindow()
  await page.waitForURL('**/fixture.html')
  await page.addScriptTag({ content: fixture.outputFiles[0].text })
  await t.test('CSS geometry, fonts, token usage, media, links and privacy', async () => {
    const result = await page.evaluate(async () => {
      const frame = {
        name: 'Landing /Users/me/private',
        w: 800,
        h: 540,
        x: 540,
        y: -330,
        pins: [{ body: 'PRIVATE_PIN' }],
        html: `<style data-sorolla-brand>:root{--accent:#0044ff;--background:#fffefe;--font:Arial;--heading:Georgia;--radius:7px;--space:9px}
        body{margin:0;font:18px Arial;background:var(--background)}
        h1{width:50vw;height:20vh;color:var(--accent);font:700 40px Georgia;margin:0}
        header{display:flex;gap:18px}button{width:85px;height:40px;border-radius:var(--radius)}
        @keyframes turn{to{transform:rotate(40deg)}} img{width:130px;animation:turn 3s infinite}
      </style><h1 data-s="title">Listening room</h1>
      <header><button data-go="2"><span>Next</span></button><button data-go="9">Broken</button></header>
      <img src="@asset(forma)" alt="Speaker"><div style="width:60px;height:60px;background:url('@asset(forma)')"></div>
      <input type="password" value="PRIVATE_VALUE"><span hidden>PRIVATE_HIDDEN</span>
      <p>https://private.example/path /tmp/private.png sk-123456789012 data:image/jpeg;base64,WTYUIO==</p>
      <script>parent.document.title='PRIVATE_SCRIPT'</script>`,
      }
      const design = {
        name: 'Forma',
        kind: 'website',
        frames: [frame, { ...frame, w: 380, h: 710, name: 'Small' }],
      }
      const data = {
        assets: [{ name: 'PRIVATE_OTHER_ASSET', id: 'other', data: 'OTHER_BLOB' }],
        brand: { name: 'PRIVATE_BRAND' },
        designs: [{ name: 'PRIVATE_DESIGN' }, design],
        styles: [{ name: 'PRIVATE_STYLE' }],
      }
      const facts = await fixture.handoffFacts(design, data, new AbortController().signal)
      return { facts, iframes: document.querySelectorAll('iframe').length, title: document.title }
    })
    assert.equal(result.iframes, 0)
    assert.doesNotMatch(
      JSON.stringify(result),
      /PRIVATE_|private|\/Users|\/tmp|OTHER_BLOB|data:image|WTYUIO|sk-123|base64/,
    )
    const [a, b] = result.facts.files
    assert.equal(a.path, 'index.html')
    assert.equal(b.path, 'screen-2.html')
    const heading = (file) => file.layers.find((l) => l.tag === 'h1')
    assert.equal(heading(a).text, 'Listening room')
    assert.equal(heading(a).selector, '[data-s="title"]')
    assert.deepEqual(heading(a).bounds, [0, 0, 400, 108])
    assert.deepEqual(heading(b).bounds, [0, 0, 190, 142])
    assert.equal(a.typography.find((t) => t.id === heading(a).type).size, '40px')
    assert.equal(a.links[0].target, b.path)
    assert.equal(a.links[0].label, 'Next')
    assert.equal(a.links[1].unresolved, true)
    assert.equal(a.images[0].alt, 'Speaker')
    assert.equal(a.images[0].selector, 'body > :nth-child(3)')
    assert.deepEqual(a.images[0].natural, [2560, 1440])
    assert.equal(a.images[1].source, 'embedded background')
    assert.ok(a.behavior.some((i) => i.duration === '3s'))
    assert.ok(a.measuredGaps.some((i) => i.axis === 'x' && i.gap === 18))
    assert.equal(a.usedBrand.accent, '#0044ff')
    assert.equal(a.usedBrand.space, '9px')
    assert.ok(a.palette.includes('#0044ff'))
  })
  await t.test('large designs keep every file within a single bounded JSON payload', async () => {
    const summary = await page.evaluate(async () => {
      const frames = Array.from({ length: 24 }, (_, i) => ({
        name: 'Slide ' + (i + 1),
        w: 840,
        h: 660,
        html: '<h1>Cover</h1>' + ('<p>' + 'A long text fragment. '.repeat(20) + '</p>').repeat(215),
      }))
      const facts = await fixture.handoffFacts(
        { kind: 'slides', name: 'Deck', frames },
        { assets: [] },
        new AbortController().signal,
      )
      return {
        length: JSON.stringify(facts).length,
        count: facts.files.length,
        ok: facts.files.every((f) => f.truncated && f.layers.some((l) => l.text === 'Cover')),
        final: facts.files.at(-1).path,
      }
    })
    assert.ok(summary.length < 300000)
    assert.equal(summary.count, 24)
    assert.equal(summary.ok, true)
    assert.equal(summary.final, 'screen-24.html')
  })
  await t.test('synchronous cancellation removes even an in-flight iframe', async () => {
    const result = await page.evaluate(async () => {
      const design = {
        name: 'Sheet',
        kind: 'website',
        frames: [{ name: 'First', w: 350, h: 420, html: '<div>Test</div>' }],
      }
      const controller = new AbortController()
      const pending = fixture.handoffFacts(design, { assets: [] }, controller.signal)
      const sandbox = document.querySelector('iframe').getAttribute('sandbox')
      controller.abort()
      const error = await pending.catch((e) => e.name)
      const alreadyAborted = await fixture
        .handoffFacts(design, { assets: [] }, controller.signal)
        .catch((e) => e.name)
      return { sandbox, error, alreadyAborted, iframes: document.querySelectorAll('iframe').length }
    })
    assert.deepEqual(result, {
      sandbox: 'allow-same-origin',
      error: 'AbortError',
      alreadyAborted: 'AbortError',
      iframes: 0,
    })
  })
})
