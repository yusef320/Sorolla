// A small system in the Claude Design System file layout, written for these
// checks. It has the parts an export can hold, including keys and scripts
// that Sorolla does not read and has to carry through unchanged.
const css = `body { margin: 0; background: var(--surface); color: var(--ink); font-family: var(--font-sans); }
.em-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 var(--space-4); border: 1px solid transparent; border-radius: var(--radius-md); font: 600 15px/20px var(--font-sans); background: var(--ember); color: var(--on-ember); }
.em-btn:hover { filter: brightness(0.94); }
.em-btn:focus-visible { outline: none; box-shadow: var(--focus-ring); }
.em-btn[disabled] { opacity: 0.45; }
.em-btn--quiet { background: transparent; color: var(--ink); border-color: var(--line); }
.em-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); padding: var(--space-6); }
.em-field { display: grid; gap: var(--space-2); max-width: 340px; padding: var(--space-6); font: 500 14px/20px var(--font-sans); }
.em-field input { height: 44px; box-sizing: border-box; padding: 0 var(--space-3); border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--surface-raised); color: var(--ink); font: 400 16px/24px var(--font-sans); }
.em-field small { color: var(--ink-muted); font: 400 13px/18px var(--font-sans); }
.em-card { display: grid; gap: var(--space-3); max-width: 360px; margin: var(--space-6); padding: var(--space-6); border: 1px solid var(--line); border-radius: var(--radius-md); background: var(--surface-raised); }
.em-card h2 { margin: 0; font: 600 22px/28px var(--font-display); }
.em-card p { margin: 0; color: var(--ink-muted); font: 400 15px/22px var(--font-sans); }
`
const page = (marker, body) =>
  `<!-- @dsCard ${marker} -->\n<!doctype html>\n<html data-theme="light">\n<head><meta charset="utf-8"></head>\n<body>${body}</body>\n</html>\n`

