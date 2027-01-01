import type { Brand } from './model'
import { brandFrom, coverPath, cssPath, indexPath, newIndex, type SystemFiles } from './system-files'
import { outlines, type IconName } from './system-icons'
import { presetCovers } from './system-preset-covers'
import type { Tokens } from './system-tokens'
import { screenCss, screenInfo, type Screens } from './presets/screens'
import { riviera } from './presets/riviera'
import { orbit } from './presets/orbit'
import { grove } from './presets/grove'
import { ledger } from './presets/ledger'
import { atelier } from './presets/atelier'
import { pulse } from './presets/pulse'
import { relay } from './presets/relay'
import { gazette } from './presets/gazette'
import { sorbet } from './presets/sorbet'
import { kernel } from './presets/kernel'

// Each template is a complete system in the same file layout people save and
// export: two themes, a type scale, components, icons and a cover.
type Row = [icon: IconName, title: string, detail: string, value: string]
export type Preset = {
  name: string
  purpose: string
  // The first theme is the one designs use.
  first: 'light' | 'dark'
  // background, surface, surface-muted, foreground, muted, border, accent, on-accent, accent-soft, on-accent-soft
  light: string
  dark: string
  // A middle tone that reads on both grounds. Icon files have one fixed color.
  icon: string
  heading: string
  body: string
  weight: number
  tracking: string
  corners: [control: number, card: number, large: number]
  spacing: number
  stroke: number
  wash: number
  flat?: boolean
  icons: IconName[]
  nav: [IconName, string][]
  actions: [primary: string, secondary: string, icon: IconName]
  field: [label: string, value: string, hint: string, icon: IconName]
  card: [icon: IconName, title: string, text: string, tag: string]
  rows: Row[]
  voice: string
}

