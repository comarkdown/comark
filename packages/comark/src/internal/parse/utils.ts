import type { ComarkParsePostState, Node, ElementNode, ElementNodeAttributes, MarkdownDocument } from 'comark'
import { isHtmlVoidElement, TREE_WALK_MAX_DEPTH } from 'comark/utils'
import { decodeHTMLAttribute } from '../entities.ts'

/** Space, tab, line feed, form feed or carriage return. Defined per file so it stays inlinable on hot paths. */
function isSpaceCode(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 12 || c === 13
}

export type ParsedHtmlTag =
  | { kind: 'open'; tag: string; attrs: Record<string, unknown>; selfClosing: boolean }
  | { kind: 'close'; tag: string }
  | { kind: 'comment'; content: string }
  | { kind: 'other'; content: string }

function isBlankText(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (!isSpaceCode(value.charCodeAt(i))) return false
  }
  return true
}

/** A named slot (`#name`). A `template` without `name` is a `:template` component. */
function isSlot(node: Node): boolean {
  return Array.isArray(node) && node[0] === 'template' && typeof node[1]?.name === 'string'
}

/**
 * Unwrap sole `<p>` children from container elements (`['alert', {}, ['p', {}, 'Text']]`
 * -> `['alert', {}, 'Text']`). Recursion is capped at {@link TREE_WALK_MAX_DEPTH}
 * element levels; deeper subtrees are left as-is.
 * Named slots don't count: each slot and the default content are unwrapped on their own.
 */
export function applyAutoUnwrap(node: Node): Node {
  return applyAutoUnwrapAt(node, 0)
}

function applyAutoUnwrapAt(node: Node, depth: number): Node {
  if (depth >= TREE_WALK_MAX_DEPTH || typeof node === 'string' || node[0] === 'p' || node[0] == null) {
    return node
  }

  const length = node.length
  if (length < 3) {
    return node
  }

  // Named slots are unwrapped on their own (by the recursion below), so only the default slot content counts here.
  let significant: Node | undefined
  let significantCount = 0
  let hasSlots = false
  for (let i = 2; i < length; i++) {
    const child = node[i] as Node
    if (typeof child === 'string' && isBlankText(child)) continue
    if (isSlot(child)) {
      hasSlots = true
      continue
    }
    significant = child
    if (++significantCount > 1) break
  }

  if (significantCount === 0 && !hasSlots) {
    return node
  }

  if (significantCount === 1 && Array.isArray(significant) && significant[0] === 'p') {
    // Lift the paragraph's attrs onto the parent so trailing `{attr}` survives the unwrap.
    // Parent attrs take precedence so explicit component props aren't overridden.
    const paragraphAttrs = significant[1] as Record<string, unknown> | undefined
    let mergedProps = node[1]
    if (paragraphAttrs) {
      for (const key in paragraphAttrs) {
        if (key !== undefined) {
          mergedProps = { ...paragraphAttrs, ...node[1] }
          break
        }
      }
    }
    if (!hasSlots) {
      const unwrapped = significant.slice() as unknown as ElementNode
      unwrapped[0] = node[0] as string
      unwrapped[1] = mergedProps
      return unwrapped
    }
    // With slots, lifted attrs would apply to every slot (`{as}` would change the `#else` wrapper), so keep the `<p>`.
    if (mergedProps === node[1]) {
      // Hoist the paragraph's children in its place and keep the slots, like remark-mdc.
      const unwrapped: unknown[] = [node[0], node[1]]
      for (let i = 2; i < length; i++) {
        const child = node[i] as Node
        if (child === significant) {
          for (let j = 2; j < child.length; j++) unwrapped.push(child[j] as Node)
        } else if (isSlot(child)) {
          unwrapped.push(applyAutoUnwrapAt(child, depth + 1))
        }
      }
      return unwrapped as unknown as ElementNode
    }
  }

  let copy: Node[] | undefined
  for (let i = 2; i < length; i++) {
    const child = node[i] as Node
    const next = applyAutoUnwrapAt(child, depth + 1)
    if (copy !== undefined) {
      copy.push(next)
    } else if (next !== child) {
      copy = node.slice(0, i) as unknown as Node[]
      copy.push(next)
    }
  }
  return copy !== undefined ? (copy as Node) : node
}

/**
 * Offset where line `line` starts, or `-1` when the line is past the last one.
 * Scanning for line feeds avoids the line array `markdown.split('\n')` allocates.
 */
function lineStartOffset(markdown: string, line: number): number {
  let offset = 0
  for (let i = 0; i < line; i++) {
    const newline = markdown.indexOf('\n', offset)
    if (newline === -1) return -1
    offset = newline + 1
  }
  return offset
}

/**
 * Split `lastOutput.nodes` into completed prefix nodes that can be reused and
 * the unparsed tail of `markdown`.
 */
export function extractReusableNodes(markdown: string, lastOutput: MarkdownDocument) {
  let lastValidNodeIndex = -1
  let i = lastOutput.nodes.length - 1
  let lastNodeIgnored = false
  while (i >= 0) {
    const node = lastOutput.nodes[i] as ElementNode
    if (node[1] && node[1].$?.line) {
      if (lastNodeIgnored) {
        lastValidNodeIndex = i
        break
      } else {
        lastNodeIgnored = true
      }
    }
    i--
  }
  const lastNode = lastValidNodeIndex !== -1 ? lastOutput.nodes[lastValidNodeIndex] : null
  if (lastNode) {
    const remainingMarkdownStartLine = (lastNode[1] as ElementNodeAttributes).$?.line ?? 0
    const remainingOffset = lineStartOffset(markdown, remainingMarkdownStartLine)
    return {
      remainingMarkdownStartLine,
      reusedNodes: lastOutput.nodes.slice(0, lastValidNodeIndex + 1),
      remainingMarkdown: remainingOffset === -1 ? '' : markdown.slice(remainingOffset),
    }
  }

  return {
    remainingMarkdownStartLine: 0,
    remainingMarkdown: markdown,
    reusedNodes: [],
  }
}

