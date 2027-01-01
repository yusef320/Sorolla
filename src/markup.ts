// Embedded assets stay on this Mac. Frame-local placeholders allow a complete
// layout replacement to carry the original image without a round trip.
export const binary =
  /data:[^\s"'()<>,]*?;base64,[a-z0-9+/_=\s-]+|data:(?:image|video|audio)\/[^\s"'()<>]+/gi
export function inlineImages(html: string) {
  const images: string[] = []
  const source = html.replace(binary, (data) => `@inline(${images.push(data) - 1})`)
  return { source, images }
}

export function validateMarkup(markup: string, assets: Set<string>) {
  if (
    /@import\b|\b(?:https?|file|javascript):|\bdata:[^\s"'<>)]*,|\bon\w+\s*=|<\s*(?:script|iframe|object|embed)\b/i.test(
      markup.replaceAll('http://www.w3.org/2000/svg', ''),
    )
  )
    throw Error('Unsupported script, URL or embedded content.')
  for (const match of markup.matchAll(/@asset\(([^)]*)\)/g)) {
    if (!assets.has(match[1])) throw Error('Unknown image reference.')
  }
  if (/@asset\s*\(/i.test(markup.replace(/@asset\([\w-]+\)/g, '')))
    throw Error('Malformed workspace asset reference.')
}

// Preview and export share the same sanitized document. Validate references
// before normalization too, so stripped images and links aren't silent failures.
export function checkNewFrame(source: string, assets: Set<string>, count: number) {
  validateMarkup(source, assets)
  if (!/<body\b/i.test(source) || !/<\/body\s*>/i.test(source) || /@inline\(/i.test(source))
    throw Error('Each new frame needs a complete HTML body with its own content.')
  const template = document.createElement('template')
  template.innerHTML = source
  if (
    template.content.querySelector(
      'link,base,meta[http-equiv],template,script,iframe,object,embed,[srcset],[srcdoc],[action],[formaction]',
    )
  )
    throw Error('Unsupported external or active content.')
  for (const el of template.content.querySelectorAll('*')) {
    for (const att of el.attributes) {
      if (/^on/i.test(att.name)) throw Error('Event handlers are unsupported.')
      if (
        ['href', 'xlink:href', 'src', 'poster', 'background'].includes(att.name) &&
        !/^(?:#[\w-]*|@asset\([\w-]+\))$/.test(att.value)
      )
        throw Error('Reference a workspace asset or a local anchor.')
    }
    if (el.hasAttribute('data-go')) {
      const n = Number(el.getAttribute('data-go'))
      if (!Number.isInteger(n) || n < 1 || n > count)
        throw Error('A prototype link points outside the proposed design.')
    }
  }
}
