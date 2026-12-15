import type { MarkdownExit } from 'markdown-exit/core'
import type { ElementNode, MarkdownItPlugin } from 'comark'
import type { State } from 'comark/render'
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

/**
 * `renderMarkdown()` handler that writes a `json-render` node back as a `json-render` fence.
 * Register it under the `json-render` key of the `components` option.
 *
 * @example
 * ```ts
 * import { renderMarkdown } from 'comark/render'
 * import { stringifyJsonRender } from '@comark/plugin-json-render'
 *
 * const markdown = await renderMarkdown(doc, { components: { 'json-render': stringifyJsonRender } })
 * ```
 */
export function stringifyJsonRender(node: ElementNode, state: State, parent?: ElementNode): string | Promise<string> {
  const spec = node[1][':spec']
  // The plugin always sets `:spec`; without it this is a `:json-render` component.
  if (typeof spec !== 'string') {
    return state.context.format === 'markdown/comark'
      ? state.handlers.mdc(node, state, parent)
      : state.handlers.html(node, state, parent)
  }

  let body = spec
  try {
    body = JSON.stringify(JSON.parse(spec), null, 2)
  } catch {
    // Keep a hand-built spec string as it is.
  }
  // A fence closes on a line that starts with as many backticks, so use one more than the longest run.
  let longest = 2
  for (const run of body.match(/^ {0,3}`+/gm) ?? []) longest = Math.max(longest, run.trimStart().length)
  const fence = '`'.repeat(longest + 1)
  return `${fence}json-render\n${body}\n${fence}${state.context.blockSeparator}`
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
