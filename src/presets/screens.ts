import type { IconName } from '../system-icons'

// Product screens people can start a SaaS design from. Every template has the
// same four, filled with its own subject. Shared rules live in screenCss.
export type Icon = (name: IconName) => string
export type Screens = {
  Dashboard: (i: Icon) => string
  Table: (i: Icon) => string
  Pricing: (i: Icon) => string
  Settings: (i: Icon) => string
  // A marketing page with its own layout, not a skin over a shared one.
  Landing: { height: number; html: (i: Icon) => string }
  // One expressive piece that suits the subject: a poster, a menu, a lookbook.
  Creative: { name: string; summary: string; height: number; html: (i: Icon) => string }
  // Rules for this template only. Prefix every selector with .ds-
  css?: string
}
export const screenInfo = {
  Dashboard: [560, 'An app shell with navigation, key figures, a chart and recent activity.'],
  Table: [512, 'A list with search, status and paging.'],
  Pricing: [534, 'Three plans with one recommended choice.'],
  Settings: [580, 'Grouped preferences with switches, a select and a save bar.'],
} as const

export const screenCss = `.ds-page { position: relative; width: 960px; overflow: hidden; background: var(--background); color: var(--foreground); }
.ds-page :where(h1, h2, h3, h4, p, ul, ol, dl, dd, figure, blockquote) { margin: 0; padding: 0; list-style: none; }
.ds-page :where(h1, h2) { font-family: var(--font-heading); font-weight: var(--ds-weight); letter-spacing: var(--ds-tracking); text-wrap: balance; }
.ds-page :where(a) { color: inherit; }
.ds-page .ds-button { white-space: nowrap; text-decoration: none; }
.ds-page .ds-button:not(.ds-button-secondary) { color: var(--on-accent); }
.ds-top { display: flex; align-items: center; gap: 28px; height: 80px; padding: 0 48px; font: 500 15px/20px var(--font-body); }
.ds-top > :first-child { margin-right: auto; font: var(--ds-weight) 22px/28px var(--font-heading); letter-spacing: -.02em; }
.ds-top a { text-decoration: none; }
.ds-screen { width: 960px; box-sizing: border-box; padding: 32px; }
:is(.ds-screen, .ds-main) :is(h2, h3, h4, p, ul, dl, dd, figure) { margin: 0; padding: 0; list-style: none; }
:is(.ds-screen, .ds-main) h2 { font: var(--ds-weight) 30px/36px var(--font-heading); letter-spacing: var(--ds-tracking); }
:is(.ds-screen, .ds-main) h3 { font: 600 16px/22px var(--font-body); }
:is(.ds-screen, .ds-main) .ds-button { min-height: 40px; padding: 0 16px; font-size: 14px; white-space: nowrap; }
:is(.ds-screen, .ds-main) .ds-button .ds-icon { width: 18px; height: 18px; }
.ds-muted { color: var(--muted); font: 400 14px/20px var(--font-body); }
.ds-head { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; }
.ds-head > :first-child { margin-right: auto; }
.ds-panel { padding: 20px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow-card); }
.ds-shell { display: grid; grid-template-columns: 208px 1fr; width: 960px; min-height: 560px; }
.ds-side { display: flex; flex-direction: column; gap: 4px; padding: 22px 14px; border-right: 1px solid var(--border); background: var(--surface); }
.ds-brand { display: flex; align-items: center; gap: 10px; padding: 0 10px 20px; font: var(--ds-weight) 20px/28px var(--font-heading); letter-spacing: -.02em; }
.ds-brand .ds-icon { color: var(--accent); }
.ds-side a { display: flex; align-items: center; gap: 11px; height: 40px; padding: 0 11px; border-radius: min(var(--radius-control), 12px); color: var(--muted); font: 500 14px/20px var(--font-body); text-decoration: none; }
.ds-side a:hover { background: var(--surface-muted); color: var(--foreground); }
.ds-side a[aria-current] { background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-side a .ds-count { margin-left: auto; font-variant-numeric: tabular-nums; }
.ds-account { display: flex; align-items: center; gap: 10px; margin-top: auto; padding: 8px 10px 0; font: 500 14px/18px var(--font-body); }
.ds-account small { display: block; color: var(--muted); font: 400 12px/16px var(--font-body); }
.ds-avatar { display: grid; place-items: center; width: 34px; height: 34px; flex: none; border-radius: min(var(--radius-control), 50%); background: var(--accent-soft); color: var(--on-accent-soft); font: 600 13px/1 var(--font-body); }
.ds-main { display: grid; gap: 16px; align-content: start; min-width: 0; padding: 26px 28px; }
.ds-main .ds-head { margin-bottom: 4px; }
.ds-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
.ds-stats .ds-panel { padding: 16px 18px; }
.ds-stats strong { display: block; margin: 5px 0 3px; font: var(--ds-weight) 28px/34px var(--font-heading); letter-spacing: var(--ds-tracking); font-variant-numeric: tabular-nums; }
.ds-up { color: var(--success); font: 500 13px/18px var(--font-body); }
.ds-down { color: var(--danger); font: 500 13px/18px var(--font-body); }
.ds-split { display: grid; grid-template-columns: 1.55fr 1fr; gap: 14px; }
.ds-split .ds-panel { min-width: 0; }
.ds-chart { display: block; width: 100%; height: 215px; margin-top: 14px; overflow: visible; fill: none; }
.ds-chart .grid { stroke: var(--border); }
.ds-chart .area { fill: var(--accent); opacity: .12; }
.ds-chart .line { stroke: var(--accent); stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; }
.ds-chart .bar { fill: var(--accent-soft); }
.ds-chart .bar-on { fill: var(--accent); }
.ds-chart text { fill: var(--muted); font: 400 12px var(--font-body); }
.ds-feed li { display: flex; align-items: center; gap: 11px; padding: 10px 0; font: 500 14px/19px var(--font-body); }
.ds-feed li + li { border-top: 1px solid var(--border); }
.ds-feed li:last-child { padding-bottom: 0; }
.ds-feed small { display: block; color: var(--muted); font: 400 12px/17px var(--font-body); }
.ds-feed li > :last-child:not(div) { margin-left: auto; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ds-feed .ds-tile { width: 34px; height: 34px; border-radius: min(var(--radius-control), 10px); }
.ds-feed .ds-icon { width: 17px; height: 17px; }
.ds-search { display: flex; align-items: center; gap: 9px; width: 220px; height: 40px; padding: 0 12px; box-sizing: border-box; border: 1px solid var(--border); border-radius: min(var(--radius-control), 14px); background: var(--surface); color: var(--muted); }
.ds-search input { min-width: 0; width: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--foreground); font: 400 14px/20px var(--font-body); }
.ds-search input::placeholder { color: var(--muted); opacity: 1; }
.ds-search:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.ds-search .ds-icon { width: 17px; height: 17px; }
.ds-table-wrap { padding: 0; overflow: hidden; }
.ds-table { width: 100%; border-collapse: collapse; font: 400 14px/20px var(--font-body); text-align: left; }
.ds-table th { padding: 11px 20px; background: var(--surface-muted); color: var(--muted); font-weight: 500; font-size: 13px; }
.ds-table td { height: 56px; padding: 0 20px; border-top: 1px solid var(--border); }
.ds-table tbody tr:hover { background: color-mix(in srgb, var(--surface-muted) 55%, var(--surface)); }
.ds-table b { font-weight: 500; }
.ds-table .ds-end { text-align: right; font-variant-numeric: tabular-nums; }
.ds-person { display: flex; align-items: center; gap: 11px; }
.ds-status { display: inline-block; padding: 3px 10px; border-radius: min(var(--radius-control), 14px); background: var(--surface-muted); color: var(--muted); font: 500 13px/18px var(--font-body); }
.ds-status-good { background: color-mix(in srgb, var(--success) 13%, var(--surface)); color: var(--success); }
.ds-status-bad { background: color-mix(in srgb, var(--danger) 11%, var(--surface)); color: var(--danger); }
.ds-status-new { background: var(--accent-soft); color: var(--on-accent-soft); }
.ds-foot { display: flex; align-items: center; gap: 8px; padding: 12px 20px; border-top: 1px solid var(--border); }
.ds-foot > :first-child { margin-right: auto; }
.ds-screen .ds-foot .ds-button { min-height: 34px; padding: 0 13px; }
.ds-plans { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; align-items: stretch; }
.ds-plan { display: flex; flex-direction: column; gap: 14px; padding: 24px; }
.ds-plan header { display: flex; align-items: center; justify-content: space-between; min-height: 26px; }
.ds-plan strong { font: var(--ds-weight) 40px/44px var(--font-heading); letter-spacing: var(--ds-tracking); }
.ds-plan strong small { margin-left: 5px; color: var(--muted); font: 400 14px/20px var(--font-body); letter-spacing: 0; }
.ds-plan ul { display: grid; gap: 10px; padding: 16px 0 6px; border-top: 1px solid var(--border); font: 400 14px/20px var(--font-body); }
.ds-plan li { display: flex; gap: 9px; }
.ds-plan li .ds-icon { width: 18px; height: 18px; margin-top: 1px; color: var(--accent); }
.ds-plan .ds-button { margin-top: auto; }
.ds-plan > p { min-height: 40px; }
.ds-plan-best { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent), var(--ds-lift); }
.ds-group { padding: 4px 20px; }
.ds-group + .ds-group, .ds-group + .ds-savebar { margin-top: 16px; }
.ds-setting { display: flex; align-items: center; gap: 20px; min-height: 68px; }
.ds-setting + .ds-setting { border-top: 1px solid var(--border); }
.ds-setting > :first-child { flex: 1; }
.ds-setting b { display: block; font: 500 15px/21px var(--font-body); }
.ds-switch { position: relative; appearance: none; width: 42px; height: 25px; margin: 0; flex: none; border-radius: min(calc(var(--radius-control) * 2), 13px); background: color-mix(in srgb, var(--muted) 55%, var(--surface)); cursor: pointer; transition: background-color .15s; }
.ds-switch::before { content: ""; position: absolute; left: 3px; top: 3px; width: 19px; height: 19px; border-radius: min(calc(var(--radius-control) * 2), 10px); background: var(--surface); transition: transform .15s; }
.ds-switch:checked { background: var(--accent); }
.ds-switch:checked::before { transform: translateX(17px); background: var(--on-accent); }
.ds-switch:focus-visible, .ds-select:focus-visible, .ds-side a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ds-select { height: 40px; min-width: 190px; appearance: none; padding: 0 34px 0 12px; border: 1px solid var(--border); border-radius: min(var(--radius-control), 14px); background: linear-gradient(45deg, transparent 50%, var(--muted) 50%) right 17px center / 5px 5px no-repeat, linear-gradient(135deg, var(--muted) 50%, transparent 50%) right 12px center / 5px 5px no-repeat, var(--surface); color: var(--foreground); font: 400 14px/20px var(--font-body); }
.ds-savebar { display: flex; align-items: center; gap: 10px; }
.ds-savebar > :first-child { margin-right: auto; }
`