const presets: Preset[] = [
  {
    name: 'Riviera',
    purpose: 'Travel and hospitality',
    first: 'light',
    light: '#FFFFFF #FFFFFF #EDF5F8 #0E2A3B #526B79 #D8E4EA #C93A1C #FFFFFF #FFE9E2 #9A2A12',
    dark: '#0B1D29 #122A39 #1A3546 #F1F7FA #A3B9C5 #2A4658 #FF8F73 #2B0D05 #4A2419 #FFC4B3',
    icon: '#D4583B',
    heading: 'Avenir Next',
    body: 'Avenir Next',
    weight: 600,
    tracking: '-0.04em',
    corners: [24, 20, 28],
    spacing: 8,
    stroke: 1.75,
    wash: 0.16,
    icons: ['bed-double', 'plane', 'map-pin', 'calendar', 'sun', 'star'],
    nav: [
      ['house', 'Stays'],
      ['map-pin', 'Map'],
      ['heart', 'Saved'],
      ['user', 'Account'],
    ],
    actions: ['Book a stay', 'See the map', 'calendar'],
    field: ['Destination', 'Cefalù, Sicily', 'Town, region or hotel name', 'map-pin'],
    card: [
      'bed-double',
      'Casa Marina',
      'Four rooms above the harbor, with breakfast on the roof.',
      'Sea view',
    ],
    rows: [
      ['calendar', '12 to 16 June', 'Four nights', '€840'],
      ['plane', 'Milan to Palermo', 'Friday at 09:40', '€96'],
      ['sun', 'Boat trip', 'Leaves from the old port', '€45'],
    ],
    voice: 'Warm and specific. Name the place, the date and the price before anything else.',
  },
  {
    name: 'Orbit',
    purpose: 'AI and developer tools',
    first: 'dark',
    light: '#F7F7FA #FFFFFF #ECECF3 #14151C #5B5D6B #DCDDE6 #4B4BD6 #FFFFFF #E7E7FC #3737AE',
    dark: '#0D0E13 #17181F #21222C #F4F4F8 #A0A2B1 #2D2F3B #A9B4FF #11132B #262B4E #CDD4FF',
    icon: '#7C82E0',
    heading: 'Helvetica Neue',
    body: 'Helvetica Neue',
    weight: 500,
    tracking: '-0.035em',
    corners: [9, 12, 16],
    spacing: 8,
    stroke: 1.5,
    wash: 0,
    icons: ['command', 'sparkles', 'cpu', 'zap', 'folder', 'mic'],
    nav: [
      ['sparkles', 'Ask'],
      ['folder', 'Projects'],
      ['cpu', 'Models'],
      ['settings', 'Settings'],
    ],
    actions: ['Run task', 'View logs', 'zap'],
    field: ['Task', 'Summarize open issues', 'Press Return to run', 'command'],
    card: ['cpu', 'Nightly review', 'Reads new pull requests and drafts comments for the team.', 'Running'],
    rows: [
      ['check', 'Index repository', '1,204 files', '18 s'],
      ['sparkles', 'Draft release notes', 'From 32 commits', '6 s'],
      ['folder', 'Save to docs', 'Waiting for approval', 'Next'],
    ],
    voice: 'Short and factual. Say what is running, what finished and what needs a person.',
  },
  {
    name: 'Grove',
    purpose: 'Wellbeing and nature',
    first: 'light',
    light: '#F4F8F1 #FFFFFF #E4EDDF #12352A #50695E #D3E0CD #17694A #FFFFFF #D5ECD9 #0F5138',
    dark: '#0C1F18 #142C23 #1D3A2F #EEF6EF #A3BCAE #2C4C3F #8ED6A4 #0A2417 #20482F #C1EBCB',
    icon: '#3C8F68',
    heading: 'Avenir Next',
    body: 'Avenir Next',
    weight: 600,
    tracking: '-0.035em',
    corners: [16, 22, 32],
    spacing: 8,
    stroke: 1.75,
    wash: 0.2,
    icons: ['leaf', 'droplets', 'moon', 'sun', 'footprints', 'heart'],
    nav: [
      ['sun', 'Today'],
      ['leaf', 'Habits'],
      ['moon', 'Sleep'],
      ['user', 'Profile'],
    ],
    actions: ['Start a walk', 'Log water', 'footprints'],
    field: ['Reminder', 'Water the ferns', 'We will remind you at 08:00', 'leaf'],
    card: [
      'leaf',
      'Morning walk',
      'Twenty minutes through the park before the first call.',
      '5 day streak',
    ],
    rows: [
      ['droplets', 'Water', '6 of 8 glasses', '75%'],
      ['moon', 'Sleep', '23:10 to 06:50', '7 h 40'],
      ['footprints', 'Steps', 'Goal 8,000', '6,214'],
    ],
    voice: 'Calm and encouraging. Report progress plainly and never scold a missed day.',
  },
  {
    name: 'Ledger',
    purpose: 'Finance and dashboards',
    first: 'light',
    light: '#F6F8FB #FFFFFF #EAEFF6 #0C1A30 #55637A #D9E1EC #1D4FD8 #FFFFFF #E1EAFE #1A3FA6',
    dark: '#0A111E #121C2D #1B283D #EFF4FB #9BAAC1 #293850 #8AB0FF #0A1836 #1B305C #C2D6FF',
    icon: '#4777DC',
    heading: 'Helvetica Neue',
    body: 'Helvetica Neue',
    weight: 600,
    tracking: '-0.035em',
    corners: [8, 12, 16],
    spacing: 8,
    stroke: 1.75,
    wash: 0.12,
    icons: ['wallet', 'credit-card', 'trending-up', 'receipt', 'landmark', 'arrow-up-right'],
    nav: [
      ['house', 'Overview'],
      ['credit-card', 'Cards'],
      ['receipt', 'Invoices'],
      ['settings', 'Settings'],
    ],
    actions: ['Send payment', 'Export report', 'arrow-up-right'],
    field: ['Amount', '1,250.00', 'Available balance €48,290.16', 'wallet'],
    card: [
      'landmark',
      'Operating account',
      '€48,290.16 available. Two payments leave on Friday.',
      'Verified',
    ],
    rows: [
      ['arrow-up-right', 'Studio rent', 'Due 1 March', '−€1,900'],
      ['receipt', 'Invoice 0418', 'Paid by Nordhaus', '+€6,240'],
      ['credit-card', 'Team card', 'Train to Lyon', '−€84'],
    ],
    voice: 'Exact and calm. Lead with the amount, then the account and the date.',
  },
  {
    name: 'Atelier',
    purpose: 'Fashion and commerce',
    first: 'light',
    light: '#F5F5F3 #FFFFFF #E9E9E6 #141413 #5F5F5B #D5D5D0 #141413 #FFFFFF #E2E2DE #2A2A28',
    dark: '#121212 #1C1C1B #292928 #F5F5F2 #ABABA5 #3A3A38 #F5F5F2 #141413 #333331 #EDEDE8',
    icon: '#7B7B76',
    heading: 'Didot',
    body: 'Helvetica Neue',
    weight: 400,
    tracking: '-0.04em',
    corners: [0, 0, 0],
    spacing: 8,
    stroke: 1.25,
    wash: 0,
    flat: true,
    icons: ['shopping-bag', 'shirt', 'ruler', 'scissors', 'truck', 'heart'],
    nav: [
      ['shirt', 'Collection'],
      ['search', 'Search'],
      ['heart', 'Wishlist'],
      ['shopping-bag', 'Bag'],
    ],
    actions: ['Add to bag', 'Size guide', 'shopping-bag'],
    field: ['Size', 'Italian 42', 'Cut to fit close at the shoulder', 'ruler'],
    card: ['shirt', 'Wool overcoat', 'Double faced wool, half lined and finished by hand.', 'New'],
    rows: [
      ['shirt', 'Wool overcoat', 'Charcoal, size 42', '€690'],
      ['scissors', 'Alteration', 'Sleeves, 2 cm', '€35'],
      ['truck', 'Delivery', 'Tuesday 14 October', 'Free'],
    ],
    voice: 'Spare. Describe the cloth, the cut and the price. Leave out adjectives.',
  },
  {
    name: 'Pulse',
    purpose: 'Fitness and sport',
    first: 'dark',
    light: '#F4F5F3 #FFFFFF #E7E9E5 #151714 #5A5E57 #D7DAD4 #BF3B00 #FFFFFF #FFE5D8 #8F2D02',
    dark: '#111210 #1C1E1A #282B26 #F6F7F3 #A6AAA0 #353931 #FF7A3D #1E0B02 #47230F #FFC2A3',
    icon: '#DD5F25',
    heading: 'DIN Condensed',
    body: 'Helvetica Neue',
    weight: 700,
    tracking: '-0.01em',
    corners: [14, 18, 26],
    spacing: 8,
    stroke: 2.25,
    wash: 0.18,
    icons: ['activity', 'flame', 'timer', 'dumbbell', 'trophy', 'heart-pulse'],
    nav: [
      ['activity', 'Training'],
      ['timer', 'Intervals'],
      ['trophy', 'Records'],
      ['user', 'Profile'],
    ],
    actions: ['Start run', 'Edit plan', 'timer'],
    field: ['Target pace', '4:45 per km', 'Your last 10 km averaged 4:52', 'timer'],
    card: ['flame', 'Tempo intervals', 'Six rounds of 800 meters with two minutes of rest.', 'Hard'],
    rows: [
      ['activity', '10 km run', 'Tuesday, 48:36', '4:52'],
      ['dumbbell', 'Strength', 'Legs and core', '42 min'],
      ['trophy', 'Best 5 km', 'Set on 3 May', '22:18'],
    ],
    voice: 'Direct. Put the number first and the instruction right after it.',
  },
  {
    name: 'Relay',
    purpose: 'Team chat and planning',
    first: 'light',
    light: '#FAF9FE #FFFFFF #EFECFA #221A3D #655D80 #E0DBF0 #6540DB #FFFFFF #E9E3FF #4F2DB8',
    dark: '#151122 #1F1A31 #2B2443 #F5F2FF #B0A7CA #3B3357 #BDA6FF #1E1040 #3B2C6B #DDD0FF',
    icon: '#8263E0',
    heading: 'Avenir Next',
    body: 'Avenir Next',
    weight: 700,
    tracking: '-0.04em',
    corners: [12, 16, 22],
    spacing: 8,
    stroke: 2,
    wash: 0.18,
    icons: ['message-circle', 'hash', 'send', 'paperclip', 'users', 'at-sign'],
    nav: [
      ['message-circle', 'Chat'],
      ['hash', 'Channels'],
      ['calendar', 'Plan'],
      ['users', 'People'],
    ],
    actions: ['Send update', 'Add people', 'send'],
    field: ['Message', 'The launch page is ready', 'Everyone in Launch will see this', 'message-circle'],
    card: [
      'calendar',
      'Launch week',
      'Final review on Tuesday, release on Thursday morning.',
      '3 days left',
    ],
    rows: [
      ['hash', 'launch', 'Noa shared two files', '4 new'],
      ['at-sign', 'design review', 'You were mentioned', '1 new'],
      ['users', 'Weekly sync', 'Eight people', '10:30'],
    ],
    voice: 'Friendly and brief. Name the person, the thing they did and what happens next.',
  },
  {
    name: 'Gazette',
    purpose: 'News and publishing',
    first: 'light',
    light: '#FFFFFF #FFFFFF #F2F3F4 #15171A #5C6066 #DADCDF #B5152B #FFFFFF #FBE6E8 #8E1021',
    dark: '#131416 #1C1E21 #282A2E #F4F5F6 #A8ACB2 #383B40 #FF8A95 #2C060B #4B1C22 #FFC2C8',
    icon: '#CC4153',
    heading: 'Charter',
    body: 'Helvetica Neue',
    weight: 700,
    tracking: '-0.03em',
    corners: [4, 4, 6],
    spacing: 8,
    stroke: 1.5,
    wash: 0,
    flat: true,
    icons: ['newspaper', 'bookmark', 'quote', 'pen-line', 'headphones', 'book-open'],
    nav: [
      ['newspaper', 'Today'],
      ['headphones', 'Listen'],
      ['bookmark', 'Saved'],
      ['search', 'Search'],
    ],
    actions: ['Subscribe', 'Read later', 'bookmark'],
    field: ['Email', 'ines@example.com', 'One letter every Sunday', 'at-sign'],
    card: [
      'book-open',
      'The last ferry',
      'An island plans for a winter without its evening boat.',
      'Long read',
    ],
    rows: [
      ['newspaper', 'A bridge reopens', 'City', '4 min'],
      ['headphones', 'The night bakers', 'Audio story', '22 min'],
      ['pen-line', 'Letters', 'From our readers', '6 min'],
    ],
    voice: 'Clear and complete. Write headlines as sentences and give the reading time.',
  },
  {
    name: 'Sorbet',
    purpose: 'Food and consumer apps',
    first: 'light',
    light: '#FFF3F6 #FFFFFF #FFE3EA #41122B #855068 #F7CFDB #C9206A #FFFFFF #FFD6E4 #981450',
    dark: '#28101C #371829 #472236 #FFF0F5 #D9AABD #5E3049 #FF8DBB #3A0A20 #64244A #FFCBE0',
    icon: '#DB4A87',
    heading: 'Arial Rounded MT Bold',
    body: 'Avenir Next',
    weight: 400,
    tracking: '-0.045em',
    corners: [28, 26, 36],
    spacing: 8,
    stroke: 2.25,
    wash: 0.24,
    icons: ['ice-cream-cone', 'cherry', 'gift', 'heart', 'shopping-bag', 'star'],
    nav: [
      ['ice-cream-cone', 'Menu'],
      ['heart', 'Favorites'],
      ['gift', 'Gifts'],
      ['shopping-bag', 'Bag'],
    ],
    actions: ['Add a scoop', 'Send a gift', 'cherry'],
    field: ['Your name', 'Milo', 'We call it when your order is up', 'user'],
    card: [
      'cherry',
      'Sour cherry',
      'Bright, a little sharp and very good with dark chocolate.',
      'Dairy free',
    ],
    rows: [
      ['ice-cream-cone', 'Two scoops', 'Sour cherry and lemon', '€4.50'],
      ['gift', 'Gift card', 'For Milo', '€15'],
      ['star', 'Tenth cone', 'Two visits to go', 'Free'],
    ],
    voice: 'Cheerful, never cute for its own sake. Say what it tastes like.',
  },
  {
    name: 'Kernel',
    purpose: 'Docs and open source',
    first: 'light',
    light: '#F8F9F9 #FFFFFF #ECEFEF #15201F #566463 #D6DDDC #0B6B6B #FFFFFF #D7EEEC #08504F',
    dark: '#0E1414 #161F1F #202C2B #EDF4F3 #9CB0AE #2D3C3B #6FD3CB #062423 #17403E #B4EBE6',
    icon: '#2F8F8B',
    heading: 'Menlo',
    body: 'Helvetica Neue',
    weight: 700,
    tracking: '-0.055em',
    corners: [6, 8, 10],
    spacing: 8,
    stroke: 1.75,
    wash: 0,
    icons: ['terminal', 'code', 'git-branch', 'package', 'book-open', 'copy'],
    nav: [
      ['book-open', 'Guides'],
      ['code', 'API'],
      ['package', 'Packages'],
      ['git-branch', 'Releases'],
    ],
    actions: ['Read the guide', 'Copy command', 'book-open'],
    field: ['Package', '@kernel/router', 'Published under the MIT license', 'package'],
    card: ['package', 'Router 4.2', 'Typed routes, smaller builds and a clearer error page.', 'Stable'],
    rows: [
      ['git-branch', 'main', 'Merged 12 minutes ago', '4.2.0'],
      ['package', 'router', '18 kB compressed', 'MIT'],
      ['terminal', 'Test suite', '412 checks', 'Passed'],
    ],
    voice: 'Precise. Show the command first, then explain what it changes.',
  },
]

