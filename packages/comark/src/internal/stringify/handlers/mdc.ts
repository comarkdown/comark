import type { State } from 'comark/render'
import type { ElementNode, Node } from 'comark'
import { isValidTagName } from '../../sanitize.ts'
import { fallbackChildren } from '../state.ts'
import { indent } from '../../../utils/index.ts'
import { comarkAttributes, comarkYamlAttributes } from '../attributes.ts'
import { inlineTags } from './html.ts'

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

/**
 * Whether a list item's child reads as inline content: text, an inline element, the task checkbox,
 * or a component without object props whose children are all inline content.
 */
function isInlineListItemContent(node: Node, state: State): boolean {
  if (typeof node === 'string') return true
  if (!Array.isArray(node)) return false
  const tag = String(node[0])
  if (tag === 'input' || inlineTags.has(tag)) return true
  if (tag in state.handlers) return false
  const props = Object.entries(node[1] ?? {}).filter(([key]) => key !== '$')
  if (props.some(([, value]) => typeof value === 'object')) return false
  return (node.slice(2) as Node[]).every((child) => isInlineListItemContent(child, state))
}

/**
 * Whether a tight list item holds only inline content, nested lists aside: a component there is
 * written in its inline form, as `- :badge[x]` parses.
 */
export function isInlineListItem(item: ElementNode, state: State): boolean {
  let items = inlineListItems.get(state.handlers)
  if (!items) {
    items = new WeakMap()
    inlineListItems.set(state.handlers, items)
  }
  let inline = items.get(item)
  if (inline === undefined) {
    const children = item.slice(2) as Node[]
    inline =
      children.some((child) => !isList(child)) &&
      children.every((child) => isList(child) || isInlineListItemContent(child, state))
    items.set(item, inline)
  }
  return inline
}

// Each component child asks about its item: remember the answer per handler set so a long item stays linear.
const inlineListItems = new WeakMap<object, WeakMap<ElementNode, boolean>>()

function isList(node: Node): boolean {
  return Array.isArray(node) && (node[0] === 'ul' || node[0] === 'ol')
}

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
  // HTML element, a heading, a table cell or an inline list item, or has an inline-rendering ancestor
  const hasTextSiblings = parent?.some((child, index) => index > 1 && typeof child === 'string') ?? false
  const insideInlineElement = parent !== undefined && INLINE_HTML_ELEMENTS.has(String(parent[0]))
  const insideInlineListItem = parent?.[0] === 'li' && isInlineListItem(parent, state)
  let inline = hasTextSiblings || insideInlineElement || insideInlineListItem || state.context.inline === true

  if (hasObjectAttributes) {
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
    content += await state.one(child, childState, node, lineStart, i === children.length - 1)
  }
  content = content.trimEnd()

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

  return inline ? result : indent(result, { level: parent && !afterList ? 1 : 0 })
}
