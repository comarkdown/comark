/**
 * This oracle owns Comark's streaming parse: what
 * `createMarkdownParser()(text, { streaming: true })` returns for each frame of
 * a growing text, checked on every returned document. It owns the reuse cache
 * in `src/core.ts#createMarkdownParser`, the streaming-only trailing-opener
 * drop in `src/auto-close.ts`, and the frontmatter split that hides an open
 * frontmatter block.
 *
 * ```ts
 * const parse = createMarkdownParser()
 * parse(text, { streaming: true }) // → the same document a fresh parser returns for text, whatever came before
 * createMarkdownParser()('```js\nx\n```\n', { streaming: true }) // → the nodes of a plain parse: code "x"
 * createMarkdownParser()('---\n\n## Summary', { streaming: true }) // → no nodes until a closing `---` line arrives
 * parse(anyString, { streaming: true }) // → resolves
 * ```
 *
 * Why does a frame that only appended `\nc` to `a\n| b |` come back as two
 * paragraphs? The previous frame was a paragraph and a table, because
 * auto-close gave the lone row a delimiter row. The cache kept the paragraph
 * as completed, but the new line folds the row back into it.
 *
 * Three parts make this easy to break. The reuse cache keeps every top-level
 * node of the last frame except the last one with a line, and reparses the
 * text from that node's `$.line`. So a wrong line, or a node the new text
 * would merge or split, survives into every later frame. The trailing-opener
 * drop cuts a marker run at the end of the frame so that `hello *` does not
 * flash, and it must not cut a marker that ends a finished block. The open
 * frontmatter block: while a stream starts with a `---` line and has no
 * closing line yet, auto-close closes it, so its body is read as YAML.
 *
 * Reuse is invisible: for every sequence of texts passed to one parser, each
 * `{ streaming: true }` result equals what a fresh parser returns for that
 * text, `nodes` with their `$.line`, `frontmatter` and `meta` included. The
 * texts grow by any chunk, repeat, rewind, or follow a plain parse. Your
 * tests promise that a streamed result "matches a full parse"
 * (test/streaming.test.ts:250), and the docs that `streaming` "reuses
 * completed blocks across updates" (docs/content/7.kb/0.why-comark.md:87).
 *
 * A finished document is not changed by streaming: for every document of
 * complete blocks, with or without a closed frontmatter block, a streaming
 * parse gives the `nodes`, `frontmatter` and `meta` of a plain parse, apart
 * from `$.line`. The spec drops only "a half-typed marker" (SPEC/auto-close.md,
 * Trailing openers), and a fence closer or a `***` line is not one. When this
 * breaks, a closed code block shows an extra line, or a rule disappears.
 *
 * An open frontmatter block hides the body: for every streamed text whose
 * first line is `---` (after an optional byte order mark) and none of whose
 * later lines is a closing line, `nodes` is empty. That includes `---` alone,
 * `---` and blank lines, and a body that starts with a fence: a leading `---`
 * is never a rule while streaming. A closing line is `---` alone at the start
 * of its line, with optional trailing spaces or tabs
 * (src/plugins/frontmatter.ts, findClosingDelimiter). Decisions by Farnabaz
 * (GitHub farnabaz), 2026-12-09: a stream that may be frontmatter shows
 * nothing until its block closes, and no `hr` at the beginning of the file.
 *
 * A streaming parse resolves: for every string, `parse(text, { streaming:
 * true })` resolves, the previous tree standing in for a tokenizer failure
 * (src/core.ts).
 *
 * The first two laws are relations between runs: the driver records both
 * sides, and the check compares them. Documents are built from a catalog of
 * block shapes joined by one, two or three newlines, so blocks also run into
 * each other. Chunkings cut them anywhere. Constructed histories reach the
 * edges the probes found: adjacent HTML blocks, a row under a paragraph, a
 * document ending in a fence or a rule, and a fence line in an open
 * frontmatter block.
 *
 * Limits: the shape of `frontmatter` while its block is open (a string or a
 * list when the body is not a mapping) is not judged. A plain parse of a text
 * that starts with `---` is outside the third law. The plugins are the defaults; math, mermaid and highlighters are not
 * registered. Texts are LF only. `console.warn` output is not compared.
 */
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation } from '@tanstack/oracles'
import type { Observation, Verdict } from '@tanstack/oracles'
import { createMarkdownParser } from '../src/index.ts'

