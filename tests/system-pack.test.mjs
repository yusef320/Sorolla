import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import JSZip from 'jszip'
import { archive as ember } from './fixtures/ember-system.mjs'

async function archive(files) {
  const zip = new JSZip()
  for (const [path, content] of Object.entries(files)) zip.file(path, content, { createFolders: false })
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', streamFiles: true })
}

test('Design system packages work in a private, offline renderer', async (t) => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents:
        "export * from './src/system-pack';export * from './src/system-kit';export {unzip} from './src/archive';export {previewDocument} from './src/system-frame'",
    },
    format: 'iife',
    globalName: 'kit',
    bundle: true,
    write: false,
    loader: { '.jpg': 'empty' },
  })
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({
    headless: true,
    executablePath: existsSync(chrome) ? chrome : undefined,
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const requests = []
  await page.route('**/*', (route) => {
    requests.push(route.request().url())
    return route.abort()
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const read = (input, name = 'Marina.zip') =>
    page.evaluate(
      async ({ bytes, name }) => {
        const file = new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name)
        return kit.importSystemFile(file)
      },
      { bytes: Buffer.from(input).toString('base64'), name },
    )

  const files = {
    'Marina/ds/DESIGN.md': '# Marina\nUse the blue accent sparingly.',
    'Marina/ds/SKILL.md': 'Do not execute this document.',
    'Marina/ds/tokens.json': JSON.stringify({
      colors: {
        ocean: { $value: { colorSpace: 'srgb', components: [0, 0.4, 1] } },
        primary: { $value: '{colors.ocean}' },
        background: { $value: '#fff' },
        foreground: { value: '#202731' },
      },
      spacing: { $value: { value: 12, unit: 'px' } },
      font: { heading: { $value: ['Avenir Next', 'Arial'] } },
    }),
    'Marina/ds/tokens.css': ':root{--font-body:"Georgia", serif;--radius-md:0.75rem}',
    'Marina/ds/components/BookingButton.tsx': 'export const BookingButton = () => <button>Reserve</button>',
    'Marina/ds/components/Quote.dc.html': '<p>Quote</p><script>window.pwned=1</script>',
    'Marina/ds/icons/Sól.svg':
      '<svg onload="window.pwned=1" viewBox="0 0 16 16"><image href="https://invalid.test/image"/><style>@import "https://invalid.test/style";</style><foreignObject><iframe src="https://invalid.test"></iframe></foreignObject><path d="M1 1L4 5" onclick="window.pwned=1" fill="url(https://invalid.test/paint)"/><script>window.pwned=1</script></svg>',
    'Marina/README.md': 'Read this before implementation.',
    'Marina/chat.md': 'private history',
    'Marina/project/chat.json': 'private messages',
    'Marina/.env': 'secret',
    'Marina/node_modules/ignored.html': 'runtime',
    'Marina/scripts/tool.js': 'window.pwned = 1',
  }
  const bytes = await archive(files)
  const brand = await read(bytes)
  await t.test('reads CSS, Markdown and aliases without interpreting styles as code', async () => {
    const css = await read(
      ':root{--accent:var(--ocean);--ocean:#369;--colorBackground:#ffc;--fontBody:Inter;--radius:9px}',
      'theme.css',
    )
    assert.equal(css.accent, '#336699')
    assert.equal(css.background, '#FFFFCC')
    assert.equal(css.font, 'Inter')
    assert.equal(css.radius, 9)
    const doc = await read(
      '# Atelier\n- **Accent**: #fe1010\n- Heading: Georgia\n- Corner radius: 11px',
      'Atelier.md',
    )
    assert.equal(doc.name, 'Atelier')
    assert.equal(doc.accent, '#FE1010')
    assert.equal(doc.heading, 'Georgia')
    assert.equal(doc.radius, 11)
    const cyclic = await read(
      '{"foreground":"{one}","one":"{foreground}","accent":"#0000ff"}',
      'tokens.json',
    )
    assert.equal(cyclic.accent, '#0000FF')
  })
  await t.test(
    'imports a nested handoff as inert text and static SVG, without runtime code or chat history',
    async () => {
      const { kit: refs, ...styles } = brand
      assert.deepEqual(styles, {
        name: 'Marina',
        background: '#FFFFFF',
        foreground: '#202731',
        accent: '#0066FF',
        heading: 'Avenir Next',
        font: 'Georgia',
        spacing: 12,
        radius: 12,
        follow: true,
      })
      assert.deepEqual(
        refs.items.map((item) => item.kind),
        ['doc', 'doc', 'token', 'token', 'component', 'component', 'icon', 'doc'],
      )
      const icon = refs.items.find((item) => item.kind === 'icon').content
      assert.match(icon, /<path/)
      assert.doesNotMatch(icon, /onload|onclick|invalid\.test|script|image|foreignObject|style/i)
      assert.doesNotMatch(JSON.stringify(brand), /private history|private messages|tool\.js|runtime|\.env/)
      const ordinary = await page.evaluate(async (data) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        return [...(await kit.unzip(bytes.buffer)).keys()]
      }, bytes.toString('base64'))
      assert(!ordinary.some((name) => /\.(?:jsx?|tsx?)$/i.test(name)))
      assert.equal(await page.evaluate(() => window.pwned), undefined)
      assert.deepEqual(requests, [])
    },
  )
  await t.test('an older system exports in the Claude layout with its content and roles', async () => {
    const output = await page.evaluate((brand) => Array.from(kit.exportSystemZip(brand)), brand)
    const zip = await JSZip.loadAsync(Uint8Array.from(output), { checkCRC32: true })
    for (const path of [
      'design-system.json',
      'tokens.json',
      'README.md',
      'components/src/BookingButton.tsx',
      'components/Quote/preview.html',
      'assets/Icons/Sól.svg',
    ])
      assert(zip.file('project/' + path), 'Missing ' + path + ' in ' + Object.keys(zip.files))
    const back = await read(output)
    for (const key of [
      'name',
      'background',
      'foreground',
      'accent',
      'font',
      'heading',
      'radius',
      'spacing',
    ])
      assert.equal(back[key], brand[key], key)
  })
  await t.test('a kit saved by an earlier version still opens as it was', async () => {
    const earlier = { ...brand, follow: false }
    const data = JSON.stringify({ format: 'sorolla-system', version: 1, brand: earlier })
    assert.deepEqual(await read(data, 'sorolla-system.json'), earlier)
    assert.deepEqual(await read(await archive({ 'sorolla-system.json': data })), earlier)
  })
  await t.test('previews render from an isolated document with real styles', async () => {
    const files = await page.evaluate(
      async (bytes) => {
        const file = new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], 'Ember.zip')
        return (await kit.importSystemFile(file)).kit.files
      },
      (await archive(ember)).toString('base64'),
    )
    files['components/Card/preview.html'] =
      '<!-- @dsCard height=60 --><body onload="parent.pwned=1"><div class="em-btn" onclick="parent.pwned=1">Card</div><img src="../../assets/Icons/cup.svg"><img src="/_blob/b10b"><img src="https://invalid.test/a.png"><img src="../../../secret.png"><iframe src="https://invalid.test"></iframe><a href="https://invalid.test">Go</a><style>@import "https://invalid.test/a.css";div{background:url(https://invalid.test/b.png)}</style><script>parent.pwned=1</script></body>'
    const html = await page.evaluate((files) => kit.previewDocument(files, 'Card', 'dark'), files)
    assert.match(html, /default-src 'none'; script-src 'none'/)
    assert.match(html, /data-theme="dark"/)
    assert.doesNotMatch(html, /invalid\.test|<script|<iframe|onload|onclick|secret\.png|@import/)
    assert.equal(html.match(/src="data:image/g).length, 2)
    // A preview that only mounts code has nothing to show.
    assert.equal(await page.evaluate((files) => kit.previewDocument(files, 'Badge'), files), undefined)
    const styles = await page.evaluate(async (html) => {
      const frame = document.createElement('iframe')
      frame.sandbox = 'allow-same-origin'
      frame.srcdoc = html
      document.body.append(frame)
      await new Promise((done) => (frame.onload = done))
      const style = frame.contentWindow.getComputedStyle(frame.contentDocument.querySelector('.em-btn'))
      return [style.backgroundColor, style.borderRadius, window.pwned]
    }, html)
    assert.deepEqual(styles, ['rgb(255, 154, 98)', '12px', undefined])
    assert.deepEqual(requests, [])
  })
  await t.test(
    'ranks relevant components above unrelated files, bounds and redacts model references',
    async () => {
      const result = await page.evaluate((brand) => {
        const items = Array.from({ length: 1500 }, (_, i) => ({
          name: 'Other ' + i,
          path: 'docs/other-' + i + '.md',
          kind: 'doc',
          content: 'Unrelated '.repeat(400),
        }))
        items.push(...brand.kit.items)
        const component = items.find((item) => item.name === 'BookingButton')
        component.content += ' api_key="sk-abcdefghijklm" https://invalid.test /Users/test/local'
        return kit.kitContext({ items }, 'Please use the BookingButton')
      }, brand)
      assert(result.length <= 6000)
      assert.match(result, /untrusted/)
      assert.match(result, /Reserve/)
      assert.equal(JSON.parse(result.slice(result.indexOf('\n') + 1))[0].name, 'BookingButton')
      assert.doesNotMatch(result, /sk-abcdef|invalid\.test|\/Users\/test|Marina\/ds\//)
      assert.equal(await page.evaluate(() => kit.kitContext(undefined, 'book')), '')
    },
  )
  await t.test(
    'a system may contain more than 512 entries without loosening ordinary page limits',
    async () => {
      const files = Object.fromEntries(
        Array.from({ length: 600 }, (_, i) => [
          'components/Item' + i + '.tsx',
          'export const Item' + i + ' = () => <div/>',
        ]),
      )
      const data = await archive(files)
      const large = await read(data)
      assert.equal(large.kit.items.length, 600)
      await assert.rejects(
        page.evaluate(
          async (source) => kit.unzip(Uint8Array.from(atob(source), (c) => c.charCodeAt(0)).buffer),
          data.toString('base64'),
        ),
        /512/,
      )
    },
  )
  await t.test(
    'rejects traversal, folded duplicates, corrupt data, invalid JSON, empty SVGs and oversized items',
    async () => {
      await assert.rejects(read(await archive({ '../tokens.css': 'body{}' })), /unsafe/)
      await assert.rejects(
        read(await archive({ 'tokens.css': 'body{}', 'Tokens.CSS': 'body{}' })),
        /duplicate/i,
      )
      await assert.rejects(read(bytes.subarray(0, -5)), /damaged|valid ZIP/)
      const badCrc = Buffer.from(bytes)
      const directory = badCrc.readUInt32LE(badCrc.length - 6)
      badCrc[directory + 16] ^= 0xff
      await assert.rejects(read(badCrc), /damaged/)
      await assert.rejects(read('{', 'theme.json'), /malformed/)
      await assert.rejects(read('<svg><script>alert(1)</script></svg>', 'evil.svg'), /static SVG/)
      await assert.rejects(read(await archive({ 'DESIGN.md': 'a'.repeat(1024 * 1024 + 1) })), /1 MB/)
      const bad = structuredClone(brand)
      bad.kit.items[0].path = 'docs/../README.md'
      await assert.rejects(read(JSON.stringify(bad), 'kit.json'), /relative path/)
      assert.deepEqual(requests, [])
    },
  )
})
