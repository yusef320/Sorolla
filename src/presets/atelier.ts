import type { Screens } from './screens'

// Orders per day, 6 to 12 October. The boutique is closed on Sunday.
const days = [
  ['Mon', 14, 6],
  ['Tue', 12, 5],
  ['Wed', 16, 7],
  ['Thu', 18, 8],
  ['Fri', 22, 11],
  ['Sat', 26, 19],
  ['Sun', 20, 0],
] as const
const sizes = ['38', '40', '42', '44', '46']
const stock: [string, number[]][] = [
  ['Overcoat', [6, 4, 0, 5, 3]],
  ['Trousers', [9, 12, 8, 7, 4]],
  ['Slip dress', [1, 5, 6, 3, 2]],
  ['Shirt', [14, 18, 16, 11, 9]],
  ['Crew knit', [7, 8, 10, 6, 5]],
]
const orders = [
  ['2184', 'Ines Moreau', 'Wool overcoat', 'Charcoal, size 42', 'Courier', 'To ship', 'new', '€690'],
  ['2183', 'Tomas Riedl', 'Pleated trousers', 'Black, size 46', 'Boutique', 'Ready', 'good', '€240'],
  ['2182', 'Ada Lindqvist', 'Silk slip dress', 'Ivory, size 38', 'Courier', 'In alteration', '', '€420'],
  ['2181', 'Paolo Ricci', 'Poplin shirt', 'White, size 40', 'Courier', 'To ship', 'new', '€160'],
  ['2180', 'Hana Sato', 'Cashmere crew', 'Grey, size 44', 'Courier', 'Canceled', 'bad', '€310'],
]
const plans = [
  [
    'Studio',
    '€29',
    'For a label selling its first collection',
    'Choose Studio',
    ['1 store', '50 pieces', 'Stock by size'],
  ],
  [
    'Boutique',
    '€79',
    'For a label with a shop and a website',
    'Choose Boutique',
    ['2 stores, shared stock', 'Unlimited pieces', 'Alterations and fittings', 'Pickup in the boutique'],
  ],
  [
    'House',
    '€240',
    'For several shops and wholesale buyers',
    'Book a call',
    ['Unlimited stores', 'Wholesale price lists', 'Stock transfers'],
  ],
] as const

// Flat garments. .cloth takes the text color, .tone and .seam sit on top.
const mirror = (d: string, at: number, name: string) =>
  `<path class="${name}" d="${d}"/><path class="${name}" transform="matrix(-1 0 0 1 ${at} 0)" d="${d}"/>`
const coat = `${mirror('M90 74C60 90 50 134 42 194 32 272 24 356 20 440c16 9 42 11 58 4 8-78 18-150 26-220 2-54-6-106-14-150z', 400, 'cloth')}${mirror('M100 110c8 40 8 84 3 122-8 70-17 140-24 211M21 414c17 8 40 10 59 5', 400, 'seam')}<path class="cloth" d="M150 40C132 52 106 62 90 74c0 50 12 98 12 156-6 120-26 252-36 384 90 18 178 18 268 0-10-132-30-264-36-384 0-58 12-106 12-156-16-12-42-22-60-34l-50 18z"/><path class="inside" d="M152 40h96l-42 226z"/><path class="tone" d="M248 36l34 78-28 8 14 22-62 122c4-80 18-150 28-210z"/><path class="tone" d="M152 36l-34 78 28 8-14 22 86 150c-10-94-32-178-50-238z"/><path class="tone" d="M152 36c18-16 78-16 96 0l-16 20c-14-10-50-10-64 0z"/><path class="seam" d="M218 294l8 332M104 344l50 8v18l-52-8zM296 344l-50 8v18l52-8zM132 150c-4 60-8 120-6 190M268 150c4 60 8 120 6 190"/><g class="button"><circle cx="172" cy="296" r="6"/><circle cx="172" cy="352" r="6"/><circle cx="172" cy="408" r="6"/><circle cx="206" cy="296" r="6"/><circle cx="206" cy="352" r="6"/><circle cx="206" cy="408" r="6"/></g>`
const trousers = `<path class="cloth" d="M84 20h132l2 28c10 110 20 330 24 560-24 6-50 6-74 0L150 196l-18 412c-24 6-50 6-74 0 4-230 14-450 24-560z"/><path class="tone" d="M84 20h132l2 28H82z"/><path class="seam" d="M150 48v148M128 48c-6 40-26 180-34 562M172 48c6 40 26 180 34 562M112 48l-4 60M188 48l4 60M82 84c10 0 16-14 18-36M218 84c-10 0-16-14-18-36M59 590c24 5 50 5 73 0M168 590c24 5 50 5 73 0"/><circle class="button" cx="150" cy="34" r="4"/>`
const dress = `<path class="strap" d="M104 6c-6 34-8 60-8 88M196 6c6 34 8 60 8 88"/><path class="cloth" d="M94 92c20 4 42 16 56 40 14-24 36-36 56-40 4 44 0 84-6 122 14 110 44 254 62 392-40 22-72 8-112 14-40-6-72 8-112-14 18-138 48-282 62-392-6-38-10-78-6-122z"/><path class="tone" d="M176 214c10 130 40 262 34 402 18 2 36 0 52-10-18-138-48-282-62-392 4-26 7-54 7-80-6 32-16 58-31 80z"/><path class="seam" d="M150 132c-4 34-24 62-50 82M150 132c4 34 24 62 50 82M116 250c-4 120-24 240-34 366M146 300c2 110-6 210-10 320"/>`

