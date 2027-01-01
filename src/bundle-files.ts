// Bundle files always live at the root. Binary assets are embedded in their HTML.
export const screenPath = (index: number) => (index === 0 ? 'index.html' : `screen-${index + 1}.html`)

export function handoffSafe(text: string) {
  return text
    .replace(/@(?:asset|inline|media)\([\w-]+\)/gi, '[embedded]')
    .replace(/(?:data:[\w.+/-]+(?:;[\w=.-]+)*,|https?:\/\/|file:\/*)[^\s<>"'\x60]+/gi, '[omitted]')
    .replace(
      /(?:~?\/(?:Users|home|Volumes|var|private|opt|tmp|Library|Applications|etc|usr|mnt)\/|[a-z]:[\\/]|~\/)[^\s<>"'\x60]+/gi,
      '[local path]',
    )
    .replace(
      /-----BEGIN [^-]+PRIVATE KEY-----[\s\S]*?(?:-----END [^-]+PRIVATE KEY-----|$)/gi,
      '[private key]',
    )
    .replace(
      /\b(?:sk-[\w-]{10,}|AIza[\w-]{20,}|gh[pousr]_[\w-]{10,}|github_pat_[\w-]+|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g,
      '[credential]',
    )
    .replace(
      /\b(?:authorization|token|password|passwd|secret|access[_ -]?token|api[_ -]?key|client[_ -]?secret)["']?\s*[:=]\s*["']?(?:bearer\s+)?[^\s,;"']+|\bbearer\s+[\w./+=-]+/gi,
      '[credential]',
    )
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/g, '')
}

export interface Handoff {
  markdown: string
  manifest: { files: Array<{ path: string; width: number; height: number }> }
}
