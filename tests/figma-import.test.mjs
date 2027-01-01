import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { withStudio } from '../scripts/studio-regression.mjs'

const box = (x, y, width, height) => ({ absoluteBoundingBox: { x, y, width, height } })
const file = JSON.parse(
  readFileSync(new URL('../docs/examples/coastal-study.json', import.meta.url), 'utf8'),
)
const home = file.document.children[0].children[0].children[0]
home.children.push({ type: 'TEXT', visible: false, characters: 'Private' })
file.document.children.push({ type: 'CANVAS', visible: false, children: [home] })

test('Leaving Import cancels an outstanding file read even when the panel reopens', async () => {
  await withStudio(async ({ page, click, saved }) => {
    const before = (await saved()).d.id
    await page.evaluate(() => {
      window.studio.importFile = () => new Promise((resolve) => (window.finishPicker = resolve))
    })
    const panel = page.locator('.import-drop')
    const open = () => click('Import design', page.locator('.sidebar'))
    await open()
    await click('Choose file', panel)
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached' })
    await open()
    await panel.waitFor()
    assert.equal(await panel.getAttribute('aria-busy'), 'false')
    await page.evaluate(async () => {
      window.finishPicker({ name: 'Stale.html', data: '<body>Cancelled</body>' })
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    })
    assert.ok(await panel.isVisible())
    assert.equal((await saved()).d.id, before)
  })
})

test('Import design converts a Figma document locally and preserves an editable copy', async () => {
  await withStudio(async ({ page, click, saved, turns, shot }) => {
    const start = () => click('Import design', page.locator('.sidebar'))
    const drop = async (data) => {
      await page.locator('.import-drop').evaluate((target, payload) => {
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File([JSON.stringify(payload)], 'export.json'))
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
      }, data)
    }
    await start()
    await page.locator('.import-formats').getByText(/Figma/).waitFor()
    await shot('import-options')
    for (const [invalid, error] of [
      [{ unrelated: true }, /Figma document/],
      [{ type: 'DOCUMENT', children: [] }, /No visible/],
      [{ type: 'FRAME' }, /dimensions/],
      [{ type: 'CANVAS', children: Array(49).fill(home) }, /48 Figma frames/],
    ]) {
      await drop(invalid)
      await page.locator('.import-design [role="alert"]').filter({ hasText: error }).waitFor()
    }
    file.document.children[0].children.push({ type: 'LINE', ...box(0, 0, 350, 0) })
    await drop(file)
    await page.locator('.import-drop').waitFor({ state: 'detached' })
    const frame = page.locator('.board').first().frameLocator('iframe')
    const greeting = frame.getByText('Morning light', { exact: true })
    await greeting.waitFor()
    const { d } = await saved()
    assert.equal(d.name, 'Coastal study')
    assert.deepEqual(
      d.frames.map(({ name, w, h }) => [name, w, h]),
      [['Morning light', 390, 844]],
    )
    assert.doesNotMatch(d.frames[0].html, /Private/)
    assert.ok((await frame.locator('svg path[fill-rule=evenodd]').count()) >= 10)
    assert.deepEqual(
      await greeting.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return [r.x, r.y, r.width, r.height, getComputedStyle(el).fontSize, !!el.dataset.s]
      }),
      [24, 43, 310, 48, '40px', true],
    )
    await page.reload()
    await greeting.waitFor()
    await shot('figma-import')
    const bounds = await greeting.boundingBox()
    await page.mouse.dblclick(bounds.x + 14, bounds.y + bounds.height / 2)
    const editor = page.getByRole('dialog', { name: 'Edit text' })
    await editor.waitFor()
    await click('Increase font size', editor)
    await click('Save', editor)
    // Saving replaces the iframe document. Resolve the layer again on each poll.
    await page.waitForFunction(
      () =>
        document.querySelector('.board iframe')?.contentDocument?.querySelector('[aria-label="Greeting"]')
          ?.style.fontSize === '41px',
    )
    assert.equal(await greeting.evaluate((el) => getComputedStyle(el).fontSize), '41px')
    assert.match((await saved()).d.frames[0].html, /font-size: 41px/)
    assert.equal((await saved()).d.name, 'Coastal study')
    await start()
    await page.evaluate(
      (json) => {
        window.studio.importFile = async () => ({
          name: 'Selected.json',
          data: new TextEncoder().encode(JSON.stringify(json)),
        })
      },
      {
        nodes: {
          '15:2': {
            document: {
              ...home,
              name: 'Selection',
              children: [
                {
                  type: 'TEXT',
                  characters: '<script>credential</script> @asset(forma)',
                  ...box(0, 200, 200, 50),
                },
                {
                  type: 'RECTANGLE',
                  ...box(0, 250, 120, 120),
                  fills: [{ type: 'IMAGE', imageRef: 'https://invalid.invalid/pic' }],
                },
              ],
            },
          },
        },
      },
    )
    await click('Choose file', page.locator('.import-drop'))
    await page.locator('.import-drop').waitFor({ state: 'detached' })
    const selection = (await saved()).d
    assert.equal(selection.name, 'Selected')
    assert.doesNotMatch(selection.frames[0].html, /<script>|@asset\(|invalid\.invalid/)
    assert.match(selection.frames[0].html, /&lt;script&gt;/)
    assert.deepEqual(await turns(), [])
  })
})
