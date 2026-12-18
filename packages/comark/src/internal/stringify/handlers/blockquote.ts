import type { State } from 'comark/render'
import type { ElementNode, Node } from 'comark'
import { comarkAttributes, userBlockAttrs } from '../attributes.ts'
import { trimAscii } from '../trim.ts'

export async function blockquote(node: ElementNode, state: State) {
  const children = node.slice(2) as Node[]

  let childResult = await state.flow(node, state, undefined, { atLineStart: true })

  const userAttrs = userBlockAttrs('blockquote', node[1] as Record<string, unknown>)
  const attrs = comarkAttributes(userAttrs)
  const hasBlockChildren = children.some((c) => Array.isArray(c))

  // Multi-block content with attrs has no unambiguous inline form: round-trip
  // via `::blockquote{attrs}` so the attrs aren't visually attached to one
  // paragraph and parsers can recover the same AST.
  if (attrs && hasBlockChildren) {
    const content = trimAscii(childResult)
      .split('\n')
      .map((line) => (line ? `> ${line}` : '>'))
      .join('\n')
    return `::blockquote${attrs}\n${content}\n::` + state.context.blockSeparator
  }

  if (attrs) childResult = `${childResult.replace(/[ \t]+$/, '')} ${attrs}`

  const content = trimAscii(childResult)
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n')

  if (node[1].as) {
    return `> [!${String(node[1].as).toUpperCase()}]\n` + content + state.context.blockSeparator
  }

  return content + state.context.blockSeparator
}
