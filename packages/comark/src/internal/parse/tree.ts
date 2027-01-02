import { Token } from 'markdown-exit/core'
import type { CommentNode, ElementNode, ElementNodeAttributes, HeadingIdsOption, Node } from 'comark'
import { extractAttributes, mergeAdjacentTextNodes, parseCodeblockInfo, processAttributes } from './tree-utils.ts'
import { createHeadingIdTracker, nextHeadingId, reserveHeadingId, type HeadingIdTracker } from '../heading-id.ts'
import { parseHtmlInline } from './utils.ts'
import { textContent } from 'comark/utils'

const inlineTags = new Set(['strong', 'em', 'del', 'code', 'a', 'span', 'sub', 'sup', 'kbd'])
// `::tag` components that should fold into a single same-tagged child.
const WRAPPER_TAGS = new Set(['ul', 'ol', 'table', 'blockquote', 'pre'])
// Block-level HTML tags (and `br`, which is already a line break): a softbreak
// right after one is whitespace between markup, not text content.
const htmlBlockTags = new Set([
  'address',
  'article',
  'aside',
  'base',
  'basefont',
  'blockquote',
  'body',
  'br',
  'caption',
  'center',
  'col',
  'colgroup',
  'dd',
  'details',
  'dialog',
  'dir',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'frame',
  'frameset',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'header',
  'hr',
  'html',
  'iframe',
  'legend',
  'li',
  'link',
  'main',
  'menu',
  'menuitem',
  'nav',
  'noframes',
  'ol',
  'optgroup',
  'option',
  'p',
  'param',
  'pre',
  'script',
  'search',
  'section',
  'style',
  'summary',
  'table',
  'tbody',
  'td',
  'textarea',
  'tfoot',
  'th',
  'thead',
  'title',
  'tr',
  'track',
  'ul',
])

function precedingHtmlSuppressesSoftbreak(tokens: Token[], start: number): boolean {
  const previous = tokens[start - 1]
  if (previous.type !== 'html_inline') return false
  const parsed = parseHtmlInline(previous.content || '')
  const tag = parsed.kind === 'close' || parsed.kind === 'open' ? parsed.tag.toLowerCase() : ''
  if (parsed.kind === 'close') return htmlBlockTags.has(tag)
  return parsed.kind === 'open' && parsed.selfClosing && htmlBlockTags.has(tag)
}

