import { normalize, uid, parse } from './html'
import type { Board, Design, Kind, DeviceKind } from './model'
export const starterDevices: Record<'prototype' | 'mockup', DeviceKind> = {
  prototype: 'none',
  mockup: 'iphone',
}
export const formats = {
  website: ['Website', 1440, 900, 'Desktop and mobile'],
  slides: ['Slides', 1280, 720, 'Presentation · 16:9'],
  video: ['Video', 1280, 720, 'Clips and animation'],
  document: ['Document', 794, 1123, 'Paged · A4'],
  brief: ['One-pager', 816, 1056, 'Letter'],
  prototype: ['Prototype', 390, 844, 'Linked screens'],
  mockup: ['Mockup', 390, 844, 'Responsive UI'],
  poster: ['Poster', 1080, 1520, 'Portrait'],
  social: ['Social post', 1080, 1080, 'Square'],
  animation: ['App animation', 320, 320, 'Reusable UI animation'],
  motion: ['Motion', 1280, 720, 'Animated scene'],
  free: ['Freeform', 1200, 800, 'Custom canvas'],
} as const
const base = `*{box-sizing:border-box}body{margin:0;min-height:100vh;font:20px "Helvetica Neue",Arial,sans-serif;background:#fff;color:#202524}h1,h2,p{margin:0}button,input{font:inherit;border:none}button{cursor:pointer}h1,h2{letter-spacing:-.025em;word-spacing:.025em;line-height:1;font-weight:500}img{object-fit:cover} `
export const doc = (css: string, body: string) =>
  `<html><head><style>${base}${css}</style></head><body>${body}</body></html>`
export function board(name: string, w: number, h: number, html = doc('', ''), x = 0, y = 0): Board {
  return { id: uid(), name, w, h, x, y, html: normalize(html), pins: [] }
}
const icon = `<svg viewBox="0 0 62 32" width="62" height="32" fill="currentColor">${[10, 18, 24, 32, 24, 18, 10].map((h, i) => `<rect x="${i * 9}" y="${16 - h / 2}" width="6" height="${h}"/>`).join('')}</svg>`
const ink = '#21201e',
  paperWhite = '#f4f1e7',
  lacquer = '#ff4c1b'
const type = `
body{color:${ink};background:${paperWhite};overflow:hidden;padding:4.7vw 5.2vw;font-size:1.75vw}
header{display:flex;align-items:center;font-size:1.72vw;letter-spacing:-.035em;font-weight:500;gap:.8vw}
header svg{width:3.1vw;height:auto;color:${lacquer}}
h1{font-size:7vw;font-weight:500;letter-spacing:-.043em;word-spacing:0;line-height:.98}
p{font-size:2.16vw;line-height:1.28;letter-spacing:-.018em}
`
const mark = `<header>${icon}<span>Forma</span></header>`
const plan = `<svg class="plan" viewBox="0 0 490 536" fill="none" stroke="currentColor" stroke-width="2">
<path d="M206 525H12V12H478V525H284" stroke-width="7"/>
<path d="M206 524V447A77 77 0 0 1 283 524" stroke-width="1.1"/>
<path d="M201 33H289V79H201Z"/><circle cx="235" cy="56" r="17"/><path d="M267 42V65L257 71"/>
${[99, 391]
  .map(
    (
      x,
      i,
    ) => `<g transform="translate(${x} 94) rotate(${i ? 20 : -20})"><path d="M-23 -29H23V0H-23Z" stroke="none" fill="${lacquer}"/>
${Array.from({ length: 11 }, (_, n) => {
  const a = 26 + n * 11
  return `<path d="M-${a * 0.78} ${a * 0.625}Q0 ${a * 1.35} ${a * 0.78} ${a * 0.625}" stroke="${lacquer}" stroke-width="2.6"/>`
}).join('')}</g>`,
  )
  .join('')}
${Array.from(
  { length: 18 },
  (_, i) => `<g transform="translate(${75 + (i % 6) * 68} ${260 + Math.floor(i / 6) * 73})">
<rect x="-20" y="-19" width="40" height="36" rx="8"/><path d="M-21 17Q0 25 21 17" stroke-width="5"/></g>`,
).join('')}</svg>`
const record = `<svg class="record" viewBox="-250 -250 500 500"><circle r="250" fill="${ink}"/>
<g fill="none" stroke="${lacquer}" stroke-width=".92">${Array.from({ length: 54 }, (_, i) => `<circle r="${91 + i * 2.88}" opacity="${i % 13 === 0 ? 0.12 : 0.7}"/>`).join('')}</g>
<circle r="81" fill="${lacquer}"/><circle r="6" fill="${ink}"/></svg>`

