import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fixture = `
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import './src/style.css'
import {Alignment} from './src/Alignment'
import {FrameView,linear} from './src/Canvas'
import {board, demoDeck} from './src/templates'
const css='<style>body{margin:0}div{position:absolute;background:#d2e8fc;border-radius:4px;width:100px;height:60px}</style>'
const box=(id,x,y)=>'<div data-s="'+id+'" style="left:'+x+'px;top:'+y+'px">Private layer text</div>'
const row=(id,x,y,offset=0,gap=20)=>box(id+'a',x,y)+box(id+'b',x+120,y+offset)+box(id+'c',x+220+gap,y)
const one=board('Cards',600,360,css+row('card',120,40,3)+row('tile',120,220,0,29)+'<div style="opacity:0" data-s="invisible"></div>')
const two=board('Notes',600,360,css+'<section style="display:contents">'+box('aside',32,55)+'</section>'+box('more',148,55))
const sparse=board('Sparse',600,360,css+box('middle',250,150))
const deck={id:'deck',kind:'slides',frames:[one,two,sparse],name:'Studio'}
const web={...deck,kind:'website',frames:[one,two]}
const large={...web,frames:Array.from({length:13},(_,i)=>({...one,id:'board'+i,name:'Sample '+i}))}
const demo=demoDeck()
function Fixture(){
 const [active,show]=useState(true)
 const [design,pick]=useState(deck)
 const [index,view]=useState(0)
 const [zoom,scale]=useState(1)
 const b=design.frames[index]
 const frames=design===large||linear(design)?[b]:design.frames
 window.change=(i,z,kind='slides')=>{view(i);scale(z);pick(kind==='large'?large:kind==='demo'?demo:kind==='website'?web:deck)}
 return <main>
  <div className="canvas">{frames.map((board,i)=>
   <div className="board" key={board.id} data-frame={board.id} style={{width:board.w*zoom,height:board.h*zoom,top:110+i*(board.h*zoom+10),left:40}}>
    <div className="paper" style={{width:board.w,height:board.h,transform:'scale('+zoom+')'}}><FrameView b={board} assets={[]}/></div>
   </div>
  )}</div>
  {active&&<Alignment design={design} active={b} assets={[]} draft={(text,details)=>{window.intent=text;window.draft=details}} close={()=>show(false)}/>}
 </main>
}
createRoot(document.getElementById('root')).render(<Fixture/>)
`

