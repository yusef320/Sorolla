import test from 'node:test'
import assert from 'node:assert/strict'
import { canvas, png, hash, text, archive } from './fixtures/figma.mjs'
import { build } from 'esbuild'
import { withStudio } from '../scripts/studio-regression.mjs'
import { inflateFig } from '../desktop/fig-compression.ts'

test('A native .fig opens as two editable local frames with the original picture', async () => {
  const bundle = await build({
    entryPoints: ['src/archive.ts'],
    globalName: 'archive',
    format: 'iife',
    bundle: true,
    write: false,
    loader: { '.jpg': 'empty' },
  })
  await withStudio(async ({ page, saved, turns }) => {
    const initial = await saved()
    const calls = []
    await page.exposeFunction('inflateNative', async (data, schema) => {
      calls.push(schema)
      return [...(await inflateFig(Uint8Array.from(data), schema))]
    })
    await page.addInitScript({
      content:
        'if(window===window.top){' +
        bundle.outputFiles[0].text +
        ';window.importDesign=archive.importDesign}',
    })
    await page.reload()
    const read = async (entries) =>
      page.evaluate(
        async (base64) => {
          window.studio.inflateFig = async (chunk, schema) =>
            Uint8Array.from(await window.inflateNative([...chunk], schema))
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
          return window.importDesign(new File([bytes], 'Marina.fig'))
        },
        await archive(entries),
      )
    const { design, assets, warnings } = await read({
      'canvas.fig': canvas,
      ['images/' + hash.toString('hex')]: png,
    })
    assert.deepEqual(calls, [true, false])
    assert.equal(design.name, 'Marina')
    assert.deepEqual(warnings, [])
    assert.deepEqual(
      design.frames.map((f) => [f.w, f.h]),
      [
        [320, 200],
        [240, 240],
      ],
    )
    assert.match(design.frames[0].html, /Puerto &amp; Sol/)
    assert.equal(assets.length, 1)
    assert.equal(assets[0].data, 'data:image/png;base64,' + png.toString('base64'))
    assert.ok(design.frames[1].html.includes('@asset(' + assets[0].id + ')'))

    await assert.rejects(read({ 'meta.json': '{}' }), /Figma/i)
    await assert.rejects(read({ 'canvas.fig': canvas.subarray(0, -1) }), /damaged/i)
    const damaged = Buffer.from(canvas)
    damaged[16] = 255 // Invalid DEFLATE block in an otherwise valid ZIP.
    await assert.rejects(read({ 'canvas.fig': damaged }), /damaged|compression/i)
    const preview = await read({ 'canvas.fig': Buffer.from('unsupported'), 'thumbnail.png': png })
    assert.match(preview.warnings.join(' '), /thumbnail/i)
    assert.equal(preview.assets[0].data, assets[0].data)

    Object.assign(initial.d, design, { id: initial.d.id })
    initial.w.data.assets.push(...assets)
    await page.evaluate((state) => window.studio.save(JSON.stringify(state)), initial.state)
    await page.reload()
    const frames = page.locator('.board iframe')
    const home = frames.nth(0).contentFrame()
    const title = home.getByText(text, { exact: true })
    await title.waitFor()
    assert.ok(await title.getAttribute('data-s'))
    assert.deepEqual(
      await title.evaluate((element) => {
        const style = getComputedStyle(element)
        const banner = getComputedStyle(document.elementFromPoint(28, 28))
        return [style.fontSize, style.fontWeight, style.color, banner.backgroundColor, banner.borderRadius]
      }),
      ['24px', '700', 'rgb(255, 255, 255)', 'rgb(0, 0, 255)', '8px'],
    )
    const imageLayer = frames.nth(1).contentFrame().locator('img')
    await imageLayer.waitFor()
    assert.equal(await imageLayer.getAttribute('src'), assets[0].data)
    assert.deepEqual(
      await imageLayer.evaluate(async (img) => {
        await img.decode()
        const context = document.createElement('canvas').getContext('2d')
        context.drawImage(img, 0, 0)
        return [img.width, img.height, ...context.getImageData(0, 0, 1, 1).data]
      }),
      [200, 200, 0, 255, 255, 255],
    )
    assert.deepEqual(await turns(), [])
  })
})
