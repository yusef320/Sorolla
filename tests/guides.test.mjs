import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { transform } from 'esbuild'
import { _electron } from 'playwright-core'
import electron from 'electron'

const { code } = await transform(readFileSync('src/guides.ts', 'utf8'), { loader: 'ts', format: 'esm' })
const { snapMove, distances } = await import('data:text/javascript,' + encodeURIComponent(code))
const box = (x, y, w, h) => ({ x, y, w, h })
const peers = [box(40, 80, 60, 50), box(210, 80, 80, 40)]
const moving = box(130, 240, 40, 60)
const lengths = (lines, kind) => lines.filter((l) => l.kind === kind).map((l) => l.end - l.start)

test('unequal rectangles snap by actual gaps and edge positions at different zoom levels', () => {
  for (const z of [0.2, 0.5, 1, 2, 4]) {
    const { move, lines } = snapMove(moving, { x: 5 + 2 / z, y: -160 + 2 / z }, peers, z)
    assert.deepEqual(move, { x: 5, y: -160 })
    assert.deepEqual(lengths(lines, 'equal'), [35, 35])
    assert(lines.some((l) => l.kind === 'align' && l.axis === 'x' && l.at === 80))
  }
  const vertical = ({ x, y, w, h }) => box(y, x, h, w)
  const column = snapMove(vertical(moving), { x: -160, y: 3 }, peers.map(vertical), 1)
  assert.deepEqual(column.move, { x: -160, y: 5 })
  assert.deepEqual(lengths(column.lines, 'equal'), [35, 35])
})
test('repeat adjacent spacing at either end of a row without snapping to a different row', () => {
  const items = [box(100, 50, 45, 33), box(169, 50, 87, 20), box(261, 150, 55, 55)]
  const before = snapMove(box(0, 51, 60, 20), { x: 13, y: 0 }, items, 1)
  const after = snapMove(box(0, 51, 60, 20), { x: 282, y: 0 }, items, 1)
  assert.deepEqual(before.move, { x: 16, y: 0 })
  assert.deepEqual(after.move, { x: 280, y: 0 })
  for (const result of [before, after]) assert.deepEqual(lengths(result.lines, 'equal'), [24, 24])
  const separate = snapMove(box(0, 92, 60, 20), { x: 282, y: 0 }, items, 1)
  assert.deepEqual(lengths(separate.lines, 'equal'), [])
  assert.equal(separate.move.x, 282)
})
test('parent centers, opposite edges, fractional alignment, threshold and grid fallback', () => {
  const frame = box(-100, 35, 801, 540)
  const item = box(10, 20, 20, 60)
  const center = snapMove(item, { x: 282, y: 254 }, [], 1, 1, [frame])
  assert.deepEqual(center.move, { x: 280.5, y: 255 })
  assert.equal(center.lines.length, 2)
  const opposite = snapMove(item, { x: 670, y: 0 }, [box(701, 0, 300, 200)], 1)
  assert.equal(opposite.move.x, 671)
  assert.equal(snapMove(item, { x: 283, y: 0 }, [], 2, 1, [frame]).move.x, 283)
  assert.deepEqual(snapMove(item, { x: 36.4, y: -21 }, [], 1, 8, [frame]).move, { x: 40, y: -24 })
})
test('Option measurements show both-axis insets, diagonal projections and shortest gaps', () => {
  const a = box(42, 8, 121, 22)
  assert.deepEqual(lengths(distances(a, box(0, 0, 180, 60)), 'distance'), [42, 17, 8, 30])
  const b = box(200, 62, 70, 50)
  for (const pair of [
    [a, b],
    [b, a],
  ]) {
    const lines = distances(...pair)
    assert.deepEqual(lengths(lines, 'distance'), [37, 32])
    assert.equal(lengths(lines, 'extension').length, 2)
  }
  assert.deepEqual(lengths(distances(...peers), 'distance'), [110])
})