const slides = [
  doc(
    type +
      `
 img.hero{position:absolute;inset:0;width:100%;height:100%;z-index:-1}
 .stamp{color:${lacquer};width:6.25vw;height:auto}
 h1{position:absolute;top:31%;left:4.2vw;font-size:15.65vw;line-height:.96;letter-spacing:-.026em;font-weight:600}
 h2{position:absolute;top:60%;left:5.25vw;font-size:4.42vw;line-height:1.07;letter-spacing:-.03em;font-weight:400}
 p{position:absolute;bottom:4.35vw;font-size:1.66vw;letter-spacing:-.01em;line-height:1.27;font-weight:450}
 `,
    `<img class="hero" src="@asset(forma)" alt="Walnut loudspeaker with a vermilion face">
 ${icon.replace('<svg', '<svg class="stamp"')}
 <h1 data-s="headline">Forma</h1><h2>A listening room</h2>
 <p>Oltrarno, Florence<br>Autumn 2026</p>`,
  ),
  doc(
    type +
      `
 body{background:${ink};color:${paperWhite}}
 .plan{position:absolute;top:8%;right:5.2vw;width:43vw;height:84%}
 h1{margin-top:11vw}
 p{margin-top:2.2vw;max-width:36vw}
 `,
    `${mark}${plan}<h1>The room</h1><p>An old workshop in Florence becomes a place to listen. Eighteen seats face a pair of speakers, with a single turntable between them.</p>`,
  ),
  doc(
    type +
      `
 h1{margin:4.5vw 0 3vw;font-size:6.2vw}
 section{display:flex;gap:1.5vw}article{width:29vw}
 figure{margin:0;overflow:hidden;height:23vw;position:relative;background:${ink}}
 img{position:absolute;width:480%;height:auto}
 article:nth-child(1) img{width:930%;top:-90%;left:-745%}
 article:nth-child(2) img{width:410%;top:-28%;left:-210%}
 article:nth-child(3) img{width:560%;top:-169%;left:-321%}
 p{margin-top:1.35vw;font-weight:500;font-size:1.96vw}
 `,
    `${mark}<h1>Three materials</h1><section>${['Walnut veneer', 'Vermilion lacquer', 'Pressed paper'].map((m) => `<article><figure><img src="@asset(forma)" alt="${m} detail"></figure><p>${m}</p></article>`).join('')}</section>`,
  ),
  doc(
    type + `h1{margin:10vw 0 3vw}p{width:55vw}`,
    `${mark}<h1>Slide title</h1><p>Tell the story behind this part of the project.</p>`,
  ),
]
const finale = [
  doc(
    type +
      `
 body{background:${lacquer}}
 header svg{color:inherit}
 .record{position:absolute;right:-20vw;width:73vw;top:-8.5vw}
 h1{font-size:7.4vw;margin:9vw 0 2.4vw}
 p{width:34vw}
 `,
    `${mark}${record}<h1>One record.<br>Both sides.</h1><p>A guest picks an album and tells us why. The lights go down. We listen all the way through.</p>`,
  ),
  doc(
    type +
      `
 img{position:absolute;left:0;top:0;width:48%;height:100%;object-position:72% center}
 body{padding-left:53.4vw}
 h1{font-size:6.1vw;margin:8vw 0 2.5vw}
 p{max-width:36vw}
 footer{position:absolute;bottom:4.7vw;border-top:1px solid;padding-top:1.5vw;width:40vw}
 `,
    `<img src="@asset(florence)" alt="The skyline of Florence at daybreak">${mark}<h1>The first night</h1><p>A portrait of Florence in sound, from the first church bells to the last shutters closing along the Arno.</p><footer>Friday, 16 October &nbsp; · &nbsp; 19:30</footer>`,
  ),
  doc(
    type +
      `
 body{background:${ink};color:${paperWhite}}
 h1{font-size:9.6vw;margin-top:8.5vw}
 .sound{width:91vw;height:11vw;display:flex;gap:.34vw;align-items:center;position:absolute;left:4.9vw;bottom:5vw}
 i{width:.68vw;background:${lacquer}}
 p{margin-top:2.4vw}
 `,
    `${mark}<h1>Come listen.</h1><p>Reserve a seat at the studio in Oltrarno.</p><div class="sound">${Array.from({ length: 90 }, (_, i) => `<i style="height:${8 + 87 * Math.pow(Math.sin(i * 0.141), 2) * (0.6 + 0.4 * Math.cos(i * 0.47))}%"></i>`).join('')}</div>`,
  ),
]
export function demoDeck(): Design {
  const names = ['Cover', 'The room', 'Three materials', 'The ritual', 'The first night', 'Invitation']
  return {
    id: uid(),
    kind: 'slides',
    name: 'Forma',
    frames: [...slides.slice(0, 3), ...finale].map((html, i) => board(names[i], 1280, 720, html)),
    duration: 4,
    heading: '',
  }
}