/** Text that can open or underline a block, table row or component at the start of a line. */
const blockMarker = /^(?:[-#+*_>=`~|:]|\d{1,9}[.)](?:\s|$))/

/**
 * Whether a softbreak inside an open HTML tag separates words. A line break
 * beside the element's own tags, a comment, a void or a block-level tag only
 * lays out the markup.
 */
function separatesHtmlContent(tokens: Token[], start: number): boolean {
  const next = tokens[start + 1]
  return next !== undefined && isInlineContentEdge(tokens[start - 1], 'close') && isInlineContentEdge(next, 'open')
}

/** Text, Markdown, or the `kind` tag of an inline HTML element. */
function isInlineContentEdge(token: Token, kind: 'open' | 'close'): boolean {
  if (token.type !== 'html_inline') return true
  const parsed = parseHtmlInline(token.content || '')
  if (parsed.kind !== kind || (parsed.kind === 'open' && parsed.selfClosing)) return false
  return !htmlBlockTags.has(parsed.tag.toLowerCase())
}

type ProcessorResult = {
  nextIndex: number
  node?: Node
  /**
   * When true, `node` is a completed HTML sibling of whatever is still open on
   * `htmlStack` (e.g. `</div><div>` left free `div` + a new open frame). Emit it
   * at the current document level without nesting into the remaining stack,
   * matching how parse5 / hast-util-raw places sequential root children.
   */
  siblingOfHtmlStack?: boolean
  /**
   * When true, `node` comes from an unknown non-block `*_open` pair (an inline
   * plugin such as mark or ins). Its tag is not in {@link inlineTags}, so it is
   * inline content only because the caller says so; it must not flush the
   * pending `<p>` of a block HTML frame.
   */
  inlineContent?: boolean
}

export interface ProcessorOptions {
  preservePositions?: boolean
  headingIds?: HeadingIdsOption
  startLine?: number
  /** Drop the `<p>` around tight list item paragraphs, as CommonMark renders them. */
  autoUnwrap?: boolean
}

type HtmlOpenFrame = {
  /** Element tag, or `null` for an HTML comment (`<!--` ... `-->`). */
  tag: string | null
  attrs: Record<string, unknown>
  children: Node[]
  /** True once this frame has survived past the paragraph that opened it. */
  block: boolean
  /** Bare-inline nodes waiting to be flushed as a single <p> on a block frame. */
  pendingInline: Node[]
}

/** Shared mutable context for a whole document walk. */
interface ProcessState {
  preservePositions: boolean
  /** `undefined` when auto-generated heading ids are disabled */
  headingIds?: HeadingIdTracker
  startLine: number
  autoUnwrap: boolean
  /** Whether each list item's lead paragraph drops its `<p>`, decided once per list. */
  tightItems: Map<Token, boolean>
  /** Unclosed HTML open tags, outer -> inner. Lives across blocks like the heading id stack. */
  htmlStack: HtmlOpenFrame[]
  /**
   * Last close-token position per token array, keyed by `<type>@<level>`.
   * Built on demand for arrays holding unknown `*_open` tokens so the pairing
   * check stays linear instead of rescanning the suffix per opener.
   */
  closePositions: Map<Token[], Map<string, number>>
}

type Processor = (tokens: Token[], start: number, state: ProcessState) => ProcessorResult

function makeHtmlAttrs(attrs: Record<string, unknown>, block: boolean): Record<string, unknown> {
  return {
    $: block ? { html: 1, block: 1 } : { html: 1, block: 0 },
    ...attrs,
  }
}

/** Blocks that may follow a tight list item's leading paragraph without keeping its `<p>`. */
const tightSiblings = new Set([
  'bullet_list_open',
  'ordered_list_open',
  'fence',
  'code_block',
  'blockquote_open',
  'table_open',
])

/**
 * Whether the hidden paragraph opening a list item can drop its `<p>`, as CommonMark renders it.
 * The answer holds for the whole list: a `<p>` kept in one item makes `renderMarkdown` write the list loose.
 * An item qualifies when a leading paragraph is its only paragraph and its other blocks are in {@link tightSiblings}.
 * Otherwise `renderMarkdown` would read a component next to item text as inline, or drop the indentation of text after a block.
 */
function isTightLeadParagraph(tokens: Token[], start: number, state: ProcessState): boolean {
  const item = tokens[start - 1]
  if (item?.type !== 'list_item_open') return false
  const cached = state.tightItems.get(item)
  if (cached !== undefined) return cached

  let list = start - 2
  while (list > 0 && (tokens[list].level !== item.level - 1 || tokens[list].nesting !== 1)) list--
  const listLevel = tokens[list].level
  const items: Token[] = []
  let tight = true
  let first = false
  let leadAttrs = false
  for (let i = list + 1; i < tokens.length && tokens[i].level > listLevel; i++) {
    const token = tokens[i]
    if (token.level === listLevel + 1 && token.type === 'list_item_open') {
      items.push(token)
      first = true
      leadAttrs = false
    } else if (token.level === listLevel + 2 && token.nesting !== -1) {
      if (token.type === 'paragraph_open') {
        if (!first || !token.hidden) tight = false
        leadAttrs = Boolean(token.attrs?.length)
      } else if (!tightSiblings.has(token.type) || leadAttrs) {
        tight = false
      }
      first = false
    }
  }
  for (const entry of items) state.tightItems.set(entry, tight)
  return tight
}

function appendNodes(target: Node[], items: readonly Node[]): void {
  for (let i = 0; i < items.length; i++) target.push(items[i])
}

function makeElementNode(tag: string, attrs: Record<string, unknown>, children: readonly Node[]): ElementNode {
  const node: ElementNode = [tag, attrs]
  for (let i = 0; i < children.length; i++) node.push(children[i])
  return node
}

function pushNode(nodes: Node[], node: Node) {
  if (node[0] === 'fragment') {
    for (let i = 2; i < node.length; i++) nodes.push(node[i] as Node)
  } else {
    nodes.push(node)
  }
}

function isInlineish(node: Node, inlineContent = false): boolean {
  if (typeof node === 'string') return true
  if (!Array.isArray(node)) return false
  const tag = node[0]
  return tag === null || inlineTags.has(tag as string) || inlineContent
}

function flushPendingInline(frame: HtmlOpenFrame) {
  if (frame.pendingInline.length === 0) return
  const pending = frame.pendingInline
  frame.pendingInline = []
  // A softbreak at the edge of the paragraph has no text to separate
  if (pending[0] === '\n') pending.shift()
  if (pending[pending.length - 1] === '\n') pending.pop()
  if (pending.length === 0) return
  frame.children.push(makeElementNode('p', {}, mergeAdjacentTextNodes(pending)))
}

/** Flatten nested nodes to text when emitting comment frames. */
function flattenText(nodes: Node[]): string {
  let out = ''
  for (const n of nodes) {
    if (typeof n === 'string') out += n
    else if (Array.isArray(n)) out += flattenText(n.slice(2) as Node[])
  }
  return out
}

function frameToNode(frame: HtmlOpenFrame): ElementNode | CommentNode {
  flushPendingInline(frame)
  // Comments (`tag === null`): flatten children to a body string.
  // Blank lines between the source paragraphs become `\n\n` between chunks.
  if (frame.tag === null) {
    const chunks = frame.children.map((c) =>
      typeof c === 'string' ? c : flattenText(Array.isArray(c) && c[0] === 'p' ? (c.slice(2) as Node[]) : [c])
    )
    // Spanned comments always had a blank line after `<!--` and before `-->`
    const body = chunks.length > 0 ? `\n\n${chunks.join('\n\n')}\n\n` : ''
    return [null, {}, body] as CommentNode
  }
  return makeElementNode(
    frame.tag as string,
    makeHtmlAttrs(frame.attrs, frame.block),
    mergeAdjacentTextNodes(frame.children)
  )
}

/** Nest a finished block node into the open HTML frame, or return it free. */
function deliverBlock(state: ProcessState, node: Node | undefined): Node | undefined {
  if (node === undefined) return undefined
  if (state.htmlStack.length === 0) return node
  const top = state.htmlStack[state.htmlStack.length - 1]
  flushPendingInline(top)
  top.children.push(node)
  return undefined
}

/** Nest an inline/finished node into the open HTML frame during processInline. */
function deliverInline(state: ProcessState, node: Node | undefined, inlineContent = false): Node | undefined {
  if (node === undefined) return undefined
  if (state.htmlStack.length === 0) return node
  const top = state.htmlStack[state.htmlStack.length - 1]
  if (top.block && isInlineish(node, inlineContent)) {
    top.pendingInline.push(node)
  } else {
    flushPendingInline(top)
    top.children.push(node)
  }
  return undefined
}

/**
 * `<!--` / `-->` are just HTML open/close with `tag === null`.
 * When blank lines split them into plain text tokens, map those tokens onto the
 * same push/pop path html_inline uses for elements.
 */
function tryCommentTag(content: string, state: ProcessState): ProcessorResult | null {
  const top = state.htmlStack[state.htmlStack.length - 1]
  const inComment = top !== undefined && top.tag === null
  // Only a comment frame or a `<!--` opener can match; anything else (the vast
  // majority of text tokens) bails before scanning for the close marker.
  if (!inComment && content.charCodeAt(0) !== 60 /* < */) return null

  const arrow = content.indexOf('-->')

  if (inComment && arrow !== -1) {
    if (arrow > 0) deliverInline(state, content.slice(0, arrow))
    const frame = state.htmlStack.pop()!
    return { nextIndex: -1, node: frameToNode(frame) } // nextIndex filled by caller
  }

  if (content.startsWith('<!--')) {
    if (arrow === -1) {
      const body = content.slice(4)
      state.htmlStack.push({ tag: null, attrs: {}, children: body ? [body] : [], block: true, pendingInline: [] })
      return { nextIndex: -1, node: undefined }
    }
    return { nextIndex: -1, node: [null, {}, content.slice(4, arrow)] as CommentNode }
  }

  return null
}

/**
 * Index the last position of every close token in `tokens`, once per array and
 * keyed by type and level. `hasCloseToken` only needs to know whether a close
 * follows an opener, and the last position answers that in constant time.
 */
function closeTokenPositions(tokens: Token[], state: ProcessState): Map<string, number> {
  let positions = state.closePositions.get(tokens)
  if (positions) return positions
  positions = new Map()
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token.type.endsWith('_close')) continue
    positions.set(`${token.type}@${token.level}`, i)
  }
  state.closePositions.set(tokens, positions)
  return positions
}

