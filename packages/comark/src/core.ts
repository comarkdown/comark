import type {
  ComarkParseFn,
  ComarkParsePostState,
  ComarkPlugin,
  MarkdownExitPlugin,
  MergePluginFrontmatter,
  MergePluginMeta,
  ResolvedFrontmatter,
  ResolvedMeta,
  MarkdownDocument,
  Node,
  ParserCoreOptions,
} from './types.ts'
import MarkdownExit, { type Token } from 'markdown-exit/core'
import { applyAutoUnwrap, extractReusableNodes } from './internal/parse/utils.ts'
import { applyUnwrap, resolveUnwrapTags } from './internal/parse/unwrap.ts'
import { createSerializedTask } from './utils/helpers.ts'
import { noopTracer, withSpan } from './utils/trace.ts'
import { tokenListToTree } from './internal/parse/tree.ts'

export { defineComarkPlugin } from './utils/helpers.ts'
export type * from './types.ts'

// A configured `MarkdownExit` instance holds no per-parse state, so parsers
// built from the same options share one.
// Bounded LRU: a caller that keeps minting fresh markdown-it plugin closures
// (math/mermaid/binding factories) must not grow this without limit.
const MAX_SHARED_PARSERS = 32
let nextPluginId = 0
const pluginIds = new WeakMap<MarkdownExitPlugin, number>()
const sharedParsers = new Map<string, MarkdownExit>()

/**
 * Creates a parser function without default plugins or a built-in auto-closer.
 *
 * Runs only the plugins in `options.plugins` and, when `options.autoClose` is a
 * function, calls it before tokenizing. Use `createMarkdownParser` from `comark`
 * for the built-in plugins and boolean `autoClose`.
 *
 * @example
 * ```typescript
 * import { createMarkdownParser } from 'comark/core'
 * import components from 'comark/plugins/components'
 *
 * const parse = createMarkdownParser({ plugins: [components()] })
 * const tree = await parse('::alert\nhi\n::')
 * // -> [ ['alert', {}, 'hi'] ]
 * ```
 */
