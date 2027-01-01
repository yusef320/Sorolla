import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import JSZip from 'jszip'
import { archive, firstReply, icon, readme } from './fixtures/ember-system.mjs'

const output = await build({
  stdin: {
    contents: `
      export * from './src/system-assistant.ts'
      export * from './src/system-progress.ts'
      export * from './src/system-proposals.ts'
      export * from './src/system-pack.ts'
      export * from './src/system-files.ts'
      export * from './src/system-tokens.ts'
      export { kitContext, validateKit, sameKit } from './src/system-kit.ts'`,
    resolveDir: process.cwd(),
  },
  write: false,
  loader: { '.jpg': 'empty' },
  bundle: true,
  format: 'esm',
  platform: 'node',
})
const S = await import(
  'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64')
)

test('Style previews accept complete values inside unfinished JSON and exclude markup and unrelated data', () => {
  const raw = JSON.stringify({
    name: 'Linen',
    tokens: firstReply.tokens,
    files: { 'components/Button/preview.html': '<p title="}">private</p>' },
  })
  for (const cut of [raw.indexOf('private'), raw.length - 1, raw.length]) {
    const sample = S.systemProgress('```json\n' + raw.slice(0, cut))
    assert.ok(sample.colors.includes('#FBF6EF'))
    assert.deepEqual(sample.parts, ['Button'])
    assert.equal(sample.files, cut > raw.indexOf('private') ? 1 : 0)
    assert.doesNotMatch(JSON.stringify(sample), /private|<p|preview\.html/)
  }
  const safe = S.systemProgress(
    JSON.stringify({
      preview: {
        update: '<script>unsafe',
        colors: ['url(http://example.com)', 'red', '#F0A'],
        fonts: ['a;bad'],
        components: ['<img>'],
      },
    }),
  )
  assert.deepEqual(safe.colors, ['#F0A'])
  assert.deepEqual(safe.fonts, [])
  assert.deepEqual(safe.parts, [])
  assert.ok(!safe.update)
  assert.equal(S.systemProgress('{"tokens":]'), undefined)
  assert.equal(S.systemProgress('{"tokens":' + '['.repeat(35)), undefined)
  assert.equal(S.systemProgress('{"tokens":' + 'a'.repeat(100_000)), undefined)
})

const zip = async (files) => {
  const out = new JSZip()
  for (const [path, value] of Object.entries(files)) out.file(path, value, { createFolders: false })
  return new File([await out.generateAsync({ type: 'uint8array' })], 'Ember.zip')
}
const say = (reply) => S.readSystemReply(JSON.stringify(reply))
const make = () => S.applyReply({}, 'Untitled system', say(firstReply), { base: {} })
const apply = (files, reply, options = {}) =>
  S.applyReply(files, 'Ember', say(reply), { base: files, ...options })
const refused = (files, reply, message, options) => {
  const before = JSON.stringify(files)
  assert.throws(() => apply(files, reply, options), message)
  assert.equal(JSON.stringify(files), before)
}
const tokens = (files) => JSON.parse(files['tokens.json'])
const token = (files, family, name) => tokens(files)[family].tokens.find((t) => t.name === name)

test('a Claude design system survives import and export byte for byte', async () => {
  const brand = await S.importSystemFile(await zip(archive))
  assert.equal(brand.name, 'Ember')
  assert.deepEqual(
    [
      brand.background,
      brand.foreground,
      brand.accent,
      brand.font,
      brand.heading,
      brand.radius,
      brand.spacing,
    ],
    ['#FBF6EF', '#2B1D16', '#B8400E', 'Avenir Next', 'Georgia', 12, 8],
  )
  assert.deepEqual(S.compiledTokens(brand.kit.files).problems, [])
  const out = await JSZip.loadAsync(S.exportSystemZip(brand), { checkCRC32: true })
  assert.deepEqual(Object.keys(out.files).sort(), Object.keys(archive).sort())
  for (const [path, value] of Object.entries(archive))
    assert.deepEqual(await out.file(path).async('nodebuffer'), Buffer.from(value), path)
  // The same table comes back through storage and a second import.
  const again = await S.importSystemFile(
    new File([S.exportSystemZip(JSON.parse(JSON.stringify(brand)))], 'x.zip'),
  )
  assert.ok(S.sameKit(again.kit, brand.kit))
})

