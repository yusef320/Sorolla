import type { Screens } from './screens'

const rows = [
  ['Nordhaus', 'NH', 'Invoice 0418', 'Paid', 'good', '3 March', '€6,240.00'],
  ['Atelier Brune', 'AB', 'Invoice 0417', 'Due soon', 'new', '9 March', '€2,180.00'],
  ['Studio Pilar', 'SP', 'Invoice 0416', 'Overdue', 'bad', '24 February', '€940.00'],
  ['Kaito Works', 'KW', 'Invoice 0415', 'Paid', 'good', '21 February', '€3,615.00'],
  ['Harbor Foods', 'HF', 'Invoice 0414', 'Draft', '', '18 February', '€1,320.00'],
]
const plans = [
  [
    'Starter',
    '€0',
    'For one person getting organized',
    'Start free',
    ['1 account', '20 invoices a month', 'Email support'],
  ],
  [
    'Team',
    '€24',
    'For companies with shared spending',
    'Try Team',
    ['5 accounts and 10 cards', 'Unlimited invoices', 'Approval rules', 'Export to your accountant'],
  ],
  [
    'Business',
    '€79',
    'For finance teams with several entities',
    'Talk to sales',
    ['Unlimited accounts', 'Multiple entities', 'Single sign-on'],
  ],
] as const

