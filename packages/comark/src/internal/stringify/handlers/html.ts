import type { State } from 'comark/render'
import type { ElementNode, Node } from 'comark'
import { htmlAttributes } from '../html-attributes.ts'
import { isValidTagName } from '../../sanitize.ts'
import { indent, toNativeAttributes } from '../../../utils/index.ts'

const textBlocks = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'td', 'th'])
// Parents that cannot hold a block in markdown: a heading ends at a blank line
// and a table cell cannot carry padding whitespace.
const oneLineParentTags = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'th', 'td'])
const selfCloseTags = new Set(['br', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
export const inlineTags = new Set(['strong', 'em', 'del', 'code', 'a', 'br', 'span', 'img'])
const blockTags = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'ul',
  'ol',
  'blockquote',
  'hr',
  'table',
  'td',
  'th',
])

export async function html(node: ElementNode, state: State, parent?: ElementNode) {
  const [rawTag, attr, ...children] = node
  const tag = rawTag as unknown
  // Hard floor: a tag that is not a valid element name must never be emitted as
  // markup, whatever produced the node (renderers trust no tag strings). Only
  // its children are rendered, so injected markup cannot survive serialization.
  if (typeof tag !== 'string' || !isValidTagName(tag)) {
    let fallback = ''
    for (const child of children) {
      fallback += await state.one(child, state, parent, atLineStart(fallback))
    }
    return fallback
  }

  const { $ = {}, ...rawAttributes } = attr
  // A `rel` or `target` added by `external-links` isn't part of the source
  if (!state.context.html) {
    if ($.autoRel !== undefined && rawAttributes.rel === $.autoRel) delete rawAttributes.rel
    if ($.autoTarget !== undefined && rawAttributes.target === $.autoTarget) delete rawAttributes.target
  }

  // In text/html mode, `one()` resolved this element's `:prefix` bindings into
  // `state.renderData.props` when the element has its own attrs. When it doesn't,
  // `state.renderData.props` still holds the enclosing scope (so `{{ props.* }}`
  // in nested children keeps working); fall back to `rawAttributes` so parent
  // props don't leak onto native wrappers like `<p>` or `<ul>`.
  const rawHasAttrs = Object.keys(rawAttributes).length > 0
  const attributes = state.context.html ? (rawHasAttrs ? state.renderData.props : rawAttributes) : rawAttributes

  const hasOnlyTextChildren = children.every((child) => typeof child === 'string' || inlineTags.has(String(child?.[0])))
  const hasTextSibling = children.some((child) => typeof child === 'string')
  const isBlock = textBlocks.has(String(tag))
  const isInline = inlineTags.has(String(tag)) && $.block === 0

  let oneLiner = isBlock && hasOnlyTextChildren

  if (!oneLiner && inlineTags.has(String(tag)) && hasOnlyTextChildren) {
    oneLiner = true
  }
  if (tag === 'pre') {
    oneLiner = true
  }

  if (parent?.[0] === 'p' || inlineTags.has(String(parent?.[0])) || state.context.inline) {
    oneLiner = true
  }

  // A lone component in a heading or table cell has no block form to fall back on.
  if (!state.context.html && oneLineParentTags.has(String(parent?.[0]))) {
    oneLiner = true
  }

  // Next to text, a component is inline even without a `p` around it (tight list item, blockquote, unwrapped component).
  if (!state.context.html && $.html !== 1 && parent?.some((child, index) => index > 1 && typeof child === 'string')) {
    oneLiner = true
  }

  if ($.block === 0) {
    oneLiner = true
  }

  const isSelfClose = selfCloseTags.has(String(tag))

  const revert = state.applyContext({ inline: oneLiner })

  const isBlockChild = (child: Node) =>
    typeof child !== 'string' &&
    (blockTags.has(String(child?.[0])) || (!inlineTags.has(String(child?.[0])) && !hasTextSibling))

  // A component written as a tag needs blank lines around its markdown, or CommonMark keeps it in the HTML block.
  // Raw HTML gets them only around markdown blocks; a blank line in a literal body would end the HTML block.
  const markdownBody =
    !state.context.html &&
    !oneLiner &&
    ($.html !== 1 ||
      children.some((child) => typeof child !== 'string' && child[1]?.$?.html !== 1 && blockTags.has(String(child[0]))))

  const childrenContent: string[] = []
  for (let i = 0; i < children.length; i++) {
    // A hard break (`br`) also ends a line, so check the rendered text, not only the previous node type.
    const prev = childrenContent[i - 1]
    const atLineStart = markdownBody && (i === 0 || isBlockChild(children[i - 1]) || prev.endsWith('\n'))
    childrenContent.push(await state.one(children[i], state, node, atLineStart))
  }

  // A blank line inside a raw-HTML element would terminate it on reparse
  const childSeparator = state.context.html
    ? state.context.blockSeparator
    : markdownBody
      ? '\n\n'
      : oneLiner
        ? ''
        : '\n'

  let content = ''
  let isPrevBlock = true
  for (let i = 0; i < children.length; i++) {
    const childContent = childrenContent[i]
    const isBlock = isBlockChild(children[i])

    if (i > 0 && !isPrevBlock && isBlock) {
      content += childSeparator
    }
    // Block handlers end with their own separator, which `childSeparator` replaces.
    content += markdownBody && isBlock ? trimTrailingNewlines(childContent) : childContent
    isPrevBlock = isBlock

    if (isBlock && i < children.length - 1) {
      content += childSeparator
    }
  }

  if (revert) {
    state.applyContext(revert)
  }

  const nativeAttributes = toNativeAttributes(String(tag), node, attributes)
  const attrs =
    Object.keys(nativeAttributes).length > 0
      ? ` ${htmlAttributes(nativeAttributes, {
          verbatim: !state.context.html && $.html === 1,
          encodeNewlines: !state.context.html,
          keepBindings: !state.context.html,
        })}`
      : ''

  if (isSelfClose) {
    return `<${tag}${attrs}>` + (!parent && !isInline ? state.context.blockSeparator : '')
  }

  if (!oneLiner && content) {
    const padding = markdownBody ? '\n\n' : '\n'
    content = padding + paddNoneHtmlContent(content, state, String(tag)).trimEnd() + padding
  }

  // Components and slots need a separator between block HTML and the next block.
  const endsBlock = !parent || (!oneLiner && !state.context.html && parent[1].$?.html !== 1)

  return `<${tag}${attrs}>${content}</${tag}>` + (endsBlock && !isInline ? state.context.blockSeparator : '')
}