const landing = doc(
  `
body{color:white;background:#42362c;overflow:hidden}
.hero{position:fixed;inset:0;width:100%;height:100%;z-index:-2;filter:saturate(.76);object-position:70% 50%}
body:before{content:"";position:fixed;inset:0;background:linear-gradient(#17172566,#17172517 37%,#110f1355 65%,#110f13a8);z-index:-1}
header,footer,.search{display:flex;align-items:center;gap:22px}
header,footer{margin:0 6vw}
header{padding-top:40px}
strong{font-size:38px;letter-spacing:-.043em;margin-right:auto}
a{font-size:17px;color:white;text-decoration:none}
button{color:white;border-radius:48px;background:${lacquer};padding:14px 26px;font-size:17px;font-weight:500}
footer{position:absolute;bottom:7.8%;left:0;right:0;justify-content:space-between;align-items:end}
h1{font-size:5vw;line-height:1.04;letter-spacing:-.045em;font-weight:450}
.search{width:32%;background:white;color:#211916;padding:8px 8px 8px 26px;border-radius:60px;justify-content:space-between}
input{width:75%;font-size:18px;outline:none}
.search button{padding:0;width:49px;height:49px;font-size:29px;line-height:48px}
@media(max-width:700px){header,footer{margin:0 5vw}header{padding-top:max(58px,7vh)}strong{font-size:29px}header a{display:none}header button{font-size:14px;padding:11px 18px}
footer{bottom:42%;flex-direction:column;align-items:center;gap:29px}h1{font-size:7.7vw;text-align:center}.search{width:100%;padding:6px 6px 6px 21px}input{font-size:15px}.hero{object-position:75% 50%}}
`,
  `<img class="hero" src="@asset(florence)"><header><strong>Forma</strong><a>Listening sessions</a><button data-go="3">Book a seat</button></header><footer><h1 data-s="headline">Listen to Florence.<br>One evening at a time.</h1><div class="search"><input aria-label="Session" value="Friday, 16 October at 19:30"><button data-go="3">→</button></div></footer>`,
)

function phone(second = false) {
  return doc(
    `
 body{background:linear-gradient(#17181455,#10101077),url('@asset(ridge)') center / cover;color:white;padding:60px 20px 40px;overflow:auto}
 header{display:flex;justify-content:space-between;font-size:16px;align-items:center}strong{font-size:26px;letter-spacing:-.055em}
 h1{margin-top:clamp(28px,11vh,116px);font-size:44px;letter-spacing:-.045em}
 article{margin-top:32px;background:${paperWhite};color:${ink};padding:22px;border-radius:22px}
 p{font-size:15px;line-height:1.35;margin-top:8px}
 button{background:${lacquer};color:white;border-radius:40px;font-size:16px;padding:16px 20px;display:block;width:100%;margin-top:23px}
 h2{font-size:27px;letter-spacing:-.03em}img{margin-bottom:20px;width:100%;height:198px;border-radius:12px}
 `,
    `<header><strong>Forma</strong><span>Reservations</span></header><h1>${second ? 'Your seat<br>is reserved.' : 'Choose an<br>evening.'}</h1>
 <article><img src="@asset(lake)"><h2>Field recordings</h2><p>16 October · 19:30<br>Oltrarno, Florence</p><button data-go="${second ? 1 : 4}">${second ? 'Back to Forma' : 'Reserve a seat'}</button></article>`,
  )
}
const paper = (next = false) =>
  doc(
    `
 body{padding:7.2vw;background:${paperWhite};color:${ink}}
 header{display:flex;align-items:center;font-size:2.2vw;gap:1vw}header svg{color:${lacquer};width:5vw}span{margin-left:auto}
 h1{font-size:9vw;letter-spacing:-.043em;margin:8vw 0 5vw}
 img{width:100%;height:51vw}
 h2{font-size:4vw;margin:5vw 0 2vw}
 p{font-size:2.5vw;line-height:1.38;columns:2;column-gap:5vw}
 `,
    `<header>${icon}<b>Forma Journal</b><span>Field recordings &nbsp; / &nbsp; 0${next ? 2 : 1}</span></header>
 <h1>${next ? 'At the water’s edge' : 'The sound of a city'}</h1>
 <img src="@asset(${next ? 'lake' : 'florence'})">
 <h2>${next ? 'A place between notes' : 'Before the bells ring'}</h2>
 <p>${next ? 'A rowing boat crosses the lake. Each stroke makes two sounds, the splash of the oars and a much softer knock from the rowlocks. In the studio we turn the volume down until the splash is barely audible. The knock is still there.' : 'We set up two microphones on a rooftop in Florence and waited for the bells. On the recording, just before the first chime, you can hear the rattle of a bicycle chain and the scrape of a chair on the pavement far below.'}</p>`,
  )
