import { png as validPNG, attachment } from './image-generation'
import { imageModels, type ImageModel } from '../src/media-types'

export async function apiImage(
  model: Exclude<ImageModel, 'codex'>,
  key: string,
  prompt: string,
  reference: string | undefined,
  signal: AbortSignal,
) {
  if (!Object.hasOwn(imageModels, model)) throw Error('Choose a supported image model.')
  if (!key) throw Error('Add an OpenAI API key in Settings → Models → API keys.')
  signal.throwIfAborted()
  const headers = new Headers({ Authorization: 'Bearer ' + key })
  let body: BodyInit
  if (reference) {
    const { mimeType: mime, data: encoded } = attachment(reference)
    const form = new FormData()
    form.set('model', model)
    form.set('prompt', prompt)
    form.set(
      'image[]',
      new Blob([Buffer.from(encoded, 'base64')], { type: mime }),
      mime === 'image/png' ? 'image.png' : 'image.jpg',
    )
    body = form
  } else {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify({ model, prompt })
  }
  const response = await fetch(
    'https://api.openai.com/v1/images/' + (reference ? 'edits' : 'generations'),
    {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]),
    },
  )
  if (!response.ok) {
    await response.body?.cancel()
    if ([401, 403].includes(response.status)) throw Error('Check your OpenAI API key and model access.')
    if (response.status === 429) throw Error('Check your OpenAI API quota or try again later.')
    throw Error('OpenAI could not generate the image (' + response.status + ').')
  }
  const result = (await response.json()) as { data?: { b64_json?: string }[] }
  const png = result.data?.[0]?.b64_json
  if (typeof png !== 'string' || png.length > 33_999_978 || !validPNG(Buffer.from(png, 'base64')))
    throw Error('OpenAI returned an unsupported image.')
  return 'data:image/png;base64,' + png
}
