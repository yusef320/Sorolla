import { writeFile } from 'node:fs/promises'

// The outer ring stays fixed. Intersect the wave with the inner circle so
// each icon works standalone, as a CSS mask and in the sprite without IDs.
const radius = 7
const levels = { minimal: 17, low: 15, medium: 12.5, high: 10, 'extra-high': 7.5 }
function waterline(y) {
  const half = Math.sqrt(radius ** 2 - (y - 12) ** 2)
  const left = +(12 - half).toFixed(3)
  const right = +(12 + half).toFixed(3)
  const height = +(half * 0.41).toFixed(2)
  const width = +(half / 2).toFixed(3)
  return `<path d="M${left} ${y}q${width} -${height} ${(12 - left).toFixed(3)} 0T${right} ${y}A7 7 0 ${y < 12 ? 1 : 0} 1 ${left} ${y}Z"/>`
}
const marks = {
  default:
    '<path d="M12 5.6C13 10.1 13.9 11 18.4 12C13.9 13 13 13.9 12 18.4C11 13.9 10.1 13 5.6 12C10.1 11 11 10.1 12 5.6Z"/>',
  ...Object.fromEntries(Object.entries(levels).map(([name, y]) => [name, waterline(y)])),
  max: '<circle cx="12" cy="12" r="7"/>',
}
for (const [name, mark] of Object.entries(marks)) {
  await writeFile(
    new URL('icons/effort-' + name + '.svg', import.meta.url),
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
  <circle cx="12" cy="12" r="9.75" fill="none" stroke="currentColor" stroke-width="1.75"/>
  ${mark}
</svg>
`,
  )
}
