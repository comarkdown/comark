<script setup lang="ts">
import { defineAsyncComponent, defineComponent, getCurrentInstance, h, type Component, type PropType } from 'vue'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer, useBoundProp } from '@json-render/vue'
import { pascalCase } from 'scule'
import resolveManifestComponent from '~/utils/components-manifest'

defineProps<{ spec?: Spec & { state?: Record<string, unknown> } }>()

const appComponents = getCurrentInstance()?.appContext.components ?? {}

/** The component a spec `type` names: a global (prose) component or one from the playground manifest. */
function resolveTarget(type: string): Component | undefined {
  const name = pascalCase(type)
  const global = appComponents[`Prose${name}`] || appComponents[name]
  if (global) return global
  const loader = resolveManifestComponent(type)
  return loader ? defineAsyncComponent(() => loader as Promise<Component>) : undefined
}

// The playground accepts any type its Markdown components accept, so the registry
// builds one json-render entry per type on demand instead of listing a catalog.
const cache = new Map<string, Component>()
const registry = new Proxy({} as Record<string, Component>, {
  get(_, type) {
    if (typeof type !== 'string') return undefined
    if (!cache.has(type)) {
      const target = type === 'Text' ? undefined : resolveTarget(type)
      cache.set(
        type,
        defineComponent({
          // json-render also passes `on` and `loading`, which these components do not use.
          inheritAttrs: false,
          props: {
            element: { type: Object as PropType<{ props?: Record<string, any> }>, required: true },
            emit: { type: Function as PropType<(event: string) => void>, required: true },
            bindings: { type: Object as PropType<Record<string, string>>, default: undefined },
          },
          setup: (props, { slots }) => {
            // A `$bindState` on `modelValue` writes the component's updates back to json-render's state.
            const [, setModel] = useBoundProp<unknown>(undefined, props.bindings?.modelValue)
            return () => {
              const elementProps = props.element.props ?? {}
              if (type === 'Text') return String(elementProps.content ?? elementProps.text ?? '')
              if (!target) return null
              return h(
                target,
                {
                  ...elementProps,
                  onClick: () => props.emit('press'),
                  'onUpdate:modelValue': props.bindings?.modelValue ? setModel : undefined,
                },
                slots
              )
            }
          },
        })
      )
    }
    return cache.get(type)
  },
})
</script>

<template>
  <JSONUIProvider
    :registry="registry"
    :initial-state="spec?.state"
  >
    <Renderer
      :spec="spec ?? null"
      :registry="registry"
    />
  </JSONUIProvider>
</template>
