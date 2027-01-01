import type { Screens } from './screens'

const orders = [
  ['Milo Hart', '163', 'Two scoops, sour cherry and lemon', '18:50', '8 of 10', 'New', 'new', '€4.50'],
  ['Aya Lind', '162', 'Family tub, pistachio', '18:45', '3 of 10', 'Making', '', '€16.00'],
  ['Jonas Reyes', '161', 'Sundae, dark chocolate', '18:40', '6 of 10', 'Ready', 'good', '€7.80'],
  ['Priya Nair', '160', 'Two lemon floats', '18:30', '9 of 10', 'Collected', '', '€11.00'],
  ['Theo Blanc', '159', 'One scoop, sour cherry', '18:25', '1 of 10', 'Refunded', 'bad', '€2.80'],
]
// Orders in each hour from 11:00. They add up to the 163 shown above the chart.
const hours = [6, 14, 22, 19, 28, 34, 24, 16]
const flavors = [
  ['Sour cherry', 12, 'cherry'],
  ['Dark chocolate', 31, 'ice-cream-cone'],
  ['Lemon', 58, 'droplets'],
  ['Pistachio', 74, 'leaf'],
] as const
const plans = [
  [
    'Cart',
    '€0',
    'For one stand and a short menu',
    'Start free',
    ['100 orders a month', '12 menu items', 'Pickup only'],
  ],
  [
    'Shop',
    '€29',
    'For a shop with regulars to look after',
    'Try Shop',
    ['Unlimited orders', 'Stamp cards and gift cards', 'Pickup and delivery', 'Low stock alerts'],
  ],
  [
    'Chain',
    '€89',
    'For several shops on one menu',
    'Talk to us',
    ['Up to 10 shops', 'Stamps shared across shops', 'Sales by shop'],
  ],
] as const

// Food drawings. Each takes a flavor class that sets its color.
const scoop = (x: number, y: number, r: number, flavor: string) =>
  `<g class="ds-sb-${flavor}"><circle cx="${x}" cy="${y}" r="${r}"/>${[-0.82, -0.42, 0, 0.42, 0.82].map((d, n) => `<circle cx="${x + d * r}" cy="${y + r * (n % 2 ? 0.8 : 0.68)}" r="${r * 0.27}"/>`).join('')}<path class="ds-sb-shine" stroke-width="${r * 0.11}" d="M${x - r * 0.62} ${y - r * 0.2}q${r * 0.08}-${r * 0.36} ${r * 0.4}-${r * 0.48}"/></g>`
const cone = (x: number, y: number, w: number, h: number) =>
  `<path class="ds-sb-waffle" d="M${x - w / 2} ${y}h${w}L${x + w * 0.06} ${y + h}q-${w * 0.06} ${w * 0.08} -${w * 0.12} 0z"/><path class="ds-sb-grid" stroke-width="${w * 0.025}" d="M${x - w * 0.3} ${y}l${w * 0.43} ${h * 0.76}M${x} ${y}l${w * 0.27} ${h * 0.36}M${x + w * 0.3} ${y}l-${w * 0.43} ${h * 0.76}M${x} ${y}l-${w * 0.27} ${h * 0.36}M${x - w * 0.42} ${y + h * 0.16}l${w * 0.47} ${h * 0.64}M${x + w * 0.42} ${y + h * 0.16}l-${w * 0.47} ${h * 0.64}"/>`
const cup = (flavors: string[]) =>
  `<svg viewBox="0 0 240 220" aria-hidden="true">${flavors.map((f, n) => scoop(flavors.length > 1 ? 82 + n * 76 : 120, 82, flavors.length > 1 ? 50 : 70, f)).join('')}<path class="ds-sb-cup" d="M20 112h200l-24 108H44z"/><path class="ds-sb-rim" d="M16 100h208a10 10 0 0 1 0 24H16a10 10 0 0 1 0-24z"/></svg>`

