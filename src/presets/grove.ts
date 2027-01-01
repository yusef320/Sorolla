import type { IconName } from '../system-icons'
import type { Screens } from './screens'

const rows: [string, string, string, IconName, string, string, string, string][] = [
  ['Aisha Rahman', 'AR', 'Design', 'footprints', 'Morning walk', '11111', 'Joined in', 'good'],
  ['Bram de Vries', 'BV', 'Engineering', 'droplets', 'Eight glasses', '11011', 'Joined in', 'good'],
  ['Chloé Martin', 'CM', 'Support', 'moon', 'Lights out at 23:00', '01110', 'Joined in', 'good'],
  ['Daniel Osei', 'DO', 'Operations', 'heart', 'Ten quiet minutes', '00000', 'On a break', ''],
  ['Eva Lindgren', 'EL', 'Support', 'sun', 'Lunch outside', '00011', 'New', 'new'],
]
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
// Team, people in it, and how many logged a habit each day.
const teams: [string, number, number[]][] = [
  ['Design', 12, [9, 10, 9, 11, 8]],
  ['Engineering', 22, [13, 15, 16, 14, 12]],
  ['Support', 16, [11, 12, 10, 13, 12]],
  ['Operations', 14, [7, 9, 10, 9, 8]],
]
const plans = [
  [
    'Seed',
    '€0',
    'For a team of up to 10 people',
    'Start free',
    ['3 shared habits', 'Daily reminders', 'One team'],
  ],
  [
    'Company',
    '€3',
    'For companies that want a shared program',
    'Try Company',
    ['Unlimited habits and teams', 'Monthly challenges', 'Weekly summary', 'Guided walks and breaks'],
  ],
  [
    'Enterprise',
    '€5',
    'For programs across several offices',
    'Talk to sales',
    ['Programs by office', 'Coaching sessions', 'Single sign-on'],
  ],
] as const

// The breathing figure: one leaf for each of the fourteen seconds, sized by how
// full the lungs are.
const breath = [0.2, 0.46, 0.73, 1, 1, 1, 1, 1, 0.86, 0.72, 0.57, 0.43, 0.29, 0.15]
const vine = breath.map((size, n) => [36 + n * 68.3, 372 - size * 240])
// A smooth line through every point.
const smooth = (points: number[][]) =>
  points
    .map(([x, y], n) => {
      if (!n) return `M${x} ${y}`
      const at = (k: number) => points[Math.max(0, Math.min(points.length - 1, k))]
      const [a, b, c] = [at(n - 2), at(n - 1), at(n + 1)]
      // Kept between the two points, so the held breath stays level.
      const keep = (v: number) => Math.round(Math.max(Math.min(b[1], y), Math.min(Math.max(b[1], y), v)))
      return `C${Math.round(b[0] + (x - a[0]) / 6)} ${keep(b[1] + (y - a[1]) / 6)} ${Math.round(x - (c[0] - b[0]) / 6)} ${keep(y - (c[1] - b[1]) / 6)} ${Math.round(x)} ${Math.round(y)}`
    })
    .join('')
const curve = smooth([[-34, 372], ...vine, [994, 372]])
const leaf = (x: number, y: number, size: number, turn: number, tone = '', width = 1) =>
  `<path class="ds-gv-leaf${tone && ' ds-gv-leaf-' + tone}" transform="translate(${Math.round(x)} ${Math.round(y)}) rotate(${turn}) scale(${(size * width).toFixed(2)} ${size.toFixed(2)})" d="M0 0C-30-22-32-66 0-100 32-66 30-22 0 0z"/>`

// Plants for the field guide. Each one is drawn upwards from its own root.
const fern = (height: number, lean: number) =>
  Array.from({ length: 19 }, (_, n) => {
    const t = (n + 2) / 21
    const x = lean * t * t
    const y = -height * t * (1 - 0.18 * t)
    const size = 0.98 * Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.8)) + 0.08
    const tilt = lean * t * 0.35
    return (
      leaf(x, y, size, 66 + tilt, n % 2 ? 'b' : '', 0.44) +
      leaf(x, y, size, -66 + tilt, n % 2 ? 'b' : '', 0.44)
    )
  }).join('') +
  `<path class="ds-gv-stem" d="M0 0Q${lean * 0.12} ${-height * 0.5} ${lean} ${-height * 0.82}"/>`
