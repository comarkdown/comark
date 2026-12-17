import type { MarkdownExit, Token } from 'markdown-exit/core'
import type { ElementNode, MarkdownItPlugin, State } from 'comark'
import { defineComarkPlugin } from 'comark'

/** A json-render spec: a flat `elements` map entered at `root`. */
export interface JsonRenderSpec {
  root: string
  elements: Record<string, Record<string, unknown>>
  [key: string]: unknown
}

export interface JsonRenderOptions {
  /**
   * Fence languages turned into `json-render` nodes.
   * `spec` is the fence json-render's own `catalog.prompt({ mode: 'inline' })` asks models for.
   * @default ['spec']
   */
  languages?: string[]
}

export interface ParseJsonRenderSpecOptions {
  /**
   * The body is still streaming: an incomplete last SpecStream line is skipped and a
   * half-streamed JSON object is closed before it is parsed.
   * @default false
   */
  streaming?: boolean
}

/** One RFC 6902 JSON Patch operation, as written on each line of a json-render SpecStream. */
interface SpecStreamPatch {
  op: 'add' | 'replace' | 'remove' | 'move' | 'copy' | 'test'
  path: string
  value?: unknown
  from?: string
}

const DEFAULT_LANGUAGES = ['spec']
const PATCH_OPS = new Set(['add', 'replace', 'remove', 'move', 'copy', 'test'])
// Pointer segments that would reach `Object.prototype` (or a constructor) instead of data.
const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype'])
const ARRAY_INDEX_RE = /^(?:0|[1-9]\d*)$/
// Values `copy` may create in one fence: copying a value into itself doubles it, so a few lines
// could otherwise allocate millions of nodes. Far above what any real spec copies.
const MAX_COPIED_VALUES = 50_000
const MAX_COPY_DEPTH = 256
const JSON_LITERAL_RE = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/

// `Object.hasOwn` needs ES2022, and apps may type-check this source against ES2020.
function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function tryParseJson(source: string): { value: unknown } | undefined {
  try {
    return { value: JSON.parse(source) }
  } catch {
    return undefined
  }
}

/**
 * Parses a fence body into a json-render spec; `undefined` when it is not a spec.
 *
 * The body is either a JSON spec, the single-element shorthand (`{ "type": ... }`, wrapped in a
 * full spec), or a SpecStream: one RFC 6902 JSON Patch per line, as json-render streams specs.
 * With `streaming`, an incomplete last SpecStream line is skipped and a half-streamed JSON object
 * is closed, so a spec renders while it streams. Validating the spec is left to json-render.
 */
export function parseJsonRenderSpec(
  source: string,
  options: ParseJsonRenderSpecOptions = {}
): JsonRenderSpec | undefined {
  const streaming = options.streaming === true
  const parsed = tryParseJson(source)
  if (parsed) {
    const spec = normalizeSpec(parsed.value)
    if (spec) return spec
  }

  const stream = compileSpecStream(source, streaming)
  if (stream !== null) return stream

  // A JSON object that has not finished streaming yet.
  if (!streaming || parsed || source.trimStart()[0] !== '{') return undefined
  const healed = healPartialJson(source)
  const value = healed === undefined ? undefined : tryParseJson(healed)?.value
  return value === undefined ? undefined : normalizePartialSpec(value)
}

/** A complete JSON spec, or the single-element shorthand wrapped in one. */
function normalizeSpec(value: unknown): JsonRenderSpec | undefined {
  if (!isPlainObject(value)) return undefined
  if (typeof value.root === 'string') {
    const elements: Record<string, Record<string, unknown>> = {}
    if (isPlainObject(value.elements)) {
      for (const [key, element] of Object.entries(value.elements)) {
        // json-render reads `element.props` without a default.
        defineEntry(
          elements,
          key,
          isPlainObject(element) && element.props === undefined ? { ...element, props: {} } : element
        )
      }
    }
    return { ...value, root: value.root, elements }
  }
  if (typeof value.type !== 'string') return undefined
  return { root: 'root', elements: { root: { props: {}, ...value } } }
}

