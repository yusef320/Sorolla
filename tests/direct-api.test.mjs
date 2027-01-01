import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'

// No credentials, filesystem, provider SDK or network in the adapter's realm.
// Even if the adapter ignores a mock, the realm has no other HTTP transport.
const code = (
  await build({
    entryPoints: ['desktop/direct-api.ts'],
    platform: 'node',
    bundle: true,
    format: 'cjs',
    write: false,
  })
).outputFiles[0].text
const openai = 'OpenAI API'
const anthropic = 'Anthropic API'
const key = 'synthetic-key-PRIVATE'
const prompt = 'Create a two-page deck.'
const png = {
  mimeType: 'image/png',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
}
const model = { [openai]: 'gpt-6.2-sol', [anthropic]: 'claude-sonnet-5-6' }
function client(name, reply) {
  const module = { exports: {} },
    requests = [],
    progress = [],
    activity = []
  runInNewContext(code, {
    module,
    Buffer,
    TextDecoder,
    fetch: async (url, options) => {
      requests.push({ url, ...options })
      return reply(options)
    },
  })
  return {
    requests,
    progress,
    activity,
    ask: (args = {}) =>
      module.exports.askDirect(
        name,
        args.model ?? model[name],
        args.prompt ?? prompt,
        args.key ?? key,
        args.signal ?? new AbortController().signal,
        (value) => {
          progress.push(value)
          args.progress?.(value)
        },
        (e) => activity.push(e),
        args.images ?? [],
      ),
  }
}
function events(...items) {
  const text =
    ': heartbeat\r\n\r\n' +
    items.map((obj) => 'event: ' + obj.type + '\r\ndata: ' + JSON.stringify(obj) + '\r\n\r\n').join('') +
    'data: [DONE]\r\n\r\n'
  const bytes = new TextEncoder().encode(text)
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.subarray(i, i + 3))
        controller.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
  )
}
const result = '{"answer":"L’été à València","edits":[]}'
const complete = {
  object: 'response',
  model: 'gpt-6.2-sol',
  status: 'completed',
  usage: { input_tokens: 47, output_tokens: 13 },
  output: [
    { type: 'reasoning', summary: [{ text: 'PRIVATE' }] },
    {
      type: 'message',
      role: 'assistant',
      phase: 'commentary',
      content: [{ type: 'output_text', text: 'PRIVATE' }],
    },
    {
      type: 'message',
      role: 'assistant',
      phase: 'final_answer',
      content: [{ type: 'output_text', text: result }],
    },
  ],
}
const message = {
  type: 'message',
  stop_reason: 'end_turn',
  model: 'claude-sonnet-5-6',
  content: [
    { type: 'thinking', thinking: 'PRIVATE' },
    { type: 'text', text: result },
  ],
  usage: {
    input_tokens: 41,
    cache_read_input_tokens: 5,
    cache_creation_input_tokens: 1,
    output_tokens: 13,
  },
}
function checkTurn(c, name) {
  assert.equal(c.requests.length, 1)
  const { headers, body, credentials, redirect, method } = c.requests[0]
  assert.equal(credentials, 'omit')
  assert.equal(redirect, 'error')
  assert.equal(method, 'POST')
  assert.equal(headers['Content-Type'], 'application/json')
  assert.doesNotMatch(body, /PRIVATE|tools|service_tier|effort|fallback/)
  assert.deepEqual(JSON.parse(body).reasoning, name === openai ? { summary: 'auto' } : undefined)
  assert.equal(c.progress.at(-1), result)
  assert.doesNotMatch(JSON.stringify([c.activity, c.progress]), /PRIVATE/)
  assert.ok(c.activity.some((e) => e.kind === 'model' && e.label === model[name]))
  assert.ok(c.activity.some((e) => e.kind === 'usage' && e.inputTokens === 47 && e.outputTokens === 13))
  const payload = JSON.parse(body)
  assert.equal(payload.model, model[name])
  assert.equal(payload.stream, true)
  return payload
}
test('Responses streams only visible assistant text, uses the final event, and preserves explicit thumbnails', async () => {
  const c = client(openai, () =>
    events(
      { type: 'response.created', response: { model: model[openai] } },
      { type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning', text: 'PRIVATE' } },
      { type: 'response.reasoning_text.delta', delta: 'PRIVATE' },
      {
        type: 'response.reasoning_summary_text.delta',
        output_index: 0,
        summary_index: 0,
        delta: 'Checking ',
      },
      {
        type: 'response.reasoning_summary_text.delta',
        output_index: 0,
        summary_index: 0,
        delta: 'spacing',
      },
      { type: 'response.output_item.added', output_index: 1, item: complete.output[1] },
      { type: 'response.output_text.delta', output_index: 1, delta: 'PRIVATE' },
      { type: 'response.output_text.delta', output_index: 2, delta: result.slice(0, 8) },
      { type: 'response.output_text.delta', output_index: 2, delta: result.slice(8) },
      { type: 'response.completed', response: complete },
    ),
  )
  assert.equal(await c.ask({ images: [{ ...png, local: 'PRIVATE' }] }), result)
  const payload = checkTurn(c, openai)
  assert.equal(
    c.activity
      .filter((e) => e.kind === 'thought')
      .map((e) => e.label)
      .join(''),
    'Checking spacing',
  )
  assert.equal(c.progress[0], result.slice(0, 8))
  assert.ok(c.activity.some((a) => a.label === 'Thinking'))
  assert.equal(c.requests[0].url, 'https://api.openai.com/v1/responses')
  assert.equal(c.requests[0].headers.Authorization, 'Bearer ' + key)
  assert.equal(c.requests[0].headers['x-api-key'], undefined)
  assert.equal(payload.store, false)
  assert.deepEqual(payload.input, [
    {
      role: 'user',
      content: [
        { type: 'input_image', image_url: 'data:image/png;base64,' + png.data, detail: 'auto' },
        { type: 'input_text', text: prompt },
      ],
    },
  ])
})
test('Messages streams split UTF-8 safely, excludes thinking and adds cache usage to the final counts', async () => {
  const c = client(anthropic, () =>
    events(
      {
        type: 'message_start',
        message: { model: model[anthropic], usage: { ...message.usage, output_tokens: 1 } },
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'PRIVATE' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: result.slice(0, 5) } },
      { type: 'ping' },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: result.slice(5) } },
      { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 13 } },
      { type: 'message_stop' },
    ),
  )
  assert.equal(await c.ask({ images: [png] }), result)
  const payload = checkTurn(c, anthropic)
  assert.equal(c.progress[0], result.slice(0, 5))
  assert.ok(c.activity.some((a) => a.label === 'Thinking'))
  assert.equal(c.requests[0].url, 'https://api.anthropic.com/v1/messages')
  assert.equal(c.requests[0].headers.Authorization, undefined)
  assert.equal(c.requests[0].headers['x-api-key'], key)
  assert.equal(c.requests[0].headers['anthropic-version'], '2026-10-21')
  assert.deepEqual(payload.messages, [
    {
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: png.mimeType, data: png.data } },
        { type: 'text', text: prompt },
      ],
    },
  ])
})
test('complete JSON responses follow the same text and usage checks without a second HTTP call', async () => {
  for (const [name, body] of [
    [openai, complete],
    [anthropic, message],
  ]) {
    const c = client(name, () => Response.json(body))
    assert.equal(await c.ask(), result)
    checkTurn(c, name)
  }
})
test('missing credentials, CLI aliases, model confusion, oversized prompts and unsafe attachments never start a request', async () => {
  for (const name of [openai, anthropic]) {
    const c = client(name, () => {
      throw Error('unexpected network')
    })
    for (const args of [
      { key: '' },
      { key: 'bad\r\nheader: injected' },
      { model: '' },
      { model: 'opus' },
      { model: 'https://invalid.invalid' },
      { model: name === openai ? model[anthropic] : model[openai] },
      { prompt: '  ' },
      { prompt: 'A'.repeat(400001) },
      { images: [{ mimeType: 'image/jpeg', data: png.data }] },
      { images: [{ ...png, data: 'https://invalid.invalid/' }] },
      { images: [{ ...png, data: 'A'.repeat(2097153) }] },
      { images: Array(5).fill(png) },
    ])
      await assert.rejects(c.ask(args), /key|model ID|prompt|image|thumbnail/)
    assert.equal(c.requests.length, 0)
  }
})
test('status codes, transport failures and malformed event payloads never echo private data or retry', async () => {
  const raw = 'PRIVATE ' + key + ' Authorization: PRIVATE /Users/PRIVATE'
  for (const [name, response, match] of [
    [openai, () => Response.json({ error: { message: raw } }, { status: 401 }), /key/],
    [anthropic, () => Response.json({ error: { message: raw } }, { status: 403 }), /permissions/],
    [
      openai,
      () => Response.json({ error: { code: 'insufficient_quota', message: raw } }, { status: 429 }),
      /billing/,
    ],
    [anthropic, () => Response.json({ error: { message: raw } }, { status: 429 }), /quota/],
    [
      anthropic,
      () => events({ type: 'error', error: { type: 'overloaded_error', message: raw } }),
      /temporarily/,
    ],
    [
      openai,
      () => events({ type: 'response.failed', response: { error: { type: 'error', message: raw } } }),
      /access/,
    ],
    [openai, () => new Response('data: ' + raw + '\n\n'), /unreadable/],
    [
      anthropic,
      () => {
        throw Error(raw)
      },
      /network/,
    ],
    [anthropic, () => Response.json({ ...message, content: [{ type: 'text', text: raw }] }), /sensitive/],
  ]) {
    const c = client(name, response)
    await assert.rejects(c.ask(), (err) => {
      assert.match(err.message, match)
      assert.doesNotMatch(err.message, /PRIVATE|Authorization|Users/)
      return true
    })
    assert.equal(c.requests.length, 1)
    assert.doesNotMatch(JSON.stringify([c.activity, c.progress]), /PRIVATE/)
  }
})
test('rejects partial, incomplete, refused and tool-only turns instead of applying provisional edits', async () => {
  for (const [name, response] of [
    [
      openai,
      events(
        { type: 'response.output_text.delta', delta: result },
        { type: 'response.output_text.done', text: result },
      ),
    ],
    [openai, events({ type: 'response.incomplete' })],
    [openai, Response.json({ ...complete, status: 'incomplete' })],
    [
      openai,
      Response.json({
        ...complete,
        output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'PRIVATE' }] }],
      }),
    ],
    [
      anthropic,
      events(
        { type: 'content_block_delta', delta: { type: 'text_delta', text: result } },
        { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
      ),
    ],
    [anthropic, Response.json({ ...message, stop_reason: 'max_tokens' })],
    [anthropic, Response.json({ ...message, stop_reason: 'tool_use' })],
    [anthropic, Response.json({ ...message, stop_reason: 'refusal' })],
  ])
    await assert.rejects(client(name, () => response).ask(), /stopped before|declined/)
})
test('cancellation before a request or midway through a stalled stream returns safely and cancels the reader', async () => {
  const ctrl = new AbortController()
  let cancelled = false
  const c = client(
    openai,
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"Draft"}\n\n'),
            )
          },
          cancel() {
            cancelled = true
          },
        }),
      ),
  )
  const pending = c.ask({
    signal: ctrl.signal,
    progress: () => setImmediate(() => ctrl.abort(Error('PRIVATE'))),
  })
  await assert.rejects(pending, /Stopped/)
  assert.equal(cancelled, true)
  await assert.rejects(c.ask({ signal: ctrl.signal }), /Stopped/)
  assert.equal(c.requests.length, 1)
  assert.deepEqual(c.progress, ['Draft'])
})