/**
 * True when a token of `closeType` at `level` follows `start`. Plugins that
 * push an open token without a matching close would otherwise make the
 * fallback below swallow every remaining token in the array.
 */
function hasCloseToken(tokens: Token[], start: number, closeType: string, level: number, state: ProcessState): boolean {
  const lastPosition = closeTokenPositions(tokens, state).get(`${closeType}@${level}`)
  return lastPosition !== undefined && lastPosition > start
}

function processToken(tokens: Token[], i: number, state: ProcessState): ProcessorResult | undefined {
  const token = tokens[i]
  const processor = processors[token.type]
  if (processor) return processor(tokens, i, state)
  if (token.nesting === 1 && token.tag && token.type.endsWith('_open')) {
    const closeType = `${token.type.slice(0, -5)}_close`
    if (!hasCloseToken(tokens, i, closeType, token.level, state)) return undefined
    // Inline pairs (mark, ins) keep the surrounding HTML stack; block
    // containers (markdown-it-container, deflist) own an HTML scope like
    // blockquote and lists, so open tags inside cannot capture their siblings.
    const result: ProcessorResult = openCloseToken(closeType, '', token.block === true)(tokens, i, state)
    // Every token a block state pushes sets `block`, so a false one comes from an
    // inline plugin (mark, ins): mark the node as inline content of an HTML frame.
    if (token.block !== true) result.inlineContent = true
    return result
  }
  return undefined
}

