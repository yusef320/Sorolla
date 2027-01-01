import type { Screens } from './screens'

const rows = [
  ['Sort support tickets', 'Triage', 'New ticket', '16:20', 'Running', '', '12 s', '€0.02'],
  ['Review pull requests', 'Reviewer', 'Schedule', '16:18', 'Running', '', '2 min 4 s', '€0.21'],
  ['Draft release notes', 'Writer', 'Noa Berg', '16:16', 'Needs approval', 'new', '6 s', '€0.06'],
  ['Index repository', 'Librarian', 'Push to main', '16:12', 'Finished', 'good', '18 s', '€0.04'],
  ['Update dependencies', 'Maintainer', 'Schedule', '16:09', 'Failed', 'bad', '1 min 32 s', '€0.13'],
]
// Hour, finished runs, and runs that failed, are running or wait for a person.
const hours: [string, number, number][] = [
  ['08', 6, 0],
  ['09', 10, 1],
  ['10', 14, 0],
  ['11', 8, 1],
  ['12', 7, 0],
  ['13', 12, 0],
  ['14', 14, 1],
  ['15', 12, 1],
  ['16', 5, 4],
]
const plans = [
  [
    'Solo',
    '€0',
    'For one person trying out agents',
    'Start free',
    ['200 runs a month', '2 agents', 'Logs kept for 7 days'],
  ],
  [
    'Team',
    '€40',
    'For teams that run agents every day',
    'Try Team',
    ['5,000 runs a month', 'Unlimited agents', 'Approvals and spend limits', 'Logs kept for 30 days'],
  ],
  [
    'Scale',
    '€190',
    'For companies with their own models',
    'Talk to sales',
    ['50,000 runs a month', 'Bring your own model', 'Audit log and single sign-on'],
  ],
] as const

