import { normalize, parse, uid } from './html'
import type { Board } from './model'

// Embed a copy. Scope the animation's rules so they cannot restyle the app.
// Use the original dimensions as a local viewport and scale the whole group.
export function insertAnimation(target: Board, source: Board, name: string) {
  const page = parse(target.html)
  const scene = parse(normalize(source.html))
  const id = uid()
  const scope = 'animation-' + id
  const wrapper = page.createElement('div')
  const scale = Math.min(1, (target.w * 0.6) / source.w, (target.h * 0.6) / source.h)
  wrapper.dataset.s = id
  wrapper.dataset.sGroup = 'true'
  wrapper.setAttribute('aria-label', name)
  wrapper.style.cssText = `position:absolute;left:${(target.w - source.w * scale) / 2}px;top:${(target.h - source.h * scale) / 2}px;width:${source.w * scale}px;height:${source.h * scale}px;overflow:hidden;isolation:isolate;z-index:10`
  const viewport = page.createElement('div')
  viewport.className = scope
  viewport.style.cssText = `width:${source.w}px;height:${source.h}px;container-type:size;transform-origin:top left;transform:scale(${scale});overflow:hidden`
  const css = Array.from(scene.querySelectorAll('style'), (style) => {
    style.remove()
    return style.textContent || ''
  }).join('\n')
  const style = page.createElement('style')
  style.textContent =
    '@scope (.' +
    scope +
    ') {\n' +
    css
      .replace(/(^|[\s,>+~])(?:html|:root)(?=[\s.,:{>])/g, '$1:scope')
      .replace(/(^|[\s,>+~])body(?=[\s.,:{>])/g, '$1.animation-body')
      .replace(/(\d)v(w|h)\b/g, '$1cq$2') +
    '\n}'
  const content = page.createElement('div')
  content.className = 'animation-body ' + scene.body.className
  content.style.cssText = 'width:100%;height:100%;margin:0;' + scene.body.style.cssText
  for (const element of scene.body.querySelectorAll('[data-s],[data-go]')) {
    element.removeAttribute('data-s')
    element.removeAttribute('data-go')
  }
  content.append(...scene.body.childNodes)
  viewport.append(style, content)
  wrapper.append(viewport)
  page.body.append(wrapper)
  target.html = normalize(page.documentElement.outerHTML)
  return id
}