export const tokens = {
  name: 'Ember',
  version: 1,
  color: {
    themes: [
      { id: 'light', name: 'Light' },
      { id: 'dark', name: 'Dark' },
    ],
    note: 'Warm neutrals with one orange.',
    tokens: [
      { name: 'surface', value: { light: '#FBF6EF', dark: '#1D1613' }, usage: 'Page background.' },
      { name: 'surface-raised', value: { light: '#FFFFFF', dark: '#2A201B' }, usage: 'Cards and fields.' },
      {
        name: 'ink',
        value: { light: '#2B1D16', dark: '#F6EBDF' },
        usage: 'Body text on surface and surface-raised.',
      },
      {
        name: 'ink-muted',
        value: { light: '#705A4E', dark: '#C2AB9B' },
        usage: 'Secondary text on surface and surface-raised.',
      },
      { name: 'line', value: { light: '#E4D6C7', dark: '#48382F' }, usage: 'Hairlines and field borders.' },
      {
        name: 'ember',
        value: { light: '#B8400E', dark: '#FF9A62' },
        usage: 'Primary actions. One per view.',
        'x-origin': 'pantone',
      },
      { name: 'on-ember', value: { light: '#FFFFFF', dark: '#2B1D16' }, usage: 'Text on ember.' },
      { name: 'leaf', value: { light: '#2F5D45', dark: '#9CCBAF' }, usage: 'Success text on surface.' },
      { name: 'link', value: '{ember}', usage: 'Links in body text on surface.' },
    ],
  },
  type: {
    fonts: [],
    families: { display: 'Georgia, serif', sans: '"Avenir Next", "Helvetica Neue", sans-serif' },
    groups: [
      {
        name: 'Display',
        family: 'display',
        styles: [
          {
            name: 'hero',
            fontSize: '56px',
            lineHeight: '60px',
            fontWeight: 600,
            letterSpacing: '-0.03em',
            usage: 'Opening headline. One per page.',
          },
          {
            name: 'title',
            fontSize: '32px',
            lineHeight: '38px',
            fontWeight: 600,
            letterSpacing: '-0.02em',
            usage: 'Section headings.',
          },
        ],
      },
      {
        name: 'Text',
        family: 'sans',
        styles: [
          { name: 'lead', fontSize: '20px', lineHeight: '30px', fontWeight: 400, usage: 'Introductions.' },
          {
            name: 'body',
            fontSize: '16px',
            lineHeight: '24px',
            fontWeight: 400,
            usage: 'Paragraphs and forms.',
          },
          {
            name: 'caption',
            fontSize: '13px',
            lineHeight: '18px',
            fontWeight: 500,
            usage: 'Prices, hints and labels.',
          },
        ],
      },
    ],
  },
  spacing: {
    tokens: [
      { name: 'space-2', value: '8px', usage: 'Between a label and its field.' },
      { name: 'space-3', value: '12px', usage: 'Between related controls.' },
      { name: 'space-4', value: '16px', usage: 'Inside buttons.' },
      { name: 'space-6', value: '24px', usage: 'Inside cards.' },
    ],
  },
  radius: {
    tokens: [
      { name: 'radius-sm', value: '6px', usage: 'Fields.' },
      { name: 'radius-md', value: '12px', usage: 'Buttons and cards.' },
    ],
  },
  shadow: {
    tokens: [
      {
        name: 'focus-ring',
        value: { light: '0 0 0 3px #B8400E66', dark: '0 0 0 3px #FF9A6280' },
        usage: 'Keyboard focus.',
      },
    ],
  },
  motion: {
    note: 'Kept short.',
    tokens: [{ name: 'duration-fast', value: '120ms', usage: 'Hover changes.' }],
  },
}
export const cover = `<!-- @dsCard height=288 -->
<!doctype html>
<html data-theme="light"><head><meta charset="utf-8"><style>
body{margin:0;width:960px;height:288px;position:relative;background:var(--surface);color:var(--ink);overflow:hidden}
b{position:absolute;left:36px;bottom:60px;font:600 88px/88px var(--font-display);letter-spacing:-.04em}
p{position:absolute;left:40px;bottom:32px;margin:0;font:500 14px/18px var(--font-sans);color:var(--ink-muted)}
svg{position:absolute;right:0;top:0}
.a{fill:var(--ember)}.b{fill:var(--ink)}.c{fill:var(--leaf)}.d{fill:var(--line)}
</style></head><body><b>Ember</b><p>Coffee roasted on Tuesdays</p>
<svg width="480" height="288" viewBox="0 0 480 288"><path class="d" d="M0 0h480v288H0z"/><path class="a" d="M0 0h192v192H0z"/><path class="b" d="M192 96h288v192H192z"/><path class="c" d="M192 0h144v96H192z"/><circle class="d" cx="336" cy="192" r="60"/><path class="b" d="M0 192h96v96H0z"/></svg></body></html>
`
export const icon = (path, ink = '#2B1D16') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${ink}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
export const readme = `Ember is a neighborhood coffee roaster. Interfaces are warm, short and practical.

## Color

- Use \`ember\` for the one primary action in a view. Pair it with \`on-ember\`.
- Set body copy in \`ink\` and hints in \`ink-muted\`.

## Voice

Say what happens next. "Roasted Tuesday, at your door Friday", not "Experience our coffee journey".

| Situation | Write |
| --- | --- |
| Empty basket | Your basket is empty |
| Sold out | Back next Tuesday |
`
const button = `<div class="em-row"><button class="em-btn">Add to basket</button><button class="em-btn em-btn--quiet">See roast dates</button><button class="em-btn" disabled>Sold out</button></div>`
const field = `<label class="em-field">Delivery postcode<input value="46001"><small>We deliver on Fridays.</small></label>`
const card = `<article class="em-card"><h2>Marina blend</h2><p>Cocoa, toasted almond and a little orange. Good with milk.</p><button class="em-btn">Add for €14</button></article>`

