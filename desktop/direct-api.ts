import { validModel, type ActivityEvent } from '../src/provider-options'

type Name = 'OpenAI API' | 'Anthropic API'
type Image = { mimeType: string; data: string }
type Json = Record<string, unknown>
const object = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
const count = (n: unknown) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined)

// These requests are independently metered. No CLI credentials, environment
// overrides, server-side tools, automatic retries or alternate providers.
function request(name: Name, model: string, prompt: string, key: string, images: Image[]) {
  if (name !== 'OpenAI API' && name !== 'Anthropic API') throw Error('Unknown API provider.')
  const openai = name === 'OpenAI API'
  if (!validModel(name, model)) throw Error('Choose a full ' + name + ' model ID.')
  if (typeof key !== 'string' || !/^[!-~]{1,512}$/.test(key))
    throw Error('Enter a valid ' + name + ' key in Settings.')
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 400000)
    throw Error('Provide a nonempty prompt with at most 400,000 characters.')
  if (!Array.isArray(images) || images.length > 4) throw Error('Attach up to four images per message.')
  const content: Json[] = Array.from(images, (image) => {
    const { mimeType, data } = image ?? {}
    const invalid = 'Use PNG or JPEG thumbnails up to 1.5 MiB each.'
    if (
      (mimeType !== 'image/png' && mimeType !== 'image/jpeg') ||
      typeof data !== 'string' ||
      data.length > 2097152
    )
      throw Error(invalid)
    const bytes = Buffer.from(data, 'base64')
    const valid =
      mimeType === 'image/png'
        ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
          bytes.subarray(12, 16).toString() === 'IHDR'
        : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' && bytes.subarray(-2).toString('hex') === 'ffd9'
    if (!valid || bytes.toString('base64') !== data) throw Error(invalid)
    return openai
      ? { type: 'input_image', image_url: 'data:' + mimeType + ';base64,' + data, detail: 'auto' }
      : { type: 'image', source: { type: 'base64', media_type: mimeType, data } }
  })
  content.push({ type: openai ? 'input_text' : 'text', text: prompt })
  const messages = [{ role: 'user', content }]
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  }
  if (openai) headers.Authorization = 'Bearer ' + key
  else {
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2026-10-21'
  }
  return {
    url: openai ? 'https://api.openai.com/v1/responses' : 'https://api.anthropic.com/v1/messages',
    headers,
    body: JSON.stringify(
      openai
        ? {
            model,
            stream: true,
            store: false,
            input: messages,
            max_output_tokens: 16384,
            ...(/^gpt-(?:5|6)(?:[.-]|$)/.test(model) && { reasoning: { summary: 'auto' } }),
          }
        : { model, stream: true, messages, max_tokens: 16384 },
    ),
  }
}

// Never forward HTTP bodies, headers, error messages, tool arguments, or
// abort reasons. Map only known status codes to user-facing recovery steps.
class DirectError extends Error {}
function failure(name: Name, status: number, reason?: unknown) {
  const err = object(reason)
  const code = object(err.details).error_code ?? err.code ?? err.type
  const prefix = name + (status >= 400 && status <= 599 ? ' (' + status + ')' : '')
  if (status === 401 || code === 'invalid_api_key' || code === 'authentication_error')
    return new DirectError(prefix + ' rejected the API key. Replace it in Settings.')
  if (status === 403 || status === 404 || code === 'model_not_found' || code === 'permission_error')
    return new DirectError(prefix + ' could not access this model. Check the model ID and key permissions.')
  if (
    status === 402 ||
    code === 'insufficient_quota' ||
    code === 'billing_error' ||
    code === 'spend_limit_exceeded'
  )
    return new DirectError(prefix + ' has no available quota. Check API billing and spending limits.')
  if (status === 429 || code === 'rate_limit_error' || code === 'rate_limit_exceeded')
    return new DirectError(prefix + ' reached a usage limit. Check your API quota or try again later.')
  if (status === 413 || code === 'context_length_exceeded' || code === 'request_too_large')
    return new DirectError(prefix + ' request is too large. Shorten the chat or reduce attachments.')
  if (status === 400 || status === 422 || code === 'invalid_request_error')
    return new DirectError(prefix + ' rejected the request. Check the model, design size and images.')
  if (status >= 500 || status === 408 || code === 'overloaded_error')
    return new DirectError(prefix + ' is temporarily unavailable. Try again later.')
  return new DirectError(prefix + ' could not complete the request. Check the model and API access.')
}
function decode(text: string): Json {
  try {
    return object(JSON.parse(text))
  } catch {
    throw new DirectError('The API returned an unreadable response. Try again.')
  }
}