const sizeRun = stock[0][1]

export const atelier: Screens = {
  css: `.ds-stats { gap: 0; border: 1px solid var(--border); background: var(--surface); }
.ds-stats .ds-panel { border: 0; background: none; }
.ds-stats .ds-panel + .ds-panel { border-left: 1px solid var(--border); }
.ds-stats strong { font-size: 32px; }
.ds-main .ds-split { grid-template-columns: 1.25fr 1fr; }
.ds-main .ds-chart { height: 230px; }
.ds-chart .bar-shop { fill: color-mix(in srgb, var(--accent) 32%, var(--surface)); }
.ds-chart .value { fill: var(--foreground); font-weight: 500; }
.ds-title { display: flex; align-items: center; gap: 14px; }
.ds-title h3 { margin-right: auto; }
.ds-key { display: flex; align-items: center; gap: 7px; color: var(--muted); font: 400 13px/18px var(--font-body); }
.ds-key::before { content: ""; width: 10px; height: 10px; background: var(--accent); }
.ds-key-shop::before { background: color-mix(in srgb, var(--accent) 32%, var(--surface)); }
.ds-sizes { width: calc(100% + 6px); margin: 10px -3px; border-collapse: separate; border-spacing: 3px; font: 400 13px/18px var(--font-body); text-align: center; font-variant-numeric: tabular-nums; }
.ds-sizes th { color: var(--muted); font-weight: 400; }
.ds-sizes th:first-child { padding: 0; text-align: left; }
.ds-sizes tbody th { color: var(--foreground); }
.ds-sizes td { width: 33px; height: 33px; padding: 0; background: var(--surface-muted); }
.ds-sizes .ds-low { background: color-mix(in srgb, var(--danger) 11%, var(--surface)); color: var(--danger); font-weight: 600; }
.ds-table td small { display: block; color: var(--muted); font: 400 13px/18px var(--font-body); }
.ds-head .ds-select { min-width: 150px; }
.ds-garment { display: block; overflow: visible; fill: none; }
.ds-garment .cloth { fill: currentColor; }
.ds-garment .tone { fill: color-mix(in srgb, currentColor 84%, var(--muted)); }
.ds-garment .inside { fill: color-mix(in srgb, currentColor 45%, var(--muted)); }
.ds-garment .seam { stroke: color-mix(in srgb, currentColor 58%, var(--muted)); stroke-width: 1.2; }
.ds-garment .button { fill: color-mix(in srgb, currentColor 40%, var(--muted)); }
.ds-garment .strap { stroke: currentColor; stroke-width: 3; }
.ds-maison { height: 1400px; }
.ds-maison .ds-top { position: relative; z-index: 2; }
.ds-m-open { position: relative; height: 600px; }
.ds-m-open h1 { position: absolute; z-index: 1; left: 44px; top: 24px; width: 580px; font-size: 116px; line-height: 108px; }
.ds-m-open p { position: absolute; left: 48px; top: 412px; width: 304px; font-size: 17px; line-height: 26px; }
.ds-m-open .ds-button { position: absolute; left: 48px; top: 532px; }
.ds-m-coat { position: absolute; left: 584px; top: -24px; width: 580px; height: 928px; }
.ds-m-run { position: relative; height: 312px; padding: 40px 48px 0; box-sizing: border-box; background: var(--surface); }
.ds-m-run h2 { font: 500 17px/24px var(--font-body); letter-spacing: 0; }
.ds-m-run dl { display: grid; grid-template-columns: repeat(5, auto); justify-content: space-between; margin-top: 24px; }
.ds-m-run dt { margin-left: -4px; font: 400 128px/128px var(--font-heading); letter-spacing: -.06em; }
.ds-m-run dd { margin-top: 16px; font-size: 16px; line-height: 24px; }
.ds-m-gone dt { letter-spacing: 0; color: transparent; -webkit-text-stroke: 1px var(--muted); }
.ds-m-gone dd { color: var(--danger); }
.ds-m-hem { position: relative; height: 312px; background: var(--foreground); color: var(--background); }
.ds-m-hem > div { position: absolute; left: 528px; top: 40px; width: 384px; }
.ds-m-hem h2 { font-size: 40px; line-height: 44px; }
.ds-m-hem div p { margin-top: 20px; color: color-mix(in srgb, var(--background) 78%, var(--foreground)); font-size: 16px; line-height: 25px; }
.ds-m-hem { overflow: hidden; }
.ds-m-legs { position: absolute; left: 16px; top: -612px; width: 420px; height: 868px; }
.ds-m-rule { position: absolute; left: 376px; top: 214px; width: 104px; height: 26px; stroke: var(--background); }
.ds-m-cut { position: absolute; left: 424px; top: 176px; font: 400 26px/32px var(--font-heading); }
.ds-m-end { display: flex; align-items: baseline; justify-content: space-between; padding: 24px 48px; }
.ds-m-end p { font: 400 40px/48px var(--font-heading); letter-spacing: -.04em; }
.ds-look { height: 760px; }
.ds-look-left, .ds-look-right { position: absolute; top: 0; bottom: 0; width: 480px; overflow: hidden; }
.ds-look-left { left: 0; background: var(--foreground); color: var(--background); }
.ds-look-right { left: 480px; }
.ds-look-word { position: absolute; left: 0; top: 200px; font: 400 368px/368px var(--font-heading); letter-spacing: -.07em; white-space: nowrap; }
.ds-look-right .ds-look-word { left: -480px; }
.ds-look-left .ds-garment { position: absolute; left: 40px; top: 88px; width: 400px; height: 640px; color: color-mix(in srgb, var(--background) 44%, var(--foreground)); }
.ds-look-dress { position: absolute; left: 0; top: 192px; width: 256px; height: 529px; color: var(--border); }
.ds-look-legs { position: absolute; left: 216px; top: 136px; width: 272px; height: 562px; color: color-mix(in srgb, var(--muted) 45%, var(--background)); }
.ds-look-title { position: absolute; left: 512px; top: 32px; font-size: 24px; line-height: 32px; letter-spacing: -.02em; }
.ds-look > p { position: absolute; font: 500 15px/20px var(--font-body); }
.ds-look > p span { display: block; font-weight: 400; }
.ds-look-a { left: 32px; top: 32px; color: var(--background); }
.ds-look-b { left: 512px; top: 88px; }
.ds-look-c { right: 32px; top: 32px; text-align: right; }`,
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('scissors')}Atelier</div><a href="#" aria-current="page">${i('house')}Overview</a><a href="#">${i('shopping-bag')}Orders<span class="ds-count">12</span></a><a href="#">${i('shirt')}Pieces</a><a href="#">${i('users')}Clients</a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">LC</span><span>Livia Conti<small>Store manager</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>This week</h2><button class="ds-button ds-button-secondary">Export sales</button><button class="ds-button">${i('plus')}Add piece</button></header>
<div class="ds-stats"><section class="ds-panel"><p class="ds-muted">Sales</p><strong>€70,840</strong><span class="ds-up">Up 9% on last week</span></section><section class="ds-panel"><p class="ds-muted">Orders</p><strong>184</strong><span class="ds-muted">128 online, 56 in the boutique</span></section><section class="ds-panel"><p class="ds-muted">To ship</p><strong>12</strong><span class="ds-muted">3 leave tomorrow by noon</span></section></div>
<div class="ds-split"><section class="ds-panel"><div class="ds-title"><h3>Orders by day</h3><span class="ds-key">Online</span><span class="ds-key ds-key-shop">Boutique</span></div><svg class="ds-chart" viewBox="0 0 337 230" role="img" aria-label="Saturday was the busiest day with 45 orders, 26 online and 19 in the boutique. The week had 184 orders.">${days
    .map(([day, online, shop], n) => {
      const x = n * 49.5
      const top = 202 - (online + shop) * 3.95
      return `<path class="bar-on" d="M${x} ${202 - online * 3.95}h40V202h-40z"/>${shop ? `<path class="bar-shop" d="M${x} ${top}h40v${shop * 3.95 - 2}h-40z"/>` : ''}<text class="value" text-anchor="middle" x="${x + 20}" y="${top - 7}">${online + shop}</text><text text-anchor="middle" x="${x + 20}" y="224">${day}</text>`
    })
    .join('')}<path class="grid" d="M0 202.5h337"/></svg></section>