test('Alignment review measures real sibling gaps and offsets across pages, updates on edits, and only drafts on request', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sorolla-alignment-'))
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
  global.win=new BrowserWindow({show:false,width:920,height:600,webPreferences:{backgroundThrottling:false,sandbox:true}})
  global.win.loadFile(__dirname+'/fixture.html')
 })
 `,
  )
  writeFileSync(
    join(dir, 'fixture.html'),
    '<!DOCTYPE html><link rel="stylesheet" href="app.css"><div id="root"></div><script src="app.js"></script>',
  )
  await build({
    stdin: { contents: fixture, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true,
    jsx: 'automatic',
    outfile: join(dir, 'app.js'),
    loader: { '.jpg': 'dataurl', '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
  })
  app = await _electron.launch({ args: [main, '--user-data-dir=' + dir] })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(7500)
  await page.waitForURL('**/fixture.html')
  const add = page.getByRole('button', { name: 'Add alignment to chat' })
  const rulers = page.locator('.alignment-guides')
  const capture = async (name) => {
    if (process.env.SOROLLA_ALIGNMENT_CAPTURE)
      await page.screenshot({ path: join(process.env.SOROLLA_ALIGNMENT_CAPTURE, name + '.png') })
  }
  await rulers.locator('[data-align="offset"]').first().waitFor()
  await page.waitForSelector('.alignment-sample', { state: 'detached' })
  assert.ok(await rulers.locator('[data-align="edge"]').count())
  assert.ok(await rulers.locator('[data-align="center"]').count())
  assert.equal(await rulers.locator('[data-gap="even"]').count(), 2)
  assert.equal(await rulers.locator('[data-gap="uneven"]').count(), 2)
  assert.equal(await rulers.locator('[data-align="offset"]').count(), 1)
  assert.ok((await rulers.locator('text').allTextContents()).includes('+3'))
  assert.equal(await page.evaluate(() => window.draft), undefined)
  assert.match(await page.getByLabel('Alignment lines').innerText(), /3 px off/)
  assert.match(await page.getByLabel('Gap measurements').innerText(), /20–29 px/)
  await capture('alignment-demo-cards')
  await add.click()
  const whole = await page.evaluate(() => window.draft)
  const intent = await page.evaluate(() => window.intent)
  assert.match(intent, /alignment and spacing across all 3 slides in “Studio”/)
  assert.ok(intent.length < 180)
  assert.match(whole, /Studio/)
  assert.match(whole, /Cards \[/)
  assert.match(whole, /even gaps 20 \/ 20 px/)
  assert.match(whole, /uneven gaps 20 \/ 29 px/)
  assert.match(whole, /\[cardb\] \(\+3 px\)/)
  assert.match(whole, /Notes \[/)
  assert.match(whole, /gap 16 px/)
  assert.match(whole, /Sparse \[/)
  assert.match(whole, /frame margins 250 \/ 250 px/)
  assert.doesNotMatch(whole, /invisible|Private layer text|<div/)
  await page.evaluate(() => window.change(0, 0.5))
  await page.waitForFunction(
    () => document.querySelector('.alignment-guides')?.getBoundingClientRect().width === 300,
  )
  assert.equal(await rulers.evaluate((el) => getComputedStyle(el).pointerEvents), 'none')
  assert.ok((await rulers.locator('text').allTextContents()).includes('20'))
  await page.getByLabel('Alignment scope').selectOption('current')
  await page.getByLabel('Gap measurements').click()
  assert.equal(await rulers.locator('[data-gap]').count(), 0)
  await add.click()
  assert.doesNotMatch(await page.evaluate(() => window.draft), /Notes|Sparse|uneven gaps/)
  await page.getByLabel('Gap measurements').click()
  await page.getByLabel('Alignment lines').click()
  assert.equal(await rulers.locator('[data-align]').count(), 0)
  await page.evaluate(
    () =>
      (document
        .querySelector('.board iframe')
        .contentDocument.querySelector('[data-s="cardb"]').style.left = '245px'),
  )
  await rulers.getByText('25', { exact: true }).waitFor()
  await add.click()
  assert.match(await page.evaluate(() => window.draft), /uneven gaps 25 \/ 15 px/)
  await page.getByLabel('Alignment lines').click()
  await page.evaluate(() => window.change(1, 0.75))
  await rulers.getByText('16', { exact: true }).waitFor()
  await add.click()
  assert.match(await page.evaluate(() => window.draft), /Notes/)
  assert.doesNotMatch(await page.evaluate(() => window.draft), /Cards|Sparse/)
  await page.evaluate(() => window.change(0, 0.5, 'website'))
  await page.getByLabel('Alignment scope').selectOption('all')
  await page.waitForFunction(() => document.querySelectorAll('.alignment-guides').length === 2)
  await page.evaluate(() => window.change(0, 0.65, 'demo'))
  await page.waitForFunction(
    () => document.querySelector('.alignment-guides')?.getBoundingClientRect().width === 832,
  )
  await add.click()
  assert.match(await page.evaluate(() => window.draft), /Invitation/)
  await capture('alignment-demo-cover')
  await page.evaluate(() => window.change(2, 0.65, 'demo'))
  await page.waitForSelector('.alignment-guides [data-gap="even"]')
  await capture('alignment-demo-materials')
  await page.evaluate(() => window.change(0, 1, 'large'))
  await page.getByRole('button', { name: 'Show only differences' }).click()
  await add.click()
  assert.match(await page.evaluate(() => window.draft), /Sample 12/)
  assert.equal(await page.locator('[data-gap="even"]').count(), 0)
  assert.ok(await page.locator('[data-gap="uneven"]').count())
  await page.getByLabel('Close alignment review').click()
  assert.equal(await rulers.count(), 0)
  assert.equal(await page.locator('.alignment-sample').count(), 0)
  assert.equal(
    await page.evaluate(() =>
      document.querySelector('.board iframe').contentDocument.querySelector('.alignment-guides'),
    ),
    null,
  )
  assert.deepEqual(errors, [])
})
