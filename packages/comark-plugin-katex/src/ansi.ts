import type { NodeHandler } from 'comark/render'
import { textContent } from 'comark/utils'

// SGR codes, matching the colors `@comark/ansi` gives inline and block syntax.
const RESET = '\x1B[0m'
const YELLOW = '\x1B[33m'
const MAGENTA = '\x1B[35m'

/**
 * ANSI node handler for math nodes. Inline math stays on the line as `$tex$`;
 * display math is written as a fenced `$$` block.
 *
 * @example
 * ```typescript
 * import math from '@comark/plugin-katex'
 * import { Math } from '@comark/plugin-katex/ansi'
 * import { createAnsiRenderer } from '@comark/ansi'
 *
 * const renderAnsi = createAnsiRenderer({ plugins: [math()], components: { Math } })
 * ```
 */
export const Math: NodeHandler = (node, state, parent) => {
  const content = textContent(node).trim()
  const { colors } = state.context

  // Inline math: parent has string siblings alongside this node
  const isInline = parent?.some((child, index) => index > 1 && typeof child === 'string')

  if (isInline) {
    return colors ? YELLOW + '$' + content + '$' + RESET : `$${content}$`
  }

  return `$$\n${colors ? MAGENTA + content + RESET : content}\n$$` + '\n\n'
}