export const sorbet: Screens = {
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('ice-cream-cone')}Sorbet</div><a href="#" aria-current="page">${i('house')}Today</a><a href="#">${i('shopping-bag')}Orders<span class="ds-count">3</span></a><a href="#">${i('cherry')}Menu</a><a href="#">${i('gift')}Rewards</a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">LM</span><span>Lina Moretti<small>Canal Street shop</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>Today</h2><button class="ds-button ds-button-secondary">Pause orders</button><button class="ds-button">${i('plus')}New order</button></header>
<div class="ds-stats"><section class="ds-panel"><p class="ds-muted">Sales</p><strong>€1,304</strong><span class="ds-up">Up 11% on last Thursday</span></section><section class="ds-panel"><p class="ds-muted">Orders</p><strong>163</strong><span class="ds-muted">€8.00 on average</span></section><section class="ds-panel"><p class="ds-muted">Free cones claimed</p><strong>17</strong><span class="ds-up">5 more than last Thursday</span></section></div>
<div class="ds-split"><section class="ds-panel"><h3>Orders by hour</h3><svg class="ds-chart ds-hours" viewBox="0 0 372 224" role="img" aria-label="Orders peaked at 34 between 16:00 and 17:00">${hours.map((n, h) => `<rect class="${n === 34 ? 'bar-on' : 'bar'}" x="${h * 48}" y="${196 - n * 5}" width="36" height="${n * 5}" rx="12"/><text x="${h * 48 + 18}" y="${188 - n * 5}" text-anchor="middle">${n}</text><text x="${h * 48 + 18}" y="218" text-anchor="middle">${h + 11}:00</text>`).join('')}</svg></section>
<section class="ds-panel"><h3>Scoops left</h3><ul class="ds-feed ds-stock">${flavors.map(([name, left, icon]) => `<li><span class="ds-tile">${i(icon)}</span><div>${name}<span class="ds-meter"><span style="width:${Math.round((left / 80) * 100)}%"></span></span></div><span${left < 20 ? ' class="ds-low"' : ''}>${left < 20 ? 'Low, ' : ''}${left}</span></li>`).join('')}</ul></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Orders</h2><label class="ds-search">${i('search')}<input placeholder="Search orders" aria-label="Search orders"></label><button class="ds-button">${i('plus')}New order</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Customer</th><th>Order</th><th>Pickup</th><th>Stamps</th><th>Status</th><th class="ds-end">Total</th></tr></thead><tbody>${orders.map(([name, number, item, time, stamps, status, tone, total]) => `<tr><td><b>${name}</b><small class="ds-number">Order ${number}</small></td><td>${item}</td><td>${time}</td><td>${stamps}</td><td><span class="ds-status${tone && ' ds-status-' + tone}">${status}</span></td><td class="ds-end">${total}</td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 163 orders today</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Pick a plan for your shop</h2><p class="ds-muted">Prices are per month. Pause for the winter and pay nothing.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per month</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Shop settings</h2><p class="ds-muted">These apply to the Canal Street shop.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Online orders</b><span class="ds-muted">Customers can order ahead while the shop is open</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Pickup time</b><span class="ds-muted">The wait we promise on a new order</span></span><select class="ds-select"><option>10 minutes</option><option>15 minutes</option><option>20 minutes</option></select></label><label class="ds-setting"><span><b>Low stock alert</b><span class="ds-muted">Tell the team when a flavor is running out</span></span><select class="ds-select"><option>Under 20 scoops</option><option>Under 10 scoops</option></select></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Stamp cards</b><span class="ds-muted">One stamp a visit, and the tenth cone is free</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Birthday scoop</b><span class="ds-muted">Send regulars a free scoop on their birthday</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<footer class="ds-savebar"><span class="ds-muted">You have unsaved changes</span><button class="ds-button ds-button-secondary">Discard</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1577,
    html: () => `<div class="ds-page ds-sb"><section class="ds-sb-hero"><header class="ds-top"><span>Sorbet</span><a href="#">Orders</a><a href="#">Stamp cards</a><a href="#">Pricing</a><a href="#">Sign in</a></header>
<svg class="ds-sb-lolly" viewBox="0 0 440 680" aria-hidden="true"><g transform="rotate(16 220 340)"><path class="ds-sb-stick" d="M192 480h56v170a28 28 0 0 1-56 0z"/><path class="ds-sb-choc" d="M50 170a170 170 0 0 1 340 0v300a40 40 0 0 1-40 40H90a40 40 0 0 1-40-40z"/><path class="ds-sb-lemon" d="M50 330q28 34 57 0t57 0 56 0 57 0 56 0 57 0v140a40 40 0 0 1-40 40H90a40 40 0 0 1-40-40z"/><path class="ds-sb-groove" d="M150 150v250M290 150v250"/><path class="ds-sb-bite" d="M40-20H190q10 34-22 48 4 38-36 42 0 40-40 38-8 36-52 28z"/><path class="ds-sb-nuts" d="M92 214l20 8M112 280l16-14M206 120l18 12M210 214l22-6M202 286l16 14M330 220l18-12M336 276l20 6M258 60l18 8"/></g></svg>
<h1>Ordering for<br>ice cream<br>shops</h1><p>Customers order ahead, and you scoop in the order they arrive.</p><a class="ds-button ds-button-secondary" href="#">Open your shop</a></section>
<section class="ds-sb-queue"><svg class="ds-sb-drip" viewBox="0 0 960 96" aria-hidden="true"><path d="M0 0h960v22q-22 0-22 24t-24 24-24-24-24-24-26 16-26 16-26-16-30-16-30 30v18q0 26-26 26t-26-26V52q0-30-30-30t-32 14-30 14-30-14-32-14-28 24-26 24-26-24-30-24-30 14-28 14-28-14-30-14-28 34v10q0 24-24 24t-24-24V56q0-34-30-34t-30 14-28 14-28-14-26-14H0z"/></svg>
<h2>The next cup is always on the left</h2><ol><li>${cup(['choc'])}<p><b>18:40</b>Jonas, dark chocolate sundae</p></li><li>${cup(['pistachio', 'pistachio'])}<p><b>18:45</b>Aya, family tub of pistachio</p></li><li>${cup(['cherry', 'lemon'])}<p><b>18:50</b>Milo, sour cherry and lemon</p></li></ol></section>
<section class="ds-sb-card"><h2>The tenth cone is free</h2><p>Milo has eight stamps. Sorbet adds one at every pickup, so nobody carries a paper card.</p><svg viewBox="0 0 960 200" role="img" aria-label="Stamp card with eight of ten cones filled in">${Array.from({ length: 10 }, (_, n) => (n < 8 ? cone(88 + n * 87, 88, 58, 96) + scoop(88 + n * 87, 56, 38, ['cherry', 'lemon', 'pistachio', 'choc'][n % 4]) : `<path class="ds-sb-empty" d="M${88 + n * 87 - 36} 74a37 37 0 1 1 72 0q0 14-12 14l-21 92q-3 8-6 0l-21-92q-12 0-12-14z"/>`)).join('')}</svg></section>
<section class="ds-sb-price"><h2>€29 a month<br>for one shop</h2><p>A cart with a short menu pays nothing. Ten shops on one menu pay €89.</p><svg viewBox="0 0 420 330" aria-hidden="true"><path class="ds-sb-stem" d="M118 210Q150 60 300-30M300 190Q290 60 300-30"/><circle class="ds-sb-cherry" cx="112" cy="250" r="96"/><circle class="ds-sb-cherry" cx="316" cy="236" r="96"/><path class="ds-sb-shine" stroke-width="12" d="M56 236q6-36 38-48M260 222q6-36 38-48"/></svg></section></div>`,
  },
  Creative: {
    name: 'MenuBoard',
    summary: 'A menu board where a tower of drawn scoops names the flavors and the cone lists the prices.',
    height: 960,
    html: () => `<div class="ds-page ds-mb"><h1>Canal Street ice cream</h1><svg viewBox="0 0 960 960" aria-hidden="true">${cone(480, 676, 250, 434)}${scoop(480, 588, 142, 'choc')}${scoop(480, 440, 138, 'pistachio')}${scoop(480, 296, 132, 'lemon')}${scoop(480, 156, 126, 'cherry')}<path class="ds-sb-stem" d="M486 26Q494-20 540-40"/><circle class="ds-mb-top" cx="482" cy="30" r="30"/></svg>
<ul>${[
      ['Sour cherry', 'Sharp, bright and dairy free'],
      ['Lemon', 'Peel, juice and a little salt'],
      ['Pistachio', 'Roasted, and not very sweet'],
      ['Dark chocolate', 'Bitter, good under sour cherry'],
    ]
      .map(([name, taste]) => `<li><b>${name}</b><span>${taste}</span></li>`)
      .join('')}</ul>
${[
  [
    ['One scoop', '€2.80'],
    ['Two scoops', '€4.50'],
    ['Three scoops', '€6.00'],
  ],
  [
    ['Lemon float', '€5.50'],
    ['Sundae', '€7.80'],
    ['Family tub', '€16.00'],
  ],
]
  .map(
    (list) =>
      `<dl>${list.map(([name, price]) => `<div><dt>${name}</dt><dd>${price}</dd></div>`).join('')}</dl>`,
  )
  .join('')}</div>`,
  },
  css: `.ds-chart.ds-hours { height: 224px; }
.ds-stock { margin-top: 6px; }
.ds-feed.ds-stock li { padding: 12px 0; }
.ds-stock div { flex: 1; min-width: 0; }
.ds-meter { display: block; height: 8px; margin-top: 5px; border-radius: 4px; background: var(--surface-muted); overflow: hidden; }
.ds-meter > span { display: block; height: 100%; border-radius: 4px; background: var(--accent); }
.ds-low { color: var(--danger); }
.ds-number { display: block; color: var(--muted); font: 400 12px/16px var(--font-body); }
.ds-sb, .ds-mb { --sb-lemon: oklch(from color-mix(in oklch, var(--danger) 48%, var(--success)) .87 .15 h); --sb-waffle: oklch(from color-mix(in oklch, var(--danger) 68%, var(--success)) .76 .13 h); }
.ds-sb-cherry { fill: var(--accent); }
.ds-sb-lemon { fill: var(--sb-lemon); }
.ds-sb-pistachio { fill: oklch(from var(--success) .78 .09 h); }
.ds-sb-choc { fill: oklch(from var(--sb-waffle) .42 .08 h); }
.ds-sb-waffle { fill: var(--sb-waffle); }
.ds-sb-grid { fill: none; stroke: oklch(from var(--sb-waffle) .62 .12 h); }
.ds-sb-shine { fill: none; stroke: oklch(from var(--sb-lemon) .98 .02 h); stroke-linecap: round; opacity: .6; }
.ds-sb-stem { fill: none; stroke: var(--success); stroke-width: 12; stroke-linecap: round; }
.ds-sb-hero { position: relative; z-index: 1; height: 560px; background: var(--accent); color: var(--on-accent); }
.ds-sb-hero .ds-top { position: relative; z-index: 1; }
.ds-sb h1 { position: relative; width: 660px; padding: 24px 0 0 44px; font-size: 98px; line-height: 92px; letter-spacing: -.055em; }
.ds-sb-hero p { position: relative; width: 400px; margin: 20px 48px 24px; font-size: 20px; line-height: 28px; }
.ds-sb-hero .ds-button { position: relative; min-height: 52px; margin-left: 48px; padding: 0 28px; border: 0; color: var(--foreground); font-size: 17px; }
.ds-sb-lolly { position: absolute; left: 592px; top: 56px; width: 410px; height: 634px; overflow: visible; }
.ds-sb-stick { fill: var(--sb-waffle); }
.ds-sb-groove { fill: none; stroke: var(--accent); stroke-width: 26; stroke-linecap: round; opacity: .3; }
.ds-sb-bite { fill: var(--accent); }
.ds-sb-nuts { stroke: var(--sb-lemon); stroke-width: 10; stroke-linecap: round; }
.ds-sb-queue { position: relative; padding: 128px 48px 0; background: var(--background); }
.ds-sb-drip { position: absolute; left: 0; top: -1px; width: 960px; height: 96px; fill: var(--accent); }
.ds-sb h2 { font-size: 44px; line-height: 48px; }
.ds-sb-queue ol { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 32px; }
.ds-sb-queue li { display: grid; grid-template-columns: 136px 1fr; gap: 12px; align-items: end; font-size: 15px; line-height: 20px; }
.ds-sb-queue svg { display: block; }
.ds-sb-queue li svg { width: 136px; }
.ds-sb-queue b { display: block; margin-bottom: 4px; font: 400 38px/40px var(--font-heading); letter-spacing: -.04em; }
.ds-sb-cup { fill: var(--accent-soft); }
.ds-sb-rim { fill: var(--on-accent-soft); }
.ds-sb-card { margin-top: 48px; padding: 48px 0 32px; display: grid; grid-template-columns: 1fr 380px; align-items: end; background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-sb-card h2 { margin-left: 48px; font-size: 52px; line-height: 52px; }
.ds-sb-card p { margin-right: 48px; }
.ds-sb-card svg { grid-column: 1 / -1; display: block; margin-top: 24px; }
.ds-sb-empty { fill: none; stroke: currentColor; stroke-width: 3; stroke-dasharray: 2 9; stroke-linecap: round; }
.ds-sb-price .ds-sb-shine { stroke: oklch(from var(--accent) .97 .02 h); }
.ds-sb-price { position: relative; height: 280px; padding: 48px; background: var(--foreground); color: var(--background); }
.ds-sb-price h2 { font-size: 64px; line-height: 64px; }
.ds-sb-price p { width: 400px; margin-top: 16px; }
.ds-sb-price svg { position: absolute; right: -40px; top: 0; width: 420px; height: 330px; }
.ds-mb { height: 960px; background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-mb svg { position: absolute; inset: 0; width: 960px; height: 960px; }
.ds-mb g:not(:last-of-type) .ds-sb-shine { display: none; }
.ds-mb-top { fill: var(--on-accent-soft); }
.ds-mb h1 { position: absolute; left: 40px; top: 36px; width: 200px; font-size: 28px; line-height: 30px; letter-spacing: -.03em; }
.ds-mb li { position: absolute; display: grid; gap: 8px; width: 280px; }
.ds-mb li b { font: 400 60px/54px var(--font-heading); letter-spacing: -.05em; }
.ds-mb li span { font-size: 17px; line-height: 24px; }
.ds-mb li:nth-child(odd) { left: 652px; }
.ds-mb li:nth-child(even) { right: 652px; text-align: right; }
.ds-mb li:nth-child(1) { top: 90px; }
.ds-mb li:nth-child(2) { top: 250px; }
.ds-mb li:nth-child(3) { top: 400px; }
.ds-mb li:nth-child(4) { top: 530px; }
.ds-mb dl { position: absolute; bottom: 40px; width: 300px; }
.ds-mb dl:first-of-type { left: 40px; }
.ds-mb dl:last-of-type { right: 40px; }
.ds-mb dl div { display: flex; justify-content: space-between; align-items: baseline; padding: 12px 0; border-top: 2px solid currentColor; font-size: 20px; }
.ds-mb dd { font: 400 28px/32px var(--font-heading); letter-spacing: -.03em; }
`,
}