// Handle arbitrary TCP chunk boundaries, including split UTF-8 characters and
// CRLF pairs. JSON replies and streamed replies use the same final checks.
export async function* records(response: Response, signal: AbortSignal) {
  const reader = response.body?.getReader()
  if (!reader) throw new DirectError('The API returned no data.')
  const cancel = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let stream = response.headers.get('content-type')?.includes('text/event-stream')
  let pending = '',
    received = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      received += value?.length ?? 0
      if (received > (response.ok ? 16 * 1024 * 1024 : 65536))
        throw new DirectError('The response was too large. Request fewer changes at once.')
      try {
        pending += decoder.decode(value, { stream: !done })
      } catch {
        throw new DirectError('The API returned an unreadable response. Try again.')
      }
      stream ||= /^\ufeff?(?:data:|event:|id:|retry:|:)/.test(pending)
      if (stream) {
        const chunks = pending.split(/\r?\n\r?\n/)
        pending = done ? '' : chunks.pop()!
        for (const chunk of chunks) {
          const raw = chunk
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5))
            .join('\n')
            .trim()
          if (!raw) continue
          if (raw === '[DONE]') return
          yield decode(raw)
        }
      }
      if (done) {
        if (pending.trim()) yield decode(pending)
        return
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
}

function openAIText(message: Json) {
  if (message.status !== 'completed' || !Array.isArray(message.output)) return ''
  const items = message.output
    .map(object)
    .filter(
      (item) =>
        item.type === 'message' && item.phase !== 'commentary' && (!item.role || item.role === 'assistant'),
    )
  if (items.some((item) => item.status && item.status !== 'completed')) return ''
  const blocks = items.flatMap((item) => (Array.isArray(item.content) ? item.content.map(object) : []))
  if (blocks.some((block) => block.type === 'refusal'))
    throw new DirectError('OpenAI API declined this request.')
  return blocks
    .map((block) => (block.type === 'output_text' && typeof block.text === 'string' ? block.text : ''))
    .join('')
}

