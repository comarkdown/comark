import type { MarkdownExit } from 'markdown-exit/core'
import type { MarkdownItPlugin } from 'comark'
import { defineComarkPlugin } from 'comark'

/** A json-render spec: a flat `elements` map entered at `root`. */
export interface JsonRenderSpec {
  root: string
  elements: Record<string, Record<string, unknown>>
  [key: string]: unknown
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Parses a `json-render` fence body; `undefined` when it is not JSON or not a spec.
 * The single-element shorthand (`{ "type": ... }`) is wrapped in a full spec.
 * Validating the spec is left to json-render.
 */
export function parseJsonRenderSpec(source: string): JsonRenderSpec | undefined {
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    return undefined
  }
  if (!isPlainObject(value)) return undefined
  if (typeof value.root === 'string') return value as JsonRenderSpec
  if (typeof value.type !== 'string') return undefined
  // json-render reads `element.props` without a default.
  return { root: 'root', elements: { root: { props: {}, ...value } } }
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
 * Replaces each `json-render` fenced code block whose body is a JSON spec with one `json-render`
 * node whose `:spec` prop holds the spec as JSON. Renderers resolve the node to a `JsonRender`
 * component that the app registers in `components` and that renders json-render's `<Renderer>`.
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
