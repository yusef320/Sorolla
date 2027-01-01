// Exercise a disposable background copy of the package, including the native
// media pipeline. The released application and real provider sessions stay put.
import { _electron } from 'playwright-core'
import { bundle, screenshots as output } from './bundle.mjs'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  existsSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

// Each script gets a new profile and an isolated CLI. Repeated launches inside
// the check preserve only this fixture's files, never the active app library.
export async function withPackage(check) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-e2e-')))
  const userData = join(root, 'profile')
  const home = join(root, 'home')
  const copy = join(root, 'Private.app')
  const info = join(copy, 'Contents/Info.plist')
  const appPath = join(copy, 'Contents/MacOS/Sorolla')
  const main = join(copy, 'Contents/Resources/app/main.cjs')
  const cli = join(root, 'mock-cli')
  const log = join(root, 'requests.jsonl')
  const replyPath = join(root, 'responses.json')
  const reply = (...responses) => writeFileSync(replyPath, JSON.stringify(responses))
  const requests = () =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : []
  for (const dir of [userData, home, output]) mkdirSync(dir, { recursive: true })
  const run = (bin, args) => execFileSync(bin, args, { stdio: 'pipe' })
  const read = () => JSON.parse(readFileSync(join(userData, 'studio.json'), 'utf8'))
  const folder = () => read().projects[0].workspaces.find((w) => w.name === 'Samples')

  async function launch(check) {
    const missing = join(home, 'no-cli')
    const app = await _electron.launch({
      executablePath: appPath,
      args: [
        '--user-data-dir=' + userData,
        '--host-resolver-rules=MAP * ~NOTFOUND',
        '--disable-background-networking',
        '--mute-audio',
      ],
      env: {
        HOME: home,
        TMPDIR: root,
        PATH: '/usr/bin:/bin',
        SOROLLA_CODEX: cli,
        SOROLLA_GEMINI: missing,
        SOROLLA_CLAUDE: missing,
        SOROLLA_COPILOT: missing,
        SOROLLA_OPENCODE: missing,
        SOROLLA_VIBE: missing,
      },
      timeout: 20000,
    })
    const page = await app.firstWindow()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(7500)
    const button = (n) =>
      page
        .locator('button')
        .and(page.getByTitle(n, { exact: true }))
        .filter({ visible: true })
        .first()
    const click = (n) => button(n).click()
    const shot = async (n) => {
      await page.mouse.move(2, 2)
      await page.screenshot({ path: join(output, n + '.png') })
    }
    try {
      assert.deepEqual(await app.evaluate(({ app }) => [app.isPackaged, app.getPath('userData')]), [
        true,
        userData,
      ])
      await page.locator('#sidebar').waitFor()
      // A new library is empty. These checks work on the optional samples.
      await page
        .locator('.start, .board iframe, .mq-stage, .mq-picture')
        .first()
        .waitFor({ state: 'attached' })
      if (await page.locator('.start').count()) {
        const samples = button('Add sample designs')
        if (await samples.count()) await samples.click()
      }
      await check({ page, shot, click, button })
      assert.deepEqual(errors, [])
      assert.deepEqual(await app.evaluate(() => globalThis.events), [])
    } catch (e) {
      await shot('failed-package')
      console.error(
        'Host errors',
        errors,
        await page
          .locator('body')
          .innerText()
          .then((s) => s.slice(-880)),
      )
      throw e
    } finally {
      await app.close()
    }
  }
  try {
    run('codesign', ['--verify', '--deep', '--strict', bundle])
    run('ditto', [bundle, copy])
    run('plutil', ['-replace', 'LSUIElement', '-bool', 'true', info])
    run('plutil', [
      '-replace',
      'CFBundleIdentifier',
      '-string',
      'studio.sorolla.fixture.' + randomUUID(),
      info,
    ])
    const source = readFileSync(main, 'utf8')
    const marker = /(const w = win = new [\w.]+\.BrowserWindow\(\{)/
    assert.match(source, marker)
    writeFileSync(
      main,
      `
    const {app:privateApp}=require('electron')
    privateApp.setActivationPolicy('prohibited')
    globalThis.events=[]
    privateApp.on('browser-window-created',(_,win)=>{
      for(const e of ['focus','show'])win.on(e,()=>globalThis.events.push(e))
    })
    ` + source.replace(marker, '$1show:false,focusable:false,skipTaskbar:true,backgroundThrottling:false,'),
    )
    run('codesign', ['--force', '--deep', '--sign', '-', copy])
    writeFileSync(
      cli,
      `#!${process.execPath}
    const args=process.argv.slice(2)
    const fs=require('node:fs')
    if(args.includes('--version')) console.log('codex-cli 0.179.0')
    else if(args.includes('status')) console.error('Logged in using ChatGPT')
    else if(args.includes('exec')) {
      const body=fs.readFileSync(0,'utf8')
      const log=${JSON.stringify(log)}
      const n=fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\\n').length:0
      const images=args.flatMap((arg,i)=>arg==='--image'?[fs.statSync(args[i+1]).size]:[])
      fs.appendFileSync(log,JSON.stringify({body,images})+'\\n')
      const result=JSON.parse(fs.readFileSync(${JSON.stringify(replyPath)},'utf8'))[n]
      if (!result) throw Error('Unexpected request in packaged studio fixture')
      if (result.fixturePreview) {
        console.log(JSON.stringify({type:'turn.started'}))
        console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',phase:'commentary',text:'SOROLLA_PREVIEW '+JSON.stringify(result.fixturePreview)}}))
        delete result.fixturePreview
      }
      // Capture the active ID from each request. Edited takes get a new UUID.
      for (const edit of [result.filmEdit,result.timeline]) {
        if (edit?.clip==='$activeClip') edit.clip=JSON.parse(body.trim().split('\\n').at(-1)).videoTimeline.clip
      }
      setTimeout(()=>{
        console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(result)}}))
        console.log(JSON.stringify({type:'turn.completed'}))
      },2000)
    }`,
      { mode: 0o700 },
    )
    await check({ launch, read, folder, requests, reply, userData })
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}
