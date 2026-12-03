import type { Spec, UIElement } from '@json-render/core'
import type { ElementNodeAttributes, Node } from 'comark'
import { defineComarkPlugin } from 'comark'
import { textContent, visit } from 'comark/utils'
import { countProcessedPrefix, markProcessedTail } from '../internal/parse/utils.ts'
import { parseYaml } from '../utils/yaml.ts'

// Budgets for spec expansion. Specs are author-controlled and elements can
// reference the same key many times (a DAG), so recursive materialization
// must be bounded; otherwise a ~1KB fence inflates into billions of AST
// nodes and exhausts the heap before any renderer or sanitizer runs.
const MAX_EXPANDED_NODES = 10_000
const MAX_DEPTH = 100

function jsonRenderToAst(jrt: Spec | UIElement) {
  if (!(jrt as Spec).root) {
    jrt = {
      root: 'template',
      elements: { template: jrt as UIElement },
    }
  }

  const tree = jrt as Spec

  const root = tree.elements[tree.root]
  return jsonRenderElementToAst(root, tree.elements, 0, { nodes: 0 })
}

function jsonRenderElementToAst(
  element: UIElement,
  elements: Record<string, UIElement>,
  depth: number,
  budget: { nodes: number }
): Node {
  if (depth > MAX_DEPTH || ++budget.nodes > MAX_EXPANDED_NODES) {
    throw new Error('json-render spec exceeds the expansion budget')
  }
  if (element.type === 'Text') {
    return String(element.props.content)
  }

  const children = element.children?.map((childName) => elements[childName]).filter(Boolean) || []
  return [
    element.type,
    // A spec may omit `props`, but every element node carries an attributes object.
    element.props ?? {},
    ...children.map((child) => jsonRenderElementToAst(child, elements, depth + 1, budget)),
  ]
}

interface JsonRenderConfig {}

/**
 * Plugin for rendering [JSON Render](https://json-render.dev/) specs as UI components.
 *
 * Transforms `json-render` fenced code blocks into Comark AST nodes at parse time.
 * Supports both full specs (with `root` and `elements`) and single-element shorthand.
 *
 * @example
 * ```ts
 * import { parseMarkdown } from 'comark'
 * import jsonRender from 'comark/plugins/json-render'
 *
 * const result = await parseMarkdown(`
 * \`\`\`json-render
 * {
 *   "root": "card",
 *   "elements": {
 *     "card": {
 *       "type": "Card",
 *       "props": { "title": "Hello" },
 *       "children": ["text"]
 *     },
 *     "text": {
 *       "type": "Text",
 *       "props": { "content": "World" }
 *     }
 *   }
 * }
 * \`\`\`
 * `, {
 *   plugins: [jsonRender()]
 * })
 * ```
 *
 * @example
 * ```vue
 * <script setup>
 * import { Markdown } from '@comark/vue'
 * import jsonRender from '@comark/vue/plugins/json-render'
 * </script>
 *
 * <template>
 *   <Suspense>
 *     <Markdown :plugins="[jsonRender()]">{{ content }}</Markdown>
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
          const language = (preNode[1] as ElementNodeAttributes).language
          try {
            let spec: Spec | UIElement | undefined = undefined
            if (language === 'json-render') {
              spec = JSON.parse(textContent(preNode)) as unknown as Spec | UIElement
            } else if (language === 'yaml-render') {
              spec = parseYaml(textContent(preNode)) as unknown as Spec | UIElement
            }

            if (spec) {
              return jsonRenderToAst(spec)
            }
          } catch {
            // Ignore malformed or over-budget specs
          }
        },
        { skip }
      )
      markProcessedTail(state.tree.nodes, skip, processedNodes)
    },
  }
})