test('an edit touches only its own files and keeps unknown keys', async () => {
  const { kit } = await S.importSystemFile(await zip(archive))
  const { files } = apply(kit.files, {
    answer: 'Rounder.',
    tokens: {
      radius: { tokens: [{ name: 'radius-md', value: '22px' }] },
      color: { tokens: [{ name: 'ember', value: '#A03508' }] },
    },
  })
  const touched = Object.keys(files).filter((path) => files[path] !== kit.files[path])
  assert.deepEqual(touched.sort(), ['tokens.css', 'tokens.json'])
  assert.deepEqual(token(files, 'color', 'ember'), {
    name: 'ember',
    value: { light: '#A03508', dark: '#FF9A62' },
    usage: 'Primary actions. One per view.',
    'x-origin': 'pantone',
  })
  assert.equal(token(files, 'radius', 'radius-md').usage, 'Buttons and cards.')
  assert.equal(tokens(files).motion.note, 'Kept short.')
  assert.match(files['tokens.css'], /^\/\* Ember tokens, generated from tokens\.json \*\//)
  assert.match(files['tokens.css'], /--radius-md: 22px/)
  const renamed = S.readIndex(S.rename(files, 'Cinder'))
  assert.equal(renamed.title, 'Cinder')
  assert.deepEqual(renamed.futureKey, { keep: ['me', 1, null] })
})

test('older systems open unchanged and gain files only when they are edited', async () => {
  const old = {
    name: 'Tide',
    background: '#FFFAF3',
    foreground: '#151927',
    accent: '#195BD0',
    heading: 'Georgia',
    font: 'Helvetica Neue',
    radius: 9,
    spacing: 10,
    follow: false,
    kit: {
      items: [
        {
          kind: 'component',
          name: 'Book seat',
          path: 'components/seat.html',
          content: '<button>Book</button>',
        },
        { kind: 'component', name: 'Row', path: 'components/Row.tsx', content: 'export const Row = 1' },
        { kind: 'icon', name: 'Play', path: 'icons/Play.svg', content: icon('<path d="M5 3l15 9z"/>') },
        { kind: 'doc', name: 'Voice', path: 'docs/Voice.md', content: '# Voice\nShort.' },
        { kind: 'token', name: 'theme', path: 'theme.css', content: ':root{--ink:#111}' },
      ],
    },
  }
  const copy = structuredClone(old)
  // Icons need a browser to validate. system-pack covers those.
  const plain = { items: old.kit.items.filter((item) => item.kind !== 'icon') }
  assert.deepEqual(S.validateKit(plain), plain)
  assert.ok(S.kitContext(old.kit, 'book seat').length <= 6000)
  const files = S.filesOf(old)
  assert.deepEqual(old, copy)
  assert.deepEqual(S.compiledTokens(files).problems, [])
  const { kit, ...values } = S.brandFrom(files, 'Tide', false)
  const { kit: _, ...before } = old
  assert.deepEqual(values, before)
  assert.match(files['components/BookSeat/preview.html'], /<button>Book<\/button>$/)
  for (const path of [
    'assets/Icons/Play.svg',
    'docs/Voice.md',
    'components/src/Row.tsx',
    'imported/tokens/theme.css',
  ])
    assert.ok(files[path], path)
  const back = await S.importSystemFile(new File([S.exportSystemZip({ ...old, kit: plain })], 'Tide.zip'))
  assert.deepEqual({ ...back, kit: undefined }, { ...old, follow: true, kit: undefined })
})

test('a first reply creates a complete, valid system', () => {
  const { files, name } = make()
  assert.equal(name, 'Ember')
  assert.deepEqual(S.compiledTokens(files).problems, [])
  const index = S.readIndex(files)
  assert.deepEqual([index.v, index.layout, index.title, index.libraries], [3, 'files', 'Ember', []])
  assert.ok(index.createdOnFiles.at)
  assert.equal(files['README.md'], readme)
  assert.deepEqual(
    S.components(files).map((c) => [c.name, c.group, c.height]),
    [
      ['Button', 'Actions', 92],
      ['Field', 'Forms', 140],
      ['ProductCard', 'Shop', 236],
    ],
  )
  const changed = S.changes({}, files)
  assert.ok(changed.some((c) => c.id === 'component:Button' && c.status === 'added'))
  assert.ok(!changed.some((c) => c.id.startsWith('theme:')))
})

test('follow-ups create, change and delete any part', () => {
  const { files } = make()
  const next = apply(files, {
    answer: 'Done.',
    tokens: {
      color: {
        themes: [{ id: 'dark', name: 'Dark' }],
        tokens: [
          { name: 'surface', value: { dark: '#1D1613' } },
          { name: 'ink', value: { dark: '#F6EBDF' } },
        ],
      },
      type: { groups: [{ name: 'Text', styles: [{ name: 'body', fontSize: '17px' }] }] },
    },
    files: {
      'project/components/pricing-card/index.html': '<div class="em-card">Pro</div>',
      'assets/Icons/cup.svg': icon('<circle cx="12" cy="12" r="8"/>'),
    },
    edits: [{ path: 'README.md', old: '## Voice', new: '## Tone' }],
    remove: ['components/Field', 'token:leaf'],
  }).files
  assert.deepEqual(token(next, 'color', 'surface').value, { light: '#FBF6EF', dark: '#1D1613' })
  assert.equal(token(next, 'color', 'surface').usage, 'Page background.')
  const body = tokens(next).type.groups[1].styles.find((s) => s.name === 'body')
  assert.deepEqual([body.fontSize, body.lineHeight], ['17px', '24px'])
  assert.match(
    next['components/PricingCard/preview.html'],
    /^<!-- @dsCard group="Components" height=120 -->\n/,
  )
  assert.deepEqual(S.readIndex(next).groups, ['Icons'])
  assert.match(next['README.md'], /## Tone/)
  assert.equal(next['components/Field/preview.html'], undefined)
  assert.equal(token(next, 'color', 'leaf'), undefined)
  const list = Object.fromEntries(S.changes(files, next).map((c) => [c.id, c.status]))
  assert.equal(list['theme:dark'], 'added')
  assert.equal(list['component:Field'], 'removed')
  assert.equal(list['style:body'], 'changed')
  assert.equal(list['asset:assets/Icons/cup.svg'], 'added')
  assert.match(S.compiledTokens(next).css, /\[data-theme="dark"\] \{[^}]*--surface: #1D1613/)
})

test('a reply with one bad part changes nothing', () => {
  const { files } = make()
  const color = (value, name = 'ink') => ({
    answer: 'x',
    files: { 'README.md': 'New' },
    tokens: { color: { tokens: [{ name, value }] } },
  })
  refused(files, color('red'), /ink has an unsupported color/)
  refused(files, color('var(--x)'), /unsupported color/)
  refused(files, color('{missing}'), /does not exist/)
  refused(files, color('{link}', 'ember'), /does not exist/)
  refused(files, color('#111111', 'bad name'), /letters, numbers/)
  refused(files, color('#111111', 'radius-md'), /used twice/)
  refused(files, color({ night: '#111111' }), /not a theme/)
  refused(files, { answer: 'x', remove: ['token:ember'] }, /does not exist/)
  refused(files, { answer: 'x', remove: ['theme:light'] }, /at least one/)
  refused(files, { answer: 'x', remove: ['README.md'] }, /every system needs/)
  refused(files, { answer: 'x', remove: ['components/Nope'] }, /not in this system/)
  refused(files, { answer: 'x', edits: [{ path: 'README.md', old: 'zzz', new: 'a' }] }, /did not match/)
  refused(
    files,
    { answer: 'x', tokens: { spacing: { tokens: [{ name: 'space-2', value: 'calc(1px)' }] } } },
    /unsupported value/,
  )
  const page = 'components/Button/preview.html'
  for (const html of [
    '<script>alert(1)</script>',
    '<p onclick="x()">Hi</p>',
    '<iframe src="about:blank"></iframe>',
    '<img src="https://example.invalid/a.png">',
    '<style>@import "//example.invalid/a.css";</style>',
    '<a href="javascript:x()">Hi</a>',
  ])
    refused(files, { answer: 'x', files: { [page]: html } }, /script|support|web/)
  for (const svg of [
    '<svg viewBox="0 0 1 1"><script>1</script><path d="M0 0"/></svg>',
    '<svg viewBox="0 0 1 1" onload="x()"><path d="M0 0"/></svg>',
    '<svg viewBox="0 0 1 1"><foreignObject/></svg>',
    '<svg viewBox="0 0 1 1"><use href="https://example.invalid/a"/><path d="M0 0"/></svg>',
    '<svg viewBox="0 0 1 1"></svg>',
    'cup',
  ])
    refused(files, { answer: 'x', files: { 'assets/Icons/a.svg': svg } }, /svg/i)
  for (const path of [
    'tokens.json',
    'design-system.json',
    'components/bundle.js',
    'tokens.css',
    'api/tokens.md',
    '../README.md',
    'components/Button/x.js',
  ])
    refused(files, { answer: 'x', files: { [path]: 'text' } }, /tried to write|unsupported file path/)
  refused(files, { answer: 'x', files: { 'components/bundle.css': '.a{color:red' } }, /unclosed/)
})

test('late replies never overwrite newer edits or files the model did not see', () => {
  const { files: base } = make()
  const now = apply(base, {
    answer: 'x',
    files: { 'README.md': 'Mine' },
    tokens: { color: { tokens: [{ name: 'ink', value: '#000000' }] } },
  }).files
  refused(now, { answer: 'x', files: { 'README.md': 'Theirs' } }, /changed while/, { base })
  refused(
    now,
    { answer: 'x', tokens: { color: { tokens: [{ name: 'ink', value: '#222222' }] } } },
    /changed while/,
    { base },
  )
  const other = apply(
    now,
    { answer: 'x', tokens: { color: { tokens: [{ name: 'line', value: '#CCCCCC' }] } } },
    { base },
  ).files
  assert.equal(token(other, 'color', 'ink').value, '#000000')
  assert.equal(token(other, 'color', 'line').value, '#CCCCCC')
  refused(base, { answer: 'x', files: { 'README.md': 'New' } }, /too large to include/, { sent: new Set() })
})

test('attached logos are placed as they are', () => {
  const { files } = make()
  const uploads = { 'file-1': { name: 'logo.png', path: 'logo.png', value: 'data:image/png;base64,AAAA' } }
  const next = apply(
    files,
    { answer: 'x', place: { 'assets/Logos/mark.svg': 'file-1' } },
    { uploads },
  ).files
  assert.equal(next['assets/Logos/mark.png'], uploads['file-1'].value)
  refused(files, { answer: 'x', place: { 'assets/Logos/a.png': 'file-9' } }, /not sent/, { uploads })
  refused(files, { answer: 'x', place: { 'fonts/a.png': 'file-1' } }, /assets folder/, { uploads })
})

test('an imported scripted preview keeps its script and can never gain one', async () => {
  const { kit } = await S.importSystemFile(await zip(archive))
  const path = 'components/Badge/preview.html'
  const edit = (old, next) => ({ answer: 'x', edits: [{ path, old, new: next }] })
  assert.match(apply(kit.files, edit('height=88', 'height=120')).files[path], /height=120/)
  refused(kit.files, edit("null, 'Badge'", "null, 'X'"), /script/)
  const plain = apply(kit.files, { answer: 'x', files: { [path]: '<span>New</span>' } }).files[path]
  assert.doesNotMatch(plain, /script/)
})

test('ordinary model formatting is accepted and broken replies are explained', () => {
  const wrapped = S.readSystemReply(
    'Here you go:\n```json\n{"answer":"Two\nlines","files":[{"path":"README.md","content":"Hi"}],"remove":"token:x",}\n```',
  )
  assert.deepEqual(wrapped, { answer: 'Two\nlines', files: { 'README.md': 'Hi' }, remove: ['token:x'] })
  assert.deepEqual(S.readSystemReply('Which audience is it for?'), { answer: 'Which audience is it for?' })
  assert.equal(S.hasChanges(S.readSystemReply('{"answer":"No."}')), false)
  assert.throws(() => S.readSystemReply('{"answer":"x","files":{"a":"b'), /cut off/)
  assert.throws(() => S.readSystemReply('{"answer":"x","files":{"a":1}}'), /could not be read/)
  assert.throws(() => S.readSystemReply('{}'), /could not be read/)
})

test('System chat titles are optional metadata independent of edits and asset naming', () => {
  const req = { name: 'Ember', files: {}, conversation: [{ role: 'user', text: '¿Qué colores combinan?' }] }
  assert.match(S.systemPrompt(req).prompt, /top-level "title".*user’s language/)
  assert.doesNotMatch(S.systemPrompt({ ...req, nameChat: false }).prompt, /top-level "title"/)
  const answer = 'Azul y pizarra.'
  const title = 'Paleta de colores'
  const reply = say({ answer, title })
  assert.deepEqual(reply, { answer, title })
  assert.equal(S.hasChanges(reply), false)
  assert.equal(S.hasChanges(say({ answer, title, name: 'Dawn' })), true)
  assert.equal(say({ answer, title, name: 'Dawn' }).name, 'Dawn')
  assert.deepEqual(say({ answer, title: { name: 'Junk' } }), { answer })
  assert.throws(() => say({ title }), /could not be read/)
})

test('Linked files are read-only and a named reference is prioritized even for a large folder', () => {
  const projectFiles = Array.from({ length: 3000 }, (_, i) => 'ui/components/button-' + i + '.tsx')
  projectFiles.push('docs/identity.md')
  const request = {
    name: 'Ember',
    files: {},
    fresh: true,
    projectFiles,
    conversation: [{ role: 'user', text: 'Use identity.md for the type scale' }],
  }
  const { prompt, available, sent } = S.systemPrompt(request)
  assert.equal(available[0], 'docs/identity.md')
  assert.ok(available.length < projectFiles.length)
  assert.ok(JSON.stringify(available).length <= 24001)
  assert.doesNotMatch(prompt, /button-2999/)
  assert.equal(sent.size, 0)
  const paths = ['../outside', '/absolute', 'ui/components/button-2999.tsx', ...available.slice(0, 10)]
  assert.deepEqual(
    S.projectReadRequest(JSON.stringify({ readProject: paths }), available),
    available.slice(0, 8),
  )
  assert.equal(
    S.projectReadRequest('{"answer":"ok","readProject":["docs/identity.md"]}', available),
    undefined,
  )
  const projectExcerpts = [{ path: 'docs/identity.md', text: 'Use 16px for body text.', truncated: false }]
  const reply = S.systemPrompt({ ...request, projectExcerpts })
  assert.match(reply.prompt, /Use 16px/)
  assert.equal(reply.available.length, 0)
  assert.equal(reply.sent.size, 0)
})

test('the prompt carries the current system within its budget and nothing else', () => {
  const { files } = make()
  const big = {
    ...files,
    'docs/huge.md': 'a'.repeat(200_000),
    'components/Chart/preview.html': 'b'.repeat(60_000),
    'fonts/a.woff2': 'data:font/woff2;base64,AAAA',
  }
  const conversation = Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user',
    text: 'Turn ' + i,
  }))
  const { prompt, sent } = S.systemPrompt({ name: 'Ember', files: big, conversation })
  assert.ok(prompt.length < 200_000)
  const payload = JSON.parse(prompt.split('\n').at(-1))
  assert.equal(payload.purpose, 'design-system')
  assert.equal(payload.conversation.length, 13)
  assert.equal(payload.system.files['README.md'], readme)
  assert.ok(sent.has('components/Button/preview.html') && !sent.has('docs/huge.md'))
  assert.deepEqual(payload.system.notIncluded.sort(), ['components/Chart/preview.html', 'docs/huge.md'])
  assert.doesNotMatch(prompt, /woff2;base64/)
  const asked = S.systemPrompt({
    name: 'Ember',
    files: big,
    conversation: [{ role: 'user', text: 'Fix the chart' }],
  })
  assert.ok(asked.sent.has('components/Chart/preview.html'))
  const first = S.systemPrompt({
    name: '',
    files: {},
    fresh: true,
    conversation: [{ role: 'user', text: 'A bakery' }],
  })
  assert.match(first.prompt, /new and empty/)
  assert.equal(JSON.parse(first.prompt.split('\n').at(-1)).system, undefined)
})

