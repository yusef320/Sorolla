import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { withStudio } from '../scripts/studio-regression.mjs'

test('Reopening exported HTML keeps the phone viewport', async () => {
  await withStudio(async ({ page, click, saved }) => {
    await page.evaluate(() => {
      window.studio.importFile = async () => ({
        name: 'Gallery.html',
        data: new TextEncoder().encode(
          '<head><meta name="sorolla-size" content="390x844"></head><body><h1>Gallery</h1></body>',
        ),
      })
    })
    await click('Import design', page.locator('.sidebar'))
    await click('Choose file', page.locator('.import-drop'))
    await page
      .locator('.board iframe')
      .first()
      .contentFrame()
      .getByRole('heading', { name: 'Gallery' })
      .waitFor()
    const [frame] = (await saved()).d.frames
    assert.deepEqual([frame.w, frame.h], [390, 844])
  })
})

test('visual imports stay local and render in the studio canvas', async (t) => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents:
        "export * from './src/visual-import';export {normalize,renderHTML,renderFrames} from './src/html'",
    },
    format: 'iife',
    globalName: 'visual',
    bundle: true,
    write: false,
    loader: { '.jpg': 'empty' },
  })
  await withStudio(async ({ page, saved }) => {
    const initial = await saved()
    await page.addInitScript({ content: bundle.outputFiles[0].text + ';window.visual = visual;' })
    await page.reload()
    const read = (svg, name = 'Waterfront.svg') =>
      page.evaluate(async ({ svg, name }) => visual.importVisual(new File([svg], name)), { svg, name })
    const artwork = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="360px" viewBox="0 0 180 90">
  <style>.sky{fill:#0055cc}</style>
  <defs><linearGradient id="sun"><stop stop-color="#ff3344"/><stop offset="1" stop-color="#ff3344"/></linearGradient></defs>
  <rect class="sky" width="180" height="90"/>
  <circle cx="90" cy="45" r="30" fill="url(#sun)"/>
  <text x="15" y="80" fill="white">Sunrise</text>
</svg>`
    const art = await read(artwork)
    await t.test(
      'missing local media blocks only affected exports, including after a preview',
      async () => {
        const result = await page.evaluate(async () => {
          const generated = 'abababab-1234-1234-1234-123456789012'
          const id = 'media-' + generated
          const asset = { id, generated, data: '@media(' + generated + ')' }
          const assets = Object.freeze([asset])
          const frame = { name: 'Intro', html: '<video src="&#64;asset(' + id + ')"></video>' }
          const preview = visual.renderHTML(frame, assets)
          const error = await visual.renderFrames([frame], assets).then(
            () => '',
            (e) => e.message,
          )
          const [other] = await visual.renderFrames([{ html: '<p>Outro</p>' }], assets)
          asset.data = 'data:video/mp4;base64,AAAA'
          const [recovered] = await visual.renderFrames([frame], assets)
          return { preview, error, other, recovered }
        })
        assert.doesNotMatch(result.preview, /<video|@media\(/)
        assert.match(result.error, /Intro.*missing/i)
        assert.match(result.other, /Outro/)
        assert.match(result.recovered, /data:video\/mp4;base64,AAAA/)
      },
    )
    await t.test('editable geometry, text, gradients and CSS survive normalization', async () => {
      const { design, assets, warnings } = art
      const [frame] = design.frames
      assert.equal(design.name, 'Waterfront')
      assert.equal(design.kind, 'free')
      assert.equal(assets.length, 0)
      assert.deepEqual(warnings, [])
      assert.deepEqual([frame.w, frame.h], [360, 180])
      assert.match(frame.html, /<text[^>]+data-s="[^"]+">Sunrise<\/text>/)
      assert.match(frame.html, /<circle[^>]+data-s="[^"]+"/)
      assert.match(frame.html, /url\(#sun\)/)
      assert.equal(await page.evaluate((html) => visual.normalize(html), frame.html), frame.html)
      const print = (await read('<svg width="4in" height="108pt"><path d="M0 0h20v20z"/></svg>')).design
        .frames[0]
      assert.deepEqual([print.w, print.h], [384, 144])
      assert.match(print.html, /viewBox="0 0 384 144"/)
    })
    await t.test('strips active markup, foreign resources, CSS URLs and workspace references', async () => {
      const { design, warnings } =
        await read(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200" onload="bad()">
        <script>bad()</script><foreignObject><iframe src="https://invalid.invalid"/></foreignObject>
        <style>@import "https://invalid.invalid/style";</style>
        <image href="https://invalid.invalid/image"/>
        <rect width="100" height="100" fill="u&#114;l(//invalid.invalid/paint)" data-go="2" data-s="spoof" onclick="bad()" />
        <path d="M0 0h20v20z" style="fill:u\\72l(//invalid.invalid/other)"/>
        <animateTransform attributeName="transform" type="translate"/>
        <a href="javascript:bad()"><text>@asset(private)</text></a>
      </svg>`)
      assert.ok(warnings.length)
      assert.doesNotMatch(
        design.frames[0].html,
        /invalid\.invalid|bad\(|@asset|script|animate|foreignObject|data-go|spoof/i,
      )
    })
    await t.test('symbols and filters stay intact as a single safe image', async () => {
      const { design, assets } = await read(`<svg viewBox="0 0 200 100">
        <defs><filter id="soft"><feGaussianBlur stdDeviation="1"/></filter><path id="dot" d="M0 0h200v100H0Z" fill="#00ff00"/></defs>
        <use href="#dot" filter="url(#soft)"/><script>bad()</script><image href="https://invalid.invalid/image"/>
      </svg>`)
      assert.equal(assets.length, 1)
      assert.ok(design.frames[0].html.includes('@asset(' + assets[0].id + ')'))
      assert.match(assets[0].data, /^data:image\/svg\+xml;base64,/)
      const svg = Buffer.from(assets[0].data.split(',')[1], 'base64').toString()
      assert.match(svg, /<use href="#dot"/)
      assert.match(svg, /<feGaussianBlur/)
      assert.doesNotMatch(svg, /bad\(|invalid\.invalid/)
      assert.deepEqual(
        await page.evaluate(async (data) => {
          const img = new Image()
          img.src = data
          await img.decode()
          const context = document.createElement('canvas').getContext('2d')
          context.drawImage(img, 0, 0)
          return [...context.getImageData(50, 50, 1, 1).data]
        }, assets[0].data),
        [0, 255, 0, 255],
      )
    })
    await t.test('retains the original image bytes in replaceable image layers', async () => {
      const formats = await page.evaluate(async () => {
        const canvas = document.createElement('canvas')
        canvas.width = 240
        canvas.height = 120
        const context = canvas.getContext('2d')
        context.fillStyle = '#ff0033'
        context.fillRect(0, 0, 240, 120)
        const results = []
        for (const ext of ['png', 'jpg', 'WEBP', 'gif']) {
          const data =
            ext === 'gif'
              ? 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
              : canvas.toDataURL('image/' + (ext === 'jpg' ? 'jpeg' : ext.toLowerCase()))
          const file = new File(
            [Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0))],
            'Scene.' + ext,
          )
          const { design, assets } = await visual.importVisual(file)
          const [frame] = design.frames
          const source = visual.renderHTML(frame, assets)
          results.push([
            frame.w,
            frame.h,
            assets[0].data === data,
            source.includes(data),
            frame.html.includes('@asset(' + assets[0].id + ')'),
          ])
          if (ext === 'png') {
            const nested = await visual.importVisual(
              new File(
                ['<svg viewBox="0 0 240 120"><image width="240" height="120" href="' + data + '"/></svg>'],
                'image.svg',
              ),
            )
            results.push([
              240,
              120,
              nested.assets[0]?.data === data,
              visual.renderHTML(nested.design.frames[0], nested.assets).includes(data),
              nested.design.frames[0].html.includes('@asset('),
            ])
          }
        }
        return results
      })
      assert.deepEqual(formats, [
        ...Array(4).fill([240, 120, true, true, true]),
        [100, 100, true, true, true],
      ])
    })
    await t.test(
      'rejects invalid files, broken geometry, empty scripts and oversized sources',
      async () => {
        for (const source of [
          '<svg>',
          '<html></html>',
          '<svg><script>bad()</script></svg>',
          '<svg viewBox="0 0 0 10"><path/></svg>',
          '<!DOCTYPE svg [<!ENTITY x "x">]><svg><text>&x;</text></svg>',
        ])
          await assert.rejects(read(source), /valid SVG/)
        await assert.rejects(read(artwork, 'image.png'), /unreadable/)
        await assert.rejects(read('GIF89a', 'image.gif'), /unreadable/)
        await assert.rejects(read('x'.repeat(3 * 1024 * 1024 + 1)), /3 MB/)
      },
    )
    await t.test('renders the imported SVG with its original colors in the editor canvas', async () => {
      Object.assign(initial.d, art.design, { id: initial.d.id })
      await page.evaluate((state) => window.studio.save(JSON.stringify(state)), initial.state)
      await page.reload()
      const board = page.locator('.board iframe').first()
      const svg = board.contentFrame().locator('svg').first()
      await svg.waitFor()
      assert.equal(await svg.locator('text').textContent(), 'Sunrise')
      const pixels = await svg.screenshot({ animations: 'disabled', scale: 'css' })
      const samples = await page.evaluate(async (data) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + data
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.width
        canvas.height = img.height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0)
        return [0.1, 0.5].map((x) => [...ctx.getImageData(img.width * x, img.height / 2, 1, 1).data])
      }, pixels.toString('base64'))
      assert.deepEqual(samples, [
        [0, 85, 204, 255],
        [255, 51, 68, 255],
      ])
    })
  })
})
