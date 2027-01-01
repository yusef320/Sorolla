import type { DeviceKind, Kind } from './model'

// Match an explicit deliverable before inferring one from the subject. "A pitch
// deck about our app" should stay a deck. This runs as the user types, locally.
const formats: [Kind, RegExp][] = [
  [
    'slides',
    /\b(?:slide(?:show)?s?|pitch ?decks?|decks?|presentations?|power ?point|pptx?|keynote|diapositivas?|presentacion(?:es)?)\b/,
  ],
  [
    'prototype',
    /\b(?:prototypes?|prototipos?|flujo interactivo|(?:interactive|clickable|linked) (?:demo|flow|screens?|app|mockups?)|user flow|onboarding flow|wireflow|pantallas enlazadas)\b/,
  ],
  [
    'brief',
    /\b(?:one pagers?|1 pagers?|(?:single|one|1) page (?:brief|summary|pdf|document|report)|briefs?|handouts?|fact ?sheets?|resumen ejecutivo|una hoja|una pagina(?! web))\b/,
  ],
  [
    'website',
    /\b(?:web ?sites?|web ?pages?|web|landing(?: pages?)?|homepage|home page|microsite|sitio web|pagina de inicio|pagina web)\b/,
  ],
  ['mockup', /\b(?:mock ?ups?|wireframes?|app screens?|mobile ui|app ui|maquetas?|interfaz movil)\b/],
  [
    'document',
    /\b(?:docs?|documents?|reports?|booklets?|magazines?|white ?papers?|annual reports?|brochures?|multi page|documentos?|informes?|folletos?|revistas?)\b/,
  ],
  ['poster', /\b(?:posters?|flyers?|playbills?|billboards?|cartel(?:es)?|afiches?)\b/],
  [
    'video',
    /\b(?:(?:instagram|youtube|tiktok) (?:videos?|reels?|shorts?)|videos?(?! (?:library|player|app|site|website|game|call|chat|platform|dashboard|service)\b)|(?:short|promo|product|brand) films?|(?:promo |teaser |movie )?trailers?|(?:video |promo |short )?clips?|reels?|cortometrajes?|videoclips?)\b/,
  ],
  [
    'social',
    /\b(?:social(?: media)? (?:ads?|posts?|graphics?|campaigns?)|instagram|linkedin posts?|instagram stories|stories|redes sociales|posts?)\b/,
  ],
  [
    'animation',
    /\b(?:app animations?|ui animations?|micro ?interactions?|animated (?:icons?|buttons?|loaders?)|loading animation|animation for (?:an? |the )?(?:app|prototype)|animaci[oó]n para app)\b/,
  ],
  [
    'motion',
    /\b(?:animation|animated|motion graphics?|motion design|motion|animacion(?:es)?|animad[oa]s?|looping|title sequence)\b/,
  ],
  ['free', /\b(?:free ?form|mood ?boards?|collages?|canvas|white ?boards?|lienzo|tablero)\b/],
]
const hints: [Kind, RegExp][] = [
  ['prototype', /\b(?:click through|checkout flow|walkthrough|interactive|interactiv[oa]s?)\b/],
  ['slides', /\b(?:pitch|talk|board meeting|investor update|conferencia)\b/],
  ['website', /\b(?:portfolio|storefront|ecommerce|portafolio|tienda online)\b/],
  [
    'mockup',
    /\b(?:mobile|iphone|ios|android|ipad|app|aplicacion|dashboard|admin panel|panel de control|phone screen|movil|pantalla)\b/,
  ],
  [
    'document',
    /\b(?:book|chapters?|guide|pages|manual|guia|paginas|newsletters?|boletin|proposals?|propuesta|contracts?|contrato)\b/,
  ],
  ['brief', /\b(?:resume|cv|curriculum|invoices?|factura|cover letter)\b/],
  [
    'poster',
    /\b(?:(?:wedding |birthday |party )?invitations?|invitacion(?:es)?|menus?|event tickets?|certificates?|certificados?|book covers?|album covers?)\b/,
  ],
  ['social', /\b(?:banners?|thumbnails?|ads?|anuncios?|twitter|tiktok|linkedin)\b/],
  [
    'free',
    /\b(?:logos?|logotipos?|icons?|iconos?|brand identity|identidad de marca|illustrations?|ilustracion(?:es)?)\b/,
  ],
]

const plain = (brief: string) =>
  brief
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[-–—\s]+/g, ' ')

