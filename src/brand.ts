import { type Design, type Brand } from './model'
import { parse, clamp, normalize } from './html'
import { compiledTokens } from './system-files'

export const systemFor = (design: Design, brand?: Brand) =>
  (design.useSystem ?? brand?.follow) ? brand : undefined

// Only validated style values enter CSS, never repository source.
export function applyBrand(design: Pick<Design, 'frames'>, brand: Brand) {
  const color = (x: string) => (/^#[0-9a-f]{6}$/i.test(x) ? x : '#222222')
  const font = (x: string) => '"' + x.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 100) + '",sans-serif'
  const accent = color(brand.accent),
    fg = color(brand.foreground),
    bg = color(brand.background)
  const lum = [1, 3, 5]
    .map((i) => parseInt(accent.slice(i, i + 2), 16) / 255)
    .reduce(
      (s, c, i) =>
        s + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
      0,
    )
  // Every token is checked when it compiles, so none can carry a URL or a rule.
  const tokens = brand.kit?.files ? compiledTokens(brand.kit.files).vars : ''
  for (const frame of design.frames) {
    const doc = parse(frame.html)
    doc.querySelectorAll('style[data-sorolla-brand]').forEach((x) => x.remove())
    const style = doc.createElement('style')
    style.setAttribute('data-sorolla-brand', '')
    const fullBleed =
      !!doc.querySelector('img.hero') || /body\s*\{[^}]*url\s*\(/i.test(doc.head.textContent ?? '')
    style.textContent = `
 :root{--accent:${accent};--background:${bg};--foreground:${fg};--radius:${clamp(brand.radius, 0, 200)}px;--space:${clamp(brand.spacing, 0, 128)}px;--font:${font(brand.font)};--heading:${font(brand.heading)}}
 html body{background-color:var(--background);font-family:var(--font);${fullBleed ? '' : 'color:var(--foreground)'}}
 body :is(p,label,input,button,li,textarea){font-family:var(--font)}
 body :is(h1,h2,h3,h4,h5,h6,strong){font-family:var(--heading)}
 body :is(button,input,article,.search,[data-card]){border-radius:var(--radius)}
 body :is(button,[data-accent],.cta){background-color:var(--accent);color:${lum > 0.179 ? '#111' : '#fff'}}
 body :is(header,footer,.search,[data-stack]){gap:calc(2 * var(--space))}
 body a[href]{text-decoration-color:var(--accent)}
 ${tokens}`
    doc.head.append(style)
    frame.html = normalize(doc.documentElement.outerHTML)
  }
}
