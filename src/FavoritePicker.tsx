import {
  Fragment,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type ReactNode,
  type KeyboardEvent as Key,
} from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Settings2,
  Star,
  Trash2,
  Zap,
  X,
} from 'lucide-react'
import { Btn, Down } from './ui'
import { running, thread } from './dispatch'
import { recentModels } from './recent-models'
import { cleanError, current, notice } from './store'
import { usePreferences, setPreferences } from './preferences'
import { Mark } from './HarnessMark'
import {
  controls,
  suggestedModels,
  effectiveModel,
  validModel,
  isMetered,
  externalGoogleModel,
  requiresModelChoice,
  usesClaudeCredits,
  isApi,
  harnessLabel,
  providerNames,
  type Provider,
  type TurnOptions,
} from './provider-options'
import {
  favoriteIssue,
  matchesFavorite,
  removeFavorite,
  saveFavorite,
  connectedRecents,
  quickFavorite,
  matchesSearch,
  closestSearch,
  searchTokens,
  setDefaultFavorite,
  type Favorite,
} from './favorites'
import './FavoritePicker.css'

type Selection = Pick<Favorite, 'provider' | 'model' | 'options'>
type Props = {
  floating?: boolean
  coding?: { connection: ReactNode }
  chat: Selection
  busy: boolean
  info: Awaited<ReturnType<typeof window.studio.providers>>
  settings?: () => void
  onChange?: (provider: Provider, model: string, options: TurnOptions) => void
}
const billing = (p: Provider) =>
  p === 'Vibe'
    ? 'Configured provider'
    : p === 'Copilot'
      ? 'GitHub plan'
      : p === 'OpenCode'
        ? 'Configured provider'
        : isMetered(p)
          ? 'API provider'
          : 'Subscription'
const credits = (item: Selection) => usesClaudeCredits(item.provider, item.model)
const canDefault = (item: Selection) =>
  !isMetered(item.provider) && !requiresModelChoice(item.provider, item.model)
function confirmationLabel(item: Selection) {
  if (externalGoogleModel(item.provider, item.model)) return 'Use Antigravity'
  if (credits(item)) return 'Use Fable'
  return isApi(item.provider) ? 'Use API provider' : 'Use ' + harnessLabel(item.provider)
}
function confirmationText(item: Selection) {
  const model = modelLabel(item.model)
  if (externalGoogleModel(item.provider, item.model))
    return model + ' runs through Antigravity. The model provider may have separate terms or usage charges.'
  if (credits(item)) return model + ' may use paid Claude credits for each message without asking again.'
  if (item.provider === 'Copilot')
    return model + ' uses your Copilot allowance. GitHub may charge for extra usage.'
  if (item.provider === 'Vibe')
    return (
      model +
      ' uses your configured Vibe provider. It will receive this chat’s requests and may charge for usage.'
    )
  if (item.provider === 'OpenCode')
    return 'Your OpenCode provider receives messages for ' + model + ' and may charge for usage.'
  return 'This chat will use your API key for ' + model + '. Charges apply per request.'
}
const effortName = (value: string) =>
  value === 'xhigh' ? 'Extra high' : value[0].toUpperCase() + value.slice(1)
// Humanize only known catalog IDs. Keep exact custom model identifiers intact.
export const modelLabel = (id: string) => {
  if (!/^(gpt-|claude-|gemini-|opus$|sonnet$|haiku$|fable$)/.test(id)) return id
  return id
    .replace(/^claude-(opus|haiku|sonnet|fable)-(\d+)-(\d+)(?=-|$)/, '$1-$2.$3')
    .replace(/^claude-(opus|haiku|sonnet|fable)-(\d+)$/, '$1-$2')
    .replace(/-/g, ' ')
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/^Gpt /, 'GPT-')
}
const description = (f: Selection) =>
  [
    harnessLabel(f.provider),
    isMetered(f.provider) ? billing(f.provider) : '',
    credits(f) ? 'May use paid credits' : '',
    modelLabel(f.model) || 'Provider default',
    f.options?.effort && effortName(f.options.effort),
    f.options?.fast && 'Fast',
  ]
    .filter(Boolean)
    .join(' · ')
const modelsFor = (p: Provider, info: Props['info']) =>
  info[p]?.available ? suggestedModels(p, info[p].models).filter((id) => validModel(p, id)) : []
const connectedProviders = (info: Props['info']) =>
  providerNames.filter((p) => modelsFor(p, info).length > 0)
const canChoose = (item: Selection, info: Props['info']) =>
  modelsFor(item.provider, info).includes(item.model)

function modelVersion(id: string) {
  const match =
    /^(?:gpt-|gemini-|claude-(?:opus|sonnet|haiku|fable)-)(\d{1,2})(?:[.-](\d{1,2})(?=-|$))?(?=[.-]|$)/.exec(
      id,
    )
  return match ? Number(match[1]) * 100 + Number(match[2] ?? 0) : 0
}