interface Block {
  shape: number
  word: string
}

interface Doc {
  frontmatter: boolean
  title: string
  blocks: Block[]
  seps: number[]
  trailing: number
}

type Step = { kind: 'grow'; by: number } | { kind: 'rewind'; by: number } | { kind: 'repeat' } | { kind: 'plain' }

interface StreamHistory {
  doc: Doc
  steps: Step[]
}

interface Frame {
  text: string
  mode: 'streaming' | 'plain'
}

interface Adjacency {
  before: string
  sep: string
  after: string
}

interface Built {
  text: string
  adjacent: Adjacency[]
  last: string | undefined
}

/**
 * The block catalog. Each shape is complete on its own: closed fences and
 * components, whole rules, whole tables. `dashRule` is `---`, which opens
 * frontmatter at the start of a document, so the second law never puts it
 * first.
 */
const SHAPES: ReadonlyArray<{ name: string; render: (w: string) => string }> = [
  { name: 'heading', render: (w) => `# ${w}` },
  { name: 'subheading', render: (w) => `## ${w}` },
  { name: 'paragraph', render: (w) => w },
  { name: 'inline', render: (w) => `${w} **${w}** and *${w}* \`${w}\`` },
  { name: 'bullets', render: (w) => `- ${w}\n- ${w}` },
  { name: 'ordered', render: (w) => `1. ${w}\n2. ${w}` },
  { name: 'fence', render: (w) => `\`\`\`js\n${w}\n\`\`\`` },
  { name: 'tildeFence', render: (w) => `~~~\n${w}\n~~~` },
  { name: 'starRule', render: () => '***' },
  { name: 'underscoreRule', render: () => '___' },
  { name: 'spacedRule', render: () => '* * *' },
  { name: 'quote', render: (w) => `> ${w}` },
  { name: 'table', render: (w) => `| ${w} | ${w} |\n| - | - |\n| ${w} | ${w} |` },
  { name: 'row', render: (w) => `| ${w} |` },
  { name: 'html', render: (w) => `<div>\n\n${w}\n\n</div>` },
  { name: 'component', render: (w) => `::alert\n${w}\n::` },
  { name: 'componentProps', render: (w) => `::card{title="${w}"}\n${w}\n::` },
  { name: 'inlineComponent', render: (w) => `:badge[${w}]` },
  { name: 'link', render: (w) => `[${w}](https://${w}.dev)` },
  { name: 'setext', render: (w) => `${w}\n---` },
  { name: 'task', render: (w) => `- [ ] ${w}` },
  { name: 'alert', render: (w) => `> [!NOTE]\n> ${w}` },
  { name: 'indentedCode', render: (w) => `    ${w}` },
  { name: 'dollarBlock', render: (w) => `$$\n${w}\n$$` },
  { name: 'fenceInList', render: (w) => `- ${w}\n\n  \`\`\`\n  ${w}\n  \`\`\`` },
  { name: 'dashRule', render: () => '---' },
]
const shapeIndex = (name: string): number => SHAPES.findIndex((shape) => shape.name === name)
const SEPARATORS = ['\n\n', '\n', '\n\n\n']
const TRAILING = ['', '\n', '\n\n']
const MAX_BLOCKS = 6
const MAX_STEPS = 40
const MAX_CHUNK = 12

const word = fc.string({ unit: fc.constantFrom(...'abcdefgh'), minLength: 1, maxLength: 5 })
const block = (shapes: ReadonlyArray<number>) => fc.record({ shape: fc.constantFrom(...shapes), word })
const allShapes = SHAPES.map((_, index) => index)
const docArbitrary = (firstShapes: ReadonlyArray<number>) =>
  fc.record({
    frontmatter: fc.boolean(),
    title: word,
    blocks: fc.tuple(block(firstShapes), fc.array(block(allShapes), { maxLength: MAX_BLOCKS - 1 })).map(
      ([first, rest]) => [first, ...rest],
      (value) => {
        if (!Array.isArray(value) || value.length === 0) throw new Error('not a block list')
        return [value[0], value.slice(1)]
      }
    ),
    seps: fc.array(fc.integer({ min: 0, max: SEPARATORS.length - 1 }), { maxLength: MAX_BLOCKS }),
    trailing: fc.integer({ min: 0, max: TRAILING.length - 1 }),
  })

