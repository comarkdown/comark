import { describe, expect, it } from 'vitest'
import { createMarkdownParser, parseMarkdown } from 'comark'
import { renderMarkdown } from 'comark/render'
import jsonRender, { createJsonRenderStringifier, parseJsonRenderSpec, stringifyJsonRender } from '../src/index.ts'

const fence = (spec: unknown, language = 'spec') =>
  `\`\`\`${language}\n${typeof spec === 'string' ? spec : JSON.stringify(spec)}\n\`\`\``

const parse = (markdown: string) => parseMarkdown(markdown, { plugins: [jsonRender()] })

/** Parses `markdown` as one frame of a stream, without reusing an earlier frame. */
const parseStreaming = (markdown: string, plugins = [jsonRender()]) =>
  createMarkdownParser({ plugins })(markdown, { streaming: true })

/** The parsed `:spec` prop of a `json-render` node. */
const specOf = (node: unknown) => JSON.parse((node as any)[1][':spec'])

function expectInert(node: unknown, language = 'spec') {
  expect((node as any)[0]).toBe('pre')
  expect((node as any)[1].language).toBe(language)
}

/** One SpecStream line per patch. */
const specStream = (...patches: unknown[]) => patches.map((patch) => JSON.stringify(patch)).join('\n')

const card = {
  root: 'card',
  elements: {
    card: { type: 'Card', props: { title: 'Hello' }, children: ['text'] },
    text: { type: 'Text', props: { text: 'World' } },
  },
}

const cardStream = specStream(
  { op: 'add', path: '/root', value: 'card' },
  { op: 'add', path: '/elements/card', value: { type: 'Card', props: { title: 'Hello' }, children: ['text'] } },
  { op: 'add', path: '/elements/text', value: { type: 'Text', props: { text: 'World' } } }
)

