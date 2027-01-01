import { Component, useEffect, useState, type ReactNode } from 'react'
import { history, save } from './store'
import { Btn } from './ui'

// An error while drawing one design must not leave a blank window. The library
// lives outside React, so it can still be saved and stepped back.
export class Recovery extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    void window.studio.support?.fault('view')
  }
  render() {
    if (!this.state.failed) return this.props.children
    return <Stopped retry={() => this.setState({ failed: false })} />
  }
}

function Stopped({ retry }: { retry: () => void }) {
  const [saved, report] = useState<boolean>()
  useEffect(() => {
    void save().then(report)
  }, [])
  return (
    <main className="recovery" role="alert">
      <h1>This view stopped working</h1>
      <p>
        {saved === undefined
          ? 'Saving your work…'
          : saved
            ? 'Your work is saved on this Mac.'
            : 'Your latest changes are not saved. Check free disk space before you reload.'}
      </p>
      <div>
        <Btn title="Try again" className="primary" onClick={retry}>
          Try again
        </Btn>
        <Btn
          title="Undo the last change"
          onClick={() => {
            history()
            retry()
          }}
        >
          Undo last change
        </Btn>
        <Btn title="Reload Sorolla" onClick={() => location.reload()}>
          Reload
        </Btn>
      </div>
    </main>
  )
}