const variantPattern = /-(minimal|low|medium|high|xhigh|max)$/
function modelParts(selection: Selection) {
  const { provider, model, options } = selection
  const variant = provider === 'Gemini' && model.match(variantPattern)
  const effort = variant ? variant[1] : options?.effort
  return {
    name: modelLabel(variant ? model.slice(0, -variant[0].length) : model),
    effort: effort ? effortName(effort) : '',
  }
}

// Google exposes separate IDs for each supported thinking level. Switch only
// between variants the installed CLI reported for this exact model family.
function effortChoices(chat: Selection, info: Props['info']) {
  if (chat.provider === 'Gemini') {
    const family = chat.model.replace(variantPattern, '')
    return modelsFor('Gemini', info)
      .filter((id) => id.match(variantPattern) && id.replace(variantPattern, '') === family)
      .map((id) => ({
        title: modelParts({ provider: 'Gemini', model: id }).effort,
        model: id,
        selected: chat.model === id,
        effort: '',
      }))
  }
  const { efforts } = controls(chat.provider, chat.model)
  return efforts.length
    ? ['', ...efforts].map((effort) => ({
        title: effort ? effortName(effort) : 'Default',
        model: chat.model,
        effort,
        selected: (chat.options?.effort || '') === effort,
      }))
    : []
}

type View = 'models' | 'effort' | 'manage'
type ModelRow = {
  group: 'current' | 'favorites' | 'recent' | 'search' | 'catalog' | 'suggested'
  item: Selection
  favorite?: Favorite
}
const searchNames: Partial<Record<Provider, string>> = {
  Codex: 'OpenAI ChatGPT',
  Claude: 'Anthropic',
  Gemini: 'Google',
  'Gemini API': 'Google',
}
const searchable = ({ provider, model }: Selection) =>
  [
    harnessLabel(provider),
    provider,
    searchNames[provider],
    billing(provider),
    model,
    modelLabel(model),
  ].join(' ')
type DesignPickerProps = {
  provider: Provider
  model: string
  options: TurnOptions
  info: Props['info']
  disabled?: boolean
  settings?: Props['settings']
  onChange: NonNullable<Props['onChange']>
}

export function DesignModelPicker({
  provider,
  model,
  options,
  info,
  disabled = false,
  settings,
  onChange,
}: DesignPickerProps) {
  return (
    <div className="fp-design">
      <FavoritePicker
        floating
        chat={{ provider, model, options }}
        info={info}
        busy={disabled}
        settings={settings}
        onChange={onChange}
      />
    </div>
  )
}

function EffortMark({ level }: { level: string }) {
  return <i aria-hidden="true" className="fp-meter" data-level={level} />
}

