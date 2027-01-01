import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withPackage } from './packaged-fixture.mjs'
import { verifyUnslop } from './verify-unslop.mjs'
import { firstReply } from '../tests/fixtures/ember-system.mjs'

const localScene = {
  answer: 'The orange record turns as the title settles into place.',
  title: 'Forma title sequence',
  motion: {
    name: 'Forma in motion',
    w: 960,
    h: 540,
    duration: 3,
    html: `<html><head><style>
  *{box-sizing:border-box}body{margin:0;overflow:hidden;background:#f4f1e7;color:#21201e;font-family:"Helvetica Neue",sans-serif}
  h1{position:absolute;left:6%;top:30%;font-size:13vw;letter-spacing:-.05em;line-height:1;margin:0;animation:enter 1.2s ease-out both}
  p{position:absolute;top:56%;left:6%;font-size:3vw;letter-spacing:-.02em;animation:enter 1.2s .3s ease-out both}
  .record{position:absolute;top:8%;right:-6%;width:48vw;aspect-ratio:1;border-radius:50%;background:repeating-radial-gradient(circle,#1e1d1b 0 3px,#292826 3px 4px);animation:spin 3s linear infinite}
  .record:after{content:"";position:absolute;inset:30%;border-radius:50%;background:radial-gradient(circle,#21201e 0 4%,transparent 4.5%),conic-gradient(#ff4c1b 0 76%,#e83600 76% 85%,#ff4c1b 85%)}
  @keyframes enter{from{transform:translateY(12vh);opacity:.2}to{transform:none;opacity:1}}
  @keyframes spin{to{transform:rotate(360deg)}}</style></head>
  <body><h1>Forma</h1><p>A listening room</p><div class="record"></div></body></html>`,
  },
}
await withPackage(async ({ launch, read, folder, requests, reply, userData }) => {
  reply(localScene)
  await launch(async ({ page, shot, click, button }) => {
    await page.locator('.rail .thumb').nth(5).waitFor()
    await page.locator('.cp-actions .cp-send svg.lucide-arrow-up').waitFor()
    await shot('packaged-studio')
    const first = folder()
    assert.deepEqual(
      first.data.designs.map((d) => d.kind),
      ['slides', 'prototype', 'website', 'motion', 'video'],
    )
    assert.equal(first.media.length, 1)
    assert.ok(first.data.designs[1].frames.every((f) => f.device === 'none'))
    await page.locator('.tab').filter({ hasText: 'Studio loop' }).first().click()
    await page.waitForFunction(() => document.querySelector('.mq-picture video')?.videoWidth === 1280)
    await shot('example-video')
    await page.locator('.tab').filter({ hasText: 'Forma' }).first().click()
    await click('Design menu')
    await click('Draft video prompt')
    await page.locator('.tab.chosen').filter({ hasText: 'Forma' }).waitFor()
    const input = page.getByLabel('Message', { exact: true })
    assert.match(await input.inputValue(), /Forma/)
    assert.equal(requests().length, 0)
    await click('Send')
    // The source stays visible until the agent returns a new scene.
    await page.locator('.cp-current-step').waitFor()
    await page.locator('.tab.chosen').filter({ hasText: 'Forma' }).waitFor()
    assert.equal(await page.locator('.mq-video-stage').count(), 0)
    await shot('video-creating')
    await page.locator('.vf-render').waitFor()
    await shot('video-rendering')
    const [{ body }] = requests()
    assert.match(body, /motionInstructions/)
    assert.ok(body.includes(first.active))
    await button('Open clip').waitFor({ timeout: 40000 })
    await page.waitForFunction(() => document.querySelector('.mq-picture video')?.videoWidth === 960)
    assert.equal(await page.getByText('Review video').count(), 0)
    const take = folder().media[0]
    assert.equal(take.stage, 'ready')
    assert.equal(take.motion.provider, 'Codex')
    const player = page.locator('.mq-picture video')
    await player.evaluate(async (el) => {
      el.muted = true
      await el.play()
    })
    await page.waitForFunction(() => document.querySelector('.mq-picture video')?.currentTime > 1.3)
    await player.evaluate((el) => el.pause())
    await page.waitForTimeout(450)
    await shot('video-ready')
    await click('Edit scene')
    await page.locator('.canvas .board iframe').first().waitFor()
    assert.equal(folder().data.designs.find((d) => d.id === folder().active).kind, 'motion')
    await click('Design menu')
    await click('Render MP4')
    await button('Open clip').nth(0).waitFor({ timeout: 40000 })
    await page.waitForFunction(
      () => document.querySelectorAll('.cp-render[data-stage="ready"]').length === 2,
      undefined,
      { timeout: 40000 },
    )
    assert.equal(folder().media.length, 3)
    assert.equal(folder().media[0].stage, 'ready')
    console.log(
      'Verified packaged examples, draft, chat creation, actual local MP4, editable Motion and rerender.',
    )
  })
  await launch(async ({ page }) => {
    await page.waitForFunction(() => document.querySelector('.mq-picture video')?.videoWidth === 960)
    assert.equal(folder().media.length, 3)
    assert.equal(folder().data.designs.length, 7)
    assert.equal(read().projects[0].workspaces.length, 2)
    assert.equal(read().examplesVersion, 1)
    console.log(
      'Verified offline playback after restart, no duplicate examples. No windows shown or focused.',
    )
  })
  // Simulate an existing profile affected by the earlier device overlay bug.
  // Preserve a deliberate portrait slide and all original work across upgrade.
  const legacy = read()
  delete legacy.examplesVersion
  const retained = legacy.projects[0].workspaces.find((w) => w.name === 'Samples')
  const deck = retained.data.designs[0]
  const [damaged, portrait] = deck.frames
  const prior = {
    ...damaged,
    frame: damaged.id,
    design: deck.id,
    number: 1,
    id: randomUUID(),
    time: 1,
    source: 'edit',
  }
  retained.versions = { items: [prior], media: {} }
  Object.assign(damaged, { device: 'ipad', w: 820, h: 1180 })
  Object.assign(portrait, { w: 390, h: 844 })
  const priorThread = retained.thread
  writeFileSync(join(userData, 'studio.json'), JSON.stringify(legacy))
  await launch(async ({ page, click }) => {
    await page.waitForFunction(() => document.querySelector('.mq-picture video')?.videoWidth === 960)
    assert.deepEqual(
      read().projects[0].workspaces.map((w) => w.name),
      ['Studio', 'Samples'],
    )
    assert.equal(folder().thread, priorThread)
    const [repaired, deliberate] = folder().data.designs[0].frames
    assert.deepEqual([repaired.device, repaired.w, repaired.h], [undefined, prior.w, prior.h])
    assert.deepEqual([deliberate.w, deliberate.h], [390, 844])
    await page.locator('.sidebar-footer .usage-trigger').waitFor()
  })
  await launch(async ({ page }) => {
    await page.locator('.sidebar-footer .usage-trigger').waitFor()
    await page.waitForFunction(() => document.querySelector('.mq-picture video')?.videoWidth === 960)
    assert.equal(folder().thread, priorThread)
    assert.equal(read().projects[0].workspaces.length, 2)
    console.log(
      'Verified migration, targeted device repair, unified folders, playback and retained chat after relaunch.',
    )
  })
})