export const ledger: Screens = {
  Dashboard: (
    i,
  ) => `<div class="ds-shell"><aside class="ds-side"><div class="ds-brand">${i('landmark')}Ledger</div><a href="#" aria-current="page">${i('house')}Overview</a><a href="#">${i('receipt')}Invoices<span class="ds-count">4</span></a><a href="#">${i('credit-card')}Cards</a><a href="#">${i('settings')}Settings</a><div class="ds-account"><span class="ds-avatar">MO</span><span>Mara Okafor<small>Admin</small></span></div></aside>
<main class="ds-main"><header class="ds-head"><h2>Overview</h2><button class="ds-button ds-button-secondary">Export report</button><button class="ds-button">${i('arrow-up-right')}Send payment</button></header>
<div class="ds-stats"><section class="ds-panel"><p class="ds-muted">Balance</p><strong>€48,290</strong><span class="ds-up">Up 8.4% this month</span></section><section class="ds-panel"><p class="ds-muted">Money in</p><strong>€21,640</strong><span class="ds-up">Up 12% this month</span></section><section class="ds-panel"><p class="ds-muted">Money out</p><strong>€13,875</strong><span class="ds-down">Up 5% this month</span></section></div>
<div class="ds-split"><section class="ds-panel"><h3>Balance, last six months</h3><svg class="ds-chart" viewBox="0 0 400 230" role="img" aria-label="Balance rose from €31,000 in October to €48,290 in March"><path class="grid" d="M0 20h400M0 80h400M0 140h400"/><path class="area" d="M8 164 85 138 162 147 239 100 316 78 392 32V200H8z"/><path class="line" d="M8 164 85 138 162 147 239 100 316 78 392 32"/><text x="0" y="224">Oct</text><text x="74" y="224">Nov</text><text x="151" y="224">Dec</text><text x="229" y="224">Jan</text><text x="306" y="224">Feb</text><text x="376" y="224">Mar</text></svg></section>
<section class="ds-panel"><h3>Recent activity</h3><ul class="ds-feed"><li><span class="ds-tile">${i('receipt')}</span><div>Nordhaus<small>Invoice 0418</small></div><span>+€6,240</span></li><li><span class="ds-tile">${i('landmark')}</span><div>Studio rent<small>Due 1 March</small></div><span>−€1,900</span></li><li><span class="ds-tile">${i('credit-card')}</span><div>Team card<small>Train to Lyon</small></div><span>−€84</span></li><li><span class="ds-tile">${i('wallet')}</span><div>Savings<small>Monthly transfer</small></div><span>−€500</span></li></ul></section></div></main></div>`,
  Table: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><h2>Invoices</h2><label class="ds-search">${i('search')}<input placeholder="Search invoices" aria-label="Search invoices"></label><button class="ds-button">${i('plus')}New invoice</button></header>
<div class="ds-panel ds-table-wrap"><table class="ds-table"><thead><tr><th>Client</th><th>Invoice</th><th>Status</th><th>Due</th><th class="ds-end">Amount</th></tr></thead><tbody>${rows.map(([name, initials, item, status, tone, date, value]) => `<tr><td><span class="ds-person"><span class="ds-avatar">${initials}</span><b>${name}</b></span></td><td>${item}</td><td><span class="ds-status${tone && ' ds-status-' + tone}">${status}</span></td><td>${date}</td><td class="ds-end">${value}</td></tr>`).join('')}</tbody></table><footer class="ds-foot"><span class="ds-muted">1 to 5 of 48 invoices</span><button class="ds-button ds-button-secondary" disabled>Previous</button><button class="ds-button ds-button-secondary">Next</button></footer></div></div>`,
  Pricing: (i) =>
    `<div class="ds-screen"><header class="ds-head"><div><h2>Pick a plan for your company</h2><p class="ds-muted">Prices are per month. Change or cancel whenever you like.</p></div></header><div class="ds-plans">${plans.map(([name, price, text, action, features], n) => `<section class="ds-panel ds-plan${n === 1 ? ' ds-plan-best' : ''}"><header><h3>${name}</h3></header><strong>${price}<small>per month</small></strong><p class="ds-muted">${text}</p><ul>${features.map((f) => `<li>${i('check')}${f}</li>`).join('')}</ul><button class="ds-button${n === 1 ? '' : ' ds-button-secondary'}">${action}</button></section>`).join('')}</div></div>`,
  Settings: (
    i,
  ) => `<div class="ds-screen"><header class="ds-head"><div><h2>Payment settings</h2><p class="ds-muted">These apply to everyone in Okafor Studio.</p></div></header>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Approve large payments</b><span class="ds-muted">Ask an admin before sending more than €1,000</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Invoice reminders</b><span class="ds-muted">Email clients three days before the due date</span></span><input class="ds-switch" type="checkbox" role="switch" checked></label><label class="ds-setting"><span><b>Card alerts</b><span class="ds-muted">Notify the cardholder after every purchase</span></span><input class="ds-switch" type="checkbox" role="switch"></label></section>
<section class="ds-panel ds-group"><label class="ds-setting"><span><b>Default account</b><span class="ds-muted">Used for new payments and invoices</span></span><select class="ds-select"><option>Operating account</option><option>Savings account</option></select></label><label class="ds-setting"><span><b>Payment terms</b><span class="ds-muted">Added to every new invoice</span></span><select class="ds-select"><option>14 days</option><option>30 days</option></select></label></section>
<footer class="ds-savebar"><span class="ds-muted">You have unsaved changes</span><button class="ds-button ds-button-secondary">Discard</button><button class="ds-button">${i('check')}Save changes</button></footer></div>`,
  Landing: {
    height: 1304,
    html: (
      i,
    ) => `<div class="ds-page ds-ledger"><header class="ds-top"><span>Ledger</span><a href="#">Invoices</a><a href="#">Cards</a><a href="#">Pricing</a><a class="ds-button ds-button-secondary" href="#">Sign in</a></header>
<section class="ds-hero"><div><h1>Every invoice, matched to its payment</h1><p>Ledger reads your bank feed and settles invoices as the money arrives. You only see the ones that need you.</p><a class="ds-button" href="#">Open an account</a></div>
<figure class="ds-sheet" aria-label="Statement for March with three matched payments and one waiting"><header><b>Statement</b><span>March</span></header><dl>${[
      ['Nordhaus', 'Invoice 0418', '6,240.00', 1],
      ['Kaito Works', 'Invoice 0415', '3,615.00', 1],
      ['Studio Pilar', 'Invoice 0416', '940.00', 0],
      ['Harbor Foods', 'Invoice 0414', '1,320.00', 1],
    ]
      .map(
        ([name, item, value, ok]) =>
          `<div${ok ? '' : ' class="ds-open"'}><dt>${name}<small>${ok ? item : 'Ask about ' + String(item).toLowerCase()}</small></dt><dd>${value}</dd>${ok ? i('check') : i('bell')}</div>`,
      )
      .join('')}</dl><footer><span>Matched</span><b>€11,175.00</b></footer></figure></section>
<section class="ds-month"><h2>Close the month on the first</h2><ol>${Array.from({ length: 30 }, (_, n) => `<li${n === 0 ? ' class="ds-done"' : ''}>${n + 1}</li>`).join('')}</ol><p>Receipts attach themselves to card payments, so the books are ready when the month ends.</p></section>
<section class="ds-lines"><h2>What it costs</h2><dl><div><dt>One person</dt><dd>€0</dd></div><div><dt>A team with shared cards</dt><dd>€24</dd></div><div><dt>Several companies</dt><dd>€79</dd></div></dl><p>Per month, with VAT added at checkout.</p></section></div>`,
  },
  Creative: {
    name: 'YearInReview',
    summary: 'A yearly summary to share, with one bar for every €10,000 earned.',
    height: 640,
    html: () =>
      `<div class="ds-page ds-year"><h1>€1.14 million</h1><p>Okafor Studio invoiced 412 times in 2026. Each bar is €10,000.</p><ol>${[6, 7, 8, 7, 9, 11, 10, 5, 11, 12, 13, 15].map((n, m) => `<li><span>${'<i></i>'.repeat(n)}</span><b>${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[m]}</b></li>`).join('')}</ol><footer><span>December was the best month</span><span>Ledger</span></footer></div>`,
  },
  css: `.ds-hero { display: grid; grid-template-columns: 1fr 400px; gap: 56px; padding: 56px 48px 0; }
.ds-ledger h1 { font-size: 60px; line-height: 62px; }
.ds-hero p { margin: 24px 0 32px; color: var(--muted); font-size: 18px; line-height: 28px; }
.ds-sheet { align-self: start; padding: 28px 28px 24px; border-radius: 4px; background: var(--surface); box-shadow: 0 0 0 1px var(--border), var(--shadow-card); transform: rotate(1.5deg); }
.ds-sheet header, .ds-sheet footer { display: flex; justify-content: space-between; align-items: baseline; }
.ds-sheet header { padding-bottom: 16px; border-bottom: 2px solid var(--foreground); font-size: 18px; }
.ds-sheet dl > div { display: grid; grid-template-columns: 1fr auto 20px; gap: 14px; align-items: center; padding: 13px 0; border-bottom: 1px solid var(--border); }
.ds-sheet dt { font: 500 15px/20px var(--font-body); }
.ds-sheet small { display: block; color: var(--muted); font: 400 13px/18px var(--font-body); }
.ds-sheet dd, .ds-sheet footer b { font-variant-numeric: tabular-nums; }
.ds-sheet .ds-icon { color: var(--success); }
.ds-sheet .ds-open { margin: 0 -28px; padding-inline: 28px; background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-sheet .ds-open :is(small, .ds-icon) { color: inherit; }
.ds-sheet footer { padding-top: 18px; font-size: 18px; }
.ds-month { display: grid; grid-template-columns: 1fr 400px; column-gap: 56px; margin-top: 72px; padding: 56px 48px; background: var(--foreground); color: var(--background); }
.ds-ledger h2 { font-size: 36px; line-height: 42px; }
.ds-month ol { grid-row: span 2; display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
.ds-month li { display: grid; place-items: center; height: 44px; border-radius: 6px; font-variant-numeric: tabular-nums; color: color-mix(in srgb, var(--background) 62%, var(--foreground)); }
.ds-month .ds-done { background: var(--accent); color: var(--on-accent); font-weight: 600; }
.ds-month p { align-self: end; color: color-mix(in srgb, var(--background) 78%, var(--foreground)); }
.ds-lines { display: grid; grid-template-columns: 1fr 560px; padding: 64px 48px; }
.ds-lines div { display: flex; justify-content: space-between; align-items: baseline; padding: 14px 0; border-bottom: 1px solid var(--border); font-size: 18px; }
.ds-lines div:first-child { padding-top: 4px; }
.ds-lines dd { font: 500 28px/32px var(--font-body); font-variant-numeric: tabular-nums; }
.ds-lines p { grid-column: 2; padding-top: 16px; color: var(--muted); }
.ds-year { height: 640px; padding: 44px 48px; background: var(--accent); color: var(--on-accent); }
.ds-year h1 { font-size: 112px; line-height: 112px; letter-spacing: -.055em; }
.ds-year p { margin-top: 14px; font-size: 18px; }
.ds-year ol { position: absolute; left: 48px; right: 48px; bottom: 84px; display: grid; grid-template-columns: repeat(12, 1fr); gap: 12px; align-items: end; }
.ds-year li span { display: grid; gap: 4px; }
.ds-year i { height: 16px; background: var(--on-accent); }
.ds-year li b { display: block; margin-top: 10px; font: 400 15px/20px var(--font-body); }
.ds-year footer { position: absolute; left: 48px; right: 48px; bottom: 32px; display: flex; justify-content: space-between; font-weight: 500; }
`,
}
