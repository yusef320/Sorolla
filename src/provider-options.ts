// Shared by the composer and the provider process. An omitted or empty effort
// requests the provider's default. No speed upgrade is requested by default.
export type Subscription = 'Claude' | 'Codex' | 'Gemini'
export const subscriptions: Subscription[] = ['Codex', 'Claude', 'Gemini']
export type Api = 'OpenAI API' | 'Anthropic API' | 'Gemini API'
export type Provider = Subscription | Api | 'Vibe' | 'OpenCode' | 'Copilot'
export const apiNames: Api[] = ['OpenAI API', 'Anthropic API', 'Gemini API']
export const providerNames: Provider[] = [...subscriptions, 'Copilot', 'OpenCode', 'Vibe', ...apiNames]
export const isApi = (p: Provider): p is Api => apiNames.some((name) => name === p)
// Extra harnesses can use account credits or external billing. Like API keys,
// they require an explicit choice and must never carry over to a fresh chat.
export const isMetered = (p: Provider): p is Exclude<Provider, Subscription> =>
  isApi(p) || p === 'Copilot' || p === 'OpenCode' || p === 'Vibe'
// Claude Code -p can spend usage credits on Fable without an interactive
// prompt. Require an intentional pick even on a connected subscription.
export const usesClaudeCredits = (p: Provider, model: string) =>
  p === 'Claude' && /^(?:fable|claude-fable(?:[.-].*)?)$/i.test(model)
export const externalGoogleModel = (p: Provider, model: string) =>
  p === 'Gemini' && !!model && !model.startsWith('gemini-')
export const requiresModelChoice = (p: Provider, model: string) =>
  usesClaudeCredits(p, model) || externalGoogleModel(p, model)
export const textOnly = (p: Provider) =>
  p === 'Gemini' || p === 'Copilot' || p === 'OpenCode' || p === 'Vibe'
export const harnessLabel = (p: Provider) =>
  p === 'Vibe'
    ? 'Mistral Vibe'
    : p === 'Copilot'
      ? 'GitHub Copilot'
      : p === 'Gemini'
        ? 'Antigravity'
        : p === 'Claude'
          ? 'Claude Code'
          : p
export function subscriptionFor(p: Provider): Subscription {
  if (!isMetered(p)) return p
  return p === 'Gemini API' ? 'Gemini' : p === 'Anthropic API' ? 'Claude' : 'Codex'
}
export type ProviderStatus = {
  available: boolean
  status: string
  setup: string
  models: string[]
  keySource?: 'environment' | 'saved'
  identity?: string
  quota?: { label: string; remaining: number; resetAt?: number }[]
  profiles?: { id: string; name: string; identity?: string; available?: boolean }[]
  activeProfile?: string
  autoSwitch?: boolean
  canLogin?: boolean
  /** The provider's own command-line tool was found on this Mac. */
  installed?: boolean
  /** A verified private installer is available on this Mac. */
  canInstall?: boolean
  /** The installed tool needs an update. */
  outdated?: boolean
  /** Turned off in Sorolla. The provider's own sign-in is left alone. */
  disconnected?: boolean
}

export type TurnOptions = { effort?: string; fast?: boolean }
// The model for one message, which can differ from its chat's own choice.
export type TurnRoute = { provider: Provider; model: string; options?: TurnOptions }

// Fallbacks for missing metadata, plus Claude's selectable pinned versions.
const suggestions: Record<Provider, string[]> = {
  Codex: [
    'gpt-6.3-astra',
    'gpt-6.2-sol',
    'gpt-6.2-astra',
    'gpt-6-astra',
    'gpt-6.1-sol',
    'gpt-6.1-terra',
    'gpt-6-sol',
    'gpt-6-luna',
  ],
  Claude: [
    'opus',
    'sonnet',
    'haiku',
    'fable',
    'claude-opus-5-6',
    'claude-opus-5-5',
    'claude-opus-5',
    'claude-opus-4-8',
    'claude-opus-4-7',
    'claude-opus-4-6',
    'claude-sonnet-5-6',
    'claude-sonnet-5-5',
    'claude-sonnet-5',
    'claude-sonnet-4-6',
    'claude-haiku-5-5',
    'claude-fable-5-2',
    'claude-fable-5-1',
    'claude-fable-5',
  ],
  Gemini: ['gemini-4-neon-medium'],
  Copilot: [],
  OpenCode: [],
  Vibe: ['mistral-large-4-0'],
  'OpenAI API': ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6.1-terra', 'gpt-6-luna'],
  'Anthropic API': [
    'claude-sonnet-5-6',
    'claude-opus-5-6',
    'claude-haiku-5-5',
    'claude-fable-5-2',
    'claude-fable-5-1',
    'claude-fable-5',
  ],
  'Gemini API': ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
}

export function suggestedModels(provider: Provider, models: string[] = []) {
  return [...new Set(models.length ? models : suggestions[provider])]
}

