import type { PropType } from 'vue'
import type { ThemeNames } from './index.ts'
import { defineComponent, h, ref, onMounted, watch, computed } from 'vue'
import { renderMermaidSVG, THEMES, type DiagramColors } from 'beautiful-mermaid'

/**
 * Vue component for `mermaid` nodes. Renders diagrams to inline SVG and follows
 * the `<html>` element's `dark` class.
 *
 * @example
 * ```vue
 * <script setup lang="ts">
 * import { Markdown } from '@comark/vue'
 * import mermaid from '@comark/plugin-beautiful-mermaid'
 * import { Mermaid } from '@comark/plugin-beautiful-mermaid/vue'
 * </script>
 *
 * <template>
 *   <Markdown :plugins="[mermaid()]" :components="{ mermaid: Mermaid }">{{ content }}</Markdown>
 * </template>
 * ```
 */
export const Mermaid = defineComponent({
  name: 'Mermaid',
  props: {
    content: {
      type: String,
      required: true,
    },
    class: {
      type: String,
      default: '',
    },
    height: {
      type: String,
      default: 'auto',
    },
    width: {
      type: String,
      default: '100%',
    },
    theme: {
      type: [String, Object] as PropType<ThemeNames | DiagramColors>,
      default: undefined,
    },
    themeDark: {
      type: [String, Object] as PropType<ThemeNames | DiagramColors>,
      default: undefined,
    },
  },
  setup(props) {
    const svgContent = ref<string>('')
    const error = ref<string | null>(null)
    const isDark = ref(false)

    const beautifulTheme = computed(() => {
      const isDarkMode = isDark.value
      const themeDarkProp = props.themeDark
      const themeProp = isDarkMode ? themeDarkProp : props.theme

      let theme
      if (typeof themeProp === 'string') {
        theme = THEMES[themeProp]
      } else if (typeof themeProp === 'object') {
        theme = themeProp
      }

      if (!theme) {
        theme = THEMES[isDarkMode ? 'tokyo-night' : 'tokyo-light']
      }

      return theme
    })

    const renderDiagram = () => {
      try {
        error.value = null
        const svg = renderMermaidSVG(props.content, beautifulTheme.value)
        svgContent.value = svg
      } catch (err) {
        error.value = err instanceof Error ? err.message : 'Failed to render diagram'
      }
    }

    onMounted(() => {
      const htmlEl = document.querySelector('html')

      if (htmlEl) {
        isDark.value = htmlEl.classList.contains('dark') || false

        const observer = new MutationObserver(() => {
          const newIsDark = htmlEl.classList.contains('dark')
          if (newIsDark !== isDark.value) {
            isDark.value = newIsDark
          }
        })

        observer.observe(htmlEl, {
          attributes: true,
          attributeFilter: ['class'],
        })
      }

      renderDiagram()
    })

    watch([beautifulTheme, () => props.content, isDark, () => props.theme, () => props.themeDark], () => {
      renderDiagram()
    })

    return () => {
      return h('div', {
        class: `mermaid ${props.class}`,
        style: {
          display: 'flex',
          justifyContent: 'center',
          width: props.width,
          height: props.height,
        },
        'data-error': error.value,
        innerHTML: svgContent.value,
      })
    }
  },
})
