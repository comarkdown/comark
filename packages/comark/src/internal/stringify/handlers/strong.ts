import type { State } from 'comark/render'
import type { ElementNode } from 'comark'
import { comarkAttributes } from '../attributes.ts'

export async function strong(node: ElementNode, state: State) {
  const [_, attrs, ...children] = node

  let content = ''
  for (let i = 0; i < children.length; i++) {
    content += await state.one(children[i], state, node, false, i === children.length - 1)
  }
  content = content.trim()

  const attrsString = Object.keys(attrs).length > 0 ? comarkAttributes(attrs) : ''

  return `**${content}**${attrsString}`
}