// No page scripts. The same native disclosures and ticket switch work in
// the sandboxed prototype, a mockup preview and the exported pair of files.
const phoneStatus = `<div class="status" aria-hidden="true"><span>9:41</span>
 <svg viewBox="0 0 70 14" width="70" height="14" fill="currentColor">
  <path d="M1 12V8h3v4zm4.5 0V6h3v6zm4.5 0V4h3v8zm4.5 0V2h3v10z"/>
  <path d="M23 5q8-7 16 0M26 8q5-4.5 10 0M29 11q2-1.6 4 0" fill="none" stroke="currentColor" stroke-width="2.3"/>
  <rect x="45" y="1.5" width="22" height="11" rx="3" stroke="currentColor" fill="none" opacity=".5"/>
  <rect x="46.5" y="3" width="19" height="8" rx="2"/><path d="M68.5 5q2.5 2 0 4" opacity=".6"/>
 </svg></div>`
const lakePhoto = `<img src="@asset(lake)" alt="The boathouse below the mountains">`
const sleeve = `<div class="art">${lakePhoto}
 <svg viewBox="0 0 280 280" aria-hidden="true" fill="none" stroke="#ff5021" stroke-width="5.25">
  <g transform="rotate(-28 140 140)">
   ${Array.from({ length: 6 }, (_, i) => `<ellipse cx="140" cy="${87 + i * 21}" rx="100" ry="48"/>`).join('')}
  </g>
 </svg></div>`
const vinyl = `<svg class="vinyl" viewBox="0 0 250 250" aria-hidden="true">
 <circle cx="125" cy="125" r="125" fill="#171717"/>
 <defs><linearGradient id="sheen" x2="0" y2="1">
 <stop offset=".18" stop-color="#161615"/><stop offset=".43" stop-color="#464747"/>
 <stop offset=".58" stop-color="#202120"/><stop offset=".74" stop-color="#181817"/>
 </linearGradient></defs>
 <circle cx="125" cy="125" r="123" fill="url(#sheen)"/>
 <g fill="none" stroke="#969494" stroke-width=".6" opacity=".5">
 ${Array.from({ length: 20 }, (_, i) => `<circle cx="125" cy="125" r="${58 + i * 3.25}"/>`).join('')}
 </g>
 <circle cx="125" cy="125" r="46" fill="#ff5021"/>
 </svg>`
const mobileBase = `
 html{background:#e8e8e6;scrollbar-width:none}
 body{margin:auto;font:16px/1.35 -apple-system,"Helvetica Neue",sans-serif;letter-spacing:-.006em;color:#1b1b19;background:#fafaf8;--pad:clamp(16px,5.13vw,30px)}
 main{padding:0 var(--pad) 24px}
 .status,header,.row,summary{display:flex;align-items:center;justify-content:space-between}
 .status{padding:0 28px;height:50px;font-weight:600;font-size:15px}
 @media(min-width:660px){.status{height:38px}}
 @media(min-width:1000px) and (orientation:landscape){.status{display:none}}
 header{height:52px;padding:0 var(--pad)}
 @media(max-width:659px){header:first-child{height:80px;padding-top:20px}}
 h1,h2,h3{font-family:"Avenir Next",-apple-system,sans-serif;letter-spacing:-.033em;font-weight:600;line-height:1.08}
 h1{font-size:clamp(28px,9.1vw,39px);margin:16px 0 24px}
 h2{font-size:28px}
 h3{margin:28px 0 8px;font-size:21px}
 .art{position:relative;overflow:hidden}
 .art img,.art svg{position:absolute;inset:0;width:100%;height:100%}
 .art img{filter:saturate(.72)}
 .art svg{transform:scale(.88)}
 button,.action{font-weight:550;letter-spacing:-.01em;cursor:pointer}
 .action{display:flex;width:100%;align-items:center;justify-content:center;min-height:52px;margin:20px auto 0;border-radius:14px;color:#191812;background:#ff592f;font-size:17px}
 :focus-visible{outline:3px solid #2288ee;outline-offset:3px}
 @media(prefers-reduced-motion:no-preference){
   .action,button,summary svg{transition:transform 150ms ease-out}
   .action:active,button:active{transform:scale(.98)}
 }
`
// Mockups include the simulated status row. Prototypes keep a clear top
// margin so a bezel or camera can be added later without covering controls.
const sessionScreen = (css: string, contents: string) => (mockup: boolean) =>
  doc(mobileBase + css, (mockup ? phoneStatus : '') + contents)
