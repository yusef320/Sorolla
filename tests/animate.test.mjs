import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electron from 'electron'
import { _electron } from 'playwright-core'

function fixture(kind) {
  const page = {
    id: 'drawing',
    name: kind === 'mockup' ? 'A tall screen with a long title' : 'Canvas',
    device: kind === 'mockup' ? 'iphone' : undefined,
    x: 0,
    y: 0,
    w: kind === 'motion' || kind === 'slides' ? 1280 : 390,
    h: kind === 'motion' || kind === 'slides' ? 720 : 844,
    pins: [],
    html: fixtureHTML,
  }
  const design = { id: 'test', name: 'Orbit', kind, frames: [page], duration: 4, heading: '' }
  const chat = {
    id: 'local',
    name: 'New chat',
    designId: design.id,
    provider: 'Codex',
    model: '',
    draft: '',
    messages: [],
  }
  const workspace = {
    id: 'study',
    name: 'Studio',
    active: design.id,
    thread: chat.id,
    chats: [chat],
    data: { designs: [design], assets: [], styles: [] },
  }
  return {
    version: 1,
    welcome: 2,
    current: workspace.id,
    projects: [{ id: 'p', path: '', name: 'Local', workspaces: [workspace] }],
  }
}

async function launch(t, kind) {
  const home = mkdtempSync(join(tmpdir(), 'sorolla-animation-'))
  const entry = join(home, 'start.cjs')
  const errors = []
  let app
  t.after(async () => {
    try {
      assert.deepEqual(errors, [])
    } finally {
      try {
        await app?.close()
      } finally {
        rmSync(home, { recursive: true, force: true })
      }
    }
  })
  writeFileSync(join(home, 'studio.json'), JSON.stringify(fixture(kind)))
  writeFileSync(
    entry,
    `
  const {app,ipcMain} = require('electron')
  app.on('browser-window-created',(_,win)=>{
    win.webContents.setBackgroundThrottling(false)
    win.hide()
  })
  const register=ipcMain.handle.bind(ipcMain)
  ipcMain.handle=(name,fn)=>register(name,['load','save'].includes(name)?fn:()=>({}))
  require(process.env.SOROLLA_ENTRY)
  `,
  )
  app = await _electron.launch({
    executablePath: electron,
    args: [entry, '--user-data-dir=' + home],
    env: {
      HOME: home,
      TMPDIR: home,
      PATH: '/usr/bin:/bin',
      SOROLLA_ENTRY: resolve(process.env.SOROLLA_TEST_DIST || 'dist', 'main.cjs'),
      SOROLLA_TEST_HOME: home,
    },
    timeout: 15000,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  const board = page.locator('.canvas .board[data-frame="drawing"]')
  const art = board.frameLocator('iframe')
  await art.locator('body[data-s="page"]').waitFor()

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  // Use Sorolla's windowed presentation fallback without switching macOS Spaces.
  await page.evaluate(() => {
    Element.prototype.requestFullscreen = async () => {
      throw new Error('Windowed preview')
    }
  })
  return { page, app, board, art }
}

const shot = async (page, name, area = page) => {
  if (process.env.SOROLLA_PREVIEW_DIR) {
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect.getTiming().iterations === 1)
          .map((a) => a.finished.catch(() => {})),
      ),
    )
    await area.screenshot({ path: join(process.env.SOROLLA_PREVIEW_DIR, name + '.png') })
  }
}