/**
 * Walk inline tokens. HTML open/close tags drive `state.htmlStack`.
 * @param nestHtml When true (free paragraph / top-level), free nodes nest into
 *   the open HTML stack. When false (nested markdown containers like strong/li),
 *   free nodes return to the parent container; the container itself later lands
 *   on the HTML stack as a whole unit via deliverBlock. Tags opened within
 *   the run always receive the nodes up to their close tag.
 */
function processInline(inlineTokens: Token[], state: ProcessState, nestHtml = true): Node[] {
  const nodes: Node[] = []
  const depth = state.htmlStack.length
  let i = 0

  while (i < inlineTokens.length) {
    const result = processToken(inlineTokens, i, state)
    if (!result) {
      i += 1
      continue
    }
    const node =
      nestHtml || state.htmlStack.length > depth ? deliverInline(state, result.node, result.inlineContent) : result.node
    if (node !== undefined) pushNode(nodes, node)
    i = result.nextIndex
  }

  return nodes
}

function preserveLineNumber(tokens: Token[], node: Node, start: number, nextIndex: number, state: ProcessState) {
  let endLine = state.startLine
  if (!Array.isArray(node)) return

  for (let j = start; j < nextIndex; j++) {
    if (tokens[j].map && tokens[j].map?.[1]) {
      endLine = (tokens[j].map?.[1] as number) + state.startLine + (tokens[j].type?.endsWith('_close') ? 1 : 0)
    }
  }
  if (!(node[1] as Record<string, unknown>).$) {
    ;(node[1] as Record<string, unknown>).$ = {}
  }
  ;((node[1] as Record<string, unknown>).$ as Record<string, unknown>).line = endLine
}

/** Walk children of an open/close pair until `closeType`. */
function processChildren(
  tokens: Token[],
  start: number,
  closeType: string,
  state: ProcessState,
  nestHtml = false
): { children: Node[]; nextIndex: number } {
  const children: Node[] = []
  const depth = state.htmlStack.length
  let i = start + 1

  while (i < tokens.length) {
    const token = tokens[i]
    if (token.type === closeType) {
      if (!nestHtml) closeHtmlFrames(state, children, depth, false)
      return { children, nextIndex: i + 1 }
    }

    if (token.type === 'inline') {
      appendNodes(children, processInline(token.children ?? [], state, nestHtml))
      i += 1
      continue
    }

    const result = processToken(tokens, i, state)
    if (result) {
      // Same nesting rule as processInline: free nodes join the open HTML
      // frame when nestHtml is on (e.g. block children under bare HTML).
      const node =
        nestHtml || state.htmlStack.length > depth
          ? deliverInline(state, result.node, result.inlineContent)
          : result.node
      if (node !== undefined) pushNode(children, node)
      i = result.nextIndex
    } else {
      const plugin = pluginBlockNode(token)
      const node = plugin && (nestHtml || state.htmlStack.length > depth ? deliverInline(state, plugin) : plugin)
      if (node !== undefined) pushNode(children, node)
      i += 1
    }
  }

  return { children, nextIndex: i }
}

/**
 * A self-closing block token a plugin pushed with its own tag and no processor
 * (the json-render plugin's `json-render` token), kept inside containers the way
 * the top level keeps it.
 */
function pluginBlockNode(token: Token): ElementNode | undefined {
  if (token.nesting !== 0 || token.block !== true || !token.tag) return undefined
  return [token.tag, processAttributes(token.attrs, { handleJSON: false })] as ElementNode
}

function processPossibleAttributesSyntax(
  tokens: Token[],
  value: { nextIndex: number; node: Node },
  skipEmptyText: boolean = true
) {
  // Fast path: nothing follows that could carry `{attrs}`. Probing with an index
  // scan avoids the object `extractAttributes` allocates on every element node.
  let propsIndex = value.nextIndex
  if (skipEmptyText) {
    while (propsIndex < tokens.length && tokens[propsIndex].type === 'text' && !tokens[propsIndex].content?.trim()) {
      propsIndex++
    }
  }
  if (propsIndex >= tokens.length || tokens[propsIndex].type !== 'mdc_inline_props') return value

  const extractedAttributes = extractAttributes(tokens, value.nextIndex, skipEmptyText)
  if (value.nextIndex < extractedAttributes.nextIndex) {
    const attrs = extractedAttributes.attrs
    const current = value.node[1] as ElementNodeAttributes
    // `{.x}` adds to a class the element already has, like `attrJoin` in the markdown-it adapter.
    if (typeof current.class === 'string' && typeof attrs.class === 'string') {
      attrs.class = `${current.class} ${attrs.class}`
    }
    ;(value.node as ElementNode)[1] = Object.assign(current, attrs)
    value.nextIndex = extractedAttributes.nextIndex
  }

  return value
}

