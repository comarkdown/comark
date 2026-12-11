import type { State } from 'comark/render'
import type { ElementNode, Node } from 'comark'
import { comarkAttributes } from '../attributes.ts'
import { isAutolinkSafe, linkDestination, linkTitle } from '../link.ts'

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
  // A non-empty string title goes in the link's own `"..."` slot, where backslash
  // escapes are decoded: in `{title="..."}` a title with both quote kinds kept the
  // backslashes. An empty or non-string title stays in the attribute block.
  const title = typeof rest.title === 'string' && rest.title !== '' ? rest.title : undefined
  if (title !== undefined) delete rest.title
  // A `rel` or `target` added by `external-links` isn't part of the source
  if (attrs.$?.autoRel !== undefined && rest.rel === attrs.$.autoRel) delete rest.rel
  if (attrs.$?.autoTarget !== undefined && rest.target === attrs.$.autoTarget) delete rest.target
  const attrsString = Object.keys(rest).length > 0 ? comarkAttributes(rest) : ''
  const content = await state.flow(node, state)

  if (content === href && title === undefined && !attrsString && isAutolinkSafe(href)) {
    return `<${href}>`
  }

  const destination = title !== undefined ? `${linkDestination(href)} "${linkTitle(title)}"` : linkDestination(href)
  return `[${content}](${destination})${attrsString}`
}
