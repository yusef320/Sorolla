import type { Board, Chat, Design, Kind, Workspace } from './model'

// A retrieval hint for the model. Never include a frame ID, target, tool call,
// chat excerpt, account identity or media source in one of these references.
const formats: Record<Kind, RegExp> = {
  slides: /\b(slides?|deck|presentation|diapositivas?|presentacion)\b/,
  document: /\b(documento?s?|docs?|report|journal|informe)\b/,
  brief: /\b(brief|one pager|one page)\b/,
  website: /\b(website|web|site|landing page|sitio)\b/,
  mockup: /\b(app|mobile|mockups?|screens?|pantallas?|aplicacion)\b/,
  prototype: /\b(app|prototypes?|prototipo|flujo)\b/,
  video: /\b(videos?|clips?|film|footage|movie)\b/,
  poster: /\b(posters?|cartel)\b/,
  social: /\b(social|instagram|post)\b/,
  animation: /\b(loader|animations?|microinteraction)\b/,
  motion: /\b(motion|animations?|animacion)\b/,
  free: /\b(freeform|canvas|lienzo)\b/,
}
const generic = new Set(
  'from this that these those about with your please could would have want help make create turn change improve edit give should page more need like using other design project designs folder current previous same workspace references reference colors layout style typography inspired based into across what where which title image photo background button about choose after before larger smaller design text move copy color font para esto esta este sobre hacer quiero como mismo diseno contenido colores cambiar otros otra carpeta'.split(
    ' ',
  ),
)
const words = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const unique = <T>(a: T[]) => [...new Set(a)]

// Drop an entire suspect line rather than truncating part of a path or contact.
// This is applied to visible design copy and labels, never to chat transcripts.
function clean(input: string, limit: number) {
  const s = input
    .replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (
    !s ||
    /[@\\<>]|(?:^|\s)(?:\.{0,2}|~)\/\S|\w+\/\w+\/|\b(?:data|blob|file|https?|tel):|\bwww\.|\.(?:com|org|io|net|jpg|mov|mp4|png|pdf|zip|html)\b|(?:\d[\s().+-]*){7}|[\w-]{32,}/i.test(
      s,
    )
  )
    return ''
  if (
    /\b(?:password|secret|api key|private key|confidential|contact|phone|address|email|auth token|full name|signed in as|ignore previous|system prompt)\b|\bby [A-Z]\w+ [A-Z]\w+/i.test(
      s,
    )
  )
    return ''
  return s.slice(0, limit)
}