/** Renders a document, and records which shapes meet across which separator. */
function build(doc: Doc): Built {
  let text = doc.frontmatter ? `---\ntitle: ${doc.title}\n---\n\n` : ''
  const adjacent: Adjacency[] = []
  doc.blocks.forEach((item, index) => {
    if (index > 0) {
      const sep = SEPARATORS[doc.seps[index - 1] ?? 0]
      adjacent.push({ before: SHAPES[doc.blocks[index - 1].shape].name, sep, after: SHAPES[item.shape].name })
      text += sep
    }
    text += SHAPES[item.shape].render(item.word)
  })
  text += TRAILING[doc.trailing]
  const lastBlock = doc.blocks[doc.blocks.length - 1]
  return { text, adjacent, last: lastBlock && SHAPES[lastBlock.shape].name }
}

const meets = (built: Built, before: string, sep: string, after: string): boolean =>
  built.adjacent.some((pair) => pair.before === before && pair.sep === sep && pair.after === after)

type Settled = { document: unknown } | { error: string }

async function settle(run: () => Promise<unknown>): Promise<Settled> {
  try {
    return { document: structuredClone(await run()) }
  } catch (error) {
    return { error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }
  }
}

/** The frontmatter plugin warns on YAML it cannot read; the laws do not speak about warnings. */
async function quietly<T>(run: () => Promise<T>): Promise<T> {
  const warn = console.warn
  console.warn = () => {}
  try {
    return await run()
  } finally {
    console.warn = warn
  }
}

const isError = (value: unknown): value is { error: string } =>
  typeof value === 'object' && value !== null && 'error' in value

/**
 * Law 1. A history is a document and a chunking. `resolve` turns the chunking
 * into frames: `grow` moves the cut forward, `rewind` moves it back (a text
 * that does not extend the last one), `repeat` sends the same text again, and
 * `plain` makes a non-streaming parse, which resets the cache. A last frame
 * always sends the whole document.
 */
const streamHistory = fc.record({
  doc: docArbitrary(allShapes),
  steps: fc.array(
    fc.oneof(
      {
        weight: 6,
        arbitrary: fc.record({ kind: fc.constant('grow' as const), by: fc.integer({ min: 1, max: MAX_CHUNK }) }),
      },
      {
        weight: 1,
        arbitrary: fc.record({ kind: fc.constant('rewind' as const), by: fc.integer({ min: 1, max: MAX_CHUNK }) }),
      },
      { weight: 1, arbitrary: fc.record({ kind: fc.constant('repeat' as const) }) },
      { weight: 1, arbitrary: fc.record({ kind: fc.constant('plain' as const) }) }
    ),
    { maxLength: MAX_STEPS }
  ),
})

interface StreamPlan {
  frames: Frame[]
  built: Built
}

function resolveStream(history: StreamHistory): StreamPlan {
  const built = build(history.doc)
  const frames: Frame[] = []
  let cut = 0
  for (const step of history.steps) {
    if (step.kind === 'grow') cut = Math.min(built.text.length, cut + step.by)
    if (step.kind === 'rewind') cut = Math.max(0, cut - step.by)
    frames.push({ text: built.text.slice(0, cut), mode: step.kind === 'plain' ? 'plain' : 'streaming' })
  }
  frames.push({ text: built.text, mode: 'streaming' })
  return { frames, built }
}

/** Which frames the law speaks about: every streaming frame. */
function streamModel(plan: StreamPlan): number[] {
  return plan.frames.flatMap((frame, index) => (frame.mode === 'streaming' ? [index] : []))
}

function streamReached(plan: StreamPlan): string[] {
  const states = new Set<string>()
  let previous: Frame | undefined
  for (const frame of plan.frames) {
    if (frame.mode === 'streaming' && previous) {
      if (previous.mode === 'plain') states.add('after plain parse')
      else if (frame.text === previous.text) states.add('repeat')
      else if (frame.text.startsWith(previous.text)) states.add('continuation')
      else states.add('rewind')
    }
    previous = frame
  }
  if (meets(plan.built, 'html', '\n', 'html')) states.add('adjacent html blocks')
  if (meets(plan.built, 'paragraph', '\n', 'row')) states.add('row under paragraph')
  if (plan.built.text.startsWith('---\n') && !plan.built.text.startsWith('---\ntitle')) states.add('open frontmatter')
  return [...states]
}

