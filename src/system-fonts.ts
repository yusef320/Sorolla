import { useEffect, useState, type CSSProperties } from 'react'
import { isStack, pixels, type Tokens, type TypeStyle } from './system-tokens'
import type { SystemFiles } from './system-files'

// Uploaded fonts get a private name, so they can never restyle the app.
export function useSystemFonts(files: SystemFiles, tokens: Tokens) {
  const [names, set] = useState<Record<string, string>>({})
  const list = Array.isArray(tokens.type?.fonts) ? tokens.type.fonts : []
  const key = list.map((f) => f?.family + f?.file).join()
  useEffect(() => {
    const added: FontFace[] = []
    const map: Record<string, string> = {}
    for (const font of list) {
      const data =
        typeof font?.file === 'string' && files[font.file.includes('/') ? font.file : 'fonts/' + font.file]
      if (!data || !data.startsWith('data:') || typeof font.family !== 'string') continue
      const name = 'system-font-' + font.family.replace(/[^\w-]/g, '-')
      map[font.family.toLowerCase()] = name
      try {
        const face = new FontFace(name, 'url(' + data + ')', {
          weight: /^\d+(?: \d+)?$/.test(String(font.weight)) ? String(font.weight) : 'normal',
          style: font.style === 'italic' ? 'italic' : 'normal',
        })
        document.fonts.add(face)
        added.push(face)
        void face.load().catch(() => {})
      } catch {
        // An unreadable font falls back to the next one in its stack.
      }
    }
    set(map)
    return () => added.forEach((face) => document.fonts.delete(face))
  }, [key])
  return (stack: string | undefined) => {
    if (!isStack(stack)) return undefined
    const first = stack.split(',')[0].replace(/["']/g, '').trim().toLowerCase()
    return names[first] ? names[first] + ', ' + stack : stack
  }
}

export function specimenStyle(style: TypeStyle, fontFamily?: string): CSSProperties {
  const size = pixels(style.fontSize) || 16
  return {
    fontFamily,
    fontSize: Math.min(size, 80),
    lineHeight:
      typeof style.lineHeight === 'string' && /[a-z%]$/.test(style.lineHeight)
        ? (pixels(style.lineHeight) ?? size * 1.2) / size
        : style.lineHeight,
    fontWeight: String(style.fontWeight ?? 400).split(' ')[0],
    letterSpacing:
      typeof style.letterSpacing === 'number' ? style.letterSpacing + 'px' : style.letterSpacing,
    fontStyle: style.fontStyle === 'italic' ? 'italic' : undefined,
  }
}
