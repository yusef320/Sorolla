import type { Screens } from './screens'

// Working days from Thursday 4 to Friday 12 June. Today is Monday 8.
const days = ['Thu', 'Fri', 'Today', 'Tue', 'Wed', 'Thu', 'Fri']
const dates = [4, 5, 8, 9, 10, 11, 12]
const work: [task: string, detail: string, from: number, length: number, state: string][] = [
  ['Launch page', 'Noa, done', 0, 3, 'done'],
  ['Release notes', 'Theo, in progress', 1, 3, 'now'],
  ['Final review', 'Noa, to do', 3, 1, 'next'],
  ['Customer email', 'Ana, to do', 3, 2, 'next'],
  ['Release', 'Theo, to do', 5, 1, 'next'],
]
const tasks = [
  ['Fix the mobile menu', 'Website', 'Ana', 'Late', 'bad', 'Friday 5 June', 6],
  ['Finish the launch page', 'Website', 'Noa', 'Done', 'good', 'Today', 9],
  ['Write the release notes', 'Writing', 'Theo', 'In progress', 'new', 'Tomorrow', 3],
  ['Run the final review', 'Release', 'Noa', 'To do', '', 'Tomorrow', 2],
  ['Send the customer email', 'Writing', 'Ana', 'To do', '', 'Wednesday 10 June', 4],
] as const
const plans = [
  [
    'Free',
    '€0',
    'For a small team trying Relay together',
    'Start free',
    ['Up to 5 people', '3 projects', '90 days of chat history'],
  ],
  [
    'Team',
    '€8',
    'For teams that plan and ship every week',
    'Try Team',
    ['Unlimited projects', 'Full chat history', 'Timelines and due dates', 'Guests from other companies'],
  ],
  [
    'Company',
    '€15',
    'For companies with many teams and rules',
    'Talk to us',
    ['Everything in Team', 'Single sign-on', 'Admin roles'],
  ],
] as const

// The three people in the project, drawn from a few flat shapes.
const hair: Record<string, string> = {
  Noa: 'M20 50C16 20 32 10 48 10s34 10 30 42c2 12 4 20 4 28H66V46C54 46 42 40 36 30c-2 10-6 16-8 20v30H14c0-8 4-18 6-30z',
  Theo: 'M26 40C22 22 34 12 50 12c14 0 26 8 22 28-4-6-8-8-14-8-12 0-22-2-26-2-2 2-4 6-6 10z',
  Ana: 'M48 0c8 0 12 5 11 11 12 3 18 14 15 31-6-12-14-17-26-17S28 30 24 42C21 25 26 14 37 11 36 5 40 0 48 0z',
}
const face = (name: string) =>
  `<g class="face"><path class="shirt" d="M10 100c2-22 18-28 38-28s36 6 38 28z"/><path class="skin" d="M40 60h16v18c-4 6-12 6-16 0z"/><path class="skin" d="M28 34c0-26 40-26 40 0v12c0 26-40 26-40 0z"/><path class="hair" d="${hair[name]}"/><path class="line" d="M40 44v3M56 44v3M42 56c4 4 8 4 12 0"/></g>`
const person = (name: string) =>
  `<svg class="ds-person-art" viewBox="0 0 96 96" role="img" aria-label="${name}"><rect class="back" width="96" height="96" rx="48"/>${face(name)}</svg>`

