import type { State } from 'comark/render'
import type { ElementNode, MarkdownDocument } from 'comark'
import { sourceNode } from '../state.ts'

export function hr(n: ElementNode, state: State, parent?: ElementNode) {
  if (parent?.[0] === 'p') {
    return ':hr'
  }

  return (ambiguousDashes(n, state, parent) ? '***' : '---') + state.context.blockSeparator
}

/**
 * Whether `---` would be read back as something other than a thematic break:
 * as the opener of frontmatter at the start of a document without frontmatter, or, after a `-`
 * bullet, as a thematic break that swallows the whole list item (`- ---`).
 */
function ambiguousDashes(node: ElementNode, state: State, parent?: ElementNode): boolean {
  if (!parent) {
    // `renderMarkdown()` writes its own frontmatter fence first when there is frontmatter.
    const tree = state.context.tree as MarkdownDocument | undefined
    return tree?.nodes[0] === sourceNode(node) && Object.keys(tree.frontmatter || {}).length === 0
  }
  return parent[0] === 'li' && typeof state.context.order !== 'number' && state.context.listMarker !== '*'
}
