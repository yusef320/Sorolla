import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, linkSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

async function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'sorolla-extract-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'source')
  mkdirSync(root)
  const add = (name, body) => {
    const path = join(root, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, body)
    return path
  }
  const outfile = join(base, 'extract.mjs')
  await build({
    entryPoints: ['desktop/design-system.ts'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
  })
  const { extractDesignSystem, listProjectFiles, readProjectFiles } = await import(pathToFileURL(outfile))
  return { root, add, extractDesignSystem, listProjectFiles, readProjectFiles }
}

test('Chat lists nested project files independently of style extraction and rechecks every read', async (t) => {
  const { root, add, listProjectFiles, readProjectFiles } = await fixture(t)
  add('README.md', 'Project overview')
  add('LICENSE', 'License text')
  add('src/app.ts', 'const button = "Save"')
  add('src/__tests__/app.test.ts', 'assert.ok(button)')
  add('docs/metrics.csv', 'item,count\nbutton,3\nsecret,denied')
  add('docs/guide.pdf', 'invalid')
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=',
    'base64',
  )
  const logo = add('art/logo.png', png)
  add('art/background.mp4', 'not text')
  add('art/secret.png', png)
  add('.config/debug.txt', 'hidden')
  add('env/values.ts', 'secret')
  add('build/bundle.js', 'compiled')
  add('sorolla.json', 'snapshot')
  add('node_modules/pkg/app.ts', 'dependency')
  const outside = add('../external.png', png)
  symlinkSync(outside, join(root, 'art', 'link.png'))
  assert.deepEqual((await listProjectFiles(root)).sort(), [
    'LICENSE',
    'README.md',
    'art/background.mp4',
    'art/logo.png',
    'docs/guide.pdf',
    'docs/metrics.csv',
    'src/__tests__/app.test.ts',
    'src/app.ts',
  ])
  const [data, picture, testFile] = await readProjectFiles(root, [
    'docs/metrics.csv',
    'art/logo.png',
    'src/__tests__/app.test.ts',
    'art/background.mp4',
  ])
  assert.equal(data.text, 'item,count\nbutton,3\n[redacted]')
  assert.deepEqual(picture.image, png)
  assert.equal(testFile.text, 'assert.ok(button)')
  rmSync(logo)
  symlinkSync(outside, logo)
  assert.deepEqual(
    await readProjectFiles(root, [
      '../external.png',
      'art/logo.png',
      'art/link.png',
      'art/secret.png',
      'env/values.ts',
      'sorolla.json',
    ]),
    [],
  )
})

test('Linked design system references are relative, scoped, read-only and bounded', async (t) => {
  const { root, add, extractDesignSystem, readProjectFiles } = await fixture(t)
  const other = add('../external.md', 'outside the project')
  const guide = add('docs/guide.md', 'Use green for links.\nAPI_KEY=never-share')
  add('src/button.tsx', '<button>Confirm</button>')
  add('theme.css', 'button { color: #155690 }')
  add('sorolla.json', 'local snapshot')
  add('config.local.json', 'private')
  add('README.md', 'a'.repeat(60_000))
  add('invalid.txt', '\u0000binary')
  add('node_modules/lib/styles.css', 'dependency')
  add('secrets.json', 'private')
  add('.config/guide.md', 'hidden')
  symlinkSync(other, join(root, 'symlink.txt'))
  linkSync(other, join(root, 'hardlink.txt'))
  const sample = await extractDesignSystem(root)
  assert.equal(sample.projectFiles, undefined)
  const { projectFiles, ...styles } = await extractDesignSystem(root, true)
  assert.deepEqual(styles, sample)
  assert.ok(projectFiles.includes('docs/guide.md') && projectFiles.includes('src/button.tsx'))
  assert.doesNotMatch(
    JSON.stringify(projectFiles),
    /sorolla\.json|local\.json|node_modules|secret|\.config|symlink/,
  )
  const files = await readProjectFiles(root, ['docs/guide.md', 'src/button.tsx', 'README.md'])
  assert.match(files[0].text, /Use green for links/)
  assert.match(files[1].text, /Confirm/)
  assert.ok(files[2].truncated && files[2].text.length <= 32_000)
  const [next] = await readProjectFiles(root, ['README.md'], [files[2].text.length])
  assert.equal(next.text.length, 32_000)
  const [last] = await readProjectFiles(root, ['README.md'], [files[2].text.length + next.text.length])
  assert.equal(last.truncated, false)
  assert.equal(files[2].text + next.text + last.text, 'a'.repeat(60_000))
  await assert.rejects(readProjectFiles(root, ['README.md'], [-1]), /Invalid/)
  assert.doesNotMatch(JSON.stringify(files), /never-share/)
  assert.match(readFileSync(guide, 'utf8'), /never-share/)
  rmSync(guide)
  symlinkSync(other, guide)
  assert.deepEqual(
    await readProjectFiles(root, [
      other,
      '../external.md',
      'docs/guide.md',
      'hardlink.txt',
      'secrets.json',
      'invalid.txt',
      '.config/guide.md',
      'sorolla.json',
    ]),
    [],
  )
  await assert.rejects(readProjectFiles(root, Array(9).fill('README.md')), /Invalid/)
})

