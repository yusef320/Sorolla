// The native picker and drag-and-drop share the same file types and encoding.
export const designExtensions = [
  'html',
  'htm',
  'zip',
  'design',
  'fig',
  'json',
  'svg',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'avif',
  'gif',
]
export const isImport = (name: string) =>
  designExtensions.includes(/\.([^./]+)$/.exec(name.toLowerCase())?.[1] ?? '')
export const isBinaryImport = (name: string) => !/\.(?:html?|svg|json)$/i.test(name)
export const importMB = (name: string) =>
  /\.(?:zip|design|fig)$/i.test(name) ? 32 : /\.json$/i.test(name) ? 16 : isBinaryImport(name) ? 24 : 3
