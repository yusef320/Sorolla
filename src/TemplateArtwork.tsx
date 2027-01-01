import { useId } from 'react'
import type { Brand } from './model'
import './template-artwork.css'

// The same illustration runs to the edge of a small card or a wide specimen.
// Each print uses the template's three inks, including its paper color.
function Riviera({ accent, background, foreground }: Brand) {
  return (
    <>
      <circle cx="404" cy="121" r="88" fill={accent} />
      <path
        d="M296 100q10-2 15 5 4-10 15-12-10 5-14 18-6-8-16-11m30-30q7-1 11 4 3-7 12-10-9 5-11 15-4-7-12-9"
        fill={foreground}
      />
      <path
        d="M-500 193H205l32-9 26-3 15-7 47 5 27 9 40 4 74-31 31-23 23-5v147H-500Z"
        fill={accent}
        opacity=".35"
      />
      <path d="M-500 196H520v84H-500Z" fill={accent} />
      <path d="M520 116l-25 16-9 17-28 4-14 21-40 14-13 8h129Z" fill={foreground} />
      <g fill={background}>
        <path d="M-500 197H119l-41 4H-500zm595 9 131-2-32 4zm78 12 128-1-52 4zm144 8 91-1-34 4zm-148 12 128-3-16 4zm259-29 92-4v4zm-169 43 108-3-14 4z" />
        <path d="M365 66c-5 38-34 85-65 118l65-5Zm7 31 29 82-29-2Z" />
      </g>
      <path
        d="M365 66c-5 38-34 85-65 118l65-5M372 97l29 82"
        fill="none"
        stroke={foreground}
        strokeWidth="1.5"
      />
      <path d="M365 67h3v121h-3zm-76 122 121-4-17 15h-86z" fill={foreground} />
      <path d="m306 200 89-1-13 7 11 3-34 6-37-4 22-4-31-1z" fill={foreground} opacity=".45" />
      <path
        d="M520 229c-84 0-149 37-257 37-156 0-236-54-380-54-120 0-257 20-383 34v34H520Z"
        fill={foreground}
      />
    </>
  )
}

function Orbit({ accent, background, foreground }: Brand) {
  const gradient = useId()
  return (
    <>
      <defs>
        <radialGradient id={gradient} cx=".24" cy=".1" r=".91">
          <stop stopColor={foreground} />
          <stop offset=".42" stopColor={accent} />
          <stop offset="1" stopColor={background} />
        </radialGradient>
      </defs>
      <g transform="translate(397 148) rotate(-32)">
        {[230, 190, 157, 126].map((r, i) => (
          <ellipse
            key={r}
            fill="none"
            stroke={accent}
            strokeWidth={i === 2 ? 2 : 1.2}
            opacity={0.35 + i * 0.17}
            rx={r}
            ry={r * 0.37}
          />
        ))}
        <circle r="88" fill={'url(#' + gradient + ')'} />
        <path fill={accent} d="M-157 0c0 76 314 76 314 0 0 85-314 85-314 0Z" />
        <path
          fill="none"
          stroke={foreground}
          opacity=".65"
          d="M-190 0c0 93 380 93 380 0M-126 0c0 62 252 62 252 0"
        />
        <circle cx="-165" cy="-35" r="9" fill={accent} />
        <circle cx="92" cy="47" r="5" fill={foreground} />
      </g>
      <g fill={foreground}>
        <path d="M267 30q0 17 17 17-17 0-17 17 0-17-17-17 17 0 17-17m203 183q0 11 11 11-11 0-11 11 0-11-11-11 11 0 11-11" />
        {[
          [72, 201],
          [305, 223],
          [473, 33],
          [226, 163],
          [360, 32],
          [325, 64],
          [203, 251],
          [496, 175],
          [92, 57],
          [271, 120],
          [447, 257],
          [-249, 214],
          [-68, 75],
          [182, 25],
          [28, 240],
          [-102, 179],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 2 : 1.15} opacity={i % 4 === 0 ? 0.55 : 1} />
        ))}
      </g>
    </>
  )
}

function Grove({ accent, background, foreground }: Brand) {
  const tree =
    'M0 0 7 19 4 18 11 34 7 32 17 52 11 49 23 72 3 68 3 80H-3V68L-23 72-11 49-17 52-7 32-11 34-4 18-7 19Z'
  return (
    <>
      <circle cx="390" cy="91" r="59" fill={accent} opacity=".28" />
      <g fill={accent}>
        <path opacity=".35" d="M95 245l196-125 21 3 38-31 22 17 33-37 34 38 26-10 55 42v138H95Z" />
        <path opacity=".7" d="M39 255 220 181l26-4 62-29 30 3 60-27 53 24 31 3 38 18v111H39Z" />
        <path d="M-500 185Q-140 238 28 186C170 145 179 226 319 204S455 142 520 156v124H-500Z" />
      </g>
      <path
        fill={background}
        d="M285 203C397 203 441 217 356 229C270 242 384 246 435 280H278C176 244 384 225 364 215Q357 209 285 203Z"
      />
      <g fill={foreground}>
        <path d="M-500 250C-190 264 50 176 211 280h-711ZM310 280q98-65 210-97v97Z" />
        {[
          [399, 145, 0.95],
          [432, 116, 1.3],
          [503, 64, 2],
          [474, 20, 2.52],
          [365, 182, 0.8],
          [82, 184, 0.8],
          [58, 156, 1.15],
          [9, 180, 0.9],
        ].map(([x, y, s]) => (
          <path key={x} d={tree} transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'} />
        ))}
      </g>
    </>
  )
}

export function TemplateArtwork({ brand, wide = false }: { brand: Brand; wide?: boolean }) {
  const Title = wide ? 'h2' : 'span'
  const scene = brand.name
  return (
    <div
      className="sl-print"
      data-scene={scene}
      data-wide={wide || undefined}
      style={{ background: brand.background, color: brand.foreground }}
    >
      <svg
        aria-hidden
        viewBox={wide ? '-440 0 960 280' : '0 0 520 280'}
        preserveAspectRatio="xMaxYMid slice"
      >
        {scene === 'Riviera' ? (
          <Riviera {...brand} />
        ) : scene === 'Orbit' ? (
          <Orbit {...brand} />
        ) : (
          <Grove {...brand} />
        )}
      </svg>
      <Title style={{ fontFamily: brand.heading }}>{scene}</Title>
    </div>
  )
}