const foxglove =
  '<path class="ds-gv-stem" d="M0 0C6-180-6-380 4-590"/>' +
  [
    [-42, 1.3],
    [40, 1.2],
    [-68, 1],
    [64, 0.95],
  ]
    .map(([turn, size], n) => leaf(0, -20 - n * 16, size, turn, n < 2 ? 'b' : ''))
    .join('') +
  Array.from({ length: 15 }, (_, n) => {
    const side = n % 2 ? -1 : 1
    const s = 1.12 - n * 0.06
    return `<g transform="translate(${side * 3} ${-218 - n * 25}) scale(${(side * s).toFixed(2)} ${s.toFixed(2)})"><path class="ds-gv-bell" d="M0-6C16-18 34-14 44 2 52 14 58 34 66 42 52 54 30 56 20 48 12 34-2 18 0-6z"/><path class="ds-gv-lip" d="M66 42C52 54 30 56 20 48 34 36 52 34 66 42z"/></g>`
  }).join('')
const dandelion =
  '<path class="ds-gv-stem" d="M0 0C-10-100 14-200 6-318"/>' +
  [
    [-54, 0.95],
    [-28, 0.85],
    [28, 0.85],
    [54, 0.8],
  ]
    .map(
      ([turn, s], n) =>
        `<path class="ds-gv-leaf${n % 2 ? ' ds-gv-leaf-b' : ''}" transform="rotate(${turn}) scale(${s})" d="M0 0L-7-22-20-20-10-44-26-46-12-68-22-76 0-112 22-76 12-68 26-46 10-44 20-20 7-22z"/>`,
    )
    .join('') +
  `<g transform="translate(6 -318)"><path class="ds-gv-hair" d="${Array.from({ length: 34 }, (_, n) => {
    const a = (n / 34) * Math.PI * 2
    const r = n % 2 ? 78 : 56
    const at = (d: number, k: number) =>
      `${Math.round(Math.cos(a + d) * k)} ${Math.round(Math.sin(a + d) * k)}`
    return `M0 0L${at(0, r)}M${at(0, r - 10)}L${at(0.13, r + 6)}M${at(0, r - 10)}L${at(-0.13, r + 6)}M${at(0, r)}L${at(0, r + 8)}`
  }).join('')}"/><circle class="ds-gv-ink" r="9"/></g>`
const horsetail =
  '<path class="ds-gv-stem ds-gv-stem-thick" d="M0 0V-400"/>' +
  Array.from({ length: 11 }, (_, n) => {
    const y = -46 - n * 32
    const w = Math.round(74 * (1 - n / 12.5))
    return `<path class="ds-gv-whorl" d="M0 ${y}Q${w * 0.5} ${y - 4} ${w} ${y - 46}M0 ${y}Q${-w * 0.5} ${y - 4} ${-w} ${y - 46}M0 ${y}Q${w * 0.3} ${y - 8} ${Math.round(w * 0.5)} ${y - 52}M0 ${y}Q${-w * 0.3} ${y - 8} ${Math.round(-w * 0.5)} ${y - 52}"/><path class="ds-gv-ink" d="M-6 ${y - 5}H6V${y + 3}H-6z"/>`
  }).join('') +
  '<ellipse class="ds-gv-leaf" cy="-414" rx="9" ry="24"/>'
const trefoil = (x: number, y: number, s: number, tone = '') =>
  `<g transform="translate(${x} ${y}) scale(${s})">${[0, 120, 240].map((turn) => `<g transform="rotate(${turn})"><path class="ds-gv-leaf${tone}" d="M0 0C-18-10-40-34-30-54-22-68-6-64 0-54 6-64 22-68 30-54 40-34 18-10 0 0z"/><path class="ds-gv-vein" d="M-22-40Q0-22 22-40"/></g>`).join('')}</g>`
const clover =
  '<path class="ds-gv-stem" d="M0 0Q-18-60-62-116M0 0Q10-70 58-92M0 0Q4-110-4-196"/>' +
  trefoil(-62, -122, 0.95) +
  trefoil(60, -96, 0.8, ' ds-gv-leaf-b') +
  `<g transform="translate(-4 -214)">${Array.from({ length: 16 }, (_, n) => `<ellipse class="ds-gv-bell" cy="-17" rx="7" ry="19" transform="rotate(${-150 + n * 20})"/>`).join('')}</g>`
const guide: [name: string, latin: string, note: string, root: string, art: string][] = [
  ['Male fern', 'Dryopteris filix-mas', 'Shade under the station wall', '102 637', fern(500, 120)],
  ['Field horsetail', 'Equisetum arvense', 'Wet gravel beside the track', '300 637', horsetail],
  ['Foxglove', 'Digitalis purpurea', 'Every part is poisonous', '482 637', foxglove],
  ['Dandelion', 'Taraxacum officinale', 'Every crack in the pavement', '652 637) scale(1.2', dandelion],
  ['White clover', 'Trifolium repens', 'The lawn outside reception', '834 637', clover],
]