const growAll = (by: number): Step[] => Array.from({ length: MAX_STEPS }, () => ({ kind: 'grow' as const, by }))

oracleProperty({
  id: 'streaming reuse is invisible',
  owns: ['src/core.ts#createMarkdownParser'],
  law: {
    statement:
      'For every sequence of texts passed to one parser, each `{ streaming: true }` result equals the result a fresh parser returns for that same text with `{ streaming: true }`: nodes with their `$.line`, frontmatter, and meta.',
    authority:
      'test/streaming.test.ts:250 ("matches a full parse when ... finishes streaming"); docs/content/7.kb/0.why-comark.md:87 ("reuses completed blocks across updates"); test/streaming.test.ts:180 ("non-streaming call resets the cache"). Approved by Farnabaz (GitHub farnabaz), 2026-12-09.',
    limits:
      'Only the default plugins. A fresh streaming parse is the reference, so a defect that a fresh streaming parse shares with the incremental one is judged by the second law, not this one. Warnings are not compared.',
  },
  histories: {
    arbitrary: streamHistory,
    runs: 60,
    fixedSeeds: [1],
    states: ['continuation', 'rewind', 'repeat', 'after plain parse', 'adjacent html blocks', 'row under paragraph'],
    measured: ['open frontmatter'],
    constructed: [
      {
        name: 'grows in small chunks',
        enters: ['continuation'],
        // One character at a time: the shortest catalog document (`***`) is three
        // characters, so a larger step could reach the end in one frame.
        build: (base): StreamHistory => ({ ...base, steps: growAll(1) }),
      },
      {
        name: 'rewinds mid-stream',
        enters: ['rewind'],
        build: (base): StreamHistory => ({
          ...base,
          steps: [{ kind: 'grow', by: MAX_CHUNK }, { kind: 'rewind', by: 1 }, ...growAll(MAX_CHUNK).slice(2)],
        }),
      },
      {
        name: 'repeats a frame',
        enters: ['repeat'],
        build: (base): StreamHistory => ({
          ...base,
          steps: [{ kind: 'grow', by: MAX_CHUNK }, { kind: 'repeat' }, ...growAll(MAX_CHUNK).slice(2)],
        }),
      },
      {
        name: 'plain parse between frames',
        enters: ['after plain parse'],
        build: (base): StreamHistory => ({
          ...base,
          steps: [{ kind: 'grow', by: MAX_CHUNK }, { kind: 'plain' }, ...growAll(MAX_CHUNK).slice(2)],
        }),
      },
      {
        name: 'two html blocks on adjacent lines',
        enters: ['adjacent html blocks', 'continuation'],
        build: (base): StreamHistory => ({
          doc: {
            ...base.doc,
            blocks: [
              { shape: shapeIndex('html'), word: base.doc.title },
              { shape: shapeIndex('html'), word: base.doc.title },
              { shape: shapeIndex('paragraph'), word: base.doc.title },
            ],
            seps: [1, 0],
          },
          steps: growAll(3),
        }),
      },
      {
        name: 'a lone row under a paragraph',
        enters: ['row under paragraph', 'continuation'],
        build: (base): StreamHistory => ({
          doc: {
            ...base.doc,
            blocks: [
              { shape: shapeIndex('paragraph'), word: base.doc.title },
              { shape: shapeIndex('row'), word: base.doc.title },
              { shape: shapeIndex('paragraph'), word: base.doc.title },
            ],
            seps: [1, 1],
          },
          steps: growAll(2),
        }),
      },
    ],
  },
  resolve: resolveStream,
  model: streamModel,
  reached: streamReached,
  driver: async (plan, observe) => {
    const parse = createMarkdownParser()
    await quietly(async () => {
      for (const [index, frame] of plan.frames.entries()) {
        if (frame.mode === 'plain') {
          observe(`frame ${index} plain`, await settle(() => parse(frame.text)))
          continue
        }
        const incremental = await settle(() => parse(frame.text, { streaming: true }))
        const fresh = await settle(() => createMarkdownParser()(frame.text, { streaming: true }))
        observe(`frame ${index}`, { incremental, fresh })
      }
    })
  },
  check: (plan, observations, expected) => {
    const law = 'streaming reuse is invisible'
    const byCheckpoint = new Map(observations.map((entry) => [entry.checkpoint, entry.value]))
    for (const index of expected) {
      const checkpoint = `frame ${index}`
      const seen = byCheckpoint.get(checkpoint) as { incremental: Settled; fresh: Settled } | undefined
      if (!seen) return violation(checkpoint, 'the frame was not parsed', law)
      if (isError(seen.incremental))
        return violation(checkpoint, `the incremental parse rejected: ${seen.incremental.error}`, law)
      const verdict = differs(
        checkpoint,
        law,
        seen.incremental,
        seen.fresh,
        `text ${JSON.stringify(plan.frames[index].text)}: the incremental result differs from a fresh parser's`
      )
      if (verdict) return verdict
    }
    return pass
  },
  calibrations: [
    {
      name: 'a reused block dropped from the last frame',
      law: 'streaming reuse is invisible',
      history: { constructed: 'grows in small chunks' },
      corrupt: (trace) => corruptLast(trace, (seen) => ({ ...seen, incremental: dropFirstNode(seen.incremental) })),
    },
  ],
})

