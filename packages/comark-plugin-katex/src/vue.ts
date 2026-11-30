import { defineAsyncComponent, defineComponent, h, onMounted, onServerPrefetch, ref } from 'vue'
import { getKatex, loadKatex, typesetMath } from './katex.ts'

const Typeset = defineComponent({
  name: 'Math',
  props: {
    content: {
      type: String,
      required: true,
    },
    class: {
      type: String,
      default: '',
    },
    __node: {
      type: Object,
      default: () => ({}),
    },
  },
  setup(props) {
    // KaTeX failed to load earlier: retry, and typeset once it loads.
    const loaded = ref(getKatex() !== undefined)
    if (!loaded.value) {
      const retry = () =>
        loadKatex().then(
          () => (loaded.value = true),
          () => {}
        )
      onServerPrefetch(retry)
      onMounted(retry)
    }

    return () => {
      void loaded.value
      const isInline = props.class?.includes('inline')
      const tag = isInline ? 'span' : 'div'
      const className = isInline ? 'math inline' : 'math block'
      const html = typesetMath(props.content, !isInline)
      // Unfinished or invalid TeX, and TeX before KaTeX loads, stays readable as its source.
      return html ? h(tag, { class: className, innerHTML: html }) : h(tag, { class: className }, props.content)
    }
  },
})

/**
 * Vue component for `math` nodes. Typesets with KaTeX, which loads on first use.
 *
 * @example
 * ```vue
 * <script setup lang="ts">
 * import { Markdown } from '@comark/vue'
 * import math from '@comark/plugin-katex'
 * import { Math } from '@comark/plugin-katex/vue'
 * import '@comark/plugin-katex/katex.css'
 * </script>
 *
 * <template>
 *   <Markdown :plugins="[math()]" :components="{ math: Math }">{{ content }}</Markdown>
 * </template>
 * ```
 */
export const Math = defineAsyncComponent({
  loader: () =>
    loadKatex().then(
      () => Typeset,
      () => Typeset
    ),
  // A copy, since Vue doesn't render the same component again with the same props.
  loadingComponent: { ...Typeset },
  delay: 0,
  suspensible: false,
})