function processBlockChildrenWithSlots(
  tokens: Token[],
  start: number,
  closeType: string,
  state: ProcessState
): { children: Node[]; nextIndex: number } {
  const nodes: Node[] = []
  let i = start + 1
  let currentSlot: { tag: string; attrs: Record<string, unknown>; children: Node[] } | null = null

  const flushSlot = () => {
    closeHtmlFrames(state, currentSlot ? currentSlot.children : nodes)
    if (!currentSlot) return
    nodes.push(makeElementNode(currentSlot.tag, currentSlot.attrs, mergeAdjacentTextNodes(currentSlot.children)))
    currentSlot = null
  }

  const pushChild = (node: Node | undefined) => {
    if (node === undefined) return

    pushNode(currentSlot ? currentSlot.children : nodes, node)
  }

  while (i < tokens.length) {
    const token = tokens[i]

    if (token.type === closeType) {
      flushSlot()
      return { children: nodes, nextIndex: i + 1 }
    }

    if (token.type === 'mdc_block_slot_open') {
      flushSlot()
      currentSlot = {
        tag: token.tag || 'template',
        attrs: processAttributes(token.attrs),
        children: [],
      }
      i += 1
      continue
    }

    if (token.type === 'mdc_block_slot_close') {
      i += 1
      continue
    }

    if (token.type === 'inline') {
      const free = processInline(token.children ?? [], state)
      if (currentSlot) appendNodes(currentSlot.children, free)
      else appendNodes(nodes, free)
      i += 1
      continue
    }

    const result = processToken(tokens, i, state)
    if (result) {
      for (const frame of state.htmlStack) frame.block = true
      if (result.node !== undefined) {
        const free = result.siblingOfHtmlStack ? result.node : deliverBlock(state, result.node)
        pushChild(free)
      }
      i = result.nextIndex
    } else {
      const node = pluginBlockNode(token)
      if (node) pushChild(deliverBlock(state, node))
      i += 1
    }
  }

  flushSlot()
  return { children: nodes, nextIndex: i }
}

function processMdcBlock(tokens: Token[], start: number, state: ProcessState): ProcessorResult {
  const open = tokens[start]
  // Own child paragraphs/inlines so an outer unclosed HTML tag (e.g. `<Hello>`)
  // doesn't steal `::component` body content off the stack.
  const { children, nextIndex } = withHtmlScope(state, () =>
    processBlockChildrenWithSlots(tokens, start, 'mdc_block_close', state)
  )
  const attrs = processAttributes(open.attrs)

  let node = makeElementNode(open.tag || 'div', attrs, mergeAdjacentTextNodes(children))
  if (WRAPPER_TAGS.has(node[0])) {
    if (children.length === 1 && children[0][0] === node[0]) {
      node = node[2] as ElementNode
      node[1] = { ...node[1], ...attrs }
    }
  }
  return processPossibleAttributesSyntax(tokens, {
    nextIndex,
    node,
  })
}

function codeBlockProcessor(tokens: Token[], start: number, _state: ProcessState): ProcessorResult {
  const token = tokens[start]
  const content = token.content || ''
  const info = token.info || (token as Token & { params?: string }).params || ''

  const parsed = parseCodeblockInfo(info)

  // Attributes pushed by markdown-it plugins (e.g. `markdown-it-attrs`) ride on
  // the token; the fence info string wins on a collision.
  const preAttrs: Record<string, unknown> = { ...processAttributes(token.attrs), ...parsed }
  const codeAttrs: Record<string, unknown> = {}
  if (parsed.language && parsed.language.trim()) {
    preAttrs.language = parsed.language
    codeAttrs['class'] = `language-${parsed.language}`
  }

  const codeContentWithoutLastNewline = content.endsWith('\n') ? content.slice(0, -1) : content
  return {
    nextIndex: start + 1,
    node: ['pre', preAttrs, ['code', codeAttrs, codeContentWithoutLastNewline]],
  }
}

// Stringify needs the delimiter to write `\(` and `\[` math back; `$` math keeps its old shape.
function mathAttributes(className: string, token: Token): ElementNodeAttributes {
  const attributes: ElementNodeAttributes = { class: className, content: token.content }
  if (token.markup.startsWith('\\')) attributes.$ = { markup: token.markup }
  return attributes
}

function singleToken(fn: (token: Token) => Node) {
  return (tokens: Token[], start: number): ProcessorResult =>
    processPossibleAttributesSyntax(tokens, { nextIndex: start + 1, node: fn(tokens[start]) })
}

/**
 * Run `fn` with a fresh HTML stack so tags opened inside a markdown container
 * (list item, blockquote, table cell, ...) are paired and closed within it, and
 * cannot capture the container's siblings. Frames still open when the
 * container ends are closed into its children, like EOF does at the root.
 */
function withHtmlScope(
  state: ProcessState,
  fn: () => { children: Node[]; nextIndex: number }
): { children: Node[]; nextIndex: number } {
  const outerStack = state.htmlStack
  state.htmlStack = []
  try {
    const result = fn()
    closeHtmlFrames(state, result.children)
    return result
  } finally {
    state.htmlStack = outerStack
  }
}

