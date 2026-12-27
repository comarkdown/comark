import type { NodeRenderData, State, Context, RendererOptions, FlowOptions } from 'comark/render'
import type { ElementNode, Node, MarkdownDocument, ConditionalNodeHandler, CreateContext, NodeHandler } from 'comark'
import { escapeHtml, pascalCase } from '../../utils/index.ts'
import { isInlineComponentBoundary } from '../component-boundary.ts'
import { resolveAttributes } from './html-attributes.ts'
import { applyNodeTransforms } from './transform-node.ts'

function findHandler(ctx: Context, node: ElementNode): NodeHandler | undefined {
  const name = node[0] as string
  // Own-property lookups only: the handler maps are plain objects, so a node
  // named `constructor`/`__proto__`/... would otherwise resolve through the
  // prototype chain (XSS / render crash from untrusted markdown).
  const userHandler =
    (Object.hasOwn(ctx.handlers, name) ? ctx.handlers[name] : undefined) ||
    (Object.hasOwn(ctx.handlers, pascalCase(name)) ? ctx.handlers[pascalCase(name)] : undefined)

  if (typeof userHandler === 'function') {
    return userHandler
  }

  for (const handler of ctx.conditionalHandlers) {
    if (handler?.match(node)) {
      return handler.handler
    }
  }

  return userHandler
}

// The tree node each `transformNode` copy was made from.
const sourceNodes = new WeakMap<ElementNode, ElementNode>()

/**
 * The tree node `node` was rendered from: handlers get a copy when a
 * `transformNode` hook changed it, and only the original is in its parent.
 */
export function sourceNode(node: ElementNode): ElementNode {
  return sourceNodes.get(node) ?? node
}

/** Characters a text node cannot carry into HTML as they are. */
const HTML_TEXT_RE = /[&<>]/g
const HTML_TEXT_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }

/**
 * Escape the content of a text node for HTML. Unlike {@link escapeHtml}, a complete
 * character reference is escaped as well, because the parser has already decoded the
 * references of the source, so every `&` left in a text node is a literal ampersand.
 */
function escapeHtmlText(text: string): string {
  return text.replace(HTML_TEXT_RE, (char) => HTML_TEXT_ESCAPES[char]!)
}

/**
 * Render a single node. When `atLineStart` is true, leading block markers in
 * text nodes are escaped. Unless `last` says nothing follows, a tag opener a text
 * node ends with is escaped too. A loop over a parent's children passes `first`
 * and the `next` sibling, which place the Unicode spaces a text node writes as
 * character references (see {@link encodeEdgeSpaces}).
 */
