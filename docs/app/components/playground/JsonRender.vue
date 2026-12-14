<script setup lang="ts">
import { defineAsyncComponent, defineComponent, getCurrentInstance, h, type Component, type PropType } from 'vue'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer } from '@json-render/vue'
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
          // json-render also passes `emit`, `on`, `bindings`, and `loading`, which these components do not use.
          inheritAttrs: false,
          props: { element: { type: Object as PropType<{ props?: Record<string, any> }>, required: true } },
          setup:
            (props, { slots }) =>
            () => {
              const elementProps = props.element.props ?? {}
              if (type === 'Text') return String(elementProps.content ?? elementProps.text ?? '')
              return target ? h(target, elementProps, slots) : null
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