// One finished run, in seconds from 16:18:10. Children sit inside their parent.
const spans: [name: string, start: number, seconds: number, kind: '' | 'child' | 'wait'][] = [
  ['Read 14 pull requests', 0, 18, ''],
  ['Run the test suite', 18, 70, ''],
  ['Unit tests', 18, 22, 'child'],
  ['Browser tests', 40, 48, 'child'],
  ['Draft 14 comments', 88, 56, ''],
  ['Wait for Noa Berg', 144, 200, 'wait'],
  ['Post 13 comments', 344, 4, ''],
]
const length = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`)
const share = (s: number) => ((s / 348) * 100).toFixed(2) + '%'
// A circle that starts at nine o'clock, so text reads across its upper half.
const ring = (r: number) => `M${655 - r} 500a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0`
const planet = (r: number, degrees: number, size: number) => {
  const a = (degrees * Math.PI) / 180
  return `<circle class="ds-ob-planet" cx="${Math.round(655 + Math.cos(a) * r)}" cy="${Math.round(500 + Math.sin(a) * r)}" r="${size}"/>`
}

export const orbit: Screens = {
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('command')}Orbit</div><a href="#" aria-current="page">${i('activity')}Today</a><a href="#">${i('zap')}Runs<span class="ds-count">96</span></a><a href="#">${i('bell')}Approvals<span class="ds-count">3</span></a><a href="#">${i('cpu')}Agents</a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">NB</span><span>Noa Berg<small>Platform team</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>Today</h2><label class="ds-search ds-task">${i('sparkles')}<input placeholder="Describe a task for an agent" aria-label="Task"></label><button class="ds-button">${i('zap')}Run task</button></header>
<div class="ds-stats"><section class="ds-panel"><p class="ds-muted">Finished</p><strong>88 of 96</strong><span class="ds-muted">2 running, 3 failed</span></section><section class="ds-panel"><p class="ds-muted">Needs approval</p><strong>3 runs</strong><span class="ds-muted">Oldest since 14:36</span></section><section class="ds-panel"><p class="ds-muted">Spend</p><strong>€11.52</strong><span class="ds-muted">Daily limit €25.00</span></section></div>
<div class="ds-split"><section class="ds-panel"><h3>Runs by hour</h3><svg class="ds-chart ds-runs" viewBox="0 0 373 215" role="img" aria-label="96 runs since 08:00, 88 finished. The busiest hour was 14:00 with 15 runs. Four of the eight unfinished runs started after 16:00."><path class="grid" d="M0 170.5h373"/>${hours.map(([h, done, open], n) => `<rect class="bar-on" x="${n * 42.5}" y="${170 - done * 9.4}" width="33" height="${done * 9.4}" rx="3"/>${open ? `<rect class="ds-open" x="${n * 42.5 + 0.75}" y="${170 - (done + open) * 9.4 - 1.25}" width="31.5" height="${open * 9.4 - 1.5}" rx="3"/>` : ''}<text class="ds-value" x="${n * 42.5 + 16.5}" y="${162 - (done + open) * 9.4}" text-anchor="middle">${done + open}</text><text x="${n * 42.5 + 16.5}" y="188" text-anchor="middle">${h}</text>`).join('')}<rect class="bar-on" y="203" width="11" height="11" rx="3"/><text x="18" y="213">Finished, 88</text><rect class="ds-open" x="108.75" y="203.75" width="9.5" height="9.5" rx="2"/><text x="126" y="213">Failed, running or waiting, 8</text></svg></section>
<section class="ds-panel"><h3>Review pull requests</h3><p class="ds-muted">Running for 2 min 4 s</p><ol class="ds-steps"><li>${i('check')}<div>Read 14 pull requests<small>Finished in 18 s</small></div></li><li>${i('check')}<div>Run the test suite<small>Finished in 1 min 10 s</small></div></li><li aria-current="step">${i('cpu')}<div>Draft comments<small>9 of 14 written</small><progress max="14" value="9" aria-label="Comments written"></progress></div></li><li class="ds-next">${i('user')}<div>Post comments<small>Needs your approval</small></div></li></ol></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Runs today</h2><label class="ds-search">${i('search')}<input placeholder="Search runs" aria-label="Search runs"></label><select class="ds-select ds-filter" aria-label="Status"><option>Any status</option><option>Running</option><option>Needs approval</option><option>Failed</option></select><button class="ds-button">${i('zap')}Run task</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Task</th><th>Started by</th><th>Status</th><th class="ds-end">Started</th><th class="ds-end">Duration</th><th class="ds-end">Cost</th></tr></thead><tbody>${rows.map(([task, agent, by, start, status, tone, time, cost]) => `<tr><td><b>${task}</b><small class="ds-sub">${agent}</small></td><td>${by}</td><td><span class="ds-status${tone && ' ds-status-' + tone}">${status}</span></td><td class="ds-end">${start}</td><td class="ds-end">${time}</td><td class="ds-end">${cost}</td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 96 runs, €11.52 in total</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Pay for the runs you need</h2><p class="ds-muted">Prices are per month for the whole workspace. Model costs are billed separately.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per month</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Agent settings</h2><p class="ds-muted">These apply to every agent in the Platform team workspace.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Ask before posting</b><span class="ds-muted">A person approves comments, emails and merges</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Retry failed runs</b><span class="ds-muted">Try once more, then notify whoever started the run</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Daily spend limit</b><span class="ds-muted">New runs wait until midnight once this is reached</span></span><select class="ds-select"><option>€25.00</option><option>€50.00</option><option>€100.00</option></select></label><label class="ds-setting"><span><b>Default model</b><span class="ds-muted">Used when an agent has no model of its own</span></span><select class="ds-select"><option>Balanced</option><option>Fast</option><option>Thorough</option></select></label><label class="ds-setting"><span><b>Keep run logs</b><span class="ds-muted">Older logs are deleted and cannot be restored</span></span><select class="ds-select"><option>30 days</option><option>7 days</option></select></label></section>
<footer class="ds-savebar"><span class="ds-muted">You have unsaved changes</span><button class="ds-button ds-button-secondary">Discard</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1522,
    html: () => `<div class="ds-page ds-orbit"><header class="ds-top"><span>Orbit</span><a href="#">Agents</a><a href="#">Models</a><a href="#">Pricing</a><a href="#">Sign in</a></header>
<section class="ds-ob-hero"><h1>Read every step an agent took before you let it finish</h1><p>Orbit runs agents on your repositories and support inbox. Each run keeps its trace, and anything other people will see waits for a person.</p><a class="ds-button" href="#">Run your first agent</a></section>
<figure class="ds-ob-trace" aria-label="Trace of a Review pull requests run that took 5 min 48 s, of which 3 min 20 s was spent waiting for approval"><header><b>Review pull requests</b><span>Monday, 16:18</span><span>€0.24</span><span>5 min 48 s</span></header>
<div class="ds-ob-axis"><span></span><div>${[0, 1, 2, 3, 4, 5].map((m) => `<i style="left:${share(m * 60)}">${m ? m + ' min' : '0'}</i>`).join('')}</div></div>
<ol>${spans.map(([name, start, seconds, kind]) => `<li${kind && ` class="ds-ob-${kind}"`}><span>${name}</span><div><i style="left:${share(start)};width:${share(seconds)}"></i></div><b>${length(seconds)}</b></li>`).join('')}</ol>
<div class="ds-ob-detail"><div class="ds-ob-diff"><p>Pull request 318, webhooks/retry.ts</p><code><del>while (!sent) await post(event)</del><ins>for (let n = 0; n &lt; 5 &amp;&amp; !sent; n++) await post(event)</ins></code></div><div class="ds-ob-note"><p>The old loop never gives up, so one dead endpoint would block the queue. Five tries matches the limit in your style guide.</p><p>Noa approved 13 comments and deleted 1 at 16:23.</p></div></div></figure>
<section class="ds-ob-job"><h2>An agent is a paragraph you write</h2><p>Every weekday at <mark>16:18</mark>, read the open pull requests in <mark>web</mark> and run the test suite on each one. Draft a comment on anything that breaks our <mark>style guide</mark>. Ask <mark>Noa</mark> before you post.</p></section></div>`,
  },
  Creative: {
    name: 'LaunchPoster',
    summary: 'A launch poster where each agent travels its own orbit around the name.',
    height: 880,
    html: () => `<div class="ds-page ds-orbit ds-ob-poster"><svg viewBox="0 0 960 880" role="img" aria-label="Orbit 3, out on Thursday 21 January 2027"><defs><clipPath id="ds-ob-disc"><circle cx="655" cy="500" r="290"/></clipPath><path id="ds-ob-r1" d="${ring(350)}"/><path id="ds-ob-r2" d="${ring(406)}"/><path id="ds-ob-r3" d="${ring(460)}"/></defs><circle class="ds-ob-sun" cx="655" cy="500" r="290"/><g class="ds-ob-rings"><use href="#ds-ob-r1"/><use href="#ds-ob-r2"/><use href="#ds-ob-r3"/></g>
<g class="ds-ob-along"><text dy="-11"><textPath href="#ds-ob-r1" startOffset="17%">Triage sorts each ticket as it arrives</textPath></text><text dy="-11"><textPath href="#ds-ob-r2" startOffset="9%">Reviewer reads the pull requests at 16:18</textPath></text><text dy="-11"><textPath href="#ds-ob-r3" startOffset="22%">Librarian indexes every push to main</textPath></text></g>
<g class="ds-ob-word"><text x="30" y="604">Or<tspan dx="9">bit 3</tspan></text></g><g class="ds-ob-word ds-ob-word-in" clip-path="url(#ds-ob-disc)"><text x="30" y="604">Or<tspan dx="9">bit 3</tspan></text></g>${planet(350, 128, 15)}${planet(406, 196, 24)}${planet(460, 225, 14)}${planet(460, 139, 46)}</svg><p>Out on Thursday<br>21 January 2027</p></div>`,
  },
  css: `.ds-main .ds-task { flex: 1; max-width: 330px; }
.ds-runs .ds-open { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 1.5; }
.ds-runs .ds-value { fill: var(--foreground); font-weight: 500; }
.ds-main .ds-steps { display: grid; gap: 14px; margin: 14px 0 0; padding: 0; list-style: none; font: 500 14px/19px var(--font-body); }
.ds-steps li { display: flex; gap: 11px; }
.ds-steps li > div { flex: 1; }
.ds-steps small { display: block; color: var(--muted); font: 400 12px/17px var(--font-body); }
.ds-steps .ds-icon { width: 18px; height: 18px; margin-top: 1px; color: var(--accent); }
.ds-steps .ds-next, .ds-steps .ds-next .ds-icon { color: var(--muted); }
.ds-steps progress { display: block; appearance: none; width: 100%; height: 6px; margin-top: 7px; border: 0; border-radius: 3px; overflow: hidden; background: var(--surface-muted); }
.ds-steps progress::-webkit-progress-bar { background: var(--surface-muted); }
.ds-steps progress::-webkit-progress-value { border-radius: 3px; background: var(--accent); }
.ds-steps progress::-moz-progress-bar { border-radius: 3px; background: var(--accent); }
.ds-sub { display: block; color: var(--muted); font: 400 12px/16px var(--font-body); }
.ds-filter { min-width: 150px; }
.ds-ob-hero { display: grid; grid-template-columns: 1fr auto; column-gap: 48px; align-items: end; padding: 32px 48px 48px; }
.ds-ob-hero h1 { grid-column: 1 / -1; font-size: 84px; line-height: 82px; letter-spacing: -.05em; }
.ds-ob-hero p { max-width: 520px; margin-top: 32px; color: var(--muted); font-size: 18px; line-height: 26px; }
.ds-ob-trace { margin-left: 48px; border: 1px solid var(--border); border-right: 0; border-radius: 12px 0 0 12px; background: var(--surface); font: 400 14px/20px var(--font-body); font-variant-numeric: tabular-nums; }
.ds-ob-trace header { display: flex; gap: 32px; padding: 16px 48px 16px 20px; border-bottom: 1px solid var(--border); }
.ds-ob-trace header b { margin-right: auto; font-weight: 500; }
.ds-ob-trace header span { color: var(--muted); }
.ds-ob-axis, .ds-ob-trace li { display: grid; grid-template-columns: 200px 1fr 88px; column-gap: 16px; align-items: center; height: 38px; padding: 0 48px 0 20px; }
.ds-ob-axis > div, .ds-ob-trace li > div { position: relative; height: 100%; }
.ds-ob-axis i { position: absolute; top: 12px; color: var(--muted); font: 400 12px/16px var(--font-body); }
.ds-ob-trace li > div { background: repeating-linear-gradient(90deg, var(--border) 0 1px, transparent 1px 17.2414%); }
.ds-ob-trace li i { position: absolute; top: 11px; height: 16px; min-width: 4px; border-radius: 3px; background: var(--accent); }
.ds-ob-trace li b { font-weight: 400; text-align: right; }
.ds-ob-child > span { padding-left: 20px; color: var(--muted); }
.ds-ob-trace .ds-ob-child i { background: color-mix(in srgb, var(--accent) 45%, var(--surface)); }
.ds-ob-trace .ds-ob-wait { background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-ob-trace .ds-ob-wait i { background: none; box-shadow: inset 0 0 0 2px var(--accent); }
.ds-ob-detail { display: grid; grid-template-columns: 1fr 300px; margin-top: 12px; border-top: 1px solid var(--border); }
.ds-ob-diff { padding: 20px 20px 24px; border-right: 1px solid var(--border); }
.ds-ob-diff p { margin-bottom: 12px; color: var(--muted); }
.ds-ob-diff code { display: grid; gap: 4px; font: 400 15px/22px ui-monospace, Menlo, monospace; }
.ds-ob-diff :is(del, ins) { padding: 6px 12px; border-radius: 4px; text-decoration: none; }
.ds-ob-diff del { background: color-mix(in srgb, var(--danger) 14%, var(--surface)); color: var(--danger); }
.ds-ob-diff ins { background: color-mix(in srgb, var(--success) 14%, var(--surface)); color: var(--success); }
.ds-ob-note { display: grid; gap: 12px; align-content: start; padding: 20px 48px 24px 20px; }
.ds-ob-note p + p { color: var(--muted); }
.ds-ob-job { padding: 64px 48px; }
.ds-ob-job h2 { font-size: 24px; line-height: 30px; letter-spacing: -.02em; }
.ds-ob-job mark { background: none; color: var(--accent); }
.ds-ob-poster { height: 880px; background: var(--accent); color: var(--on-accent); }
.ds-ob-poster svg { display: block; }
.ds-ob-sun, .ds-ob-planet, .ds-ob-word, .ds-ob-along { fill: var(--on-accent); }
.ds-ob-rings { fill: none; stroke: var(--on-accent); stroke-width: 1.5; }
.ds-ob-word { font: 500 272px var(--font-heading); letter-spacing: -.03em; }
.ds-ob-word-in { fill: var(--accent); }
.ds-ob-planet { stroke: var(--accent); stroke-width: 8; }
.ds-ob-along { font: 500 20px var(--font-body); }
.ds-ob-poster p { position: absolute; left: 48px; top: 40px; font: 500 32px/38px var(--font-heading); letter-spacing: -.03em; }
.ds-ob-job p { margin-top: 20px; font: 500 46px/56px var(--font-heading); letter-spacing: -.035em; text-wrap: pretty; }
`,
}
