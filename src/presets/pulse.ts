import type { Screens } from './screens'

// Gym visits last week, Monday to Sunday, by the hour each block starts.
const visits: [string, number[]][] = [
  ['06:00', [14, 12, 15, 11, 13, 8, 0]],
  ['09:00', [8, 7, 9, 8, 6, 22, 18]],
  ['12:00', [10, 12, 11, 13, 9, 16, 12]],
  ['15:00', [6, 5, 7, 6, 8, 9, 5]],
  ['18:00', [24, 28, 26, 27, 19, 8, 4]],
  ['20:00', [15, 17, 16, 18, 10, 4, 0]],
]
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const athletes = [
  ['Lena Vogt', 'LV', 'Half marathon', 'Week 7 of 12', 4, 4, '4:52 per km', 'New best', 'good'],
  ['Marcus Bell', 'MB', 'Strength base', 'Week 3 of 8', 2, 3, '120 kg squat', 'On plan', ''],
  ['Sofia Reyes', 'SR', '10 km under 45', 'Week 5 of 10', 3, 4, '4:38 per km', 'On plan', ''],
  ['Jonas Eke', 'JE', 'Return from injury', 'Week 2 of 6', 0, 3, '5:40 per km', 'Missed two', 'bad'],
  ['Aiko Mori', 'AM', 'Triathlon sprint', 'Week 9 of 16', 3, 5, '1:52 per 100 m', 'On plan', ''],
] as const
const plans = [
  [
    'Solo',
    '€19',
    '15 athletes. One coach, working alone.',
    'Start with Solo',
    ['Training plans', 'Session calendar', 'Athlete app'],
  ],
  [
    'Studio',
    '€59',
    '150 athletes. A gym with group sessions.',
    'Start with Studio',
    ['5 coaches', 'Bookings and waitlists', 'Heart rate zones', 'Missed session alerts'],
  ],
  [
    'Club',
    '€149',
    '1,000 athletes. Several gyms, one team.',
    'Talk to us',
    ['Unlimited coaches', 'Reports for each gym', 'Your logo in the app'],
  ],
] as const

// Six 800 meter rounds as a heart rate profile, and the climb of Sunday's run.
const rounds = Array.from(
  { length: 6 },
  (_, n) => `l16 -${92 + n * 8} 76 -${10 + n} 18 ${86 + n * 8} 50 ${16 + n}`,
).join('')
const lanes = [
  ['Start at Pier 4, finish on the old track', ''],
  ['Water at 5, 10 and 15 km', ''],
  ['€28 to enter, 600 places', ''],
  ['Sunday 17 May, 08:30', 'on'],
  ['Register by Friday 8 May', ''],
]

