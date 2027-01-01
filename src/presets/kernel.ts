import type { Screens } from './screens'

const builds = [
  ['Cache route types between runs', '1843', 'main', 'Running', 'new', '0m 32s', 'Just now'],
  ['Release router 4.2.0', '1842', 'main', 'Passed', 'good', '1m 44s', '12 minutes ago'],
  ['Shorten the error page', '1841', 'error-page', 'Passed', 'good', '1m 46s', '48 minutes ago'],
  ['Match optional params', '1840', 'optional-params', 'Failed', 'bad', '0m 58s', '2 hours ago'],
  ['Drop the legacy matcher', '1839', 'main', 'Passed', 'good', '1m 49s', '3 hours ago'],
]
// Seconds for builds 1819 to 1842, the last 24 to finish. Build 1840 failed.
const seconds = [
  132, 128, 135, 130, 126, 131, 124, 127, 121, 125, 118, 122, 116, 119, 113, 117, 112, 114, 108, 111, 109,
  58, 106, 104,
]
const log = [
  ['Install', '14s'],
  ['Typecheck', '21s'],
  ['Test, 412 passed', '42s'],
  ['Bundle, 18 kB', '9s'],
  ['Publish 4.2.0', '18s'],
]
const plans = [
  [
    'Open source',
    '€0',
    'For anyone with a public package',
    'Start free',
    ['Unlimited public packages', '2 builds at a time', 'Community support'],
  ],
  [
    'Team',
    '€32',
    'For teams shipping private packages',
    'Try Team',
    ['Unlimited private packages', '10 builds at a time', 'Preview deployments', '90 days of logs'],
  ],
  [
    'Organization',
    '€140',
    'For companies with their own rules',
    'Talk to us',
    ['Your own build machines', 'Single sign-on', 'Audit log export'],
  ],
] as const

// The poster sets "4.2" in its own source code. Each numeral is a list of
// strokes, and a character belongs to it when it sits close to one of them.
const strokes = [
  [320, 62, 62, 462, 420, 462],
  [320, 62, 320, 658],
  [500, 656, 502, 656],
  [
    ...Array.from({ length: 13 }, (_, n) => (195 + n * 17) * (Math.PI / 180)).flatMap((a) => [
      746 + 142 * Math.cos(a),
      210 + 148 * Math.sin(a),
    ]),
    620,
    656,
    900,
    656,
  ],
]
const near = (x: number, y: number) =>
  strokes.some((s) => {
    for (let n = 0; n + 3 < s.length; n += 2) {
      const [ax, ay, dx, dy] = [s[n], s[n + 1], s[n + 2] - s[n], s[n + 3] - s[n + 1]]
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
      if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < 47) return true
    }
    return false
  })
const source = "route({path:'/users/:id',params:{id:number},load:({id})=>db.users.find(id)})"
const poster = Array.from({ length: 45 }, (_, row) => {
  let line = ''
  let on = false
  for (let col = 0; col < 96; col++) {
    const next = near(col * 10 + 5, row * 16 + 8)
    if (next !== on) line += next ? '<b>' : '</b>'
    line += next ? source[(row * 96 + col) % source.length].replace('>', '&gt;') : '/'
    on = next
  }
  return on ? line + '</b>' : line
}).join('\n')

