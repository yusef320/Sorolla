import { useState } from 'react'
import { DesignModelPicker } from './FavoritePicker'
import { useProviderInfo } from './HarnessMark'
import { routedModel } from './dispatch'
import type { TurnRoute } from './provider-options'
import { current } from './store'

// A comment starts on the chat's model. Another choice applies to that comment
// only, so the conversation around it keeps its own model.
export function useCommentRoute() {
  const { c } = current()
  const [chosen, choose] = useState<TurnRoute>()
  const route: TurnRoute = chosen ?? {
    provider: c.provider,
    model: routedModel(c),
    options: c.options ?? {},
  }
  return { ...route, chosen, choose }
}

export function CommentModel({
  route,
  disabled,
}: {
  route: ReturnType<typeof useCommentRoute>
  disabled?: boolean
}) {
  const { info } = useProviderInfo()
  return (
    <div className="comment-model" role="group" aria-label="Model for this comment">
      <DesignModelPicker
        provider={route.provider}
        model={route.model}
        options={route.options ?? {}}
        info={info}
        disabled={disabled}
        onChange={(provider, model, options) => route.choose({ provider, model, options: options ?? {} })}
      />
    </div>
  )
}
