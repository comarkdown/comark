import type { State } from 'comark/render'
import type { ElementNode, Node } from 'comark'
import { isValidTagName } from '../../sanitize.ts'
import { fallbackChildren, sourceNode } from '../state.ts'
import { indent } from '../../../utils/index.ts'
import { comarkAttributes, comarkYamlAttributes } from '../attributes.ts'
import { trimEndAscii } from '../trim.ts'

// HTML elements that always create an inline context for their children
const INLINE_HTML_ELEMENTS = new Set([
  'p',
  'a',
  'strong',
  'em',
  'del',
  'span',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'th',
  'td',
])

/** A named slot (`#name`). A `template` without `name` is a `:template` component. */
function isSlot(node: Node): boolean {
  return Array.isArray(node) && node[0] === 'template' && typeof node[1]?.name === 'string'
}

export async function mdc(node: ElementNode, state: State, parent?: ElementNode): Promise<string> {
  const [rawTag, attr, ...children] = node
  const tag = rawTag as unknown
  // A tag that is not a valid component name would be interpolated into the
  // `:name` fence verbatim: render only its children instead.
  if (typeof tag !== 'string' || !isValidTagName(tag)) {
    return fallbackChildren(children, state, parent)
  }

  const { $: _, ...attributes } = attr

  const attributeEntries = Object.entries(attributes)
  const hasObjectAttributes = attributeEntries.some(([, value]) => typeof value === 'object')

  // Component is inline if it has text siblings in parent, is inside an inline
  // HTML element, a heading or a table cell, or has an inline-rendering ancestor
  const hasTextSiblings = parent?.some((child, index) => index > 1 && typeof child === 'string') ?? false
  const insideInlineElement = parent !== undefined && INLINE_HTML_ELEMENTS.has(String(parent[0]))
  let inline = hasTextSiblings || insideInlineElement || state.context.inline === true

  // Attributes of an inline context's content have to stay on its line
  if (hasObjectAttributes && state.context.inline !== true) {
    inline = false
  }

  // Block fences inside `:name[...]` content cannot be parsed back; keep children inline
  const revert = inline ? state.applyContext({ inline: true }) : undefined

  let content = ''
  const childState = { ...state, nodeDepthInTree: (state.nodeDepthInTree || 0) + 1 }
  for (let i = 0; i < children.length; i++) {
    const child = children[i] as Node
    // Auto-unwrapped default content is inline, so the `#slot` marker needs its own line.
    if (content && !content.endsWith('\n') && isSlot(child)) {
      content += state.context.blockSeparator
    }
    // Block bodies start on their own line, so `#` / `-` text there keeps its escape.
    const lineStart = !inline && (content === '' || content.endsWith('\n'))
    content += await state.one(child, childState, node, lineStart, i === children.length - 1, i === 0, children[i + 1])
  }
  content = trimEndAscii(content)

  if (revert) {
    state.applyContext(revert)
  }

  let attrs = attributeEntries.length > 0 ? comarkAttributes(attributes) : ''

  if (tag === 'span') {
    if (!attrs && parent?.[0] == 'a') {
      // Empty `{}` inside links disambiguates `[span]{}` from link syntax.
      attrs ||= '{}'
    }
    return `[${content}]${attrs}` + (inline ? '' : state.context.blockSeparator)
  }

  // A bracket right after a bare `:name` would be read as its content and attributes: `{}` ends it.
  if (inline && !content && !attrs) {
    // A `transformNode` hook that copies props hands over a copy: find the node the parent holds.
    const index = parent ? parent.indexOf(sourceNode(node)) : -1
    const next = index >= 0 ? parent?.[index + 1] : undefined
    if (Array.isArray(next) && (next[0] === 'a' || next[0] === 'span') && next[1]?.$?.html !== 1) attrs = '{}'
  }

  const fence = ':'.repeat((state.nodeDepthInTree || 0) + 2)

  let result = `:${tag}${content && `[${content}]`}${attrs}` + (!parent ? state.context.blockSeparator : '')

  if (!inline) {
    const maxInlineAttributes = state.context.maxInlineAttributes ?? 3
    const useYaml = hasObjectAttributes || maxInlineAttributes === 0 || attributeEntries.length > maxInlineAttributes
    if (useYaml) {
      const yamlAttrs = comarkYamlAttributes(attributes, state.context.blockAttributesStyle)
      result = `${fence}${tag}\n${yamlAttrs}${content ? `\n${content}` : ''}\n${fence}` + state.context.blockSeparator
    } else {
      result = `${fence}${tag}${attrs}${content ? `\n${content}` : ''}\n${fence}` + state.context.blockSeparator
    }
  }

  // Indented after a list, the component would continue the last list item
  const prev = parent?.[parent.indexOf(node) - 1]
  const afterList = Array.isArray(prev) && (prev[0] === 'ul' || prev[0] === 'ol')

  // `>` already nests the content, which the blockquote trims: indented, only the opening fence would move back
  const inBlockquote = parent?.[0] === 'blockquote' && parent[1].$?.html !== 1

  return inline ? result : indent(result, { level: parent && !afterList && !inBlockquote ? 1 : 0 })
}