const fixtureHTML = `<!DOCTYPE html><html><head><style>
body{margin:0;height:100vh;background:#f6f3eb;font:18px Avenir Next}
h1{font-size:52px;font-weight:600;letter-spacing:-.04em;padding:38px 30px}
button{position:absolute;top:56%;left:16%;width:68%;padding:20px;border:0;border-radius:20px;background:#224c45;color:white;font:inherit;transform:rotate(-2deg)}
p{position:absolute;bottom:10%;left:5%;width:90%;text-align:center;animation:custom 3s infinite}
@keyframes custom{50%{opacity:.8}}
</style></head>
<body data-s="page"><h1 data-s="title">Orbit.</h1><button data-s="cta" data-go="1">Start a session</button><p data-s="locked" data-s-locked="true">Breathe slowly</p></body></html>`

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
async function choose({ page, board }, id = 'cta') {
  await board
    .frameLocator('iframe')
    .locator('[data-s="' + id + '"]')
    .waitFor()
  const pos = await board.locator('iframe').evaluate((frame, id) => {
    const r = frame.contentDocument.querySelector('[data-s="' + id + '"]').getBoundingClientRect()
    const f = frame.getBoundingClientRect()
    const scale = f.width / frame.offsetWidth
    return { x: f.x + (r.left + r.width / 2) * scale, y: f.y + (r.top + r.height / 2) * scale }
  }, id)
  await page.mouse.click(pos.x, pos.y)
}
const properties = (page) => button(page.locator('.top .selected-tools'), 'Selection properties')
const action = (page) => button(page.locator('.inspector'), 'Layer effects')
async function openEffects(page) {
  if (!(await action(page).isVisible())) await properties(page).click()
  await action(page).click()
}
const panel = (page) => page.getByRole('dialog', { name: 'Animation', exact: true })
test('prototype animation previews without changing HTML, replays on the real layer, applies, removes and undoes', async (t) => {
  const session = await launch(t, 'prototype')
  const { page, art } = session
  const picker = panel(page)
  const target = art.locator('[data-s="cta"]')
  const original = await target.evaluate((el) => getComputedStyle(el).transform)
  await choose(session)
  await openEffects(page)
  await picker.waitFor()
  await page.keyboard.press('ArrowRight')
  assert.ok(await button(picker, 'Lift').evaluate((el) => el === document.activeElement))
  await page.keyboard.press('Enter')
  await picker.getByLabel('Duration in seconds').fill('1.2')
  await picker.getByLabel('Delay in seconds').fill('0.2')
  await picker.getByLabel('Repeat animation').check()
  await shot(page, 'animate', page.locator('main'))
  for (let i = 0; i < 2; i++) {
    await button(picker, 'Preview animation').click()
    await button(picker, 'Stop preview').waitFor()
    const preview = await target.evaluate((el) => {
      const animation = el.getAnimations()[0]
      return {
        duration: animation.effect.getTiming().duration,
        delay: animation.effect.getTiming().delay,
        transform: getComputedStyle(el).transform,
        effect: el.dataset.sEffect,
      }
    })
    assert.deepEqual(preview, { duration: 1200, delay: 200, transform: original, effect: undefined })
    await button(picker, 'Stop preview').click()
    assert.equal(await target.evaluate((el) => el.getAnimations().length), 0)
  }
  await button(picker, 'Apply animation').click()
  const applied = art.locator('[data-s-effect="sfx-lift-1200-200-loop"]')
  await applied.waitFor()
  assert.equal(await target.getAttribute('data-go'), '1')
  assert.equal(await target.evaluate((el) => el.getAnimations().length), 0)
  assert.equal(await target.evaluate((el) => getComputedStyle(el).transform), original)
  await button(page.locator('.top'), 'Preview').click()
  const playback = await page
    .frameLocator('.preview .sr-projection iframe')
    .locator('[data-s=cta]')
    .evaluate((el) => {
      const doc = el.ownerDocument
      const a = el.getAnimations()[0]
      a.pause()
      a.currentTime = 200
      const style = doc.defaultView.getComputedStyle(el)
      const result = {
        animation: style.animationName,
        transform: style.transform,
        translate: style.translate,
        repeat: style.animationIterationCount,
        other: doc.defaultView.getComputedStyle(doc.querySelector('p')).animationName,
      }
      return result
    })
  assert.deepEqual(playback, {
    animation: 'sfx-lift-1200-200-loop',
    transform: original,
    translate: '0px 24px',
    repeat: 'infinite',
    other: 'custom',
  })
  await button(page, 'Exit preview').click()
  await page.locator('.preview').waitFor({ state: 'detached' })
  await openEffects(page)
  assert.equal(await picker.getByLabel('Duration in seconds').inputValue(), '1.2')
  await button(picker, 'Remove animation').click()
  await applied.waitFor({ state: 'detached' })
  assert.equal(await art.locator('style[data-s-effect-rule]').count(), 0)
  await page.keyboard.press('Meta+z')
  await applied.waitFor()
  await page.keyboard.press('Meta+z')
  await applied.waitFor({ state: 'detached' })
  await choose(session, 'locked')
  await button(page.locator('.selected-tools'), 'Unlock selection').waitFor()
  assert.equal(await action(page).count(), 0)
})

