import type { MarkdownExit } from 'markdown-exit/core'
import type { Node, ElementNode, ElementNodeAttributes, ConditionalNodeHandler, MarkdownDocument } from 'comark'
import { defineComarkPlugin } from 'comark'
import { visit } from 'comark/utils'
import { tokenListToTree } from '../internal/parse/tree.ts'
import { comarkAttributes } from '../internal/stringify/attributes.ts'

/** Space, tab, line feed, form feed or carriage return. Defined per file so it stays inlinable on hot paths. */
function isSpaceCode(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 12 || c === 13
}

export interface FootnotesConfig {
  /**
   * The label for the footnotes section
   * @default 'Footnotes'
   */
  label?: string

  /**
   * Whether to add a horizontal rule before the footnotes section
   * @default true
   */
  hr?: boolean

  /**
   * Back-reference symbol
   * @default '↩'
   */
  backRef?: string
}

// [^label]: content
const FOOTNOTE_DEF_RE = /^\[\^([^\s\]]+)\]:[ \t]?(.*)$/s

/**
 * Tokenizes single-line `[^label]: content` definitions as a block rule, so the parser
 * never reads them inside code, raw HTML, or other literal blocks.
 */
function markdownItFootnoteDefs(md: MarkdownExit): void {
  md.block.ruler.before(
    // Before `table` and `reference`, which would read `[^1]: a | b` as a table header or `[^1]: https://…` as a link definition.
    'table',
    'footnote_def',
    (state, startLine, _endLine, silent) => {
      const start = state.bMarks[startLine]! + state.tShift[startLine]!
      // Only at the start of a source line, so definitions in blockquotes, list items, or indented lines stay text.
      if (start > 0 && state.src.charCodeAt(start - 1) !== 0x0a /* \n */) return false
      if (state.src.charCodeAt(start) !== 0x5b /* [ */ || state.src.charCodeAt(start + 1) !== 0x5e /* ^ */) {
        return false
      }
      const def = FOOTNOTE_DEF_RE.exec(state.src.slice(start, state.eMarks[startLine]))
      if (!def) return false
      if (silent) return true

      // An `inline` token, so the inline rules parse the content like any other text.
      state.push('footnote_def_open', 'li', 1).meta = { label: def[1] }
      const token = state.push('inline', '', 0)
      token.content = def[2]!.trim()
      token.children = []
      token.map = [startLine, startLine + 1]
      state.push('footnote_def_close', 'li', -1)
      state.line = startLine + 1
      return true
    },
    { alt: ['paragraph', 'reference', 'blockquote'] }
  )
}

/**
 * Labels are author-controlled, so they must not leak raw characters into the
 * `id`/`href` fragment values built below. Encode anything outside a safe
 * charset as `-<hex>-` (deterministic, so references and definitions still
 * match after sanitization).
 */
function sanitizeLabel(label: string): string {
  return label.replace(/[^a-zA-Z0-9_-]/g, (char) => `-${char.charCodeAt(0).toString(16)}-`)
}

/**
 * Quick structural check: is this a `['span', {...}, string]` tuple?
 * Used as the visit() checker to avoid running the full extraction
 * on every node in the tree.
 */
function maybeFootnoteRef(node: Node): boolean {
  return Array.isArray(node) && node[0] === 'span' && node.length === 3 && typeof node[2] === 'string'
}

/**
 * Check if a node is a footnote reference (`['span', {}, '^label']`, emitted
 * by the span parser for `[^label]`). Returns the label string or null.
 */
function isFootnoteRef(node: Node): string | null {
  const attrs = node[1] as Record<string, any>
  // Avoid Object.keys() allocation when checking for non-'$' keys.
  for (const k in attrs) {
    if (k !== '$') return null
  }

  const child = node[2] as string
  if (child.charCodeAt(0) !== 0x5e /* ^ */ || child.length < 2) return null

  for (let i = 1; i < child.length; i++) {
    if (isSpaceCode(child.charCodeAt(i))) return null
  }

  return child.slice(1)
}

/**
 * Adds support for footnote references (`[^label]`) and definitions (`[^label]: content`),
 * collected and rendered as a numbered list at the end of the document.
 *
 * @example
 * ```ts
 * import { parseMarkdown } from 'comark'
 * import footnotes from 'comark/plugins/footnotes'
 *
 * const result = await parseMarkdown('Hello[^1]\n\n[^1]: World', {
 *   plugins: [footnotes()]
 * })
 * ```
 */