// Literal-content tags whose body must be rendered verbatim (no indentation
// re-flow). Matches the parser-side set so `<style>` / `<script>` etc. stay
// flush-left in the output, the way they were authored.
const LITERAL_CONTENT_TAGS = new Set(['code', 'kbd', 'pre', 'samp', 'script', 'style', 'textarea', 'var'])

function paddNoneHtmlContent(content: string, state: State, tag: string) {
  if (state.context.html) {
    if (LITERAL_CONTENT_TAGS.has(tag.toLowerCase())) return content
    return indent(content)
  }

  return (content.trim().startsWith('<') ? '' : '') + content + (content.trim().endsWith('>') ? '' : '')
}

// A loop, since `/\n+$/` backtracks quadratically on long runs of newlines.
function trimTrailingNewlines(content: string): string {
  let end = content.length
  while (end > 0 && content.charCodeAt(end - 1) === 10) end--
  return content.slice(0, end)
}

// The accumulated output ends at a line start when everything after the last newline
// is whitespace, so whitespace-only children never hide a following block marker.
function atLineStart(text: string): boolean {
  for (let i = text.length - 1; i >= 0; i--) {
    const code = text.charCodeAt(i)
    if (code === 10 /* \n */) return true
    if (code !== 32 && code !== 9 && code !== 13 && code !== 12) return false
  }
  return true
}
