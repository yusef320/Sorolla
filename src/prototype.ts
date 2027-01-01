export function anchor(doc: Document, hash: string) {
  let id = hash.replace(/^#/, '')
  try {
    id = decodeURIComponent(id)
  } catch {
    // IDs may contain literal percent signs.
  }
  if (!id) doc.defaultView?.scrollTo(0, 0)
  else (doc.getElementById(id) ?? doc.getElementsByName(id)[0])?.scrollIntoView()
}

// Bind behavior in the host. Static designs stay in the script-free sandbox.
export function preparePrototype(doc: Document) {
  const styling = doc.createElement('style')
  styling.textContent = 'input,textarea{caret-color:auto!important}[data-go],[role=switch]{cursor:pointer}'
  doc.head.append(styling)
  for (const link of doc.querySelectorAll<HTMLElement>(
    '[data-go]:not(button, a[href], input),[role=switch]:not(input,button)',
  )) {
    link.tabIndex = 0
    if (!link.hasAttribute('role')) link.setAttribute('role', 'link')
  }
  doc.addEventListener('keydown', (e) => {
    if (
      (e.key === 'Enter' || e.key === ' ') &&
      (e.target as HTMLElement).matches(
        '[data-go]:not(button,a[href],input),[role=switch]:not(button,input)',
      )
    ) {
      e.preventDefault()
      ;(e.target as HTMLElement).click()
    }
  })
  doc.addEventListener('click', (e) => {
    const control = (e.target as Element).closest<HTMLElement>(
      '[role=switch][aria-checked],button[aria-pressed]',
    )
    if (!control || control.closest('[data-go]') || control.matches('input,:disabled,[aria-disabled=true]'))
      return
    const attr = control.hasAttribute('aria-checked') ? 'aria-checked' : 'aria-pressed'
    control.setAttribute(attr, String(control.getAttribute(attr) !== 'true'))
  })
}

// At a different viewport, let the author's breakpoints run first. Only loosen
// fixed canvas dimensions, leaving fluid widths and intentional max-widths alone.
export function adaptViewport(doc: Document, source: { w: number; h: number }) {
  const win = doc.defaultView
  if (!win || (win.innerWidth === source.w && win.innerHeight === source.h)) return
  const css = doc.createElement('style')
  const rules: string[] = []
  const elements = doc.querySelectorAll<HTMLElement>('html,body,body > *,body > * > *,body > * > * > *')
  const layouts: HTMLElement[] = []
  const selector = (el: HTMLElement) =>
    el === doc.documentElement ? 'html' : '[data-s="' + CSS.escape(el.dataset.s!) + '"]'
  const px = (value: CSSStyleValue | undefined) =>
    value?.toString().endsWith('px') ? parseFloat(String(value)) : 0
  for (const el of elements) {
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || el.matches('style,script,br')) continue
    const map = el.computedStyleMap()
    const width = px(map.get('width')),
      height = px(map.get('height'))
    const minWidth = px(map.get('min-width'))
    const changes: string[] = []
    if (width === source.w) {
      changes.push('width:100%', 'box-sizing:border-box')
      if (px(map.get('max-width')) === source.w) changes.push('max-width:100%')
    }
    if (minWidth >= win.innerWidth && minWidth >= source.w) changes.push('min-width:0')
    if (height === source.h && source.h / source.w < 2.5) changes.push('height:100dvh')
    if (px(map.get('min-height')) === source.h && source.h / source.w < 2.5)
      changes.push('min-height:100dvh')
    if (
      win.innerWidth < source.w &&
      !el.closest('table') &&
      !['absolute', 'fixed'].includes(String(map.get('position')))
    ) {
      if (width > win.innerWidth) changes.push('max-width:100%', 'min-width:0', 'box-sizing:border-box')
      if (['grid', 'flex'].includes(String(map.get('display')))) layouts.push(el)
    }
    if (changes.length) rules.push(selector(el) + '{' + changes.join('!important;') + '!important}')
  }
  if (win.innerWidth < source.w)
    rules.push('img,video,canvas{max-width:100%} :where(p,h1,h2,h3,h4,button){overflow-wrap:anywhere}')
  css.textContent = rules.join('\n')
  doc.head.append(css)
  // Measure after the page shell has reflowed. Leave scrollable carousels intact.
  const overflow: string[] = []
  for (const el of layouts) {
    if (!el.clientWidth || el.scrollWidth <= el.clientWidth + 1) continue
    const style = win.getComputedStyle(el)
    if (style.overflowX !== 'visible') continue
    if (style.display === 'flex' && style.flexDirection === 'row')
      overflow.push(selector(el) + '{flex-wrap:wrap!important}')
    if (style.display === 'grid' && style.gridTemplateAreas === 'none')
      overflow.push(
        selector(el) + '{grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))!important}',
      )
  }
  if (overflow.length) css.append(overflow.join('\n'))
  return () => css.remove()
}