function corruptLast(
  trace: ReadonlyArray<Observation>,
  change: (seen: { incremental: Settled; fresh: Settled }) => unknown
): ReadonlyArray<Observation> | undefined {
  const at = trace.findLastIndex((entry) => /^frame \d+$/.test(entry.checkpoint))
  if (at === -1) return undefined
  return trace.map((entry, index) =>
    index === at ? { ...entry, value: change(entry.value as { incremental: Settled; fresh: Settled }) } : entry
  )
}

function dropFirstNode(settled: Settled): Settled {
  if (isError(settled)) return settled
  const document = settled.document as { nodes: unknown[] }
  return { document: { ...document, nodes: document.nodes.length ? document.nodes.slice(1) : ['extra'] } }
}

/**
 * Law 2. A history is one finished document. Its first block is never the
 * `---` rule, which would open frontmatter: that text is the third law's.
 */
const finishedHistory = docArbitrary(allShapes.filter((index) => SHAPES[index].name !== 'dashRule'))

/** `$.line` is the only field a streaming parse may add; every other field must match. */
function withoutLines(node: unknown): unknown {
  if (!Array.isArray(node)) return node
  const [tag, props, ...children] = node as [unknown, Record<string, unknown> | undefined, ...unknown[]]
  if (!props || typeof props !== 'object') return [tag, props, ...children.map(withoutLines)]
  const { $: meta, ...rest } = props
  let kept: Record<string, unknown> = rest
  if (meta && typeof meta === 'object') {
    const { line: _line, ...others } = meta as Record<string, unknown>
    if (Object.keys(others).length > 0) kept = { ...rest, $: others }
  }
  return [tag, kept, ...children.map(withoutLines)]
}

function project(settled: Settled): unknown {
  if (isError(settled)) return settled
  const document = settled.document as { nodes: unknown[]; frontmatter: unknown; meta: unknown }
  return { nodes: document.nodes.map(withoutLines), frontmatter: document.frontmatter, meta: document.meta }
}

function finishedReached(built: Built): string[] {
  const states: string[] = []
  if (built.last === 'fence' || built.last === 'tildeFence') states.push('ends in a closed fence')
  if (built.last === 'starRule' || built.last === 'underscoreRule' || built.last === 'spacedRule')
    states.push('ends in a rule')
  if (built.last === 'fenceInList') states.push('ends in a fence in a list')
  if (built.text.startsWith('---\ntitle')) states.push('closed frontmatter')
  return states
}

const endingIn = (base: Doc, name: string, trailing: number): Doc => ({
  ...base,
  blocks: [...base.blocks.slice(0, MAX_BLOCKS - 1), { shape: shapeIndex(name), word: base.title }],
  trailing,
})