export const relay: Screens = {
  css: `.ds-people { display: flex; margin-right: 6px; }
.ds-people .ds-avatar { border: 2px solid var(--background); width: 38px; height: 38px; }
.ds-people .ds-avatar + .ds-avatar { margin-left: -9px; }
.ds-progress { display: grid; grid-template-columns: 1fr repeat(3, auto); align-items: baseline; gap: 14px 28px; padding: 18px 20px; }
.ds-progress strong { font: var(--ds-weight) 28px/34px var(--font-heading); letter-spacing: var(--ds-tracking); }
.ds-progress strong small { margin-left: 8px; color: var(--muted); font: 400 14px/20px var(--font-body); letter-spacing: 0; }
.ds-progress p { color: var(--muted); font: 400 14px/20px var(--font-body); }
.ds-progress b { margin-right: 5px; color: var(--foreground); font-weight: 600; }
.ds-meter { grid-column: 1 / -1; display: flex; gap: 3px; height: 12px; border-radius: 6px; overflow: hidden; }
.ds-meter span { background: var(--surface-muted); }
.ds-meter .ds-meter-done { background: var(--accent); }
.ds-meter .ds-meter-now { background: color-mix(in srgb, var(--accent) 45%, var(--surface)); }
.ds-main .ds-split { grid-template-columns: 1.4fr 1fr; }
.ds-main .ds-chart { height: 240px; }
.ds-chart .today { fill: var(--surface-muted); }
.ds-chart .name { fill: var(--foreground); font-size: 13px; font-weight: 500; }
.ds-chart .done { fill: var(--accent); }
.ds-chart .now { fill: color-mix(in srgb, var(--accent) 45%, var(--surface)); }
.ds-chart .next { fill: var(--surface); stroke: var(--accent); stroke-width: 1.5; }
.ds-chat { display: flex; flex-direction: column; }
.ds-chat h3 { display: flex; align-items: center; gap: 6px; }
.ds-chat h3 .ds-icon { width: 17px; height: 17px; color: var(--muted); }
.ds-chat ul { display: grid; gap: 12px; margin: 14px 0; }
.ds-chat li { display: flex; gap: 10px; font: 400 14px/19px var(--font-body); }
.ds-chat li b { display: block; font-weight: 600; }
.ds-chat li small { margin-left: 6px; color: var(--muted); font: 400 12px/17px var(--font-body); }
.ds-chat .ds-search { width: 100%; margin-top: auto; padding-right: 4px; }
.ds-chat .ds-search button { display: grid; place-items: center; width: 32px; height: 32px; flex: none; padding: 0; border: 0; border-radius: 9px; background: var(--accent-soft); color: var(--on-accent-soft); cursor: pointer; }
.ds-table .ds-avatar { width: 30px; height: 30px; }
.ds-replies { display: inline-flex; vertical-align: middle; align-items: center; gap: 6px; color: var(--muted); }
.ds-replies .ds-icon { width: 16px; height: 16px; }
.ds-page .skin { fill: color-mix(in srgb, var(--accent) 22%, var(--on-accent)); }
.ds-page .hair { fill: var(--foreground); }
.ds-page .shirt { fill: var(--accent); }
.ds-page .face .line { fill: none; stroke: var(--foreground); stroke-width: 2.5; stroke-linecap: round; }
.ds-person-art { flex: none; width: 96px; height: 96px; border-radius: 48px; }
.ds-person-art .back { fill: var(--accent-soft); }
.ds-talk { height: 1296px; }
.ds-t-open { display: flex; align-items: end; justify-content: space-between; padding: 32px 48px 48px; }
.ds-talk h1 { width: 620px; font-size: 72px; line-height: 72px; }
.ds-t-chat li { position: absolute; display: flex; align-items: end; gap: 16px; }
.ds-t-chat p { padding: 24px 32px; border-radius: 40px; font: 500 28px/36px var(--font-body); letter-spacing: -.02em; text-wrap: balance; }
.ds-t-ask { left: 48px; top: 304px; }
.ds-page .ds-t-ask p { width: 688px; padding: 32px 40px 36px; border-bottom-left-radius: 8px; background: var(--foreground); color: var(--background); font-size: 52px; line-height: 58px; letter-spacing: -.03em; }
.ds-t-notes { right: 48px; top: 512px; }
.ds-t-notes p { width: 400px; border-bottom-right-radius: 8px; background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-t-menu { left: 48px; top: 640px; }
.ds-t-menu p { width: 400px; border-bottom-left-radius: 8px; background: var(--surface); box-shadow: 0 0 0 1px var(--border); }
.ds-t-decide { position: absolute; left: 160px; right: -64px; top: 784px; height: 360px; padding: 32px 0 0 48px; border-radius: 64px 0 0 8px; background: var(--accent); color: var(--on-accent); }
.ds-t-decide .ds-person-art { position: absolute; left: -112px; bottom: 0; }
.ds-t-decide h2 { font-size: 86px; line-height: 96px; white-space: nowrap; }
.ds-t-decide dl { margin: 24px 112px 0 0; }
.ds-t-decide dl div { display: grid; grid-template-columns: 96px 1fr; padding: 16px 0; border-top: 1px solid color-mix(in srgb, var(--on-accent) 36%, var(--accent)); font: 500 20px/28px var(--font-body); }
.ds-t-decide dd { display: flex; justify-content: space-between; }
.ds-t-how { position: absolute; left: 160px; right: 48px; top: 1176px; display: flex; justify-content: space-between; gap: 48px; }
.ds-t-how p { width: 400px; }
.ds-t-how strong { display: block; font: 700 24px/32px var(--font-heading); letter-spacing: -.03em; }
.ds-lake { height: 800px; background: var(--accent-soft); }
.ds-lake > svg { position: absolute; inset: 0; width: 960px; height: 800px; fill: none; }
.ds-lake .sun { fill: var(--accent); }
.ds-lake .far { fill: color-mix(in srgb, var(--accent) 45%, var(--accent-soft)); }
.ds-lake .mid { fill: var(--accent); }
.ds-lake .near { fill: color-mix(in srgb, var(--accent) 72%, var(--accent-soft)); }
.ds-lake .water { fill: var(--foreground); }
.ds-lake .ripple { stroke: color-mix(in srgb, var(--background) 40%, var(--foreground)); stroke-width: 4; stroke-linecap: round; }
.ds-lake .shirt { fill: var(--accent-soft); }
.ds-lake .boat { fill: var(--surface); }
.ds-lake .oar { stroke: var(--accent); stroke-width: 8; stroke-linecap: round; }
.ds-lake h1 { position: absolute; left: 44px; top: 32px; font-size: 152px; line-height: 136px; }
.ds-lake p { position: absolute; padding: 16px 24px; border-radius: 28px; font: 600 20px/24px var(--font-body); }
.ds-lake .ds-l-when { left: 48px; top: 376px; border-bottom-left-radius: 6px; background: var(--background); }
.ds-lake .ds-l-where { left: 96px; top: 448px; border-top-left-radius: 6px; background: var(--foreground); color: var(--background); }
.ds-lake .ds-l-train { right: 48px; top: 332px; border-bottom-right-radius: 6px; background: var(--foreground); color: var(--background); }
.ds-lake .ds-l-reply { left: 48px; bottom: 32px; background: var(--background); }`,
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('message-circle')}Relay</div><a href="#" aria-current="page">${i('folder')}Launch</a><a href="#">${i('hash')}Channels<span class="ds-count">4</span></a><a href="#">${i('check')}Tasks<span class="ds-count">8</span></a><a href="#">${i('calendar')}Plan</a><a href="#">${i('users')}People</a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">NB</span><span>Noa Berg<small>Project lead</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>Launch</h2><div class="ds-people" role="img" aria-label="Noa, Theo and Ana are on this project"><span class="ds-avatar">N</span><span class="ds-avatar">T</span><span class="ds-avatar">A</span></div><button class="ds-button ds-button-secondary">Add people</button><button class="ds-button">${i('plus')}New task</button></header>
<section class="ds-panel ds-progress"><strong>3 days left<small>Release is on Thursday morning</small></strong><p><b>16</b>done</p><p><b>5</b>in progress, 1 late</p><p><b>3</b>to do</p><div class="ds-meter" role="img" aria-label="16 of 24 tasks are done, 5 are in progress and 3 are still to do"><span class="ds-meter-done" style="flex:16"></span><span class="ds-meter-now" style="flex:5"></span><span style="flex:3"></span></div></section>
<div class="ds-split"><section class="ds-panel"><h3>What happens next</h3><svg class="ds-chart" viewBox="0 0 356 240" role="img" aria-label="The launch page is done. Release notes finish on Tuesday with the final review, the customer email on Wednesday, and the release is on Thursday 11 June.">
<rect class="today" x="188" y="0" width="36" height="240" rx="8"/>${days.map((d, n) => `<text text-anchor="middle" x="${134 + n * 36}" y="15"${n === 2 ? ' class="name"' : ''}>${d}</text><text text-anchor="middle" x="${134 + n * 36}" y="30">${dates[n]}</text>`).join('')}${work.map(([task, detail, from, length, state], r) => `<text class="name" x="0" y="${56 + r * 41}">${task}</text><text x="0" y="${72 + r * 41}">${detail}</text><rect class="${state}" x="${119 + from * 36}" y="${49 + r * 41}" width="${length * 36 - 6}" height="22" rx="7"/>`).join('')}</svg></section>
<section class="ds-panel ds-chat"><h3>${i('hash')}launch</h3><ul><li><span class="ds-avatar">N</span><div><b>Noa<small>10:12</small></b>The page is done. Review is tomorrow.</div></li><li><span class="ds-avatar">T</span><div><b>Theo<small>10:20</small></b>Looks great. Notes come tomorrow.</div></li><li><span class="ds-avatar">A</span><div><b>Ana<small>10:31</small></b>Menu fix is up next, then the email.</div></li></ul><div class="ds-search"><input placeholder="Message launch" aria-label="Message launch"><button aria-label="Send message">${i('send')}</button></div></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Launch tasks</h2><label class="ds-search">${i('search')}<input placeholder="Search tasks" aria-label="Search tasks"></label><button class="ds-button">${i('plus')}New task</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Task</th><th>Area</th><th>Owner</th><th>Status</th><th>Due</th><th class="ds-end">Replies</th></tr></thead><tbody>${tasks.map(([task, area, owner, status, tone, due, replies]) => `<tr><td><b>${task}</b></td><td>${area}</td><td><span class="ds-person"><span class="ds-avatar">${owner[0]}</span>${owner}</span></td><td><span class="ds-status${tone && ' ds-status-' + tone}">${status}</span></td><td>${due}</td><td class="ds-end"><span class="ds-replies">${i('message-circle')}${replies}</span></td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 24 tasks</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Bring your whole team</h2><p class="ds-muted">Pay only for people who join. Leave whenever you like.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per person a month</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Your notifications</h2><p class="ds-muted">Only you see these. Your team keeps its own settings.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Mentions</b><span class="ds-muted">When someone writes your name in a channel or task</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Task reminders</b><span class="ds-muted">The morning before one of your tasks is due</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Every new message</b><span class="ds-muted">In all channels you have joined</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Quiet hours</b><span class="ds-muted">Messages wait until the next morning</span></span><select class="ds-select"><option>18:00 to 08:30</option><option>20:00 to 08:00</option><option>Off</option></select></label><label class="ds-setting"><span><b>Daily summary</b><span class="ds-muted">One email with what changed in your projects</span></span><select class="ds-select"><option>Weekdays at 09:00</option><option>Mondays at 09:00</option><option>Never</option></select></label></section>
<footer class="ds-savebar"><span class="ds-muted">You changed quiet hours</span><button class="ds-button ds-button-secondary">Undo</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1296,
    html: () =>
      `<div class="ds-page ds-talk"><header class="ds-top"><span>Relay</span><a href="#">Chat</a><a href="#">Tasks</a><a href="#">Pricing</a><a class="ds-button ds-button-secondary" href="#">Sign in</a></header>
<section class="ds-t-open"><h1>Chat that turns into dated tasks</h1><a class="ds-button" href="#">Create a project</a></section>
<ol class="ds-t-chat"><li class="ds-t-ask">${person('Noa')}<p>Do we release on Thursday, or wait for the mobile menu?</p></li><li class="ds-t-notes"><p>Thursday works. The notes are done tomorrow.</p>${person('Theo')}</li><li class="ds-t-menu">${person('Ana')}<p>I need until Wednesday noon for the menu.</p></li></ol>
<section class="ds-t-decide">${person('Noa')}<h2>Then it’s Thursday</h2><dl><div><dt>Theo</dt><dd>Write the release notes<span>Tuesday 9 June</span></dd></div><div><dt>Ana</dt><dd>Fix the mobile menu<span>Wednesday 10 June</span></dd></div><div><dt>Noa</dt><dd>Release<span>Thursday 11 June</span></dd></div></dl></section>
<section class="ds-t-how"><p>Pick the message that settles it. Relay reads back through the chat and drafts a task for each person, with the day they named.</p><div><strong>Free for five people</strong><a href="#">See prices for larger teams</a></div></section></div>`,
  },
  Creative: {
    name: 'OffsiteInvite',
    summary: 'An invitation to a team offsite, with a lake built from message shapes.',
    height: 800,
    html: () =>
      `<div class="ds-page ds-lake"><svg viewBox="0 0 960 800" aria-hidden="true"><path class="sun" d="M790 32a150 150 0 1 1-1 0z"/><path class="far" d="M420 640V430a130 130 0 0 1 130-130h500v340z"/><path class="mid" d="M-120 640V470a130 130 0 0 1 130-130h330a130 130 0 0 1 130 130v170z"/><path class="near" d="M640 640V520a100 100 0 0 1 100-100h400v220z"/><path class="water" d="M0 584h960v216H0z"/><path class="ripple" d="M64 624h180M300 640h64M700 620h210M560 748h150M96 756h120M760 768h120"/><g transform="translate(364 440) scale(1.4)">${face('Theo')}</g><g transform="translate(480 436) scale(1.4)">${face('Noa')}</g><g transform="translate(596 440) scale(1.4)">${face('Ana')}</g><path class="oar" d="M700 520 800 712"/><path class="boat" d="M344 572h404c0 60-40 92-92 92H404c0 0-10 26-36 30 6-12 8-22 6-34-20-16-30-46-30-88z"/></svg><h1>Come to<br>the lake</h1><p class="ds-l-when">Wednesday 17 to Friday 19 June</p><p class="ds-l-where">Bohinj, Slovenia</p><p class="ds-l-train">The train leaves Ljubljana at 09:40</p><p class="ds-l-reply">Tell Noa by Friday 12 June if you’re coming</p></div>`,
  },
}