const sessions = sessionScreen(
  `
 header .brand,header .city{display:flex;align-items:center;gap:6px}
 .brand{font:600 23px/1 "Avenir Next",-apple-system,sans-serif;letter-spacing:-.04em}
 .brand svg{width:32px;height:24px;color:#f64917}
 .city{font-size:15px;font-weight:500}
 figure{position:relative;margin:0 auto 20px;width:min(100%,42vh);aspect-ratio:1.3}
 .vinyl{position:absolute;right:0;top:3%;height:94%}
 @media(prefers-reduced-motion:no-preference){
 .vinyl{transition:transform 150ms ease-out}
 main:has(.action:is(:hover,:focus-visible)) .vinyl{transform:rotate(-16deg)}
 }
 .art{height:100%;aspect-ratio:1;border-radius:5px;box-shadow:1px 1px 2px #17171229,2px 6px 12px #1717121c}
 .art:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent 1%,#1113 1.7%,#fff2 2.2%,transparent 3%);pointer-events:none}
 .row time{font-weight:500;font-size:15px}
 p,time{color:#62625d}
 .row+p{font-size:16px;margin-top:6px}
 summary{min-height:76px;list-style:none;gap:12px;cursor:pointer}
 summary::-webkit-details-marker{display:none}
 summary img{height:52px;width:52px;border-radius:6px}
 summary strong{font-size:17px;font-weight:550;letter-spacing:-.012em}
 summary time{font-size:14px;display:block;margin-top:3px}
 summary svg{margin-left:auto;color:#777771}
 details[open] svg{transform:rotate(180deg)}
 details p{font-size:15px;line-height:1.48;padding:0 0 16px 64px}
 details+details{border-top:1px solid #e8e8e3}
 @media(max-height:740px){h1,h3{margin-block:12px}figure{width:min(100%,36vh)}}
 @media(min-width:660px){
   body{--pad:min(10.5vw,100px)}
   header{height:72px}
   main{max-width:860px;margin:auto}
   h1{font-size:52px;margin:24px 0}
   figure{width:min(100%,55vh);margin-bottom:28px}
   h2{font-size:34px}
   .row time,.row+p{font-size:18px}
   h3{margin:32px 0 12px;font-size:26px}
   summary{min-height:88px;gap:16px}
   summary img{height:64px;width:64px}
   summary strong{font-size:19px}
   details p{padding-left:80px}
 }
 @media(min-width:1000px) and (orientation:landscape){
   body{--pad:5vw;background:#f8f7f3;padding:clamp(36px,3vw,58px) var(--pad) 0}
   header{height:5vw;max-height:88px;padding:0}
   .brand{font-size:clamp(28px,2.4vw,45px);gap:.6vw}
   .brand svg{width:3.1vw;height:2.1vw}
   .city{font-size:clamp(18px,1.42vw,26px)}
   .city svg{width:1.3vw;height:1.5vw}
   main{max-width:none;min-height:calc(100vh - 8vw);padding:3.5vh 0 2.6vh;display:grid;align-content:center;
     grid-template-columns:1.18fr 1fr;grid-template-rows:auto auto auto auto auto;column-gap:5.5vw}
   figure{grid-area:1/1/5/2;align-self:center;width:min(100%,77vh);margin:auto 0;filter:drop-shadow(0 1.6vw 1.5vw #25160619)}
   .art{box-shadow:2px 4px 10px #08070829}
   h1{grid-area:1/2;font-size:clamp(64px,6.45vw,118px);line-height:.98;letter-spacing:-.055em;font-weight:650;margin:auto 0 2.35vw}
   .row{grid-area:2/2;align-self:end}
   h2{font-size:clamp(26px,2.3vw,42px)}
   .row time{font-size:clamp(17px,1.35vw,25px)}
   .row+p{grid-area:3/2;margin-top:.45vw;font-size:clamp(18px,1.53vw,28px)}
   .action{grid-area:4/2;align-self:start;margin:2.2vw 0 auto;min-height:clamp(56px,4.7vw,80px);font-size:clamp(19px,1.55vw,28px)}
   .upcoming{grid-column:1/-1;display:grid;grid-template-columns:.66fr 1fr 1fr;align-items:start;gap:4vw;
     margin-top:5.8vh;border-top:1px solid #cccac2;padding-top:3vh}
   h3{margin:0;align-self:center;font-size:2.25vw}
   summary{min-height:0;gap:1.15vw}
   summary strong{font-size:1.56vw}
   summary img{width:5.2vw;height:5.2vw}
   summary time{font-size:1.24vw}
   summary svg{width:1.4vw;height:1.4vw}
   details+details{border:none}
   details p{font-size:1.2vw;padding:1vw 0 0 6.35vw}
 }
 `,
  `<header><span class="brand">${icon}<span>Forma</span></span>
 <span class="city"><svg width="16" height="18" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M14 7Q14 11 8 16.5Q2 11 2 7a6 6 0 0 1 12 0Z"/><circle cx="8" cy="7" r="2"/></svg><span>Florence</span></span></header>
 <main><h1 data-s="headline">Listening sessions</h1>
 <figure>${vinyl}${sleeve}</figure>
 <div class="row"><h2>After hours</h2><time>Fri, 23 Oct</time></div>
 <p>Field recordings from the lake</p>
 <button class="action" data-go="2">View session</button>
 <section class="upcoming"><h3>Coming up</h3>
 ${[
   [
     'florence',
     'Before the bells',
     'Fri, 30 Oct',
     'Elena Rossi plays recordings from a rooftop above the Arno, just before the first bells of the day.',
   ],
   [
     'ridge',
     'Over the ridge',
     'Sat, 31 Oct',
     'An evening of wind, footsteps and distant thunder recorded on the mountain trail.',
   ],
 ]
   .map(
     ([
       image,
       title,
       date,
       description,
     ]) => `<details><summary><img src="@asset(${image})" alt=""><span><strong>${title}</strong><time>${date}</time></span>
 <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></summary><p>${description}</p></details>`,
   )
   .join('')}
 </section></main>`,
)
const sessionDetail = sessionScreen(
  `
 body{background:#171817;color:#fafaf7}
 header button{display:flex;align-items:center;gap:8px;color:inherit;background:transparent;height:44px;padding:0;font-size:16px}
 header>svg{width:34px;color:#ff582b}
 .art{height:min(32vh,74vw,300px)}
 h1{font-size:clamp(36px,11vw,46px);margin:24px 0 8px}
 p{color:#c5c6c1;font-size:16px;line-height:1.45}
 .schedule{margin:20px 0}
 .row{padding-block:14px;gap:12px;border-top:1px solid #ffffff2b}
 .row:last-child{border-bottom:1px solid #ffffff2b}
 .row strong{font-weight:550;letter-spacing:-.02em}
 .row span{color:#c5c6c1}
 .ticket{position:relative}
 .notes{min-height:108px}
 input{position:absolute;opacity:0;width:1px;height:1px;margin:0}
 .action{background:#ff592f;color:#151411;margin-top:24px}
 input:focus-visible~label{outline:3px solid white;outline-offset:4px}
 .pass,.close,input:checked~.notes,input:checked~label .show{display:none}
 input:checked~.pass,input:checked~label .close{display:block}
 .pass{background:#fafaf7;color:#181917;padding:16px;border-radius:12px;text-align:center}
 .pass svg{display:block;width:100%;height:46px;margin:8px auto 0}
 .pass span{font-size:14px;font-weight:550}
 @media(prefers-reduced-motion:no-preference){
 input:checked~.pass{animation:issue 150ms ease-out}
 @keyframes issue{from{transform:translateY(4px);opacity:0}}
 }
 @media(max-height:740px){.art{height:24vh}h1,.schedule,.action{margin-block:16px}.row{padding-block:10px}}
 @media(min-width:660px){
   body{--pad:min(10.5vw,100px)}
   header{height:72px}
   .art{height:min(40vh,460px)}
   main{max-width:860px;margin:auto}
   h1{font-size:52px;margin-top:40px}
   p,.row{font-size:20px}
   .row{padding-block:18px}
   .schedule{margin:28px 0}
   .pass{max-width:380px;margin:auto}
 }
 @media(min-width:1000px) and (orientation:landscape){
   body{display:grid;grid-template-columns:1fr 1fr;align-items:center}
   header{position:absolute;inset:3.6vw 4vw auto;z-index:1;padding:0;height:auto}
   header button{font-size:1.4vw;height:3.6vw;padding:0 1.3vw;gap:.8vw;border-radius:100px;background:#171817ad;backdrop-filter:blur(16px)}
   header>svg{width:4vw;height:2.3vw}
   .art{height:100%;min-height:100vh}
   main{width:100%;max-width:none;margin:0;padding:9vw 5vw 6vw}
   h1{font-size:6.25vw;letter-spacing:-.055em;line-height:1;margin:0 0 .85vw}
   p,.row{font-size:clamp(18px,1.48vw,26px)}
   .schedule{margin:2.4vw 0}
   .row{padding-block:1.5vw}
   .action{min-height:clamp(56px,4.7vw,80px);font-size:1.55vw;margin-top:2.2vw}
   .notes{min-height:7vw}
   .pass{max-width:none}
 }
 `,
  `<header><button data-go="1"><svg width="10" height="18" viewBox="0 0 10 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2L2 9l7 7"/></svg><span>All sessions</span></button>${icon}</header>
 <div class="art">${lakePhoto}</div>
 <main><h1 data-s="headline">After hours</h1>
 <p>Field recordings by Elena Rossi</p>
 <div class="schedule">
 <div class="row"><strong>Friday, 23 October</strong><span>19:30</span></div>
 <div class="row"><strong>Forma, Oltrarno</strong><span>Florence</span></div>
 </div>
 <section class="ticket">
 <input id="ticket" type="checkbox" aria-label="Show ticket">
 <p class="notes">A rowing boat crosses the lake. Listen for the knock of the oars just beneath the splash. Doors open at 19:00.</p>
 <div class="pass"><span>Studio A, row B, seat 12</span>
 <svg viewBox="0 0 248 46" role="img" aria-label="Sample entry barcode">
 <path d="${Array.from({ length: 62 }, (_, i) => 'M' + i * 4 + ' 0v46h' + [1, 3, 2, 1, 1, 2, 3][(i * i + i * 3) % 7] + 'V0Z').join('')}"/>
 </svg></div>
 <label for="ticket" class="action"><span class="show">Show ticket</span><span class="close">Hide ticket</span></label>
 </section></main>`,
)
const campaign = (kind: Kind) =>
  doc(
    `
 body{background:${lacquer};color:${ink};overflow:hidden;padding:5.7vw}
 header{display:flex;align-items:center;gap:1vw;font-size:3vw;font-weight:500}header svg{width:5vw;height:auto}
 .record{position:absolute;top:44%;width:112vw;left:8vw}
 h1{font-size:12vw;line-height:.94;letter-spacing:-.043em;margin-top:5vw;${kind === 'motion' ? 'animation:drift 4s infinite ease-in-out' : ''}}
 @keyframes drift{0%,100%{transform:translateY(3vw);opacity:.65}45%,65%{transform:translateY(0);opacity:1}}
 p{position:absolute;top:6vw;right:6vw;font-size:2.3vw}
 @media(min-aspect-ratio:3/2){.record{width:68vw;left:53vw;top:-10%}p{top:auto;bottom:5vw;right:auto}h1{font-size:9.6vw;margin-top:7vw}}
 `,
    `${mark}${record}<h1>After hours</h1><p>23 October &nbsp; · &nbsp; Florence</p>`,
  )