export async function one(
  node: Node,
  state: State,
  parent?: ElementNode,
  atLineStart = false,
  last = false,
  first?: boolean,
  next?: Node
): Promise<string> {
  if (typeof node === 'string') {
    const beforeSibling = !last
    if (state.context.html) {
      // The text of a raw HTML block is its markup, so its ampersands are left as they are.
      // Everywhere else the text is the content, where `&` is a literal ampersand.
      if (parent?.[1].$?.html === 1) {
        return escapeHtml(node, { '&': undefined, '"': undefined })
      }
      return escapeHtmlText(node)
    }
    // The content of a raw HTML block is copied verbatim on parse, so markdown
    // syntax inside it must not be escaped (inline HTML, `$.block === 0`, has
    // its markdown parsed into children and is escaped normally).
    if (parent?.[1].$?.html === 1 && parent[1].$?.block === 1) {
      return state.context.rawHtmlText === 'verbatim' ? node : escapeRawHtmlText(node, String(parent[0]), beforeSibling)
    }
    let leading = false
    let trailing = false
    let keepLast = false
    if (state.context.unicodeSpaces !== 'raw') {
      // Handlers trim only the start of the first child and the end of the last
      // one. Without a parent both edges count; with a parent but no `first`,
      // the position is unknown and only `last` places an edge.
      leading = first ?? !parent
      trailing = !parent || last
      // A space-only first child touches its next sibling, and a reference before
      // an inline component (`&nbsp;:badge`) hides the boundary the component needs.
      keepLast = leading && !last && Array.isArray(next) && isInlineComponentNode(next as ElementNode, state)
    }
    return escapeTextNode(node, atLineStart, beforeSibling, leading, trailing, keepLast)
  }

  if (node[0] === null) {
    return await state.handlers.comment(node as unknown as ElementNode, state, parent)
  }

  // Scope `renderData.props` to the current element's resolved attributes so
  // nested bindings like `:prop="props.x"` resolve against the enclosing
  // element's values, regardless of which handler (html / ansi / user) runs.
  // Elements with no attributes (e.g. an auto-generated `<p>` wrapper) must
  // NOT shadow the parent's scope, otherwise `{{ props.* }}` inside them would
  // resolve to nothing. The check uses the raw attributes, because resolving
  // can drop all of them and the parent's props must not leak back in.
  const prevRenderData = state.renderData
  const transforms = state.context.transformNode as RendererOptions['transformNode']
  if (state.renderData && node[1]) {
    let hasOwnAttrs = false
    for (const key in node[1]) {
      if (key !== '$') {
        hasOwnAttrs = true
        break
      }
    }
    if (hasOwnAttrs || transforms) {
      const ownAttrs = node[1] as Record<string, unknown>
      let props = hasOwnAttrs ? resolveAttributes(ownAttrs, prevRenderData, { tag: node[0] }) : {}
      if (transforms) {
        // Hooks get the same props as in the Vue/React/Svelte/Angular renderers
        // (`:` stripped, values JSON-parsed), so one hook works in every renderer.
        // String handlers still render from the raw attributes unless a hook
        // returns new props, which keeps the output of untouched nodes unchanged.
        const hookProps = hasOwnAttrs
          ? resolveAttributes(ownAttrs, prevRenderData, { parseJson: true, tag: node[0] })
          : props
        const transformed = applyNodeTransforms(transforms, node, hookProps, prevRenderData, parent)
        if (transformed) {
          // Handlers read the tag and attributes from the node, so render a copy
          // that carries the transform's result. New props are already resolved.
          let attrs = node[1]
          if (transformed.props !== hookProps) {
            attrs = { ...transformed.props }
            if (node[1].$) attrs.$ = node[1].$
            hasOwnAttrs = true
            props = transformed.props
          }
          const copy: ElementNode = [transformed.tag, attrs, ...(node.slice(2) as Node[])]
          sourceNodes.set(copy, node)
          node = copy
        }
      }
      if (hasOwnAttrs) state.renderData = { ...prevRenderData, props }
    }
  }

  try {
    const userHandler = findHandler(state.context, node)
    if (userHandler) {
      return await userHandler(node, state, parent)
    }

    if (state.context.html || node[1].$?.html === 1) {
      return await state.handlers.html(node, state, parent)
    }

    // Fallback to default handlers (own-property lookup; see findHandler).
    const nodeName = node[0] as string
    const nodeHandler = Object.hasOwn(state.handlers, nodeName) ? state.handlers[nodeName] : undefined
    if (nodeHandler) {
      return await nodeHandler(node, state, parent)
    }

    return state.context.format === 'markdown/comark'
      ? await state.handlers.mdc(node, state, parent)
      : await state.handlers.html(node, state, parent)
  } finally {
    state.renderData = prevRenderData
  }
}

export async function flow(
  node: ElementNode,
  state: State,
  parent?: ElementNode,
  options?: FlowOptions
): Promise<string> {
  const children = node.slice(2) as Node[]
  const atLineStart = options?.atLineStart === true
  let result = ''
  for (let i = 0; i < children.length; i++) {
    const lineStart = atLineStart && (result === '' || result.endsWith('\n'))
    result += await one(
      children[i],
      state,
      parent || node,
      lineStart,
      i === children.length - 1,
      i === 0,
      children[i + 1]
    )
  }
  return result
}

// Output ends at a line start when everything after the last newline is whitespace, so
// whitespace-only children never hide a following block marker. `before` is the state
// before `chunk` was appended; only the chunk is scanned, so a run of children stays linear.
function endsAtLineStart(chunk: string, before: boolean): boolean {
  for (let i = chunk.length - 1; i >= 0; i--) {
    const code = chunk.charCodeAt(i)
    if (code === 10 /* \n */) return true
    if (code !== 32 && code !== 9 && code !== 13 && code !== 12) return false
  }
  return before
}

