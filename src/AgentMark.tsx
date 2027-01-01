import { useId, type CSSProperties } from 'react'
import type { Provider } from './provider-options'
import studies from '../assets/Sorolla-studies.png'

// Each scene starts with a translucent wash, builds up the color, then
// picks out the sail, parasol, breaking foam or reflected sunlight.
const wash = 'M2 3 Q9 1 16 3 Q18 6 14 8 L2 10 Q0 14 4 15 L16 15'
const strokes = [
  [
    'M1 2 Q9 0 17 2 Q18 4 15 5 L2 6 Q0 8 3 9 L16 10 Q18 12 15 13 L1 13 Q0 16 3 16 L17 16',
    'M2 2 L4 11 L5 6 L9 11 L5 11 L13 11 M4 13 Q8 15 14 12',
  ],
  [
    'M2 16 L16 16 Q18 14 15 12 L1 12 Q7 7 17 9 Q18 6 14 5 Q6 4 1 7 Q7 0 17 2 L1 2',
    'M1 8 Q7 1 16 3 Q11 3 5 8 L13 5 L10 8 L9 5 L12 16',
  ],
  [
    'M1 2 L17 1 L2 6 Q-1 8 2 11 L16 5 Q18 8 16 9 L1 16 L16 13 L17 16 L6 17',
    'M1 11 Q6 10 10 6 T17 2 Q12 9 7 11 L2 15 Q10 12 16 8',
  ],
  [
    'M1 1 Q8 3 17 1 Q18 5 15 5 L1 5 Q0 8 3 9 L17 9 Q18 12 15 13 L1 13 L2 16 L17 16',
    'M8 6 Q9 2 11 5 Q11 8 8 6 L10 5 L9 8 L12 10 L7 11 L10 13 L6 15 L11 16',
  ],
]
const seconds = 10
const layers = [
  { width: 8, opacity: 0.4, delay: 0 },
  { width: 6, opacity: 0.74, delay: 2.65 },
  { width: 3, opacity: 1, delay: 5.3 },
]

// The brush and the ink travel the same path in an 18px coordinate space.
export function AgentPainting({ provider, ordinal = 1 }: { provider: Provider; ordinal?: number }) {
  const id = useId()
  const base =
    ({ Claude: 1, Gemini: 2, Copilot: 3, OpenCode: 2 } as Partial<Record<Provider, number>>)[provider] ?? 0
  const start = (base + ordinal - 1) % strokes.length
  return (
    <i
      className="cp-painting"
      aria-hidden="true"
      style={{ '--cycle': seconds * strokes.length + 's' } as CSSProperties}
    >
      {strokes.map(([color, detail], index) => (
        <svg
          key={index}
          viewBox="0 0 18 18"
          style={
            {
              '--wait': (index - start - strokes.length * 2) * seconds - start * 0.8 + 's',
            } as CSSProperties
          }
        >
          <defs>
            <pattern id={id + index} patternUnits="userSpaceOnUse" width="18" height="18">
              <image
                href={studies}
                x={-18 * (index % 2)}
                y={-18 * Math.floor(index / 2)}
                width="36"
                height="36"
              />
            </pattern>
            <clipPath id={id + 'crop' + index}>
              <rect width="18" height="18" rx="1.5" />
            </clipPath>
          </defs>
          {[wash, color, detail].map((line, pass) => (
            <g
              key={pass}
              className="cp-paint-layer"
              style={
                {
                  '--route': 'path("' + line + '")',
                  '--pass': 'calc(var(--wait) + ' + layers[pass].delay + 's)',
                } as CSSProperties
              }
            >
              <path
                className="cp-ink"
                fill="none"
                stroke={'url(#' + id + index + ')'}
                clipPath={'url(#' + id + 'crop' + index + ')'}
                strokeWidth={layers[pass].width}
                strokeOpacity={layers[pass].opacity}
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength="1"
              />
              <g className="cp-paintbrush">
                <path d="M-19 10 L-4 2" stroke="#794525" strokeWidth="2" strokeLinecap="round" />
                <path d="M-6 3.2 L-3 1.6" stroke="#daa047" strokeWidth="2.4" />
                <path d="M0 0 Q-1 4 -4 3 L-5 1 Q-3 -1 0 0" fill="#44322c" />
              </g>
            </g>
          ))}
        </svg>
      ))}
    </i>
  )
}

export function AgentMark({ provider, ordinal }: { provider?: Provider; ordinal?: number }) {
  return (
    <i className="cp-agent-mark" aria-hidden="true">
      <i className="cp-agent-sprite" data-agent={provider ?? 'Codex'} />
      {provider && <AgentPainting provider={provider} ordinal={ordinal} />}
    </i>
  )
}
