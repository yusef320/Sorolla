import type { Screens } from './screens'

const rows = [
  ['Elena Conti', '2 guests', 'Harbor room', '12 to 16 June', '4', 'Arriving today', 'new', '€840'],
  ['Jonas Weber', '1 guest', 'Lemon room', '12 to 15 June', '3', 'Arriving today', 'new', '€540'],
  ['Amélie Laurent', '2 guests', 'Roof suite', '13 to 17 June', '4', 'Confirmed', 'good', '€1,280'],
  ['Tom Hughes', '3 guests', 'Terrace room', '14 to 18 June', '4', 'Deposit due', 'bad', '€960'],
  ['Ines Ferreira', '2 guests', 'Lemon room', '16 to 18 June', '2', 'Confirmed', 'good', '€360'],
]
const days = ['Fri 12', 'Sat 13', 'Sun 14', 'Mon 15', 'Tue 16', 'Wed 17', 'Thu 18']
const rooms = ['Harbor', 'Lemon', 'Terrace', 'Roof suite']
// Room, first night, nights and guest. Nights are counted from Friday 12 June.
const stays: [number, number, number, string][] = [
  [0, 0, 4, 'Elena Conti'],
  [0, 5, 2, 'Noor Aziz'],
  [1, 0, 3, 'Jonas Weber'],
  [1, 4, 2, 'Ines Ferreira'],
  [2, 2, 4, 'Tom Hughes'],
  [3, 1, 4, 'Amélie Laurent'],
]
const plans = [
  [
    'House',
    '€29',
    'For a guesthouse with up to 5 rooms',
    'Choose House',
    ['Booking calendar', 'Direct booking page', 'Deposits by card'],
  ],
  [
    'Hotel',
    '€89',
    'For a hotel with up to 30 rooms',
    'Try Hotel free',
    ['Everything in House', 'Rates by season', 'Housekeeping list', 'Messages before arrival'],
  ],
  [
    'Group',
    '€240',
    'For several hotels run by one team',
    'Talk to sales',
    ['Unlimited rooms', 'One calendar for every hotel', 'Reports by hotel'],
  ],
] as const

type House = [x: number, y: number, w: number, h: number, tone: '' | 'a' | 'b']
// The old town, back row first. Houses end below the harbor wall.
const town: House[] = [
  [628, 398, 52, 90, 'b'],
  [676, 372, 44, 116, ''],
  [716, 352, 58, 136, 'a'],
  [772, 330, 50, 158, ''],
  [818, 342, 62, 146, 'b'],
  [878, 316, 48, 172, ''],
  [922, 336, 48, 152, 'a'],
  [596, 436, 58, 52, ''],
  [650, 424, 46, 64, 'a'],
  [694, 432, 60, 56, ''],
  [752, 412, 52, 76, 'b'],
  [802, 428, 64, 60, ''],
  [864, 408, 46, 80, 'a'],
  [908, 424, 60, 64, ''],
]
const house = ([x, y, w, h, tone]: House) =>
  `<path class="ds-rv-wall ${tone && 'ds-rv-wall-' + tone}" d="M${x} ${y}h${w}v${h}h-${w}z"/><path class="ds-rv-ink" d="${Array.from({ length: Math.floor((h - 12) / 26) }, (_, r) => Array.from({ length: Math.floor((w - 8) / 16) }, (_, c) => ((x + r * 3 + c * 5) % 4 ? `M${x + 10 + c * 16} ${y + 12 + r * 26}h6v11h-6z` : '')).join('')).join('')}"/>`