describe('json-render plugin', () => {
  it('replaces a spec fence with one json-render node carrying the spec as JSON', async () => {
    const doc = await parse(fence(card))
    expect(doc.nodes).toEqual([['json-render', { ':spec': JSON.stringify(card) }]])
  })

  it('wraps the single-element shorthand in a full spec with props', async () => {
    expect(specOf((await parse(fence({ type: 'Text', props: { text: 'Hi' } }))).nodes[0])).toEqual({
      root: 'root',
      elements: { root: { type: 'Text', props: { text: 'Hi' } } },
    })
    // json-render reads `element.props` without a default.
    expect(specOf((await parse(fence({ type: 'Divider' }))).nodes[0]).elements.root.props).toEqual({})
  })

  it('gives a full spec an elements map and every element props', async () => {
    expect(specOf((await parse(fence({ root: 'card' }))).nodes[0])).toEqual({ root: 'card', elements: {} })
    expect(specOf((await parse(fence({ root: 'a', elements: { a: { type: 'Divider' } } }))).nodes[0])).toEqual({
      root: 'a',
      elements: { a: { type: 'Divider', props: {} } },
    })
  })

  it('leaves fences that are not a JSON spec as code blocks', async () => {
    for (const body of ['{"root": "card", "elements": {', '[1, 2]', '"x"', '{"title": "no type or root"}']) {
      expectInert((await parse(fence(body))).nodes[0])
    }
    expectInert((await parse(fence('type: Text', 'yaml-render'))).nodes[0], 'yaml-render')
  })

  describe('languages', () => {
    it('matches only spec fences by default', async () => {
      expect((await parse(fence(card))).nodes[0][0]).toBe('json-render')
      expectInert((await parse(fence(card, 'json-render'))).nodes[0], 'json-render')
    })

    it('matches every listed language', async () => {
      const plugins = [jsonRender({ languages: ['spec', 'json-render'] })]
      for (const language of ['spec', 'json-render']) {
        const doc = await parseMarkdown(fence(card, language), { plugins })
        expect(doc.nodes).toEqual([['json-render', { ':spec': JSON.stringify(card) }]])
      }
    })

    it('can match json-render fences only', async () => {
      const plugins = [jsonRender({ languages: ['json-render'] })]
      expect((await parseMarkdown(fence(card, 'json-render'), { plugins })).nodes[0][0]).toBe('json-render')
      expectInert((await parseMarkdown(fence(card), { plugins })).nodes[0])
    })
  })

  describe('SpecStream', () => {
    it('compiles one JSON Patch per line into a spec', async () => {
      const doc = await parse(fence(cardStream))
      expect(doc.nodes).toEqual([['json-render', { ':spec': JSON.stringify(card) }]])
    })

    it('skips blank lines and comments', () => {
      expect(parseJsonRenderSpec(`// card\n\n${cardStream}\n\n`)).toEqual(card)
    })

    it('applies every RFC 6902 operation', () => {
      const spec = parseJsonRenderSpec(
        specStream(
          { op: 'add', path: '/root', value: 'list' },
          { op: 'add', path: '/elements/list', value: { type: 'Stack', props: {}, children: ['a', 'c'] } },
          { op: 'add', path: '/elements/list/children/1', value: 'b' },
          { op: 'add', path: '/elements/a', value: { type: 'Text', props: { text: 'A' } } },
          { op: 'copy', from: '/elements/a', path: '/elements/b' },
          { op: 'replace', path: '/elements/b/props/text', value: 'B' },
          { op: 'add', path: '/elements/draft', value: { type: 'Text', props: { text: 'C' } } },
          { op: 'move', from: '/elements/draft', path: '/elements/c' },
          { op: 'add', path: '/elements/gone', value: { type: 'Text' } },
          { op: 'remove', path: '/elements/gone' },
          { op: 'test', path: '/elements/c/props/text', value: 'C' }
        )
      )
      expect(spec).toEqual({
        root: 'list',
        elements: {
          list: { type: 'Stack', props: {}, children: ['a', 'b', 'c'] },
          a: { type: 'Text', props: { text: 'A' } },
          b: { type: 'Text', props: { text: 'B' } },
          c: { type: 'Text', props: { text: 'C' } },
        },
      })
      // `copy` copies the value instead of sharing it.
      expect(spec!.elements.a).not.toBe(spec!.elements.b)
    })

    it('rejects a stream whose copies keep doubling a value', async () => {
      const bomb = specStream(
        { op: 'add', path: '/root', value: 'a' },
        { op: 'add', path: '/state', value: [] },
        ...Array.from({ length: 26 }, () => ({ op: 'copy', from: '/state', path: '/state/-' }))
      )
      const start = performance.now()
      expect(parseJsonRenderSpec(bomb)).toBe(undefined)
      expect(parseJsonRenderSpec(bomb, { streaming: true })).toBe(undefined)
      expectInert((await parse(fence(bomb))).nodes[0])
      // While the fence streams, the node waits without a spec instead of showing code.
      expect((await parseStreaming('```spec\n' + bomb + '\n')).nodes).toEqual([['json-render', { ':loading': 'true' }]])
      expect(performance.now() - start).toBeLessThan(1_000)

      // A few doublings stay well within the budget.
      const small = specStream(
        { op: 'add', path: '/root', value: 'a' },
        { op: 'add', path: '/state', value: [] },
        ...Array.from({ length: 4 }, () => ({ op: 'copy', from: '/state', path: '/state/-' }))
      )
      expect(JSON.stringify(parseJsonRenderSpec(small)!.state)).toBe('[[],[[]],[[],[[]]],[[],[[]],[[],[[]]]]]')
    })

    it('skips a move whose destination cannot hold the value', () => {
      const base = [
        { op: 'add', path: '/root', value: 'list' },
        { op: 'add', path: '/elements/list', value: { type: 'Stack', props: {}, children: ['a', 'b'] } },
      ]
      const children = (...patches: unknown[]) =>
        parseJsonRenderSpec(specStream(...base, ...patches))!.elements.list.children
      for (const path of ['/elements/list/children/9', '/elements/list/children/x', '/elements/list/children/-/x']) {
        expect(children({ op: 'move', from: '/elements/list/children/0', path })).toEqual(['a', 'b'])
      }
      // An object key stays where it was, in its place among the other keys.
      const spec = parseJsonRenderSpec(
        specStream(...base, { op: 'move', from: '/elements/list', path: '/elements/list2/children/3/x' })
      )
      expect(Object.keys(spec!.elements)).toEqual(['list'])
      expect(spec!.elements.list.children).toEqual(['a', 'b'])
      const keys = parseJsonRenderSpec(
        specStream(
          ...base,
          { op: 'add', path: '/elements/z', value: { type: 'Text' } },
          { op: 'move', from: '/elements/list', path: '/elements/z/items/5' }
        )
      )
      expect(Object.keys(keys!.elements)).toEqual(['list', 'z'])

      // Valid moves still apply: to the end, within one array, and onto itself.
      expect(children({ op: 'move', from: '/elements/list/children/0', path: '/elements/list/children/-' })).toEqual([
        'b',
        'a',
      ])
      expect(children({ op: 'move', from: '/elements/list/children/0', path: '/elements/list/children/1' })).toEqual([
        'b',
        'a',
      ])
      expect(children({ op: 'move', from: '/elements/list/children/1', path: '/elements/list/children/1' })).toEqual([
        'a',
        'b',
      ])
    })

    it('leaves no parents behind for a patch that cannot apply', () => {
      expect(
        parseJsonRenderSpec(`${cardStream}\n${specStream({ op: 'add', path: '/state/items/5/x', value: 1 })}`)
      ).toEqual(card)
    })

    it('rejects the stream when a test operation fails', () => {
      expect(parseJsonRenderSpec(`${cardStream}\n${specStream({ op: 'test', path: '/root', value: 'x' })}`)).toBe(
        undefined
      )
    })

    it('unescapes ~1 and ~0 in pointer segments', () => {
      const spec = parseJsonRenderSpec(
        specStream(
          { op: 'add', path: '/root', value: 'a/b~c' },
          { op: 'add', path: '/elements/a~1b~0c', value: { type: 'Text', props: { 'x/y': 1 } } },
          { op: 'replace', path: '/elements/a~1b~0c/props/x~1y', value: 2 }
        )
      )
      expect(spec).toEqual({ root: 'a/b~c', elements: { 'a/b~c': { type: 'Text', props: { 'x/y': 2 } } } })
    })

    it('appends to an array with -', () => {
      const spec = parseJsonRenderSpec(
        specStream(
          { op: 'add', path: '/root', value: 'list' },
          { op: 'add', path: '/elements/list', value: { type: 'Stack', props: {}, children: [] } },
          { op: 'add', path: '/elements/list/children/-', value: 'a' },
          { op: 'add', path: '/elements/list/children/-', value: 'b' }
        )
      )
      expect(spec!.elements.list.children).toEqual(['a', 'b'])
    })

    it('creates missing and null parents', () => {
      const spec = parseJsonRenderSpec(
        specStream(
          { op: 'add', path: '/root', value: 'card' },
          { op: 'add', path: '/elements/card/type', value: 'Card' },
          { op: 'add', path: '/elements/card/props', value: null },
          { op: 'add', path: '/elements/card/props/title', value: 'Hi' },
          { op: 'add', path: '/state/items/-', value: 1 }
        )
      )
      expect(spec).toEqual({
        root: 'card',
        elements: { card: { type: 'Card', props: { title: 'Hi' } } },
        state: { items: [1] },
      })
    })

    it('gives elements without props an empty props object', () => {
      const spec = parseJsonRenderSpec(
        specStream(
          { op: 'add', path: '/root', value: 'a' },
          { op: 'add', path: '/elements/a', value: { type: 'Divider' } }
        )
      )
      expect(spec!.elements.a).toEqual({ type: 'Divider', props: {} })
    })

    it('ignores patches whose path reaches a prototype', () => {
      for (const path of [
        '/__proto__/polluted',
        '/elements/__proto__/polluted',
        '/constructor/prototype/polluted',
        '/elements/card/constructor',
        '/elements/prototype',
      ]) {
        const spec = parseJsonRenderSpec(`${cardStream}\n${specStream({ op: 'add', path, value: 'yes' })}`)
        expect(spec).toEqual(card)
      }
      const moved = parseJsonRenderSpec(
        `${cardStream}\n${specStream({ op: 'copy', from: '/__proto__', path: '/elements/x' })}`
      )
      expect(moved).toEqual(card)
      expect(({} as any).polluted).toBe(undefined)
      expect((Object.prototype as any).polluted).toBe(undefined)
    })

    it('waits for a root before emitting a node', async () => {
      const body = specStream({ op: 'add', path: '/elements/a', value: { type: 'Text', props: {} } })
      expectInert((await parse(fence(body))).nodes[0])
      expect((await parseStreaming('```spec\n' + body)).nodes).toEqual([['json-render', { ':loading': 'true' }]])
      const doc = await parseStreaming('```spec\n' + specStream({ op: 'add', path: '/root', value: 'a' }))
      expect(specOf(doc.nodes[0])).toEqual({ root: 'a', elements: {} })
    })

    it('leaves a closed fence that is not a spec as a code block', async () => {
      expectInert((await parse(fence('not json'))).nodes[0])
      expectInert((await parseStreaming(fence('not json') + '\n\nNext')).nodes[0])
    })

    it('leaves a closed fence with a line that is not a patch as a code block', async () => {
      expectInert((await parse(fence(`${cardStream}\nnot a patch`))).nodes[0])
      expectInert((await parse(fence(`${cardStream}\n{"op":"add","path":"/x"`))).nodes[0])
      expectInert((await parse(fence(`${cardStream}\n{"op":"merge","path":"/x"}`))).nodes[0])
      expectInert((await parseStreaming(fence(`${cardStream}\nnot a patch`) + '\n\nNext')).nodes[0])
    })

    it('renders every complete line while the stream is still being written', async () => {
      const source = '```spec\n' + cardStream + '\n'
      let frames = 0
      for (let i = '```spec\n'.length; i <= source.length; i++) {
        const node = (await parseStreaming(source.slice(0, i))).nodes[0] as any
        expect(node[0]).toBe('json-render')
        expect(node[1][':loading']).toBe('true')
        if (node[1][':spec'] === undefined) {
          // No root yet: the first line has not finished streaming.
          expect(i).toBeLessThanOrEqual('```spec\n'.length + cardStream.indexOf('\n'))
          continue
        }
        frames++
        const spec = specOf(node)
        expect(spec.root).toBe('card')
        expect(Object.keys(spec.elements).every((key) => card.elements[key as keyof typeof card.elements])).toBe(true)
      }
      expect(frames).toBeGreaterThan(0)
      expect(specOf((await parseStreaming(source)).nodes[0])).toEqual(card)
    })

    it('renders chunk by chunk through a reused streaming parser', async () => {
      const parser = createMarkdownParser({ plugins: [jsonRender()] })
      const source = `Intro\n\n\`\`\`spec\n${cardStream}\n\`\`\`\n\nOutro`
      let markdown = ''
      for (let i = 0; i < source.length; i += 7) {
        markdown = source.slice(0, i + 7)
        await parser(markdown, { streaming: true })
      }
      const doc = await parser(source)
      expect(doc.nodes).toEqual([
        ['p', {}, 'Intro'],
        ['json-render', { ':spec': JSON.stringify(card) }],
        ['p', {}, 'Outro'],
      ])
    })
  })

  describe('streaming JSON', () => {
    const shorthand = {
      type: 'Text',
      props: { text: 'Hello "world" \\ \u00e9', size: -1.5e3, bold: true, color: null },
    }

    it('closes a half-streamed full spec on every frame', () => {
      const source = JSON.stringify({ ...card, state: { count: 0 } }, null, 2)
      for (let i = 1; i < source.length; i++) {
        const spec = parseJsonRenderSpec(source.slice(0, i), { streaming: true })
        if (spec === undefined) continue
        expect(typeof spec.root).toBe('string')
        expect(spec.root.length).toBeGreaterThan(0)
        for (const element of Object.values(spec.elements)) {
          expect(typeof element.type).toBe('string')
          expect(element.props).toBeTypeOf('object')
          expect(element.props).not.toBe(null)
          if ('children' in element) {
            expect((element.children as unknown[]).every((child) => typeof child === 'string')).toBe(true)
          }
        }
      }
      expect(parseJsonRenderSpec(source, { streaming: true })).toEqual({ ...card, state: { count: 0 } })
    })

    it('closes a half-streamed single-element shorthand on every frame', () => {
      const source = JSON.stringify(shorthand)
      const seen: unknown[] = []
      for (let i = 1; i < source.length; i++) {
        const spec = parseJsonRenderSpec(source.slice(0, i), { streaming: true })
        if (spec === undefined) continue
        expect(spec.root).toBe('root')
        expect(spec.elements.root!.props).toBeTypeOf('object')
        seen.push(spec.elements.root!.props)
      }
      expect(seen).toContainEqual({ text: 'Hello "wo' })
      expect(seen).toContainEqual({ text: shorthand.props.text, size: -1500 })
      expect(parseJsonRenderSpec(source, { streaming: true })).toEqual({
        root: 'root',
        elements: { root: shorthand },
      })
    })

    it('drops cut-off escapes, keys, and literals', () => {
      const partial = (source: string) => parseJsonRenderSpec(source, { streaming: true })?.elements.root
      expect(partial('{"type":"Text","props":{"text":"a\\')).toEqual({ type: 'Text', props: { text: 'a' } })
      expect(partial('{"type":"Text","props":{"text":"a\\u00')).toEqual({ type: 'Text', props: { text: 'a' } })
      expect(partial('{"type":"Text","props":{"te')).toEqual({ type: 'Text', props: {} })
      expect(partial('{"type":"Text","props":{"text":')).toEqual({ type: 'Text', props: {} })
      expect(partial('{"type":"Text","props":{"on":tru')).toEqual({ type: 'Text', props: {} })
      expect(partial('{"type":"Text","props":{"on":true,"n":1')).toEqual({ type: 'Text', props: { on: true, n: 1 } })
      expect(partial('{"type":"Text","props":{"n":-')).toEqual({ type: 'Text', props: {} })
      expect(partial('{"type":"Text","props":{"n":12.')).toEqual({ type: 'Text', props: {} })
      expect(partial('{"type":"Text","props":{"n":1e+')).toEqual({ type: 'Text', props: {} })
      expect(partial('{"type":"Text","props":{"list":[1,2,')).toEqual({ type: 'Text', props: { list: [1, 2] } })
      expect(partial('{"type":"Text","props":null')).toEqual({ type: 'Text', props: {} })
      expect(partial('{"ty')).toBe(undefined)
    })

    it('closes a long unfinished string in linear time', () => {
      const source = '{"type":"Text","props":{"text":"' + 'a'.repeat(32_000)
      const start = performance.now()
      const spec = parseJsonRenderSpec(source, { streaming: true })
      expect(performance.now() - start).toBeLessThan(100)
      expect(spec!.elements.root!.props).toEqual({ text: 'a'.repeat(32_000) })
    })

    it('keeps only elements that have a type, with safe children and slots', () => {
      const spec = parseJsonRenderSpec(
        '{"root":"a","elements":{"a":{"type":"Stack","props":{},"children":["b",1,null,"c"],"slots":{"x":["d",2],"y":"z"}},"b":{"props":{}},"c":{"type":"Te',
        { streaming: true }
      )
      expect(spec).toEqual({
        root: 'a',
        elements: {
          a: { type: 'Stack', props: {}, children: ['b', 'c'], slots: { x: ['d'] } },
          c: { type: 'Te', props: {} },
        },
      })
    })

    it('renders a json-render node while a JSON fence is still open', async () => {
      const source = '```spec\n' + JSON.stringify(card, null, 2)
      for (let i = 8; i <= source.length; i += 3) {
        const node = (await parseStreaming(source.slice(0, i))).nodes[0] as any
        expect(node[0]).toBe('json-render')
        expect(node[1][':loading']).toBe('true')
        if (node[1][':spec'] !== undefined) {
          // The root shows up while its name is still streaming.
          expect(card.root.startsWith(specOf(node).root)).toBe(true)
        }
      }
      expect(specOf((await parseStreaming(source)).nodes[0])).toEqual(card)
    })

    it('does not close half-written JSON in a closed fence or a final parse', async () => {
      const body = '{"root": "card", "elements": {'
      expectInert((await parse('```spec\n' + body)).nodes[0])
      expectInert((await parseStreaming(fence(body) + '\n\nNext')).nodes[0])
      expect(parseJsonRenderSpec(body)).toBe(undefined)
    })
  })

  describe('loading', () => {
    it('marks a node in a fence a streaming parse ends inside', async () => {
      const doc = await parseStreaming('```spec\n' + JSON.stringify(card))
      expect(doc.nodes).toEqual([['json-render', { ':spec': JSON.stringify(card), ':loading': 'true' }]])
    })

    it('waits without a spec, instead of showing code, until the first spec arrives', async () => {
      for (const markdown of [
        '```spec',
        '```spec\n',
        '```spec\n{"op":"add","path":"/root","value":"card',
        '```spec\n{"ro',
      ]) {
        expect((await parseStreaming(markdown)).nodes).toEqual([['json-render', { ':loading': 'true' }]])
      }
      // Outside a streaming parse the same text is a code block.
      expectInert((await parse('```spec\n{"ro')).nodes[0])
    })

    it('keeps the spec while the closing fence is half typed', async () => {
      const node = ['json-render', { ':spec': JSON.stringify(card), ':loading': 'true' }]
      const body = JSON.stringify(card)
      // Without auto-close, the half-typed closer reaches the fence body.
      const parseRaw = (markdown: string) =>
        createMarkdownParser({ plugins: [jsonRender()], autoClose: false })(markdown, { streaming: true })
      for (const closer of ['`', '``', '`` ']) {
        expect((await parseRaw(`\`\`\`spec\n${body}\n${closer}`)).nodes).toEqual([node])
        expect((await parseStreaming(`\`\`\`spec\n${body}\n${closer}`)).nodes).toEqual([node])
      }
      for (const closer of ['~', '~~']) {
        expect((await parseRaw(`~~~spec\n${body}\n${closer}`)).nodes).toEqual([node])
      }
      // A run as long as the opener closes the fence.
      expect((await parseRaw(`\`\`\`spec\n${body}\n\`\`\``)).nodes).toEqual([
        ['json-render', { ':spec': JSON.stringify(card) }],
      ])
      // Backticks inside the JSON are kept.
      const ticks = { type: 'Text', props: { text: '``' } }
      expect(
        specOf((await parseRaw('```spec\n' + JSON.stringify(ticks) + '\n`')).nodes[0]).elements.root.props
      ).toEqual({
        text: '``',
      })
    })

    it('drops the mark once the fence closes', async () => {
      const doc = await parseStreaming(fence(card) + '\n\nNext')
      expect(doc.nodes[0]).toEqual(['json-render', { ':spec': JSON.stringify(card) }])
    })

    it('never marks a node outside a streaming parse', async () => {
      expect((await parse('```spec\n' + JSON.stringify(card))).nodes[0]).toEqual([
        'json-render',
        { ':spec': JSON.stringify(card) },
      ])
      const doc = await createMarkdownParser({ plugins: [jsonRender()] })('```spec\n' + JSON.stringify(card), {
        streaming: false,
      })
      expect(doc.nodes[0]).toEqual(['json-render', { ':spec': JSON.stringify(card) }])
    })

    it('marks an open fence inside blockquotes, lists and components', async () => {
      const body = JSON.stringify({ type: 'Text', props: { text: 'Hi' } })
      const spec = JSON.stringify({ root: 'root', elements: { root: { props: { text: 'Hi' }, type: 'Text' } } })
      const node = (loading: boolean) => [
        'json-render',
        loading ? { ':spec': spec, ':loading': 'true' } : { ':spec': spec },
      ]
      const cases: [string, string, (child: unknown) => unknown][] = [
        ['> ```spec\n> ' + body, '\n> ```\n\nNext', (child) => ['blockquote', {}, child]],
        [
          '- item\n\n  ```spec\n  ' + body,
          '\n  ```\n\nNext',
          (child) => ['ul', {}, ['li', {}, ['p', {}, 'item'], child]],
        ],
        ['::card\n```spec\n' + body, '\n```\n::\n\nNext', (child) => ['card', {}, child]],
      ]
      for (const [open, close, wrap] of cases) {
        const withoutLines = (nodes: unknown[]) =>
          JSON.parse(JSON.stringify(nodes).replace(/,?"\$":\{"line":\d+\}/g, ''))
        expect(withoutLines((await parseStreaming(open)).nodes)).toEqual([wrap(node(true))])
        expect(withoutLines((await parseStreaming(open + close)).nodes)).toEqual([wrap(node(false)), ['p', {}, 'Next']])
        expect((await parse(open)).nodes).toEqual([wrap(node(false))])
      }
    })

    it('treats a fence its container ended as closed', async () => {
      const doc = await parseStreaming('> ```spec\n> ' + JSON.stringify(card) + '\n\nNext')
      expect((doc.nodes[0] as any)[2]).toEqual(['json-render', { ':spec': JSON.stringify(card) }])
    })
  })

  describe('security', () => {
    const unsafe = {
      root: 'card',
      elements: {
        card: { type: 'Card', props: { href: 'javascript:alert(1)', onClick: 'alert(1)', title: 'Hi' }, children: [] },
      },
    }

    it('strips unsafe props from a streamed SpecStream', async () => {
      const stream = specStream(
        { op: 'add', path: '/root', value: 'card' },
        { op: 'add', path: '/elements/card', value: unsafe.elements.card }
      )
      const doc = await parseStreaming('```spec\n' + stream + '\n')
      expect(specOf(doc.nodes[0]).elements.card.props).toEqual({ title: 'Hi' })
      expect((doc.nodes[0] as any)[1][':loading']).toBe('true')
    })

    it('strips unsafe props from healed JSON', async () => {
      const source = JSON.stringify(unsafe)
      const doc = await parseStreaming('```spec\n' + source.slice(0, source.indexOf('"title"')))
      expect(specOf(doc.nodes[0]).elements.card.props).toEqual({})
    })
  })

  describe('stringify', () => {
    it('writes the node back as a spec fence that parses to the same node', async () => {
      const doc = await parse(`Intro\n\n${fence({ type: 'Text', props: { text: 'a\n```\nb' } })}`)
      const markdown = await renderMarkdown(doc, { components: { 'json-render': stringifyJsonRender } })
      expect(markdown).toContain('```spec\n{\n  "root": "root",')
      expect((await parse(markdown)).nodes).toEqual(doc.nodes)
    })

    it('writes a compiled SpecStream back as a JSON spec', async () => {
      const doc = await parse(fence(cardStream))
      const markdown = await renderMarkdown(doc, { components: { 'json-render': stringifyJsonRender } })
      expect(markdown).toBe('```spec\n' + JSON.stringify(card, null, 2) + '\n```')
      expect((await parse(markdown)).nodes).toEqual(doc.nodes)
    })

    it('writes another fence language', async () => {
      const plugins = [jsonRender({ languages: ['json-render'] })]
      const doc = await parseMarkdown(fence(card, 'json-render'), { plugins })
      const markdown = await renderMarkdown(doc, {
        components: { 'json-render': createJsonRenderStringifier('json-render') },
      })
      expect(markdown.startsWith('```json-render\n')).toBe(true)
      expect((await parseMarkdown(markdown, { plugins })).nodes).toEqual(doc.nodes)
    })

    it('picks a fence longer than any backtick run that starts a line in the spec', async () => {
      const node = ['json-render', { ':spec': '{\n````\n}' }]
      const markdown = await renderMarkdown({ nodes: [node] } as any, {
        components: { 'json-render': stringifyJsonRender },
      })
      expect(markdown).toBe('`````spec\n{\n````\n}\n`````')
    })
  })
})