export const pulse: Screens = {
  css: `:is(.ds-screen, .ds-main) h2 { position: relative; top: 4px; font-size: 36px; }
.ds-screen .ds-head div h2 { top: 0; }
.ds-brand { font-size: 26px; letter-spacing: 0; }
.ds-brand .ds-icon { position: relative; top: -2px; }
.ds-stats strong { font-size: 38px; line-height: 38px; margin: 6px 0 -2px; }
.ds-plan strong { font-size: 52px; }
.ds-main .ds-split { grid-template-columns: 1.35fr 1fr; }
.ds-main .ds-chart { height: 228px; }
.ds-chart .heat { fill: var(--accent); }
.ds-chart .none { fill: var(--surface-muted); }
.ds-chart .count { fill: var(--foreground); font-weight: 500; }
.ds-chart .peak { fill: var(--on-accent); font-weight: 700; }
.ds-fill { display: flex; align-items: center; gap: 16px; margin: 12px 0 6px; }
.ds-ring { width: 72px; height: 72px; flex: none; fill: none; stroke: var(--surface-muted); stroke-width: 9; }
.ds-ring .on { stroke: var(--accent); stroke-linecap: round; }
.ds-ring text { fill: var(--foreground); stroke: none; font: var(--ds-weight) 25px var(--font-heading); text-anchor: middle; }
.ds-fill b { display: block; color: var(--foreground); font: 600 15px/21px var(--font-body); }
.ds-main .ds-feed li { padding: 8px 0; }
.ds-main .ds-feed li:last-child { padding-bottom: 0; }
.ds-feed time { width: 42px; flex: none; color: var(--muted); font-variant-numeric: tabular-nums; }
.ds-table td small { display: block; color: var(--muted); font: 400 13px/18px var(--font-body); }
.ds-done { display: flex; align-items: center; gap: 10px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ds-done progress { appearance: none; width: 64px; height: 7px; border: 0; border-radius: 4px; overflow: hidden; background: var(--surface-muted); }
.ds-done progress::-webkit-progress-bar { background: var(--surface-muted); }
.ds-done progress::-webkit-progress-value { background: var(--accent); }
.ds-done progress::-moz-progress-bar { background: var(--accent); }
.ds-week { height: 1486px; }
.ds-w-open { display: grid; grid-template-columns: 1fr auto; align-items: end; column-gap: 48px; row-gap: 24px; padding: 32px 48px 40px; }
.ds-week h1 { grid-column: 1 / -1; font-size: 164px; line-height: 136px; }
.ds-w-open p { max-width: 520px; font-size: 18px; line-height: 27px; }
.ds-w-days { display: grid; grid-template-columns: 336px 240px 384px; }
.ds-w-days article { position: relative; display: flex; align-items: center; gap: 24px; padding: 0 48px 0 24px; border-top: 1px solid var(--border); overflow: hidden; }
.ds-w-days h2 { position: relative; flex: none; align-self: start; width: 64px; padding-top: 20px; font: 500 16px/24px var(--font-body); letter-spacing: 0; }
.ds-w-days strong { position: relative; flex: none; font-family: var(--font-heading); font-weight: 700; line-height: .8; white-space: nowrap; transform: translateY(.14em); }
.ds-w-days p { position: relative; margin-left: auto; width: 264px; }
.ds-w-days :is(.ds-w-mon, .ds-w-tue, .ds-w-wed, .ds-w-sun) { padding-left: 48px; }
.ds-w-mon, .ds-w-tue, .ds-w-sun { grid-column: 1 / -1; }
.ds-w-mon { height: 112px; }
.ds-w-mon strong { font-size: 120px; }
.ds-w-days .ds-w-tue { height: 208px; border: 0; background: var(--accent); color: var(--on-accent); }
.ds-w-tue strong { font-size: 156px; }
.ds-w-tue svg { position: absolute; inset: 0; fill: color-mix(in srgb, var(--accent) 66%, var(--on-accent-soft)); }
.ds-w-wed { height: 112px; }
.ds-w-wed strong { font-size: 72px; color: var(--muted); }
.ds-w-thu { grid-column: 2 / -1; border-left: 1px solid var(--border); }
.ds-w-thu strong { font-size: 104px; }
.ds-w-days .ds-w-fri { grid-column: 1 / 3; height: 144px; padding-left: 48px; }
.ds-w-fri strong { font-size: 144px; }
.ds-w-days .ds-w-fri p { width: 104px; }
.ds-w-sat { border-left: 1px solid var(--border); }
.ds-w-days .ds-w-sat { gap: 16px; padding-right: 24px; }
.ds-w-days .ds-w-sat h2 { width: 40px; }
.ds-w-days .ds-w-sat p { width: 144px; }
.ds-w-sat strong { font-size: 80px; color: var(--danger); }
.ds-w-days .ds-w-sun { height: 312px; border: 0; background: var(--foreground); color: var(--background); }
.ds-w-sun svg { position: absolute; inset: 0; width: 960px; height: 312px; fill: color-mix(in srgb, var(--background) 20%, var(--foreground)); }
.ds-w-days .ds-w-sun p { width: 144px; align-self: end; margin-bottom: 40px; }
.ds-w-sun strong { font-size: 340px; letter-spacing: -.03em; }
.ds-w-end { display: flex; align-items: center; justify-content: space-between; height: 96px; padding: 0 48px; }
.ds-w-end strong { font: 700 40px/48px var(--font-heading); padding-top: 8px; }
.ds-race { height: 880px; background: var(--accent); color: var(--on-accent); }
.ds-race svg { position: absolute; inset: 0; width: 960px; height: 880px; fill: none; stroke-width: 52; }
.ds-race .lane { stroke: color-mix(in srgb, var(--accent) 66%, var(--on-accent-soft)); }
.ds-race .on { stroke: var(--foreground); }
.ds-race > strong { position: absolute; left: 32px; top: 156px; font: 700 584px/584px var(--font-heading); letter-spacing: -.03em; white-space: nowrap; }
.ds-race h1 { position: absolute; left: 48px; top: 40px; font-size: 80px; line-height: 72px; }
.ds-race ul { position: absolute; left: 48px; top: 584px; }
.ds-race li { height: 56px; font: 500 20px/56px var(--font-body); }
.ds-race .ds-race-on { color: var(--background); }`,
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('activity')}Pulse</div><a href="#" aria-current="page">${i('flame')}Today</a><a href="#">${i('users')}Athletes<span class="ds-count">126</span></a><a href="#">${i('calendar')}Sessions</a><a href="#">${i('dumbbell')}Plans</a><a href="#">${i('trophy')}Records</a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">DK</span><span>Dana Kowal<small>Head coach</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>Tuesday 5 May</h2><button class="ds-button ds-button-secondary">Message athletes</button><button class="ds-button">${i('plus')}New session</button></header>
<div class="ds-stats"><section class="ds-panel"><p class="ds-muted">Active athletes</p><strong>126</strong><span class="ds-up">8 joined this month</span></section><section class="ds-panel"><p class="ds-muted">Visits last week</p><strong>496</strong><span class="ds-up">Up 6% on the week before</span></section><section class="ds-panel"><p class="ds-muted">Missed two sessions</p><strong>5</strong><span class="ds-down">Call them today</span></section></div>
<div class="ds-split"><section class="ds-panel"><h3>Visits by hour, last week</h3><svg class="ds-chart" viewBox="0 0 351 228" role="img" aria-label="Weekday evenings from 18:00 were busiest, with a peak of 28 visits on Tuesday. The week had 496 visits.">${days.map((d, n) => `<text text-anchor="middle" x="${70 + n * 43.5}" y="11">${d}</text>`).join('')}${visits
    .map(([hour, row], r) => {
      const y = 22 + r * 34.5
      return `<text x="0" y="${y + 20}">${hour}</text>${row
        .map((v, n) => {
          const peak = v >= 24
          return `<rect class="${v ? 'heat' : 'none'}" x="${50 + n * 43.5}" y="${y}" width="40" height="31" rx="6"${v && !peak ? ` opacity="${(0.08 + v * 0.017).toFixed(2)}"` : ''}/><text class="${peak ? 'peak' : 'count'}" text-anchor="middle" x="${70 + n * 43.5}" y="${y + 20}">${v}</text>`
        })
        .join('')}`
    })
    .join('')}</svg></section>
