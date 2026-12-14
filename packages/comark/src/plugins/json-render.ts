import type { Spec } from '@json-render/core'
import type { ElementNodeAttributes, Node } from 'comark'
import { defineComarkPlugin } from 'comark'
import { textContent, visit } from 'comark/utils'
import { countProcessedPrefix, markProcessedTail } from '../internal/parse/utils.ts'
import { ownsComponentOptions } from '../internal/sanitize.ts'
import { parseYaml } from '../utils/yaml.ts'

// json-render's client `Renderer` follows `children` and `slots` with no cycle
// check or node budget, so a cyclic spec never finishes rendering and a ~1KB spec
// whose elements reference the same key several times mounts exponentially many
// components. Specs come from authors or models, so the plugin only hands over
// specs whose expanded tree stays within these bounds.
const MAX_EXPANDED_NODES = 10_000
const MAX_DEPTH = 100
const hasOwn = Object.prototype.hasOwnProperty

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Wraps the single-element shorthand in a full spec and gives every element a `props` object;
 * `undefined` when the value is neither form or `security()` would break it.
 */
function normalizeSpec(value: unknown): Spec | undefined {
  if (!isPlainObject(value)) return undefined
  if (!hasOwn.call(value, 'root')) {
    if (typeof value.type !== 'string') return undefined
    value = { root: 'root', elements: { root: value } }
  }
  const { root, elements } = value as Record<string, unknown>
  if (typeof root !== 'string' || !isPlainObject(elements) || !hasOwn.call(elements, root)) return undefined
  // `security()` drops any object in a `:` prop that has a Vue component-option key
  // (`template`, `setup`, ...), and json-render throws on an element without `props`
  // or a spec without `elements`, so such specs keep their code block.
  if (ownsComponentOptions(elements)) return undefined
  for (const element of Object.values(elements)) {
    if (!isPlainObject(element)) continue
    if (!isPlainObject(element.props)) element.props = {}
    if (ownsComponentOptions(element) || ownsComponentOptions(element.props)) return undefined
  }
  return value as unknown as Spec
}

/** Whether the tree under `key` is acyclic and within the depth and expansion budgets. */
function isBounded(
  elements: Record<string, unknown>,
  key: unknown,
  depth: number,
  ancestors: Set<string>,
  budget: { nodes: number }
): boolean {
  if (depth > MAX_DEPTH || ++budget.nodes > MAX_EXPANDED_NODES) return false
  // Own-property lookup: `elements` is untrusted JSON, so `__proto__` never resolves.
  if (typeof key !== 'string' || !hasOwn.call(elements, key)) return true
  if (ancestors.has(key)) return false
  const element = elements[key]
  if (!isPlainObject(element)) return true

  ancestors.add(key)
  const lists: unknown[] = [element.children]
  if (isPlainObject(element.slots)) lists.push(...Object.values(element.slots))
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const child of list) {
      if (!isBounded(elements, child, depth + 1, ancestors, budget)) return false
    }
  }
  ancestors.delete(key)
  return true
}

interface JsonRenderConfig {}

/**
 * Plugin for rendering [JSON Render](https://json-render.dev/) specs with json-render's own renderer.
 *
 * Replaces each `json-render` or `yaml-render` fenced code block with one `json-render` node
 * whose `:spec` prop holds the spec as JSON. Renderers resolve the node to a `JsonRender`
 * component that the app registers in `components` and that renders json-render's `<Renderer>`.
 * Malformed, cyclic, or oversized specs keep their code block.
 *
 * @example
 * ```vue
 * <script setup>
 * import { Markdown } from '@comark/vue'
 * import jsonRender from '@comark/vue/plugins/json-render'
 * import JsonRender from './JsonRender.vue'
 * </script>
 *
 * <template>
 *   <Suspense>
 *     <Markdown :plugins="[jsonRender()]" :components="{ JsonRender }">{{ content }}</Markdown>
 *   </Suspense>
 * </template>
 * ```
 */
export default defineComarkPlugin((_config: JsonRenderConfig = {}) => {
  const processedNodes = new WeakSet<Exclude<Node, string>>()

  return {
    name: 'json-render',
    post: async (state) => {
      const skip = countProcessedPrefix(state, processedNodes)
      visit(
        state.tree,
        (node) =>
          node[0] === 'pre' &&
          ((node[1] as ElementNodeAttributes).language === 'json-render' ||
            (node[1] as ElementNodeAttributes).language === 'yaml-render'),
        (preNode) => {
          const source = textContent(preNode)
          let spec: Spec | undefined
          try {
            spec = normalizeSpec(
              (preNode[1] as ElementNodeAttributes).language === 'json-render' ? JSON.parse(source) : parseYaml(source)
            )
          } catch {
            return
          }
          if (!spec || !isBounded(spec.elements, spec.root, 0, new Set(), { nodes: 0 })) return
          return ['json-render', { ':spec': JSON.stringify(spec) }]
        },
        { skip }
      )
      markProcessedTail(state.tree.nodes, skip, processedNodes)
    },
  }
})
