import type { MarkdownExit } from 'markdown-exit/core'
import type { MarkdownItPlugin } from 'comark'
import { defineComarkPlugin } from 'comark'

// json-render's client `Renderer` follows `children` and `slots` with no cycle
// check or node budget, so a cyclic spec never finishes rendering and a ~1KB spec
// whose elements reference the same key several times mounts exponentially many
// components. Specs come from authors or models, so the plugin only hands over
// specs whose expanded tree stays within these bounds.
const MAX_EXPANDED_NODES = 10_000
const MAX_DEPTH = 100
const hasOwn = Object.prototype.hasOwnProperty

// `security()` drops any object in a `:` prop that has one of these keys (Vue
// component options), which would remove a spec's `elements` or an element's `props`.
// Mirrors `componentOptionKeys` in comark's `src/internal/sanitize.ts`.
const COMPONENT_OPTION_KEYS = new Set([
  'template',
  'render',
  'ssrrender',
  'setup',
  'extends',
  'mixins',
  '__v_isvnode',
  '__isteleport',
  '__issuspense',
  '__iskeepalive',
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether any object in `value`, at any depth, has a key `security()` would drop it for. */
function hasComponentOptionKey(value: unknown): boolean {
  // Iterative: a parsed spec can nest deeper than the call stack allows.
  const pending: unknown[] = [value]
  while (pending.length > 0) {
    const current = pending.pop()
    if (typeof current !== 'object' || current === null) continue
    for (const key of Object.keys(current)) {
      if (COMPONENT_OPTION_KEYS.has(key.toLowerCase())) return true
      pending.push((current as Record<string, unknown>)[key])
    }
  }
  return false
}

/** A json-render spec: a flat `elements` map entered at `root`. */
export interface JsonRenderSpec {
  root: string
  elements: Record<string, Record<string, unknown>>
  [key: string]: unknown
}

/**
 * Wraps the single-element shorthand in a full spec and gives every element a `props` object;
 * `undefined` when the value is neither form or `security()` would break it.
 */
function normalizeSpec(value: unknown): JsonRenderSpec | undefined {
  if (!isPlainObject(value)) return undefined
  if (!hasOwn.call(value, 'root')) {
    if (typeof value.type !== 'string') return undefined
    value = { root: 'root', elements: { root: value } }
  }
  const { root, elements } = value as Record<string, unknown>
  if (typeof root !== 'string' || !isPlainObject(elements) || !hasOwn.call(elements, root)) return undefined
  // json-render reads `element.props` on every element it renders, so each one must be an object.
  for (const element of Object.values(elements)) {
    if (!isPlainObject(element)) return undefined
    if (!isPlainObject(element.props)) element.props = {}
  }
  // `security()` would silently drop the object holding such a key, so the spec keeps its code block.
  if (hasComponentOptionKey(value)) return undefined
  return value as JsonRenderSpec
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

/** Parses a `json-render` fence body; `undefined` when it is not a usable spec. */
export function parseJsonRenderSpec(source: string): JsonRenderSpec | undefined {
  let spec: JsonRenderSpec | undefined
  try {
    spec = normalizeSpec(JSON.parse(source))
  } catch {
    return undefined
  }
  if (!spec || !isBounded(spec.elements, spec.root, 0, new Set(), { nodes: 0 })) return undefined
  return spec
}

function markdownItJsonRender(md: MarkdownExit) {
  md.core.ruler.after('block', 'json-render', (state) => {
    for (const token of state.tokens) {
      if (token.type !== 'fence' || token.info.trim() !== 'json-render') continue
      const spec = parseJsonRenderSpec(token.content)
      if (!spec) continue
      token.type = 'json-render'
      token.tag = 'json-render'
      token.attrs = [[':spec', JSON.stringify(spec)]]
    }
  })
}

/**
 * Plugin for rendering [JSON Render](https://json-render.dev/) specs with json-render's own renderer.
 *
 * Replaces each `json-render` fenced code block with one `json-render` node whose `:spec`
 * prop holds the spec as JSON. Renderers resolve the node to a `JsonRender` component that
 * the app registers in `components` and that renders json-render's `<Renderer>`.
 * Malformed, cyclic, or oversized specs keep their code block.
 *
 * @example
 * ```vue
 * <script setup>
 * import { Markdown } from '@comark/vue'
 * import jsonRender from '@comark/plugin-json-render'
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
export default defineComarkPlugin(() => ({
  name: 'json-render',
  markdownItPlugins: [markdownItJsonRender as unknown as MarkdownItPlugin],
}))
