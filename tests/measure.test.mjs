import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fixture = await build({
  entryPoints: ['src/measure.ts'],
  bundle: true,
  format: 'iife',
  globalName: 'geometry',
  write: false,
})

test('Group operations preserve extents, use actual sizes and reject impossible distribution', () => {
  const { groupMoves } = new Function(fixture.outputFiles[0].text + ';return geometry')()
  const a = { id: 'a', x: 10, y: 15, width: 32, height: 20 }
  const b = { id: 'b', x: 61, y: 43, width: 19, height: 25 }
  const c = { id: 'c', x: 109, y: 107, width: 43, height: 30 }
  const boxes = Object.freeze([c, a, b])
  assert.deepEqual(groupMoves(boxes, 'distribute-x'), [{ id: 'b', dx: 5, dy: 0 }])
  assert.deepEqual(groupMoves(boxes, 'distribute-y'), [{ id: 'b', dx: 0, dy: 15.5 }])
  for (const [action, dim, coord, factor, expected] of [
    ['left', 'width', 'x', 0, 10],
    ['center', 'width', 'x', 0.5, 81],
    ['right', 'width', 'x', 1, 152],
    ['top', 'height', 'y', 0, 15],
    ['middle', 'height', 'y', 0.5, 76],
    ['bottom', 'height', 'y', 1, 137],
  ]) {
    const moves = groupMoves(boxes, action)
    for (const box of boxes) {
      const delta = moves.find((m) => m.id === box.id)?.['d' + coord] ?? 0
      assert.equal(box[coord] + delta + factor * box[dim], expected, action)
    }
  }
  assert.deepEqual(groupMoves([a, b], 'distribute-x'), [])
  assert.deepEqual(groupMoves([a, { ...b, x: 66.01 }, c], 'distribute-x'), [])
  assert.deepEqual(groupMoves([a, b, b], 'distribute-x'), [])
  assert.deepEqual(groupMoves([a, { ...b, width: 110 }, c], 'distribute-x'), [])
  assert.deepEqual(groupMoves([a, { ...b, x: NaN }, c], 'left'), [])
})

