import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import JSZip from 'jszip'

const png = readFileSync('assets/Sorolla-mini.png')
const font = '/System/Library/Fonts/Supplemental/Arial.ttf'
const hasFont = existsSync(font)
async function archive(contents, compression = 'DEFLATE') {
  const zip = new JSZip()
  for (const [path, content] of Object.entries(contents)) zip.file(path, content, { createFolders: false })
  return zip.generateAsync({ type: 'nodebuffer', compression, streamFiles: true })
}
test('Design imports in a sandboxed renderer without network, providers or project privileges', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-import-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(join(dir, 'fixture.html'), '<!doctype html>')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow,session}=require('electron')
    app.whenReady().then(()=>{
      session.defaultSession.webRequest.onBeforeRequest((request,cb)=>cb({cancel:request.url!==require('node:url').pathToFileURL(__dirname+'/fixture.html').href&&!request.url.startsWith('about:')&&!request.url.startsWith('data:')}))
      global.view=new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
      global.view.loadFile(__dirname+'/fixture.html')
    })
  `,
  )
  const bundle = await build({
    stdin: {
      contents: "export * from './src/archive';export * from './src/html'",
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: 'iife',
    globalName: 'fixture',
    write: false,
    loader: { '.jpg': 'empty' },
  })
  app = await _electron.launch({
    args: [main, '--user-data-dir=' + dir],
    env: { HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin' },
  })
  const page = await app.firstWindow()
  await page.waitForURL('**/fixture.html')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const read = (bytes, name = 'Press kit.zip') =>
    page.evaluate(
      async ({ data, name }) => {
        const file = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name)
        const result = await fixture.importDesign(file)
        window.latest = JSON.stringify(result)
        return {
          design: result.design,
          warnings: result.warnings,
          assets: result.assets.map(({ id, data, name }) => ({ id, name, type: data.split(';')[0] })),
        }
      },
      { data: bytes.toString('base64'), name },
    )
  await t.test(
    'nested root, linked prototype, relative CSS imports, image deduplication and fonts survive offline serialization',
    async () => {
      const result = await read(
        await archive({
          'Project/index.html': `<link rel="stylesheet" href="styles/base.css"><h1 onclick="throw 1">Studio</h1><img src="./media/photo%20one.png?v=3"><a href="screens/item.html#offer">Go</a>
        <script>throw new Error('test')</script><iframe></iframe>`,
          'Project/styles/base.css': `@import "theme/colors.css"; @font-face{font-family:Archive;src:url('../fonts/ui.ttf')} h1{font-family:Archive}`,
          'Project/styles/theme/colors.css': `h1{color:#558822;background:url(../../media/photo%20one.png)}`,
          'Project/media/photo one.png': png,
          'Project/fonts/ui.ttf': hasFont ? readFileSync(font) : Buffer.from('wOF2dummy'),
          'Project/screens/item.html':
            '<p id="offer">About</p><a href="../index.html">Return</a><img src="/media/photo%20one.png">',
          'Project/vendor/ignored.html': '<p>Not a screen</p>',
          '__MACOSX/._index.html': '<p>Metadata</p>',
        }),
      )
      assert.equal(result.design.name, 'Press kit')
      assert.equal(result.design.kind, 'prototype')
      assert.equal(result.design.frames.length, 2)
      assert.equal(result.assets.length, 2)
      assert.equal(result.assets.filter((a) => a.type.startsWith('data:font')).length, 1)
      assert.equal(result.assets.filter((a) => a.type === 'data:image/png').length, 1)
      const [first, second] = result.design.frames
      assert.match(first.html, /data-go="2"/)
      assert.match(first.html, /data-go-hash="offer"/)
      assert.match(second.html, /data-go="1"/)
      assert.doesNotMatch(first.html, /script|onclick|iframe|@import|\.{2}\//)
      const state = await page.evaluate(async (hasFont) => {
        const { design, assets } = JSON.parse(window.latest)
        const board = design.frames[0]
        const doc = fixture.parse(board.html)
        fixture.modify(board, doc.querySelector('h1').dataset.s, (el) =>
          fixture.setText(el, 'Edited offline'),
        )
        const iframe = document.createElement('iframe')
        iframe.sandbox = 'allow-same-origin'
        iframe.srcdoc = fixture.renderHTML(board, assets, false)
        await new Promise((resolve) => {
          iframe.onload = resolve
          document.body.append(iframe)
        })
        const content = iframe.contentDocument
        const style = iframe.contentWindow.getComputedStyle(content.querySelector('h1'))
        await content.fonts.ready
        const result = {
          text: content.querySelector('h1').textContent,
          color: style.color,
          embedded: style.backgroundImage.includes('data:image/png'),
          loaded: content.images[0].naturalWidth > 0,
          font: !hasFont || [...content.fonts][0]?.status === 'loaded',
        }
        iframe.remove()
        return result
      }, hasFont)
      assert.deepEqual(state, {
        text: 'Edited offline',
        color: 'rgb(85, 136, 34)',
        embedded: true,
        loaded: true,
        font: true,
      })
    },
  )

  await t.test(
    'static components apply preview sizes, declared defaults, helmet styles and local blob images without running scripts',
    async () => {
      const result = await read(
        await archive(
          {
            'Kit/index.html': '<div id="root">Loading…</div><script src="bundle.js"></script>',
            'Kit/Studio.dc.html': `<script src="support.js"></script><x-dc><helmet><style>body{margin:0}</style></helmet>
      <h1 style="color:{{accent}}">Workshop</h1><p>{{subtitle}}</p><img src="/_blob/image"></x-dc>
      <script data-dc-script data-props='{"accent":{"default":"#11ffee"},"subtitle":{"default":"Study"},"$preview":{"width":656,"height":412}}'>document.title='Danger'</script>`,
            'Kit/support.js': 'document.body.innerText="danger"',
            'Kit/_blobs/image': png,
          },
          'STORE',
        ),
      )
      assert.equal(result.design.frames.length, 1)
      const [item] = result.design.frames
      assert.deepEqual([item.w, item.h], [656, 412])
      assert.match(item.html, /body\{margin:0\}/)
      assert.match(item.html, /#11ffee/)
      assert.match(item.html, /Study/)
      assert.doesNotMatch(item.html, /script|Danger|x-dc|helmet/)
      assert.equal(result.assets.length, 1)
      assert.match(result.warnings.join(' '), /static/)
    },
  )

  await t.test('deck-stage and x-import produce ordered editable slides at declared size', async () => {
    for (const tag of ['deck-stage', 'x-import']) {
      const data = `<x-dc><helmet><style>body{margin:0}</style></helmet><${tag} component-from-global-scope="deck-stage" width="1600" height="900">
        <section data-label="Cover"><h1>Introduction</h1><a href="#next">Next</a></section>
        <section data-label="Results" id="next" hidden><h2>Impact</h2></section></${tag}></x-dc>`
      const { design } = await read(Buffer.from(data), 'Presentation.dc.html')
      assert.equal(design.kind, 'slides')
      assert.deepEqual(
        design.frames.map((f) => [f.name, f.w, f.h]),
        [
          ['Cover', 1600, 900],
          ['Results', 1600, 900],
        ],
      )
      assert.match(design.frames[0].html, /data-go="2"/)
      assert.doesNotMatch(design.frames[0].html, /Impact/)
      assert.doesNotMatch(design.frames[1].html, /Introduction|<section[^>]*hidden/)
      assert.match(design.frames[1].html, /<h2 data-s=/)
    }
  })

  await t.test('deck manifest controls order, aspect ratio and shared styles over the shell', async () => {
    const { design } = await read(
      await archive({
        'pack/index.html': '<h1>Editor shell</h1>',
        'pack/project/deck.json': JSON.stringify({
          order: ['intro', 'detail'],
          title: 'Launch',
          size: '4:3',
        }),
        'pack/project/deck.css': 'h2{font-size:97px}',
        'pack/project/slides/detail.html': '<section id="detail"><h2>Results</h2></section>',
        'pack/project/slides/intro.html': '<section id="intro"><h2>Introducing</h2></section>',
      }),
    )
    assert.equal(design.name, 'Launch')
    assert.equal(design.kind, 'slides')
    assert.deepEqual(
      design.frames.map((f) => f.name),
      ['Introducing', 'Results'],
    )
    assert.ok(design.frames.every((f) => f.w / f.h === 4 / 3 && f.html.includes('97px')))
  })
  await t.test('canvas manifest preserves order, dimensions, titles and spatial grouping', async () => {
    const { design } = await read(
      await archive({
        'pack/project/canvas.json': JSON.stringify({
          order: ['Main.dc.html', 'Mobile.dc.html'],
          title: 'Catalog',
          pages: [{ id: 'p', name: 'Store' }],
          boards: {
            'Mobile.dc.html': { x: 932, y: 12, w: 390, h: 844, page: 'p' },
            'Main.dc.html': { title: 'Desktop', x: 12, y: 12, w: 880, h: 900, page: 'p' },
          },
        }),
        'pack/project/Mobile.dc.html': '<p>Compact</p>',
        'pack/project/Main.dc.html': '<p>Wide</p>',
        'pack/index.html': '<p>Viewer</p>',
      }),
    )
    assert.equal(design.kind, 'free')
    assert.deepEqual(
      design.frames.map((f) => [f.name, f.w, f.h, f.x, f.y]),
      [
        ['Store · Desktop', 880, 900, 12, 12],
        ['Store · Mobile', 390, 844, 932, 12],
      ],
    )
  })
  await t.test(
    'local SVG assets are sanitized, missing logos retain editable labels and CSS-only graphics survive',
    async () => {
      const { design, assets, warnings } = await read(
        await archive({
          './index.html':
            '<img src="./logo.svg"><img src="https://invalid.invalid/example.png" alt="Studio">',
          './logo.svg':
            '<svg width="30" height="30" xmlns="http://www.w3.org/2000/svg"><script>throw 1</script><rect width="30" height="30" onclick="throw 2"/></svg>',
          './ornament.html': '<div style="width:60px;height:60px;background:orange"></div>',
        }),
      )
      assert.equal(design.frames.length, 2)
      assert.match(design.frames[0].html, /<span data-s="[^"]+">Studio/)
      assert.doesNotMatch(design.frames[0].html, /invalid\.invalid/)
      assert.match(warnings.join(' '), /remote/)
      assert.equal(assets[0].type, 'data:image/svg+xml')
      const svg = await page.evaluate(() => atob(JSON.parse(window.latest).assets[0].data.split(',')[1]))
      assert.doesNotMatch(svg, /onclick|script/)
      assert.match(svg, /<rect/)
    },
  )
  await t.test(
    'fails clearly for traversal, incomplete or script-only projects, forged sizes, corrupt CRCs and malformed ZIP files',
    async () => {
      for (const path of ['../page.html', 'folder/%2e%2e/page.html', 'C:\\page.html', '/page.html'])
        await assert.rejects(read(await archive({ [path]: '<h1>Test</h1>' })), /unsafe/)
      await assert.rejects(
        read(
          await archive({
            'index.html': '<div id="root"></div><script src="app.js"></script>',
            'app.js': 'document.body.textContent=123',
          }),
        ),
        /Script-only/,
      )
      await assert.rejects(
        read(await archive({ 'project/deck.json': '{"order":["missing"]}' })),
        /missing HTML/,
      )
      await assert.rejects(read(Buffer.from('not a zip')), /damaged/)
      await assert.rejects(
        read(await archive({ 'index.html': '<h1>One</h1>', './index.html': '<h1>Two</h1>' })),
        /duplicate/,
      )
      const valid = await archive({ 'index.html': '<p>' + 'a'.repeat(2048) + '</p>' })
      const central = valid.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]))
      for (const [offset, n, why] of [
        [24, 70 * 1024 * 1024, /64 MB/],
        [24, 3, /damaged/],
        [16, 12, /damaged/],
        [38, 0xa0000000, /unsafe/],
        [8, 1, /unencrypted/],
      ]) {
        const changed = Buffer.from(valid)
        changed.writeUInt32LE(n, central + offset)
        await assert.rejects(read(changed), why)
      }
    },
  )
})
