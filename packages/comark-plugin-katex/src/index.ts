import type { MarkdownExit, StateInline, StateBlock } from 'markdown-exit/core'
import type { MarkdownItPlugin } from 'comark'
import { defineComarkPlugin } from 'comark'
import { findBracketClose, isBracketMath } from 'comark/utils'
import { loadKatex } from './katex.ts'

export { getKatex, loadKatex, typesetMath } from './katex.ts'

export interface MathConfig {
  /**
   * Throw on parse errors or return error message
   * @default false
   * @deprecated Only used by the deprecated `renderMath()`; the parser ignores it.
   * Will be removed in 0.9.0. Pass KaTeX options to `katex.renderToString()` directly.
   */
  throwOnError?: boolean

  /**
   * Additional katex options
   */
  options?: Record<string, unknown>
  /**
   * Also parse `\(...\)` as inline and `\[...\]` as display math, the delimiters LLMs
   * often write. Off by default because `\(` and `\[` are Markdown escapes.
   * @default false
   */
  brackets?: boolean
}

/**
 * Render LaTeX math expression to HTML using KaTeX.
 *
 * @deprecated Will be removed in 0.9.0. Call `katex.renderToString()` directly,
 * see https://comark.dev/plugins/official/katex#rendering-math-manually
 *
 * @example
 * ```ts
 * const html = await renderMath('E = mc^2', false)
 * const display = await renderMath('x^2', true)
 * ```
 */
export async function renderMath(code: string, displayMode: boolean, config: MathConfig = {}): Promise<string> {
  try {
    const katex = await loadKatex()

    const options = {
      displayMode,
      throwOnError: config.throwOnError ?? false,
      ...config.options,
    }

    return katex.renderToString(code, options)
  } catch (error) {
    console.error('Math rendering error:', error)
    if (config.throwOnError) {
      throw error
    }
    return `<span class="math-error">${error instanceof Error ? error.message : 'Failed to render math'}</span>`
  }
}

/**
 * Check if code is valid LaTeX math syntax.
 *
 * @deprecated Will be removed in 0.9.0. Call `katex.renderToString()` with
 * `throwOnError: true` directly, see https://comark.dev/plugins/official/katex#rendering-math-manually
 *
 * @example
 * ```ts
 * await validateMath('E = mc^2') // true
 * await validateMath('\\invalid') // false
 * ```
 */
export async function validateMath(code: string): Promise<boolean> {
  try {
    const katex = await loadKatex()
    katex.renderToString(code, { throwOnError: true })
    return true
  } catch {
    return false
  }
}

/** Inline display math (`$$...$$`) closed on the same line. */
function mathInlineDisplayRule(state: StateInline, silent: boolean, _config: MathConfig): boolean {
  const start = state.pos
  const max = state.posMax

  if (start + 1 >= max) return false
  if (state.src.charCodeAt(start) !== 0x24 /* $ */) return false
  if (state.src.charCodeAt(start + 1) !== 0x24 /* $ */) return false

  let pos = start + 2

  while (pos + 1 < max) {
    if (state.src.charCodeAt(pos) === 0x0a /* \n */) {
      return false
    }

    if (state.src.charCodeAt(pos) === 0x24 && state.src.charCodeAt(pos + 1) === 0x24) {
      const content = state.src.slice(start + 2, pos)

      if (!silent) {
        const token = state.push('math_inline', 'math', 0)
        token.content = content
        token.markup = '$$'
        token.meta = { display: true }
      }

      state.pos = pos + 2
      return true
    }

    pos++
  }

  return false
}

