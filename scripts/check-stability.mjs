import assert from 'node:assert/strict'
import { withStudio } from './studio-regression.mjs'

// Everyday editing around slow or malformed replies. Every answer is scripted
// here and nothing leaves the page.
const page1 = `<html data-s="r"><body data-s="b" style="margin:0"><h1 data-s="title" style="margin:0;padding:40px;font-size:64px">Title</h1>
<p data-s="copy" style="margin:0;padding:40px">Some copy</p><div data-s="tall" style="height:3000px"></div></body></html>`

await withStudio(async ({ page, saved }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return
    const actions = []
    window.studio.onAction = (fn) => actions.push(fn)
    window.studio.ask = () =>
      new Promise((resolve, reject) => (window.reply = { resolve, reject: (text) => reject(Error(text)) }))
    window.studio.stop = async () => window.reply.reject('Stopped')
    window.act = (name, detail) => actions.forEach((fn) => fn(name, detail))
  })
  await page.evaluate((html) => {
    const state = JSON.parse(sessionStorage.studio)
    const space = state.projects.flatMap((p) => p.workspaces).find((w) => w.id === state.current)
    const design = space.data.designs[0]
    Object.assign(design, { kind: 'website', name: 'Page' })
    design.frames = [{ id: 'f', name: 'Home', w: 1280, h: 800, x: 0, y: 0, html, pins: [] }]
    sessionStorage.studio = JSON.stringify(state)
  }, page1)
  await page.reload()
  const box = page.getByLabel('Message', { exact: true })
  const inside = page.locator('.board[data-frame="f"] iframe').contentFrame()
  await inside.locator('h1').waitFor()
  const html = async () => (await saved()).d.frames[0].html
  const until = async (check, label) => {
    for (let i = 0; i < 100; i++) {
      if (await check()) return
      await page.waitForTimeout(30)
    }
    assert.fail(label)
  }
  const ask = async (text) => {
    await page.evaluate(() => (window.reply = undefined))
    await box.fill(text)
    await box.press('Enter')
    await page.waitForFunction(() => window.reply)
  }
  const edit = (id, style) =>
    JSON.stringify({ answer: 'Updated the page.', edits: [{ frame: 'f', id, style }] })
  const answer = (text) => page.evaluate((value) => window.reply.resolve(value), text)
  const select = async (y) => {
    const b = await page.locator('.board[data-frame="f"] .surface').boundingBox()
    await page.mouse.click(b.x + (100 * b.width) / 1280, b.y + (y * b.width) / 1280)
  }

  // A sentence around the JSON is still an edit. The scroll position survives.
  const scroll = () => inside.locator('html').evaluate((el) => el.scrollTop)
  await inside.locator('html').evaluate((el) => (el.scrollTop = 300))
  await ask('Make it blue')
  await answer('Here is the change:\n\n' + edit('title', { color: '#112233' }))
  await until(async () => /#112233|17, 34, 51/.test(await html()), 'wrapped reply applied')
  await until(async () => (await scroll()) === 300, 'scroll position kept')
  assert.equal(await page.getByText('"edits"').count(), 0)

  // The composer has focus and nothing to undo, so the design does.
  await box.press('Meta+z')
  await until(async () => !/#112233|17, 34, 51/.test(await html()), 'undo from an empty composer')
  await inside.locator('html').evaluate((el) => (el.scrollTop = 0))

  // Moving one layer must not throw away a reply about another.
  await ask('Recolor the copy')
  await select(80)
  await page.keyboard.press('ArrowRight')
  await until(async () => /translate/.test(await html()), 'layer moved during the reply')
  await answer(edit('copy', { color: '#445566' }))
  await until(async () => /#445566|68, 85, 102/.test(await html()), 'both edits kept')
  assert.match(await html(), /<h1[^>]*translate/)

  // Competing moves on the same layer conflict. The direct edit wins.
  await ask('Move the title')
  await select(80)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(100)
  const moved = await html()
  await answer(edit('title', { translate: '20px 10px' }))
  await page.getByText('The design changed.').first().waitFor()
  assert.equal(await html(), moved)

  // Stop is a choice, not a failure.
  await ask('Never mind')
  await page.getByTitle(/^Stop/).first().click()
  await page.getByText('Stopped. Your message is back in the box below.').waitFor()
  assert.equal(await box.inputValue(), 'Never mind')
  assert.equal(await page.getByRole('button', { name: 'View provider settings' }).count(), 0)
  await box.fill('')

  // A click on a resize handle changes nothing.
  await select(80)
  const handle = page.locator('.outline .handle')
  const b = await handle.boundingBox()
  const before = await html()
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await page.waitForTimeout(150)
  assert.equal(await html(), before)

  // Zoom belongs to the person. Opening a panel must not refit the page.
  const zoom = () => page.locator('.tabs').getByTitle('Zoom', { exact: true }).innerText()
  const fitted = await zoom()
  await page.locator('.canvas').click({ position: { x: 8, y: 200 } })
  for (let i = 0; i < 3; i++) await page.keyboard.press('=')
  await page.waitForTimeout(200)
  const chosen = await zoom()
  assert.notEqual(chosen, fitted)
  await page.evaluate(() => window.act('sidebar'))
  await page.waitForTimeout(300)
  assert.equal(await zoom(), chosen)

  // A drawing error offers a way back instead of a blank window.
  await page.evaluate(() => {
    const original = Array.prototype.map
    window.fixRender = () => (Array.prototype.map = original)
    Array.prototype.map = function (...args) {
      if (this[0]?.html && this[0]?.pins) throw Error('Synthetic drawing error')
      return original.apply(this, args)
    }
    window.act('sidebar')
  })
  await page.getByRole('heading', { name: 'This view stopped working' }).waitFor()
  await page.getByText('Your work is saved on this Mac.').waitFor()
  await page.evaluate(() => window.fixRender())
  await page.getByRole('button', { name: 'Try again' }).click()
  await inside.locator('h1').waitFor()
})
console.log('Replies, undo, scroll, zoom, stop and recovery checks passed.')
