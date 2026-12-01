import { Suspense, useSyncExternalStore } from 'react'
import { MarkdownClient } from '@comark/react'
import { Math } from '@comark/plugin-katex/react'
import { store } from '../shared/store'

const components = { math: Math }

export default function ReactColumn() {
  const state = useSyncExternalStore(store.subscribe, store.getState)

  return (
    <Suspense fallback={<p className="muted">Parsing…</p>}>
      <MarkdownClient
        value={state.streamed}
        streaming={state.streaming}
        plugins={state.plugins}
        effects={state.effects}
        components={components}
      />
    </Suspense>
  )
}
