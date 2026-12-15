<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  defineComponent,
  getCurrentInstance,
  h,
  type Component,
  type PropType,
} from 'vue'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer, useStateStore } from '@json-render/vue'
import { pascalCase } from 'scule'
import resolveManifestComponent from '~/utils/components-manifest'

const props = defineProps<{ spec?: Spec & { state?: Record<string, unknown> } }>()

// Shared playground links carry their Markdown, so a spec can come from anyone. json-render's
// Renderer follows `children` and `slots` without a cycle check or a size limit, so a cyclic
// spec never finishes rendering and a small spec that reuses elements mounts a huge tree.
const MAX_ELEMENTS = 2000

/** Whether the tree from `spec.root` is acyclic and expands to at most `MAX_ELEMENTS` elements. */
function isRenderable(spec: Spec): boolean {
  const elements = spec.elements as Record<string, { children?: unknown; slots?: unknown }>
  let count = 0
  const visit = (key: unknown, ancestors: Set<string>): boolean => {
    if (++count > MAX_ELEMENTS) return false
    if (typeof key !== 'string' || !Object.hasOwn(elements, key)) return true
    if (ancestors.has(key)) return false
    const element = elements[key]
    const lists = [element?.children, ...Object.values((element?.slots as Record<string, unknown>) ?? {})]
    ancestors.add(key)
    for (const list of lists) {
      if (Array.isArray(list) && !list.every((child) => visit(child, ancestors))) return false
    }
    ancestors.delete(key)
    return true
  }
  return visit(spec.root, new Set())
}

const renderable = computed(() => !props.spec || isRenderable(props.spec))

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
  <UAlert
    v-if="!renderable"
    color="warning"
    variant="soft"
    icon="i-lucide-triangle-alert"
    title="This spec references itself or is too large to render."
  />
  <JSONUIProvider
    v-else
    :registry="registry"
    :initial-state="spec?.state"
  >
    <Renderer
      :spec="spec ?? null"
      :registry="registry"
    />
  </JSONUIProvider>
</template>