/** A spec healed from half-streamed JSON: elements still missing their `type` are left out. */
function normalizePartialSpec(value: unknown): JsonRenderSpec | undefined {
  if (!isPlainObject(value)) return undefined
  if (typeof value.root === 'string' && value.root.length > 0) {
    const elements: Record<string, Record<string, unknown>> = {}
    if (isPlainObject(value.elements)) {
      for (const [key, element] of Object.entries(value.elements)) {
        if (!isPlainObject(element) || typeof element.type !== 'string') continue
        const safe: Record<string, unknown> = { ...element, props: isPlainObject(element.props) ? element.props : {} }
        if ('children' in element) {
          safe.children = Array.isArray(element.children)
            ? element.children.filter((child) => typeof child === 'string')
            : []
        }
        if ('slots' in element) {
          const slots: Record<string, string[]> = {}
          if (isPlainObject(element.slots)) {
            for (const [name, children] of Object.entries(element.slots)) {
              if (Array.isArray(children)) {
                defineEntry(
                  slots,
                  name,
                  children.filter((child) => typeof child === 'string')
                )
              }
            }
          }
          safe.slots = slots
        }
        defineEntry(elements, key, safe)
      }
    }
    return { ...value, root: value.root, elements }
  }
  if (typeof value.type !== 'string' || value.type.length === 0) return undefined
  const { props, ...element } = value
  return { root: 'root', elements: { root: { props: isPlainObject(props) ? props : {}, ...element } } }
}

/** Sets an own property, even for a `__proto__` key that plain assignment would treat as the prototype. */
function defineEntry(target: Record<string, unknown>, key: string, value: unknown) {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

// #region SpecStream

function isSpecStreamPatch(value: unknown): value is SpecStreamPatch {
  if (!isPlainObject(value) || typeof value.op !== 'string' || !PATCH_OPS.has(value.op)) return false
  if (typeof value.path !== 'string') return false
  return (value.op !== 'move' && value.op !== 'copy') || typeof value.from === 'string'
}

/**
 * Compiles a SpecStream (one JSON Patch per line) onto `{ root: '', elements: {} }`.
 * `null` when the body is not a SpecStream or compiles to no `root`.
 */
function compileSpecStream(source: string, streaming: boolean): JsonRenderSpec | null {
  const lines = source.split('\n')
  // Drop trailing blank lines so the last line is the one still streaming.
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop()

  const patches: SpecStreamPatch[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim()
    if (line === '' || line.startsWith('//')) continue
    const patch = tryParseJson(line)?.value
    if (isSpecStreamPatch(patch)) {
      patches.push(patch)
      continue
    }
    // The last line of a streaming fence may not have finished yet.
    if (streaming && i === lines.length - 1) break
    return null
  }
  if (patches.length === 0) return null

  let doc: Record<string, unknown> = { root: '', elements: {} }
  const budget: CopyBudget = { values: MAX_COPIED_VALUES }
  for (const patch of patches) {
    const result = applyPatch(doc, patch, budget)
    if (result === undefined) return null
    doc = result
  }

  if (typeof doc.root !== 'string' || doc.root.length === 0) return null
  const elements: Record<string, Record<string, unknown>> = {}
  if (isPlainObject(doc.elements)) {
    for (const [key, element] of Object.entries(doc.elements)) {
      const safe =
        isPlainObject(element) && typeof element.type === 'string' && element.props === undefined
          ? { ...element, props: {} }
          : element
      defineEntry(elements, key, safe)
    }
  }
  return { ...doc, root: doc.root, elements }
}

/** RFC 6901 pointer segments; `undefined` for a malformed pointer or one reaching a prototype. */
function parsePointer(path: string): string[] | undefined {
  if (path === '') return []
  if (path[0] !== '/') return undefined
  const segments = path
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
  return segments.some((segment) => UNSAFE_SEGMENTS.has(segment)) ? undefined : segments
}

function getAt(doc: unknown, segments: string[]): unknown {
  let current = doc
  for (const segment of segments) {
    if (Array.isArray(current)) {
      if (!ARRAY_INDEX_RE.test(segment)) return undefined
      current = current[Number(segment)]
    } else if (isPlainObject(current) && hasOwn(current, segment)) {
      current = current[segment]
    } else {
      return undefined
    }
  }
  return current
}

/** A container `parentOf()` would create for the segment after it, before it exists. */
const NEW_ARRAY = Symbol('new array')
const NEW_OBJECT = Symbol('new object')

/**
 * Whether `addAt()` would write the value, checked without changing the document, so a patch
 * that cannot apply leaves no parents behind.
 */
function canAddAt(doc: Record<string, unknown>, segments: string[], replace: boolean): boolean {
  let current: unknown = doc
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i]!
    const next = segments[i + 1]!
    const created = next === '-' || ARRAY_INDEX_RE.test(next) ? NEW_ARRAY : NEW_OBJECT
    if (current === NEW_OBJECT) {
      current = created
      continue
    }
    let child: unknown
    if (current === NEW_ARRAY || Array.isArray(current)) {
      const length = current === NEW_ARRAY ? 0 : (current as unknown[]).length
      if (!ARRAY_INDEX_RE.test(segment) || Number(segment) > length) return false
      child = current === NEW_ARRAY ? undefined : (current as unknown[])[Number(segment)]
    } else if (isPlainObject(current)) {
      child = hasOwn(current, segment) ? current[segment] : undefined
    } else {
      return false
    }
    current = typeof child === 'object' && child !== null ? child : created
  }
  const last = segments[segments.length - 1]!
  if (current === NEW_OBJECT || isPlainObject(current)) return true
  if (current !== NEW_ARRAY && !Array.isArray(current)) return false
  const length = current === NEW_ARRAY ? 0 : (current as unknown[]).length
  if (last === '-') return !replace
  return ARRAY_INDEX_RE.test(last) && (replace ? Number(last) < length : Number(last) <= length)
}