test('mockup animation controls fit a narrow editor and honor reduced motion', async (t) => {
  const session = await launch(t, 'mockup')
  const { page, app, art } = session
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(940, 660))
  await page.waitForFunction(() => innerWidth === 940 && innerHeight === 660)
  await page.waitForFunction(
    () => document.querySelector('.board').getBoundingClientRect().height <= innerHeight - 208,
  )
  await choose(session)
  await properties(page).waitFor()
  assert.equal(await page.locator('main > .selected-tools').count(), 0)
  assert.equal(await button(page.locator('.top'), 'Animate').count(), 0)
  await shot(page, 'phone-fitted', page.locator('main'))
  const fitted = await page.evaluate(() => {
    const box = (css) => document.querySelector(css).getBoundingClientRect()
    const title = box('.frame-title')
    return {
      selection: title.top - box('.selected-tools').bottom,
      bar: box('main>.toolbar').top - box('.board').bottom,
      title: box('.frame-title span').width,
      clipped: [...document.querySelectorAll('.frame-title button,.toolbar>button,.selected-tools button')]
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        })
        .map((el) => el.title),
    }
  })
  assert.ok(fitted.selection >= 6 && fitted.bar >= 18 && fitted.title >= 24, JSON.stringify(fitted))
  assert.deepEqual(fitted.clipped, [])
  await properties(page).press('Space')
  await action(page).press('Space')
  const picker = panel(page)
  await button(picker, 'Float').press('Space')
  assert.ok(await picker.getByLabel('Repeat animation').isChecked())
  assert.ok(await button(picker, 'Preview animation').isDisabled())
  const box = await picker.boundingBox()
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 940 && box.y + box.height <= 660)
  await shot(page, 'animate-narrow')
  await page.keyboard.press('Escape')
  assert.equal(await picker.count(), 0)
  assert.ok(await action(page).evaluate((el) => el === document.activeElement))
  assert.equal(await art.locator('[data-s-effect]').count(), 0)
})

test('motion scrubbing shows the authored fade and keeps its layer visible in edit mode', async (t) => {
  const session = await launch(t, 'motion')
  const { page, art } = session
  await choose(session)
  await openEffects(page)
  const picker = panel(page)
  await button(picker, 'Fade').click()
  await picker.getByLabel('Duration in seconds').fill('1')
  await button(picker, 'Apply animation').click()
  const target = art.locator('[data-s-effect="sfx-fade-1000-0-once"]')
  await target.waitFor()
  const opacity = () => target.evaluate((el) => +getComputedStyle(el).opacity)
  assert.equal(await opacity(), 1)
  const timeline = page.getByLabel('Timeline', { exact: true })
  const seek = async (seconds) =>
    timeline.evaluate((el, time) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(time))
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }, seconds)
  await seek(0.15)
  await art.locator('html:not([data-s-editing])').waitFor({ state: 'attached' })
  const halfway = await opacity()
  assert.ok(halfway > 0 && halfway < 1, halfway)
  await seek(0)
  await art.locator('html[data-s-editing]').waitFor({ state: 'attached' })
  assert.equal(await opacity(), 1)
  await button(page.locator('.motion'), 'Play').click()
  await button(page.locator('.motion'), 'Pause').waitFor()
  await art.locator('html:not([data-s-editing])').waitFor({ state: 'attached' })
  await openEffects(page)
  await button(picker, 'Float').click()
  await button(picker, 'Preview animation').click()
  const before = await timeline.inputValue()
  await page.waitForFunction(
    (value) => document.querySelector('.motion input[type=range]').value !== value,
    before,
  )
  const state = await target.evaluate(
    (el) => el.getAnimations().find((a) => a.id === 'sorolla-user-preview')?.playState,
  )
  assert.equal(state, 'running')
  await page.keyboard.press('Escape')
  await button(page.locator('.motion'), 'Pause').click()
})

