import type { MarkdownExit } from 'markdown-exit/core'
import type { Node, ElementNode, ElementNodeAttributes, ConditionalNodeHandler } from 'comark'
import { defineComarkPlugin } from 'comark'
import { visit } from 'comark/utils'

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
const FOOTNOTE_DEF_RE = /^\[\^([^\s\]]+)\]:[ \t]?(.*)$/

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

      const token = state.push('footnote_def', '', 0)
      token.meta = { label: def[1], content: def[2]!.trim() }
      token.map = [startLine, startLine + 1]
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
 * Element id for the nth reference to a footnote. A sanitized label never
 * contains `:`, so later references cannot collide with another label.
 */
function refId(safeLabel: string, useNumber: number): string {
  return useNumber === 1 ? `fnref-${safeLabel}` : `fnref-${safeLabel}:${useNumber}`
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
      const definitions = new Map<string, string>()
      if (state.tokens.some((token) => token.type === 'footnote_def')) {
        state.tokens = state.tokens.filter((token) => {
          if (token.type !== 'footnote_def') return true
          definitions.set(token.meta.label, token.meta.content)
          return false
        })
      }

      // Store on state to avoid mixing definitions across parallel parses
      state.footnote = definitions
    },
    post(state) {
      const definitions: Map<string, string> = state.footnote
      if (!definitions || definitions.size === 0) return

      const refIndexMap = new Map<string, number>()
      const refUseCounts = new Map<string, number>()

      visit(state.tree, maybeFootnoteRef, (node) => {
        const refLabel = isFootnoteRef(node)
        if (!refLabel || !definitions.has(refLabel)) return

        if (!refIndexMap.has(refLabel)) {
          refIndexMap.set(refLabel, refIndexMap.size + 1)
        }
        const refIndex = refIndexMap.get(refLabel)!
        const useCount = (refUseCounts.get(refLabel) ?? 0) + 1
        refUseCounts.set(refLabel, useCount)
        const safeLabel = sanitizeLabel(refLabel)

        return [
          'sup',
          { class: 'footnote-ref' },
          [
            'a',
            {
              href: `#fn-${safeLabel}`,
              id: refId(safeLabel, useCount),
            },
            `[${refIndex}]`,
          ],
        ]
      })

      if (refIndexMap.size === 0) return

      const footnoteItems: Node[] = []

      for (const [refLabel] of refIndexMap) {
        const content = definitions.get(refLabel)!
        const safeLabel = sanitizeLabel(refLabel)
        const item: ElementNode = ['li', { id: `fn-${safeLabel}` }, content]
        const useCount = refUseCounts.get(refLabel)!

        for (let useNumber = 1; useNumber <= useCount; useNumber++) {
          item.push(' ', ['a', { href: `#${refId(safeLabel, useNumber)}`, class: 'footnote-backref' }, backRef])
        }

        footnoteItems.push(item)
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
  handler: (node) => {
    if (node[1].class === 'footnotes') {
      const ol = node.find((n) => Array.isArray(n) && n[0] === 'ol') as ElementNode
      let result = ''
      for (let i = 2; i < ol.length; i++) {
        const key = String(((ol[i] as ElementNode)[1] as ElementNodeAttributes)?.id)?.replace('fn-', '')
        const value = (ol[i] as ElementNode)[2] as string
        result += `[^${key}]: ${value}\n`
      }
      return result
    }
    if (node[1].class === 'footnote-ref') {
      const link = node[2] as ElementNode
      const key = String((link[1] as ElementNodeAttributes)?.href)?.replace('#fn-', '')
      return `[^${key}]`
    }
    return ''
  },
}
