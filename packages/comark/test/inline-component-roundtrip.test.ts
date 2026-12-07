import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index'
import { renderMarkdown } from '../src/render'
import type { MarkdownDocument } from '../src'

/**
 * An inline-positioned component must render its element children in inline
 * form too: a block `:::fence` inside `:name[...]` cannot be parsed back.
 * Children here are kept bracket-free so these cases do not depend on the
 * parser's nested-bracket handling.
 */
const tree = (...children: unknown[]): MarkdownDocument =>
  ({ frontmatter: {}, meta: {}, nodes: [['p', {}, ...children]] }) as MarkdownDocument

describe('inline component round-trip (renderMarkdown → parseMarkdown)', () => {
  it('renders element children of an inline component in inline form', async () => {
    const t = tree('a ', ['alert', {}, ['item', { x: '1' }]], ' b')
    const rendered = await renderMarkdown(t)

    expect(rendered).toBe('a :alert[:item{x="1"}] b')
    expect((await parseMarkdown(rendered)).nodes).toEqual(t.nodes)
  })

  it('keeps text-only children inline', async () => {
    const t = tree('a ', ['alert', {}, 'hello'], ' b')
    const rendered = await renderMarkdown(t)

    expect(rendered).toBe('a :alert[hello] b')
    expect((await parseMarkdown(rendered)).nodes).toEqual(t.nodes)
  })

  it('renders element children of a span in inline form', async () => {
    const t = tree('a ', ['span', {}, ['item', { x: '1' }]], ' b')
    const rendered = await renderMarkdown(t)

    expect(rendered).toBe('a [:item{x="1"}] b')
    expect((await parseMarkdown(rendered)).nodes).toEqual(t.nodes)
  })
})

describe('component that is the only content of a heading or table cell', () => {
  it.each([
    ['an h1 span', '# [Draft]{.tag}\n'],
    ['an h2 component', '## :badge[new]\n'],
    ['an h3 component without content', '### :icon{name="a"}\n'],
    ['a header cell component', '| :badge[x] | b |\n| - | - |\n| 1 | 2 |\n'],
  ])('keeps %s inline', async (_, md) => {
    const t1 = await parseMarkdown(md)
    const rendered = await renderMarkdown(t1)
    expect(rendered).not.toContain('\n::')
    expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
  })

  it('writes the heading in ATX form', async () => {
    expect(await renderMarkdown(await parseMarkdown('## :badge[new]'))).toBe('## :badge[new]')
  })
})