/**
 * Drop up to three leading spaces before a block marker so {@link escapeLeadingBlock}
 * sees it. The final render trims leading whitespace, which would otherwise expose a
 * heading or list marker the escape step skipped because of the indentation.
 */
function dedentLeadingMarker(text: string): string {
  let i = 0
  while (i < 3 && text.charCodeAt(i) === 32 /* space */) i++
  if (i === 0) return text
  const rest = text.slice(i)
  return escapeLeadingBlock(rest) === rest ? text : rest
}

/**
 * Render the children of a node whose tag is not a valid element name, without the tag.
 * Children go through {@link one}, so nested elements keep their transforms and props
 * scope. Markup cannot form across a child boundary: adjacent strings are merged and
 * escaped as one, and no child is marked `last`, since the fallback is transparent and
 * its parent's next sibling follows it (a wrapper ending in `<im` + `g src=x ...>`). Merging also
 * escapes a block marker split across strings (`'1'`, `'. title'`), and indentation
 * before a marker at a line start is dropped so the escape survives the final trim.
 */
export async function fallbackChildren(children: readonly Node[], state: State, parent?: ElementNode): Promise<string> {
  let result = ''
  let lineStart = true
  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    let out: string
    if (typeof child === 'string') {
      let text = child
      while (i + 1 < children.length && typeof children[i + 1] === 'string') {
        text += children[++i] as string
      }
      const atStart = !state.context.html && lineStart
      out = await one(atStart ? dedentLeadingMarker(text) : text, state, parent, atStart)
    } else {
      out = await one(child, state, parent)
    }
    result += out
    lineStart = endsAtLineStart(out, lineStart)
  }
  return result
}

export function createState(defaultHandlers: Record<string, NodeHandler>, ctx: Partial<CreateContext> = {}): State {
  const conditionalHandlers: ConditionalNodeHandler[] = []
  const handlers = {} as Record<string, NodeHandler>

  for (const [key, value] of Object.entries(ctx.handlers || {})) {
    if (typeof value === 'function') {
      handlers[key] = value
    } else {
      conditionalHandlers.push(value)
    }
  }

  const context = {
    ...ctx,
    blockSeparator: ctx.blockSeparator || '\n\n',
    format: ctx.format || 'markdown/comark',
    handlers,
    conditionalHandlers,
    blockAttributesStyle: ctx.blockAttributesStyle || 'codeblock',
    html: ctx.format === 'text/html',
  } as Context

  const tree = ctx.tree as MarkdownDocument | undefined
  const renderData: NodeRenderData = {
    frontmatter: (tree?.frontmatter || {}) as Record<string, unknown>,
    meta: (tree?.meta || {}) as Record<string, unknown>,
    data: (ctx.data || {}) as Record<string, unknown>,
    props: {} as Record<string, unknown>,
  }
  const state = {
    handlers: defaultHandlers,
    context,
    one,
    flow,
    data: ctx.data || {},
    renderData,
    render: async (input: Node[] | ElementNode) => {
      if (Array.isArray(input) && typeof input[0] === 'string' && input.length > 1) {
        return state.one(input as ElementNode, state)
      }

      let result = ''
      const nodes = input as Node[]
      for (let i = 0; i < nodes.length; i++) {
        const lineStart = result === '' || result.endsWith('\n')
        result += await state.one(nodes[i], state, undefined, lineStart, i === nodes.length - 1, i === 0, nodes[i + 1])
      }
      return result
    },
    applyContext: (edit: Record<string, unknown>) => {
      const revert = {} as Record<string, unknown>

      for (const [key, value] of Object.entries(edit)) {
        revert[key] = context[key]
        context[key] = value
      }

      return revert
    },
  }

  return state
}