// Exactly what a model would send for a first request.
export const firstReply = {
  answer: 'Ember now has a warm palette, a serif and sans pairing, and a button, field and product card.',
  name: 'Ember',
  tokens: {
    color: {
      ...tokens.color,
      themes: [tokens.color.themes[0]],
      tokens: tokens.color.tokens.map((t) => ({
        name: t.name,
        value: t.value.light ?? t.value,
        usage: t.usage,
      })),
    },
    type: tokens.type,
    spacing: tokens.spacing,
    radius: tokens.radius,
    shadow: { tokens: [{ name: 'focus-ring', value: '0 0 0 3px #B8400E66', usage: 'Keyboard focus.' }] },
  },
  files: {
    'README.md': readme,
    'components/bundle.css': css,
    'components/Button/preview.html': page('group="Actions" height=92', button),
    'components/Button/README.md':
      'Starts the main action on a view. Use one filled button at a time.\n\n- Do name the result, such as "Add to basket".\n- Don’t use it for navigation.\n',
    'components/Field/preview.html': page('group="Forms" height=140', field),
    'components/Field/README.md': 'Collects one line of text with a label above it.\n',
    'components/ProductCard/preview.html': page('group="Shop" height=236', card),
    'components/ProductCard/README.md': 'Shows one coffee with its price in the button.\n',
    'components/Cover/preview.html': cover,
  },
}

const index = {
  v: 3,
  layout: 'files',
  createdOnFiles: { v: 1, at: '2026-11-02T09:00:00.000Z' },
  title: 'Ember',
  namespace: 'Ember',
  libraries: [{ name: 'react', version: '18.3.1' }],
  sections: {},
  groups: ['Logos', 'Icons', 'Photos'],
  assetGroups: {
    Logos: { name: 'Logos', tile: 'l', order: ['ember-mark.svg'], files: {} },
    Icons: { name: 'Icons', tile: 's', order: [], files: {} },
    Photos: {
      name: 'Photos',
      tile: 'm',
      order: [],
      files: { a1: { name: 'beans.png', blob: 'b10b', size: 68, type: 'image/png' } },
    },
  },
  blobs: {},
  docs: { readme: 'project/README.md', sections: [] },
  futureKey: { keep: ['me', 1, null] },
}
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const coded = (name) =>
  `<!-- @dsCard group="Actions" height=88 -->\n<!doctype html>\n<html data-theme="light"><body><div id="root"></div><script>ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Ember.${name}, null, '${name}'))</script></body></html>\n`

// Every file of an exported archive, by its path in the ZIP.
export const archive = {
  '_blobs/b10b': pixel,
  'project/design-system.json': JSON.stringify(index, null, 1),
  // Uneven spacing on purpose. Reformatting it would break the round trip.
  'project/tokens.json': JSON.stringify(tokens, null, 3).replace('"version": 1', '"version":   1') + '\n\n',
  'project/tokens.css': '/* Ember tokens, generated from tokens.json */\n:root { --surface: #FBF6EF; }\r\n',
  'project/README.md': '\ufeff' + readme,
  'project/.dsignore': 'archived/**\n',
  'project/assets/Logos/README.md': 'Keep the mark at 24 pixels or larger.\n',
  'project/assets/Logos/ember-mark.svg': icon(
    '<path d="M12 3c4 4 6 7 6 11a6 6 0 0 1-12 0c0-4 2-7 6-11z"/>',
    '#B8400E',
  ),
  'project/assets/Icons/cup.svg': icon(
    '<path d="M5 8h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z"/><path d="M17 10h2a2 2 0 0 1 0 5h-2"/>',
  ),
  'project/assets/Icons/clock.svg': icon('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>'),
  'project/components/Button/README.md': firstReply.files['components/Button/README.md'],
  'project/components/Button/preview.html': firstReply.files['components/Button/preview.html'],
  'project/components/Badge/README.md': 'Marks a roast as new or sold out.\n',
  'project/components/Badge/preview.html': coded('Badge'),
  'project/components/Cover/preview.html': cover,
  'project/components/bundle.css': css,
  'project/components/bundle.js':
    '/* @ds-bundle: {"format":4,"namespace":"Ember","components":[{"name":"Button"},{"name":"Badge"}]} */\nwindow.Ember = {}\n',
  'project/components/index.d.ts':
    'export declare function Button(props: { quiet?: boolean }): JSX.Element\n',
  'project/components/lib/react.js': '/* react stub */\n',
  'project/fonts/Ember.woff2': Buffer.from([0x77, 0x4f, 0x46, 0x32, 0, 1, 2, 255, 254]),
}