/** Inline math (`$...$`). */
function mathInlineRule(state: StateInline, silent: boolean, _config: MathConfig): boolean {
  const start = state.pos
  const max = state.posMax

  if (state.src.charCodeAt(start) !== 0x24 /* $ */) {
    return false
  }

  if (start + 1 < max && state.src.charCodeAt(start + 1) === 0x24) {
    return false
  }

  let pos = start + 1
  let foundClose = false

  while (pos < max) {
    const char = state.src.charCodeAt(pos)

    if (char === 0x0a /* \n */) {
      return false
    }

    if (char === 0x24 /* $ */) {
      const hasContent = pos > start + 1
      const notEscaped = pos === start + 1 || state.src.charCodeAt(pos - 1) !== 0x5c /* \ */
      const notPrecededByDollar = pos === start + 1 || state.src.charCodeAt(pos - 1) !== 0x24 /* $ */
      const notFollowedByDollar = pos + 1 >= max || state.src.charCodeAt(pos + 1) !== 0x24 /* $ */

      if (hasContent && notEscaped && notPrecededByDollar && notFollowedByDollar) {
        foundClose = true
        break
      }
    }

    pos++
  }

  if (!foundClose) {
    return false
  }

  const content = state.src.slice(start + 1, pos)

  // Leading digits (`$50`) stay prose, not math.
  if (/^\d/.test(content)) {
    return false
  }

  if (!silent) {
    const token = state.push('math_inline', 'math', 0)
    token.content = content
    token.markup = '$'
  }

  state.pos = pos + 1
  return true
}

/** Block display math (`$$...$$`). */
function mathBlockRule(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const start = state.bMarks[startLine] + state.tShift[startLine]
  const max = state.eMarks[startLine]

  if (start + 2 > max) return false
  if (state.src.charCodeAt(start) !== 0x24 /* $ */) return false
  if (state.src.charCodeAt(start + 1) !== 0x24 /* $ */) return false

  const marker = state.src.slice(start, start + 2)
  const pos = start + 2

  const firstLine = state.src.slice(pos, max)
  const closePos = firstLine.indexOf('$$')

  if (closePos !== -1) {
    // Text after the closing `$$` makes this a paragraph, where the inline rule applies.
    if (firstLine.slice(closePos + 2).trim() !== '') return false

    if (silent) return true

    const content = firstLine.slice(0, closePos)

    const token = state.push('math_block', 'div', 0)
    token.content = content
    token.markup = marker
    token.block = true
    token.map = [startLine, startLine + 1]

    state.line = startLine + 1
    return true
  }

  let nextLine = startLine
  let autoClose = false

  while (nextLine < endLine) {
    nextLine++
    if (nextLine >= endLine) break

    const lineStart = state.bMarks[nextLine] + state.tShift[nextLine]
    const lineMax = state.eMarks[nextLine]

    if (lineStart < lineMax && state.sCount[nextLine] < state.blkIndent) {
      break
    }

    const lineText = state.src.slice(lineStart, lineMax)
    if (lineText.trim() === '$$') {
      autoClose = true
      break
    }

    if (lineText.includes('$$')) {
      autoClose = true
      break
    }
  }

  if (!autoClose) {
    return false
  }

  if (silent) return true

  const contentLines = []
  for (let i = startLine + 1; i < nextLine; i++) {
    const lineStart = state.bMarks[i] + state.tShift[i]
    const lineMax = state.eMarks[i]
    contentLines.push(state.src.slice(lineStart, lineMax))
  }

  const content = contentLines.join('\n')

  const token = state.push('math_block', 'div', 0)
  token.content = content
  token.markup = marker
  token.block = true
  token.map = [startLine, nextLine + 1]

  state.line = nextLine + 1
  return true
}

/**
 * markdown-it plugin for bracket math in a paragraph: `\(...\)` inline and
 * `\[...\]` display, closed on the same line.
 */