const screens: Record<string, Screens> = {
  Riviera: riviera,
  Orbit: orbit,
  Grove: grove,
  Ledger: ledger,
  Atelier: atelier,
  Pulse: pulse,
  Relay: relay,
  Gazette: gazette,
  Sorbet: sorbet,
  Kernel: kernel,
}

const colorTokens: [name: string, usage: string][] = [
  ['background', 'Page background.'],
  ['surface', 'Cards, fields and menus.'],
  ['surface-muted', 'Quiet fills behind groups of controls.'],
  ['foreground', 'Body text on background and surface.'],
  ['muted', 'Secondary text on background and surface.'],
  ['border', 'Hairlines and field borders.'],
  ['accent', 'Primary buttons and links. One main action per view.'],
  ['on-accent', 'Text on accent.'],
  ['accent-soft', 'Selected rows, tags and icon tiles.'],
  ['on-accent-soft', 'Text on accent-soft.'],
]

const generic = (font: string) =>
  font === 'Menlo'
    ? 'monospace'
    : /^(?:Didot|Charter)$/.test(font)
      ? 'Georgia, serif'
      : '"Helvetica Neue", sans-serif'
const stack = (font: string) =>
  font === 'Helvetica Neue' ? '"Helvetica Neue", Arial, sans-serif' : '"' + font + '", ' + generic(font)

