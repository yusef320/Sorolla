import assert from 'node:assert/strict'
import { withStudio } from './studio-regression.mjs'

await withStudio(async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return
    window.railObservers = 0
    window.IntersectionObserver = class extends IntersectionObserver {
      constructor(fn, options) {
        super(fn, options)
        if (options?.root?.matches('.thumbs')) window.railObservers++
      }
    }
    window.sourceParses = 0
    const parse = DOMParser.prototype.parseFromString
    DOMParser.prototype.parseFromString = function (html, kind) {
      if (String(html).includes('data-s="layer-0"')) window.sourceParses++
      return parse.call(this, html, kind)
    }
  })
  await page.evaluate(() => {
    const state = JSON.parse(sessionStorage.studio)
    const w = state.projects.flatMap((p) => p.workspaces).find((s) => s.id === state.current)
    const design = w.data.designs[0]
    design.kind = 'slides'
    design.frames = Array.from({ length: 80 }, (_, i) => ({
      id: 'slide-' + i,
      name: 'Page ' + i,
      w: 1280,
      h: 800,
      x: 0,
      y: 0,
      pins: [],
      html:
        '<body data-s="page" style="margin:0">' +
        Array.from(
          { length: i ? 350 : 6000 },
          (_, n) => '<div style="height:40px" data-s="layer-' + n + '">' + i + '-' + n + '</div>',
        ).join('') +
        '</body>',
    }))
    sessionStorage.studio = JSON.stringify(state)
  })
  await page.reload()
  const frame = page.locator('.board iframe').contentFrame()
  await frame.getByText('0-0', { exact: true }).waitFor()
  await page.locator('.thumb iframe').first().waitFor({ state: 'attached' })
  await page.waitForFunction(() => document.querySelectorAll('.thumb iframe').length >= 5)
  assert.equal(await page.evaluate(() => window.railObservers), 1)
  const count = await page.locator('.thumb iframe').count()
  const box = await page.locator('.board .surface').boundingBox()
  const started = await page.evaluate(() => {
    window.sourceParses = 0
    return performance.now()
  })
  for (let i = 1; i <= 12; i++)
    await page.mouse.click(box.x + 60, box.y + ((i * 40 + 20) * box.width) / 1280)
  const { ms, parses } = await page.evaluate(
    (start) => ({ ms: performance.now() - start, parses: window.sourceParses }),
    started,
  )
  console.log({ count, ms, parses })
  await page.locator('.thumb').first().press('End')
  await frame.getByText('79-0', { exact: true }).waitFor()
  await page.locator('.thumb').last().frameLocator('iframe').getByText('79-0', { exact: true }).waitFor()
  assert.equal(await page.locator('.thumb').count(), 80)
  assert.ok(count < 30 && (await page.locator('.thumb iframe').count()) < 30)
  assert.equal(parses, 1)
  await page.evaluate(() => {
    const state = JSON.parse(sessionStorage.studio)
    const w = state.projects.flatMap((p) => p.workspaces).find((s) => s.id === state.current)
    const design = w.data.designs[0]
    design.kind = 'website'
    design.heading = 'Pages'
    design.frames.forEach((f, i) => {
      f.x = i * 1550
    })
    sessionStorage.studio = JSON.stringify(state)
  })
  await page.reload()
  const second = page.locator('.board[data-frame="slide-1"] iframe')
  await second.contentFrame().getByText('1-0', { exact: true }).waitFor()
  assert.ok((await page.locator('.board iframe').count()) < 12)
  await second.evaluate((el) => (el.contentDocument.documentElement.scrollTop = 320))
  const pan = (deltaX) => page.locator('.canvas').dispatchEvent('wheel', { deltaX, cancelable: true })
  await pan(2500)
  await second.waitFor({ state: 'detached' })
  await pan(-2500)
  await second.contentFrame().getByText('1-0', { exact: true }).waitFor()
  await page.waitForFunction(
    () =>
      document.querySelector('.board[data-frame="slide-1"] iframe')?.contentDocument?.documentElement
        .scrollTop === 320,
  )
})

// Stream one cumulative reply, including a split escape and a provider retry.
// The preview must not parse old slides again or supply the accepted design.
await withStudio(
  async ({ page, reply, click, saved }) => {
    const slides = Array.from({ length: 12 }, (_, n) => ({
      name: 'Page ' + n,
      html: '<body><h1 data-title="} ]">Stream ' + n + '</h1></body>',
    }))
    const deck = { answer: 'Done.', create: { kind: 'slides', name: 'Morning', frames: slides } }
    await reply(deck)
    await page.evaluate(() => {
      window.studio.fixture.pause = true
      window.firstParses = 0
      const parse = DOMParser.prototype.parseFromString
      DOMParser.prototype.parseFromString = function (html, kind) {
        if (String(html).includes('Stream 0<')) window.firstParses++
        return parse.call(this, html, kind)
      }
    })
    const prompt = page.locator('.start').getByLabel('Design idea')
    await prompt.fill('Create a morning slide deck')
    await prompt.press('Enter')
    await page.waitForFunction(() => window.studio.fixture.resume)
    const progress = (text) => page.evaluate((s) => window.studio.fixture.progress(s), text)
    const raw = JSON.stringify(deck)
    const stage = page.locator('.draft-stage')
    const visible = (title) => stage.frameLocator('iframe').getByText(title, { exact: true }).waitFor()
    await progress(raw.slice(0, raw.indexOf('\\') + 1))
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const through = (n) =>
      raw.slice(0, raw.indexOf(JSON.stringify(slides[n])) + JSON.stringify(slides[n]).length)
    await progress(through(0))
    await visible('Stream 0')
    const first = await page.evaluate(() => window.firstParses)
    assert.ok(first > 0)
    for (let n = 1; n < slides.length; n++) {
      await progress(through(n))
      await visible('Stream ' + n)
    }
    assert.equal(await page.evaluate(() => window.firstParses), first)
    await click('Previous draft frame', stage)
    await visible('Stream 10')
    await click('Follow newest frame', stage)
    await visible('Stream 11')
    await progress(raw.replace('Stream 11', 'Retry'))
    await visible('Retry')
    await page.evaluate(() => window.studio.fixture.resume())
    await page.locator('.rail').waitFor()
    const { d } = await saved()
    assert.equal(d.frames.length, slides.length)
    assert.match(d.frames.at(-1).html, /Stream 11/)
  },
  { library: '' },
)