<section class="ds-panel"><h3>Stock by size</h3><table class="ds-sizes"><thead><tr><th scope="col">Piece</th>${sizes.map((s) => `<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${stock.map(([name, counts]) => `<tr><th scope="row">${name}</th>${counts.map((c) => `<td${c < 3 ? ' class="ds-low"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="ds-muted">Reorder the overcoat in 42 first.</p></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Orders</h2><label class="ds-search">${i('search')}<input placeholder="Client or order number" aria-label="Search orders"></label><select class="ds-select" aria-label="Filter by status"><option>All statuses</option><option>To ship</option><option>In alteration</option><option>Canceled</option></select><button class="ds-button">${i('plus')}New order</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Order</th><th>Client</th><th>Piece</th><th>Delivery</th><th>Status</th><th class="ds-end">Total</th></tr></thead><tbody>${orders.map(([number, client, piece, detail, delivery, status, tone, total]) => `<tr><td>${number}</td><td><b>${client}</b></td><td>${piece}<small>${detail}</small></td><td>${delivery}</td><td><span class="ds-status${tone && ' ds-status-' + tone}">${status}</span></td><td class="ds-end">${total}</td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 184 orders this week</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Plans for your label</h2><p class="ds-muted">Billed monthly. No fee on sales.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per month</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Store settings</h2><p class="ds-muted">For the Via Solferino boutique and the online store.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Dispatch from</b><span class="ds-muted">Printed on courier labels and return slips</span></span><select class="ds-select"><option>Via Solferino, Milan</option><option>Warehouse, Prato</option></select></label><label class="ds-setting"><span><b>Returns</b><span class="ds-muted">Counted from the day of delivery</span></span><select class="ds-select"><option>14 days</option><option>30 days</option></select></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Offer alterations</b><span class="ds-muted">Clients can add sleeves or hem at checkout for €35</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Low stock email</b><span class="ds-muted">Sent when a size has fewer than three pieces</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Show sold out sizes</b><span class="ds-muted">Clients can ask to be told when a size returns</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<footer class="ds-savebar"><span class="ds-muted">Returns changed from 30 to 14 days</span><button class="ds-button ds-button-secondary">Discard</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1400,
    html: () =>
      `<div class="ds-page ds-maison"><header class="ds-top"><span>Atelier</span><a href="#">Stock</a><a href="#">Alterations</a><a href="#">Plans</a><a href="#">Sign in</a></header>
<section class="ds-m-open"><h1>Know which size is left</h1><svg class="ds-garment ds-m-coat" viewBox="0 0 400 640" aria-hidden="true">${coat}</svg><p>Atelier counts every piece by size, in the boutique and on the website. When the last 42 goes, it goes in both.</p><a class="ds-button" href="#">Set up your store</a></section>
<section class="ds-m-run" aria-label="Wool overcoat, pieces left in each size"><h2>Wool overcoat</h2><dl>${sizes.map((s, n) => `<div${sizeRun[n] ? '' : ' class="ds-m-gone"'}><dt>${s}</dt><dd>${sizeRun[n] ? sizeRun[n] + ' left' : 'Sold out'}</dd></div>`).join('')}</dl></section>
<section class="ds-m-hem"><svg class="ds-garment ds-m-legs" viewBox="0 0 300 620" aria-hidden="true">${trousers}</svg><svg class="ds-m-rule" viewBox="0 0 104 26" aria-hidden="true"><path d="M0 .5h104M0 25.5h104M92 .5v25"/></svg><p class="ds-m-cut">2 cm</p><div><h2>The hem travels with the order</h2><p>Note the alteration when you take the order. The tailor gets the measure and €35 goes on the bill.</p></div></section>
<footer class="ds-m-end"><p>From €29 a month</p><a href="#">Compare the three plans</a></footer></div>`,
  },
  Creative: {
    name: 'Lookbook',
    summary: 'A lookbook spread with three drawn garments over cropped type.',
    height: 760,
    html: () =>
      `<div class="ds-page ds-look"><div class="ds-look-left"><svg class="ds-garment" viewBox="0 0 400 640" aria-hidden="true">${coat}</svg><span class="ds-look-word" aria-hidden="true">Winter</span></div><div class="ds-look-right"><svg class="ds-garment ds-look-legs" viewBox="0 0 300 620" aria-hidden="true">${trousers}</svg><span class="ds-look-word" aria-hidden="true">Winter</span><svg class="ds-garment ds-look-dress" viewBox="0 0 300 620" aria-hidden="true">${dress}</svg></div><h1 class="ds-look-title">Winter collection</h1><p class="ds-look-a">Wool overcoat<span>Double faced, half lined</span><span>€690</span></p><p class="ds-look-b">Silk slip dress<span>Cut on the bias</span><span>€420</span></p><p class="ds-look-c">Pleated trousers<span>Pressed crease</span><span>€240</span></p></div>`,
  },
}
