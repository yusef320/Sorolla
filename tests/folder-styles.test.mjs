import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const base = Object.freeze({
  name: 'Private name',
  background: '#ffffff',
  foreground: '#222222',
  accent: '#235BF4',
  font: 'Helvetica Neue',
  heading: 'Helvetica Neue',
  radius: 8,
  spacing: 8,
  follow: false,
})
const board = (html) => ({
  name: 'Private board',
  html,
  w: 900,
  h: 600,
  pins: [{ body: 'secret comment' }],
})
const design = (kind, ...frames) => ({ kind, name: 'Private study', frames: frames.map(board) })
const sample = `<html><head><style>:root{--accent:#A73257;--page:#fffbef}body{display:grid;gap:12px;background:var(--page);font:16px "Avenir Next";color:#241C38}h1{font-family:Georgia}button{border-radius:16px;color:#fff;background:var(--accent)}@media(max-width:500px){body{background:#707070}}</style></head>
<body><h1>Private title</h1><p>Secret contact</p><button>Continue</button></body></html>`
const other = `<body style="color:#fff;background:#5315AC"><h1 style="font-family:Menlo">Another project</h1><p style="font-family:'Private Message'">Private name</p></body>`
const data = (designs) => ({
  name: 'Private name',
  path: '/Users/private',
  data: { designs, assets: [{ name: 'Private asset', data: 'secret' }] },
  chats: [{ draft: 'Private chat' }],
})
test('Folder style extraction uses actual rendered CSS offline', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-folder-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(join(dir, 'fixture.html'), '<!DOCTYPE html><body><p>Host</p></body>')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow}=require('electron')
    app.whenReady().then(()=>{
      global.requests=[]
      global.win=new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
      global.win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(details,cb)=>{global.requests.push(details.url);cb({cancel:true})})
      global.win.loadFile(__dirname+'/fixture.html')
    })
  `,
  )
  const fixture = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
      export {extractFolder} from './src/folder-styles'
      export {systemPrompt} from './src/system-assistant'
      export {demoDeck} from './src/templates'
    `,
    },
    bundle: true,
    format: 'iife',
    globalName: 'fixture',
    write: false,
    loader: { '.jpg': 'empty' },
  })
  app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  const page = await app.firstWindow()
  await page.waitForURL('**/fixture.html')
  await page.addScriptTag({ content: fixture.outputFiles[0].text })
  const extract = (designs) =>
    page.evaluate(
      ({ w, base }) => {
        const before = JSON.stringify(w)
        const result = fixture.extractFolder(w, base)
        if (JSON.stringify(w) !== before) throw Error('Mutated the workspace')
        return result
      },
      { w: data(designs), base },
    )
  await t.test('Computed brand roles, frequency counts and explicit prompt opt-in', async () => {
    const result = await extract([
      design('slides', sample, other),
      design('website', sample),
      design('video', other, other, other),
      design('free', '<body></body>'),
    ])
    assert.equal(result.frames, 3)
    assert.deepEqual(result.brand, {
      ...base,
      background: '#FFFBEF',
      foreground: '#241C38',
      accent: '#A73257',
      font: 'Avenir Next',
      heading: 'Georgia',
      spacing: 12,
      radius: 16,
    })
    const evidence = JSON.parse(result.summary)
    assert.deepEqual(evidence.background, [
      ['#FFFBEF', 2],
      ['#5315AC', 1],
    ])
    assert.deepEqual(evidence.accent, [['#A73257', 2]])
    const [normal, approved, forged] = await page.evaluate(
      ({ brand, summary }) =>
        [
          undefined,
          summary,
          JSON.stringify({
            frames: 2,
            heading: [['Private contact', 1]],
            background: [['/Users/private', 2]],
          }),
        ].map((value) =>
          JSON.parse(
            fixture
              .systemPrompt({
                name: brand.name,
                files: {},
                fresh: true,
                conversation: [],
                folderStyles: value,
              })
              .prompt.split('\n')
              .at(-1),
          ),
        ),
      result,
    )
    assert.equal(normal.folderStyles, undefined)
    assert.equal(forged.folderStyles, undefined)
    assert.deepEqual(approved.folderStyles, evidence)
    assert.doesNotMatch(
      JSON.stringify(approved),
      /private|secret|users|contact|continue|asset|another|title/i,
    )
  })
  await t.test('No resources, script execution or leftover documents', async () => {
    const result = await extract([
      design(
        'website',
        `<html><head><style>@import 'https://private.invalid/a';body{background:#fefefe url(https://private.invalid/b);font-family:'Leak private name';color:#151515}h1{font-family:Georgia}</style></head><body onload="parent.injection=1"><img src="https://private.invalid/c" onerror="parent.injection=1"><iframe src="https://private.invalid/d"></iframe><script>parent.injection=1</script><h1>private@example.invalid</h1></body></html>`,
      ),
    ])
    assert.equal(result.frames, 1)
    assert.equal(result.brand.font, base.font)
    assert.doesNotMatch(result.summary, /private|invalid|script|Leak/i)
    assert.deepEqual(
      await page.evaluate(() => [document.querySelectorAll('iframe').length, !!window.injection]),
      [0, false],
    )
    assert.deepEqual(await app.evaluate(() => global.requests), [])
  })
  await t.test(
    'Viewport rules and role-specific styling survive conflicting inline overrides',
    async () => {
      const page = design(
        'website',
        `<style>body{font-family:Arial;color:#1f2428;display:flex;gap:8px}h1{font-family:Baskerville;color:#1e6099}button{border-radius:1rem;background:#ab4710}@media(max-width:500px){body{background:#ffefd2;gap:18px}}</style>
   <body><h1>Title</h1><p>Body</p><button>Apply</button><video style="background:#ffff00"></video></body>`,
      )
      page.frames[0].w = 390
      const result = await extract([page])
      assert.deepEqual(result.brand, {
        ...base,
        background: '#FFEFD2',
        foreground: '#1F2428',
        accent: '#AB4710',
        heading: 'Baskerville',
        font: 'Arial',
        spacing: 18,
        radius: 16,
      })
    },
  )
  await t.test(
    'Wide sampling includes later folder designs and caps the number of style votes',
    async () => {
      const deck = design('slides', ...Array(100).fill(sample))
      const result = await extract([deck, design('poster', other)])
      assert.equal(result.frames, 96)
      assert.deepEqual(JSON.parse(result.summary).background, [
        ['#FFFBEF', 95],
        ['#5315AC', 1],
      ])
    },
  )
  await t.test('Real Forma slides, empty folders and video-only projects', async () => {
    const result = await page.evaluate(
      (base) => fixture.extractFolder({ data: { designs: [fixture.demoDeck()] } }, base),
      base,
    )
    assert.equal(result.frames, 6)
    assert.equal(result.brand.background, '#F4F1E7')
    assert.equal(result.brand.foreground, '#21201E')
    assert.equal(result.brand.accent, '#FF4C1B')
    assert.deepEqual(
      await extract([design('video', sample), design('free', '<html><body></body></html>')]),
      { frames: 0, summary: '', brand: base },
    )
  })
})