test('Live sandboxed iframe measurements', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-measure-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(
    main,
    `
    const {app,BrowserWindow}=require('electron')
    app.whenReady().then(()=>{
      global.win=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
      win.loadFile(__dirname+'/test.html')
    })
  `,
  )
  writeFileSync(
    join(dir, 'test.html'),
    '<!doctype html><iframe width="1280" height="760" style="transform:scale(.375)" sandbox="allow-same-origin"></iframe>',
  )
  app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  const page = await app.firstWindow()
  await page.waitForURL('**/test.html')
  await page.addScriptTag({ content: fixture.outputFiles[0].text })
  const render = async (boxes, extra = '') => {
    const html =
      '<!doctype html><style>article{position:absolute;width:80px;height:50px}</style><main data-s="parent">' +
      boxes
        .map(
          ([x, y, css = ''], i) =>
            '<article data-s="b' +
            i +
            '" style="left:' +
            x +
            'px;top:' +
            y +
            'px;' +
            css +
            '">Private comment</article>',
        )
        .join('') +
      extra +
      '</main>'
    await page.evaluate(
      (html) =>
        new Promise((resolve) => {
          const frame = document.querySelector('iframe')
          frame.onload = () => resolve()
          frame.srcdoc = html
        }),
      html,
    )
  }
  const read = (id = 'b1') =>
    page.evaluate((id) => geometry.measure(document.querySelector('iframe').contentDocument, id), id)

  await t.test(
    'Design px survive canvas zoom. Two independent fixes remove the visual errors.',
    async () => {
      await render(
        [
          [20, 30],
          [124, 32],
          [224, 30],
        ],
        '<aside data-s="hidden" style="position:absolute;left:106px;top:31px;opacity:0;width:10px;height:50px"></aside>',
      )
      const before = await read()
      assert.deepEqual(before.selected, {
        id: 'b1',
        x: 124,
        y: 32,
        width: 80,
        height: 50,
        label: 'Article',
      })
      assert.deepEqual(
        before.neighbors.map((b) => b.id),
        ['b0', 'b2'],
      )
      assert.deepEqual(
        before.gaps.map((g) => [g.axis, g.value, g.x1, g.x2]),
        [
          ['x', 24, 100, 124],
          ['x', 20, 204, 224],
        ],
      )
      assert.deepEqual(
        before.issues.map((i) => [i.kind, i.id, i.dx, i.dy, i.actual, i.target]),
        [
          ['alignment', 'b1', 0, -2, 32, 30],
          ['spacing', 'b1', -2, 0, 24, 22],
        ],
      )
      assert.match(before.summary, /horizontal gap 24 px/)
      assert.doesNotMatch(before.summary, /Private|hidden/)
      assert.deepEqual((await read('b0')).issues, before.issues)
      const after = await page.evaluate((issues) => {
        const doc = document.querySelector('iframe').contentDocument
        const el = doc.querySelector('[data-s=b1]')
        el.style.translate = issues[1].dx + 'px ' + issues[0].dy + 'px'
        return geometry.measure(doc, el)
      }, before.issues)
      assert.deepEqual(after.issues, [])
      assert.deepEqual(
        after.gaps.map((g) => g.value),
        [22, 22],
      )
    },
  )

  await t.test('Vertical column plus perpendicular row. Consensus can identify an endpoint.', async () => {
    await render([
      [80, 10],
      [80, 80],
      [80, 150],
      [82, 223],
      [180, 80],
    ])
    const m = await read()
    assert.deepEqual(
      m.row.map((b) => b.id),
      ['b1', 'b4'],
    )
    assert.deepEqual(
      m.column.map((b) => b.id),
      ['b0', 'b1', 'b2', 'b3'],
    )
    assert.deepEqual(
      m.gaps.filter((g) => g.axis === 'y').map((g) => g.value),
      [20, 20, 23],
    )
    assert.deepEqual(
      m.issues.map((i) => [i.id, i.dx, i.dy]),
      [
        ['b3', -2, 0],
        ['b3', 0, -3],
      ],
    )
  })

  await t.test('A 20 / 22 / 20 row can be fixed in one group edit without moving the ends', async () => {
    await render([
      [10, 30],
      [110, 30],
      [212, 30],
      [312, 30],
    ])
    const m = await read()
    assert.equal(m.issues.length, 1)
    assert.equal(m.issues[0].target, 20.67)
    assert.deepEqual(m.issues[0].moves, [
      { id: 'b1', dx: 0.67, dy: 0 },
      { id: 'b2', dx: -0.67, dy: 0 },
    ])
  })

  await t.test('Spacing advice preserves existing grid tracks and respects the artboard', async () => {
    await render([
      [20, 30],
      [124, 30],
      [224, 30],
      [20, 110],
      [124, 110],
      [224, 110],
    ])
    const grid = await read()
    assert.deepEqual(
      grid.gaps.map((g) => g.value),
      [24, 20, 30],
    )
    assert.deepEqual(grid.issues, [])
    await render([
      [0, 30],
      [98, 30],
      [198, 30],
      [298, 30],
    ])
    assert.deepEqual((await read()).issues, [])
  })

  await t.test(
    'No warnings for intentional separation, subpixel rounding or differently sized centered items',
    async () => {
      for (const boxes of [
        [
          [20, 30],
          [120, 30],
          [291, 30],
        ],
        [
          [20, 30],
          [120.3, 30.2],
          [220, 30],
        ],
        [
          [20, 30],
          [120, 32, 'height:46px'],
          [220, 30],
        ],
        [
          [20, 30],
          [120, 30],
        ],
        [
          [20, 30],
          [120, 31, 'visibility:hidden'],
          [220, 30],
        ],
      ]) {
        await render(boxes)
        assert.deepEqual((await read('b0')).issues, [])
      }
    },
  )

  await t.test(
    'Bounded overlay density. Invalid, foreign, off-frame and disconnected nodes are ignored.',
    async () => {
      await render(Array.from({ length: 10 }, (_, i) => [10 + i * 100, 40]))
      const m = await read('b4')
      assert.deepEqual(
        m.row.map((b) => b.id),
        ['b2', 'b3', 'b4', 'b5', 'b6'],
      )
      assert.equal(m.gaps.length, 4)
      assert.equal(await read('missing'), null)
      const ignored = await page.evaluate(() => {
        const frame = document.querySelector('iframe'),
          doc = frame.contentDocument
        const other = new DOMParser().parseFromString('<p data-s="b1">Foreign</p>', 'text/html')
        const foreign = other.querySelector('p')
        const results = [
          geometry.measure(other, 'b1'),
          geometry.measure(doc, foreign),
          geometry.measure(doc, 'b1', { w: 80, h: 80 }),
          geometry.measureBox(document, frame),
        ]
        frame.remove()
        return [...results, geometry.measure(doc, 'b1')]
      })
      assert.deepEqual(ignored, [null, null, null, null, null])
    },
  )
})
