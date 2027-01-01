import type { Screens } from './screens'

const stories = [
  [
    'The last ferry leaves at nine',
    'Ines Duarte',
    'Long read',
    'Scheduled',
    'new',
    '8 March',
    '18 min',
    'Not out yet',
  ],
  ['The night bakers', 'Tom Verhage', 'Audio story', 'In review', '', '8 March', '22 min', 'Not out yet'],
  ['A bridge reopens', 'Salma Idris', 'City', 'Draft', '', '8 March', '4 min', 'Not out yet'],
  ['The market moves indoors', 'Ines Duarte', 'City', 'Published', 'good', '4 March', '7 min', '8,420'],
  [
    'A school with eleven pupils',
    'Joel Marsh',
    'Long read',
    'Published',
    'good',
    '3 March',
    '14 min',
    '6,310',
  ],
]
const reads: [string, number][] = [
  ['The market moves indoors', 8420],
  ['A school with eleven pupils', 6310],
  ['What the harbor costs', 4975],
  ['Letters from our readers', 3140],
]
const plans = [
  [
    'Letter',
    '€0',
    'For one writer finding first readers',
    'Start free',
    ['500 subscribers', '1 newsletter', 'A site for past issues'],
  ],
  [
    'Journal',
    '€19',
    'For writers who charge for their work',
    'Try Journal',
    ['15,000 subscribers', 'Paid subscriptions', 'Audio stories', 'Your own domain'],
  ],
  [
    'Newsroom',
    '€59',
    'For editors working with a team',
    'Talk to us',
    ['Unlimited subscribers', 'Drafts, review and roles', '10 newsletters'],
  ],
] as const

// One drawing for each past letter on the subscription page.
const letters = [
  [
    'What the harbor costs',
    '1 March',
    'M40 300V96h6v204M112 300V40h6v260M184 300V120h6v180M20 252h64l-12 30H32zM88 236h72l-14 38h-44zM158 262h60l-12 28h-36z',
    'M50 104v128h50zM122 50v168h62zM196 130v112h32z',
  ],
  [
    'A winter for bees',
    '22 February',
    'M66 268h108v14H66zM76 282h10v30H76zM154 282h10v30h-10zM88 122h64q14 0 14 16t-14 16H88q-14 0-14-16t14-16zM76 158h88q16 0 16 17t-16 17H76q-16 0-16-17t16-17zM70 196h100q16 0 16 17t-16 17H70q-16 0-16-17t16-17zM78 234h84q14 0 14 17t-14 17H78q-14 0-14-17t14-17z',
    'M108 268v-20q0-12 12-12t12 12v20zM196 96l14-9 3 12zM178 72l16-3-4 12zM42 104l13 7-12 6z',
  ],
  [
    'The tide clock stops',
    '15 February',
    'M120 84a84 84 0 1 0 .1 0zm0 14a70 70 0 1 1-.1 0z',
    'M116 110h8v60l44 26-4 7-48-28zM52 168h12v6H52zM176 168h12v6h-12zM117 228h6v12h-6z',
  ],
  [
    'A new lamp for the lighthouse',
    '8 February',
    'M96 300l10-152h28l10 152zM98 134h44v14H98zM102 96l18-20 18 20z',
    'M106 98h28v34h-28zM0 78l98 28v12L0 150zM240 78l-98 28v12l98 32zM101 224h38l2 28H99z',
  ],
]

