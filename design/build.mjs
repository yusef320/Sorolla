import './blue.mjs'
import './dials.mjs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
const dir = new URL('./', import.meta.url)
const names = (await readdir(new URL('icons/', dir))).filter((f) => f.endsWith('.svg')).sort()
const symbols = await Promise.all(
  names.map(async (file) => {
    const svg = await readFile(new URL('icons/' + file, dir), 'utf8')
    return svg
      .trim()
      .replace(/^<svg .*?viewBox=/, '<symbol id="so-' + file.slice(0, -4) + '" viewBox=')
      .replace('</svg>', '</symbol>')
  }),
)
await writeFile(
  new URL('icons.svg', dir),
  '<svg xmlns="http://www.w3.org/2000/svg">\n' + symbols.join('\n') + '\n</svg>\n',
)
await writeFile(
  new URL('catalog.js', dir),
  'const icons = ' + JSON.stringify(names.map((f) => f.slice(0, -4))) + '\n',
)