export const kernel: Screens = {
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('terminal')}Kernel</div><a href="#" aria-current="page">${i('package')}Packages<span class="ds-count">6</span></a><a href="#">${i('activity')}Builds</a><a href="#">${i('git-branch')}Deployments</a><a href="#">${i('book-open')}Docs</a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">DW</span><span>Dana Whitlock<small>Maintainer</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>@kernel/router</h2><button class="ds-button ds-button-secondary">${i('copy')}Copy install</button><button class="ds-button">${i('zap')}Deploy</button></header>
<div class="ds-stats"><section class="ds-panel"><p class="ds-muted">Weekly installs</p><strong>48,120</strong><span class="ds-up">Up 6% on last week</span></section><section class="ds-panel"><p class="ds-muted">Median build</p><strong>1m 58s</strong><span class="ds-up">14s faster than last week</span></section><section class="ds-panel"><p class="ds-muted">Builds passed</p><strong>23 of 24</strong><span class="ds-down">1 failed today</span></section></div>
<div class="ds-split"><section class="ds-panel"><h3>Build time, last 24 builds</h3><svg class="ds-chart ds-builds" viewBox="0 0 372 224" role="img" aria-label="Build time fell from 2m 12s to 1m 44s over 24 builds. Build 1840 failed after 58 seconds"><path class="grid" d="M30 28h342M30 112h342M30 196h342"/><text x="0" y="32">2m</text><text x="0" y="116">1m</text><text x="0" y="200">0m</text>${seconds.map((s, n) => `<rect class="${s === 58 ? 'ds-bar-bad' : 'bar-on'}" x="${32 + n * 14.2}" y="${196 - s * 1.4}" width="10" height="${s * 1.4}" rx="2"/>`).join('')}<text x="32" y="219">1819</text><text x="335" y="219" text-anchor="middle" class="ds-bad-label">1840 failed</text></svg></section>
<section class="ds-panel ds-run"><h3>Build 1842</h3><p class="ds-muted">Passed in 1m 44s, 12 minutes ago</p><ol class="ds-log" aria-label="Build steps"><li>$ kernel release</li>${log.map(([step, time]) => `<li>${step}<span>${time}</span></li>`).join('')}</ol><button class="ds-button ds-button-secondary">${i('terminal')}Open full log</button></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Builds</h2><label class="ds-search">${i('search')}<input placeholder="Search builds" aria-label="Search builds"></label><button class="ds-button">${i('zap')}Run a build</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Commit</th><th>Branch</th><th>Status</th><th>Started</th><th class="ds-end">Time</th></tr></thead><tbody>${builds.map(([commit, id, branch, status, tone, time, started]) => `<tr><td><b>${commit}</b><small class="ds-id">Build ${id}</small></td><td><span class="ds-branch">${i('git-branch')}${branch}</span></td><td><span class="ds-status${tone && ' ds-status-' + tone}">${status}</span></td><td>${started}</td><td class="ds-end">${time}</td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 1,843 builds</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Free for open source</h2><p class="ds-muted">Pay per month when you need private packages or more builds at once.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per month</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Build settings</h2><p class="ds-muted">These apply to every build of @kernel/router.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Build command</b><span class="ds-muted">Runs from the root of the package</span></span><input class="ds-code" value="npm run build" spellcheck="false"></label><label class="ds-setting"><span><b>Node.js version</b><span class="ds-muted">Used for builds and deployments</span></span><select class="ds-select"><option>24</option><option>22</option></select></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Build pull requests</b><span class="ds-muted">Run every check before a branch can merge</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Cancel older builds</b><span class="ds-muted">Stop a running build when a newer commit arrives</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Publish from main</b><span class="ds-muted">Release a new version when its number changes</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<footer class="ds-savebar"><span class="ds-muted">You have unsaved changes</span><button class="ds-button ds-button-secondary">Discard</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1512,
    html: (
      i,
    ) => `<div class="ds-page ds-kn"><header class="ds-top"><span>Kernel</span><a href="#">Guides</a><a href="#">API</a><a href="#">Releases</a><a href="#">Source</a></header>
<section class="ds-kn-hero"><h1>npm add @kernel/router</h1><p>Adds typed routes to a Node.js server. It weighs 18 kB compressed and has an MIT license.</p><button class="ds-button">${i('copy')}Copy command</button></section>
<section class="ds-kn-code" aria-label="A route and its output"><div><h2>routes.ts</h2><ol><li><i>import</i> { route, number } <i>from</i> <q>@kernel/router</q></li><li></li><li><i>export const</i> user = route({</li><li>  path: <q>/users/:id</q>,</li><li class="ds-kn-line">  params: { id: number },</li><li>  load: ({ id }) =&gt; db.users.find(id),</li><li>})</li></ol></div>
<div class="ds-kn-out"><h2>Terminal</h2><pre><b>$ curl localhost:3000/users/42</b>
{ "id": 42, "name": "Ana" }

<b>$ curl localhost:3000/users/ana</b>
400 id must be a number
    routes.ts, line 5</pre></div></section>
<section class="ds-kn-docs"><h2>Docs</h2><ul>${[
      [
        'Guides',
        [
          ['Your first route', 'One file, one path, one response'],
          ['Params and queries', 'Parse and check them before your code runs'],
          ['Loading data', 'Run loaders side by side and cancel the slow ones'],
          ['Errors', 'Point the reader to the line that failed'],
        ],
      ],
      [
        'API',
        [
          ['route()', 'Declares a path and what it returns'],
          ['number, text, oneOf()', 'Checks for params and queries'],
          ['serve()', 'Starts the server and lists its routes'],
        ],
      ],
    ]
      .map(
        ([group, pages]) =>
          `<li><b>${group}</b><ul>${(pages as string[][]).map(([name, text]) => `<li><a href="#">${name}</a><span>${text}</span></li>`).join('')}</ul></li>`,
      )
      .join('')}</ul></section>
<section class="ds-kn-diff"><h2>Moving from 4.1 to 4.2</h2><p>Paths and params now live in one object. <code>npx kernel upgrade</code> rewrites the old form for you.</p><pre><del>- route('/users/:id', { id: number }, ({ id }) =&gt; db.users.find(id))</del><ins>+ route({ path: '/users/:id', params: { id: number }, load })</ins></pre></section></div>`,
  },
  Creative: {
    name: 'ReleasePoster',
    summary: 'A release poster that sets the version number in the source code it ships.',
    height: 900,
    html: () =>
      `<div class="ds-page ds-rp"><pre aria-hidden="true">${poster}</pre><footer><h1>Kernel router 4.2</h1><p>One object per route. Params are checked before your code runs, and errors name the line.</p><code>npm add @kernel/router@4.2.0</code></footer></div>`,
  },
  css: `.ds-chart.ds-builds { height: 224px; }
.ds-chart .ds-bar-bad { fill: var(--danger); }
.ds-chart .ds-bad-label { fill: var(--danger); }
.ds-run { display: flex; flex-direction: column; }
.ds-log { margin: 12px 0 auto; padding: 10px 12px; border-radius: var(--radius-control); background: var(--surface-muted); font: 400 12px/22px var(--font-heading); list-style: none; }
.ds-log li { display: flex; justify-content: space-between; }
.ds-log li:first-child, .ds-log span { color: var(--muted); }
.ds-id { display: block; color: var(--muted); font: 400 12px/16px var(--font-body); }
.ds-branch { display: flex; align-items: center; gap: 8px; font: 400 13px/20px var(--font-heading); }
.ds-branch .ds-icon { width: 16px; height: 16px; color: var(--muted); }
.ds-code { width: 190px; height: 40px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--surface); color: var(--foreground); font: 400 13px/20px var(--font-heading); }
.ds-code:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ds-kn-hero { display: grid; grid-template-columns: 1fr auto; gap: 24px 48px; align-items: center; padding: 32px 48px 48px; }
.ds-kn h1 { grid-column: 1 / -1; margin-left: -4px; font-size: 71px; line-height: 80px; white-space: nowrap; }
.ds-kn-hero p { width: 500px; color: var(--muted); font-size: 18px; line-height: 28px; }
.ds-kn-code { position: relative; height: 480px; padding: 32px 48px; background: var(--foreground); color: var(--background); }
.ds-kn-code h2 { font: 400 14px/20px var(--font-heading); letter-spacing: 0; opacity: .75; }
.ds-kn-code ol { margin: 16px -48px 0; font: 400 22px/38px var(--font-heading); letter-spacing: -.02em; white-space: pre; counter-reset: kn; }
.ds-kn-code li { height: 38px; padding: 0 48px; counter-increment: kn; }
.ds-kn-code li::before { content: counter(kn); display: inline-block; width: 40px; opacity: .6; }
.ds-kn-code i { font-style: normal; color: color-mix(in srgb, var(--accent) 45%, var(--background)); }
.ds-kn-code q { quotes: "'" "'"; color: color-mix(in srgb, var(--danger) 35%, var(--background)); }
.ds-kn-line { background: color-mix(in srgb, var(--accent) 45%, var(--foreground)); }
.ds-kn-out { position: absolute; right: 0; bottom: -64px; width: 520px; padding: 24px 32px 32px; background: var(--accent); color: var(--on-accent); }
.ds-kn-out pre { margin: 12px 0 0; font: 400 16px/26px var(--font-heading); letter-spacing: -.02em; }
.ds-kn-docs { display: grid; grid-template-columns: 200px 1fr; padding: 120px 48px 48px; }
.ds-kn-docs h2, .ds-kn-diff h2 { font-size: 28px; line-height: 34px; }
.ds-kn-docs > ul > li + li { margin-top: 24px; }
.ds-kn-docs b { font: 700 18px/32px var(--font-heading); }
.ds-kn-docs ul ul li { position: relative; display: grid; grid-template-columns: 264px 1fr; align-items: center; height: 34px; padding-left: 32px; }
.ds-kn-docs ul ul li::before { content: ""; position: absolute; left: 6px; top: 0; width: 16px; height: 17px; border: solid var(--muted); border-width: 0 0 1px 1px; }
.ds-kn-docs ul ul li:not(:last-child)::after { content: ""; position: absolute; left: 6px; top: 17px; height: 17px; border-left: 1px solid var(--muted); }
.ds-kn-docs a { justify-self: start; font: 400 16px/24px var(--font-heading); letter-spacing: -.02em; text-decoration-color: var(--accent); text-underline-offset: 4px; }
.ds-kn-docs span { color: var(--muted); font-size: 15px; }
.ds-kn-diff { display: grid; grid-template-columns: 1fr 1fr; gap: 24px 48px; padding: 48px 48px 0; background: var(--surface-muted); }
.ds-kn-diff code { font: 400 14px/20px var(--font-heading); color: var(--on-accent-soft); }
.ds-kn-diff pre { grid-column: 1 / -1; margin: 0 -48px; font: 400 18px/48px var(--font-heading); letter-spacing: -.02em; }
.ds-kn-diff :is(del, ins) { display: block; padding: 0 48px; text-decoration: none; }
.ds-kn-diff del { background: color-mix(in srgb, var(--danger) 14%, var(--surface)); color: var(--danger); }
.ds-kn-diff ins { background: color-mix(in srgb, var(--success) 16%, var(--surface)); color: var(--success); }
.ds-rp { height: 900px; background: var(--accent); color: var(--on-accent); }
.ds-rp pre { margin: 0; font: 400 16px/16px var(--font-heading); letter-spacing: .368px; color: color-mix(in srgb, var(--on-accent) 26%, var(--accent)); }
.ds-rp b { color: var(--on-accent); font-weight: 700; }
.ds-rp footer { display: grid; grid-template-columns: 1fr 384px; gap: 0 48px; height: 180px; align-content: center; padding: 0 40px; background: var(--foreground); color: var(--background); }
.ds-rp h1 { font-size: 40px; line-height: 44px; }
.ds-rp code { font: 400 16px/24px var(--font-heading); letter-spacing: -.02em; margin-top: 12px; }
.ds-rp footer p { text-wrap: pretty; grid-row: span 2; align-self: center; font-size: 17px; line-height: 26px; }
`,
}