test('reads CSS variables, equivalent color forms, HSL channels and rem spacing', async (t) => {
  const { root, add, extractDesignSystem } = await fixture(t)
  add(
    'src/app.css',
    `
   /* .junk { color: #ff00ff; } */
   :root {
     --color-primary: #36F;
     --accent: 120 100% 50%;
     --radius-card: .75rem;
     --space-xs: 4px;
     --font-display: "Avenir Next", sans-serif;
   }
   #abc { color: var(--color-primary); padding: 8px 1.5rem; border-radius: 12px; }
   article { color: rgb(51 102 255); background: rgba(100%,0%,0%,1); }
   button { font-family: Inter, Arial; background-color: var(--color-primary); color: hsl(240, 100%, 50%) }
 `,
  )
  const r = await extractDesignSystem(root)
  assert.equal(r.files, 1)
  assert.deepEqual(r.colors[0], { name: 'Primary', value: '#3366ff', count: 4 })
  assert.deepEqual(
    new Set(r.colors.map((c) => c.value)),
    new Set(['#3366ff', '#0000ff', '#00ff00', '#ff0000']),
  )
  assert.deepEqual(r.fonts, ['Avenir Next', 'Inter'])
  assert.deepEqual(r.radii, [12])
  assert.deepEqual(r.spacing, [4, 8, 24])
})

test('loads Tailwind, SwiftUI, theme tokens and React inline declarations without executing code', async (t) => {
  const { root, add, extractDesignSystem } = await fixture(t)
  const path = add(
    'tailwind.config.ts',
    `throw new Error('never execute')
 module.exports = {theme:{extend:{
 colors:{sky:'#2984ca',snow:'#fff'},
 fontFamily:{sans:['Geist Sans', 'system-ui'], mono:['Geist Mono']},
 spacing:{sm:'0.5rem',xl:'2rem'},
 borderRadius:{md:'12px'}
 }}}
 `,
  )
  add(
    'design/tokens.json',
    JSON.stringify({ brand: '#abcdef', fontFamily: 'Manrope', borderRadius: '18px' }),
  )
  add(
    'Button.tsx',
    `const style = { color:'#2984ca',fontFamily:'Arial',paddingHorizontal:6,borderRadius:12 }`,
  )
  add(
    'Home.swift',
    `Text("Hello").font(.custom("Helvetica Neue", size: 20)).padding(.horizontal, 22)
   .background(Color(red: 0.2, green: 0.4, blue: 1.0))
   .clipShape(RoundedRectangle(cornerRadius: 16))
   let primary = Color(hex: 0x174C85)
 `,
  )
  const result = await extractDesignSystem(root)
  assert.equal(result.files, 4)
  assert.deepEqual(
    new Set(result.colors.map((c) => c.value)),
    new Set(['#2984ca', '#ffffff', '#abcdef', '#3366ff', '#174c85']),
  )
  assert.equal(result.colors[0].count, 2)
  assert.deepEqual(
    new Set(result.fonts),
    new Set(['Geist Sans', 'Geist Mono', 'Manrope', 'Arial', 'Helvetica Neue']),
  )
  assert.deepEqual(new Set(result.spacing), new Set([8, 32, 6, 22]))
  assert.deepEqual(new Set(result.radii), new Set([12, 18, 16]))
  assert.match(readFileSync(path, 'utf8'), /^throw new Error/)
})

