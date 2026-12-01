<script lang="ts">
  import { Markdown } from '@comark/svelte'
  import { Math } from '@comark/plugin-katex/svelte'
  import { store, type StreamState } from '../shared/store'

  const components = { math: Math }

  let state: StreamState = $state(store.getState())

  $effect(() => store.subscribe((next) => (state = next)))
</script>

<Markdown
  value={state.streamed}
  streaming={state.streaming}
  plugins={state.plugins}
  effects={state.effects}
  components={components}
/>