/** Close HTML frames above `depth`, innermost into its parent, outermost into `children`. */
function closeHtmlFrames(state: ProcessState, children: Node[], depth = 0, block = true) {
  while (state.htmlStack.length > depth) {
    const frame = state.htmlStack.pop()!
    if (block) frame.block = true
    const node = frameToNode(frame)
    if (state.htmlStack.length > depth) state.htmlStack[state.htmlStack.length - 1].children.push(node)
    else children.push(node)
  }
}

function openCloseToken(closeType: string, tag: string = '', nest = false) {
  return (tokens: Token[], start: number, state: ProcessState) => {
    const open = tokens[start]
    let children: Node[]
    let nextIndex: number
    if (nest) {
      // Own child paragraphs/inlines so a tag opened outside cannot capture them;
      // inlined `withHtmlScope` to avoid allocating a closure per container token.
      const outerStack = state.htmlStack
      state.htmlStack = []
      try {
        const result = processChildren(tokens, start, closeType, state, true)
        closeHtmlFrames(state, result.children)
        children = result.children
        nextIndex = result.nextIndex
      } finally {
        state.htmlStack = outerStack
      }
    } else {
      const result = processChildren(tokens, start, closeType, state)
      children = result.children
      nextIndex = result.nextIndex
    }
    const attrs = processAttributes(open.attrs)
    return processPossibleAttributesSyntax(tokens, {
      nextIndex,
      node: makeElementNode(tag || open.tag, attrs, mergeAdjacentTextNodes(children)),
    })
  }
}