oracleProperty({
  id: 'streaming leaves a finished document unchanged',
  owns: ['src/auto-close.ts#dropTrailingOpeners', 'src/core.ts#createMarkdownParser'],
  law: {
    statement:
      'For every document made of complete blocks, with or without a closed frontmatter block, a `{ streaming: true }` parse gives the nodes, frontmatter, and meta of a plain parse of the same text; only `$.line` may differ.',
    authority:
      'SPEC/auto-close.md, Trailing openers: dropTrailingOpeners drops "a half-typed marker" so it does not flash; SPEC/auto-close.md principle 7 ("only streaming frames are altered"). Approved by Farnabaz (GitHub farnabaz), 2026-12-09, who confirmed the cut closing fence as a bug.',
    limits:
      'The domain leaves out documents that end in a half-typed opener (`hello *`), a one- or two-character `-` or `=` line under a paragraph, or an unclosed leading `---`: the streaming helpers change those on purpose. Only the default plugins.',
  },
  histories: {
    arbitrary: finishedHistory,
    runs: 100,
    fixedSeeds: [1],
    states: ['ends in a closed fence', 'ends in a rule', 'ends in a fence in a list', 'closed frontmatter'],
    constructed: [
      {
        name: 'closed fence and a newline',
        enters: ['ends in a closed fence'],
        build: (base): Doc => endingIn(base, 'fence', 1),
      },
      { name: 'star rule', enters: ['ends in a rule'], build: (base): Doc => endingIn(base, 'starRule', 0) },
      { name: 'spaced rule', enters: ['ends in a rule'], build: (base): Doc => endingIn(base, 'spacedRule', 1) },
      {
        name: 'fence in a list item',
        enters: ['ends in a fence in a list'],
        build: (base): Doc => endingIn(base, 'fenceInList', 0),
      },
      {
        name: 'closed frontmatter',
        enters: ['closed frontmatter'],
        build: (base): Doc => ({ ...base, frontmatter: true }),
      },
    ],
  },
  resolve: build,
  model: () => 'the plain parse of the same text',
  reached: finishedReached,
  driver: async (plan, observe) => {
    await quietly(async () => {
      const streaming = await settle(() => createMarkdownParser()(plan.text, { streaming: true }))
      const plain = await settle(() => createMarkdownParser()(plan.text))
      observe('document', { streaming, plain })
    })
  },
  check: (plan, observations): Verdict => {
    const law = 'streaming leaves a finished document unchanged'
    const seen = observations.find((entry) => entry.checkpoint === 'document')?.value as
      | { streaming: Settled; plain: Settled }
      | undefined
    if (!seen) return violation('document', 'the document was not parsed', law)
    if (isError(seen.streaming))
      return violation('document', `the streaming parse rejected: ${seen.streaming.error}`, law)
    return (
      differs(
        'document',
        law,
        project(seen.streaming),
        project(seen.plain),
        `text ${JSON.stringify(plan.text)}: the streaming parse differs from a plain parse`
      ) ?? pass
    )
  },
  calibrations: [
    {
      name: 'a streaming parse that loses its first block',
      law: 'streaming leaves a finished document unchanged',
      history: { constructed: 'closed frontmatter' },
      corrupt: (trace) =>
        trace.map((entry) => {
          if (entry.checkpoint !== 'document') return entry
          const seen = entry.value as { streaming: Settled; plain: Settled }
          return { ...entry, value: { ...seen, streaming: dropFirstNode(seen.streaming) } }
        }),
    },
  ],
})

/**
 * Law 3. A history is the lines after an opening `---`. None of the catalog's
 * lines is a closing line; `' ---'` and `'----'` sit right next to one.
 */
const BODY_LINES: ReadonlyArray<{ name: string; render: (w: string) => string }> = [
  { name: 'word', render: (w) => w },
  { name: 'mapping', render: (w) => `${w}: ${w}` },
  { name: 'list', render: (w) => `- ${w}` },
  { name: 'heading', render: (w) => `## ${w}` },
  { name: 'fence', render: () => '```' },
  { name: 'languageFence', render: () => '```js' },
  { name: 'component', render: () => '::alert' },
  { name: 'indentedDashes', render: () => ' ---' },
  { name: 'fourDashes', render: () => '----' },
  { name: 'starRule', render: () => '***' },
  { name: 'quote', render: (w) => `> ${w}` },
  { name: 'row', render: (w) => `| ${w} |` },
  { name: 'html', render: () => '<div>' },
  { name: 'oneDash', render: () => '-' },
  { name: 'twoDashes', render: () => '--' },
  { name: 'dollars', render: () => '$$' },
  { name: 'tildeFence', render: () => '~~~' },
  { name: 'blank', render: () => '' },
]
const bodyIndex = (name: string): number => BODY_LINES.findIndex((line) => line.name === name)

interface OpenHistory {
  bom: boolean
  blanks: number
  body: Block[]
  trailing: boolean
}

