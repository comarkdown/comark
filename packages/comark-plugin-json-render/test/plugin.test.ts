import { describe, expect, it } from 'vitest'
import { parseMarkdown } from 'comark'
import { renderMarkdown } from 'comark/render'
import jsonRender, { stringifyJsonRender } from '../src/index.ts'

const fence = (spec: unknown, language = 'json-render') =>
  `\`\`\`${language}\n${typeof spec === 'string' ? spec : JSON.stringify(spec)}\n\`\`\``

const parse = (markdown: string) => parseMarkdown(markdown, { plugins: [jsonRender()] })

/** The parsed `:spec` prop of a `json-render` node. */
const specOf = (node: unknown) => JSON.parse((node as any)[1][':spec'])

function expectInert(node: unknown, language = 'json-render') {
  expect((node as any)[0]).toBe('pre')
  expect((node as any)[1].language).toBe(language)
}

const card = {
  root: 'card',
  elements: {
    card: { type: 'Card', props: { title: 'Hello' }, children: ['text'] },
    text: { type: 'Text', props: { text: 'World' } },
  },
}

describe('json-render plugin', () => {
  it('replaces a fence with one json-render node carrying the spec as JSON', async () => {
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

  it('leaves fences that are not a JSON spec as code blocks', async () => {
    for (const body of ['{"root": "card", "elements": {', '[1, 2]', '"x"', '{"title": "no type or root"}']) {
      expectInert((await parse(fence(body))).nodes[0])
    }
    expectInert((await parse(fence('type: Text', 'yaml-render'))).nodes[0], 'yaml-render')
  })

  it('writes the node back as a json-render fence that parses to the same node', async () => {
    const doc = await parse(`Intro\n\n${fence({ type: 'Text', props: { text: 'a\n```\nb' } })}`)
    const markdown = await renderMarkdown(doc, { components: { 'json-render': stringifyJsonRender } })
    expect(markdown).toContain('```json-render\n{\n  "root": "root",')
    expect((await parse(markdown)).nodes).toEqual(doc.nodes)
  })

  it('picks a fence longer than any backtick run that starts a line in the spec', async () => {
    const node = ['json-render', { ':spec': '{\n````\n}' }]
    const markdown = await renderMarkdown({ nodes: [node] } as any, {
      components: { 'json-render': stringifyJsonRender },
    })
    expect(markdown).toBe('`````json-render\n{\n````\n}\n`````')
  })
})
