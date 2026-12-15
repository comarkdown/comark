import type { MarkdownExit } from 'markdown-exit/core'
import type { MarkdownItPlugin } from 'comark'
import { defineComarkPlugin } from 'comark'
import { EVENT_NAMES } from './event-names.ts'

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

// Element keys and slot names are object keys inside the `:spec` prop, and `security()`
// checks each one like a prop name. Their values are objects and arrays, which it drops
// under these names: event handlers and markup sinks always, `href` / `src` / `srcset` /
// `xlinkhref` and the tag selectors `as` / `is` / `tag` when the value is not a string.
// Dropping one would leave the spec pointing at a missing element. Mirrors
// `normalizePropName()`, `isUnsafePropName()`, `validateValue()` and
// `isComponentSelectorViolation()` in comark's `src/internal/sanitize.ts`.
const UNSAFE_OBJECT_NAMES = new Set([
  'href',
  'xlinkhref',
  'src',
  'srcset',
  'as',
  'is',
  'tag',
  'srcdoc',
  'formaction',
  'textcontent',
  '__visvnode',
])

function isEventHandlerName(name: string): boolean {
  if (!name.startsWith('on')) return false
  const dot = name.indexOf('.')
  const event = dot === -1 ? name.slice(2) : name.slice(2, dot)
  return EVENT_NAMES.has(event) || /^(?:webkit|moz)/.test(event)
}

function isSafeName(name: string): boolean {
  const normalized = name
    .toLowerCase()
    .replace(/^(?:v-bind:|[:.^])+/, '')
    .replace(/^(?:@|v-on:)/, 'on')
    .replace(/[:_-]/g, '')
  return !isEventHandlerName(normalized) && !normalized.endsWith('html') && !UNSAFE_OBJECT_NAMES.has(normalized)
}

/** Whether `list` is an array of element keys. */
function isKeyList(list: unknown): list is string[] {
  if (!Array.isArray(list)) return false
  for (const key of list) if (typeof key !== 'string') return false
  return true
}

/** Whether `repeat` has the shape json-render reads: a state path string, or `{ $item }` with a string. */
function isRepeat(repeat: unknown): boolean {
  if (!isPlainObject(repeat)) return false
  const { statePath } = repeat
  return typeof statePath === 'string' || (isPlainObject(statePath) && typeof statePath.$item === 'string')
}

/**
 * Wraps the single-element shorthand in a full spec and gives every element a `props` object;
 * `undefined` when the value is neither form or json-render or `security()` would break it.
 */
function normalizeSpec(value: unknown): JsonRenderSpec | undefined {
  if (!isPlainObject(value)) return undefined
  if (!hasOwn.call(value, 'root')) {
    if (typeof value.type !== 'string') return undefined
    value = { root: 'root', elements: { root: value } }
  }
  const { root, elements } = value as Record<string, unknown>
  if (typeof root !== 'string' || !isPlainObject(elements) || !hasOwn.call(elements, root)) return undefined
  for (const [key, element] of Object.entries(elements)) {
    // json-render reads `element.props` and maps `children` and slot lists on every element it renders.
    if (!isSafeName(key) || !isPlainObject(element)) return undefined
    if (!isPlainObject(element.props)) element.props = {}
    if (element.children !== undefined && !isKeyList(element.children)) return undefined
    if (element.repeat !== undefined && !isRepeat(element.repeat)) return undefined
    if (element.slots !== undefined) {
      if (!isPlainObject(element.slots)) return undefined
      for (const name in element.slots) {
        if (!isSafeName(name) || !isKeyList(element.slots[name])) return undefined
      }
    }
  }
  // `security()` would silently drop the object holding such a key, so the spec keeps its code block.
  if (hasComponentOptionKey(value)) return undefined
  return value as JsonRenderSpec
}

/**
 * The longest array a `repeat` can iterate in the spec's own `state`. json-render renders
 * the repeated children once per item, and the spec sets that state, so the budget counts
 * them. State the app provides is outside the spec and cannot be checked here.
 */
function longestStateArray(state: unknown): number {
  let longest = 0
  const pending: unknown[] = [state]
  while (pending.length > 0) {
    const current = pending.pop()
    if (typeof current !== 'object' || current === null) continue
    if (Array.isArray(current) && current.length > longest) longest = current.length
    for (const key of Object.keys(current)) pending.push((current as Record<string, unknown>)[key])
  }
  return longest
}

/**
 * Each element's child keys from `children` and every slot, built once per element.
 * A spec can reference one element thousands of times, so rebuilding these per visit
 * would scan a large `slots` map thousands of times without spending node budget.
 */
function childKeyLists(elements: Record<string, Record<string, unknown>>): Map<string, string[]> {
  const lists = new Map<string, string[]>()
  for (const key of Object.keys(elements)) {
    const element = elements[key]
    const children: string[] = []
    if (element.children) for (const child of element.children as string[]) children.push(child)
    const slots = element.slots as Record<string, string[]> | undefined
    for (const name in slots) for (const child of slots[name]) children.push(child)
    lists.set(key, children)
  }
  return lists
}

/** Whether the tree under `key` is acyclic and within the depth and expansion budgets. */
function isBounded(
  elements: Record<string, Record<string, unknown>>,
  children: Map<string, string[]>,
  key: string,
  depth: number,
  weight: number,
  repeatItems: number,
  ancestors: Set<string>,
  budget: { nodes: number }
): boolean {
  budget.nodes += weight
  if (depth > MAX_DEPTH || budget.nodes > MAX_EXPANDED_NODES) return false
  // Own-property lookup: `elements` is untrusted JSON, so `__proto__` never resolves.
  if (!hasOwn.call(elements, key)) return true
  if (ancestors.has(key)) return false
  const childWeight = elements[key].repeat === undefined ? weight : weight * Math.max(1, repeatItems)

  ancestors.add(key)
  for (const child of children.get(key)!) {
    if (!isBounded(elements, children, child, depth + 1, childWeight, repeatItems, ancestors, budget)) return false
  }
  ancestors.delete(key)
  return true
}

/** Parses a `json-render` fence body; `undefined` when it is not a usable spec. */
export function parseJsonRenderSpec(source: string): JsonRenderSpec | undefined {
  try {
    const spec = normalizeSpec(JSON.parse(source))
    if (!spec) return undefined
    const repeatItems = longestStateArray(spec.state)
    const children = childKeyLists(spec.elements)
    if (!isBounded(spec.elements, children, spec.root, 0, 1, repeatItems, new Set(), { nodes: 0 })) return undefined
    return spec
  } catch {
    return undefined
  }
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