// Characters that can start an inline markdown construct anywhere on a line:
// `\` (escape), `` ` `` (code span), `*`/`_` (emphasis), `<` (raw HTML /
// autolink), `&` (character reference), `~` (strikethrough), `[`/`]`
// (link/image), plus the Comark markers `:` (inline component) and `{`
// (attribute block). The colon lookahead requires a following ASCII letter.
// `\` is included so a literal backslash is preserved instead of merging
// with a following escape.
const inlineSyntax = /[\\`*_<&~[\]{]|:(?=[a-zA-Z])/g

// Elements whose content the HTML tokenizer reads as text: only the matching
// end tag can end it, so nothing else inside is markup. `textarea` (RCDATA)
// decodes entities, so its end tag is escaped as `&lt;/`; `script` / `style`
// (raw text) do not, so `<\/`, the form scripts use inside strings.
const TEXT_ONLY_TAGS: Record<string, string> = { script: '<\\/', style: '<\\/', textarea: '&lt;/' }

/**
 * Escape a text node inside a raw HTML block for markdown output.
 *
 * Renderers that read the block as raw HTML (CommonMark, GitHub, markdown-it)
 * parse any tag in it, so a text node such as `<svg onload=...>`, which the
 * parser kept as text, must not come back as markup. Only a `<` that would
 * start a tag is escaped, as `&lt;`, which reads back as the same character.
 * Markdown syntax and existing entities are kept, like the HTML renderer does.
 * In `<script>` / `<style>` / `<textarea>`, only an end tag can break out, so
 * only `</` before the element's own name is escaped.
 */
function escapeRawHtmlText(text: string, tag: string, beforeSibling: boolean): string {
  if (!text.includes('<')) return text

  const lowerTag = tag.toLowerCase()
  const closerEscape = Object.hasOwn(TEXT_ONLY_TAGS, lowerTag) ? TEXT_ONLY_TAGS[lowerTag] : undefined
  if (closerEscape) {
    const lower = text.toLowerCase()
    const closer = `</${lowerTag}`
    let result = ''
    let last = 0
    for (let index = lower.indexOf(closer); index !== -1; index = lower.indexOf(closer, last)) {
      result += text.slice(last, index) + closerEscape
      last = index + 2
    }
    return result + text.slice(last)
  }

  let result = ''
  let last = 0
  for (let index = text.indexOf('<'); index !== -1; index = text.indexOf('<', index + 1)) {
    const next = text.charCodeAt(index + 1)
    // A trailing `<` can open a tag with the next sibling's text.
    const startsTag =
      (beforeSibling && index + 1 === text.length) ||
      (next >= 65 && next <= 90) /* A-Z */ ||
      (next >= 97 && next <= 122) /* a-z */ ||
      next === 33 /* ! */ ||
      next === 47 /* / */ ||
      next === 63 /* ? */
    if (startsTag) {
      result += text.slice(last, index) + '&lt;'
      last = index + 1
    }
  }
  return result + text.slice(last)
}

/**
 * Escape characters in a markdown text node that would otherwise be
 * misinterpreted as markdown syntax on a subsequent parse, so the node
 * round-trips as literal text.
 *
 * Inline constructs are recognised anywhere, so their characters are escaped
 * wherever they appear. Block constructs (headings, blockquotes, lists,
 * thematic breaks, setext underlines) are only recognised at the start of a
 * line, so their markers are escaped on the first line only when the node
 * begins one (`atLineStart`) and on every line following an embedded newline.
 */
function escapeTextNode(
  text: string,
  atLineStart: boolean,
  beforeSibling: boolean,
  leading: boolean,
  trailing: boolean,
  keepLast: boolean
): string {
  const escaped = encodeEdgeSpaces(
    escapeInline(text, beforeSibling ? trailingTagOpener(text) : -1),
    leading,
    trailing,
    keepLast
  )

  if (!atLineStart && !escaped.includes('\n')) {
    return escaped
  }

  return escaped
    .split('\n')
    .map((line, index) => (index > 0 || atLineStart ? escapeLeadingBlock(line) : line))
    .join('\n')
}

/** Unicode characters that `String.prototype.trim()` removes but Markdown keeps as text. */
function isEdgeSpaceCode(code: number): boolean {
  return (
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  )
}

/** ASCII whitespace `trim()` removes, which Markdown trims as well. */
function isAsciiSpaceCode(code: number): boolean {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d)
}

/** Whether `node` renders as a bare inline component (`:name`), which needs a boundary before it. */
function isInlineComponentNode(node: ElementNode, state: State): boolean {
  const tag = node[0]
  return (
    typeof tag === 'string' &&
    state.context.format === 'markdown/comark' &&
    node[1]?.$?.html !== 1 &&
    !Object.hasOwn(state.handlers, tag)
  )
}

/**
 * Write the Unicode spaces at the trimmed edges of a text node as character references.
 * Handlers trim their content (paragraphs, emphasis, list items, the document),
 * and `trim()` also strips U+00A0 and the other Unicode spaces, so `&nbsp;x`
 * came back as `x` and a `&nbsp;` spacer paragraph disappeared. The edge is
 * what `trim()` would remove, so a run that mixes ASCII and Unicode spaces
 * (` \u00a0x`) is covered too; the ASCII characters stay as they are. Only the
 * `leading` and `trailing` edges are rewritten, so spaces next to an inline
 * sibling stay raw. With `keepLast`, the last character of a space-only node
 * stays raw for the sibling that follows it.
 */
function encodeEdgeSpaces(text: string, leading: boolean, trailing: boolean, keepLast: boolean): string {
  let start = 0
  let unicode = false
  if (leading) {
    for (; start < text.length; start++) {
      const code = text.charCodeAt(start)
      if (isEdgeSpaceCode(code)) unicode = true
      else if (!isAsciiSpaceCode(code)) break
    }
  }
  let end = text.length
  if (trailing) {
    for (; end > start; end--) {
      const code = text.charCodeAt(end - 1)
      if (isEdgeSpaceCode(code)) unicode = true
      else if (!isAsciiSpaceCode(code)) break
    }
  }
  if (!unicode) return text
  if (keepLast && start === text.length) {
    return encodeSpaceRun(text.slice(0, -1)) + text.slice(-1)
  }
  return encodeSpaceRun(text.slice(0, start)) + text.slice(start, end) + encodeSpaceRun(text.slice(end))
}

function encodeSpaceRun(run: string): string {
  let out = ''
  for (let i = 0; i < run.length; i++) {
    const code = run.charCodeAt(i)
    if (!isEdgeSpaceCode(code)) out += run[i]
    else out += code === 0xa0 ? '&nbsp;' : `&#x${code.toString(16).toUpperCase()};`
  }
  return out
}

