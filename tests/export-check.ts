import { app, BrowserWindow, dialog, nativeImage } from 'electron'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import { exportFile, renderExport, type ExportJob } from '../desktop/export'

app
  .whenReady()
  .then(async () => {
    const w = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } })
    w.webContents.session.webRequest.onBeforeRequest((request, done) => {
      done({ cancel: !/^(?:file|data|about):/.test(request.url) })
    })
    await w.loadFile(join(__dirname, 'fixture.html'))
    const cache = await w.webContents.executeJavaScript(`(async () => {
      const board = { html: '<body data-s="page"><img data-s="photo" src="@asset(photo)"></body>' }
      const asset = { id: 'photo', data: 'data:image/png;base64,AAAA' }
      const assets = Object.freeze([asset])
      const before = renderHTML(board, assets)
      asset.id = 'moved'
      const [after] = await renderFrames([board], assets)
      const stopped = await renderFrames([board], assets, AbortSignal.abort()).then(() => false, (err) => err.name)
      return { before, after, stopped }
    })()`)
    assert.match(cache.before, /base64,AAAA/)
    assert.doesNotMatch(cache.after, /base64,AAAA/)
    assert.equal(cache.stopped, 'AbortError')
    const job = async (kind: string, format: ExportJob['format'], demo = false): Promise<ExportJob> => ({
      frames: await w.webContents.executeJavaScript(`framesFor('${kind}', ${demo})`),
      format,
      name: kind,
      kind,
      duration: 1,
    })
    const slides = await job('slides', 'pptx', true)
    assert.equal(slides.frames.length, 6)
    assert.match(slides.frames[0].html, /data:image\/(?:jpeg|png|webp);base64,/)
    const path = join(__dirname, 'Forma.pptx')
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
    assert.equal(await exportFile(w, slides), path)
    const deck = await JSZip.loadAsync(readFileSync(path))
    assert.equal(deck.file(/^ppt\/slides\/slide\d+.xml$/).length, slides.frames.length)
    // The small brand label repeats on every slide. Check the actual title
    // runs to catch a flattened heading or a stale copy of another slide.
    const titles = [
      'Forma',
      'The room',
      'Three materials',
      'One record.',
      'The first night',
      'Come listen.',
    ]
    for (const [i, title] of titles.entries()) {
      const file = 'ppt/slides/slide' + (i + 1) + '.xml'
      const body = await deck.file(file)!.async('string')
      assert.ok(body.includes('<a:t>' + title + '</a:t>'), 'Missing editable title in ' + file)
      if (i === 0) assert.match(body, /<a:t>A listening room\b/)
      assert.match(body, /<p:pic>/, 'Missing artwork in ' + file)
    }
    const pages = await PDFDocument.load(await renderExport({ ...slides, format: 'pdf' }))
    assert.equal(pages.getPageCount(), slides.frames.length)
    for (const [i, page] of pages.getPages().entries()) {
      const frame = slides.frames[i]
      assert.ok(Math.abs(page.getWidth() - frame.w * 0.75) < 1)
      assert.ok(Math.abs(page.getHeight() - frame.h * 0.75) < 1)
      assert.ok(page.node.Contents(), 'Missing content on page ' + (i + 1))
    }
    // Simulate another editor saving to the chosen destination while a
    // PowerPoint render is underway. Its work must survive.
    const progress = w.setProgressBar.bind(w)
    w.setProgressBar = (n) => {
      if (n > 0) writeFileSync(path, 'Changed elsewhere')
    }
    const fresh = await job('slides', 'pptx')
    assert.equal(fresh.frames.length, 3)
    await assert.rejects(exportFile(w, fresh), /destination changed/)
    assert.equal(readFileSync(path, 'utf8'), 'Changed elsewhere')
    assert.equal(
      readdirSync(__dirname).some((s) => s.startsWith('.sorolla-')),
      false,
    )
    w.setProgressBar = progress
    dialog.showSaveDialog = async () => ({ canceled: true, filePath: '' })
    assert.equal(await exportFile(w, slides), undefined)
    const article = await job('document', 'pdf')
    const mixed = await renderExport({ ...article, frames: [...article.frames, slides.frames[0]] })
    const pdf = await PDFDocument.load(mixed)
    assert.equal(pdf.getPageCount(), article.frames.length + 1)
    assert.ok(pdf.getPage(0).getHeight() > pdf.getPage(0).getWidth())
    assert.ok(
      pdf.getPage(article.frames.length).getHeight() < pdf.getPage(article.frames.length).getWidth(),
    )
    const web = await job('website', 'html')
    const html = (await renderExport(web)).toString()
    assert.match(html, /Listen to Florence\.<br[^>]*>One evening at a time\./)
    assert.match(html, />Book a seat</)
    assert.match(html, /data:image\/jpeg;base64,/)
    assert.match(html, /script-src 'none'/)
    assert.doesNotMatch(html, /<script[ >]/i)
    const png = await renderExport({ ...web, format: 'png' })
    const image = nativeImage.createFromBuffer(png)
    assert.deepEqual(image.getSize(), { width: web.frames[0].w, height: web.frames[0].h })
    assert.ok(png.length > 100000, 'Rendering should contain a photograph')
    // The export window must keep scripts inert even if the caller omits
    // normalization. A script that runs would turn this pixel black.
    const isolated = await renderExport({
      ...web,
      format: 'png',
      frames: [
        {
          name: 'Script test',
          w: 100,
          h: 100,
          html: '<body style="background:white"><script>document.body.style.background="black"</script></body>',
        },
      ],
    })
    assert.ok(
      nativeImage
        .createFromBuffer(isolated)
        .toBitmap()
        .every((v) => v === 255),
    )
    const proto = await job('prototype', 'zip')
    // Archive chunks can split emoji halfway through their surrogate pair.
    // Check both the in-memory API and the native, streamed save path.
    const source = 'x'.repeat(16383) + '🎨' + 'y'.repeat(30000)
    const plain = { ...proto, frames: [{ ...proto.frames[0], html: source }] }
    const aborted = AbortSignal.abort()
    await assert.rejects(renderExport(plain, undefined, aborted), { name: 'AbortError' })
    const stop = new AbortController()
    await assert.rejects(
      renderExport(plain, () => stop.abort(), stop.signal),
      { name: 'AbortError' },
    )
    const savedZip = join(__dirname, 'bundle.zip')
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: savedZip })
    assert.equal(await exportFile(w, plain), savedZip)
    for (const archive of [await renderExport(plain), readFileSync(savedZip)]) {
      const result = await JSZip.loadAsync(archive, { checkCRC32: true })
      assert.equal(await result.file('index.html')!.async('string'), source)
    }
    // Replacing a destination during compression must not overwrite that edit.
    w.setProgressBar = (value) => {
      if (value > 0) writeFileSync(savedZip, 'Changed externally')
    }
    await assert.rejects(exportFile(w, plain), /destination changed/)
    assert.equal(readFileSync(savedZip, 'utf8'), 'Changed externally')
    const closing = new BrowserWindow({ show: false })
    closing.setProgressBar = (value) => {
      if (value > 0) closing.destroy()
    }
    await assert.rejects(exportFile(closing, plain), { name: 'AbortError' })
    assert.ok(closing.isDestroyed())
    assert.equal(readFileSync(savedZip, 'utf8'), 'Changed externally')
    assert.ok(!readdirSync(__dirname).some((file) => file.startsWith('.sorolla-')))
    w.setProgressBar = progress
    const files = await JSZip.loadAsync(await renderExport(proto))
    for (const filename of ['index.html', 'screen-2.html']) {
      writeFileSync(join(__dirname, filename), await files.file(filename)!.async('string'))
    }
    await w.loadFile(join(__dirname, 'index.html'))
    const navigate = async (label: string, file: string) => {
      const link = "document.querySelector('[data-go]')"
      assert.equal(await w.webContents.executeJavaScript(link + '.textContent.trim()'), label)
      const loaded = once(w.webContents, 'did-finish-load')
      await w.webContents.executeJavaScript(link + '.click()')
      await loaded
      assert.ok(w.webContents.getURL().endsWith('/' + file))
    }
    await navigate('View session', 'screen-2.html')
    await navigate('All sessions', 'index.html')
    await w.loadFile(join(__dirname, 'fixture.html'))
    const motion = await job('motion', 'webm')
    const video = await renderExport(motion)
    writeFileSync(join(__dirname, 'movie.webm'), video)
    const playback = await w.webContents.executeJavaScript(`(async()=>{
  const v=document.createElement('video')
  v.src='movie.webm'
  await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=no})
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  const sample=async t=>{
   v.currentTime=t
   await new Promise(ok=>v.onseeked=ok)
   ctx.drawImage(v,0,0,canvas.width,canvas.height)
   return ctx.getImageData(0,0,canvas.width,canvas.height).data
  }
  const start=await sample(.1), end=await sample(.85)
  const changed=start.reduce((sum,n,i)=>sum+(Math.abs(n-end[i])>35?1:0),0)
  return {duration:v.duration,width:v.videoWidth,moved:changed>180}
 })()`)
    assert.ok(playback.duration >= 0.9 && playback.duration <= 1.1)
    assert.equal(playback.width, motion.frames[0].w)
    assert.equal(playback.moved, true)
    await assert.rejects(renderExport({ ...motion, duration: Infinity }), /duration/)
    app.exit(0)
  })
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
