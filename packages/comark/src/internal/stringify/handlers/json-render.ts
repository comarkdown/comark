import type { State } from 'comark/render'
import type { ElementNode } from 'comark'
import { pickFence } from '../fence.ts'
import { component } from './component.ts'

export function jsonRender(node: ElementNode, state: State, parent?: ElementNode): string | Promise<string> {
  const spec = node[1][':spec']

  // The json-render plugin always sets `:spec`; without it this is a `:json-render` component.
  if (typeof spec !== 'string') {
    return component(node, state, parent)
  }

  let body = spec
  try {
    body = JSON.stringify(JSON.parse(spec), null, 2)
  } catch {
    // Keep a hand-built spec string as it is.
  }
  const fence = pickFence(body)

  return `${fence}json-render\n${body}\n${fence}${state.context.blockSeparator}`
}