const boat = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path class="ds-rv-wall" d="M-3 -4V-86Q-44 -44 -50 -4zM4 -4V-70Q34 -36 38 -4z"/><path class="ds-rv-ink" d="M-58 2H50Q40 22 22 22H-38Q-52 20-58 2z"/></g>`

const itinerary: [day: string, title: string, text: string, x: number, y: number, pin: [number, number]][] =
  [
    [
      'Friday 12',
      'Fly in from Milan',
      'Lands before lunch. Your room is ready at 15:00.',
      724,
      80,
      [664, 88],
    ],
    ['Saturday 13', 'Climb La Rocca', 'Go before ten, while the path is in shade.', 248, 188, [546, 234]],
    ['Sunday 14', 'Boat trip', '€45 each, leaving from the old port.', 760, 262, [716, 292]],
    ['Monday 15', 'Palermo by train', 'About an hour each way along the water.', 452, 388, [410, 334]],
    ['Tuesday 16', 'Breakfast on the roof', 'Check out by 10:00.', 48, 372, [254, 430]],
  ]
const coast = 'M980 10C860 14 780 50 700 74S590 150 560 206 490 308 410 334 280 370 256 424 200 506 130 560'

// Beach poster: parasols seen from above, on a grid turned to follow the shore.
const parasol = (x: number, y: number, tone = '') =>
  `<g transform="translate(${x} ${y})"><circle class="ds-rv-shade" cx="16" cy="20" r="44"/><circle class="ds-rv-cloth${tone}" r="44"/><path class="ds-rv-stripe${tone}" d="${[
    0, 1, 2, 3,
  ]
    .map((n) => {
      const at = (d: number) => {
        const a = ((n * 90 + d) * Math.PI) / 180
        return `${Math.round(Math.cos(a) * 44)} ${Math.round(Math.sin(a) * 44)}`
      }
      return `M0 0L${at(0)}A44 44 0 0 1 ${at(45)}z`
    })
    .join('')}"/><circle class="ds-rv-cloth${tone}" r="5"/></g>`
const loungers = (x: number, y: number) =>
  `<g transform="translate(${x} ${y})"><path class="ds-rv-shade" d="M-30 40h26v74h-26zM16 40h26v74H16z" transform="translate(6 8)"/><path class="ds-rv-wall" d="M-30 40h26v74h-26zM16 40h26v74H16z"/><path class="ds-rv-line" d="M-30 62h26M16 62h26"/></g>`

const spots: [number, number][] = [0, 1, 2].flatMap((r) =>
  Array.from({ length: 9 }, (_, c): [number, number] => [-10 + c * 128, 632 + r * 160]),
)
// One pitch is left empty, for whoever is still in the water.
const beach = spots
  .map(([x, y], n) =>
    n === 12
      ? `<path class="ds-rv-shade" d="M${x - 24} ${y - 34}h64v116h-64z" transform="translate(4 5)"/><path class="ds-rv-cloth" d="M${x - 24} ${y - 34}h64v116h-64z"/><path class="ds-rv-stripe" d="M${x - 24} ${y - 18}h64v10h-64zM${x - 24} ${y + 56}h64v10h-64z"/>`
      : loungers(x, y) + parasol(x, y, n === 6 || n === 19 ? ' ds-rv-alt' : ''),
  )
  .join('')

const shutters = (x: number, y: number, name: string, price: string, lit = false) =>
  `<g transform="translate(${x} ${y})"><path class="ds-rv-cloth" d="M-78 0h36v124h-36zM42 0h36v124H42z"/><path class="ds-rv-slat" d="${[0, 1, 2, 3, 4, 5, 6].map((n) => `M-72 ${14 + n * 16}h24M48 ${14 + n * 16}h24`).join('')}"/><path class="${lit ? 'ds-rv-lit' : 'ds-rv-pane'}" d="M-38 0h76v124h-76z"/><path class="ds-rv-frame" d="M0 0v124M-38 46h76M-38 0h76v124h-76z"/><path class="ds-rv-trim" d="M-86 124H86v8H-86z"/><text class="ds-rv-room" y="160" text-anchor="middle">${name}</text><text class="ds-rv-price" y="190" text-anchor="middle">${price}</text></g>`