export const gazette: Screens = {
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('newspaper')}Gazette</div><a href="#" aria-current="page">${i('house')}This week</a><a href="#">${i('pen-line')}Stories<span class="ds-count">86</span></a><a href="#">${i('users')}Subscribers</a><a href="#">${i('headphones')}Audio</a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">ID</span><span>Ines Duarte<small>The Island Letter</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>This week</h2><button class="ds-button ds-button-secondary">View site</button><button class="ds-button">${i('pen-line')}Write a story</button></header>
<div class="ds-stats"><section class="ds-panel"><p class="ds-muted">Subscribers</p><strong>12,480</strong><span class="ds-up">214 more than last week</span></section><section class="ds-panel"><p class="ds-muted">Paying subscribers</p><strong>1,306</strong><span class="ds-up">22 more than last week</span></section><section class="ds-panel"><p class="ds-muted">Opened the last letter</p><strong>58%</strong><span class="ds-down">Down from 61%</span></section></div>
<div class="ds-split"><section class="ds-panel"><h3>Most read this week</h3><svg class="ds-chart ds-ranked" viewBox="0 0 372 224" role="img" aria-label="The market moves indoors was read most this week, with 8,420 reads">${reads.map(([title, n], r) => `<text class="ds-ranked-name" x="0" y="${r * 58 + 14}">${title}</text><text x="372" y="${r * 58 + 14}" text-anchor="end">${n.toLocaleString('en-US')}${r ? '' : ' reads'}</text><path class="${r ? 'bar' : 'bar-on'}" d="M0 ${r * 58 + 24}h${Math.round((n / 8420) * 372)}v14H0z"/>`).join('')}</svg></section>
<section class="ds-panel ds-issue"><h3>Sunday’s letter</h3><p class="ds-muted">8 March at 08:00, 44 min in all</p><ul class="ds-feed">${stories
    .slice(0, 3)
    .map(([title, , , status, , , time]) => `<li><div>${title}<small>${status}, ${time}</small></div></li>`)
    .join(
      '',
    )}</ul><button class="ds-button ds-button-secondary">Edit the letter</button></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Stories</h2><label class="ds-search">${i('search')}<input placeholder="Search stories" aria-label="Search stories"></label><button class="ds-button">${i('pen-line')}Write a story</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Story</th><th>Section</th><th>Status</th><th>Date</th><th class="ds-end">Length</th><th class="ds-end">Reads</th></tr></thead><tbody>${stories.map(([title, author, section, status, tone, date, time, count]) => `<tr><td><b class="ds-title">${title}</b><small class="ds-byline">${author}</small></td><td>${section}</td><td><span class="ds-status${tone && ' ds-status-' + tone}">${status}</span></td><td>${date}</td><td class="ds-end">${time}</td><td class="ds-end">${/\d/.test(count) ? count : `<span class="ds-muted">${count}</span>`}</td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 86 stories</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Choose a plan for your publication</h2><p class="ds-muted">You keep everything your readers pay, minus card fees.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per month</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Publication settings</h2><p class="ds-muted">These apply to every issue of The Island Letter.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Sender name</b><span class="ds-muted">Shown in the inbox before the subject</span></span><input class="ds-text" value="The Island Letter"></label><label class="ds-setting"><span><b>Send time</b><span class="ds-muted">In each reader’s own time zone</span></span><select class="ds-select"><option>Sunday at 08:00</option><option>Saturday at 09:00</option></select></label><label class="ds-setting"><span><b>New stories are for</b><span class="ds-muted">You can change this on each story</span></span><select class="ds-select"><option>All subscribers</option><option>Paying subscribers</option></select></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Show reading time</b><span class="ds-muted">Appears under the headline on the site and in email</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Letters from readers</b><span class="ds-muted">Let subscribers reply to a story by email</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<footer class="ds-savebar"><span class="ds-muted">You have unsaved changes</span><button class="ds-button ds-button-secondary">Discard</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1497,
    html: (
      i,
    ) => `<div class="ds-page ds-gz"><section class="ds-gz-hero"><header class="ds-top"><span>The Island Letter</span><a href="#">This Sunday</a><a href="#">Past letters</a><a href="#">Sign in</a></header>
<h1>News from the island,<br>every Sunday</h1>
<form class="ds-gz-form"><label for="gz-email">Email</label><input id="gz-email" type="email" placeholder="ines@example.com"><button class="ds-button" type="button">Subscribe</button></form>
<svg class="ds-gz-ferry" viewBox="0 0 960 330" aria-hidden="true"><circle class="ds-gz-light" cx="126" cy="286" r="72"/><path class="ds-gz-ink" d="M770 0h92l23 124H747zM556 40h6v44h-6z"/><path class="ds-gz-red" d="M765 26h102l5 24H760z"/><path class="ds-gz-light" d="M500 84h170v40H500M430 124h530v52H430zM330 176h630v54H330z"/><path class="ds-gz-ink" d="M512 92h30v20h-30zM548 92h30v20h-30zM584 92h30v20h-30zM620 92h38v20h-38z"/><path class="ds-gz-ink" d="${Array.from({ length: 13 }, (_, n) => `M${450 + n * 40} 138h24v22h-24z`).join('')}${Array.from({ length: 21 }, (_, n) => `M${354 + n * 30} 192a9 9 0 1 0 .1 0z`).join('')}"/><path class="ds-gz-ink" d="M246 222h714v78H318q-52-14-72-78zM380 150h5v26h-5zM402 150h5v26h-5zM330 150h100v4H330z"/><path class="ds-gz-sea" d="M0 284q30-14 60 0t60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0V330H0z"/><path class="ds-gz-glint" d="M78 304h96M100 318h52"/></svg></section>
<section class="ds-gz-sunday"><h2>This Sunday, 8 March</h2><article><h3>The last ferry leaves at nine</h3><div class="ds-gz-cols"><p>From Monday the 23:15 stops running. For the first time since 1961, anyone who misses the nine o’clock boat sleeps on the other side.</p><p>The baker has moved her deliveries to noon. The choir now rehearses on Saturdays, and the school keeps four camp beds in the gym.</p></div><a href="#">Read the whole story, 18 min</a></article>
<aside><div><h3>The night bakers</h3><svg viewBox="0 0 264 48" aria-hidden="true"><path d="${[8, 14, 22, 12, 30, 42, 26, 16, 34, 46, 28, 18, 10, 24, 38, 44, 20, 12, 28, 36, 18, 8, 16, 30, 40, 22, 14, 32, 24, 12, 18, 10, 6].map((h, n) => `M${n * 8} ${24 - h / 2}h4v${h}h-4z`).join('')}"/></svg><a href="#">Listen, 22 min</a></div><div><h3>A bridge reopens</h3><a href="#">Read the story, 4 min</a></div></aside></section>
<section class="ds-gz-past" aria-label="Past letters">${letters.map(([title, date, ink, tint]) => `<a href="#"><svg viewBox="0 0 240 300" aria-hidden="true"><path class="ds-gz-a" d="${ink}"/><path class="ds-gz-b" d="${tint}"/></svg><b>${title}</b><span>${date}</span></a>`).join('')}</section>
<section class="ds-gz-price"><div><h2>Free</h2><p>The Sunday letter by email, and every past letter on the site.</p></div><div><h2>€5 a month</h2><p>Adds audio stories, midweek reports and a printed letter in December.</p></div><a class="ds-button ds-button-secondary" href="#">${i('bookmark')}Become a paying subscriber</a></section></div>`,
  },
  Creative: {
    name: 'FrontPage',
    summary: 'A broadsheet front page with a drawn lead picture, columns of text and the ferry timetable.',
    height: 1080,
    html: () => `<div class="ds-page ds-fp"><header><h1>The Island Letter</h1><p><span>Sunday 8 March 2026</span><span>Letter 29</span><span>Printed on the island</span></p></header>
<h2>The last ferry leaves at nine</h2>
<svg class="ds-fp-art" viewBox="0 0 640 372" role="img" aria-label="The ferry sails toward the moon, leaving a wide wake behind it"><path class="ds-fp-sky" d="M0 0h640v372H0z"/><circle class="ds-fp-paper" cx="404" cy="112" r="76"/><path class="ds-fp-far" d="M0 164l70-26 66 14 78-34 90 46H0zM640 164l-92-20-70 20z"/><path class="ds-fp-ink" d="M0 164h640v208H0z"/><path class="ds-fp-wake" d="M392 172 60 372h96zM397 172 214 372h64zM403 172l-39 200h72zM408 172l116 200h62zM414 172l226 156v44z"/><path class="ds-fp-ink" d="M352 142h104l-13 32h-78z"/><path class="ds-fp-ink" d="M368 118h72v24h-72zM382 98h44v20h-44zM408 74h14v24h-14z"/><path class="ds-fp-lit" d="M374 125h9v8h-9zM389 125h9v8h-9zM404 125h9v8h-9zM419 125h9v8h-9zM388 104h32v7h-32z"/><path class="ds-fp-ink" d="M0 300h150v14H0zM22 314h12v58H22zM112 314h12v58h-12z"/><path class="ds-fp-pier" d="M0 296h150v6H0zM132 210h5v88h-5zM112 210h45l-10-18h-25zM66 262q0-12 9-12t9 12l5 34H61zM75 230a9 9 0 1 0 .1 0z"/></svg>
<div class="ds-fp-body"><p>The crew cast off at nine on Friday with eleven people aboard and a dog called Admiral. Nobody waved. On the pier, Marit Sund looked at her watch, then at the empty timetable case, and walked home.</p><p>From Monday the 23:15 stops running for good. The ferry company says it carried six passengers a night in January and burned the same fuel as a full boat. The last crossing is now the 21:00 from the mainland.</p><p>Islanders have begun to plan around the gap. The bakery sends its bread at noon. The choir rehearses on Saturdays. The school keeps four camp beds in the gym for teachers who miss the crossing.</p><p>“You learn who has a spare room,” says Sund, who has put up three neighbors since the notice went up. She keeps a list of them by the phone.</p><p>The council votes on Thursday on a small night boat for doctors and patients. It would seat eight and leave only when someone calls. Sund plans to sit in the front row and ask who answers the phone.</p></div>
<aside><article><h3>The night bakers</h3><p>Two brothers light the oven at one in the morning. Tom Verhage sat with them until the first loaves came out, and recorded the whole shift.</p></article><article><h3>A bridge reopens</h3><p>The north road bridge takes cars again after five months. Lorries still go round by the quarry.</p></article><article><h3>Lost</h3><p>One gray glove, left hand, on the noon boat. Ask for Ines at the harbor café.</p></article>
<table><caption>Ferry times</caption><tbody><tr><th>Island</th><td>07:10</td><td>12:00</td><td>17:30</td></tr><tr><th>Mainland</th><td>08:20</td><td>13:15</td><td>21:00</td></tr></tbody></table></aside></div>`,
  },
  css: `.ds-chart.ds-ranked { height: 224px; }
.ds-chart .ds-ranked-name { fill: var(--foreground); font-size: 14px; }
.ds-issue { display: flex; flex-direction: column; }
.ds-issue .ds-feed { margin: 8px 0 auto; }
.ds-issue .ds-feed li { padding: 8px 0; }
.ds-table .ds-title { display: block; font: 700 16px/20px var(--font-heading); }
.ds-byline { color: var(--muted); font: 400 12px/16px var(--font-body); }
.ds-text { width: 190px; height: 40px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--surface); color: var(--foreground); font: 400 14px/20px var(--font-body); }
.ds-text:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ds-gz-hero { position: relative; height: 600px; background: var(--accent); color: var(--on-accent); }
.ds-gz h1 { padding: 16px 0 0 44px; font-size: 92px; line-height: 88px; white-space: nowrap; letter-spacing: -.045em; }
.ds-gz-form { position: relative; z-index: 1; display: grid; grid-template-columns: 280px auto; justify-content: start; gap: 8px 12px; margin: 24px 48px 0; font: 500 15px/20px var(--font-body); }
.ds-gz-form label { grid-column: 1 / -1; }
.ds-gz-form input { height: 48px; padding: 0 16px; border: 0; border-radius: var(--radius-control); background: var(--surface); color: var(--foreground); font: 400 16px/20px var(--font-body); }
.ds-gz-form input::placeholder { color: var(--muted); opacity: 1; }
.ds-gz-form input:focus-visible { outline: 2px solid var(--on-accent); outline-offset: 2px; }
.ds-gz.ds-page .ds-gz-form .ds-button { min-height: 48px; background: var(--foreground); color: var(--background); }
.ds-gz-ferry { position: absolute; left: 0; bottom: 0; width: 960px; height: 330px; }
.ds-gz-ink { fill: var(--foreground); }
.ds-gz-light { fill: var(--on-accent); }
.ds-gz-red { fill: var(--on-accent); }
.ds-gz-sea { fill: color-mix(in srgb, var(--accent) 72%, var(--foreground)); }
.ds-gz-glint { stroke: var(--on-accent); stroke-width: 3; }
.ds-gz-sunday { display: grid; grid-template-columns: 1fr 264px; column-gap: 48px; padding: 40px 48px 48px; }
.ds-gz-sunday h2 { grid-column: 1 / -1; padding-bottom: 12px; border-bottom: 3px solid var(--foreground); font-size: 24px; line-height: 32px; letter-spacing: -.02em; }
.ds-gz-sunday h3 { font: 700 24px/28px var(--font-heading); letter-spacing: -.02em; }
.ds-gz-sunday article { padding-top: 24px; }
.ds-gz-sunday article h3 { font-size: 44px; line-height: 48px; letter-spacing: -.035em; }
.ds-gz-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin: 16px 0; font: 400 17px/26px var(--font-heading); }
.ds-gz-sunday a { font: 500 15px/20px var(--font-body); text-underline-offset: 4px; }
.ds-gz-sunday aside div { padding: 24px 0; }
.ds-gz-sunday aside div + div { border-top: 1px solid var(--border); }
.ds-gz-sunday aside svg { display: block; height: 48px; margin: 12px 0; fill: var(--accent); }
.ds-gz-sunday aside h3 + a { display: block; margin-top: 12px; }
.ds-gz-past { display: grid; grid-template-columns: repeat(4, 1fr); }
.ds-gz-past a { position: relative; display: flex; flex-direction: column; height: 300px; padding: 20px 24px; overflow: hidden; background: var(--foreground); color: var(--background); text-decoration: none; }
.ds-gz-past b { position: relative; font: 700 22px/25px var(--font-heading); letter-spacing: -.02em; }
.ds-gz-past span { position: relative; margin-top: 4px; font: 400 14px/20px var(--font-body); }
.ds-gz-past svg { position: absolute; left: 0; bottom: 0; width: 100%; height: 230px; }
.ds-gz-a { fill: currentColor; }
.ds-gz-b { fill: var(--accent); }
.ds-gz-past a:nth-child(2) { background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-gz-past a:nth-child(3) { background: var(--accent); color: var(--on-accent); }
.ds-gz-past a:nth-child(3) .ds-gz-b { fill: currentColor; }
.ds-gz-past a:nth-child(4) { background: var(--surface-muted); color: var(--foreground); }
.ds-gz-price { display: grid; grid-template-columns: 240px 1fr auto; gap: 40px; align-items: end; padding: 40px 48px 48px; }
.ds-gz-price h2 { font-size: 36px; line-height: 40px; }
.ds-gz-price p { margin-top: 8px; color: var(--muted); font-size: 15px; line-height: 22px; }
.ds-fp { height: 1080px; padding: 32px 40px 40px; background: var(--surface-muted); font: 400 16px/23px var(--font-heading); }
.ds-fp h1 { font-size: 118px; line-height: 116px; letter-spacing: -.055em; text-align: center; white-space: nowrap; }
.ds-fp header p { display: grid; grid-template-columns: 1fr auto 1fr; margin-top: 12px; padding: 8px 0; border-top: 4px solid var(--foreground); border-bottom: 1px solid var(--foreground); font-size: 15px; line-height: 20px; }
.ds-fp header span:last-child { text-align: right; }
.ds-fp h2 { margin: 20px 0 20px -4px; font-size: 77px; line-height: 72px; letter-spacing: -.05em; white-space: nowrap; }
.ds-fp-art { display: block; width: 616px; height: 358px; }
.ds-fp-sky { fill: var(--accent); }
.ds-fp-paper { fill: var(--on-accent); }
.ds-fp-ink { fill: var(--foreground); }
.ds-fp-far { fill: color-mix(in srgb, var(--accent) 55%, var(--foreground)); }
.ds-fp-wake, .ds-fp-pier { fill: var(--surface-muted); }
.ds-fp-wake { opacity: .9; }
.ds-fp-lit { fill: var(--accent); }
.ds-fp-body { width: 616px; margin-top: 20px; columns: 3; column-gap: 20px; font-size: 16.5px; line-height: 24px; hyphens: auto; }
.ds-fp-body p + p { text-indent: 16px; }
.ds-fp-body p:first-child::first-letter { float: left; padding: 7px 8px 0 0; color: var(--accent); font: 700 76px/58px var(--font-heading); }
.ds-fp aside { position: absolute; left: 680px; right: 40px; top: 313px; bottom: 40px; display: flex; flex-direction: column; gap: 20px; padding-left: 23px; border-left: 1px solid var(--foreground); }
.ds-fp h3 { margin-bottom: 8px; font: 700 28px/30px var(--font-heading); letter-spacing: -.03em; }
.ds-fp article + article { padding-top: 20px; border-top: 1px solid var(--foreground); }
.ds-fp table { width: 100%; margin-top: auto; border-collapse: collapse; background: var(--foreground); color: var(--background); font-size: 15px; font-variant-numeric: tabular-nums; }
.ds-fp caption { padding: 14px 16px 6px; background: var(--foreground); color: var(--background); font: 700 18px/22px var(--font-heading); text-align: left; }
.ds-fp :is(th, td) { display: block; padding: 2px 16px; font-weight: 400; text-align: left; }
.ds-fp th { font-weight: 700; }
.ds-fp table tbody { display: grid; grid-template-columns: 1fr 1fr; padding-bottom: 14px; }
`,
}