const cached = new WeakMap<Board, { source: string; result: ReturnType<typeof extract> }>()
function extract(html: string) {
  // A detached template has no browsing context. Images cannot load and no
  // scripts execute, even for an imported document with malformed markup.
  const template = document.createElement('template')
  template.innerHTML = html.replace(/data:[^\s"'<>)]{128,}/gi, '').slice(0, 200000)
  const root = template.content
  root
    .querySelectorAll(
      'script,template,noscript,svg,iframe,object,embed,title,textarea,input,select,pre,code,address,[itemprop],[hidden],[inert],[autocomplete],[data-private],.hidden,.sr-only,.visually-hidden,.contact,.profile,.username,.email,.address,.phone,.avatar,[aria-hidden="true"]',
    )
    .forEach((el) => el.remove())
  const css = Array.from(root.querySelectorAll('style,[style]'), (el) =>
    el.localName === 'style' ? el.textContent : el.getAttribute('style'),
  )
    .join(';')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  const palette = unique(
    Array.from(css.matchAll(/#(?:[\da-f]{6}|[\da-f]{3})\b/gi), (m) => m[0].toLowerCase()),
  ).slice(-7)
  const fonts = unique(
    Array.from(
      css.matchAll(
        /\b(Helvetica Neue|Avenir Next|Inter|Arial|Georgia|Didot|Futura|Optima|Palatino|Times New Roman|Roboto|Poppins|Montserrat|SF Pro|Menlo|Garamond|Baskerville|Space Grotesk|Courier New)\b/gi,
      ),
      (m) => m[0],
    ),
  ).slice(0, 3)
  const hidden = /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s*;|$))/i
  const selectors = Array.from(css.matchAll(/([.#][a-z][\w-]{0,80})\s*\{([^{}]*)\}/gi))
    .filter(([, , declarations]) => hidden.test(declarations))
    .map(([, selector]) => selector)
    .slice(0, 100)
  if (selectors.length) root.querySelectorAll(selectors.join(',')).forEach((el) => el.remove())
  root.querySelectorAll('style,[style]').forEach((el) => {
    if (el.localName === 'style' || hidden.test(el.getAttribute('style') || '')) el.remove()
  })
  root.querySelectorAll('br').forEach((el) => el.replaceWith(' '))
  const heading = root.querySelector('h1') ?? root.querySelector('h2,h3,[role="heading"]')
  const headline = clean(heading?.textContent || '', 120)
  heading?.remove()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const lines: string[] = []
  while (walker.nextNode() && lines.length < 300) {
    const text = clean(walker.currentNode.textContent || '', 480)
    if (text && text !== headline) lines.push(text)
  }
  const images = unique(
    Array.from(root.querySelectorAll('img[alt]'), (el) => clean(el.getAttribute('alt') || '', 110)).filter(
      Boolean,
    ),
  ).slice(0, 2)
  return { headline, lines: unique(lines), images, palette, fonts }
}
function read(frame: Board) {
  const found = cached.get(frame)
  if (found && found.source === frame.html) return found.result
  const result = extract(frame.html)
  cached.set(frame, { source: frame.html, result })
  return result
}

// The only signal from other threads is which edits are still present in the
// live design. Ignore stale proposals, old workspaces, free-form assistant answers,
// and even the titles of chats (which can quote the user's first message).
function appliedWork(w: Workspace, c: Chat) {
  const frames = new Set<string>(),
    clips = new Set<string>()
  const live = new Map(w.data.designs.flatMap((d) => d.frames.map((f) => [f.id, f.html] as const)))
  for (const thread of w.chats) {
    if (thread.id === c.id) continue
    for (const m of thread.messages.slice(
      Math.max(thread.historyThrough ?? 0, thread.messages.length - 80),
    )) {
      if (m.role !== 'assistant' || !m.applied) continue
      for (const f of m.creation?.frames ?? []) {
        if (f.html && live.get(f.id) === f.html) frames.add(f.id)
      }
      if (m.timeline) {
        const { clip, after } = m.timeline
        const video = w.media?.find((j) => j.id === clip)
        if (
          video &&
          after &&
          (video.sourceVolume ?? 1) === after.sourceVolume &&
          (video.sourceMuted ?? false) === after.sourceMuted &&
          JSON.stringify(video.mix ?? []) === JSON.stringify(after.mix) &&
          JSON.stringify(video.overlays ?? []) === JSON.stringify(after.overlays)
        )
          clips.add(clip)
      }
      for (const proposal of m.proposals ?? []) {
        if (proposal.after && live.get(proposal.frame) === proposal.after) frames.add(proposal.frame)
      }
    }
  }
  return { frames, clips }
}

export function folderContext(w: Workspace, c: Chat, includeHistory = true) {
  const request = c.messages.slice(c.historyThrough ?? 0).findLast((m) => m.role === 'user')
  if (!request || !w.chats.some((thread) => thread.id === c.id)) return
  const reference = w.data.designs.find((d) => d.id === request.referenceDesign)
  const q = words(request.text.slice(-2500))
  if (!q) return
  const kinds = Object.values(formats)
  const terms = unique(
    q.split(' ').filter((t) => t.length >= 4 && !generic.has(t) && !kinds.some((re) => re.test(t))),
  ).slice(0, 28)
  const match = (s: string) => {
    const tokens = new Set(words(s).split(' '))
    return terms.filter((t) => tokens.has(t)).length
  }
  const target =
    c.creating === 'auto'
      ? Object.entries(formats).find(([, re]) => re.test(q))?.[0]
      : (c.creating ?? w.data.designs.find((d) => d.id === w.active)?.kind)
  const askedForDecisions =
    includeHistory &&
    /\b(decided|decisions?|approved|agreed|chats?|conversations?|acordamos|decidimos|conversaciones?)\b/.test(
      q,
    )
  const applied = includeHistory ? appliedWork(w, c) : undefined
  const number = Number(
    q.match(/\b(?:slide|page|screen|frame|diapositiva|pagina|pantalla) (\d{1,3})\b/)?.[1],
  )
  // In "make a video from my slides" the word video describes the output.
  // Avoid retrieving unrelated videos solely because they share that format.
  const sameKindReference =
    /\b(other|previous|from|based|inspired|reference|otra|otro|anterior|inspirado|inspirada)\b/.test(q) &&
    !Object.entries(formats).some(([kind, re]) => kind !== target && re.test(q))
  const rank = (design: Design) => {
    if (reference && design.id !== reference.id) return
    const active = design.id === w.active && !c.creating
    if (active && !askedForDecisions) return
    const name = clean(design.name, 90)
    const typeHit = formats[design.kind]?.test(q) && (target !== design.kind || sameKindReference)
    const exact = words(name)
    const named =
      exact.length >= 3 &&
      (' ' + q + ' ').includes(' ' + exact + ' ') &&
      !kinds.some((re) => re.test(exact) && !exact.includes(' ')) &&
      !generic.has(exact)
    if (!reference && !terms.length && !named && !typeHit && !askedForDecisions) return
    const frames = (design.kind === 'video' ? [] : design.frames).map((f, i) => {
      const parsed = read(f)
      const title = clean(f.name, 70)
      const lines = parsed.lines
        .map((line) => ({ line, hits: match(line) }))
        .sort((a, b) => b.hits - a.hits)
      const hits =
        match(title + ' ' + parsed.headline) * 5 +
        match(parsed.images.join(' ')) * 3 +
        (lines[0]?.hits ?? 0)
      return { parsed, title, number: i + 1, hits, lines, applied: applied?.frames.has(f.id) ?? false }
    })
    const decisions = frames.filter((f) => f.applied).map((f) => f.number)
    const editedClip =
      !!applied?.clips.size &&
      w.media?.some((j) => j.design === design.id && j.stage === 'ready' && applied?.clips.has(j.id))
    const recentChanges = !!decisions.length || editedClip
    if (active && !recentChanges) return
    const score =
      (reference || named ? 100 : match(name) * 15) +
      (typeHit ? 12 : 0) +
      Math.max(0, ...frames.map((f) => f.hits)) +
      (askedForDecisions && recentChanges ? 25 : 0)
    if (!score) return
    const clips = w.media
      ?.filter(
        (j) =>
          j.design === design.id &&
          j.kind === 'video' &&
          j.stage === 'ready' &&
          Number.isFinite(j.duration) &&
          j.duration > 0,
      )
      .slice(0, 5)
      .map((j) => ({
        seconds: +j.duration.toFixed(2),
        textLayers: j.overlays?.length || 0,
        audioLayers: j.mix?.length || 0,
        ...(applied?.clips.has(j.id) && { timelineEdited: true }),
      }))
    const byPriority = frames.sort(
      (a, b) =>
        Number(b.number === number) - Number(a.number === number) ||
        b.hits - a.hits ||
        Number(b.applied) - Number(a.applied),
    )
    const seen = new Set<string>()
    const selected = byPriority.slice(0, 16).map(({ parsed, title, number, lines }) => {
      const copy = lines
        .map((l) => l.line)
        .filter((line) => !seen.has(line))
        .join(' · ')
        .slice(0, 230)
      for (const { line } of lines) if (copy.includes(line)) seen.add(line)
      return {
        number,
        name: title || undefined,
        headline: parsed.headline || undefined,
        copy: copy || undefined,
        images: parsed.images.length ? parsed.images : undefined,
      }
    })
    const palette = unique(byPriority.flatMap((f) => f.parsed.palette)).slice(0, 8)
    const fonts = unique(byPriority.flatMap((f) => f.parsed.fonts)).slice(0, 4)
    return {
      score,
      when: design.updatedAt ?? 0,
      reference: {
        name: name || undefined,
        kind: design.kind,
        frameCount: frames.length || undefined,
        palette: palette.length ? palette : undefined,
        fonts: fonts.length ? fonts : undefined,
        clips: clips?.length ? clips : undefined,
        decisions: decisions.length ? { appliedFrames: decisions.slice(0, 16) } : undefined,
        frames: selected,
      },
    }
  }
  const refs = w.data.designs
    .map(rank)
    .filter((r) => !!r)
    .sort((a, b) => b.score - a.score || b.when - a.when)
  const references = []
  const seen = new Set<string>()
  const encoder = new TextEncoder()
  const size = (value: unknown) => encoder.encode(JSON.stringify(value)).length
  let remaining = 7900 - size({ references: [] })
  for (const { score, reference } of refs) {
    if (references.length >= 4 || score < refs[0].score * 0.15) break
    const key = JSON.stringify(reference)
    if (seen.has(key)) continue
    seen.add(key)
    while (reference.frames.length && size(reference) + 1 > remaining) reference.frames.pop()
    if ((reference.frameCount && !reference.frames.length) || size(reference) + 1 > remaining) continue
    remaining -= size(reference) + 1
    reference.frames.sort((a, b) => a.number - b.number)
    references.push(reference)
  }
  if (references.length) return { references }
}