const facade = `<path class="ds-rv-block" d="M0 330h210v270H0z"/><path class="ds-rv-block" d="M880 250h80v350h-80z"/><path class="ds-rv-front" d="M200 170h690v430H200z"/><path class="ds-rv-front" d="M430 40h270v130H430z"/><path class="ds-rv-trim" d="M420 30h290v12H420zM190 162h240v12H190zM700 162h200v12H700z"/>${shutters(320, 206, 'Lemon room', '€180')}${shutters(545, 206, 'Harbor room', '€210', true)}${shutters(770, 206, 'Terrace room', '€240')}
<path class="ds-rv-lit" d="M462 74h50v88h-50z"/><path class="ds-rv-frame" d="M487 74v88M462 74h50v88h-50z"/><text class="ds-rv-room" x="610" y="104" text-anchor="middle">Roof suite</text><text class="ds-rv-price" x="610" y="134" text-anchor="middle">€320</text>
<path class="ds-rv-trim" d="M852 162V70h6v92z"/><path class="ds-rv-cloth" d="M778 78Q855 8 932 78z"/><path class="ds-rv-pots" d="M720 162v-20h26v20zM770 162v-20h26v20z"/><path class="ds-rv-leaf" d="M733 142q-24-20-8-46 24 16 8 46zM733 142q4-30 28-32-2 28-28 32zM783 142q-20-22-2-52 22 24 2 52z"/>`