test('excludes symlinks, hard links, hidden directories, generated files, secrets and binary blobs', async (t) => {
  const { root, add, extractDesignSystem } = await fixture(t)
  const outside = add('../elsewhere/brand.css', 'body{color:#abc123}')
  symlinkSync(outside, join(root, 'external.css'))
  symlinkSync(dirname(outside), join(root, 'external'))
  symlinkSync(root, join(root, 'loop'))
  linkSync(outside, join(root, 'copy.css'))
  for (const excluded of [
    '.git/objects/palette.css',
    '.hidden.css',
    'dist/theme.css',
    'vendor/theme.css',
    'node_modules/thirdparty/styles.scss',
    'build/main.css',
    'main.min.css',
    'secrets.ts',
    'tokens.private.js',
    'credentials/theme.css',
    'api-keys.ts',
    'debug.log',
    'preferences.json',
  ])
    add(excluded, 'body{color:#123abc}')
  add('tooLarge.css', 'body{color:#123abc}' + ' '.repeat(400 * 1024))
  add('bad.css', '\0body{color:#123abc}')
  add('valid.css', 'p{color:#123456}')
  assert.deepEqual(await extractDesignSystem(root), {
    files: 1,
    colors: [{ value: '#123456', name: 'Color', count: 1 }],
    fonts: [],
    radii: [],
    spacing: [],
  })
  await assert.rejects(extractDesignSystem(join(root, 'external')), /symbolic link/i)
  await assert.rejects(extractDesignSystem('relative'), /folder/i)
})

test('Tailwind v4 themes convert OKLCH to sRGB and retain system font choices', async (t) => {
  const { root, add, extractDesignSystem } = await fixture(t)
  add(
    'app.css',
    '@theme { --color-primary: oklch(0.62796 0.25768 29.234); --color-ink: oklch(0 0 0); --font-sans: -apple-system, system-ui; --spacing: 0.25rem }',
  )
  const r = await extractDesignSystem(root)
  assert.deepEqual(
    r.colors.map((c) => c.value),
    ['#ff0000', '#000000'],
  )
  assert.deepEqual(r.fonts, ['system-ui'])
  assert.deepEqual(r.spacing, [4])
})

test('font shorthand works and source expressions and faint shadow colors stay out of the palette', async (t) => {
  const { root, add, extractDesignSystem } = await fixture(t)
  add('theme.ts', 'const style={fontFamily: s.font, color: "#0002"};')
  add('app.css', 'body{font: 500 1.1rem/1.3 "Avenir Next",Arial; box-shadow:0 4px 12px rgba(0,0,0,.1)}')
  const r = await extractDesignSystem(root)
  assert.deepEqual(r.fonts, ['Avenir Next'])
  assert.deepEqual(r.colors, [])
})

test('infers UI patterns from ordinary components without forwarding copy or private class names', async (t) => {
  const { root, add, extractDesignSystem } = await fixture(t)
  add(
    'Home.tsx',
    `<PaymentCard className="customer-aurora p-4 shadow-sm rounded-lg">
    <Button className="px-4 bg-indigo-600 text-white hover:bg-indigo-700">Confidential copy</Button>
    <button class="px-4 font-medium bg-indigo-600">Confirm</button></PaymentCard>`,
  )
  add('screen.css', '.badge{font-size:12px;padding:4px 8px}.alert{color:#acf;background:url(aurora.png)}')
  const { patterns } = await extractDesignSystem(root)
  assert.deepEqual(patterns[0], {
    role: 'button',
    count: 2,
    styles: ['px-4', 'bg-indigo-600', 'text-white', 'hover:bg-indigo-700', 'font-medium'],
  })
  assert.deepEqual(patterns.find((p) => p.role === 'card').styles, ['p-4', 'shadow-sm', 'rounded-lg'])
  assert.deepEqual(patterns.find((p) => p.role === 'badge').styles, ['font-size:12px', 'padding:4px 8px'])
  assert.deepEqual(patterns.find((p) => p.role === 'alert').styles, ['color:#aaccff'])
  assert.doesNotMatch(JSON.stringify(patterns), /aurora|customer|Confidential|Payment|Confirm|Home|url/i)
})
