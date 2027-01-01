// A made-up Claude Design project with everything the format allows us to meet.
import JSZip from 'jszip'
import { deflateSync } from 'node:zlib'

function crc(data) {
  let c = -1
  for (const b of data) {
    c ^= b
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return ~c >>> 0
}
export function png(w, h, [r, g, b]) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE(crc(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w)
  head.writeUInt32BE(h, 4)
  head.set([8, 2], 8)
  const row = Buffer.alloc(1 + w * 3)
  for (let x = 0; x < w; x++) row.set([r, g, b], 1 + x * 3)
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const page = (body, helmet = '', script = '', props = '{}') => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>body{margin:0;font-family:Inter,system-ui,sans-serif}a{color:inherit}a:hover{opacity:.8}${helmet}</style>
</helmet>
${body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${props}'>
${script || 'class Component extends DCLogic {}'}
</script>
</body>
</html>
`

export const main = page(
  `<div style="width:900px;height:640px;box-sizing:border-box;padding:40px;background:#fbf7f0;color:#2b2118;position:relative">
  <!-- Header -->
  <header style="display:flex; align-items:center; gap:16px">
    <img src="images/logo.png" alt="Olive &amp; Rye" style="width:40px;height:40px;border-radius:8px">
    <h1 style="font-size: 40px; font-weight: 600; margin: 0; color: {{accent}}">{{heading}}</h1>
    <a href="Cart.dc.html" style="margin-left:auto; padding:10px 16px; background:#2b2118; color:#fff; text-decoration:none; border-radius:8px">Cart ({{count}})</a>
  </header>
  <p style="font-size:18px; margin:16px 0">Fresh bread &amp; olives, baked daily.</p>
  <ul style="list-style:none; padding:0; display:grid; gap:12px">
    <sc-for list="{{ items }}" as="item" hint-placeholder-count="3">
      <li style="display:flex; gap:12px; padding:12px; background:#fff; border-radius:10px">
        <b style="min-width:160px">{{item.name}}</b>
        <span style="color:#6b5d4f">{{item.price}} each</span>
        <button onClick="{{item.add}}" style="margin-left:auto; padding:6px 14px">Add</button>
      </li>
    </sc-for>
  </ul>
  <sc-if value="{{showNote}}" hint-placeholder-val="{{ true }}">
    <p style="font-style:italic">Orders close at noon.</p>
  </sc-if>
  <sc-if value="{{hasItems}}" hint-placeholder-val="{{ false }}"><p id="added">Added to your cart</p></sc-if>
  <div style="display:flex; gap:12px">
    <dc-import name="Badge" label="Vegan" tone-color="#3f7d4e" hint-size="90px,28px"></dc-import>
    <dc-import name="Badge" label="{{season}}" tone-color="#b4632d" hint-size="90px,28px"></dc-import>
  </div>
</div>`,
  '',
  `// The shop front. "Sourdough" appears once in the data.
class Component extends DCLogic {
  state = { count: 0 }
  renderVals() {
    const add = () => this.setState((s) => ({ count: s.count + 1 }))
    return {
      heading: this.props.heading ?? 'Olive & Rye',
      accent: this.props.accent ?? '#b4632d',
      count: this.state.count,
      hasItems: this.state.count > 0,
      showNote: this.props.showNote ?? true,
      season: ['Win', 'ter'].join(''),
      items: [
        { name: 'Sourdough', price: '$7', add },
        { name: 'Rye loaf', price: '$8', add },
        { name: 'Green olives', price: '$5', add },
      ],
    }
  }
}`,
  '{"$preview":{"width":900,"height":640},"heading":{"editor":"text","default":"Olive &amp; Rye"},"accent":{"editor":"color","default":"#b4632d","section":"Look"},"showNote":{"editor":"boolean","default":true}}',
)
export const cart = page(
  `<div style="width:900px;height:640px;padding:40px;box-sizing:border-box;background:#fff">
  <h1 style="margin:0 0 20px">Your cart</h1>
  <a href="Main.dc.html" style="color:#b4632d">Back to the shop</a>
  <input id="code" value="{{code}}" onChange="{{type}}" placeholder="Promo code">
  <p id="echo">Code: {{code}}</p>
</div>`,
  '',
  `class Component extends DCLogic {
  state = { code: '' }
  renderVals() { return { code: this.state.code, type: (e) => this.setState({ code: e.target.value }) } }
}`,
)
export const badge = page(
  `<span style="display:inline-block; padding:4px 12px; border-radius:99px; color:#fff; background:{{toneColor}}">{{label}}</span>`,
  '',
  `class Component extends DCLogic {
  renderVals() { return { label: this.props.label ?? 'Label', toneColor: this.props.toneColor ?? '#444' } }
}`,
  '{"label":{"editor":"text","default":"Label"},"toneColor":{"editor":"color","default":"#444444"}}',
)
export const story = page(
  `<div style="width:600px;height:400px;background:url(images/logo.png) #223;color:#fff;padding:30px;box-sizing:border-box"><h2 style="margin:0">Our story</h2><p>Since 1987.<br>Still family run.</p></div>`,
)

export const index = `{"v":3,"createdOnFiles":{"v":1,"at":"2026-10-02T09:00:00.000Z"},"title":"Olive & Rye","launch":{"view":"canvas"},
"pages":[{"id":"shop","name":"Shop"},{"id":"about","name":"About"}],
"boards":{
 "Main.dc.html":{"x":0,"y":0,"w":900,"h":640,"title":"Shop front","page":"shop","is_interactive":true,"futureKey":{"keep":[1,2]}},
 "Cart.dc.html":{"x":980,"y":0,"w":900,"h":640,"title":"Cart","page":"shop","is_interactive":true},
 "Badge.dc.html":{"x":0,"y":760,"w":200,"h":100,"title":"Badge","page":"shop","guides":[10]},
 "Story.dc.html":{"x":0,"y":0,"w":600,"h":400,"page":"about","locked":true}},
"order":["Main.dc.html","Cart.dc.html","Badge.dc.html","Story.dc.html"],
"notes":{"n1":{"kind":"sticky","x":-300,"y":0,"text":"Check prices with the owner","page":"shop"}},"designSystems":[],"somethingNew":true}
`
export const files = {
  'project/canvas.json': index,
  'project/Main.dc.html': main,
  'project/Cart.dc.html': cart,
  'project/Badge.dc.html': badge,
  'project/Story.dc.html': story,
  'project/support.js': '/* runtime placeholder, never run by Sorolla */ window.PWNED = 1\n',
  'project/images/logo.png': png(12, 12, [180, 99, 45]),
  'project/images/mark.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>\n',
  'README.md': '# Olive & Rye\n',
}
export async function zip(entries = files) {
  const out = new JSZip()
  for (const [path, value] of Object.entries(entries)) out.file(path, value, { createFolders: false })
  return out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
export { page }