export async function askDirect(
  name: Name,
  model: string,
  prompt: string,
  key: string,
  signal: AbortSignal,
  progress: (text: string) => void,
  activity: ((e: ActivityEvent) => void) | undefined,
  images: Image[],
): Promise<string> {
  const req = request(name, model, prompt, key, images)
  const incomplete = new DirectError(
    name + ' stopped before completing the response. Try a shorter request.',
  )
  let phase = '',
    partial = '',
    displayed = '',
    last = 0
  let final: string | undefined
  let usage: Json = {}
  let stop: unknown
  let resolved: string | undefined
  const commentary = new Set<unknown>()
  let summaryPart = ''
  let summaryTail = ''
  let keyTail = ''
  function checkSensitiveChunk(chunk: string) {
    if (key.length < 8 || !chunk) return
    const windowText = keyTail + chunk
    if (windowText.includes(key)) throw new DirectError('The API returned sensitive data. Check your key.')
    keyTail = windowText.slice(-key.length)
  }
  function status(label: string) {
    if (phase === label) return
    phase = label
    activity?.({ kind: 'status', label, id: 'phase', state: 'running' })
  }
  function show(text: string, done = false, delta?: string) {
    if (delta) checkSensitiveChunk(delta)
    else if (done && key.length >= 8 && text.includes(key))
      throw new DirectError('The API returned sensitive data. Check your key.')
    if (!text || displayed === text || (!done && Date.now() - last < 80)) return
    status('Writing response')
    displayed = text
    last = Date.now()
    progress(text)
  }
  function track(info: Json) {
    const actual = info.model
    if (
      typeof actual === 'string' &&
      /^(?:gpt-\d(?:\.\d)?(?:-(?:sol|astra|terra|luna|mini|nano|pro))?|claude-(?:haiku|opus|sonnet|fable)(?:-\d+){1,2})(?:-\d{4}-?\d\d-?\d\d)?$/.test(
        actual,
      ) &&
      actual.length <= 80 &&
      actual !== resolved
    ) {
      resolved = actual
      activity?.({ kind: 'model', label: actual, id: 'model-1', state: 'done' })
    }
    usage = { ...usage, ...object(info.usage) }
  }
  try {
    signal.throwIfAborted()
    status('Waiting for ' + name)
    const response = await fetch(req.url, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: req.headers,
      body: req.body,
      signal,
    })
    signal.throwIfAborted()
    if (!response.ok) {
      // Error bodies can echo request data. Inspect only a bounded JSON error code.
      let error: unknown
      try {
        for await (const data of records(response, signal)) {
          error = data.error
          break
        }
      } catch {}
      throw failure(name, response.status, error)
    }
    for await (const event of records(response, signal)) {
      signal.throwIfAborted()
      const type = event.type
      if (type === 'error' || event.error) throw failure(name, 0, event.error ?? event)
      if (name === 'OpenAI API') {
        const data = object(event.response)
        if (type === 'response.created') {
          track(data)
          status('Processing request')
        }
        if (type === 'response.failed' || data.error) throw failure(name, 0, data.error)
        if (type === 'response.incomplete' || type === 'response.cancelled') throw incomplete
        // Only public summary deltas. Raw reasoning and commentary never enter chat.
        if (type === 'response.reasoning_summary_text.delta' && typeof event.delta === 'string') {
          const part = String(event.output_index) + '/' + String(event.summary_index)
          const chunk = (summaryPart && part !== summaryPart ? '\n\n' : '') + event.delta
          summaryPart = part
          const text = summaryTail + chunk
          if (key.length >= 8 && text.includes(key))
            throw new DirectError('The API returned sensitive data. Check your key.')
          summaryTail = text.slice(-key.length)
          status('Thinking')
          activity?.({ kind: 'thought', label: chunk })
        }
        if (type === 'response.output_item.added') {
          const item = object(event.item)
          if (item.type === 'reasoning') status('Thinking')
          if (item.phase === 'commentary') commentary.add(event.output_index)
        }
        if (
          type === 'response.output_text.delta' &&
          !commentary.has(event.output_index) &&
          typeof event.delta === 'string'
        ) {
          partial += event.delta
          show(partial, false, event.delta)
        }
        if (type === 'response.completed' || (!type && Array.isArray(event.output))) {
          const result = type === 'response.completed' ? data : event
          track(result)
          final = openAIText(result)
          break
        }
      } else {
        if (type === 'message_start') {
          track(object(event.message))
          status('Processing request')
        }
        if (type === 'content_block_start') {
          const block = object(event.content_block)
          if (block.type === 'thinking' || block.type === 'redacted_thinking') status('Thinking')
          if (block.type === 'text' && typeof block.text === 'string') partial += block.text
        }
        if (type === 'content_block_delta') {
          const delta = object(event.delta)
          if (delta.type === 'text_delta' && typeof delta.text === 'string') {
            partial += delta.text
            show(partial, false, delta.text)
          }
        }
        if (type === 'message_delta') {
          track(event)
          stop = object(event.delta).stop_reason ?? stop
        }
        if (type === 'message_stop' || ((!type || type === 'message') && Array.isArray(event.content))) {
          if (Array.isArray(event.content)) {
            track(event)
            stop = event.stop_reason
            partial = event.content
              .map(object)
              .map((b) => (b.type === 'text' && typeof b.text === 'string' ? b.text : ''))
              .join('')
          }
          if (stop === 'refusal') throw new DirectError('Anthropic API declined this request.')
          if (stop !== 'end_turn') throw incomplete
          final = partial
          break
        }
      }
    }
    signal.throwIfAborted()
    if (!final?.trim()) throw incomplete
    show(final, true)
    signal.throwIfAborted()
    const input = count(usage.input_tokens)
    const inputTokens =
      input === undefined
        ? undefined
        : input +
          (count(usage.cache_read_input_tokens) ?? 0) +
          (count(usage.cache_creation_input_tokens) ?? 0)
    const outputTokens = count(usage.output_tokens)
    if (inputTokens !== undefined || outputTokens !== undefined)
      activity?.({
        kind: 'usage',
        id: 'usage',
        label: 'Token usage',
        inputTokens,
        outputTokens,
        state: 'done',
      })
    return final.trim()
  } catch (error) {
    if (signal.aborted)
      throw Error(
        signal.reason?.name === 'TimeoutError'
          ? 'The API request timed out. Try a shorter request.'
          : 'Stopped',
      )
    if (error instanceof DirectError) throw error
    throw Error('Could not reach ' + name + '. Check the network and try again.')
  }
}
