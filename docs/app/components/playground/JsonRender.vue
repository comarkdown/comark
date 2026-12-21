<script setup lang="ts">
import { defineAsyncComponent, defineComponent, getCurrentInstance, h, type Component, type PropType } from 'vue'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer, useStateStore } from '@json-render/vue'
import { pascalCase } from 'scule'
import resolveManifestComponent from '~/utils/components-manifest'

// `loading` is set while a streaming parse ends inside the block.
defineProps<{ spec?: Spec & { state?: Record<string, unknown> }; loading?: boolean }>()

const appComponents = getCurrentInstance()?.appContext.components ?? {}

/** Whether `name` cannot resolve to an inherited `Object.prototype` member in the manifest's lookup. */
function isManifestName(name: string): boolean {
  return !(name in Object.prototype) && !(pascalCase(name) in Object.prototype)
}

/** The component a spec `type` names: a global (prose) component or one from the playground manifest. */
function resolveTarget(type: string): Component | undefined {
  const name = pascalCase(type)
  const global = appComponents[`Prose${name}`] || appComponents[name]
  if (global) return global
  // `resolveManifestComponent` reads its map without an own-property check, so inherited names such
  // as `constructor` or `__proto__` must not reach it; only a returned Promise is a loader.
  if (!isManifestName(type)) return undefined
  const loader = resolveManifestComponent(type) as unknown
  return loader instanceof Promise ? defineAsyncComponent(() => loader as Promise<Component>) : undefined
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
            // The path is read on each update: an edited spec can rebind a mounted component.
            const { set } = useStateStore()
            const setModel = (value: unknown) => {
              const path = props.bindings?.modelValue
              if (path) set(path, value)
            }
            return () => {
              const elementProps = props.element.props ?? {}
              if (type === 'Text') return String(elementProps.content ?? elementProps.text ?? '')
              if (!target) return null
              return h(
                target,
                {
                  ...elementProps,
                  // Specs name the event `press` (json-render's convention) or `click`; emit both.
                  onClick: () => {
                    props.emit('press')
                    props.emit('click')
                  },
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
    v-if="spec"
    :registry="registry"
    :initial-state="spec.state ?? {}"
  >
    <Renderer
      :spec="spec"
      :registry="registry"
      :loading="loading"
    />
  </JSONUIProvider>
</template>