/** The container holding the last segment, creating missing (or `null`) parents on the way. */
function parentOf(doc: Record<string, unknown>, segments: string[]): unknown {
  let current: unknown = doc
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i]!
    const next = segments[i + 1]!
    const empty = () => (next === '-' || ARRAY_INDEX_RE.test(next) ? [] : {})
    if (Array.isArray(current)) {
      const index = Number(segment)
      if (typeof current[index] !== 'object' || current[index] === null) current[index] = empty()
      current = current[index]
    } else {
      const parent = current as Record<string, unknown>
      if (!hasOwn(parent, segment) || typeof parent[segment] !== 'object' || parent[segment] === null) {
        defineEntry(parent, segment, empty())
      }
      current = parent[segment]
    }
  }
  return current
}

/** Writes the value; `false`, with the document unchanged, when the path cannot hold it. */
function addAt(doc: Record<string, unknown>, segments: string[], value: unknown, replace: boolean): boolean {
  if (!canAddAt(doc, segments, replace)) return false
  const parent = parentOf(doc, segments)
  const last = segments[segments.length - 1]!
  if (Array.isArray(parent)) {
    if (last === '-') parent.push(value)
    else parent.splice(Number(last), replace ? 1 : 0, value)
  } else {
    defineEntry(parent as Record<string, unknown>, last, value)
  }
  return true
}

function removeAt(doc: Record<string, unknown>, segments: string[]) {
  const parent = getAt(doc, segments.slice(0, -1))
  const last = segments[segments.length - 1]!
  if (Array.isArray(parent)) {
    if (ARRAY_INDEX_RE.test(last) && Number(last) < parent.length) parent.splice(Number(last), 1)
  } else if (isPlainObject(parent)) {
    delete parent[last]
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => deepEqual(item, b[i]))
  if (!isPlainObject(a) || !isPlainObject(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => hasOwn(b, key) && deepEqual(a[key], b[key]))
}

/** Values `copy` may still create while one SpecStream compiles. */
interface CopyBudget {
  values: number
}

const OVER_BUDGET = Symbol('over budget')

/** Deep copy that stops, before allocating more, once the budget or the depth limit runs out. */
function cloneWithin(value: unknown, budget: CopyBudget, depth = 0): unknown {
  if (--budget.values < 0 || depth > MAX_COPY_DEPTH) return OVER_BUDGET
  if (Array.isArray(value)) {
    const copy: unknown[] = []
    for (const item of value) {
      const itemCopy = cloneWithin(item, budget, depth + 1)
      if (itemCopy === OVER_BUDGET) return OVER_BUDGET
      copy.push(itemCopy)
    }
    return copy
  }
  if (isPlainObject(value)) {
    const copy: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      const itemCopy = cloneWithin(item, budget, depth + 1)
      if (itemCopy === OVER_BUDGET) return OVER_BUDGET
      defineEntry(copy, key, itemCopy)
    }
    return copy
  }
  return value
}

