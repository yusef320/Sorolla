import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Brand } from './model'
import { compiledTokens, coverPath, filesOf, marker, type SystemFiles } from './system-files'
import { previewDocument } from './system-frame'
import { contrast, rgb, toHex } from './system-tokens'
import './system-cover.css'

// Render one component file. The frame has no script permission, no network
// and no app styles. Same-origin access is only used to read its height.
export function PreviewFrame({
  files,
  name,
  theme,
  fallback,
}: {
  files: SystemFiles
  name: string
  theme?: string
  fallback?: React.ReactNode
}) {
  const cover = name === 'Cover'
  const info = marker(files[cover ? coverPath : 'components/' + name + '/preview.html'] ?? '')
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const [seen, see] = useState(false)
  const [content, measure] = useState(0)
  useLayoutEffect(() => {
    const el = box.current!
    const resize = new ResizeObserver(() => setRoom(el.clientWidth))
    resize.observe(el)
    setRoom(el.clientWidth)
    return () => resize.disconnect()
  }, [])
  useEffect(() => {
    // A long system can hold dozens of components. Build the nearby ones only.
    const near = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && see(true), {
      rootMargin: '600px',
    })
    near.observe(box.current!)
    return () => near.disconnect()
  }, [])
  const html = useMemo(() => (seen ? previewDocument(files, name, theme) : ''), [seen, files, name, theme])
  const width = cover ? 960 : Math.max(info.width ?? 0, room)
  const scale = room && width ? Math.min(1, room / width) : 1
  const height = cover
    ? Math.min(360, Math.max(240, info.height))
    : Math.min(2400, Math.max(info.height, content))
  if (html === undefined) return <>{fallback}</>
  return (
    <div
      className="sf"
      ref={box}
      style={{ height: Math.round(height * (cover ? room / 960 || 0.3 : scale)) }}
    >
      {html && room > 0 && (
        <iframe
          sandbox="allow-same-origin"
          referrerPolicy="no-referrer"
          title={name + ' preview'}
          tabIndex={-1}
          srcDoc={html}
          style={{
            width,
            height,
            transform: cover ? 'scale(' + room / 960 + ')' : scale < 1 ? 'scale(' + scale + ')' : undefined,
            pointerEvents: cover ? 'none' : undefined,
          }}
          onLoad={(e) => {
            const doc = e.currentTarget.contentDocument
            if (doc?.body && !cover) measure(Math.ceil(doc.body.getBoundingClientRect().bottom))
          }}
        />
      )}
    </div>
  )
}

// A system without its own cover still gets one, from its name and colors.
export function SystemCover({ brand, theme }: { brand: Brand; theme?: string }) {
  const files = filesOf(brand)
  const plain = <PlainCover brand={brand} files={files} />
  return files[coverPath] ? (
    <PreviewFrame files={files} name="Cover" theme={theme} fallback={plain} />
  ) : (
    plain
  )
}
function PlainCover({ brand, files }: { brand: Brand; files: SystemFiles }) {
  const { colors, themes } = compiledTokens(files)
  const id = themes[0].id
  const page = brand.background
  const picks = useMemo(() => {
    const seen = new Set([toHex(page)])
    const list: string[] = []
    const add = (value: string | undefined) => {
      const hex = toHex(value)
      if (!hex || rgb(value)![3] < 1 || seen.has(hex) || list.length > 3) return
      seen.add(hex)
      list.push(hex)
    }
    add(brand.accent)
    add(brand.foreground)
    // Distinct colors first, then whatever is left.
    const rest = colors.map((c) => c.values[id]).filter(Boolean)
    for (const value of rest) if (contrast(value, page) > 1.25) add(value)
    for (const value of rest) add(value)
    return list
  }, [colors, id, brand.accent, brand.foreground, page])
  return (
    <div className="sf-plain" aria-hidden style={{ background: page, color: brand.foreground }}>
      <strong style={{ fontFamily: '"' + brand.heading + '", sans-serif' }}>{brand.name}</strong>
      <span>
        {picks.map((color, i) => (
          <i
            key={color}
            style={{
              background: color,
              borderRadius: (Math.min(brand.radius, 40) / 960) * 100 + 'cqw',
              flexGrow: i ? 1 : 2.2,
            }}
          />
        ))}
      </span>
    </div>
  )
}