/**
 * Count how many leading nodes in `state.tree.nodes` still match `state.reusableNodes`
 * by reference and were already processed by a plugin's own `WeakSet`.
 *
 * Checking the plugin's `WeakSet` prevents skipping nodes whose earlier transform wrote
 * into a cloned `state.tree.nodes` (e.g. after `shiki`/`rangi`/`pierre-highlights`)
 * while the streaming cache kept the un-transformed original.
 */
export function countProcessedPrefix(state: ComarkParsePostState, processed: WeakSet<Exclude<Node, string>>): number {
  const reusable = state.reusableNodes
  if (!reusable || reusable.length === 0 || reusable.length > state.tree.nodes.length) {
    return 0
  }
  let skip = 0
  while (skip < reusable.length && state.tree.nodes[skip] === reusable[skip]) {
    const entry = reusable[skip]
    if (typeof entry !== 'string' && !processed.has(entry)) {
      break
    }
    skip++
  }
  return skip
}

/** Record top-level nodes from `from` onward as processed by a plugin. */
export function markProcessedTail(
  nodes: readonly Node[],
  from: number,
  processed: WeakSet<Exclude<Node, string>>
): void {
  for (let i = from; i < nodes.length; i++) {
    const node = nodes[i]
    if (typeof node !== 'string') {
      processed.add(node)
    }
  }
}

/**
 * Lowercase an all-uppercase tag name (`DIV` -> `div`, `H1` -> `h1`). HTML tag names are
 * case-insensitive, and renderers / plugins match the lowercase form. A name with any
 * lowercase letter keeps its authored case (`Hello`, `linearGradient`, `my-el`) so
 * component lookup still works.
 */
function normalizeTagName(tag: string): string {
  for (let i = 0; i < tag.length; i++) {
    const c = tag.charCodeAt(i)
    if (c >= 0x61 /* a */ && c <= 0x7a /* z */) return tag
  }
  return tag.toLowerCase()
}

/**
 * Split `<tag attrs />` into its parts in linear time. A single regex with a lazy
 * `[\s\S]*?` followed by `\s*` backtracks quadratically on a tag with a long run of spaces.
 */
function parseOpenTag(trimmed: string): { tag: string; attrs: string; slash: boolean } | null {
  const head = /^<\s*([A-Za-z][\w:-]*)/.exec(trimmed)
  if (!head || !trimmed.endsWith('>')) return null
  let rest = trimmed.slice(head[0].length, -1)
  const slash = rest.endsWith('/')
  if (slash) rest = rest.slice(0, -1)
  if (rest && !/^\s/.test(rest)) return null
  return { tag: head[1], attrs: rest.trimEnd() || rest, slash }
}

/**
 * Parse a single html_inline token content into a structured tag description.
 * Handles open tags (with attrs), close tags, self-closing syntax, and comments.
 */
export function parseHtmlInline(content: string): ParsedHtmlTag {
  const trimmed = content.trim()

  if (trimmed.startsWith('<!--') && trimmed.endsWith('-->')) {
    return { kind: 'comment', content: trimmed.slice(4, -3) }
  }

  const closeMatch = trimmed.match(/^<\/\s*([A-Za-z][\w:-]*)\s*>$/)
  if (closeMatch) {
    return { kind: 'close', tag: normalizeTagName(closeMatch[1]) }
  }

  const openMatch = parseOpenTag(trimmed)
  if (openMatch) {
    const tag = normalizeTagName(openMatch.tag)
    const selfClosing = openMatch.slash || isHtmlVoidElement(tag)
    return {
      kind: 'open',
      tag,
      attrs: parseHtmlAttributes(openMatch.attrs),
      selfClosing,
    }
  }

  return { kind: 'other', content: trimmed }
}

/**
 * Decode character references in a raw attribute value the way browsers do:
 * legacy semicolon-less references (`&amp`) are decoded, but not when followed by
 * `=` or an alphanumeric (`?a=1&copy=2` stays literal). Backslashes are literal.
 */
function decodeAttributeValue(value: string): string {
  return value.includes('&') ? decodeHTMLAttribute(value) : value
}

/**
 * Parse HTML attribute string into a key/value map.
 * Supports `key="value"`, `key='value'`, bare `key=value`, and boolean attributes.
 * Names are lowercased, as HTML attribute names are case-insensitive.
 */
export function parseHtmlAttributes(attrsStr: string): Record<string, unknown> {
  const attrs: Record<string, unknown> = {}
  if (!attrsStr || !attrsStr.trim()) return attrs

  const re = /([:\w.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match: RegExpExecArray | null
  while ((match = re.exec(attrsStr)) !== null) {
    const key = match[1].toLowerCase()
    const value = match[2] ?? match[3] ?? match[4]
    attrs[key] = value === undefined ? true : decodeAttributeValue(value)
  }

  return attrs
}
