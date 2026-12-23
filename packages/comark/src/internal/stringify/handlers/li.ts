import type { State } from 'comark/render'
import type { ElementNode, Node } from 'comark'
import { indent } from '../../../utils/index.ts'
import { comarkAttributes, userBlockAttrs } from '../attributes.ts'
import { inlineTags } from './html.ts'
import { trimAscii, trimEndAscii } from '../trim.ts'

// Block elements that need explicit indentation in list items.
// Note: ol/ul are handled by their own handlers, which indent by the `listIndent` this item sets.
const blockElements = new Set(['pre', 'blockquote', 'table'])

export async function li(node: ElementNode, state: State) {
  const children = node.slice(2) as Node[]

  const { order, listMarker } = state.context
  const ordered = typeof order === 'number'
  let prefix = ordered ? `${order}${listMarker || '.'} ` : `${listMarker || '-'} `

  const className =
    (node[1].className as string) && Array.isArray(node[1].className)
      ? node[1].className.join(' ')
      : String(node[1].className || node[1].class)

  // Continuation lines align with the item's content, which starts after the
  // list marker: the `[ ] ` checkbox is part of that content, not the marker.
  const prefixWidth = prefix.length

  if (className.includes('task-list-item')) {
    const input = takeCheckbox(children)
    if (input) {
      prefix += input[1].checked || input[1][':checked'] ? '[x] ' : '[ ] '
    }
  }

  // A tight item holding only inline content, nested lists aside, renders its components inline, as `- :badge[x]` parses.
  const inlineItem = isInlineListItem(children, state)

  // Direct text or formatting children, or inline content only, render sibling components and comments inline.
  const hasInlineContent =
    inlineItem ||
    children.some((child) => typeof child === 'string' || (Array.isArray(child) && inlineTags.has(child[0] as string)))

  // A nested list must be indented to this item's content, whose column
  // depends on the marker width (`1. ` vs `10. `).
  const revert = state.applyContext({ listIndent: prefixWidth })

  let result = ''
  let previous: Node | undefined

  for (let index = 0; index < children.length; index++) {
    const child = children[index]
    // A `<p>` before a block means a loose item, and the blank line keeps it loose on re-parse.
    const loose = Array.isArray(previous) && previous[0] === 'p'
    previous = child
    if (Array.isArray(child)) {
      const tag = child[0] as string

      // An HTML tag stays in the text, as in `a <hr> b`, or opens the item as it is.
      const html = child[1]?.$
      const inPlace = html?.html === 1 && (html.block === 0 || !result)
      const headingOrBreak = /^h[1-6r]$/.test(tag) && !inPlace

      if (blockElements.has(tag) || headingOrBreak) {
        // Opening the item, the block's first line follows the marker; the rest still need its indent.
        const indented = indent(await state.one(child, state, node), { width: prefixWidth, ignoreFirstLine: !result })
        // `---` and a multi-line heading would continue a paragraph on the line above.
        const separator = loose || tag === 'hr' || (headingOrBreak && indented.trim().includes('\n')) ? '\n\n' : '\n'
        result = result
          ? trimEndAscii(result) + separator + trimEndAscii(indented) + '\n'
          : trimEndAscii(indented) + '\n'
        continue
      }

      if (loose && (tag === 'ul' || tag === 'ol')) {
        // The list handler opens with its own line breaks, so trim them to keep a single blank line.
        let list = await state.one(child, state, node)
        let from = 0
        while (list.charCodeAt(from) === 10) from++
        list = list.slice(from)
        result = trimEndAscii(result) + '\n\n' + list
        continue
      }

      if (result && (tag === 'p' || (tag === null && !hasInlineContent))) {
        const indented = indent(await state.one(child, state, node), { width: prefixWidth })
        result = trimEndAscii(result) + '\n\n' + trimEndAscii(indented) + '\n'
        continue
      }

      // No parent -> mdc skips its own nesting indentation, so li owns it here.
      if (!hasInlineContent && !(tag in state.handlers)) {
        const indented = indent(await state.one(child, state), { width: prefixWidth, ignoreFirstLine: !result })
        // A tag cannot interrupt a paragraph in CommonMark, so `markdown/html` needs a blank line before it.
        const separator = state.context.format === 'markdown/comark' ? '\n' : '\n\n'
        result = result
          ? trimEndAscii(result) + separator + trimEndAscii(indented) + '\n'
          : trimEndAscii(indented) + '\n'
        continue
      }
    }
    const lineStart = result === '' || result.endsWith('\n')
    // Only the item's own content is inline: a nested list keeps its items' block content.
    const revertInline = inlineItem && !isList(child) ? state.applyContext({ inline: true }) : undefined
    result += await state.one(
      child,
      state,
      node,
      lineStart,
      index === children.length - 1,
      index === 0,
      children[index + 1]
    )
    if (revertInline) state.applyContext(revertInline)
  }
  result = trimAscii(result)

  state.applyContext(revert)

  const attrs = comarkAttributes(userBlockAttrs('li', node[1] as Record<string, unknown>))
  const suffix = attrs ? ` ${attrs}` : ''

  if (ordered) {
    state.applyContext({ order: order + 1 })
  }

  return `${prefix}${result}${suffix}\n`
}

