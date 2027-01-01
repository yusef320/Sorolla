// Compare rendered layers at native size, independent of viewer zoom.
function layers(doc: Document, shared: Set<string>) {
  const result = new Map<
    string,
    { rect: DOMRect; text: string; style: string; media: string; label: string }
  >()
  function visit(el: Element, path: string) {
    const css = doc.defaultView!.getComputedStyle(el)
    if (css.display === 'none' || css.opacity === '0') return
    const id = el.getAttribute('data-s')
    const key = id && shared.has(id) ? '#' + id : path
    const rect = el.getBoundingClientRect()
    const text = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join('')
      .trim()
    const media = el.getAttribute('src') || el.getAttribute('d') || css.backgroundImage
    if (
      rect.width &&
      rect.height &&
      rect.right > 0 &&
      rect.bottom > 0 &&
      rect.left < doc.defaultView!.innerWidth &&
      rect.top < doc.defaultView!.innerHeight &&
      css.visibility === 'visible' &&
      (text ||
        media !== 'none' ||
        css.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
        css.boxShadow !== 'none' ||
        parseFloat(css.borderTopWidth) ||
        !el.children.length)
    ) {
      const style = [
        text && css.font,
        text && css.color,
        text && css.letterSpacing,
        css.backgroundColor,
        css.border,
        css.borderRadius,
        css.boxShadow,
        css.opacity,
        el.namespaceURI?.includes('svg') && [css.fill, css.stroke],
      ].join('|')
      result.set(key, {
        rect,
        text,
        style,
        media,
        label: (text || el.getAttribute('aria-label') || el.getAttribute('alt') || el.localName).slice(
          0,
          70,
        ),
      })
    }
    Array.from(el.children).forEach((child, i) => visit(child, key + '/' + child.localName + i))
  }
  visit(doc.body, 'body')
  return result
}
export function differences(before: Document, after: Document) {
  const ids = (doc: Document) =>
    new Set(Array.from(doc.querySelectorAll('[data-s]'), (el) => el.getAttribute('data-s')!))
  const next = ids(after)
  const shared = new Set([...ids(before)].filter((id) => next.has(id)))
  const a = layers(before, shared),
    b = layers(after, shared)
  return [...new Set([...a.keys(), ...b.keys()])]
    .flatMap((key) => {
      const old = a.get(key),
        now = b.get(key)
      const type = !old
        ? 'Added'
        : !now
          ? 'Removed'
          : old.text !== now.text
            ? 'Text'
            : old.media !== now.media
              ? 'Artwork'
              : old.style !== now.style
                ? 'Style'
                : (['x', 'y', 'width', 'height'] as const).some(
                      (prop) => Math.abs(old.rect[prop] - now.rect[prop]) > 1,
                    )
                  ? 'Layout'
                  : ''
      if (!type) return []
      const label = type === 'Text' && old && now ? old.label + ' → ' + now.label : (now || old)!.label
      return [{ before: old?.rect, after: now?.rect, label: type + ' · ' + label }]
    })
    .sort((x, y) => (x.after || x.before)!.top - (y.after || y.before)!.top)
}