export function validModel(provider: Provider, model: string) {
  if (typeof model !== 'string' || !providerNames.includes(provider)) return false
  if (provider === 'Claude' && /^(?:gpt-|gemini-)/i.test(model)) return false
  if (provider === 'Codex' && /^(?:claude-|gemini-|opus$|sonnet$|haiku$|fable$)/i.test(model)) return false
  if (provider === 'Vibe' || provider === 'Codex' || provider === 'Claude')
    return (
      /^[a-zA-Z0-9][a-zA-Z0-9._:+@/-]{0,191}(?:\[1m\])?$/.test(model) &&
      !model.includes('..') &&
      !model.includes('//') &&
      !/^(?:gh\w_|github_pat_|sk[-_])/i.test(model)
    )
  if (provider === 'OpenCode')
    return (
      model.length <= 192 &&
      /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}\/[a-zA-Z0-9][a-zA-Z0-9._:+-]{0,99}(?:\/[a-zA-Z0-9][a-zA-Z0-9._:+-]{0,99}){0,2}$/.test(
        model,
      ) &&
      !model.includes('..')
    )
  if (provider === 'OpenAI API') return /^gpt-[a-z0-9][a-z0-9.-]{0,114}$/.test(model)
  if (provider === 'Anthropic API') return /^claude-[a-z0-9][a-z0-9.-]{0,111}$/.test(model)
  if (provider === 'Copilot' || provider === 'Gemini')
    return (
      /^[a-zA-Z0-9][a-zA-Z0-9._:+-]{0,191}$/.test(model) &&
      !model.includes('..') &&
      !/^(?:gh\w_|github_pat_|sk[-_])/i.test(model)
    )
  if (provider === 'Gemini API') return /^gemini-[a-z0-9.-]{1,113}$/.test(model)
  return false
}

export function optionIssue(name: Provider, model: string, options: TurnOptions = {}) {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options) ||
    Object.keys(options).some((key) => key !== 'effort' && key !== 'fast') ||
    (options.fast !== undefined && typeof options.fast !== 'boolean') ||
    (options.effort !== undefined && typeof options.effort !== 'string')
  )
    return 'Invalid provider options.'
  const allowed = controls(name, model)
  if (options.fast && !allowed.fast)
    return 'Fast mode is unavailable for this model. Choose standard speed.'
  if (options.effort && !allowed.efforts.includes(options.effort))
    return 'Unsupported thinking effort for this model. Choose a listed level.'
}

export type ActivityEvent = {
  started?: number
  durationMs?: number
  // A thought's label is the reasoning summary the provider shares so far.
  kind: 'status' | 'tool' | 'usage' | 'model' | 'thought' | 'commentary' | 'worker'
  worker?: {
    native?: number
    unconfirmed?: boolean
    provider: Provider
    model: string
    planning: boolean
    task: string
    started: number
    duration?: number
    events: ActivityEvent[]
    report?: string
    failure?: string
  }
  label: string
  detail?: string
  id?: string
  state?: 'running' | 'done' | 'error'
  inputTokens?: number
  outputTokens?: number
}

export function controls(
  provider: Provider,
  model: string,
): { efforts: string[]; fast: boolean; hint?: string } {
  const levels = ['low', 'medium', 'high']
  const extended = [...levels, 'xhigh']
  const full = [...extended, 'max']
  switch (provider) {
    case 'Codex': {
      // Only offer the tiers advertised for these models by the Codex catalog.
      // Ultra and persistent modes may activate subagents or change the turn lifecycle.
      if (suggestions.Codex.includes(model)) {
        return {
          efforts: full,
          fast: true,
          hint: 'Fast uses more of your allowance or credits. Availability depends on your plan.',
        }
      }
      return {
        efforts: !model || /^gpt-(?:5\.[234]|5\.[23]-codex)$/.test(model) ? extended : [],
        fast: false,
        hint: 'Select a supported Codex model to request Fast.',
      }
    }
    case 'Claude': {
      const current =
        !model ||
        /^(?:haiku|opus|sonnet|fable|claude-(?:(?:haiku|opus|sonnet|fable)-5(?:[-.][0-9]+)*|opus-4-[78](?:-\d+)?))$/.test(
          model,
        )
      const older = /^claude-(?:opus|sonnet)-4-6(?:-\d+)?$/.test(model)
      return {
        efforts: current ? full : older ? [...levels, 'max'] : [],
        fast: false,
        hint: 'Claude Fast requires additional usage credits.',
      }
    }
    case 'Copilot':
    case 'Vibe':
    case 'OpenCode':
    case 'Anthropic API':
    case 'OpenAI API':
      return { efforts: [], fast: false }
    case 'Gemini':
      return { efforts: [], fast: false, hint: 'Choose a model variant to set thinking effort.' }
    case 'Gemini API': {
      const id = model || 'gemini-3.5-flash-lite'
      let efforts: string[] = []
      if (['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'].includes(id))
        efforts = ['minimal', ...levels]
      if (['gemini-3.8-flash', 'gemini-3.1-pro-preview', 'gemini-4-carbon'].includes(id)) efforts = levels
      if (['gemini-4-neon', 'gemini-4-hydrogen'].includes(id)) efforts = extended
      if (id === 'gemini-helium') efforts = ['minimal', ...extended]
      return { efforts, fast: false, hint: 'Higher thinking levels can increase API usage.' }
    }
  }
}

// Resolve the visible default and the submitted model with the same rule.
// A saved model ID always wins, even if a later catalog stops listing it.
export function effectiveModel(p: Provider, model: string, models?: string[]): string {
  if (model) return model
  const list = suggestedModels(p, models)
  if (p === 'Gemini')
    return (
      (list.includes('gemini-4-neon-medium')
        ? 'gemini-4-neon-medium'
        : list.find((m) => m.startsWith('gemini-') && m.endsWith('-medium'))) ||
      list.find((m) => m.startsWith('gemini-')) ||
      ''
    )
  if (p === 'Claude') {
    const preferred = ['claude-sonnet-5-6', 'claude-sonnet-5-5', 'sonnet']
    return preferred.find((id) => list.includes(id)) ?? list.find((id) => !usesClaudeCredits(p, id)) ?? ''
  }
  return list[0] || ''
}
