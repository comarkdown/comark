<!--
@component
Renders a KaTeX math expression from a Comark AST `math` node.

Receives a `content` prop with the LaTeX source and a `class` prop that
determines inline vs display mode (display when class does NOT contain "inline").

@example
```svelte
<script>
  import { Markdown } from '@comark/svelte'
  import math from '@comark/plugin-katex'
  import { Math } from '@comark/plugin-katex/svelte'
  import '@comark/plugin-katex/katex.css'
</script>

<Markdown value="$E = mc^2$" plugins={[math()]} components={{ math: Math }} />
```
-->
<script module lang="ts">
  import { loadKatex, typesetMath } from '../katex.js'
</script>

<script lang="ts">
  let {
    content,
    class: className = '',
  }: {
    content: string
    class?: string
  } = $props()

  let isInline = $derived(className.split(' ').includes('inline'))

  let loaded = $state(false)
  let html = $derived.by(() => {
    void loaded
    return typesetMath(content, !isInline)
  })

  $effect(() => {
    if (html === undefined) loadKatex().then(() => (loaded = true), () => {})
  })
</script>

<!-- eslint-disable svelte/no-at-html-tags -- KaTeX output is safe rendered HTML -->
{#if isInline}
  <span class="math inline">{#if html}{@html html}{:else}{content}{/if}</span>
{:else}
  <div class="math block">{#if html}{@html html}{:else}{content}{/if}</div>
{/if}