<section class="ds-panel"><h3>Sessions today</h3><div class="ds-fill"><svg class="ds-ring" viewBox="0 0 84 84" role="img" aria-label="78% of today's places are booked"><circle cx="42" cy="42" r="37"/><circle class="on" cx="42" cy="42" r="37" pathLength="100" stroke-dasharray="78 100" transform="rotate(-90 42 42)"/><text x="42" y="51">78%</text></svg><p class="ds-muted"><b>47 of 60 booked</b>2 of 5 sessions done</p></div><ul class="ds-feed"><li><time>12:30</time><div>Tempo intervals<small>11 of 12 booked</small></div></li><li><time>18:00</time><div>Legs and core<small>12 of 12 booked, full</small></div></li><li><time>19:15</time><div>Easy 5 km run<small>7 of 12 booked</small></div></li></ul></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Athletes</h2><label class="ds-search">${i('search')}<input placeholder="Search athletes" aria-label="Search athletes"></label><button class="ds-button">${i('plus')}Add athlete</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Athlete</th><th>Plan</th><th>Sessions, last 7 days</th><th>Status</th><th class="ds-end">Latest result</th></tr></thead><tbody>${athletes.map(([name, initials, plan, week, done, total, result, status, tone]) => `<tr><td><span class="ds-person"><span class="ds-avatar">${initials}</span><b>${name}</b></span></td><td>${plan}<small>${week}</small></td><td><span class="ds-done"><progress max="${total}" value="${done}" aria-label="Sessions done by ${name}"></progress>${done} of ${total}</span></td><td><span class="ds-status${tone && ' ds-status-' + tone}">${status}</span></td><td class="ds-end">${result}</td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 126 athletes</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Coach more athletes</h2><p class="ds-muted">14 days free on every plan. Add a card when you decide to stay.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per month</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Session settings</h2><p class="ds-muted">Used for every new session at Kowal Athletics.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Places per session</b><span class="ds-muted">Coaches can change this for a single session</span></span><select class="ds-select"><option>12 athletes</option><option>16 athletes</option><option>20 athletes</option></select></label><label class="ds-setting"><span><b>Free cancellation</b><span class="ds-muted">Later than this, the session counts as used</span></span><select class="ds-select"><option>6 hours before</option><option>12 hours before</option></select></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Fill places from the waitlist</b><span class="ds-muted">Book the next athlete as soon as someone cancels</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Missed session alerts</b><span class="ds-muted">Tell the coach after two missed sessions in a row</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Share heart rate</b><span class="ds-muted">Show each athlete's zone on the gym screen</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<footer class="ds-savebar"><span class="ds-muted">2 changes not saved</span><button class="ds-button ds-button-secondary">Discard</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1486,
    html: () =>
      `<div class="ds-page ds-week"><header class="ds-top"><span>Pulse</span><a href="#">Coaches</a><a href="#">Gyms</a><a href="#">Plans</a><a class="ds-button ds-button-secondary" href="#">Sign in</a></header>
<section class="ds-w-open"><h1>Plan a week and see who trained</h1><p>Write a session once and it lands on every athlete’s watch. This is week 5 for Nina Holt, who runs a half marathon in June.</p><a class="ds-button" href="#">Write your first week</a></section>
<section class="ds-w-days" aria-label="Week 5 for Nina Holt"><article class="ds-w-mon"><h2>Mon</h2><strong>8 km</strong><p>Easy at 5:40 per km. She ran 5:36.</p></article>
<article class="ds-w-tue"><svg viewBox="0 0 960 208" aria-hidden="true"><path d="M0 196${rounds}V208H0z"/></svg><h2>Tue</h2><strong>6 × 800 m</strong><p>Two minutes of rest between rounds. You see her heart rate for each one.</p></article>
<article class="ds-w-wed"><h2>Wed</h2><strong>Rest</strong></article><article class="ds-w-thu"><h2>Thu</h2><strong>42 min</strong><p>Legs and core, in the gym with eleven others.</p></article>
<article class="ds-w-fri"><h2>Fri</h2><strong>12 km</strong><p>Steady at 5:05 per km.</p></article><article class="ds-w-sat"><h2>Sat</h2><strong>5 km</strong><p>She missed it. Pulse asks you to call her.</p></article>
<article class="ds-w-sun"><svg viewBox="0 0 960 344" preserveAspectRatio="none" aria-hidden="true"><path d="M0 344V300L70 288 130 296 210 250 280 262 350 206 420 222 500 150 560 168 640 92 700 116 770 60 830 88 900 130 960 118V344z"/></svg><h2>Sun</h2><strong>18 km</strong><p>Her longest run so far, with 310 meters of climbing.</p></article></section>
<footer class="ds-w-end"><strong>€19 a month for 15 athletes</strong><a href="#">Compare the plans</a></footer></div>`,
  },
  Creative: {
    name: 'RacePoster',
    summary: 'A race poster where the track lanes carry the details of the day.',
    height: 880,
    html: () =>
      `<div class="ds-page ds-race"><svg viewBox="0 0 960 880" aria-hidden="true">${lanes
        .map(([, on], n) => {
          const r = 176 + n * 56
          return `<path class="${on ? 'on' : 'lane'}" d="M-40 ${436 + r}H540A${r} ${r} 0 0 0 ${540 + r} 436V-40"/>`
        })
        .join(
          '',
        )}</svg><strong>21.1</strong><h1>Harbor half marathon</h1><ul>${lanes.map(([text, on]) => `<li${on ? ' class="ds-race-on"' : ''}>${text}</li>`).join('')}</ul></div>`,
  },
}
