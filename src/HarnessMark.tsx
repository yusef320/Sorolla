import codexMark from '@lobehub/icons-static-svg/icons/codex-color.svg'
import claudeCodeMark from '@lobehub/icons-static-svg/icons/claudecode-color.svg'
import antigravityMark from '@lobehub/icons-static-svg/icons/antigravity-color.svg'
import copilotMark from '@lobehub/icons-static-svg/icons/githubcopilot.svg'
import vibeMark from '@lobehub/icons-static-svg/icons/mistral-color.svg'
import opencodeMark from '@lobehub/icons-static-svg/icons/opencode.svg'
import geminiMark from '@lobehub/icons-static-svg/icons/gemini-color.svg'
import openaiMark from '@lobehub/icons-static-svg/icons/openai.svg'
import anthropicMark from '@lobehub/icons-static-svg/icons/anthropic.svg'
import type { Provider } from './provider-options'
export { profileChanged, useKnownProviders, useProviderInfo, watchSignIn } from './provider-status'

// The Codex file draws its symbol on a white app tile. Keep the symbol alone,
// like every other mark, so it sits on any surface in both themes.
export function withoutTile(url: string) {
  const comma = url.indexOf(',')
  const data = url.slice(comma + 1)
  const svg = url.slice(0, comma).endsWith(';base64') ? atob(data) : decodeURIComponent(data)
  return (
    'data:image/svg+xml,' + encodeURIComponent(svg.replace(/<path [^>]*fill="#fff"[^>]*>(?:<\/path>)?/, ''))
  )
}
const marks: Record<Provider, string> = {
  Codex: withoutTile(codexMark),
  Claude: claudeCodeMark,
  Gemini: antigravityMark,
  Copilot: copilotMark,
  OpenCode: opencodeMark,
  Vibe: vibeMark,
  'Gemini API': geminiMark,
  'OpenAI API': openaiMark,
  'Anthropic API': anthropicMark,
}
export function Mark({ name }: { name: string }) {
  if (!Object.hasOwn(marks, name)) return null
  return <img className="cp-mark" data-name={name} src={marks[name as Provider]} alt="" draggable={false} />
}