function tokensOf(p: Preset): Tokens {
  const [light, dark] = [p.light.split(' '), p.dark.split(' ')]
  const px = (n: number) => n * p.spacing + 'px'
  const themes = [
    { id: 'light', name: 'Light' },
    { id: 'dark', name: 'Dark' },
  ]
  return {
    name: p.name,
    version: 1,
    color: {
      themes: p.first === 'dark' ? themes.reverse() : themes,
      tokens: colorTokens
        .map(([name, usage], i) => ({
          name,
          value: { light: light[i], dark: dark[i] } as Record<string, string>,
          usage,
        }))
        .concat([
          {
            name: 'success',
            value: { light: '#17683A', dark: '#83D9A5' },
            usage: 'Paid, active and rising figures. Text on surface.',
          },
          {
            name: 'danger',
            value: { light: '#B3261E', dark: '#FFA399' },
            usage: 'Errors, overdue items and falling figures. Text on surface.',
          },
        ]),
    },
    type: {
      families: { heading: stack(p.heading), body: stack(p.body) },
      groups: [
        {
          name: 'Headings',
          family: 'heading',
          styles: [
            {
              name: 'display',
              fontSize: '64px',
              lineHeight: '66px',
              fontWeight: p.weight,
              letterSpacing: p.tracking,
              usage: 'Opening headline. One per page.',
            },
            {
              name: 'title',
              fontSize: '36px',
              lineHeight: '42px',
              fontWeight: p.weight,
              letterSpacing: p.tracking,
              usage: 'Section titles.',
            },
            {
              name: 'heading',
              fontSize: '22px',
              lineHeight: '28px',
              fontWeight: p.weight,
              letterSpacing: '-0.02em',
              usage: 'Card and panel titles.',
            },
          ],
        },
        {
          name: 'Text',
          family: 'body',
          styles: [
            {
              name: 'body',
              fontSize: '16px',
              lineHeight: '25px',
              fontWeight: 400,
              usage: 'Paragraphs and fields.',
            },
            {
              name: 'label',
              fontSize: '15px',
              lineHeight: '20px',
              fontWeight: 500,
              usage: 'Buttons, tabs and form labels.',
            },
            {
              name: 'caption',
              fontSize: '13px',
              lineHeight: '18px',
              fontWeight: 400,
              usage: 'Hints and metadata.',
            },
          ],
        },
      ],
    },
    spacing: {
      tokens: [
        { name: 'space', value: px(1), usage: 'Base step. Between an icon and its label.' },
        { name: 'space-md', value: px(2), usage: 'Inside controls and between related items.' },
        { name: 'space-lg', value: px(3), usage: 'Inside cards.' },
        { name: 'space-xl', value: px(6), usage: 'Between sections.' },
      ],
    },
    radius: {
      tokens: [
        { name: 'radius', value: p.corners[1] + 'px', usage: 'Cards and lists.' },
        { name: 'radius-control', value: p.corners[0] + 'px', usage: 'Buttons, fields and tags.' },
        { name: 'radius-lg', value: p.corners[2] + 'px', usage: 'Large panels and images.' },
      ],
    },
    shadow: {
      tokens: [
        {
          name: 'shadow-card',
          value: p.flat
            ? { light: 'none', dark: 'none' }
            : {
                light: '0 1px 2px rgba(10,20,40,0.05), 0 8px 24px rgba(10,20,40,0.06)',
                dark: '0 1px 2px rgba(0,0,0,0.3), 0 10px 28px rgba(0,0,0,0.24)',
              },
          usage: 'Raised cards.',
        },
      ],
    },
  }
}

