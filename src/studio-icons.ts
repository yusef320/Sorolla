import { createLucideIcon, type LucideIcon, type LucideIconNode } from 'lucide-react'
import type { Design, Kind } from './model'

// A shared 24-unit grid keeps the format marks legible in a 16px row.
// The wash follows the foreground through selection and dark mode.
function mark(name: string, outline: string, detail: string, solid?: string) {
  const nodes: LucideIconNode[] = [
    ['path', { key: 'outline', d: outline, fill: 'currentColor', fillOpacity: '.09' }],
    ['path', { key: 'detail', d: detail }],
  ]
  if (solid) nodes.push(['path', { key: 'solid', d: solid, fill: 'currentColor', stroke: 'none' }])
  return createLucideIcon(name, nodes)
}

const landscape = 'M7 4h10q5 0 5 5v6q0 5-5 5H7q-5 0-5-5V9q0-5 5-5Z'
const portrait = 'M9 2h6q4 0 4 4v12q0 4-4 4H9q-4 0-4-4V6q0-4 4-4Z'

export const icons = {
  website: mark('Website', landscape, 'M2.5 10h19M8.5 10v9M6 7h.1'),
  slides: mark(
    'Slides',
    'M6 3h12q3.5 0 3.5 3.5v6q0 3.5-3.5 3.5H6q-3.5 0-3.5-3.5v-6Q2.5 3 6 3Z',
    'M12 16v3m-5 2 5-2 5 2M7 8h7M7 11.5h4',
  ),
  document: mark('Document', 'M2 5Q7 2 12 5Q17 2 22 5v15q-5-3-10 0-5-3-10 0Z', 'M12 5v15'),
  brief: mark(
    'Brief',
    'M8 2.5h5.5L20 9v9q0 3.5-3.5 3.5H8Q4 21.5 4 18V6.5q0-4 4-4Z',
    'M13 3v4q0 2.5 2.5 2.5h4M8 13h7M8 17h4',
  ),
  prototype: mark('Prototype', 'M9 19H7q-4 0-4-4V7q0-4 4-4h9q4 0 4 4v2', 'M11 11l10.5 4-4.5 2-2 4.5Z'),
  mockup: mark('Mockup', portrait, 'M10 5.5h4M10 18.5h4'),
  poster: mark(
    'Poster',
    'M8 2.5h8q4 0 4 4v11q0 4-4 4H8q-4 0-4-4v-11q0-4 4-4Z',
    'M8 17.5h8M8 13l3-6h2l3 6M9.5 11h5',
  ),
  social: mark(
    'Social',
    'M8 2.5h8q5.5 0 5.5 5.5v8q0 5.5-5.5 5.5H8q-5.5 0-5.5-5.5V8Q2.5 2.5 8 2.5Z',
    'M3 17l4-4q1.5-1.5 3 0l1 1 4-4q1.5-1.5 3 0l3.5 3.5',
    'M10 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  ),
  video: mark(
    'Video',
    'M6 5h6q4 0 4 4v6q0 4-4 4H6q-4 0-4-4V9q0-4 4-4Z',
    'M16 10l5-3q1-.6 1 .6v8.8q0 1.2-1 .6l-5-3',
  ),
  animation: mark('AppAnimation', 'M4 5h16v14H4Z', 'm10 9 5 3-5 3Z'),
  motion: mark('Motion', 'M22 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0Z', 'M2 9h3M3 15h1M14 9.5l3 2.5-3 2.5'),
  free: mark('Canvas', 'M7 7h10v10H7Z', 'M7 3v18M17 3v18M3 7h18M3 17h18'),
} satisfies Record<Kind, LucideIcon>

export const Paintbrush = mark(
  'Paintbrush',
  'M9 12 17.8 3.4a2 2 0 0 1 2.8 2.8L12 15M9 12c-6-1-3.5 6-7 7.5 5.5 2 11 .5 10-4.5Z',
  'M12 9l3 3',
)
export const Swatches = mark(
  'Swatches',
  'M3 5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v12a4 4 0 1 1-8 0Z',
  'M11 8l4-4q1-1 2 0l3 3q1 1 0 2L10 20M7 21h12q2 0 2-2v-4M7 17h.05M3 9h8',
)

// Small navigation glyphs use broader shapes and fewer interior strokes.
export const navigationIcons = {
  ...icons,
  website: mark(
    'WebPage',
    'M6 3.5h12q4 0 4 4v9q0 4-4 4H6q-4 0-4-4v-9q0-4 4-4Z',
    'M2.5 9h19',
    'M6.5 5.3a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  ),
  slides: mark(
    'Deck',
    'M6 7h12q3.5 0 3.5 3.5v7Q21.5 21 18 21H6q-3.5 0-3.5-3.5v-7Q2.5 7 6 7Z',
    'M6 3.2h12M7 12h8M7 16h5',
  ),
  video: mark('Film', landscape, 'M10 9v6l5-3Z', 'M10 9v6l5-3Z'),
  free: mark(
    'Artboards',
    'M11 8h7q3 0 3 3v7q0 3-3 3h-7q-3 0-3-3v-7q0-3 3-3Z',
    'M4 15q-1-1-1-3V6q0-3 3-3h6q2 0 3 1',
  ),
  mockup: mark('Handset', portrait, 'M10 18.5h4'),
}
export const Library = mark('Library', 'M12 2.5 22 8l-10 5.5L2 8Z', 'm2 12.5 10 5.4 10-5.4M2 17l10 5 10-5')
export const ImportArtwork = mark(
  'ImportArtwork',
  'M3 14v3q0 4 4 4h10q4 0 4-4v-3',
  'M12 2.5V15m-5-5 5 5 5-5',
)

export function designIcon(design: Design) {
  return design.kind === 'website' &&
    design.frames.some((f) => f.device === 'iphone' || f.device === 'notch')
    ? navigationIcons.mockup
    : navigationIcons[design.kind]
}
