import type { NodeHandler } from 'comark/render'
import type { ElementNode, Node } from 'comark'
import { indent } from 'comark/utils'

// ol/ul manage their own indentation via listIndent context.
const blockElements = new Set(['pre', 'blockquote', 'table'])

export const li: NodeHandler = async (node, state) => {
  const children = node.slice(2) as Node[]
  const order = state.context.order

  // `order` is false inside a `ul`; a bigint (possibly 0n) inside an `ol`
  let prefix = typeof order === 'bigint' ? `${order}. ` : '• '

  const className = String((node[1].className as string[])?.join?.(' ') ?? node[1].class ?? '')
  if (className.includes('task-list-item')) {
    const input = children.shift() as ElementNode
    prefix += input[1].checked || input[1][':checked'] ? '[x] ' : '[ ] '
  }

  const prefixWidth = prefix.length
  let result = ''
  for (const child of children) {
    const rendered = await state.one(child, state, node)
    if (result && Array.isArray(child)) {
      if (blockElements.has(child[0] as string)) {
        const indented = indent(rendered, { width: prefixWidth })
        result = result.trimEnd() + '\n' + indented.trimEnd() + '\n'
        continue
      }

      if (child[0] === 'p') {
        const indented = indent(rendered, { width: prefixWidth })
        result = result.trimEnd() + '\n\n' + indented.trimEnd() + '\n'
        continue
      }
    }
    result += rendered
  }
  result = result.trim()

  if (typeof order === 'bigint') {
    state.applyContext({ order: order + 1n })
  }

  return `${prefix}${result}\n`
}
