import { CircleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { cleanError } from './store'
import './inline-error.css'

export function InlineError({ message, children }: { message: string; children?: ReactNode }) {
  const text = cleanError(message)
  const long = text.length > 240 || text.split('\n').length > 4
  const split = text.search(/[.?!](?=\s)|\n/)
  const summary = long && split > 0 && split < 200 ? text.slice(0, split + 1) : ''
  return (
    <div className="inline-error" role="alert">
      <CircleAlert aria-hidden="true" />
      <div>
        {long ? (
          <>
            {summary || 'The request could not be completed.'}
            <details>
              <summary>Details</summary>
              {text.slice(summary.length).trim()}
            </details>
          </>
        ) : (
          text
        )}
        {children}
      </div>
    </div>
  )
}