// Check the complete CLI → main → renderer path before the final reply.
await withPackage(async ({ launch, requests, reply }) => {
  const update = 'Using terracotta for primary actions.'
  reply({
    ...firstReply,
    fixturePreview: {
      name: 'Ember',
      colors: ['#FBF6EF', '#2B1D16', '#B8400E'],
      fonts: ['Georgia'],
      components: ['Button'],
      update,
    },
  })
  await launch(async ({ page, shot }) => {
    await page.locator('.sb-system').first().click()
    const editor = page.locator('.sw-file')
    const input = editor.locator('.sw-composer textarea')
    await input.fill('Create the Ember design system')
    await input.press('Enter')
    await editor.locator('.cp-chat').getByText(update).waitFor()
    await editor.locator('.sw-build').getByText('#B8400E').waitFor()
    assert.equal(await editor.getByLabel('System name').count(), 0)
    await shot('packaged-system-progress')
    await editor.getByText(firstReply.answer).waitFor()
    assert.equal(await editor.locator('.sw-build').count(), 0)
    assert.equal(await editor.getByLabel('System name').inputValue(), 'Ember')
    assert.equal(requests().length, 1)
    assert.match(requests()[0].body, /SOROLLA_PREVIEW/)
    console.log(
      'Verified the packaged editor shows public design progress before applying the final reply.',
    )
  })
})

// Exercise the packaged toolbar all the way to the CLI boundary, offline.
await withPackage(async ({ launch, folder, requests, reply }) => {
  const answer = 'All existing headings already use one scale.'
  reply({ answer, edits: [] })
  await launch(async ({ page, click }) => {
    await page.locator('.rail .thumb').nth(5).waitFor()
    await page.locator('.cp-actions .cp-send svg.lucide-arrow-up').waitFor()
    const box = page.getByLabel('Message', { exact: true })
    await box.fill('A separate draft')
    await click('Unslop')
    await page.getByText(answer, { exact: true }).waitFor({ timeout: 20000 })
    const sent = requests()
    assert.equal(sent.length, 1)
    const payload = JSON.parse(sent[0].body.trim().split('\n').at(-1))
    verifyUnslop(payload)
    assert.equal(payload.active, folder().active)
    assert.deepEqual(
      payload.designs.map((d) => d.id),
      [folder().active],
    )
    assert.equal(await box.inputValue(), 'A separate draft')
    assert.ok(!sent[0].body.includes('A separate draft'))
    console.log(
      'Verified the packaged button sends Unslop UI 2.0.0 and three original references once and keeps the draft private.',
    )
  })
})