// These layouts use the same style variables and line work as the system preview.
export const angles = Array.from({ length: 42 }, (_, i) => (i * 360) / 42)
const ornament = `<svg viewBox="0 0 230 230" fill="none" stroke="currentColor" stroke-width="1.8">${angles.map((a) => `<ellipse cx="115" cy="70" rx="30" ry="62" transform="rotate(${a} 115 115)"/>`).join('')}</svg>`
const studio = `body {background:#f7f6f1;color:#172d32;padding:5vw 6vw}
header{display:flex;align-items:center;font-size:2.4vw}
strong{font-family:Georgia}
strong:before{content:'';display:inline-block;width:2.4vw;height:2.4vw;margin-right:1.3vw;border-radius:50%;background:var(--accent,#0f806f);vertical-align:-0.28vw}
header span{margin-left:auto;font-size:1.75vw}
h1{font:normal 10.4vw/.98 Georgia;position:absolute;bottom:14vw}
p{position:absolute;bottom:5vw;font-size:2.4vw}
svg{position:absolute;right:-2vw;bottom:-3vw;width:53vw;color:var(--accent,#0f806f)}`
const extraLayouts = [
  doc(
    studio,
    `<header><strong>Studio</strong><span>Overview</span></header>${ornament}<h1>Sound in<br>space</h1><p>A study of room acoustics</p>`,
  ),
  doc(
    studio +
      `h1{font-size:23vw;bottom:10vw;color:var(--accent,#0f806f)}article{position:absolute;right:6vw;bottom:11vw;width:29vw;font-size:2.5vw;line-height:1.34;border-top:0.3vw solid var(--accent,#0f806f);padding-top:2vw}`,
    '<header><strong>Studio</strong><span>Key figure</span></header><h1>18</h1><p>Seats in the room</p><article>Three rows of six keep every listener close to the speakers.</article>',
  ),
]
export const layouts = [
  'Cover',
  'Image & text',
  'Gallery',
  'Title & body',
  'Blank',
  'Studio cover',
  'Key figure',
]
export function slideBoard(index: number, w: number, h: number, studioName?: string) {
  const name = layouts[index]
  if (index < 5) return board(name, w, h, slides[index])
  const content = parse(extraLayouts[index - 5])
  if (studioName) content.querySelector('strong')!.textContent = studioName.slice(0, 40)
  return board(name, w, h, content.documentElement.outerHTML)
}
export function artifact(
  kind: Kind,
  name: string,
  w: number = formats[kind][1],
  h: number = formats[kind][2],
  device?: DeviceKind,
): Design {
  let frames: Board[] = []
  switch (kind) {
    case 'website': {
      frames = [
        board('Landing · desktop', 1440, 900, landing),
        board('Landing · mobile', 390, 844, landing, 1520),
        board('Sessions', 390, 844, phone(), 1990),
        board('Reservation', 390, 844, phone(true), 2460),
        board(
          '01. The venue',
          1440,
          900,
          doc(
            'body{background:url("@asset(lake)") center / cover;color:white;padding:6vw}h1{font-size:7vw;margin-top:20vw;letter-spacing:-.05em}',
            '<h1>Field recordings</h1><p>Listening session 01</p>',
          ),
          0,
          1390,
        ),
        board(
          '02. The artist',
          1440,
          900,
          doc(
            'body{background:#f4f1e7;padding:6vw}img{position:absolute;right:0;top:0;width:50vw;height:100vh}h1{font-size:5.6vw;margin-top:15vw;letter-spacing:-.043em}p{width:33vw;margin-top:2vw;font-size:2.2vw}',
            '<img src="@asset(ridge)"><h1>The artist</h1><p>Elena Rossi records the changing sound of the hills at dusk.</p>',
          ),
          1520,
          1390,
        ),
      ]
      frames[1].pins.push({
        id: uid(),
        target: 'headline',
        x: 0.96,
        y: 0.05,
        body: 'Can we make this headline shorter on mobile?',
      })
      break
    }
    case 'slides':
      frames = [0, 1, 2].map((i) => slideBoard(i, w, h))
      break
    case 'document':
    case 'brief':
      frames = [board('Page 1', w, h, paper())]
      if (kind === 'document') frames.push(board('Page 2', w, h, paper(true)))
      break
    case 'mockup':
    case 'prototype':
      frames = [
        board('Listening sessions', w, h, sessions(kind === 'mockup')),
        board(
          'After hours',
          w,
          h,
          sessionDetail(kind === 'mockup'),
          w + (device === 'macbook' ? Math.ceil(w * 0.2) + 60 : 80),
        ),
      ]
      for (const frame of frames)
        frame.device = device ?? (w === 390 && h === 844 ? starterDevices[kind] : 'none')
      break
    case 'video':
      // Video has its own editor. A single empty board preserves the
      // workspace's active-frame invariant without adding a sample scene.
      frames = [board('Video', formats.video[1], formats.video[2])]
      break
    case 'animation':
      frames = [
        board(
          'Loading',
          w,
          h,
          doc(
            `
        body{display:grid;place-items:center;background:transparent}
        .pulse{display:flex;gap:4vw}
        .pulse i{width:7vw;height:7vw;background:#5276a8;border-radius:50%;animation:pulse 1.2s ease-in-out infinite}
        .pulse i:nth-child(2){animation-delay:.14s}.pulse i:nth-child(3){animation-delay:.28s}
        @keyframes pulse{0%,60%,100%{opacity:.35;transform:translateY(0)}30%{opacity:1;transform:translateY(-6vh)}}
        @media(prefers-reduced-motion:reduce){.pulse i{animation:none}}`,
            '<div class="pulse" aria-label="Loading"><i></i><i></i><i></i></div>',
          ),
        ),
      ]
      break
    case 'free':
      frames = [board('Canvas', w, h)]
      break
    default:
      frames = [board(formats[kind][0], w, h, campaign(kind))]
  }
  return {
    id: uid(),
    kind,
    name,
    frames,
    duration: 4,
    heading: kind === 'website' ? 'Inside the programme' : '',
  }
}