export const glyph = (p: Pick<Preset, 'stroke' | 'wash' | 'corners'>, name: IconName, color?: string) => {
  const square = p.corners[0] < 4
  return (
    '<svg ' +
    (color
      ? 'xmlns="http://www.w3.org/2000/svg" width="24" height="24" '
      : 'class="ds-icon" aria-hidden="true" ') +
    `viewBox="0 0 24 24" fill="none" stroke="${color ?? 'currentColor'}" stroke-width="${p.stroke}" stroke-linecap="${square ? 'butt' : 'round'}" stroke-linejoin="${square ? 'miter' : 'round'}">` +
    outlines[name].replaceAll(
      ' class="w"',
      p.wash ? ` fill="${color ?? 'currentColor'}" fill-opacity="${p.wash}"` : '',
    ) +
    '</svg>'
  )
}

const css = (
  p: Preset,
) => `body { margin: 0; background: var(--background); color: var(--foreground); font: 400 16px/25px var(--font-body); -webkit-font-smoothing: antialiased; }
.ds-pad { padding: var(--space-lg); }
.ds-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.ds-icon { width: 20px; height: 20px; flex: none; }
.ds-button { display: inline-flex; align-items: center; justify-content: center; gap: var(--space); min-height: 44px; padding: 0 20px; border: 1px solid transparent; border-radius: var(--radius-control); background: var(--accent); color: var(--on-accent); font: 500 15px/20px var(--font-body); cursor: pointer; transition: background-color .15s, transform .15s; }
.ds-button:hover { background: color-mix(in srgb, var(--accent) 88%, var(--foreground)); }
.ds-button:active { transform: scale(.98); }
.ds-button:focus-visible, .ds-input:focus-within, .ds-nav a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ds-button-secondary { background: var(--surface); color: var(--foreground); border-color: var(--border); }
.ds-button-secondary:hover { background: var(--surface-muted); }
.ds-button-icon { width: 44px; padding: 0; background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-button-icon:hover { background: color-mix(in srgb, var(--accent-soft) 88%, var(--foreground)); }
.ds-button[disabled] { background: var(--surface-muted); color: var(--muted); cursor: default; }
.ds-field { display: grid; gap: var(--space); font: 500 15px/20px var(--font-body); }
.ds-field small { color: var(--muted); font: 400 13px/18px var(--font-body); }
.ds-input { display: flex; align-items: center; gap: 10px; height: 48px; padding: 0 14px; border: 1px solid var(--border); border-radius: min(var(--radius-control), 16px); background: var(--surface); color: var(--muted); }
.ds-input input { flex: 1; min-width: 0; border: 0; outline: 0; padding: 0; background: none; color: var(--foreground); font: 400 16px/24px var(--font-body); }
.ds-card { display: grid; gap: 12px; justify-items: start; padding: var(--space-lg); border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow-card); }
.ds-card h3 { margin: 6px 0 0; font: ${p.weight} 22px/28px var(--font-heading); letter-spacing: -.02em; }
.ds-card p { margin: 0; color: var(--muted); }
.ds-card header { display: flex; align-items: center; justify-content: space-between; width: 100%; }
.ds-tile { display: grid; place-items: center; width: 44px; height: 44px; flex: none; border-radius: min(var(--radius-control), 14px); background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-tag { padding: 4px 11px; border-radius: var(--radius-control); background: var(--accent-soft); color: var(--on-accent-soft); font: 500 13px/18px var(--font-body); }
.ds-nav { display: flex; gap: 4px; padding: 6px; border: 1px solid var(--border); border-radius: calc(var(--radius-control) + ${p.corners[0] ? 6 : 0}px); background: var(--surface); }
.ds-nav a { flex: 1; display: grid; justify-items: center; gap: 4px; padding: 8px 6px; border-radius: var(--radius-control); color: var(--muted); font: 500 13px/18px var(--font-body); text-decoration: none; }
.ds-nav a[aria-current] { background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-list { margin: 0; padding: 0 16px; list-style: none; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); }
.ds-list li { display: flex; align-items: center; gap: 14px; padding: 13px 0; }
.ds-list li + li { border-top: 1px solid var(--border); }
.ds-list div { flex: 1; min-width: 0; }
.ds-list b { display: block; font: 500 15px/21px var(--font-body); }
.ds-list small { color: var(--muted); font: 400 13px/18px var(--font-body); }
.ds-list span:last-child { font: 500 15px/20px var(--font-body); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ds-icons { display: grid; grid-template-columns: repeat(6, 1fr); gap: 20px 8px; justify-items: center; }
.ds-icons .ds-icon { width: 26px; height: 26px; }
`

