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
const JSON_LITERAL_RE = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/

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
  for (const patch of patches) {
    const result = applyPatch(doc, patch)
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
    } else if (isPlainObject(current) && Object.hasOwn(current, segment)) {
      current = current[segment]
    } else {
      return undefined
    }
  }
  return current
}

/** The container holding the last segment, creating missing (or `null`) parents on the way. */
function parentOf(doc: Record<string, unknown>, segments: string[]): unknown {
  let current: unknown = doc
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i]!
    const next = segments[i + 1]!
    const empty = () => (next === '-' || ARRAY_INDEX_RE.test(next) ? [] : {})
    if (Array.isArray(current)) {
      if (!ARRAY_INDEX_RE.test(segment) || Number(segment) > current.length) return undefined
      const index = Number(segment)
      if (typeof current[index] !== 'object' || current[index] === null) current[index] = empty()
      current = current[index]
    } else if (isPlainObject(current)) {
      if (!Object.hasOwn(current, segment) || typeof current[segment] !== 'object' || current[segment] === null) {
        defineEntry(current, segment, empty())
      }
      current = current[segment]
    } else {
      return undefined
    }
  }
  return current
}

function addAt(doc: Record<string, unknown>, segments: string[], value: unknown, replace: boolean) {
  const parent = parentOf(doc, segments)
  const last = segments[segments.length - 1]!
  if (Array.isArray(parent)) {
    if (last === '-') {
      if (!replace) parent.push(value)
    } else if (ARRAY_INDEX_RE.test(last)) {
      const index = Number(last)
      if (replace ? index < parent.length : index <= parent.length) parent.splice(index, replace ? 1 : 0, value)
    }
  } else if (isPlainObject(parent)) {
    defineEntry(parent, last, value)
  }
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
  return (
    keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
  )
}

const clone = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))

/**
 * Applies one patch in place, as `@json-render/core` does: missing parents are created and a
 * patch on a path that cannot exist is skipped. Returns the document (replaced by a patch on
 * the root path), or `undefined` when a `test` fails.
 */
function applyPatch(doc: Record<string, unknown>, patch: SpecStreamPatch): Record<string, unknown> | undefined {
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
      value = clone(value)
    } else {
      // A value cannot move into itself.
      if (from.length < segments.length && from.every((segment, i) => segment === segments[i])) return doc
      if (from.length === 0) return doc
      removeAt(doc, from)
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

// #endregion

// #region Partial JSON

/**
 * Closes a half-streamed JSON value in one pass: ends an open string, drops a trailing key
 * without a value, a dangling `,` or `:` and a cut-off literal (`tru`, `-`, `1e+`), then closes
 * open arrays and objects. `undefined` when the brackets do not match.
 */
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
  const literal = /[\w.+-]+$/.exec(out)
  if (literal && !JSON_LITERAL_RE.test(literal[0])) out = out.slice(0, literal.index).trimEnd()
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

function markdownItJsonRender(md: MarkdownExit, languages: readonly string[] = DEFAULT_LANGUAGES) {
  const fenceLanguages = new Set(languages)
  md.core.ruler.after('block', 'json-render', (state) => {
    const streaming = state.env?.streaming === true
    // Lines as markdown-it's block state counts them: a trailing `\n` opens no line.
    const sourceLines = streaming ? countLines(state.src) : 0
    for (const token of state.tokens) {
      if (token.type !== 'fence' || !fenceLanguages.has(token.info.trim())) continue
      const loading = streaming && isUnclosedAtEnd(token, sourceLines)
      const spec = parseJsonRenderSpec(token.content, { streaming: loading })
      if (!spec) continue
      token.type = 'json-render'
      token.tag = 'json-render'
      token.attrs = [[':spec', JSON.stringify(spec)]]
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
