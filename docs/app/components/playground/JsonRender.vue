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
import UAlert from '@nuxt/ui/components/Alert.vue'

defineProps<{ spec?: Spec & { state?: Record<string, unknown> } }>()

// Shared playground links carry their Markdown, so a spec can come from anyone. json-render's
// Renderer follows `children` and `slots` without a cycle check or a size limit, and renders a
// `repeat` element's children once per state item, so a cyclic spec never finishes rendering and
// a small spec can mount a huge tree.
const MAX_ELEMENTS = 2000

/** The longest array in `state`: the most items a `repeat` over it can render. */
function longestArray(state: unknown): number {
  let longest = 0
  const pending: unknown[] = [state]
  while (pending.length > 0) {
    const value = pending.pop()
    if (typeof value !== 'object' || value === null) continue
    if (Array.isArray(value)) longest = Math.max(longest, value.length)
    for (const item of Object.values(value)) pending.push(item)
  }
  return longest
}

/**
 * Whether the tree from `spec.root` is acyclic and expands to at most `MAX_ELEMENTS` elements,
 * counting a repeated subtree once per item of the longest array in `state`.
 */
function isRenderable(spec: Spec, state: unknown): boolean {
  const elements = (spec as { elements?: unknown }).elements
  if (typeof elements !== 'object' || elements === null || Array.isArray(elements)) return false
  const map = elements as Record<string, { children?: unknown; slots?: unknown; repeat?: unknown }>
  const repeatItems = Math.max(1, longestArray(state))
  let count = 0
  const visit = (key: unknown, weight: number, ancestors: Set<string>): boolean => {
    count += weight
    if (count > MAX_ELEMENTS) return false
    if (typeof key !== 'string' || !Object.hasOwn(map, key)) return true
    if (ancestors.has(key)) return false
    const element = map[key]
    const childWeight = element?.repeat === undefined ? weight : weight * repeatItems
    const lists = [element?.children, ...Object.values((element?.slots as Record<string, unknown>) ?? {})]
    ancestors.add(key)
    for (const list of lists) {
      if (Array.isArray(list) && !list.every((child) => visit(child, childWeight, ancestors))) return false
    }
    ancestors.delete(key)
    return true
  }
  return visit(spec.root, 1, new Set())
}

/** Renders the spec, or a warning when it cannot render; re-checks whenever json-render state changes. */
const GuardedRenderer = defineComponent({
  props: {
    spec: { type: Object as PropType<Spec>, required: true },
    registry: { type: Object as PropType<Record<string, Component>>, required: true },
  },
  setup(guardProps) {
    const { state } = useStateStore()
    const renderable = computed(() => isRenderable(guardProps.spec, state.value))
    return () =>
      renderable.value
        ? h(Renderer, { spec: guardProps.spec, registry: guardProps.registry })
        : h(UAlert, {
            color: 'warning',
            variant: 'soft',
            icon: 'i-lucide-triangle-alert',
            title: 'This spec is invalid, references itself, or is too large to render.',
          })
  },
})

const appComponents = getCurrentInstance()?.appContext.components ?? {}

/** The component a spec `type` names: a global (prose) component or one from the playground manifest. */
function resolveTarget(type: string): Component | undefined {
  const name = pascalCase(type)
  const global = appComponents[`Prose${name}`] || appComponents[name]
  if (global) return global
  // The manifest can return a non-Promise for names such as `constructor`; only a loader is usable.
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
    <GuardedRenderer
      :spec="spec"
      :registry="registry"
    />
  </JSONUIProvider>
</template>