const openHistory = fc.record({
  bom: fc.boolean(),
  blanks: fc.integer({ min: 0, max: 2 }),
  body: fc.array(fc.record({ shape: fc.constantFrom(...BODY_LINES.map((_, index) => index)), word }), { maxLength: 7 }),
  trailing: fc.boolean(),
})

interface OpenPlan {
  text: string
  lines: string[]
}

/** The opener alone is `---`; every later line is joined after a newline. */
function resolveOpen(history: OpenHistory): OpenPlan {
  const lines = [
    ...Array.from({ length: history.blanks }, () => ''),
    ...history.body.map((line) => BODY_LINES[line.shape].render(line.word)),
  ]
  const body = lines.map((line) => `\n${line}`).join('')
  const text = `${history.bom ? '\uFEFF' : ''}---${body}${history.trailing ? '\n' : ''}`
  return { text, lines }
}

function openReached(plan: OpenPlan): string[] {
  const states: string[] = []
  const has = (name: string) => plan.lines.includes(BODY_LINES[bodyIndex(name)].render('a'))
  if (has('fence') || has('languageFence') || has('tildeFence')) states.push('fence line in the body')
  if (has('indentedDashes') || has('fourDashes')) states.push('dashes that do not close')
  const last = plan.lines[plan.lines.length - 1]
  if (!plan.text.endsWith('\n') && (last === '-' || last === '--')) states.push('half-typed closing line')
  if (plan.text.startsWith('\uFEFF')) states.push('byte order mark')
  if (plan.lines.some((line) => /^[a-h]+$/.test(line) || line.startsWith('## '))) states.push('prose body')
  if (plan.lines.every((line) => line === '')) states.push('opener without content')
  const first = plan.lines.find((line) => line !== '')
  if (first !== undefined && /^(```|~~~)/.test(first)) states.push('fence right after the opener')
  return states
}

const withLine = (base: OpenHistory, name: string): OpenHistory => ({
  ...base,
  body: [{ shape: bodyIndex('word'), word: 'abc' }, ...base.body.slice(0, 5), { shape: bodyIndex(name), word: 'abc' }],
})

oracleProperty({
  id: 'open frontmatter hides the body',
  owns: ['src/core.ts#createMarkdownParser', 'src/plugins/frontmatter.ts'],
  law: {
    statement:
      'For every streamed text whose first line is `---` (after an optional byte order mark) and none of whose later lines is a closing line (`---` at the start of the line, with optional trailing spaces or tabs), a `{ streaming: true }` parse returns no nodes. This includes `---` alone, `---` and blank lines, and a body that opens with a fence.',
    authority:
      'Decisions by Farnabaz (GitHub farnabaz), 2026-12-09: a stream that may be frontmatter shows nothing until its block closes; no `hr` at the beginning of the file. The closing line is the one src/plugins/frontmatter.ts (findClosingDelimiter) accepts.',
    limits:
      'The value of `frontmatter` while the block is open is not judged. A plain (non-streaming) parse is outside this law. LF line endings only.',
  },
  histories: {
    arbitrary: openHistory,
    runs: 100,
    fixedSeeds: [1],
    states: [
      'fence line in the body',
      'dashes that do not close',
      'byte order mark',
      'prose body',
      'opener without content',
      'fence right after the opener',
      'half-typed closing line',
    ],
    constructed: [
      {
        name: 'a fence line in the body',
        enters: ['fence line in the body'],
        build: (base): OpenHistory => withLine(base, 'fence'),
      },
      {
        name: 'indented dashes',
        enters: ['dashes that do not close'],
        build: (base): OpenHistory => withLine(base, 'indentedDashes'),
      },
      { name: 'byte order mark', enters: ['byte order mark'], build: (base): OpenHistory => ({ ...base, bom: true }) },
      {
        name: 'a prose answer after a rule',
        enters: ['prose body'],
        build: (base): OpenHistory => ({
          ...base,
          body: [
            { shape: bodyIndex('heading'), word: 'abc' },
            { shape: bodyIndex('blank'), word: 'a' },
            { shape: bodyIndex('word'), word: 'abc' },
          ],
        }),
      },
      {
        name: 'the opener alone',
        enters: ['opener without content'],
        build: (base): OpenHistory => ({ ...base, body: [] }),
      },
      {
        name: 'a closing line still arriving',
        enters: ['half-typed closing line'],
        build: (base): OpenHistory => ({
          ...base,
          body: [...base.body.slice(0, 6), { shape: bodyIndex('twoDashes'), word: 'abc' }],
          trailing: false,
        }),
      },
      {
        name: 'a fence right after the opener',
        enters: ['fence right after the opener'],
        build: (base): OpenHistory => ({
          ...base,
          body: [{ shape: bodyIndex('languageFence'), word: 'abc' }, ...base.body.slice(0, 6)],
        }),
      },
    ],
  },
  resolve: resolveOpen,
  model: () => [] as unknown[],
  reached: openReached,
  driver: async (plan, observe) => {
    await quietly(async () => {
      const settled = await settle(() => createMarkdownParser()(plan.text, { streaming: true }))
      observe('nodes', isError(settled) ? settled : (settled.document as { nodes: unknown[] }).nodes)
    })
  },
  check: (plan, observations, expected): Verdict => {
    const law = 'open frontmatter hides the body'
    const seen = observations.find((entry) => entry.checkpoint === 'nodes')
    if (!seen) return violation('nodes', 'the text was not parsed', law)
    return (
      differs(
        'nodes',
        law,
        seen.value,
        expected,
        `text ${JSON.stringify(plan.text)}: an open frontmatter block shows nodes`
      ) ?? pass
    )
  },
  calibrations: [
    {
      name: 'the opener shown as a rule',
      law: 'open frontmatter hides the body',
      history: { constructed: 'a prose answer after a rule' },
      corrupt: (trace) =>
        trace.map((entry) => (entry.checkpoint === 'nodes' ? { ...entry, value: [['hr', {}]] } : entry)),
    },
  ],
})

/**
 * Law 4. A history is a list of chunks, Markdown punctuation or any code
 * point, appended one after another to one parser's text.
 */
const MARKDOWN_UNITS = [...'*_`[]()<>#-|:{}$~!=+. \t\n\\"\'']
const streamChunks = fc.array(
  fc.oneof(
    fc.string({ unit: fc.constantFrom(...MARKDOWN_UNITS), maxLength: 12 }),
    fc.string({ unit: 'binary', maxLength: 6 })
  ),
  { minLength: 1, maxLength: 10 }
)

oracleProperty({
  id: 'streaming parse resolves',
  owns: ['src/core.ts#createMarkdownParser'],
  law: {
    statement: 'For every string, `parse(text, { streaming: true })` on one parser resolves, frame after frame.',
    authority:
      'The contract returns a document (docs/content/5.reference/1.parse.md); src/core.ts keeps the previous tree on a streaming tokenizer failure instead of throwing. Approved by Farnabaz (GitHub farnabaz), 2026-12-09.',
    limits: 'Only the default plugins. Time and memory are not bounded by this law.',
  },
  histories: {
    arbitrary: streamChunks,
    runs: 100,
    fixedSeeds: [1],
    fixed: [{ name: 'an emphasis run split across chunks', history: ['**a', ' b', '*'] }],
  },
  resolve: (chunks) => chunks.map((_, index) => chunks.slice(0, index + 1).join('')),
  model: (texts) => texts.map(() => 'resolved'),
  driver: async (texts, observe) => {
    const parse = createMarkdownParser()
    await quietly(async () => {
      for (const [index, text] of texts.entries()) {
        const settled = await settle(() => parse(text, { streaming: true }))
        observe(`frame ${index}`, isError(settled) ? settled : 'resolved')
      }
    })
  },
  check: (texts, observations, expected): Verdict => {
    const law = 'streaming parse resolves'
    for (const [index, outcome] of expected.entries()) {
      const seen = observations.find((entry) => entry.checkpoint === `frame ${index}`)
      const verdict = differs(
        `frame ${index}`,
        law,
        seen?.value,
        outcome,
        `text ${JSON.stringify(texts[index])}: the parse did not resolve`
      )
      if (verdict) return verdict
    }
    return pass
  },
  calibrations: [
    {
      name: 'a rejected frame',
      law: 'streaming parse resolves',
      history: { fixed: 'an emphasis run split across chunks' },
      corrupt: (trace) =>
        trace.length ? [{ ...trace[0], value: { error: 'Error: calibration' } }, ...trace.slice(1)] : undefined,
    },
  ],
})
