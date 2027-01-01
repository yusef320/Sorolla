import { blobKey, coverPath, cssPath, compiledTokens, dataUrl, type SystemFiles } from './system-files'

// Component previews are untrusted, even ones a model wrote. They render from
// this document only: no script, no network, no app styles or data.
export const framePolicy =
  "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"

function resolver(files: SystemFiles, folder: string) {
  return (value: string): string | undefined => {
    const target = value.trim().replace(/^["']|["']$/g, '')
    if (/^data:(?:image|font|video|audio)\//i.test(target)) return target
    const blob = /(?:^|\/)_blobs?\/([\w-]+)/.exec(target)
    if (blob) {
      const key = blobKey(files, blob[1])
      return key && files[key]
    }
    if (!target || /^[a-z][\w+.-]*:|^\/\/|\\/i.test(target)) return
    const parts = target.startsWith('/') ? [] : folder.split('/').filter(Boolean)
    for (const part of target.split(/[?#]/, 1)[0].split('/')) {
      if (!part || part === '.') continue
      if (part === '..') {
        if (!parts.length) return
        parts.pop()
      } else parts.push(part)
    }
    let path = parts.join('/')
    try {
      path = decodeURIComponent(path)
    } catch {
      // Keep the literal name.
    }
    return dataUrl(files, path.replace(/^project\//, ''))
  }
}
const localCss = (css: string, resolve: (value: string) => string | undefined) =>
  css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*("[^"]*"|'[^']*'|[^)"']*)\s*\)/gi, (whole, value: string) =>
      /^["']?#/.test(value) ? whole : 'url("' + (resolve(value) ?? 'data:,').replaceAll('"', '%22') + '")',
    )
    .replace(/<\/style/gi, '')

const removed = 'script,link,meta,base,iframe,frame,object,embed,portal,noscript,template'

// Undefined means the preview draws itself with a script, so there is nothing
// to show without running it.
export function previewDocument(files: SystemFiles, name: string, theme?: string): string | undefined {
  const path = name === 'Cover' ? coverPath : 'components/' + name + '/preview.html'
  const source = files[path]
  if (!source) return
  const folder = path.slice(0, path.lastIndexOf('/'))
  const resolve = resolver(files, folder)
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const scripted = !!doc.querySelector('script')
  doc.querySelectorAll(removed).forEach((el) => el.remove())
  if (
    scripted &&
    !doc.body.textContent?.replace(/\s+/g, '') &&
    !doc.body.querySelector('svg,img,input,button,textarea,select,hr,progress,video,canvas')
  )
    return
  for (const el of doc.querySelectorAll('*')) {
    for (const { name: key, value } of [...el.attributes]) {
      if (/^on/i.test(key) || /^(?:srcset|action|formaction|ping|srcdoc)$/i.test(key))
        el.removeAttribute(key)
      else if (
        /^(?:src|poster)$/i.test(key) ||
        (/^(?:xlink:)?href$/i.test(key) && !value.startsWith('#'))
      ) {
        const data = /^(?:a|area)$/i.test(el.localName) ? undefined : resolve(value)
        if (data) el.setAttribute(key, data)
        else el.removeAttribute(key)
      } else if (key === 'style' && /url\(/i.test(value)) el.setAttribute(key, localCss(value, resolve))
    }
    if (el.localName === 'style') el.textContent = localCss(el.textContent ?? '', resolve)
  }
  const { css, themes } = compiledTokens(files)
  const head = doc.head
  const style = (text: string) => {
    const el = doc.createElement('style')
    el.textContent = text
    return el
  }
  const policy = doc.createElement('meta')
  policy.setAttribute('http-equiv', 'Content-Security-Policy')
  policy.setAttribute('content', framePolicy)
  const charset = doc.createElement('meta')
  charset.setAttribute('charset', 'utf-8')
  head.prepend(
    charset,
    policy,
    style('*,*::before,*::after{box-sizing:border-box}html{scrollbar-width:none}body{margin:0}'),
    style(css.replace(/<\/style/gi, '')),
    style(localCss(files[cssPath] ?? '', resolver(files, 'components'))),
    style('@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}'),
  )
  doc.documentElement.dataset.theme = themes.some((t) => t.id === theme) ? theme! : themes[0].id
  return '<!doctype html>' + doc.documentElement.outerHTML
}