function isAlphaNumeric(char: string | undefined): boolean {
  return char !== undefined && /[a-zA-Z0-9]/.test(char)
}

/**
 * Build the index of the next `needle` from every position in `source`
 * (-1 when none). One backwards pass, so per-position lookups are O(1).
 */
function buildNextIndex(source: string, charCode: number): Int32Array {
  const next = new Int32Array(source.length + 1)
  let last = -1
  next[source.length] = -1
  for (let i = source.length - 1; i >= 0; i--) {
    if (source.charCodeAt(i) === charCode) last = i
    next[i] = last
  }
  return next
}

// Sticky, so it matches at `lastIndex` without slicing the node per `<`
const OPEN_TAG_START = /<\/?[a-z][a-z0-9-]*[\s/]/iy

/**
 * Index of a `<` that opens a tag the text ends inside (`<`, `</`, `<im`), or -1. Such
 * an opener can join the next sibling's text into a tag (`<im` + `g src=x ...>`).
 */
function trailingTagOpener(text: string): number {
  let i = text.length - 1
  while (i >= 0 && isTagNameCode(text.charCodeAt(i))) i--
  const nameStart = i + 1
  if (i >= 0 && text.charCodeAt(i) === 47 /* / */) i--
  if (i < 0 || text.charCodeAt(i) !== 60 /* < */) return -1
  if (nameStart < text.length) {
    const first = text.charCodeAt(nameStart)
    if (!((first >= 65 && first <= 90) || (first >= 97 && first <= 122))) return -1
  }
  return i
}

function isTagNameCode(code: number): boolean {
  return (
    (code >= 65 && code <= 90) /* A-Z */ ||
    (code >= 97 && code <= 122) /* a-z */ ||
    (code >= 48 && code <= 57) /* 0-9 */ ||
    code === 45 /* - */
  )
}