const samePointer = (a: string[], b: string[]) => a.length === b.length && a.every((segment, i) => segment === b[i])

/**
 * Applies one patch in place, as `@json-render/core` does: missing parents are created and a
 * patch on a path that cannot exist is skipped, leaving the document unchanged. Returns the
 * document (replaced by a patch on the root path), or `undefined` when a `test` fails or
 * `copy` runs out of budget.
 */
function applyPatch(
  doc: Record<string, unknown>,
  patch: SpecStreamPatch,
  budget: CopyBudget
): Record<string, unknown> | undefined {
  const segments = parsePointer(patch.path)
  if (!segments) return doc
  if (patch.op === 'test') return deepEqual(getAt(doc, segments), patch.value) ? doc : undefined

  let value = patch.value
  if (patch.op === 'move' || patch.op === 'copy') {
    const from = parsePointer(patch.from!)
    if (!from) return doc
    value = getAt(doc, from)
    if (value === undefined) return doc
    if (patch.op === 'copy') {
      value = cloneWithin(value, budget)
      if (value === OVER_BUDGET) return undefined
    } else {
      // Moving a value onto itself changes nothing, and a value cannot move into itself.
      if (from.length === 0 || samePointer(from, segments)) return doc
      if (from.length < segments.length && from.every((segment, i) => segment === segments[i])) return doc
      return moveAt(doc, from, segments, value)
    }
  }

  if (segments.length === 0) {
    if (patch.op === 'remove') return { root: '', elements: {} }
    return isPlainObject(value) ? value : doc
  }
  if (patch.op === 'remove') removeAt(doc, segments)
  else addAt(doc, segments, value, patch.op === 'replace')
  return doc
}

/**
 * Removes the value at `from` and adds it at `to`, where `to` is read after the removal as RFC 6902
 * says. A destination that cannot hold the value leaves the source where it was.
 */
function moveAt(doc: Record<string, unknown>, from: string[], to: string[], value: unknown): Record<string, unknown> {
  // The value replaces the whole document, so where it came from no longer matters.
  if (to.length === 0) return isPlainObject(value) ? value : doc
  const parent = getAt(doc, from.slice(0, -1))
  if (Array.isArray(parent)) {
    // Removing from an array can shift the destination, so check after removing and put it back.
    const index = Number(from[from.length - 1])
    parent.splice(index, 1)
    if (addAt(doc, to, value, false)) return doc
    parent.splice(index, 0, value)
    return doc
  }
  // Removing an object key cannot change a destination outside it, so check before removing.
  if (!canAddAt(doc, to, false)) return doc
  removeAt(doc, from)
  addAt(doc, to, value, false)
  return doc
}

// #endregion

// #region Partial JSON

/**
 * Closes a half-streamed JSON value in one pass: ends an open string, drops a trailing key
 * without a value, a dangling `,` or `:` and a cut-off literal (`tru`, `-`, `1e+`), then closes
 * open arrays and objects. `undefined` when the brackets do not match.
 */
/** `[A-Za-z0-9_.+-]`: a character of a bare JSON literal or number. */
function isLiteralChar(c: number): boolean {
  return (
    (c >= 48 && c <= 57) ||
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    c === 95 /* _ */ ||
    c === 46 /* . */ ||
    c === 43 /* + */ ||
    c === 45 /* - */
  )
}

