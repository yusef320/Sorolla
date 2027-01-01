// Some exported decks contain one HTML file per slide and no deck manifest.
// Require matching artboards and presentation cues. Widescreen sites alone
// should retain their navigation and responsive tools.
export function looksLikeDeck(
  name: string,
  pages: readonly { w?: number; h?: number; name?: string; title?: string; path?: string }[],
) {
  const [first] = pages
  if (
    pages.length < 2 ||
    !first.w ||
    !first.h ||
    first.w < 800 ||
    !pages.every((p) => p.w === first.w && p.h === first.h)
  )
    return false
  const aspect = first.w / first.h
  if (![16 / 9, 4 / 3, 16 / 10].some((r) => Math.abs(r - aspect) < 0.015)) return false
  const words = name.replace(/[_-]+/g, ' ')
  const numbered = pages.filter((p) => /\bslide[ _-]*\d+/i.test([p.path, p.title, p.name].join(' '))).length
  if (numbered >= Math.ceil(pages.length * 0.7)) return true
  const deck = /\b(?:pitch deck|slides?|slideshow|presentation|deck|keynote|powerpoint|pptx)\b/i.test(words)
  const pitch = /\b(?:vc pitch|investor pitch|pitch|pre seed|fundraising)\b/i.test(words)
  const cover = /\b(?:cover|opening|title slide)\b/i.test(first.title || first.name || '')
  return (deck || (pitch && cover)) && !/\b(?:landing page|website|web site|webapp)\b/i.test(words)
}