test('native canvas previews and commits the same guide positions, measures across frames and cancels', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sorolla-guides-'))
  let app
  const errors = []
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      rmSync(root, { force: true, recursive: true })
    }
    assert.deepEqual(errors, [])
  })
  const html =
    '<html><body data-s="root" style="margin:0">' +
    [...peers, moving]
      .map(
        ({ x, y, w, h }, i) =>
          '<div data-s="tile' +
          i +
          '" style="position:absolute;background:#1f2230;left:' +
          x +
          'px;top:' +
          y +
          'px;width:' +
          w +
          'px;height:' +
          h +
          'px"></div>',
      )
      .join('') +
    '</body></html>'
  const frames = [box(0, 0, 420, 340), box(510, 40, 220, 260)].map((f, i) => ({
    ...f,
    id: 'f' + i,
    name: 'Board ' + (i + 1),
    html: i ? '<body data-s="root"></body>' : html,
    pins: [],
  }))
  const design = { id: 'design', kind: 'free', name: 'Layout', duration: 4, heading: '', frames }
  const chat = {
    id: 'chat',
    designId: 'design',
    name: 'New chat',
    draft: '',
    provider: 'Codex',
    model: '',
    messages: [],
  }
  const workspace = {
    id: 'space',
    name: 'Studio',
    active: design.id,
    thread: chat.id,
    chats: [chat],
    data: { designs: [design], styles: [], assets: [] },
  }
  const state = {
    version: 1,
    welcome: 2,
    current: workspace.id,
    projects: [{ id: 'p', name: 'Local', path: '', workspaces: [workspace] }],
  }
  writeFileSync(join(root, 'studio.json'), JSON.stringify(state))
  const main = join(root, 'fixture.cjs')
  writeFileSync(
    main,
    `
  const {app,ipcMain}=require('electron')
  app.on('browser-window-created',(_,w)=>{w.webContents.setBackgroundThrottling(false);w.hide()})
  const handle=ipcMain.handle.bind(ipcMain)
  ipcMain.handle=(n,fn)=>handle(n,n==='ask'?()=>{throw Error('Network disabled')}:n==='providers'?()=>({}):fn)
  require(process.env.SOROLLA_ENTRY)
  `,
  )
  app = await _electron.launch({
    executablePath: electron,
    args: [main, '--user-data-dir=' + root],
    env: {
      HOME: root,
      TMPDIR: root,
      PATH: '/usr/bin:/bin',
      SOROLLA_TEST_HOME: root,
      SOROLLA_ENTRY: resolve('dist/main.cjs'),
    },
  })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(10000)
  const frame = page.locator('.board[data-frame=f0]')
  const second = page.locator('.board[data-frame=f1]')
  const layer = frame.frameLocator('iframe').locator('[data-s=tile2]')
  await layer.waitFor()
  const guide = page.locator('.smart-guides')
  const mouse = page.mouse
  const keys = page.keyboard
  const begin = async () => {
    const bounds = await frame.boundingBox()
    const z = bounds.width / 420
    const x = bounds.x + (moving.x + 20) * z,
      y = bounds.y + (moving.y + 20) * z
    await mouse.move(x, y)
    await mouse.down()
    await mouse.move(x + 5 * z + 2, y - 160 * z + 2, { steps: 6 })
    await guide.locator('[data-guide=equal]').nth(1).waitFor({ state: 'attached' })
    await guide.locator('[data-guide=align]').first().waitFor({ state: 'attached' })
    assert.equal(await guide.locator('[data-guide=equal]').count(), 2)
    assert.deepEqual(await guide.locator('text').allTextContents(), ['35', '35'])
    assert.equal(await layer.evaluate((el) => el.getBoundingClientRect().x), 135)
    return z
  }
  const firstZoom = await begin()
  await keys.down('Meta')
  await guide.waitFor({ state: 'detached' })
  assert.notEqual(await layer.evaluate((el) => el.getBoundingClientRect().x), 135)
  await keys.up('Meta')
  await guide.waitFor()
  await keys.press('Escape')
  await mouse.up()
  await guide.waitFor({ state: 'detached' })
  assert.equal(await layer.evaluate((el) => el.getBoundingClientRect().x), 130)
  await keys.press('-')
  await page.waitForFunction(
    (width) => document.querySelector('.board[data-frame=f0]').getBoundingClientRect().width < width,
    firstZoom * 420 - 1,
  )
  const z = await begin()
  await mouse.up()
  await guide.waitFor({ state: 'detached' })
  await layer.and(frame.frameLocator('iframe').locator('[style*="translate"]')).waitFor()
  assert.deepEqual(
    await layer.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [r.x, r.y]
    }),
    [135, 80],
  )
  const b = await second.boundingBox()
  await mouse.move(b.x + 40 * z, b.y + 80 * z)
  await keys.down('Alt')
  await guide.waitFor()
  assert.deepEqual(await guide.locator('text').allTextContents(), ['335'])
  await keys.up('Alt')
  await guide.waitFor({ state: 'detached' })
  const title = await second.locator('.frame-title span').boundingBox()
  const tx = title.x + 8,
    ty = title.y + title.height / 2
  await mouse.move(tx, ty)
  await mouse.down()
  await mouse.move(tx + 25 * z, ty - 40 * z + 2, { steps: 6 })
  await guide.locator('[data-guide=align]').first().waitFor({ state: 'attached' })
  const preview = await second.boundingBox()
  assert.ok(Math.abs(preview.y - (await frame.boundingBox()).y) < 0.2)
  await mouse.up()
  await guide.waitFor({ state: 'detached' })
  assert.deepEqual(await second.boundingBox(), preview)
  await page.locator('.sidebar').getByTitle('Settings', { exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByTitle('Canvas', { exact: true }).click()
  await settings.getByLabel('Smart guides').uncheck()
  await settings.getByLabel('Snap to grid').selectOption('8')
  await settings.getByTitle('Done', { exact: true }).click()
  const origin = await frame.boundingBox()
  const x = origin.x + 155 * z,
    y = origin.y + 100 * z
  await mouse.move(x, y)
  await mouse.down()
  await mouse.move(x + 18 * z, y + 9 * z, { steps: 5 })
  assert.equal(await guide.count(), 0)
  assert.deepEqual(
    await layer.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [r.x, r.y]
    }),
    [151, 88],
  )
  await mouse.up()
})