export const grove: Screens = {
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('leaf')}Grove</div><a href="#" aria-current="page">${i('sun')}This week</a><a href="#">${i('users')}Members<span class="ds-count">64</span></a><a href="#">${i('droplets')}Habits</a><a href="#">${i('footprints')}Challenges<span class="ds-count">1</span></a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">HM</span><span>Hanna Moe<small>Program lead</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>This week</h2><button class="ds-button ds-button-secondary">Share summary</button><button class="ds-button">${i('plus')}New challenge</button></header>
<div class="ds-stats"><section class="ds-panel"><p class="ds-muted">Joined in</p><strong>52 of 64</strong><span class="ds-up">4 more than last week</span></section><section class="ds-panel"><p class="ds-muted">Active on a typical day</p><strong>68%</strong><span class="ds-up">Up 6 points</span></section><section class="ds-panel"><p class="ds-muted">Habits logged</p><strong>391</strong><span class="ds-muted">Walking came first</span></section></div>
<div class="ds-split"><section class="ds-panel"><h3>People active each day</h3><svg class="ds-chart ds-heat" viewBox="0 0 373 215" role="img" aria-label="Thursday was the most active day with 47 of 64 people. Design took part most, with 11 of 12 people on Thursday.">${days.map((d, n) => `<text x="${125.5 + n * 55.5}" y="12" text-anchor="middle">${d}</text>`).join('')}${teams.map(([team, size, counts], r) => `<text class="ds-team" x="0" y="${38 + r * 41}">${team}</text><text x="0" y="${53 + r * 41}">${size} people</text>${counts.map((c, n) => `<rect class="bar-on" x="${100 + n * 55.5}" y="${22 + r * 41}" width="51" height="37" rx="9" fill-opacity="${(0.08 + (c / size - 0.5) * 0.76).toFixed(2)}"/><text class="ds-team" x="${125.5 + n * 55.5}" y="${45 + r * 41}" text-anchor="middle">${c}</text>`).join('')}`).join('')}<text x="0" y="207">All teams</text>${days.map((_, n) => `<text class="ds-team" x="${125.5 + n * 55.5}" y="207" text-anchor="middle">${teams.reduce((sum, t) => sum + t[2][n], 0)}</text>`).join('')}</svg></section>
<section class="ds-panel"><h3>June walking challenge</h3><div class="ds-goal"><svg viewBox="0 0 120 120" role="img" aria-label="64% of the shared step goal reached"><circle cx="60" cy="60" r="54"/><circle class="ds-done" cx="60" cy="60" r="54" pathLength="100" stroke-dasharray="64 100" transform="rotate(-90 60 60)"/><text x="60" y="68" text-anchor="middle">64%</text></svg><p>3.2 million<small>of 5 million steps</small></p></div><ul class="ds-feed"><li><span class="ds-tile">${i('calendar')}</span><div>11 days left<small>Ends 30 June</small></div></li><li><span class="ds-tile">${i('footprints')}</span><div>Lunch walk<small>Monday at 12:30</small></div><span>9 going</span></li></ul></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Members</h2><label class="ds-search">${i('search')}<input placeholder="Search members" aria-label="Search members"></label><select class="ds-select ds-filter" aria-label="Team"><option>All teams</option>${teams.map(([team]) => `<option>${team}</option>`).join('')}</select><button class="ds-button">${i('plus')}Invite people</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Member</th><th>Team</th><th>Main habit</th><th>Days this week</th><th>Status</th></tr></thead><tbody>${rows.map(([name, initials, team, icon, habit, week, status, tone]) => `<tr><td><span class="ds-person"><span class="ds-avatar">${initials}</span><b>${name}</b></span></td><td>${team}</td><td><span class="ds-habit">${i(icon)}${habit}</span></td><td><span class="ds-week"><svg viewBox="0 0 66 10" aria-hidden="true">${[...week].map((d, n) => `<rect${d === '1' ? ' class="ds-done"' : ''} x="${n * 14}" width="10" height="10" rx="3"/>`).join('')}</svg>${[...week].filter((d) => d === '1').length} of 5</span></td><td><span class="ds-status${tone && ' ds-status-' + tone}">${status}</span></td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 64 members</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Grow at your own pace</h2><p class="ds-muted">Prices are per person, per month. You only pay for people who join.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per person</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Program settings</h2><p class="ds-muted">These apply to all 64 members. Anyone can turn off their own reminders.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Daily reminder</b><span class="ds-muted">One gentle message on working days</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Reminder time</b><span class="ds-muted">Sent in each member’s own time zone</span></span><select class="ds-select"><option>08:00</option><option>09:00</option><option>12:00</option></select></label><label class="ds-setting"><span><b>Pause for people on a break</b><span class="ds-muted">Stop reminders after this many quiet days</span></span><select class="ds-select"><option>5 days</option><option>10 days</option></select></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Private habits</b><span class="ds-muted">Let members hide a habit from the program team</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Weekly summary</b><span class="ds-muted">Email team totals to everyone on Friday afternoon</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<footer class="ds-savebar"><span class="ds-muted">You have unsaved changes</span><button class="ds-button ds-button-secondary">Discard</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1612,
    html: () => `<div class="ds-page ds-grove"><header class="ds-top"><span>Grove</span><a href="#">Habits</a><a href="#">For teams</a><a href="#">Pricing</a><a href="#">Sign in</a></header>
<section class="ds-gv-breath"><h1>Take fourteen seconds before the next meeting</h1><svg viewBox="0 0 960 440" role="img" aria-label="A breathing exercise. Breathe in for 4 seconds, hold for 4 and breathe out for 6."><path class="ds-gv-hill" d="${curve}V440H-34z"/><path class="ds-gv-stem" d="${curve}"/>${vine.map(([x, y], n) => leaf(x, y, 0.24 + breath[n] * 0.6, (n - 5.5) * 5, n % 2 ? 'b' : '')).join('')}${vine.map(([x, y], n) => `<text class="ds-gv-count" x="${Math.round(x)}" y="${Math.round(y) + 32}" text-anchor="middle">${n < 4 ? n + 1 : n < 8 ? n - 3 : n - 7}</text>`).join('')}<text x="206" y="408">Breathe in</text><text x="410" y="408">Hold</text><text x="650" y="408">Breathe out</text></svg></section>
<section class="ds-gv-hour"><h2>One hour a day, away from the screen</h2><p>Pick up to three habits. Grove finds the gaps in your calendar and keeps them free.</p><a class="ds-button" href="#">Choose your habits</a><ul><li><b>Ten quiet minutes</b>10:50</li><li><b>Morning walk</b>20 minutes, 08:10</li><li><b>Lunch outside</b>30 minutes, 12:30</li></ul></section>
<section class="ds-gv-share"><svg viewBox="0 0 300 460" aria-hidden="true"><g transform="translate(60 480)">${fern(520, 130)}</g></svg><div><h2>You choose what colleagues can see</h2><dl><div><dt>Morning walk</dt><dd>Shared with your team</dd></div><div><dt>Lunch outside</dt><dd>Shared with your team</dd></div><div class="ds-gv-own"><dt>Ten quiet minutes</dt><dd>Only you</dd></div></dl></div></section></div>`,
  },
  Creative: {
    name: 'FieldGuide',
    summary: 'A field guide plate of five plants to find on a lunch walk.',
    height: 900,
    html: () =>
      `<div class="ds-page ds-grove ds-gv-plate"><h1>Five plants on the lunch walk</h1><svg viewBox="0 0 960 660" role="img" aria-label="Drawings of a male fern, a field horsetail, a foxglove, a dandelion and white clover">${guide.map(([, , , root, art]) => `<g transform="translate(${root})">${art}</g>`).join('')}</svg><ol>${guide.map(([name, latin, note]) => `<li><b>${name}</b><i>${latin}</i><p>${note}</p></li>`).join('')}</ol></div>`,
  },
  css: `.ds-heat .ds-team { fill: var(--foreground); font-size: 13px; font-weight: 500; }
.ds-goal { display: flex; align-items: center; gap: 16px; margin: 16px 0 10px; }
.ds-goal svg { width: 104px; height: 104px; flex: none; fill: none; stroke: var(--accent-soft); stroke-width: 12; }
.ds-goal .ds-done { stroke: var(--accent); stroke-linecap: round; }
.ds-goal text { fill: var(--foreground); stroke: none; font: 600 24px var(--font-heading); letter-spacing: -.03em; }
.ds-goal p { font: 600 16px/22px var(--font-body); }
.ds-goal small { display: block; color: var(--muted); font: 400 13px/18px var(--font-body); }
.ds-habit, .ds-week { display: flex; align-items: center; gap: 9px; white-space: nowrap; }
.ds-habit .ds-icon { width: 18px; height: 18px; color: var(--accent); }
.ds-week svg { width: 66px; height: 10px; fill: color-mix(in srgb, var(--muted) 28%, var(--surface)); }
.ds-week .ds-done { fill: var(--accent); }
.ds-filter { min-width: 150px; }
.ds-grove { --gv-b: color-mix(in srgb, var(--accent) 62%, var(--background)); }
.ds-grove svg { display: block; overflow: hidden; }
.ds-gv-leaf { fill: var(--accent); }
.ds-gv-leaf-b { fill: var(--gv-b); }
.ds-gv-stem { fill: none; stroke: var(--foreground); stroke-width: 3; stroke-linecap: round; }
.ds-gv-stem-thick { stroke: var(--gv-b); stroke-width: 8; }
.ds-gv-ink { fill: var(--foreground); }
.ds-gv-hill { fill: var(--accent-soft); }
.ds-gv-breath h1 { width: 720px; padding: 48px 0 0 48px; font-size: 64px; line-height: 68px; }
.ds-gv-breath text { fill: var(--on-accent-soft); font: 600 24px var(--font-heading); letter-spacing: -.02em; text-anchor: middle; }
.ds-gv-breath .ds-gv-count { font: 500 16px var(--font-body); letter-spacing: 0; }
.ds-grove h2 { font-size: 40px; line-height: 46px; }
.ds-gv-hour { position: relative; height: 448px; padding: 80px 0 0 48px; }
.ds-gv-hour h2, .ds-gv-hour p { width: 380px; }
.ds-gv-hour p { margin: 20px 0 32px; color: var(--muted); font-size: 18px; line-height: 28px; }
.ds-gv-hour li { position: absolute; display: grid; place-content: center; text-align: center; font-size: 16px; line-height: 24px; }
.ds-gv-hour li b { font: 600 20px/26px var(--font-heading); letter-spacing: -.02em; }
.ds-gv-hour li:nth-child(1) { left: 604px; top: 64px; width: 214px; height: 92px; border-radius: 48% 52% 46% 54% / 58% 54% 46% 42%; background: var(--accent-soft); color: var(--on-accent-soft); transform: rotate(-3deg); }
.ds-gv-hour li:nth-child(2) { left: 548px; top: 154px; width: 312px; height: 126px; border-radius: 54% 46% 52% 48% / 52% 60% 40% 48%; background: color-mix(in srgb, var(--accent) 26%, var(--background)); }
.ds-gv-hour li:nth-child(3) { left: 500px; top: 276px; width: 404px; height: 146px; border-radius: 46% 54% 50% 50% / 56% 50% 50% 44%; background: var(--accent); color: var(--on-accent); }
.ds-gv-share { display: grid; grid-template-columns: 300px 1fr; gap: 64px; }
.ds-gv-share > div { padding: 56px 48px 64px 0; }
.ds-gv-share dl { margin-top: 24px; }
.ds-gv-share dl > div { display: flex; justify-content: space-between; align-items: baseline; padding: 16px 0; border-bottom: 1px solid var(--border); }
.ds-gv-share dt { font: 600 20px/28px var(--font-heading); letter-spacing: -.02em; }
.ds-gv-share dd { color: var(--muted); }
.ds-gv-share .ds-gv-own dd { color: var(--on-accent-soft); font-weight: 600; }
.ds-gv-plate { height: 900px; }
.ds-gv-plate h1 { position: absolute; left: 48px; top: 40px; width: 420px; font-size: 64px; line-height: 64px; }
.ds-gv-plate svg { position: absolute; left: 0; top: 112px; width: 960px; height: 660px; }
.ds-gv-plate ol { position: absolute; left: 48px; right: 48px; bottom: 40px; display: grid; grid-template-columns: repeat(5, 1fr); gap: 16px; padding-top: 16px; border-top: 3px solid var(--foreground); }
.ds-gv-plate li { font-size: 14px; line-height: 20px; }
.ds-gv-plate li b { display: block; font: 600 20px/24px var(--font-heading); letter-spacing: -.02em; }
.ds-gv-plate li i { color: var(--muted); }
.ds-gv-plate li p { margin-top: 8px; }
.ds-gv-bell { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 2; }
.ds-gv-lip { fill: var(--accent); }
.ds-gv-hair { fill: none; stroke: var(--accent); stroke-width: 1.5; stroke-linecap: round; }
.ds-gv-whorl { fill: none; stroke: var(--accent); stroke-width: 3; stroke-linecap: round; }
.ds-gv-vein { fill: none; stroke: var(--accent-soft); stroke-width: 3; }
`,
}