export const riviera: Screens = {
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('sun')}Riviera</div><a href="#" aria-current="page">${i('house')}This week</a><a href="#">${i('calendar')}Reservations<span class="ds-count">6</span></a><a href="#">${i('bed-double')}Rooms<span class="ds-count">4</span></a><a href="#">${i('users')}Guests</a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">LG</span><span>Lucia Greco<small>Owner</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>Casa Marina</h2><button class="ds-button ds-button-secondary">Block dates</button><button class="ds-button">${i('plus')}New reservation</button></header>
<div class="ds-stats"><section class="ds-panel"><p class="ds-muted">Occupancy</p><strong>68%</strong><span class="ds-muted">19 of 28 nights booked</span></section><section class="ds-panel"><p class="ds-muted">Booked this week</p><strong>€4,400</strong><span class="ds-up">Up 9% on last week</span></section><section class="ds-panel"><p class="ds-muted">Average night</p><strong>€232</strong><span class="ds-up">Up €12 on last week</span></section></div>
<div class="ds-split"><section class="ds-panel"><h3>Rooms, 12 to 18 June</h3><svg class="ds-chart ds-stays" viewBox="0 0 373 215" role="img" aria-label="19 of 28 nights are booked. The Harbor room is fullest with 6 nights. The Terrace room and Roof suite have 3 free nights each."><rect class="ds-today" x="65" y="0" width="44" height="184" rx="10"/>${days.map((d, n) => `<text${n ? '' : ' class="ds-now"'} x="${87 + n * 44}" y="13" text-anchor="middle">${d.slice(0, 3)}<tspan x="${87 + n * 44}" dy="15">${d.slice(4)}</tspan></text>`).join('')}${rooms.map((r, n) => `<path class="grid" d="M0 ${36.5 + n * 37}h373"/><text x="0" y="${59 + n * 37}">${r}</text>`).join('')}${stays.map(([r, from, nights, guest]) => `<g${from ? '' : ' class="ds-arriving"'}><rect class="ds-stay" x="${67 + from * 44}" y="${40 + r * 37}" width="${nights * 44 - 4}" height="30" rx="10"/><text x="${77 + from * 44}" y="${59 + r * 37}">${guest}</text></g>`).join('')}<g class="ds-arriving"><rect class="ds-stay" x="0" y="201" width="12" height="12" rx="4"/></g><text x="19" y="211">Arriving today</text><rect class="ds-stay" x="118" y="201" width="12" height="12" rx="4"/><text x="137" y="211">Arriving later</text></svg></section>
<section class="ds-panel"><h3>Friday 12 June</h3><ul class="ds-feed"><li><span class="ds-tile">${i('plane')}</span><div>Marta Rossi<small>Leaves Terrace room</small></div><span>10:00</span></li><li><span class="ds-tile">${i('sparkles')}</span><div>Harbor room<small>Ready for check-in</small></div><span>14:00</span></li><li><span class="ds-tile">${i('bed-double')}</span><div>Elena Conti<small>Arrives, Harbor room</small></div><span>15:00</span></li><li><span class="ds-tile">${i('bed-double')}</span><div>Jonas Weber<small>Arrives, Lemon room</small></div><span>17:30</span></li></ul></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Reservations</h2><label class="ds-search">${i('search')}<input placeholder="Search guests" aria-label="Search guests"></label><select class="ds-select ds-week" aria-label="Arrival week"><option>12 to 18 June</option><option>19 to 25 June</option></select><button class="ds-button">${i('plus')}New reservation</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Guest</th><th>Room</th><th>Stay</th><th class="ds-end">Nights</th><th>Status</th><th class="ds-end">Total</th></tr></thead><tbody>${rows.map(([name, guests, room, stay, nights, status, tone, total]) => `<tr><td><b>${name}</b><small class="ds-sub">${guests}</small></td><td>${room}</td><td>${stay}</td><td class="ds-end">${nights}</td><td><span class="ds-status ds-status-${tone}">${status}</span></td><td class="ds-end">${total}</td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 6 reservations, €4,400 in total</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Choose a plan for your rooms</h2><p class="ds-muted">One price for each month, with no commission on bookings.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per month</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Booking settings</h2><p class="ds-muted">These apply to all four rooms at Casa Marina.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Check-in from</b><span class="ds-muted">Shown on the booking page and in arrival messages</span></span><select class="ds-select"><option>15:00</option><option>16:00</option></select></label><label class="ds-setting"><span><b>Free cancellation</b><span class="ds-muted">After this, guests pay for the first night</span></span><select class="ds-select"><option>Until 7 days before</option><option>Until 14 days before</option></select></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Instant booking</b><span class="ds-muted">Confirm free dates without asking you first</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Take a deposit</b><span class="ds-muted">Charge 30% when the guest books</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Arrival message</b><span class="ds-muted">Send directions from the harbor two days before check-in</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<footer class="ds-savebar"><span class="ds-muted">You have unsaved changes</span><button class="ds-button ds-button-secondary">Discard</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1632,
    html: () => `<div class="ds-page ds-riviera"><section class="ds-rv-hero"><svg viewBox="0 40 960 600" role="img" aria-label="Cefalù at sunset, with the old town under La Rocca and two sailing boats on the water"><path class="ds-rv-sky" d="M0 0h960v664H0z"/><circle class="ds-rv-sun" cx="500" cy="420" r="124"/><path class="ds-rv-far" d="M0 446q60-34 118-22 70-46 150-20 60-20 104 10 70-6 146 72v4H0z"/><path class="ds-rv-ink" d="M596 488q10-90 52-132 18-70 66-92 8-62 62-76 60-22 184-20v320z"/><path class="ds-rv-ink" d="M838 172v-22h12v8h12v-8h12v8h12v-8h12v8h12v-8h12v8h12v-8h12v8h26v20z"/>${town.map(house).join('')}<path class="ds-rv-wall ds-rv-wall-b" d="M836 306V226l13-22 13 22v80zM880 306V226l13-22 13 22v80zM836 306h70v44h-70z"/><path class="ds-rv-ink" d="M845 236h8v18h-8zM889 236h8v18h-8zM864 324a7 7 0 0 1 14 0v26h-14z"/><path class="ds-rv-sea" d="M0 484h960v180H0z"/><path class="ds-rv-ink" d="M520 478h440v18H520z"/><path class="ds-rv-glint" d="M396 508h208M430 526h140M380 544h236"/><path class="ds-rv-ripple" d="M40 524h90M210 548h60M96 590h130M760 540h110M820 580h90M700 612h70"/>${boat(330, 500, 1)}${boat(178, 482, 0.5)}</svg>
<header class="ds-top"><span>Riviera</span><a href="#">Stays</a><a href="#">Map</a><a href="#">Saved</a><a href="#">Sign in</a></header><h1>Four nights above the harbor in Cefalù</h1>
<dl class="ds-rv-book"><div><dt>Arrive</dt><dd>Friday 12 June</dd></div><div><dt>Leave</dt><dd>Tuesday 16 June</dd></div><div><dt>Harbor room</dt><dd>€840 for two</dd></div><a class="ds-button" href="#">Book these dates</a></dl></section>
<section class="ds-rv-map"><svg viewBox="0 0 960 520" aria-hidden="true"><path class="ds-rv-water" d="${coast}V560H980z"/><path class="ds-rv-depth ds-rv-depth-3" d="${coast}"/><path class="ds-rv-depth ds-rv-depth-2" d="${coast}"/><path class="ds-rv-depth ds-rv-depth-1" d="${coast}"/><path class="ds-rv-land" d="${coast}H0V0H980z"/><path class="ds-rv-shore" d="${coast}"/><path class="ds-rv-route" d="M664 88C590 116 570 180 546 234C590 200 690 220 716 292C690 380 520 380 410 334C330 330 240 366 254 430"/>${itinerary.map(([, , , , , [x, y]]) => `<circle class="ds-rv-pin" cx="${x}" cy="${y}" r="9"/>`).join('')}</svg><h2>Five days on foot, by boat and by train</h2><ol>${itinerary.map(([day, title, text, x, y]) => `<li style="left:${x}px;top:${y}px"><time>${day}</time><h3>${title}</h3><p>${text}</p></li>`).join('')}</ol></section>
<section class="ds-rv-rooms"><h2>Choose your room at Casa Marina</h2><p>Prices are per night, with breakfast.</p><svg viewBox="0 0 960 432" role="img" aria-label="The front of Casa Marina with a price at each window. Roof suite €320, Terrace room €240, Harbor room €210 and Lemon room €180.">${facade}</svg></section></div>`,
  },
  Creative: {
    name: 'BeachPoster',
    summary: 'A travel poster of the beach at Cefalù, drawn from straight above.',
    height: 880,
    html: () =>
      `<div class="ds-page ds-riviera ds-rv-poster"><svg viewBox="0 0 960 880" role="img" aria-label="Rows of striped parasols on the sand, a boat crossing the bay and a few swimmers, seen from above"><path class="ds-rv-deep" d="M0 0h960v880H0z"/><path class="ds-rv-shallow" d="M0 470C140 400 260 500 420 430S700 380 960 250V880H0z"/><path class="ds-rv-foam" d="M0 540C150 470 270 572 440 496S720 440 960 318V880H0z"/><path class="ds-rv-shallow" d="M0 552C150 484 270 586 440 510S720 454 960 332V880H0z"/><path class="ds-rv-foam" d="M0 588C130 530 280 626 450 550S730 500 960 384V880H0z"/><path class="ds-rv-sand" d="M0 606C130 550 290 644 460 570S740 520 960 408V880H0z"/><text class="ds-rv-name" x="34" y="296" textLength="892" lengthAdjust="spacingAndGlyphs">Cefalù</text><g transform="translate(676 398) rotate(-20)"><path class="ds-rv-wake" d="M-34 0L-210 -34Q-130 -8 -34 0Q-130 8 -210 34z"/><path class="ds-rv-wall" d="M-40 -17H22Q52 -12 64 0Q52 12 22 17H-40z"/><path class="ds-rv-cloth" d="M-26 -10H14V10H-26z"/></g>${[
        [112, 430],
        [190, 452],
        [396, 412],
      ]
        .map(
          ([x, y]) =>
            `<circle class="ds-rv-ring" cx="${x}" cy="${y}" r="17"/><circle class="ds-rv-cloth" cx="${x}" cy="${y}" r="7"/>`,
        )
        .join(
          '',
        )}<g transform="rotate(-14 480 700)">${beach}</g></svg><p>An hour by train from Palermo</p></div>`,
  },
  css: `.ds-stays .ds-today { fill: var(--surface-muted); }
.ds-stays .ds-now { fill: var(--foreground); font-weight: 600; }
.ds-stays .ds-stay { fill: var(--accent-soft); }
.ds-stays .ds-stay + text { fill: var(--on-accent-soft); font-weight: 500; }
.ds-stays .ds-arriving .ds-stay { fill: var(--accent); }
.ds-stays .ds-arriving text { fill: var(--on-accent); }
.ds-stays > .ds-stay + text { fill: var(--muted); font-weight: 400; }
.ds-sub { display: block; color: var(--muted); font: 400 12px/16px var(--font-body); }
.ds-week { min-width: 150px; }
.ds-riviera { --rv-ink: var(--foreground); --rv-wall: var(--background); --rv-sky: var(--accent-soft); --rv-sea: color-mix(in srgb, var(--foreground) 42%, var(--surface-muted)); --rv-deep: var(--foreground); --rv-sand: var(--accent-soft); --rv-on-sea: var(--background); --rv-trim: var(--foreground); --rv-glow: var(--background); }
[data-theme="dark"] .ds-riviera { --rv-ink: var(--background); --rv-wall: var(--on-accent-soft); --rv-sky: var(--accent-soft); --rv-sea: var(--border); --rv-deep: var(--surface-muted); --rv-sand: color-mix(in srgb, var(--on-accent-soft) 88%, var(--accent-soft)); --rv-on-sea: var(--foreground); --rv-trim: var(--on-accent-soft); --rv-glow: var(--on-accent-soft); }
[data-theme="dark"] .ds-rv-poster { --rv-wall: var(--foreground); }
.ds-riviera svg { display: block; width: 100%; }
.ds-riviera .ds-rv-ink { fill: var(--rv-ink); }
.ds-riviera .ds-rv-wall { fill: var(--rv-wall); }
.ds-riviera .ds-rv-wall-a { fill: color-mix(in srgb, var(--accent) 34%, var(--rv-wall)); }
.ds-riviera .ds-rv-wall-b { fill: color-mix(in srgb, var(--rv-ink) 16%, var(--rv-wall)); }
.ds-riviera .ds-rv-sky { fill: var(--rv-sky); }
.ds-riviera .ds-rv-sun, .ds-riviera .ds-rv-cloth { fill: var(--accent); }
.ds-riviera .ds-rv-far { fill: color-mix(in srgb, var(--rv-sea) 55%, var(--rv-sky)); }
.ds-riviera .ds-rv-sea { fill: var(--rv-sea); }
.ds-riviera .ds-rv-glint { stroke: var(--accent); stroke-width: 7; stroke-linecap: round; }
.ds-riviera .ds-rv-ripple { stroke: color-mix(in srgb, var(--rv-wall) 45%, var(--rv-sea)); stroke-width: 3; stroke-linecap: round; }
.ds-rv-hero { position: relative; height: 648px; }
.ds-rv-hero .ds-top { position: absolute; inset: 0 0 auto; }
.ds-rv-hero h1 { position: absolute; left: 48px; top: 104px; width: 640px; font-size: 66px; line-height: 68px; }
.ds-rv-book { position: absolute; left: 48px; right: 48px; bottom: 0; display: grid; grid-template-columns: 1fr 1fr 1fr auto; align-items: center; height: 96px; padding: 0 24px 0 32px; border-radius: 48px; background: var(--surface); box-shadow: 0 0 0 1px var(--border), var(--shadow-card); }
.ds-rv-book dt { color: var(--muted); font-size: 14px; line-height: 20px; }
.ds-rv-book dd { font-size: 18px; line-height: 24px; font-weight: 600; }
.ds-rv-book .ds-button { min-height: 48px; }
.ds-rv-map { position: relative; height: 520px; margin-top: 8px; }
.ds-rv-map .ds-rv-water { fill: color-mix(in srgb, var(--rv-sea) 20%, var(--background)); }
.ds-rv-map .ds-rv-land { fill: var(--background); }
.ds-rv-depth { fill: none; stroke-linejoin: round; }
.ds-rv-depth-3 { stroke: color-mix(in srgb, var(--rv-sea) 28%, var(--background)); stroke-width: 150; }
.ds-rv-depth-2 { stroke: color-mix(in srgb, var(--rv-sea) 38%, var(--background)); stroke-width: 86; }
.ds-rv-depth-1 { stroke: color-mix(in srgb, var(--rv-sea) 52%, var(--background)); stroke-width: 34; }
.ds-rv-shore { fill: none; stroke: var(--foreground); stroke-width: 2.5; }
.ds-rv-route { fill: none; stroke: var(--accent); stroke-width: 3; stroke-dasharray: 2 9; stroke-linecap: round; }
.ds-rv-pin { fill: var(--accent); stroke: var(--background); stroke-width: 4; }
.ds-rv-map h2, .ds-rv-rooms h2 { font-size: 40px; line-height: 44px; }
.ds-rv-map h2 { position: absolute; left: 48px; top: 40px; width: 400px; }
.ds-rv-map li { position: absolute; width: 188px; }
.ds-rv-map li:nth-child(3) { width: 152px; }
.ds-rv-map li:last-child { width: 208px; }
.ds-rv-map time { color: var(--on-accent-soft); font: 600 15px/20px var(--font-body); }
.ds-rv-map h3 { margin: 4px 0; font: 600 20px/24px var(--font-body); letter-spacing: -.01em; }
.ds-rv-map li p { font-size: 15px; line-height: 22px; }
.ds-rv-rooms { position: relative; padding-top: 24px; }
.ds-rv-rooms h2 { position: absolute; left: 48px; top: 32px; width: 360px; }
.ds-rv-rooms > p { position: absolute; left: 48px; top: 132px; width: 300px; color: var(--muted); font-size: 16px; line-height: 24px; }
.ds-rv-front { fill: var(--accent-soft); }
.ds-rv-block { fill: var(--surface-muted); }
.ds-rv-slat { stroke: var(--on-accent); stroke-width: 2; opacity: .5; }
.ds-rv-pane { fill: color-mix(in srgb, var(--rv-ink) 72%, var(--surface-muted)); }
.ds-rv-lit { fill: var(--rv-glow); }
.ds-rv-trim, .ds-rv-leaf { fill: var(--rv-trim); }
.ds-rv-frame { fill: none; stroke: var(--rv-trim); stroke-width: 4; }
.ds-rv-lit + .ds-rv-frame { stroke: var(--rv-ink); }
.ds-rv-room { fill: var(--on-accent-soft); font: 500 16px var(--font-body); }
.ds-rv-price { fill: var(--foreground); font: 600 26px var(--font-heading); letter-spacing: -.03em; }
.ds-rv-pots { fill: var(--accent); }
.ds-riviera .ds-rv-stripe { fill: var(--rv-wall); }
.ds-riviera .ds-rv-alt.ds-rv-cloth { fill: var(--rv-ink); }
.ds-riviera .ds-rv-shade { fill: color-mix(in srgb, var(--rv-ink) 22%, var(--rv-sand)); }
.ds-riviera .ds-rv-line { stroke: color-mix(in srgb, var(--rv-ink) 30%, var(--rv-wall)); stroke-width: 2; }
.ds-riviera .ds-rv-deep { fill: var(--rv-deep); }
.ds-riviera .ds-rv-shallow { fill: color-mix(in srgb, var(--rv-on-sea) 26%, var(--rv-deep)); }
.ds-riviera .ds-rv-foam, .ds-riviera .ds-rv-name { fill: var(--rv-on-sea); }
.ds-riviera .ds-rv-sand { fill: var(--rv-sand); }
.ds-riviera .ds-rv-wake { fill: color-mix(in srgb, var(--rv-on-sea) 45%, var(--rv-deep)); }
.ds-riviera .ds-rv-ring { fill: none; stroke: color-mix(in srgb, var(--rv-on-sea) 55%, var(--rv-deep)); stroke-width: 2.5; }
.ds-rv-name { font: 600 336px var(--font-heading); letter-spacing: -.05em; }
.ds-rv-poster p { position: absolute; left: 48px; top: 352px; color: var(--rv-on-sea); font: 500 22px/28px var(--font-body); }
`,
}