function mathInlineBracketRule(state: StateInline, silent: boolean): boolean {
  const start = state.pos
  if (state.src.charCodeAt(start) !== 0x5c /* \ */) return false
  const open = state.src.charCodeAt(start + 1)
  if (open !== 0x28 /* ( */ && open !== 0x5b /* [ */) return false

  const src = state.src.slice(0, state.posMax)
  const lineEnd = src.indexOf('\n', start)
  const end = findBracketClose(lineEnd === -1 ? src : src.slice(0, lineEnd), start + 2, open === 0x28 ? 0x29 : 0x5d)
  if (end === -1) return false

  const content = src.slice(start + 2, end)
  if (!isBracketMath(content)) return false
  // `\[text\](url)` keeps a link from forming; it isn't math.
  if (open === 0x5b && src.charCodeAt(end + 2) === 0x28 /* ( */) return false

  if (!silent) {
    const token = state.push('math_inline', 'math', 0)
    token.content = content
    token.markup = open === 0x28 ? '\\(' : '\\['
    if (open === 0x5b) token.meta = { display: true }
  }

  state.pos = end + 2
  return true
}

/**
 * markdown-it plugin for display math between `\[` and `\]` lines
 */
function mathBlockBracketRule(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const start = state.bMarks[startLine] + state.tShift[startLine]
  const max = state.eMarks[startLine]

  if (state.src.charCodeAt(start) !== 0x5c /* \ */) return false
  if (state.src.charCodeAt(start + 1) !== 0x5b /* [ */) return false

  const lines = [state.src.slice(start + 2, max)]
  let line = startLine
  let end = findBracketClose(lines[0], 0, 0x5d)

  while (end === -1) {
    line++
    if (line >= endLine) return false
    const lineStart = state.bMarks[line] + state.tShift[line]
    const lineMax = state.eMarks[line]
    // TeX doesn't allow a blank line in display math, so `\[` isn't math here.
    if (lineStart >= lineMax || state.sCount[line] < state.blkIndent) return false
    lines.push(state.src.slice(lineStart, lineMax))
    end = findBracketClose(lines[lines.length - 1], 0, 0x5d)
  }

  const last = lines[lines.length - 1]
  // Text after `\]` makes this a paragraph, where the inline rule applies.
  if (last.slice(end + 2).trim() !== '') return false
  lines[lines.length - 1] = last.slice(0, end)

  if (lines[0].trim() === '') lines.shift()
  if (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
  const content = lines.join('\n')
  if (!isBracketMath(content)) return false

  if (silent) return true

  const token = state.push('math_block', 'div', 0)
  token.content = content
  token.markup = '\\['
  token.block = true
  token.map = [startLine, line + 1]

  state.line = line + 1
  return true
}

function markdownItMath(md: MarkdownExit, config: MathConfig = {}) {
  // Inline `$$...$$` must run before `$...$`.
  md.inline.ruler.before('escape', 'math_inline_display', (state, silent) =>
    mathInlineDisplayRule(state, silent, config)
  )

  md.inline.ruler.before('escape', 'math_inline', (state, silent) => mathInlineRule(state, silent, config))

  md.block.ruler.before('fence', 'math_block', mathBlockRule, {
    alt: ['paragraph', 'reference', 'blockquote', 'list'],
  })

  if (config.brackets) {
    // Before `escape`, which would otherwise read `\(` and `\[` as literal brackets.
    md.inline.ruler.before('escape', 'math_inline_bracket', mathInlineBracketRule)
    md.block.ruler.before('fence', 'math_block_bracket', mathBlockBracketRule, {
      alt: ['paragraph', 'reference', 'blockquote', 'list'],
    })
  }
}

/**
 * Tokenizes inline (`$...$`) and display (`$$...$$`) math expressions into
 * `math` AST nodes. Pass `{ brackets: true }` to also match `\(...\)` and `\[...\]`.
 *
 * @example
 * ```ts
 * import math from '@comark/plugin-katex'
 * import { parseMarkdown } from 'comark'
 *
 * const result = await parseMarkdown('Inline $x^2$ and display $$E = mc^2$$', {
 *   plugins: [math()]
 * })
 * ```
 */
export default defineComarkPlugin((config: MathConfig = {}) => ({
  name: 'math',
  markdownItPlugins: [((md: MarkdownExit) => markdownItMath(md, config)) as unknown as MarkdownItPlugin],
  autoClose: config.brackets ? { bracketMath: true } : undefined,
}))