function healPartialJson(source: string): string | undefined {
  const stack: string[] = []
  let inString = false
  let escapeStart = -1 // offset of the `\` of an escape that is still incomplete
  let unicodeDigits = 0 // hex digits a `\u` escape still needs
  let stringStart = -1 // offset of the `"` that opened the last string
  let stringIsKey = false
  let prev = '' // last character outside strings and whitespace

  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (inString) {
      if (unicodeDigits > 0) {
        if (--unicodeDigits === 0) escapeStart = -1
      } else if (escapeStart !== -1) {
        if (c === 'u') unicodeDigits = 4
        else escapeStart = -1
      } else if (c === '\\') {
        escapeStart = i
      } else if (c === '"') {
        inString = false
        prev = c
      }
      continue
    }
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t') continue
    if (c === '"') {
      inString = true
      stringStart = i
      stringIsKey = stack[stack.length - 1] === '{' && (prev === '{' || prev === ',')
    } else if (c === '{' || c === '[') {
      stack.push(c)
    } else if (c === '}' || c === ']') {
      if (stack.pop() !== (c === '}' ? '{' : '[')) return undefined
    }
    prev = c
  }

  let out = source
  if (inString) out = (escapeStart === -1 ? out : out.slice(0, escapeStart)) + '"'
  out = out.trimEnd()

  // A cut-off literal or number: `tru`, `nul`, `-`, `12.`, `1e+`.
  // Scanned backwards once: a regex anchored at the end retries from every offset of a long word.
  let literalStart = out.length
  while (literalStart > 0 && isLiteralChar(out.charCodeAt(literalStart - 1))) literalStart--
  if (literalStart < out.length && !JSON_LITERAL_RE.test(out.slice(literalStart))) {
    out = out.slice(0, literalStart).trimEnd()
  }
  // A key whose value has not started yet, with or without its `:`.
  if (out.endsWith(':')) out = out.slice(0, -1).trimEnd()
  if (stringIsKey && out.endsWith('"')) out = out.slice(0, stringStart).trimEnd()
  if (out.endsWith(',')) out = out.slice(0, -1)

  for (let i = stack.length - 1; i >= 0; i--) out += stack[i] === '{' ? '}' : ']'
  return out
}

// #endregion

/**
 * Creates a `renderMarkdown()` handler that writes a `json-render` node back as a fence in `language`.
 *
 * @example
 * ```ts
 * const markdown = await renderMarkdown(doc, {
 *   components: { 'json-render': createJsonRenderStringifier('json-render') },
 * })
 * ```
 */
