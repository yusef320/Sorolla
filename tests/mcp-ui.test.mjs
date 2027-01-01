import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Connectors settings manage unified ElevenLabs API key and custom agent MCP servers', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-mcp-window-'))
  let app
  t.after(async () => {
    await app?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const main = join(dir, 'main.cjs')
  writeFileSync(join(dir, 'fixture.html'), '<!DOCTYPE html><div id="root"></div>')
  writeFileSync(
    main,
    `
    const { app,BrowserWindow }=require('electron')
    app.whenReady().then(()=>{
      global.win=new BrowserWindow({width:940,height:660,show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
      global.win.loadFile(__dirname+'/fixture.html')
    })
  `,
  )
  const fixture = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import './src/style.css'
      import {boot} from './src/store'
      import {Preferences} from './src/PreferencesPanel'
      import './src/appearance.css'
      const root=createRoot(document.querySelector('#root'))
      export const events=[]
      const saved=new Map()
      let seq=0
      let elevenKeyValue=''
      const mcp={
        list:async()=>[...saved.values()],
        save:async config=>{
          const {secret,...safe}=config
          const id=config.id||'server'+(seq++)
          const result={...safe,id,hasSecret:secret===undefined?saved.get(id)?.hasSecret:!!secret}
          saved.set(id,result)
          events.push(['save',result])
          return result
        },
        remove:async id=>{saved.delete(id);events.push(['remove',id])},
        tools:async id=>{
          events.push(['tools',id])
          if(id==='server0')throw Error('Check your server URL.')
          return [
            {name:'find_voices',description:'Browse available voices by language.',inputSchema:{type:'object'}},
            {name:'generate_video',description:'Generate video clips.',inputSchema:{type:'object'}},
          ]
        },
        call:async()=>{throw Error('Manual MCP call should not be triggered from UI')}
      }
      window.studio={
        mcp,load:async()=>null,save:async()=>{},
        hasElevenKey:async()=>!!elevenKeyValue,
        elevenKeySource:async()=>elevenKeyValue?'saved':'',
        elevenKey:async v=>{elevenKeyValue=v;events.push(['elevenKey',!!v])},
        providers:async()=>({})
      }
      export async function start(){
        await boot()
        const close=()=>root.render(null)
        root.render(<Preferences close={close} models={false}>{null}</Preferences>)
      }
    `,
    },
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    outfile: 'fixture.js',
    globalName: 'fixture',
    write: false,
    loader: { '.jpg': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
  })
  app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  const page = await app.firstWindow()
  page.setDefaultTimeout(4000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.waitForURL('**/fixture.html')
  await page.addStyleTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.js')).text })
  const btn = (title) => page.getByTitle(title, { exact: true })
  const click = (title) => btn(title).click()
  const events = () => page.evaluate(() => fixture.events)

  await page.evaluate(() => fixture.start())
  await click('Connectors')

  await t.test('Unified ElevenLabs API key and image models live under Media', async () => {
    assert.equal(await btn('Set up ElevenLabs MCP').count(), 0)
    const model = page.getByLabel('Image model')
    await model.selectOption('gpt-image-2')
    await btn('Manage API keys').waitFor()
    await model.selectOption('elevenlabs')
    assert.equal(await btn('Manage API keys').count(), 0)
    await click('General')
    await click('Connectors')
    assert.equal(await model.inputValue(), 'elevenlabs')

    await page.getByText('Not connected', { exact: true }).waitFor()
    await page.getByLabel('ElevenLabs API key').fill('secret-fixture')
    await page.getByRole('button', { name: 'Save key' }).click()
    await page.getByText('Connected', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('ElevenLabs API key').count(), 0)
    await click('Manage ElevenLabs key')
    assert.equal(await page.getByLabel('ElevenLabs API key').inputValue(), '')
    assert.deepEqual((await events()).at(-1), ['elevenKey', true])

    await click('Manage ElevenLabs key')
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('elevenlabs-change', { detail: { source: 'locked', connected: false } }),
      )
    })
    await page
      .getByRole('alert')
      .getByText(/Unlock Keychain/)
      .waitFor()
    await click('Retry ElevenLabs connection')
    await page.getByText('Connected', { exact: true }).waitFor()
    await click('Manage ElevenLabs key')
    await click('Remove saved key')
    await page.getByRole('button', { name: 'Confirm removal' }).click()
    await page.getByText('Not connected', { exact: true }).waitFor()
    assert.deepEqual((await events()).at(-1), ['elevenKey', false])
  })

  await t.test(
    'Custom MCP servers support remote setup, local consent, tool browsing and removal',
    async () => {
      await click('Add connection')
      assert.equal(await btn('Add ElevenLabs').count(), 0)
      await click('Add Server URL')
      await page.getByLabel('MCP server URL').fill('https://library.invalid/mcp')
      await page.getByLabel('Access token').fill('fixture')
      await click('Save connection')
      await click('Browse library.invalid tools')
      assert.match(await page.getByRole('alert').innerText(), /server URL/)
      await click('Edit connection')
      assert.equal(await page.getByLabel('Access token').inputValue(), '')
      await page.getByLabel('MCP server URL').fill('https://other.invalid/mcp')
      await click('Save connection')
      await btn('Edit library.invalid').waitFor()
      assert.equal((await events()).at(-1)[1].hasSecret, false)
      await click('Edit library.invalid')
      await click('Remove connection')
      await btn('Confirm removal').waitFor()
      await click('Confirm removal')
      assert.equal((await events()).at(-1)[0], 'remove')

      await click('Add connection')
      await click('Add Local server')
      await page.getByRole('textbox', { name: 'Program' }).fill('/fixture/server')
      await page.getByRole('checkbox').check()
      await page.getByLabel('Arguments').fill('one\ntwo words')
      assert(await btn('Save connection').isDisabled())
      await page.getByRole('checkbox').check()
      await click('Save connection')
      await btn('Browse server tools').waitFor()
      await click('Browse server tools')
      await page.getByText('2 tools available to coding agents').waitFor()
      await page.getByText('Generate video', { exact: true }).waitFor()
      assert.equal(await btn('Run tool').count(), 0)
      assert.equal(await btn('Attach to chat').count(), 0)
      await click('Back')
      await click('Done')
    },
  )

  assert.deepEqual(errors, [])
})