export default defineComarkPlugin((config: FootnotesConfig = {}) => {
  const { label = 'Footnotes', hr = true, backRef = '↩' } = config

  return {
    name: 'footnotes',
    markdownItPlugins: [markdownItFootnoteDefs],
    markdownItPost(state) {
      const definitions = new Map<string, ElementNode>()
      if (state.tokens.some((token) => token.type === 'footnote_def_open')) {
        state.tokens = state.tokens.filter((token, i, tokens) => {
          if (token.type === 'footnote_def_open') {
            const [item] = tokenListToTree(tokens.slice(i, i + 3)) as ElementNode[]
            definitions.set(token.meta.label, item!)
            return false
          }
          return tokens[i - 1]?.type !== 'footnote_def_open' && token.type !== 'footnote_def_close'
        })
      }

      // Store on state to avoid mixing definitions across parallel parses
      state.footnote = definitions
    },
    post(state) {
      const definitions: Map<string, ElementNode> = state.footnote
      if (!definitions || definitions.size === 0) return

      const refIndexMap = new Map<string, number>()

      const replaceRef = (node: Node): Node | undefined => {
        const refLabel = isFootnoteRef(node)
        if (!refLabel || !definitions.has(refLabel)) return

        if (!refIndexMap.has(refLabel)) {
          refIndexMap.set(refLabel, refIndexMap.size + 1)
        }
        const refIndex = refIndexMap.get(refLabel)!
        const safeLabel = sanitizeLabel(refLabel)

        return [
          'sup',
          { class: 'footnote-ref' },
          [
            'a',
            {
              href: `#fn-${safeLabel}`,
              id: `fnref-${safeLabel}`,
            },
            `[${refIndex}]`,
          ],
        ]
      }

      visit(state.tree, maybeFootnoteRef, replaceRef)

      if (refIndexMap.size === 0) return

      const footnoteItems: Node[] = []

      // Definitions can reference other footnotes, which adds them to the map during the loop.
      for (const [refLabel] of refIndexMap) {
        const [, attrs, ...content] = definitions.get(refLabel)! as [string, ElementNodeAttributes, ...Node[]]
        visit({ nodes: content } as MarkdownDocument, maybeFootnoteRef, replaceRef)
        const safeLabel = sanitizeLabel(refLabel)

        footnoteItems.push([
          'li',
          { ...attrs, id: `fn-${safeLabel}` },
          ...content,
          ' ',
          ['a', { href: `#fnref-${safeLabel}`, class: 'footnote-backref' }, backRef],
        ])
      }

      const sectionChildren: Node[] = []
      if (hr) {
        sectionChildren.push(['hr', {}])
      }
      if (label) {
        sectionChildren.push(['h2', { id: 'footnotes' }, label])
      }
      sectionChildren.push(['ol', { class: 'footnotes-list' }, ...footnoteItems])

      // Copy so a cached streaming tree never gains the section.
      state.tree.nodes = [...state.tree.nodes, ['section', { class: 'footnotes' }, ...sectionChildren]]
    },
  }
})

/**
 * Conditional stringify handler for footnotes.
 *
 * Converts footnote AST nodes back to standard markdown footnote syntax
 * (`[^key]` for references, `[^key]: content` for definitions).
 *
 * @example
 * ```ts
 * import { parseMarkdown } from 'comark'
 * import { renderMarkdown } from 'comark/render'
 * import footnotes, { Footnote } from 'comark/plugins/footnotes'
 *
 * const document = await parseMarkdown('Hello[^1]\n\n[^1]: World', {
 *   plugins: [footnotes()]
 * })
 *
 * const md = await renderMarkdown(document, {
 *   components: { footnotes: Footnote },
 * })
 * ```
 */
export const Footnote: ConditionalNodeHandler = {
  // Only the shapes `post()` emits, so other nodes with these classes render as usual.
  match: (node) => {
    if (node[1].class === 'footnotes') {
      return (
        node[0] === 'section' && node.some((n) => Array.isArray(n) && n[0] === 'ol' && n[1]?.class === 'footnotes-list')
      )
    }
    if (node[1].class === 'footnote-ref') {
      const link = node[2]
      return node[0] === 'sup' && Array.isArray(link) && link[0] === 'a' && String(link[1]?.id).startsWith('fnref-')
    }
    return false
  },
  handler: async (node, state) => {
    if (node[1].class === 'footnotes') {
      const ol = node.find((n) => Array.isArray(n) && n[0] === 'ol') as ElementNode
      let result = ''
      for (let i = 2; i < ol.length; i++) {
        const li = ol[i] as ElementNode
        const { id, ...attrs } = li[1] as ElementNodeAttributes
        const key = String(id).replace('fn-', '')
        // Without the space and back-reference that `post()` adds. Another plugin may have removed the link.
        const last = li.at(-1)
        const hasBackref = Array.isArray(last) && (last[1] as ElementNodeAttributes)?.class === 'footnote-backref'
        const content = li.slice(2, hasBackref ? -2 : undefined) as Node[]
        // Rendered as a paragraph, so a component or HTML element stays on the definition's line.
        const revert = state.applyContext({ inline: true })
        const text = await state.flow(['p', {}, ...content], state)
        state.applyContext(revert)
        // A definition is one line, so a break or a decoded `&#10;` can't be written as a line ending.
        const value = text.trimEnd().replaceAll('  \n', '<br>').replaceAll('\n', '&#10;')
        const props = comarkAttributes(attrs)
        result += `[^${key}]: ${value}${props && ` ${props}`}\n`
      }
      return result
    }
    if (node[1].class === 'footnote-ref') {
      const link = node[2] as ElementNode
      const key = String((link[1] as ElementNodeAttributes)?.id)?.replace('fnref-', '')
      return `[^${key}]`
    }
    return ''
  },
}