test('slide entrances run in Present while the editor and filmstrip stay static', async (t) => {
  const session = await launch(t, 'slides')
  const { page, art } = session
  await choose(session)
  await openEffects(page)
  const picker = panel(page)
  await button(picker, 'Pulse').click()
  await button(picker, 'Apply animation').click()
  const selector = '[data-s-effect="sfx-pulse-1400-0-loop"]'
  const layer = art.locator(selector)
  await layer.waitFor()
  assert.equal(await layer.evaluate((el) => el.getAnimations().length), 0)
  const thumb = page.frameLocator('.rail .thumb iframe').locator(selector)
  await thumb.waitFor({ state: 'attached' })
  assert.equal(await thumb.evaluate((el) => el.getAnimations().length), 0)
  await button(page.locator('.top'), 'Present').click()
  const projected = page.frameLocator('.preview .sr-projection iframe').locator(selector)
  await projected.waitFor({ state: 'attached' })
  const result = await projected.evaluate((el) => {
    const a = el.getAnimations()[0]
    a.pause()
    a.currentTime = 700
    return getComputedStyle(el).scale
  })
  assert.equal(result, '1.06')
  await button(page, 'Exit preview').click()
})

test('fitted artboards keep the caption clear of selection tools and the palette clear of playback', async (t) => {
  const session = await launch(t, 'motion')
  const { page } = session
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await choose(session)
  for (const [w, h, mode] of [
    [1440, 878, 'light'],
    [940, 660, 'dark'],
  ]) {
    // macOS caps native window height at the display's available work area.
    await page.setViewportSize({ width: w, height: h })
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [w, h])
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), mode)
    await page.waitForFunction(() => {
      const bar = document.querySelector('main > .toolbar')
      const row = document.querySelector('.motion')
      return Math.abs(row.offsetWidth - bar.offsetWidth) <= 1
    })
    await properties(page).waitFor()
    const gaps = await page.evaluate(() => {
      const box = (css) => document.querySelector(css).getBoundingClientRect()
      const main = box('main'),
        timeline = box('.motion'),
        bar = box('main > .toolbar'),
        board = box('.board')
      const hits = [
        ...document.querySelectorAll(
          '.motion button,.motion input,.toolbar > button,.selected-tools button',
        ),
      ]
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        })
        .map((el) => el.title)
      return {
        hits,
        caption: box('.frame-title').top - box('.selected-tools').bottom,
        art: timeline.top - board.bottom,
        separation: bar.top - timeline.bottom,
        inset: main.bottom - bar.bottom,
        edges: Math.min(timeline.left - main.left, main.right - timeline.right),
      }
    })
    assert.deepEqual(gaps.hits, [])
    for (const key of ['caption', 'art', 'separation', 'inset', 'edges'])
      assert.ok(gaps[key] >= 8, key + ' ' + JSON.stringify(gaps))
    await shot(page, 'motion-' + mode, page.locator('main'))
  }
  await button(page.locator('.toolbar'), 'Shape').click()
  const popup = await page.getByRole('dialog', { name: 'Shape options' }).boundingBox()
  assert.ok(popup.y + popup.height < (await page.locator('.motion').boundingBox()).y)
  await page.keyboard.press('Escape')
  const length = page.getByLabel('Loop duration in seconds')
  await length.fill('12.25')
  await length.press('Enter')
  const track = page.getByLabel('Timeline', { exact: true })
  await track.press('End')
  assert.equal(await track.inputValue(), '12.25')
  await button(page.locator('.motion'), 'Play').press('Space')
  await button(page.locator('.motion'), 'Pause').waitFor()
  await button(page.locator('.motion'), 'Restart').click()
  await button(page.locator('.motion'), 'Pause').click()
  assert.ok(Number(await track.inputValue()) < 3)
})