export function createJsonRenderStringifier(language = 'spec') {
  return (node: ElementNode, state: State, parent?: ElementNode): string | Promise<string> => {
    const spec = node[1][':spec']
    // The plugin always sets `:spec`; without it this is a `:json-render` component.
    if (typeof spec !== 'string') {
      return state.context.format === 'markdown/comark'
        ? state.handlers.mdc(node, state, parent)
        : state.handlers.html(node, state, parent)
    }

    let body = spec
    try {
      body = JSON.stringify(JSON.parse(spec), null, 2)
    } catch {
      // Keep a hand-built spec string as it is.
    }
    // A fence closes on a line that starts with as many backticks, so use one more than the longest run.
    let longest = 2
    for (const run of body.match(/^ {0,3}`+/gm) ?? []) longest = Math.max(longest, run.trimStart().length)
    const fence = '`'.repeat(longest + 1)
    return `${fence}${language}\n${body}\n${fence}${state.context.blockSeparator}`
  }
}

/**
 * `renderMarkdown()` handler that writes a `json-render` node back as a `spec` fence.
 * Register it under the `json-render` key of the `components` option.
 * Use `createJsonRenderStringifier()` for another fence language.
 *
 * @example
 * ```ts
 * import { renderMarkdown } from 'comark/render'
 * import { stringifyJsonRender } from '@comark/plugin-json-render'
 *
 * const markdown = await renderMarkdown(doc, { components: { 'json-render': stringifyJsonRender } })
 * ```
 */
export const stringifyJsonRender = createJsonRenderStringifier()

/** Lines in a fence body; `getLines()` ends every line but one at the end of the source with `\n`. */
function countLines(content: string): number {
  let lines = 0
  for (let i = content.indexOf('\n'); i !== -1; i = content.indexOf('\n', i + 1)) lines++
  return content === '' || content.endsWith('\n') ? lines : lines + 1
}

/**
 * True when a fence has no closing marker and runs to the end of the source. A closed fence
 * spans its opener, its body and its closer, so its body has two lines fewer than its `map`.
 */
function isUnclosedAtEnd(token: Token, sourceLines: number): boolean {
  if (!token.map) return false
  const [start, end] = token.map
  return end >= sourceLines && countLines(token.content) === end - start - 1
}

/** The body without a last line that starts the closing fence but is shorter than it. */
function withoutPartialCloser(content: string, markup: string): string {
  const lineStart = content.lastIndexOf('\n', content.length - 2) + 1
  const line = content.slice(lineStart).trim()
  const marker = markup[0]
  if (line.length === 0 || line.length >= markup.length || marker === undefined) return content
  for (let i = 0; i < line.length; i++) if (line[i] !== marker) return content
  return content.slice(0, lineStart)
}

function markdownItJsonRender(md: MarkdownExit, languages: readonly string[] = DEFAULT_LANGUAGES) {
  const fenceLanguages = new Set(languages)
  md.core.ruler.after('block', 'json-render', (state) => {
    const streaming = state.env?.streaming === true
    // Lines as markdown-it's block state counts them: a trailing `\n` opens no line.
    const sourceLines = streaming ? countLines(state.src) : 0
    for (const token of state.tokens) {
      if (token.type !== 'fence' || !fenceLanguages.has(token.info.trim())) continue
      const loading = streaming && isUnclosedAtEnd(token, sourceLines)
      let spec = parseJsonRenderSpec(token.content, { streaming: loading })
      if (!spec && loading) {
        // The closing fence may be half typed (`` `` ``): read the body without it.
        const body = withoutPartialCloser(token.content, token.markup)
        if (body !== token.content) spec = parseJsonRenderSpec(body, { streaming: true })
      }
      // A closed fence that is not a spec stays a code block. While it streams, the node
      // waits for its spec instead, so the block never flashes as code first.
      if (!spec && !loading) continue
      token.type = 'json-render'
      token.tag = 'json-render'
      token.attrs = spec ? [[':spec', JSON.stringify(spec)]] : []
      if (loading) token.attrs.push([':loading', 'true'])
    }
  })
}

const defaultMarkdownItPlugin = (md: MarkdownExit) => markdownItJsonRender(md)

/**
 * Plugin for rendering [JSON Render](https://json-render.dev/) specs with json-render's own renderer.
 *
 * Replaces each `spec` fenced code block (see `languages`) whose body is a JSON spec or a
 * SpecStream with one `json-render` node whose `:spec` prop holds the spec as JSON. While a
 * streaming parse ends inside the fence, the node also gets `:loading="true"`. Renderers resolve
 * the node to a `JsonRender` component that the app registers in `components` and that renders
 * json-render's `<Renderer>`.
 *
 * @example
 * ```vue
 * <script setup>
 * import { Markdown } from '@comark/vue'
 * import jsonRender from '@comark/plugin-json-render'
 * import JsonRender from './JsonRender.vue'
 * </script>
 *
 * <template>
 *   <Suspense>
 *     <Markdown :plugins="[jsonRender()]" :components="{ JsonRender }">{{ content }}</Markdown>
 *   </Suspense>
 * </template>
 * ```
 */
export default defineComarkPlugin((options: JsonRenderOptions = {}) => ({
  name: 'json-render',
  markdownItPlugins: [
    // Reuse one function for the default languages so parsers share one cached markdown-it instance.
    (options.languages
      ? (md: MarkdownExit) => markdownItJsonRender(md, options.languages)
      : defaultMarkdownItPlugin) as unknown as MarkdownItPlugin,
  ],
}))