/** The format a brief names. Between two alternatives, `settle` takes the first. */
export function recommend(brief: string, settle = false): Kind | undefined {
  const idea = plain(brief)
  for (const patterns of [formats, hints]) {
    const matches = patterns
      .flatMap(([kind, pattern]) => {
        const match = pattern.exec(idea)
        if (!match) return []
        const before = idea.slice(0, match.index)
        if (/\b(?:not|no|without|instead of|sin|en vez de) (?:(?:a|an|the|un|una) )?$/.test(before))
          return []
        return [{ kind, start: match.index, end: match.index + match[0].length }]
      })
      .sort((a, b) => a.start - b.start)
    if (!matches.length) continue
    const [first, next] = matches
    if (next && /^(?:\s*\/\s*| (?:or|o) (?:(?:an?|un|una) )?)$/.test(idea.slice(first.end, next.start)))
      return settle ? first.kind : undefined
    // “Animated” and “looping” describe the footage in an explicit video
    // request. A standalone animated scene still belongs in Motion.
    if (
      first.kind === 'motion' &&
      next?.kind === 'video' &&
      /^(?:animated|looping|animad[oa]s?)$/.test(idea.slice(first.start, first.end))
    )
      return 'video'
    return first.kind
  }
}

export type Format = { kind: Kind; device?: DeviceKind; size?: [number, number] }
const desktop =
  /\b(?:macbook|laptop|desktop|pc|web ?app|saas|dashboard|admin panel|portatil|escritorio|ordenador|panel de control)\b/
const phone = /\b(?:iphone|ios|mobile|phone|movil|telefono)\b/
const story =
  /\b(?:(?:instagram|facebook|ig|social) stor(?:y|ies)|stories|historias? (?:de|para) (?:instagram|facebook)|9 ?[:x] ?16|vertical)\b/

/**
 * Settle on something to make from any brief. Nobody is asked to choose first:
 * the format stays visible beside the prompt and chat can change the result.
 */
export function infer(brief: string): Format {
  const idea = plain(brief)
  const kind = recommend(brief, true) ?? 'website'
  // Video projects keep their own fixed frame.
  if (kind === 'video') return { kind }
  const given = /\b(\d{3,4}) ?(?:px)? ?[x×] ?(\d{3,4})(?: ?px)?\b/.exec(idea)
  const exact = given && [Number(given[1]), Number(given[2])]
  const fits = exact?.every((n) => n >= 100 && n <= 4096)
  const size = (w: number, h: number): Format => ({ kind, size: [w, h] })
  if (kind === 'prototype' || kind === 'mockup') {
    if (kind === 'prototype' && desktop.test(idea) && phone.test(idea)) return { kind, device: 'none' }
    if (kind === 'prototype' && !fits && /\b(?:ipad|tablet|tableta)\b/.test(idea))
      return { kind, device: 'none', size: [820, 1180] }
    if (kind === 'prototype' && !fits && phone.test(idea)) return { kind, device: 'none' }
    if (fits) return { kind, device: 'none', size: [exact![0], exact![1]] }
    if (/\b(?:ipad|tablet|tableta)\b/.test(idea)) return { kind, device: 'ipad' }
    if (/\bandroid\b/.test(idea)) return { kind, device: 'none' }
    if (desktop.test(idea) && !phone.test(idea))
      // A prototype is clicked through, so it starts without laptop hardware.
      return kind === 'mockup' ? { kind, device: 'macbook' } : { kind, device: 'none', size: [1440, 900] }
    if (/\biphone\b/.test(idea)) return { kind, device: 'iphone' }
    return { kind }
  }
  if (fits) return size(exact![0], exact![1])
  const wide = /\b(?:landscape|horizontal|apaisad[oa])\b/.test(idea)
  const square = /\b(?:square|cuadrad[oa]|1 ?: ?1)\b/.test(idea)
  if (kind === 'slides') return /\b4 ?: ?3\b/.test(idea) ? size(1024, 768) : { kind }
  if (kind === 'social') {
    if (story.test(idea)) return size(1080, 1920)
    if (/\b4 ?: ?5\b/.test(idea)) return size(1080, 1350)
    if (wide || /\b(?:linkedin|twitter|banner)\b/.test(idea)) return size(1200, 628)
    if (/\b(?:youtube|thumbnail)\b/.test(idea)) return size(1280, 720)
  }
  if (kind === 'poster') {
    if (square) return size(1080, 1080)
    const ratio = /\ba[1-6]\b/.test(idea) ? 1528 : 1520
    if (wide) return size(ratio, 1080)
    if (ratio === 1528) return size(1080, ratio)
  }
  if (kind === 'document' || kind === 'brief') {
    const page: [number, number] = /\ba4\b/.test(idea)
      ? [794, 1123]
      : /\b(?:us letter|letter size)\b/.test(idea) || kind === 'brief'
        ? [816, 1056]
        : [794, 1123]
    if (wide) return size(page[1], page[0])
    if (page[0] !== (kind === 'brief' ? 816 : 794)) return size(...page)
  }
  if (kind === 'motion' || kind === 'free') {
    if (square) return size(1080, 1080)
    if (story.test(idea)) return size(1080, 1920)
  }
  return { kind }
}
