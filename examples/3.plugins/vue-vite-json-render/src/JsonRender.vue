<script setup lang="ts">
import { defineComponent, h, type Component, type PropType } from 'vue'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer, defineRegistry, useBoundProp } from '@json-render/vue'
import { useToast } from '@nuxt/ui/composables'
import UBadge from '@nuxt/ui/components/Badge.vue'
import UButton from '@nuxt/ui/components/Button.vue'
import UCard from '@nuxt/ui/components/Card.vue'
import UInput from '@nuxt/ui/components/Input.vue'
import { catalog } from './catalog'

// Comark parses the `:spec` prop of each `json-render` node into this object, and sets
// `loading` while a streaming parse ends inside the block.
defineProps<{ spec?: Spec & { state?: Record<string, unknown> }; loading?: boolean }>()

const toast = useToast()

const { registry } = defineRegistry(catalog, {
  components: {
    Card: ({ props, children }) =>
      h(
        UCard,
        { class: 'my-4' },
        {
          header: () => [
            h('h3', { class: 'font-semibold text-highlighted' }, props.title),
            props.description ? h('p', { class: 'text-sm text-muted' }, props.description) : null,
          ],
          default: () => children,
        }
      ),
    Stack: ({ props, children }) =>
      h('div', { class: ['flex gap-3', props.direction === 'row' ? 'flex-row items-center' : 'flex-col'] }, children),
    Text: ({ props }) => h('p', { class: 'text-default' }, props.content),
    Badge: ({ props }) => h(UBadge, { label: props.label, variant: 'subtle' }),
    Input: ({ props, bindings }) => {
      const [value, setValue] = useBoundProp<string>(props.value ?? undefined, bindings?.value)
      // Cast: Nuxt UI's generic Input signature does not fit `h()`.
      return h(UInput as Component, {
        modelValue: value ?? '',
        placeholder: props.placeholder ?? undefined,
        'onUpdate:modelValue': (next: string) => setValue(next),
      })
    },
    Button: ({ props, emit }) => h(UButton, { label: props.label, onClick: () => emit('press') }),
  },
})

// Action handlers for the specs' `on` bindings.
const handlers = {
  greet: (params: Record<string, unknown>) => toast.add({ title: `Hello, ${params.name || 'stranger'}!` }),
}

const Fallback = defineComponent({
  props: { element: { type: Object as PropType<{ type: string }>, required: true } },
  setup: (props) => () => h('p', { class: 'text-error text-sm' }, `Unknown json-render type: ${props.element.type}`),
})
</script>

<template>
  <JSONUIProvider
    :registry="registry"
    :handlers="handlers"
    :initial-state="spec?.state"
  >
    <Renderer
      :spec="spec ?? null"
      :registry="registry"
      :loading="loading"
      :fallback="Fallback"
    />
  </JSONUIProvider>
</template>