const processors: Record<string, Processor> = {
  // nest=true: containers that own child paragraphs/inlines (so free HTML stack
  // doesn't steal their content while a block-level HTML tag is open above them).
  mdc_block_slot_open: openCloseToken('mdc_block_slot_close'),
  mdc_inline_span_open: openCloseToken('mdc_inline_span_close'),
  mdc_block_shorthand_open: openCloseToken('mdc_block_shorthand_close'),
  mdc_inline_component_open: openCloseToken('mdc_inline_component_close'),
  blockquote_open: openCloseToken('blockquote_close', '', true),
  bullet_list_open: openCloseToken('bullet_list_close', '', true),
  ordered_list_open: openCloseToken('ordered_list_close', '', true),
  list_item_open: openCloseToken('list_item_close', '', true),
  strong_open: openCloseToken('strong_close'),
  link_open: openCloseToken('link_close'),
  em_open: openCloseToken('em_close'),
  table_open: openCloseToken('table_close', '', true),
  thead_open: openCloseToken('thead_close', '', true),
  tbody_open: openCloseToken('tbody_close', '', true),
  tr_open: openCloseToken('tr_close', '', true),
  th_open: openCloseToken('th_close', '', true),
  td_open: openCloseToken('td_close', '', true),
  sub_open: openCloseToken('sub_close'),
  sup_open: openCloseToken('sup_close'),
  s_open: openCloseToken('s_close', 'del'),
  mdc_block_open: processMdcBlock,
  code_inline: singleToken((t) => ['code', {}, t.content]),
  math_inline: singleToken((t) => ['math', mathAttributes('math inline', t), t.content]),
  math_block: singleToken((t) => ['math', mathAttributes('math block', t), t.content]),
  emoji: singleToken((t) => t.content),
  hr: singleToken(() => ['hr', {}]),
  hardbreak: singleToken(() => ['br', {}]),
  reference: (_, s) => ({ node: undefined, nextIndex: s + 1 }),
  softbreak(tokens, start, state) {
    const frame = state.htmlStack[state.htmlStack.length - 1]
    // A comment frame joins its text chunks itself
    const keep = frame
      ? frame.tag !== null && separatesHtmlContent(tokens, start)
      : !precedingHtmlSuppressesSoftbreak(tokens, start)
    if (!keep) return { nextIndex: start + 1, node: undefined }
    // Raw HTML text is written back unescaped, so a space keeps a literal `# x` from starting a block on the next parse
    const next = tokens[start + 1]
    const marker = frame && next.type === 'text' && blockMarker.test(next.content)
    return { nextIndex: start + 1, node: marker ? ' ' : '\n' }
  },
  code_block: codeBlockProcessor,
  fenced_code_block: codeBlockProcessor,
  fence: codeBlockProcessor,
  mdc_block_shorthand: singleToken((t) => [t.tag, processAttributes(t.attrs)]),
  heading_open(tokens, start, state) {
    const { nextIndex, node } = openCloseToken('heading_close')(tokens, start, state)
    if (state.headingIds) {
      const level = Number.parseInt((tokens[start].tag || 'h1').replace('h', ''), 10) || 1
      const headingId = nextHeadingId(textContent(node), level, state.headingIds)
      // User-supplied `id` wins over the auto-generated one.
      reserveHeadingId(state.headingIds, (node[1] as Record<string, unknown>).id)
      if (headingId) {
        ;(node as ElementNode)[1] = { id: headingId, ...(node[1] as Record<string, unknown>) }
      }
    }

    return { nextIndex, node }
  },

  paragraph_open(tokens, start, state) {
    const inline = tokens[start + 1]
    const depthBefore = state.htmlStack.length
    const { children, nextIndex } = processChildren(tokens, start, 'paragraph_close', state, true)
    const asParagraph = (): ProcessorResult =>
      children.length === 0
        ? { nextIndex, node: undefined }
        : {
            nextIndex,
            node: makeElementNode('p', processAttributes(tokens[start].attrs), mergeAdjacentTextNodes(children)),
          }
    /** Emit free siblings produced while an HTML frame stayed open (e.g. `</div><div>`). */
    const freeSiblings = (asSiblingOfStack: boolean): ProcessorResult => {
      if (children.length === 0) return { nextIndex, node: undefined }
      const node = children.length === 1 ? children[0] : makeElementNode('fragment', {}, children)
      return { nextIndex, node, siblingOfHtmlStack: asSiblingOfStack || undefined }
    }

    // Closed HTML root that started before this paragraph.
    if (depthBefore > 0 && state.htmlStack.length === 0) {
      if (children.length === 1 && Array.isArray(children[0])) {
        return { nextIndex, node: children[0] as ElementNode }
      }
      return asParagraph()
    }

    // Stack still open: free content already nested via deliverInline into the
    // current parent. The one remaining case is close-then-open at document
    // root (`</div><div>`): the closed node sits free in `children` while a new
    // frame is open, and must emit as a sibling of that frame (parse5-style),
    // not nest into it.
    if (state.htmlStack.length > 0) {
      for (const frame of state.htmlStack) flushPendingInline(frame)
      return freeSiblings(children.length > 0)
    }

    const empty = asParagraph()
    if (empty.node === undefined) return empty

    const result = processPossibleAttributesSyntax(tokens, { nextIndex, node: empty.node })
    const final = result.node
    const canUnwrap =
      Array.isArray(final) &&
      final.length === 3 &&
      // Only an element can replace the paragraph; a stray closer (`</div> text`)
      // leaves a bare string that must stay wrapped.
      Array.isArray(final[2]) &&
      inline?.type === 'inline' &&
      inline.children?.[0]?.type === 'html_inline' &&
      (!inlineTags.has((final[2] as ElementNode)?.[0] as string) ||
        Boolean((empty.node[2][1] as ElementNodeAttributes)?.$?.block))

    if (canUnwrap) {
      const unwrapped = final[2] as ElementNode
      if ((unwrapped[1] as ElementNodeAttributes).$) {
        ;(unwrapped[1] as ElementNodeAttributes).$!.block = 1
      }
      return { nextIndex: result.nextIndex, node: unwrapped }
    }

    const resultNode = result.node as ElementNode
    let allHtml = true
    for (let i = 2; i < resultNode.length; i++) {
      const child = resultNode[i]
      if (!(child?.[1] as ElementNodeAttributes)?.$?.html) {
        allHtml = false
        break
      }
    }
    if (allHtml) {
      resultNode[0] = 'fragment'
    } else if (
      tokens[start].hidden &&
      state.autoUnwrap &&
      Object.keys((result.node as ElementNode)[1]).length === 0 &&
      isTightLeadParagraph(tokens, start, state)
    ) {
      ;(result.node as ElementNode)[0] = 'fragment'
    }

    return result
  },
  mdc_inline_component(tokens, start) {
    const token = tokens[start]
    // Copy own properties so a `__proto__` attribute from a plugin token cannot set the prototype.
    const node = [token.tag, { ...processAttributes(token.attrs) }] as Node
    return processPossibleAttributesSyntax(tokens, { node, nextIndex: start + 1 }, false)
  },

  image(tokens, start) {
    const token = tokens[start]
    const attrs = processAttributes(token.attrs, { handleJSON: false, filterEmpty: true })
    // Keeps the alt as markdown source without its backslash escapes, as CommonMark reads an image description
    attrs.alt = token.content.replace(/\\([!-/:-@[-`{-~])/g, '$1')
    return processPossibleAttributesSyntax(tokens, { node: ['img', attrs] as Node, nextIndex: start + 1 })
  },

  text(tokens, start, state) {
    const content = tokens[start].content
    if (content === '') return { nextIndex: start + 1, node: undefined }

    // `<!--` / `-->` are HTML open/close with tag null (may arrive as plain text
    // when blank lines split a multi-line comment). No frame and no `<` means
    // the check cannot match, so skip it for the common inline text token.
    if (content.charCodeAt(0) === 60 /* < */ || state.htmlStack.length > 0) {
      const comment = tryCommentTag(content, state)
      if (comment) return { nextIndex: start + 1, node: comment.node }
    }

    return { nextIndex: start + 1, node: content }
  },
  // html_inline drives the document-wide HTML open stack, the same shape
  // hast-util-raw feeds parse5: open tags push, close tags pop (and auto-close
  // mismatched intermediates), void/self-closing tags emit immediately.
  html_inline(tokens, start, state) {
    const raw = tokens[start].content || ''
    const parsed = parseHtmlInline(raw)

    if (parsed.kind === 'comment') {
      return { nextIndex: start + 1, node: [null, {}, parsed.content] }
    }
    if (parsed.kind === 'other') {
      // Bare `<!--` / `-->` fragments use the same stack as elements.
      const comment = tryCommentTag(raw, state)
      if (comment) return { nextIndex: start + 1, node: comment.node }
      // Processing instructions, CDATA and declarations (`<?x ?>`, `<![CDATA[...]]>`,
      // `<!DOCTYPE ...>`) are not comments: emitting them as comment nodes would let
      // their payload terminate the comment and render live markup. Keep them as text
      // so every renderer HTML-escapes them.
      return { nextIndex: start + 1, node: raw }
    }

    if (parsed.kind === 'close') {
      // Find the matching open frame (case-insensitive), auto-closing any
      // nested frames above it the way a real HTML parser would.
      const closeTag = parsed.tag.toLowerCase()
      let idx = state.htmlStack.length - 1
      while (idx >= 0) {
        const frameTag = state.htmlStack[idx].tag
        if (frameTag !== null && frameTag.toLowerCase() === closeTag) break
        idx--
      }
      if (idx < 0) {
        // HTML parsers read a stray `</br>` as `<br>`
        const node: Node | undefined = closeTag === 'br' ? ['br', makeHtmlAttrs({}, false)] : undefined
        return { nextIndex: start + 1, node }
      }

      let closed: Node | undefined
      while (state.htmlStack.length > idx) {
        const node = frameToNode(state.htmlStack.pop()!)
        // Nested auto-closed frames nest into the next outer open frame.
        if (state.htmlStack.length > idx) {
          deliverInline(state, node)
        } else {
          closed = node
        }
      }
      return { nextIndex: start + 1, node: closed }
    }

    if (parsed.selfClosing) {
      return {
        nextIndex: start + 1,
        node: [parsed.tag, makeHtmlAttrs(parsed.attrs, false)],
      }
    }

    state.htmlStack.push({
      tag: parsed.tag,
      attrs: parsed.attrs,
      children: [],
      block: false,
      pendingInline: [],
    })
    return { nextIndex: start + 1, node: undefined }
  },
}

export function tokenListToTree(tokens: Token[], options: ProcessorOptions = {}): Node[] {
  const state: ProcessState = {
    preservePositions: options.preservePositions ?? false,
    headingIds: createHeadingIdTracker(options.headingIds ?? true),
    startLine: options.startLine ?? 0,
    autoUnwrap: options.autoUnwrap ?? false,
    tightItems: new Map(),
    htmlStack: [],
    closePositions: new Map(),
  }
  const nodes: Node[] = []
  let i = 0

  while (i < tokens.length) {
    const token = tokens[i]

    if (token.type === 'inline') {
      const free = processInline(token.children ?? [], state)
      // Free inline at block level (rare): nest when stack is open, else emit.
      if (state.htmlStack.length > 0) {
        for (const n of free) state.htmlStack[state.htmlStack.length - 1].children.push(n)
      } else {
        appendNodes(nodes, free)
      }
      i += 1
      continue
    }

    const result = processToken(tokens, i, state)
    if (result) {
      // Remaining open frames span past this block.
      for (const frame of state.htmlStack) frame.block = true

      if (result.node !== undefined) {
        if (state.preservePositions) {
          preserveLineNumber(tokens, result.node, i, result.nextIndex, state)
        }
        // Sibling free nodes from close-then-open (`</div><div>`) sit beside the
        // remaining open stack, not inside it (same as parse5 root children).
        if (result.siblingOfHtmlStack) {
          pushNode(nodes, result.node)
        } else {
          const free = deliverBlock(state, result.node)
          if (free !== undefined) pushNode(nodes, free)
        }
      }
      i = result.nextIndex
    } else {
      nodes.push([token.tag || 'component', processAttributes(token.attrs, { handleJSON: false })])
      i += 1
    }
  }

  // Close remaining unclosed HTML tags at EOF (outermost last).
  while (state.htmlStack.length > 0) {
    const frame = state.htmlStack.pop()!
    frame.block = true
    const node = frameToNode(frame)
    if (state.htmlStack.length > 0) {
      state.htmlStack[state.htmlStack.length - 1].children.push(node)
    } else {
      nodes.push(node)
    }
  }

  return nodes
}