/**
 * Escape inline syntax characters. `_`, `<` and `&` only start a construct in
 * specific positions, so they are left alone otherwise to avoid mangling
 * ordinary prose like `snake_case`, `a < b` or `AT&T`. `trailingOpener` is the
 * index of a {@link trailingTagOpener} to escape, or -1.
 */
function escapeInline(text: string, trailingOpener: number): string {
  // Lazily-built next-`>` index: the tag-likeness check below must not
  // rescan the remainder of the node for every `<` (quadratic on long runs
  // of `<` without a closing `>`).
  let nextGt: Int32Array | undefined

  return text.replace(inlineSyntax, (char, offset: number, source: string) => {
    // `_` only opens emphasis at a word boundary, never between alphanumerics.
    if (char === '_' && isAlphaNumeric(source[offset - 1]) && isAlphaNumeric(source[offset + 1])) {
      return char
    }
    // `<` only starts raw HTML / an autolink when followed by a letter, `!`, `?`, or `/`
    // with a `>` somewhere after; comparisons like `a < b` stay unescaped.
    if (char === '<') {
      if (offset === trailingOpener) return `\\${char}`
      const next = source.charCodeAt(offset + 1)
      const tagStart =
        (next >= 65 && next <= 90) /* A-Z */ ||
        (next >= 97 && next <= 122) /* a-z */ ||
        next === 33 /* ! */ ||
        next === 63 /* ? */ ||
        next === 47 /* / */
      if (!tagStart) {
        return char
      }
      nextGt ??= buildNextIndex(source, 62 /* > */)
      if (nextGt[offset + 1] === -1) {
        // No `>` in this node, but it may come from a later sibling:
        // `x <img src="data:...,` then `<svg>` then `">`. Escape a `<` that
        // opens a tag name followed by whitespace or `/`, as an attribute or
        // self-close would; a bare `<b` or `a<b` stays prose.
        OPEN_TAG_START.lastIndex = offset
        if (!OPEN_TAG_START.test(source)) return char
      }
      return `\\${char}`
    }
    // `&` only starts a character reference when it forms an entity.
    if (char === '&' && !/^&#?[a-zA-Z0-9]+;/.test(source.slice(offset))) {
      return char
    }
    if (char === ':') {
      if (isInlineComponentBoundary(source[offset - 1])) {
        return `\\${char}`
      }
      return char
    }
    // `{` only opens an attribute block when followed by a props-start
    // character; `{{` (mustache) and `${` (template) never match.
    if (char === '{') {
      const prev = source[offset - 1]
      if (prev === '{' || prev === '$') {
        return char
      }
      if (/^\{[ \t]{0,3}[.#:a-zA-Z_]/.test(source.slice(offset, offset + 6))) {
        return `\\${char}`
      }
      return char
    }
    return `\\${char}`
  })
}

/**
 * Escape a leading block marker so a text node that begins a line doesn't
 * round-trip into a heading, blockquote, list, thematic break or setext
 * heading. `*`, `_` and `~` based markers are already handled by
 * {@link escapeInline}; only the block-exclusive markers remain here.
 */
export function escapeLeadingBlock(line: string): string {
  // ATX heading: 1-6 `#` followed by a space/tab or the end of the line.
  if (/^#{1,6}([ \t]|$)/.test(line)) return `\\${line}`
  // Blockquote: `>` (a following space is optional).
  if (line[0] === '>') return `\\${line}`
  // Ordered list: digits then `.`/`)` followed by a space/tab or end of line.
  const ordered = /^(\d{1,9})[.)]([ \t]|$)/.exec(line)
  if (ordered) return `${ordered[1]}\\${line.slice(ordered[1].length)}`
  // Bullet, thematic break or setext underline made of `-`.
  if (/^-([ \t-]|$)/.test(line)) return `\\${line}`
  // Bullet with `+`.
  if (/^\+([ \t]|$)/.test(line)) return `\\${line}`
  // Setext underline made of `=`.
  if (/^=+[ \t]*$/.test(line)) return `\\${line}`
  // Comark block component / component fence: any run of leading colons
  // (`:name`, `::name`, or a bare `::` fence close).
  if (line[0] === ':') return `\\${line}`
  return line
}
