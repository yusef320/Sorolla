import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixtures } from '../scripts/library-fixture.mjs'

test('Layer commands preserve live frame geometry and editable markup', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-layer-dom-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(
    join(dir, 'fixture.html'),
    '<!DOCTYPE html><iframe width="740" height="490" sandbox="allow-same-origin"></iframe>',
  )
  writeFileSync(
    main,
    `
    const {app,BrowserWindow}=require("electron")
    app.whenReady().then(()=>{
      global.win=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
      global.win.loadFile(__dirname+'/fixture.html')
    })
  `,
  )
  const fixture = await build({
    stdin: {
      contents: `
      export * from './src/layers'
      export * from './src/store'
      export * from './src/html'
    `,
      resolveDir: process.cwd(),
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
  await page.addScriptTag({ content: await fixtures() })
  await page.evaluate(async () => {
    window.studio = {
      load: async () => JSON.stringify(window.fixtures.forma()),
      save: async (json) => {
        window.saved = json
      },
    }
    await fixture.boot()
    const html = `<style>body{margin:0}section{display:flex;gap:12px;padding:24px}article{width:128px;height:80px;background:#ddd}
    aside{position:absolute;top:145px;left:160px;transform:scale(1.5);transform-origin:top left}aside span{display:inline-block;width:90px;translate:-50% 0}
    p{margin:0;position:absolute;left:120px;top:232px;width:180px;height:100px;background:red;z-index:10}</style>
    <section data-s="row"><article data-s="a"><b data-s="caption">First</b></article><article data-s="b">Second</article><article data-s="c">Third</article></section>
    <aside data-s="scaled"><span data-s="nested">Nested</span></aside>
    <p data-s="one">1</p><p data-s="two">2</p><p data-s="three">3</p>`
    fixture.edit((d) => {
      d.frames[0].html = fixture.normalize(html)
      d.frames[0].pins = []
    })
    window.board = () => fixture.current().d.frames[0]
    const iframe = document.querySelector('iframe')
    window.show = () =>
      new Promise((resolve) => {
        iframe.onload = () => resolve()
        iframe.srcdoc = board().html
      })
    window.live = () => iframe.contentDocument
    window.box = (id) => {
      const r = fixture.getElement(live(), id).getBoundingClientRect()
      return [r.left, r.top, r.width, r.height]
    }
    window.action = async (name, ...ids) => {
      const result = fixture.runLayerAction(name, board(), ids, live())
      await show()
      return result
    }
    await show()
  })
  await t.test('CSS stacking changes hit order without DOM or layout changes', async () => {
    const result = await page.evaluate(async () => {
      const order = () =>
        live()
          .elementsFromPoint(140, 250)
          .map((el) => el.dataset.s)
          .slice(0, 3)
      const steps = [order()]
      for (const [command, id] of [
        ['forward', 'one'],
        ['front', 'one'],
        ['back', 'one'],
        ['backward', 'three'],
      ]) {
        await action(command, id)
        steps.push(order())
      }
      return { steps, dom: Array.from(live().querySelectorAll('p'), (e) => e.dataset.s) }
    })
    assert.deepEqual(result.dom, ['one', 'two', 'three'])
    assert.deepEqual(result.steps, [
      ['three', 'two', 'one'],
      ['three', 'one', 'two'],
      ['one', 'three', 'two'],
      ['three', 'two', 'one'],
      ['two', 'three', 'one'],
    ])
  })
  await t.test(
    'Logical group moves across transformed parents and keeps percent translations responsive',
    async () => {
      const result = await page.evaluate(async () => {
        const rectangles = () => ['a', 'b', 'c', 'nested'].map(box)
        const before = rectangles()
        await action('group', 'a', 'nested')
        const grouped = rectangles()
        const doc = fixture.parse(board().html)
        fixture.moveLayers(doc, ['a'], 21, 12, live())
        fixture.edit((d) => {
          d.frames[0].html = fixture.normalize(doc.documentElement.outerHTML)
        })
        await show()
        return {
          before,
          grouped,
          after: rectangles(),
          members: fixture.selectedIds(live(), ['a', 'caption']),
          style: fixture.getElement(live(), 'nested').style.translate,
        }
      })
      assert.deepEqual(result.grouped, result.before)
      assert.deepEqual(result.members, ['a', 'nested'])
      assert.match(result.style, /%/)
      assert.deepEqual(
        result.after,
        result.before.map(([x, y, w, h], i) =>
          i === 0 || i === 3 ? [x + 21, y + 12, w, h] : [x, y, w, h],
        ),
      )
    },
  )
  await t.test(
    'Locks protect members and descendants, and editing one member unlocks its group',
    async () => {
      const result = await page.evaluate(async () => {
        await action('lock', 'a')
        const original = board().html
        const saved = JSON.parse(window.saved).projects[0].workspaces[0].data.designs[0].frames[0]
        await action('delete', 'caption')
        const blocked = original === board().html
        await action('unlock', 'caption')
        return {
          blocked,
          saved: fixture.layerStatus(saved, ['nested']).locked,
          unlocked: !fixture.layerStatus(board(), ['nested']).locked,
        }
      })
      assert.deepEqual(result, { blocked: true, saved: true, unlocked: true })
    },
  )
  await t.test('Copy, paste, undo, redo and duplicate assign fresh ids without reflow', async () => {
    const result = await page.evaluate(async () => {
      const originals = () => ['a', 'b', 'c', 'nested'].map(box)
      const before = originals()
      await action('copy', 'a')
      const [a, n] = await action('paste')
      const delta = [box(a), box(n)]
      const group = fixture.groupIds(live(), a)
      const isolated = !group.includes('a') && group.includes(n)
      fixture.history()
      await show()
      const undone = !fixture.getElement(live(), a)
      fixture.history(true)
      await show()
      const redone = !!fixture.getElement(live(), a)
      await action('ungroup', 'a')
      await action('duplicate', 'a')
      const ids = Array.from(live().querySelectorAll('[data-s]'), (e) => e.dataset.s)
      return {
        before,
        after: originals(),
        delta,
        isolated,
        undone,
        redone,
        unique: ids.length === new Set(ids).size,
      }
    })
    assert.deepEqual(result.before, result.after)
    assert.deepEqual(
      result.delta,
      [result.before[0], result.before[3]].map(([x, y, w, h]) => [x + 18, y + 18, w, h]),
    )
    assert.ok(result.isolated && result.undone && result.redone && result.unique)
  })
  await t.test('Comments prevent deleting an ancestor of the pinned layer', async () => {
    const result = await page.evaluate(async () => {
      fixture.edit((d) => {
        d.frames[0].pins.push({ id: 'pin', target: 'caption', body: 'Keep me', x: 0.5, y: 0.5 })
      })
      const original = board().html
      await action('delete', 'a')
      return [original === board().html, board().pins.length]
    })
    assert.deepEqual(result, [true, 1])
  })
  await t.test('Copy freezes source geometry and carries its paint to another slide', async () => {
    const result = await page.evaluate(async () => {
      const [x, y, w, h] = box('a')
      const color = live().defaultView.getComputedStyle(fixture.getElement(live(), 'a')).backgroundColor
      await action('copy', 'a')
      const doc = fixture.parse(board().html)
      fixture.moveLayers(doc, ['a'], 50, 0, live())
      fixture.edit((d) => {
        d.frames[0].html = fixture.normalize(doc.documentElement.outerHTML)
      })
      await show()
      const [pasted] = await action('paste')
      const copyBox = box(pasted)
      fixture.edit((d) => {
        d.frames[1].html = fixture.normalize('<style>article{background:blue}</style><body></body>')
      })
      const destination = () => fixture.current().d.frames[1]
      const [newID] = fixture.runLayerAction('paste', destination(), [])
      await new Promise((resolve) => {
        const iframe = document.querySelector('iframe')
        iframe.onload = () => resolve()
        iframe.srcdoc = destination().html
      })
      const slideColor = live().defaultView.getComputedStyle(
        fixture.getElement(live(), newID),
      ).backgroundColor
      return { color, slideColor, copyBox, expected: [x + 18, y + 18, w, h] }
    })
    assert.equal(result.color, result.slideColor)
    assert.deepEqual(result.copyBox, result.expected)
  })
})
