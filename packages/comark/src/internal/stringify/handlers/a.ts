import type { State } from 'comark/render'
import type { ElementNode, Node } from 'comark'
import { comarkAttributes } from '../attributes.ts'
import { isAutolinkSafe, linkDestination } from '../link.ts'

// TODO: support title & attributes
export async function a(node: ElementNode, state: State, parent?: ElementNode) {
  const [_, attrs] = node

  // Links added by `heading-links` aren't part of the source
  if (attrs.$?.permalink === 'separate') return ''
  if (attrs.$?.permalink === 'wrap') {
    // Transparent: the parent's next sibling follows the last child, so no child is `last`.
    let content = ''
    for (let i = 2; i < node.length; i++) content += await state.one(node[i] as Node, state, parent || node)
    return content
  }

  const { href, ...rest } = attrs
  // A `rel` or `target` added by `external-links` isn't part of the source
  if (attrs.$?.autoRel !== undefined && rest.rel === attrs.$.autoRel) delete rest.rel
  if (attrs.$?.autoTarget !== undefined && rest.target === attrs.$.autoTarget) delete rest.target
  const attrsString = Object.keys(rest).length > 0 ? comarkAttributes(rest) : ''
  const content = await state.flow(node, state)

  if (content === href && !attrsString && isAutolinkSafe(href)) {
    return `<${href}>`
  }

  return `[${content}](${linkDestination(href)})${attrsString}`
}
