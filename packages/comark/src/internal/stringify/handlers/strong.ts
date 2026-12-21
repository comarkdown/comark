import type { State } from 'comark/render'
import type { ElementNode } from 'comark'
import { comarkAttributes } from '../attributes.ts'

export async function strong(node: ElementNode, state: State) {
  const [_, attrs, ...children] = node

  let content = ''
  for (let i = 0; i < children.length; i++) {
    content += await state.one(children[i], state, node, false, i === children.length - 1, i === 0, children[i + 1])
  }
  // Unlike block handlers, keep `trim()`: a raw Unicode space right inside the
  // delimiter stops it from opening or closing (CommonMark flanking rules).
  content = content.trim()

  const attrsString = Object.keys(attrs).length > 0 ? comarkAttributes(attrs) : ''

  return `**${content}**${attrsString}`
}
