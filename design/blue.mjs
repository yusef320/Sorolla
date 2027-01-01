// Fixed hue, reduced chroma at both ends. Export hex for AppKit and the web.
import { readFile, writeFile } from 'node:fs/promises'
function blue(L, C) {
  const h = (248 * Math.PI) / 180
  const a = C * Math.cos(h),
    b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return (
    '#' +
    rgb
      .map((x) => {
        if (x < 0 || x > 1) throw Error('Outside sRGB ' + [L, C, x])
        const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
        return Math.round(v * 255)
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}
const primary = blue(0.512, 0.133)
const hover = blue(0.451, 0.116)
const light = {
  action: primary,
  'action-hover': hover,
  blue: blue(0.365, 0.087),
  focus: blue(0.591, 0.14),
  selection: blue(0.912, 0.039),
  tint: blue(0.964, 0.016),
  night: blue(0.274, 0.05),
  text: blue(0.273, 0.029),
  secondary: blue(0.406, 0.03),
  muted: blue(0.49, 0.026),
  good: blue(0.365, 0.087),
}
const dark = {
  action: primary,
  'action-hover': hover,
  blue: blue(0.829, 0.087),
  focus: blue(0.766, 0.112),
  selection: blue(0.36, 0.065),
  tint: blue(0.303, 0.039),
  text: blue(0.962, 0.009),
  secondary: blue(0.858, 0.021),
  muted: blue(0.75, 0.025),
  good: blue(0.829, 0.087),
}
const file = new URL('tokens.css', import.meta.url)
const split = ":root[data-theme='dark']"
const css = (await readFile(file, 'utf8'))
  .split(split)
  .map((part, i) => {
    for (const [name, value] of Object.entries(i ? dark : light)) {
      const re = new RegExp('(--ui-' + name + ': )#[a-f0-9]{6};')
      if (!re.test(part)) throw Error('Missing token ' + name)
      part = part.replace(re, '$1' + value + ';')
    }
    return part
  })
  .join(split)
// Check the rounded sRGB values against the actual surfaces, including warm neutrals.
function luminance(hex) {
  return hex.match(/../g).reduce((sum, pair, index) => {
    const x = parseInt(pair, 16) / 255
    return sum + [0.2126, 0.7152, 0.0722][index] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  }, 0)
}
const values = {}
for (const part of css.split(split)) {
  for (const [, name, hex] of part.matchAll(/--ui-([a-z-]+): #([a-f0-9]{6});/g))
    values[name] = luminance(hex)
  function check(fg, bg, min = 4.5) {
    const a = values[fg],
      b = values[bg]
    const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    if (!(contrast >= min)) throw Error(fg + ' on ' + bg + ' contrast ' + contrast)
  }
  for (const bg of ['panel', 'bg', 'subtle']) {
    for (const fg of ['text', 'secondary', 'muted', 'blue']) check(fg, bg)
    check('focus', bg, 3)
  }
  for (const bg of ['selection', 'tint']) check('blue', bg)
  for (const bg of ['action', 'action-hover']) check('on-action', bg)
}
await writeFile(file, css)
