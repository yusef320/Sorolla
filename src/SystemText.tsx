import { useMemo, type ReactNode } from 'react'

// Guidelines come from files, so they only ever become text elements. Links,
// images and HTML stay as plain words.
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|!?\[([^\]]*)\]\([^)]*\)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    out.push(text.slice(last, match.index))
    const key = match.index
    if (match[1] !== undefined) out.push(<code key={key}>{match[1]}</code>)
    else if (match[2] ?? match[3]) out.push(<strong key={key}>{match[2] ?? match[3]}</strong>)
    else if (match[4]) out.push(<em key={key}>{match[4]}</em>)
    else out.push(match[5])
    last = match.index + match[0].length
  }
  out.push(text.slice(last))
  return out
}
const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replaceAll('\\|', '|'))

function blocks(source: string): ReactNode[] {
  const lines = source.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)
  const out: ReactNode[] = []
  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    const key = i
    if (!line.trim() || /^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
      i++
      continue
    }
    if (/^\s*```/.test(line)) {
      const code: string[] = []
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i])
      i++
      out.push(<pre key={key}>{code.join('\n')}</pre>)
      continue
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line)
    if (heading) {
      const Tag = heading[1].length < 3 ? 'h4' : 'h5'
      out.push(<Tag key={key}>{inline(heading[2])}</Tag>)
      i++
      continue
    }
    if (line.includes('|') && /^\s*\|?\s*:?-{2,}:?\s*(?:\||$)/.test(lines[i + 1] ?? '')) {
      const head = cells(line)
      const rows: string[][] = []
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) rows.push(cells(lines[i]))
      out.push(
        <div className="sd-table" key={key}>
          <table>
            <thead>
              <tr>
                {head.map((c, n) => (
                  <th key={n}>{inline(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {row.map((c, n) => (
                    <td key={n}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    const bullet = /^\s*(?:[-*+]|(\d+)[.)])\s+/
    if (bullet.test(line)) {
      const Tag = bullet.exec(line)![1] ? 'ol' : 'ul'
      const items: string[] = []
      for (; i < lines.length && lines[i].trim(); i++) {
        if (bullet.test(lines[i])) items.push(lines[i].replace(bullet, ''))
        else items[items.length - 1] += ' ' + lines[i].trim()
      }
      out.push(
        <Tag key={key}>
          {items.map((item, n) => (
            <li key={n}>{inline(item)}</li>
          ))}
        </Tag>,
      )
      continue
    }
    const text: string[] = []
    for (
      ;
      i < lines.length &&
      lines[i].trim() &&
      (!text.length || !/^\s*(?:#{1,6}\s|```|[-*+]\s|\d+[.)]\s)/.test(lines[i]));
      i++
    )
      text.push(lines[i].replace(/^\s*>\s?/, '').trim())
    out.push(<p key={key}>{inline(text.join(' '))}</p>)
  }
  return out
}
export function Markdown({ text }: { text: string }) {
  return <div className="sd-prose">{useMemo(() => blocks(text), [text])}</div>
}