export function FavoritePicker({ chat, info, busy, settings, onChange, coding, floating = false }: Props) {
  // Coding owns its selection but shares the chat composer and its anchored menu.
  // Only the New Design sheet needs a top-layer popup.
  const design = floating
  const conversation = onChange ? undefined : current().c
  const hasHistory = !!conversation && conversation.messages.length > (conversation.historyThrough ?? 0)
  const locked = () =>
    busy || (!!conversation && (running.has(conversation.id) || current().c.id !== conversation.id))
  const { favorites: saved, defaultFavorite } = usePreferences()
  const favorites = saved.filter((item) => canChoose(item, info))
  const connected = connectedProviders(info)
  const supported = canChoose(chat, info)
  const matching = favorites.filter((f) => matchesFavorite(f, chat))
  const active = matching.find((f) => f.id === defaultFavorite) ?? matching[0]
  const preferredActive = !!active && defaultFavorite === active.id
  const [view, setView] = useState<View>()
  const [savedOnly, setSavedOnly] = useState(false)
  const [query, search] = useState('')
  const [editing, edit] = useState<Favorite>()
  const [approval, confirm] = useState<Selection>()
  const [dragging, drag] = useState('')
  const [over, highlight] = useState('')
  const wrapper = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const model = modelParts(chat)
  const choices = effortChoices(chat, info)
  const capabilities = controls(chat.provider, chat.model)
  const adjustable = supported && (choices.length > 1 || capabilities.fast)
  const displayedModel = !supported
    ? chat.model
    : onChange && !adjustable
      ? modelLabel(chat.model)
      : model.name
  const ready = supported && !busy
  const options = !!model.effort || chat.options?.fast
  const managed = view === 'manage'
  const savedList = managed || savedOnly
  const effortView = view === 'effort'
  const showing = view !== undefined
  const chargeWarning = (item: Selection) =>
    (isMetered(item.provider) && item.provider !== chat.provider) ||
    requiresModelChoice(item.provider, item.model)
  const approvalLabel = approval && chargeWarning(approval) ? confirmationLabel(approval) : 'Switch model'
  function open(next?: View) {
    if (!showing && next === 'models') setSavedOnly(favorites.length > 0)
    setView(next)
    edit(undefined)
    confirm(undefined)
    search('')
    drag('')
    highlight('')
  }
  const close = () => {
    if (design && popup.current?.contains(document.activeElement))
      wrapper.current
        ?.querySelector<HTMLButtonElement>('.fp-trigger [aria-expanded=true]')
        ?.focus({ preventScroll: true })
    open()
  }
  const showSettings = () => {
    close()
    settings?.()
  }
  function apply(next: Selection, restore = false, approved = false) {
    if (locked() || !canChoose(next, info)) return
    const switching = chat.provider !== next.provider || chat.model !== next.model
    if (!approved && switching && (hasHistory || chargeWarning(next))) {
      if (!showing) open('models')
      confirm(next)
      return
    }
    const keep = !restore && chat.provider === next.provider && chat.model === next.model
    commit(next.provider, next.model, keep ? chat.options : next.options)
    close()
  }
  function commit(provider: Provider, model: string, options?: TurnOptions) {
    if (locked()) return
    if (onChange) {
      onChange(provider, model, options ? { ...options } : {})
      return
    }
    thread((c) => {
      c.provider = provider
      c.model = model
      if (options) c.options = { ...options }
      else delete c.options
    })
  }
  function savePreferred() {
    if (!ready || !canDefault(chat) || locked()) return
    try {
      const item = active ?? quickFavorite(chat, model.name)
      setDefaultFavorite(item.id === defaultFavorite ? '' : item.id)
    } catch (error) {
      notice(cleanError(error))
    }
  }
  function toggleStar(item: Selection, preset?: Favorite) {
    if (locked() || !canChoose(item, info)) return
    try {
      if (preset) removeFavorite(preset.id)
      else quickFavorite(item, modelParts(item).name)
    } catch (error) {
      notice(cleanError(error))
    }
  }
  function select(f: Favorite) {
    const status = info[f.provider]
    const issue = favoriteIssue(f, status)
    if (!status?.available || issue || busy) {
      if (!busy) notice(issue || 'Checking account…')
      return
    }
    apply(f, true)
  }
  function chooseEffort(choice: ReturnType<typeof effortChoices>[number]) {
    if (!ready || !choice) return
    commit(
      chat.provider,
      choice.model,
      chat.provider === 'Gemini' ? undefined : { ...chat.options, effort: choice.effort },
    )
  }
  function toggleFast() {
    if (ready && capabilities.fast)
      commit(chat.provider, chat.model, { ...chat.options, fast: !chat.options?.fast })
  }
  const cycle = () => chooseEffort(choices[(choices.findIndex((o) => o.selected) + 1) % choices.length])
  function move(id: string, destination: number) {
    const source = favorites.findIndex((f) => f.id === id)
    if (source === -1 || destination < 0 || destination >= favorites.length || source === destination)
      return
    const next = [...favorites]
    next.splice(destination, 0, ...next.splice(source, 1))
    // Hidden presets keep their slots while connected presets reorder.
    let index = 0
    setPreferences({ favorites: saved.map((item) => (favorites.includes(item) ? next[index++] : item)) })
  }
  useLayoutEffect(() => {
    if (busy && showing) close()
    else if ((approval && !canChoose(approval, info)) || (effortView && !supported)) open('models')
  }, [approval, effortView, supported, info, busy, showing])
  useLayoutEffect(() => {
    if (!showing) return
    const anchor = wrapper.current!
    const surface = popup.current!
    const trigger = anchor.querySelector<HTMLElement>('.fp-trigger button[aria-expanded=true]') ?? anchor
    const box = design ? anchor : anchor.closest<HTMLElement>('.cp-box')!
    if (design && !surface.matches(':popover-open')) surface.showPopover()
    const fit = () => {
      if (!design) {
        anchor.style.setProperty('--fp-room', Math.max(174, box.getBoundingClientRect().top - 68) + 'px')
        return
      }
      const rect = trigger.getBoundingClientRect()
      const left = Math.max(12, Math.min(innerWidth - surface.offsetWidth - 12, rect.left))
      const below = innerHeight - rect.bottom - 20
      const above = rect.top - 20
      const upward = below < Math.min(350, above)
      surface.style.setProperty('--fp-room', Math.max(164, (upward ? above : below) - 14) + 'px')
      surface.style.left = left + 'px'
      surface.style.top = upward ? 'auto' : rect.bottom + 6 + 'px'
      surface.style.bottom = upward ? innerHeight - rect.top + 6 + 'px' : 'auto'
      surface.dataset.up = String(upward)
    }
    const observer = new ResizeObserver(fit)
    observer.observe(box)
    const dialog = anchor.closest('dialog')
    if (dialog) {
      observer.observe(dialog)
      dialog.addEventListener('scroll', fit)
    }
    window.addEventListener('resize', fit)
    fit()
    const outside = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    return () => {
      observer.disconnect()
      dialog?.removeEventListener('scroll', fit)
      window.removeEventListener('resize', fit)
      document.removeEventListener('pointerdown', outside, true)
    }
  }, [showing, design, effortView])
  useLayoutEffect(() => {
    if (!showing || editing || approval) return
    menu.current
      ?.querySelector<HTMLElement>(effortView ? '[aria-pressed=true]' : 'input[type=search]')
      ?.focus({ preventScroll: true })
  }, [view, editing, approval])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        busy ||
        e.isComposing ||
        e.repeat ||
        !e.metaKey ||
        !wrapper.current?.offsetWidth ||
        editing ||
        approval ||
        (design
          ? !wrapper.current?.closest('dialog[open]')
          : document.querySelector('.veil,dialog[open],.preview')) ||
        ((e.target as Element).closest?.('input,textarea,select,[contenteditable=true]') &&
          !(e.target as Element).closest(design ? '.nd-composer' : '.cp-composer'))
      )
        return
      if (e.ctrlKey && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
        const target = favorites[Number(e.code.slice(-1)) - 1]
        if (!target) return
        select(target)
      } else if (e.ctrlKey && !e.shiftKey && e.code === 'KeyE' && capabilities.fast && ready) toggleFast()
      else if (!e.ctrlKey && e.shiftKey && e.code === 'Slash' && choices.length > 1 && ready) cycle()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  })
  const term = query.trim().toLowerCase()
  const tokens = searchTokens(term)
  const matches = (text: string) => !term || (!!tokens.length && matchesSearch(text, tokens))
  const clear = () => {
    search('')
    field.current?.focus()
  }
  const matchingFavorites = favorites.filter((f) =>
    matches([f.name, f.provider, f.model, description(f)].join(' ')),
  )
  const sources = connected
    .slice()
    .sort((a, b) => Number(b === chat.provider) - Number(a === chat.provider))
  const catalog = new Map(sources.map((provider) => [provider, modelsFor(provider, info)]))
  const all = [...catalog].flatMap(([provider, models]) => models.map((model) => ({ provider, model })))
  function addModel() {
    const item = supported ? chat : all[0]
    if (item)
      edit({
        id: '',
        name: '',
        provider: item.provider,
        model: item.model,
        options: supported ? chat.options : undefined,
      })
  }
  let results: Selection[] = []
  let correction = ''
  if (term && !savedList) {
    results = all.filter((item) => matches(searchable(item)))
    if (!results.length && !matchingFavorites.length) {
      const words = closestSearch(tokens, all.map(searchable))
      if (words.length) {
        results = all.filter((item) => matchesSearch(searchable(item), words))
        if (results.length) correction = words.join(' ')
      }
    }
    // Exact IDs and the active route take precedence for keyboard submission.
    const rank = ({ provider, model }: Selection) =>
      (model.toLowerCase() === term ? 0 : 4) +
      (provider === chat.provider ? 0 : isMetered(provider) ? 2 : 1)
    results.sort((a, b) => rank(a) - rank(b))
  }
  const rows: ModelRow[] = []
  const favoriteRow = (favorite: Favorite) => rows.push({ group: 'favorites', item: favorite, favorite })
  if (savedList) {
    matchingFavorites.forEach(favoriteRow)
  } else if (term) {
    // Exact IDs always point to the model. Named presets may have another
    // effort or speed and remain searchable independently of the model.
    const exact = results[0]?.model.toLowerCase() === term
    for (const f of matchingFavorites) {
      if (
        exact
          ? f.name.toLowerCase() === term
          : matches(f.name) || !results.some((r) => r.provider === f.provider && r.model === f.model)
      )
        favoriteRow(f)
    }
    for (const result of results) {
      const selected = result.provider === chat.provider && result.model === chat.model
      const item = selected ? chat : result
      if (rows.some((row) => matchesFavorite(row.item, item))) continue
      rows.push({ group: 'search', item, favorite: favorites.find((f) => matchesFavorite(f, item)) })
    }
  } else if (showing && !effortView) {
    if (supported && !active) rows.push({ group: 'current', item: chat })
    favorites.forEach(favoriteRow)
    const recent = connectedRecents(recentModels(), catalog, chat, favorites)
    const seen = new Set(rows.map(({ item }) => item.provider + '/' + item.model))
    function append(item: Selection, group: ModelRow['group']) {
      const key = item.provider + '/' + item.model
      if (seen.has(key)) return
      rows.push({ group, item })
      seen.add(key)
    }
    for (const item of recent.slice(0, 2)) append(item, 'recent')
    // Compare numeric versions within each provider only. Keep the provider's
    // order on ties and for custom IDs that have no known version format.
    const ranked = sources.flatMap((provider) =>
      all
        .filter((item) => item.provider === provider)
        .sort((a, b) => modelVersion(b.model) - modelVersion(a.model)),
    )
    const promoted = new Map<Provider, number>()
    for (const item of ranked) {
      if (
        (promoted.has(item.provider) && promoted.get(item.provider) !== modelVersion(item.model)) ||
        isMetered(item.provider) ||
        requiresModelChoice(item.provider, item.model) ||
        !modelVersion(item.model)
      )
        continue
      promoted.set(item.provider, modelVersion(item.model))
      append(item, 'suggested')
    }
    for (const item of ranked) append(item, 'catalog')
  }
  const searchLabel = savedList ? 'Search saved models' : 'Search all models'
  function keyboard(e: Key<HTMLDivElement>) {
    e.stopPropagation()
    if (design && e.key === 'Tab') {
      const fields = e.currentTarget.querySelectorAll<HTMLElement>(
        'button:enabled,input:enabled,select:enabled',
      )
      if (fields.length && e.target === fields[e.shiftKey ? 0 : fields.length - 1]) {
        e.preventDefault()
        fields[e.shiftKey ? fields.length - 1 : 0].focus()
      }
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      if (editing || approval) {
        edit(undefined)
        confirm(undefined)
      } else if (query) clear()
      else if (managed || effortView) open('models')
      else close()
      return
    }
    if (editing || approval) return
    if (field.current && e.metaKey && e.key === 'f') {
      e.preventDefault()
      field.current.focus()
      field.current.select()
      return
    }
    if (
      field.current &&
      e.target !== field.current &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.nativeEvent.isComposing
    ) {
      if (e.key.length === 1 && e.key !== ' ') {
        e.preventDefault()
        field.current.focus()
        search(query + e.key)
        return
      }
      if (e.key === 'Backspace' && query) {
        e.preventDefault()
        field.current.focus()
        search(query.slice(0, -1))
        return
      }
    }
    if (e.key === 'ArrowLeft' && effortView) {
      open('models')
      return
    }
    if (
      e.key === 'ArrowRight' &&
      adjustable &&
      !managed &&
      choices.length > 1 &&
      !(e.target as Element).matches('input')
    ) {
      open('effort')
      return
    }
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-choice]:enabled'))
    if (!buttons.length) return
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
    e.preventDefault()
    const offset = e.key === 'ArrowDown' ? 1 : -1
    buttons[
      i < 0 ? (offset === 1 ? 0 : buttons.length - 1) : (i + offset + buttons.length) % buttons.length
    ].focus()
  }
  const fast = capabilities.fast && (!design || effortView || choices.length <= 1) && (
    <label className="fp-fast" title={capabilities.hint}>
      Fast
      <input
        type="checkbox"
        aria-label="Fast mode"
        aria-keyshortcuts="Control+Meta+E"
        disabled={!ready}
        checked={!!chat.options?.fast}
        onChange={toggleFast}
      />
    </label>
  )
  return (
    <div className="menu fp-menu" ref={wrapper}>
      <div className="fp-trigger">
        <Btn
          title={coding ? 'Coding model' : design ? 'Design model' : 'Choose model'}
          disabled={busy}
          data-model={chat.model}
          data-provider={chat.provider}
          aria-description={description(chat)}
          aria-haspopup="dialog"
          aria-expanded={showing}
          onClick={() => open(showing ? undefined : 'models')}
        >
          {(coding || chat.model || supported) && <Mark name={chat.provider} />}
          <span className="fp-caption" title={chat.model || 'Choose a connected model'}>
            <span>{displayedModel || 'Choose model'}</span>
            {(!onChange || coding) && options && (
              <span className="fp-details">
                {model.effort && <em>{model.effort}</em>}
                {chat.options?.fast && <Zap className="fp-bolt" />}
              </span>
            )}
          </span>
          <Down />
        </Btn>
      </div>
      {showing && (
        <div
          ref={popup}
          popover={design ? 'manual' : undefined}
          className={design ? 'fp-popup fp-floating' : 'popover up fp-popup'}
          data-effort={effortView}
          role="dialog"
          aria-label={effortView ? 'Thinking effort' : 'Choose model'}
        >
          <div ref={menu} className="fp" onKeyDown={keyboard}>
            {editing ? (
              <FavoriteEditor
                item={editing}
                info={info}
                close={close}
                back={() => {
                  edit(undefined)
                }}
              />
            ) : approval ? (
              <div className="fp-confirm fp-model-confirm">
                <b>
                  <Mark name={approval.provider} />
                  <span>
                    Switch to {modelLabel(approval.model)}?
                    {approval.provider !== chat.provider && (
                      <small>{harnessLabel(approval.provider)}</small>
                    )}
                  </span>
                </b>
                {hasHistory && (
                  <p>
                    Your chat history stays here. Switching models may use more tokens to read it again.
                  </p>
                )}
                {chargeWarning(approval) && <p>{confirmationText(approval)}</p>}
                <footer>
                  <Btn autoFocus title="Cancel" onClick={() => confirm(undefined)}>
                    Cancel
                  </Btn>
                  <Btn
                    title={approvalLabel}
                    disabled={busy || !canChoose(approval, info)}
                    className="primary"
                    onClick={() => apply(approval, true, true)}
                  >
                    {approvalLabel}
                  </Btn>
                </footer>
              </div>
            ) : (
              <>
                <section className="fp-sheet" key={view}>
                  {effortView ? (
                    <>
                      <Btn className="fp-subhead" title="Back to models" onClick={() => open('models')}>
                        <ChevronLeft />
                        Thinking effort
                      </Btn>
                      <div className="fp-scroll fp-levels">
                        {choices.map((choice) => (
                          <Btn
                            key={choice.title}
                            title={choice.title}
                            disabled={!ready}
                            data-choice
                            aria-pressed={choice.selected}
                            onClick={() => {
                              chooseEffort(choice)
                              open('models')
                            }}
                          >
                            <EffortMark level={choice.title} />
                            <span>{choice.title === 'Default' ? 'Model default' : choice.title}</span>
                            {choice.selected && <Check />}
                          </Btn>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      {!managed && (
                        <div className="fp-switch" role="group" aria-label="Model list">
                          <div className="fp-tabs">
                            <Btn
                              title="Saved models"
                              aria-pressed={savedOnly}
                              onClick={() => {
                                setSavedOnly(true)
                                clear()
                              }}
                            >
                              Saved{favorites.length > 0 && <span>{favorites.length}</span>}
                            </Btn>
                            <Btn
                              title="All models"
                              aria-pressed={!savedOnly}
                              onClick={() => {
                                setSavedOnly(false)
                                clear()
                              }}
                            >
                              All models
                            </Btn>
                          </div>
                          <Btn title="Add model" disabled={!all.length || busy} onClick={addModel}>
                            <Plus />
                            Add model
                          </Btn>
                        </div>
                      )}
                      <div className="fp-searchbar">
                        <div className="fp-find">
                          <Search />
                          <input
                            aria-label={searchLabel}
                            placeholder={
                              !savedList && all.length
                                ? 'Search all ' + all.length + ' models'
                                : searchLabel
                            }
                            ref={field}
                            type="search"
                            autoComplete="off"
                            autoCorrect="off"
                            spellCheck={false}
                            maxLength={192}
                            value={query}
                            onChange={(e) => search(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault()
                                if (term)
                                  menu.current
                                    ?.querySelector<HTMLButtonElement>('[data-choice]:enabled')
                                    ?.click()
                              }
                            }}
                          />
                          {query && (
                            <Btn title="Clear search" onClick={clear}>
                              <X />
                            </Btn>
                          )}
                        </div>
                        {settings && (
                          <Btn title="Manage providers" onClick={showSettings}>
                            <Settings2 />
                          </Btn>
                        )}
                      </div>
                      <div className="fp-scroll" data-saved-list={savedList} key={String(savedList) + term}>
                        {correction && <p role="status">Showing matches for “{correction}”</p>}
                        {!connected.length &&
                          (settings ? (
                            <Btn title="Connect a provider" className="fp-connect" onClick={showSettings}>
                              Connect a provider
                            </Btn>
                          ) : (
                            <p role="status">No providers connected</p>
                          ))}
                        {rows.map(({ group, item, favorite }, i) => {
                          const { provider, model } = item
                          const { name, effort } = modelParts(item)
                          const preset = group === 'favorites' || (group === 'current' && !!favorite)
                          const selected =
                            supported &&
                            (group === 'current' ||
                              (matchesFavorite(item, chat) &&
                                (group === 'search' || favorite?.id === active?.id)))
                          const issue = favorite && favoriteIssue(favorite, info[provider])
                          const index = favorite ? favorites.indexOf(favorite) : -1
                          const shortcut = index >= 0 && index < 9 ? '⌃⌘' + (index + 1) : ''
                          const label = preset && favorite ? favorite.name : name
                          const detail = label !== name ? name : term ? harnessLabel(provider) : ''
                          const heading =
                            group === 'suggested' && rows[i - 1]?.group !== group
                              ? 'Suggested'
                              : group === 'catalog' &&
                                  (rows[i - 1]?.group !== group || rows[i - 1]?.item.provider !== provider)
                                ? harnessLabel(provider)
                                : !term && !savedList && group !== rows[i - 1]?.group
                                  ? group === 'favorites'
                                    ? 'Favorites'
                                    : group === 'recent'
                                      ? 'Recent'
                                      : ''
                                  : ''
                          return (
                            <Fragment key={group === 'favorites' ? favorite!.id : provider + '/' + model}>
                              {heading && <div className="fp-group-title">{heading}</div>}
                              <div
                                className="fp-row fp-catalog"
                                data-group={group}
                                data-match={!!detail}
                                data-id={favorite?.id}
                                data-current={selected}
                                data-moving={!!favorite && dragging === favorite.id}
                                data-target={!!favorite && over === favorite.id}
                                onDragOver={(e) => {
                                  if (!term && favorite && dragging) {
                                    e.preventDefault()
                                    e.dataTransfer.dropEffect = 'move'
                                    highlight(favorite.id)
                                  }
                                }}
                                onDrop={(e) => {
                                  if (term || !favorite || !dragging) return
                                  e.preventDefault()
                                  move(dragging, index)
                                  drag('')
                                  highlight('')
                                }}
                              >
                                {!term && favorite && favorites.length > 1 && (
                                  <Btn
                                    title={'Reorder favorite · ' + favorite.name}
                                    className="fp-grip"
                                    draggable={!term}
                                    aria-description="Drag or press up and down to reorder."
                                    onKeyDown={(e) => {
                                      if (!term && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
                                        e.preventDefault()
                                        e.stopPropagation()
                                        move(favorite.id, index + (e.key === 'ArrowUp' ? -1 : 1))
                                      }
                                    }}
                                    onDragStart={(e) => {
                                      e.dataTransfer.effectAllowed = 'move'
                                      e.dataTransfer.setData('application/x-sorolla-favorite', favorite.id)
                                      drag(favorite.id)
                                    }}
                                    onDragEnd={() => {
                                      drag('')
                                      highlight('')
                                    }}
                                  >
                                    <GripVertical />
                                  </Btn>
                                )}
                                <Btn
                                  title={
                                    preset && favorite
                                      ? (managed ? 'Edit favorite · ' : 'Use favorite · ') + favorite.name
                                      : model
                                  }
                                  data-model={model}
                                  data-provider={provider}
                                  aria-description={issue || description(item)}
                                  data-choice
                                  aria-keyshortcuts={shortcut ? 'Control+Meta+' + (index + 1) : undefined}
                                  aria-pressed={selected}
                                  disabled={busy || (!managed && !!issue)}
                                  onClick={() =>
                                    managed && favorite
                                      ? edit(favorite)
                                      : preset && favorite
                                        ? select(favorite)
                                        : apply(item)
                                  }
                                >
                                  <Mark name={provider} />
                                  <span title={description(item)}>
                                    {label}
                                    {detail && <small>{detail}</small>}
                                  </span>
                                  {issue ? (
                                    <em className="fp-warn" title={issue}>
                                      Unavailable
                                    </em>
                                  ) : (
                                    <>
                                      {isApi(provider) && !term && <em className="fp-warn">API</em>}
                                      {credits(item) && <em className="fp-warn">Credits</em>}
                                      {effort && <em>{effort}</em>}
                                      {item.options?.fast && <Zap className="fp-bolt" />}
                                    </>
                                  )}
                                  {managed ? (
                                    <Pencil className="fp-end" />
                                  ) : selected ? (
                                    <Check className="fp-end" />
                                  ) : shortcut ? (
                                    <kbd>{shortcut}</kbd>
                                  ) : null}
                                </Btn>
                                {!managed && (
                                  <Btn
                                    title={(favorite ? 'Unfavorite · ' : 'Favorite · ') + model}
                                    aria-description={description(item)}
                                    className="fp-star"
                                    data-saved={!!favorite}
                                    aria-pressed={!!favorite}
                                    disabled={busy}
                                    onClick={() => toggleStar(item, favorite)}
                                  >
                                    <Star fill={favorite ? 'currentColor' : 'none'} />
                                  </Btn>
                                )}
                              </div>
                            </Fragment>
                          )
                        })}
                        {!!connected.length && !rows.length && (
                          <p role="status">
                            {term
                              ? 'No matching models'
                              : savedList
                                ? 'Star a model or use Add model to save a preset.'
                                : 'Search for a connected model'}
                          </p>
                        )}
                      </div>
                    </>
                  )}
                  {!term && adjustable && !managed && (fast || (!effortView && choices.length > 1)) && (
                    <div className="fp-controls">
                      {!effortView && choices.length > 1 && (
                        <Btn
                          title={design ? 'Thinking effort' : 'Effort'}
                          disabled={!ready}
                          onClick={() => open('effort')}
                        >
                          <EffortMark level={model.effort} />
                          {design ? 'Thinking effort' : 'Effort'}
                          <em>{model.effort || 'Auto'}</em>
                          <ChevronRight />
                        </Btn>
                      )}
                      {fast}
                    </div>
                  )}
                </section>
                {!term && !managed && !effortView && coding?.connection}
                {(!term || managed) && !effortView && !!connected.length && (
                  <footer className="fp-bottom">
                    {(favorites.length > 0 || managed) && (
                      <Btn
                        title={managed ? 'Done' : 'Edit'}
                        onClick={() => open(managed ? 'models' : 'manage')}
                      >
                        {managed ? <Check /> : <SlidersHorizontal />}
                        {managed ? 'Done' : 'Edit saved'}
                      </Btn>
                    )}
                    {supported && !managed && canDefault(chat) && (
                      <Btn
                        title={preferredActive ? 'Clear default' : 'Set as default'}
                        disabled={!ready}
                        aria-pressed={preferredActive}
                        onClick={savePreferred}
                      >
                        {preferredActive ? (
                          <>
                            <Check />
                            Chat default
                          </>
                        ) : (
                          'Set as default'
                        )}
                      </Btn>
                    )}
                    {managed && (
                      <Btn title="Add model" disabled={!all.length || busy} onClick={addModel}>
                        <Plus />
                        Add model
                      </Btn>
                    )}
                  </footer>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function FavoriteEditor({
  item,
  info,
  back,
  close,
}: {
  item: Favorite
  info: Props['info']
  back: () => void
  close: () => void
}) {
  const { defaultFavorite } = usePreferences()
  const [name, setName] = useState(item.name)
  const [provider, setProvider] = useState(item.provider)
  const [model, setModel] = useState(item.model)
  const [options, setOptions] = useState<TurnOptions>(item.options ?? {})
  const [isDefault, mark] = useState(!!item.id && item.id === defaultFavorite)
  const [deleting, remove] = useState(false)
  const [error, warn] = useState('')
  const models = modelsFor(provider, info)
  const { efforts, fast, hint } = controls(provider, model)
  const clean = {
    effort: efforts.includes(options.effort || '') ? options.effort : undefined,
    fast: (fast && options.fast) || undefined,
  }
  function save() {
    try {
      if (!models.includes(model)) throw Error('Choose a connected model.')
      const result = saveFavorite({
        id: item.id || undefined,
        name: name.trim(),
        provider,
        model: model.trim(),
        options: clean,
      })
      if (isDefault && canDefault(result)) setDefaultFavorite(result.id)
      else if (result.id === defaultFavorite) setDefaultFavorite('')
      close()
    } catch (e) {
      warn(cleanError(e))
    }
  }
  return (
    <form
      className="fp-editor"
      onSubmit={(e) => {
        e.preventDefault()
        if (!deleting) save()
      }}
    >
      <header>
        <Btn title="Back to models" onClick={back}>
          <ChevronLeft />
        </Btn>
        <b>{item.id ? 'Edit saved model' : 'Add model'}</b>
        {item.id && (
          <Btn title="Remove favorite" onClick={() => remove(true)}>
            <Trash2 />
          </Btn>
        )}
      </header>
      {deleting ? (
        <div className="fp-confirm">
          <p>Remove “{item.name}” from favorites? Existing chats keep their settings.</p>
          <footer>
            <Btn autoFocus title="Cancel" onClick={() => remove(false)}>
              Cancel
            </Btn>
            <Btn
              title="Confirm removal"
              className="fp-delete"
              onClick={() => {
                removeFavorite(item.id)
                close()
              }}
            >
              Remove
            </Btn>
          </footer>
        </div>
      ) : (
        <>
          <div className="fp-fields">
            <label>
              Name{' '}
              <input
                autoFocus
                aria-label="Favorite name"
                required
                maxLength={48}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Provider{' '}
              <select
                aria-label="Favorite provider"
                value={models.length ? provider : ''}
                onChange={(e) => {
                  const next = e.target.value as Provider
                  setProvider(next)
                  setModel(effectiveModel(next, '', info[next]?.models))
                  setOptions({})
                  if (isMetered(next)) mark(false)
                }}
              >
                {!models.length && (
                  <option value="" disabled>
                    Choose a provider
                  </option>
                )}
                {connectedProviders(info).map((p) => (
                  <option key={p} value={p}>
                    {harnessLabel(p)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Model{' '}
              <select
                aria-label="Favorite model"
                required
                value={models.includes(model) ? model : ''}
                onChange={(e) => {
                  const next = e.target.value
                  setModel(next)
                  if (requiresModelChoice(provider, next)) mark(false)
                  const allowed = controls(provider, next)
                  setOptions({
                    effort: allowed.efforts.includes(options.effort || '') ? options.effort : undefined,
                    fast: allowed.fast && options.fast,
                  })
                }}
              >
                <option value="" disabled>
                  Choose a model
                </option>
                {models.map((id) => (
                  <option key={id} value={id}>
                    {modelLabel(id)}
                  </option>
                ))}
              </select>
            </label>
            {model && !!efforts.length && (
              <label>
                Effort{' '}
                <select
                  aria-label="Thinking effort"
                  value={clean.effort || ''}
                  onChange={(e) => setOptions({ ...options, effort: e.target.value })}
                >
                  <option value="">Default</option>
                  {efforts.map((level) => (
                    <option key={level} value={level}>
                      {effortName(level)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {fast && (
              <label>
                Fast mode
                <input
                  type="checkbox"
                  aria-label="Fast mode"
                  checked={!!clean.fast}
                  onChange={(e) => setOptions({ ...options, fast: e.target.checked })}
                />
              </label>
            )}
            {canDefault({ provider, model }) && (
              <label>
                Use for new chats
                <input
                  type="checkbox"
                  aria-label="Use for new chats"
                  checked={isDefault}
                  onChange={(e) => mark(e.target.checked)}
                />
              </label>
            )}
            {usesClaudeCredits(provider, model) ? (
              <p className="fp-warning">Fable may use paid credits. Select it separately in each chat.</p>
            ) : isMetered(provider) || externalGoogleModel(provider, model) ? (
              <p className="fp-warning">Choose {harnessLabel(provider)} separately for each chat.</p>
            ) : (
              ((fast && clean.fast) || provider === 'Gemini') && <p>{hint}</p>
            )}
          </div>
          {error && (
            <p className="fp-warning" role="alert">
              {error}
            </p>
          )}
          <footer>
            <Btn title="Cancel" onClick={back}>
              Cancel
            </Btn>
            <button
              type="submit"
              className="primary"
              disabled={!models.includes(model)}
              title="Save favorite"
            >
              Save model
            </button>
          </footer>
        </>
      )}
    </form>
  )
}