const page = (marker: string, body: string, style = '') =>
  `<!-- @dsCard ${marker} -->\n<!doctype html>\n<html>\n<head><meta charset="utf-8">${style && '<style>' + style + '</style>'}</head>\n<body>${body}</body>\n</html>\n`

type Part = [name: string, height: number, summary: string, body: string, width?: number]
const everyday: IconName[] = ['house', 'search', 'bell', 'settings', 'plus', 'check']

function filesFor(p: Preset): SystemFiles {
  const i = (name: IconName) => glyph(p, name)
  const icons = [...new Set([...p.icons, ...everyday])]
  const product = screens[p.name]
  const screen = (name: keyof typeof screenInfo): Part => [
    name,
    screenInfo[name][0],
    screenInfo[name][1],
    product[name](i),
    960,
  ]
  const parts: Part[] = [
    [
      'Button',
      150,
      'One primary button per view. Secondary and icon buttons support it.',
      `<div class="ds-pad ds-row"><button class="ds-button">${i(p.actions[2])}${p.actions[0]}</button><button class="ds-button ds-button-secondary">${p.actions[1]}</button><button class="ds-button ds-button-icon" aria-label="Add">${i('plus')}</button><button class="ds-button" disabled>Unavailable</button></div>`,
    ],
    [
      'Field',
      150,
      'A visible label, one line of input and a short hint.',
      `<div class="ds-pad"><label class="ds-field">${p.field[0]}<span class="ds-input">${i(p.field[3])}<input value="${p.field[1]}"></span><small>${p.field[2]}</small></label></div>`,
    ],
    [
      'Card',
      240,
      'Groups one subject with its status and a short description.',
      `<div class="ds-pad"><article class="ds-card"><header><span class="ds-tile">${i(p.card[0])}</span><span class="ds-tag">${p.card[3]}</span></header><h3>${p.card[1]}</h3><p>${p.card[2]}</p></article></div>`,
    ],
    [
      'List',
      240,
      'Rows of related items with one aligned value.',
      `<div class="ds-pad"><ul class="ds-list">${p.rows.map(([icon, title, detail, value]) => `<li><span class="ds-tile">${i(icon)}</span><div><b>${title}</b><small>${detail}</small></div><span>${value}</span></li>`).join('')}</ul></div>`,
    ],
    [
      'Navigation',
      122,
      'Up to four destinations. The current one uses accent-soft.',
      `<div class="ds-pad"><nav class="ds-nav" aria-label="Main">${p.nav.map(([icon, label], n) => `<a href="#"${n ? '' : ' aria-current="page"'}>${i(icon)}${label}</a>`).join('')}</nav></div>`,
    ],
    [
      'Icons',
      122,
      'A 24 pixel grid with a ' + p.stroke + ' pixel stroke. Icons take the text color.',
      `<div class="ds-pad ds-icons">${icons.map(i).join('')}</div>`,
    ],
    // Small parts come first, since that is the order a model reads them in.
    ['Landing', product.Landing.height, 'A marketing page for the product.', product.Landing.html(i), 960],
    screen('Dashboard'),
    [
      product.Creative.name,
      product.Creative.height,
      product.Creative.summary,
      product.Creative.html(i),
      960,
    ],
    screen('Table'),
    screen('Pricing'),
    screen('Settings'),
  ]
  const files: SystemFiles = {
    [indexPath]: newIndex(p.name),
    'tokens.json': JSON.stringify(tokensOf(p), null, 2) + '\n',
    'README.md': `${p.name} is a system for ${p.purpose.toLowerCase()}.

## Color

- Use \`accent\` for the one main action in a view, with \`on-accent\` for its text.
- Mark selection and status with \`accent-soft\` and \`on-accent-soft\`.
- Set text in \`foreground\` and supporting details in \`muted\`.

## Type

- Headings use ${p.heading} and interface text uses ${p.body}.
- Keep headlines to two lines. Use \`caption\` for hints and metadata only.

## Layout

- Build spacing from the ${p.spacing} pixel step. Cards use \`space-lg\` inside and \`space-xl\` between sections.
- Keep controls at least 44 pixels tall on touch screens and 40 in dense product views.
- Start a product from the Dashboard, Table, Pricing and Settings screens. Swap in your own content and keep the structure.

## Icons

- Draw on a 24 pixel grid with a ${p.stroke} pixel stroke. Pair an icon with a label unless its meaning is obvious.

## Voice

${p.voice}
`,
    [cssPath]:
      `:root { --ds-weight: ${p.weight}; --ds-tracking: ${p.tracking}; --ds-lift: ${p.flat ? '0 0 0 transparent' : 'var(--shadow-card)'}; }\n` +
      css(p) +
      screenCss +
      (product.css ?? ''),
    [coverPath]: page(
      'height=360',
      presetCovers[p.name].html((name) => glyph(p, name)),
      `body{width:960px;height:360px;position:relative;overflow:hidden;font:500 19px/1.3 var(--font-body)}body *{box-sizing:border-box}h1{margin:0;position:absolute;font:${p.weight} 104px/1 var(--font-heading);letter-spacing:${p.tracking}}.ds-icon{width:26px;height:26px}.panel{position:absolute;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);box-shadow:var(--shadow-card)}` +
        presetCovers[p.name].css,
    ),
  }
  for (const [name, height, summary, body, width] of parts) {
    files['components/' + name + '/preview.html'] = page(
      `group="${width ? 'Screens' : 'Components'}" height=${height}${width ? ' width=' + width : ''}`,
      body,
    )
    files['components/' + name + '/README.md'] = '# ' + name + '\n\n' + summary + '\n'
  }
  for (const icon of icons) files['assets/Icons/' + icon + '.svg'] = glyph(p, icon, p.icon) + '\n'
  return files
}

export const starters: { purpose: string; brand: Brand }[] = presets.map((p) => ({
  purpose: p.purpose,
  brand: brandFrom(filesFor(p), p.name, true),
}))
