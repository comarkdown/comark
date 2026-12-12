import type { NodeHandler } from 'comark/render'
import type { Node } from 'comark'

/**
 * The list's start number (`3. foo` parses to `{ start: '3' }`), or 1 when it is
 * missing or not an integer. A bigint, so an HTML `<ol start>` past
 * `Number.MAX_SAFE_INTEGER` still counts up exactly.
 */
function listStart(value: unknown): bigint {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? BigInt(Math.trunc(value)) : 1n
  }
  if (typeof value === 'string') {
    const digits = /^\s*([+-]?\d+)/.exec(value)
    return digits ? BigInt(digits[1]) : 1n
  }
  return 1n
}

export const ol: NodeHandler = async (node, state) => {
  const children = node.slice(2) as Node[]
  const revert = state.applyContext({ list: true, order: listStart(node[1]?.start) })

  let result = ''
  for (const child of children) {
    result += await state.one(child, state, node)
  }
  result = result.trimEnd()

  if (revert.list) {
    result =
      '\n' +
      result
        .split('\n')
        .map((line) => '  ' + line)
        .join('\n')
  } else {
    result = result + '\n\n'
  }

  state.applyContext(revert)
  return result
}