/**
 * Whether the item's children, nested lists aside, are all inline content (and not only lists).
 * Nested lists must come last: content after one would continue its last item.
 */
function isInlineListItem(children: Node[], state: State): boolean {
  let afterList = false
  for (const child of children) {
    if (isList(child)) {
      afterList = true
    } else if (afterList || !isInlineListItemContent(child, state)) {
      return false
    }
  }
  return children.length > 0 && !isList(children[0]) && !hasAdjacentBareComponents(children, state)
}

/**
 * Whether a list item's child reads as inline content: text, an inline element, the task checkbox,
 * or a component without object props whose children are all inline content.
 */
function isInlineListItemContent(node: Node, state: State): boolean {
  if (typeof node === 'string') return true
  if (!Array.isArray(node)) return false
  const tag = node[0]
  // A comment (`null` tag) keeps its own line handling.
  if (typeof tag !== 'string') return false
  // A raw HTML block renders on several lines and must stay indented under the marker, whatever its tag.
  if (node[1]?.$?.block === 1) return false
  if (tag === 'input' || inlineTags.has(tag)) return true
  // A `template` without `name` is a `:template` component; a named one is a slot.
  if (Object.hasOwn(state.handlers, tag) && !(tag === 'template' && typeof node[1]?.name !== 'string')) return false
  const props = Object.entries(node[1] ?? {}).filter(([key]) => key !== '$')
  if (props.some(([, value]) => typeof value === 'object')) return false
  const children = node.slice(2) as Node[]
  return !hasAdjacentBareComponents(children, state) && children.every((child) => isInlineListItemContent(child, state))
}

/** A Comark component other than `span` (written `[...]`): inline it is written `:name`. */
function isComponent(node: Node, state: State): node is ElementNode {
  if (!Array.isArray(node) || typeof node[0] !== 'string') return false
  const tag = node[0]
  if (tag === 'input' || inlineTags.has(tag) || node[1]?.$?.html === 1) return false
  return !Object.hasOwn(state.handlers, tag) || (tag === 'template' && typeof node[1]?.name !== 'string')
}

/** A component written inline as a bare `:name`: its content and attributes serialize to nothing. */
function isBareComponent(node: Node, state: State): node is ElementNode {
  return (
    isComponent(node, state) &&
    (node.slice(2) as Node[]).every((child) => typeof child === 'string' && trimAscii(child) === '') &&
    comarkAttributes(node[1] ?? {}) === ''
  )
}

/**
 * Whether a bare `:name` component is followed by another component: inline, `:foo:bar` would read
 * `:bar` as text, since a name character is no component boundary.
 */
function hasAdjacentBareComponents(children: Node[], state: State): boolean {
  for (let i = 0; i < children.length - 1; i++) {
    if (isBareComponent(children[i], state) && isComponent(children[i + 1], state)) return true
  }
  return false
}

function isList(node: Node): boolean {
  return Array.isArray(node) && (node[0] === 'ul' || node[0] === 'ol')
}

function isCheckbox(node: Node | undefined): node is ElementNode {
  return Array.isArray(node) && node[0] === 'input'
}

/**
 * Remove the task checkbox from `children` and return it. In a tight list the
 * checkbox is the item's first child; in a loose list it opens the item's
 * first paragraph, which is replaced by a copy without it so the node passed
 * in is left untouched.
 */
function takeCheckbox(children: Node[]): ElementNode | undefined {
  const first = children[0]
  if (isCheckbox(first)) {
    children.shift()
    return first
  }
  if (Array.isArray(first) && first[0] === 'p') {
    const [tag, attrs, checkbox, ...rest] = first as ElementNode
    if (isCheckbox(checkbox)) {
      children[0] = [tag, attrs, ...rest]
      return checkbox
    }
  }
  return undefined
}
