import type { State } from 'comark/render'
import type { ElementNode } from 'comark'
import { textContent } from '../../../utils/index.ts'
import { comarkAttributes, userBlockAttrs } from '../attributes.ts'
import { pickFence } from '../fence.ts'

export function pre(node: ElementNode, state: State) {
  const [_, attributes, ...children] = node

  const codeClasses = (children[0]?.[1] as Record<string, string>)?.class

  const language =
    attributes.language ||
    codeClasses
      ?.split(' ')
      .find((cls) => cls.startsWith('language-'))
      ?.slice(9) ||
    ''

  // Escaping the closer of a literal `\[id]` would turn the path separator into a bracket escape.
  const name = String(attributes.filename || '')
  const filename = name ? ` [${name.replace(/\\\[[^[\]\\]*\]|\]/g, (match) => (match === ']' ? '\\\\]' : match))}]` : ''

  const highlights = attributes.highlights ? ' {' + formatHighlights(attributes.highlights as number[]) + '}' : ''

  const meta = attributes.meta ? ' ' + attributes.meta : ''

  // The parser drops only the newline before the closing fence, so trailing
  // blank lines and spaces are part of the code and must be written back.
  const code = String(node[1]?.code || textContent(node))
  const fence = pickFence(code)

  const fenceBlock = fence + language + filename + highlights + meta + '\n' + code + '\n' + fence
  // Extra user attrs that can't ride on the fence info string round-trip via
  // `::pre{attrs}\n```...```\n::`, mirroring ul/ol/table/blockquote.
  const attrs = comarkAttributes(userBlockAttrs('pre', attributes as Record<string, unknown>))
  if (attrs) {
    return `::pre${attrs}\n${fenceBlock}\n::` + state.context.blockSeparator
  }

  return fenceBlock + state.context.blockSeparator
}

function formatHighlights(highlights: number[]): string {
  if (highlights.length === 0) return ''

  const sorted = [...highlights].sort((a, b) => a - b)
  const ranges: string[] = []
  let start = sorted[0]
  let end = sorted[0]

  for (let i = 1; i <= sorted.length; i++) {
    if (i < sorted.length && sorted[i] === end + 1) {
      end = sorted[i]
    } else {
      if (start === end) {
        ranges.push(String(start))
      } else {
        ranges.push(start + '-' + end)
      }
      if (i < sorted.length) {
        start = sorted[i]
        end = sorted[i]
      }
    }
  }

  return ranges.join(',')
}