test('designs receive tokens, matching components and guidance within budget', async () => {
  const { kit } = await S.importSystemFile(await zip(archive))
  const read = (query) => JSON.parse(S.kitContext(kit, query).split('\n').at(-1))
  const context = read('A page with a button and a cup icon')
  assert.ok(context.colors.includes('--ember: #B8400E | #FF9A62 — Primary actions. One per view.'))
  assert.deepEqual(context.themes, ['light', 'dark'])
  assert.equal(context.componentExamples[0].name, 'Button')
  assert.match(context.componentExamples[0].html, /em-btn/)
  assert.match(context.componentExamples[0].css, /\.em-btn \{/)
  assert.doesNotMatch(context.componentExamples[0].css, /em-card/)
  assert.match(context.guidelines, /one primary action/)
  assert.equal(Object.keys(context.svg)[0], 'cup.svg')
  assert.equal(read('A quiet page').svg, undefined)
  const large = { ...kit.files, 'README.md': 'Rule. '.repeat(30_000) }
  for (let i = 0; i < 300; i++) large['components/Part' + i + '/README.md'] = 'Long guidance. '.repeat(400)
  assert.ok(S.kitContext({ items: [], files: large }, 'button').length <= 24_000)
})

test('unsafe or oversized file tables are rejected', () => {
  const check = (files) => () => S.validateKit({ items: [], files })
  assert.throws(check({ '../a.md': '' }), /unsupported file path/)
  assert.throws(check({ 'a.md': '', 'A.md': '' }), /share the path/)
  assert.throws(check({ 'a.png': 'https://example.invalid' }), /could not be read/)
  assert.throws(check({ 'a.md': 'x'.repeat(15 * 1024 * 1024) }), /under 14 MB/)
})