export function createMarkdownParser<const TPlugins extends readonly ComarkPlugin<any, any>[] = []>(
  options: ParserCoreOptions<TPlugins> = {} as ParserCoreOptions<TPlugins>
): ComarkParseFn<ResolvedMeta<MergePluginMeta<TPlugins>>, ResolvedFrontmatter<MergePluginFrontmatter<TPlugins>>> {
  const { autoUnwrap = true, autoClose, tracer = noopTracer } = options
  // Tag set to strip from the top level of the tree (MDC `unwrap`). Resolved once.
  const unwrapTags = resolveUnwrapTags(options.unwrap)
  const plugins = options.plugins ?? []
  // The default tracer records nothing, so skip the span wrappers (and the
  // per-phase closures / label strings they allocate) entirely.
  const traceSpans = tracer !== noopTracer

  const mdPlugins: MarkdownExitPlugin[] = []
  for (const plugin of plugins) {
    for (const markdownItPlugin of plugin.markdownItPlugins || []) {
      mdPlugins.push(markdownItPlugin as unknown as MarkdownExitPlugin)
    }
  }

  const key = mdPlugins.map((fn) => pluginIds.get(fn) ?? (pluginIds.set(fn, nextPluginId), nextPluginId++)).join(',')

  let md = sharedParsers.get(key)
  if (md) {
    // Touch for LRU: Map iteration order is insertion order.
    sharedParsers.delete(key)
    sharedParsers.set(key, md)
  } else {
    md = new MarkdownExit().enable(['table', 'strikethrough'])
    // A plugin that throws leaves the instance uncached, so the next parser starts fresh.
    for (const fn of mdPlugins) md.use(fn)
    if (sharedParsers.size >= MAX_SHARED_PARSERS) {
      const oldestKey = sharedParsers.keys().next().value
      if (oldestKey !== undefined) sharedParsers.delete(oldestKey)
    }
    sharedParsers.set(key, md)
  }

  let lastOutput: MarkdownDocument | null = null
  let lastInput: string | null = null

  const parseFn: ComarkParseFn = async (markdown, opts = {}) => {
    // Root active span for the full parse pipeline. Nested startActiveSpan /
    // startSpan calls become children (OTel active context, or a stack in a
    // simple recorder), forming a hierarchical trace:
    //   comark:parse -> autoclose / pre / tokenize / nodes / post
    const runParse = async (): Promise<MarkdownDocument> => {
      const state = {
        options,
        tokens: [] as Token[],
        markdown,
        tree: null as MarkdownDocument | null,
        parsedLines: 0,
        reusableNodes: [] as Node[],
        frontmatterText: '',
        frontmatter: {} as Record<string, any>,
      }

      const prevOutput = lastOutput
      const isStartsWithLastInput = markdown.startsWith(lastInput ?? '')
      // A leading `---` (optionally after a byte order mark) may be frontmatter,
      // whose body auto-close hides until the block closes. A shorter frame cannot
      // tell an opener from a rule, so reusing its nodes would keep ones the
      // frontmatter block replaces; fall back to a full parse.
      const frontmatterCandidate =
        markdown.charCodeAt(0) === 0xfeff ? markdown.startsWith('---', 1) : markdown.startsWith('---')
      // TODO(streaming): `]:` and the heading-tail check force a full reparse so
      // reference definitions / heading IDs stay correct. Find a way to keep
      // incremental reuse here (carry env.references + id counters into the tail
      // parse, or patch completed nodes) without scanning/reparsing the prefix.
      if (opts.streaming && prevOutput && isStartsWithLastInput && !frontmatterCandidate && !markdown.includes(']:')) {
        const { remainingMarkdownStartLine, reusedNodes, remainingMarkdown } = extractReusableNodes(
          markdown,
          prevOutput
        )

        if (!remainingMarkdown) return prevOutput

        // Heading IDs and reference links depend on the full document.
        if (!/#|(?:^|\n)[^\n]*[=-][ \t]*\r?(?:\n|$)/.test(remainingMarkdown)) {
          state.parsedLines = remainingMarkdownStartLine
          state.markdown = remainingMarkdown
          state.reusableNodes = reusedNodes
        }
      }

      if (typeof autoClose === 'function') {
        state.markdown = traceSpans
          ? withSpan(tracer, 'comark:autoclose', () => autoClose(state.markdown, opts.streaming))
          : autoClose(state.markdown, opts.streaming)
      }

      for (const plugin of plugins) {
        if (!plugin.pre) continue
        if (traceSpans) await withSpan(tracer, `comark:pre:${plugin.name}`, () => plugin.pre!(state))
        else await plugin.pre!(state)
      }

      try {
        state.tokens = traceSpans
          ? withSpan(tracer, 'comark:tokenize', () => md.parse(state.markdown, {}))
          : md.parse(state.markdown, {})
      } catch (e) {
        // Keep the previous tree on a streaming parse failure instead of flashing empty.
        if (opts.streaming && prevOutput) {
          return prevOutput
        }
        throw e
      }

      for (const plugin of plugins) {
        if (!plugin.markdownItPost) continue
        if (traceSpans) {
          withSpan(tracer, `comark:markdownItPost:${plugin.name}`, () =>
            plugin.markdownItPost!(state as ComarkParsePostState)
          )
        } else {
          plugin.markdownItPost!(state as ComarkParsePostState)
        }
      }

      const nodesSpan = tracer.startSpan('comark:nodes')
      let nodes = tokenListToTree(state.tokens, {
        startLine: state.parsedLines,
        preservePositions: opts.streaming ?? false,
        headingIds: options.headingIds ?? true,
        autoUnwrap,
      })

      if (autoUnwrap) {
        for (let i = 0; i < nodes.length; i++) nodes[i] = applyAutoUnwrap(nodes[i])
      }

      if (unwrapTags.length > 0) {
        nodes = applyUnwrap(nodes, unwrapTags)
      }
      nodesSpan.end()

      const frontmatterData = (state.frontmatter ?? {}) as Record<string, any>

      let nextCachedOutput: MarkdownDocument | null = null
      if (opts.streaming) {
        // A leading `---` skips reuse (see `frontmatterCandidate` above), so the
        // frontmatter plugin always parses the full markdown here; when it does run
        // over a reused suffix there is no frontmatter to carry, so `frontmatterData`
        // is authoritative. Carrying the previous frame's value would keep a
        // frontmatter the new text no longer has.
        state.tree = {
          frontmatter: frontmatterData,
          meta: {},
          nodes: [...state.reusableNodes, ...nodes],
        }
        // Keep the pre-post tree reference so plugins that replace `state.tree`
        // (e.g. shiki / pierre-highlights) leave the unhighlighted cache intact,
        // while committing only after every post hook succeeds.
        nextCachedOutput = state.tree
      } else {
        state.tree = {
          frontmatter: frontmatterData,
          meta: {},
          nodes,
        }
        lastOutput = null
        lastInput = null
      }

      for (const plugin of plugins) {
        if (!plugin.post) continue
        if (traceSpans)
          await withSpan(tracer, `comark:post:${plugin.name}`, () => plugin.post!(state as ComarkParsePostState))
        else await plugin.post!(state as ComarkParsePostState)
      }

      if (opts.streaming) {
        lastOutput = nextCachedOutput
        lastInput = markdown
      }

      return state.tree
    }

    return traceSpans ? await withSpan(tracer, 'comark:parse', runParse) : await runParse()
  }

  return parseFn as ComarkParseFn<
    ResolvedMeta<MergePluginMeta<TPlugins>>,
    ResolvedFrontmatter<MergePluginFrontmatter<TPlugins>>
  >
}

/**
 * Parse a string with the core pipeline: no default plugins, no built-in auto-closer.
 * See {@link createMarkdownParser}.
 */
export async function parseMarkdown<const TPlugins extends readonly ComarkPlugin<any, any>[] = []>(
  markdown: string,
  options: ParserCoreOptions<TPlugins> = {} as ParserCoreOptions<TPlugins>
): Promise<
  MarkdownDocument<ResolvedMeta<MergePluginMeta<TPlugins>>, ResolvedFrontmatter<MergePluginFrontmatter<TPlugins>>>
> {
  const parser = createMarkdownParser(options)

  return await parser(markdown)
}

/**
 * Core-pipeline variant of `createSerializedMarkdownParser` from `comark`:
 * overlapping parses run one at a time so streaming state stays ordered.
 */
export function createSerializedMarkdownParser<const TPlugins extends readonly ComarkPlugin<any, any>[] = []>(
  options: ParserCoreOptions<TPlugins> = {} as ParserCoreOptions<TPlugins>
): ComarkParseFn<ResolvedMeta<MergePluginMeta<TPlugins>>, ResolvedFrontmatter<MergePluginFrontmatter<TPlugins>>> {
  return createSerializedTask(createMarkdownParser(options))
}
