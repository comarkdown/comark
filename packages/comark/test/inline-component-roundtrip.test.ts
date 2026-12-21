import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index'
import { renderMarkdown } from '../src/render'
import emoji from '../src/plugins/emoji'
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

describe('inline component boundaries', () => {
  it.each(['"', "'", '»', '（', '\v', '\f', '\u00A0', '\uFEFF'])(
    'recognizes a bare component after %j',
    async (boundary) => {
      const prefix = `See${boundary}`
      const document = await parseMarkdown(`${prefix}:badge here.`)
      expect(document.nodes).toEqual([['p', {}, prefix, ['badge', {}], ' here.']])
    }
  )

  it('round-trips props and nested inline content after punctuation', async () => {
    const markdown = 'See (:Reference{text="More information"}) and **“:badge[New]{color="blue"}”**.'
    const document = await parseMarkdown(markdown)
    expect(document.nodes).toEqual([
      [
        'p',
        {},
        'See (',
        ['Reference', { text: 'More information' }],
        ') and ',
        ['strong', {}, '“', ['badge', { color: 'blue' }, 'New'], '”'],
        '.',
      ],
    ])
    const rendered = await renderMarkdown(document)
    expect(rendered).toBe(markdown)
    expect((await parseMarkdown(rendered)).nodes).toEqual(document.nodes)
  })

  it('preserves literal colons in URLs, link destinations, and code', async () => {
    const url = 'https://example.com/path/(:id)'
    const document = await parseMarkdown(`See ${url}, <${url}>, [route](${url}), and \`(:id)\`.`)
    expect(document.nodes).toEqual([
      [
        'p',
        {},
        'See ',
        ['a', { href: url }, url],
        ', ',
        ['a', { href: url }, url],
        ', ',
        ['a', { href: url }, 'route'],
        ', and ',
        ['code', {}, '(:id)'],
        '.',
      ],
    ])
    expect((await parseMarkdown(await renderMarkdown(document))).nodes).toEqual(document.nodes)
  })

  it('preserves component-like text inside HTML and Comark attributes', async () => {
    const markdown = 'See <span title="(:badge)">text</span> and (:Reference{text="(:badge)"}).'
    const document = await parseMarkdown(markdown)
    expect(document.nodes).toEqual([
      [
        'p',
        {},
        'See ',
        ['span', { $: { html: 1, block: 0 }, title: '(:badge)' }, 'text'],
        ' and (',
        ['Reference', { text: '(:badge)' }],
        ').',
      ],
    ])
    expect(await renderMarkdown(document)).toBe(markdown)
  })

  it('keeps a colon after an ASCII opening brace literal', async () => {
    const markdown = 'See x{:badge'
    const document = await parseMarkdown(markdown, { autoClose: false })
    expect(document.nodes).toEqual([['p', {}, markdown]])
  })

  it('lets the emoji plugin handle shortcodes after punctuation', async () => {
    const document = await parseMarkdown('See (:smile:).', { plugins: [emoji()] })
    expect(document.nodes).toEqual([['p', {}, 'See (😄).']])
  })
})

describe('paragraph with no plain-text sibling', () => {
  it.each([
    ['adjacent spans', '[a]{.x}[b]{.y}'],
    ['a component next to inline formatting', '**bold**:badge[x]'],
    ['a component after a link', '[link](/guide):badge[x]'],
    ['a component after inline HTML', '<i>html</i>:badge[x]'],
    ['adjacent components', ':badge[a]:badge[b]'],
  ])('keeps %s inline in the paragraph', async (_, md) => {
    const t1 = await parseMarkdown(md)
    const rendered = await renderMarkdown(t1)

    expect(rendered).toBe(md)
    expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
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

describe('markdown/html output of a component in a heading or table cell', () => {
  it('keeps a heading component on one line', async () => {
    const t = await parseMarkdown('## :badge[new]')
    expect(await renderMarkdown(t, { format: 'markdown/html' })).toBe('## <badge>new</badge>')
  })

  it('keeps a table cell component on one line', async () => {
    const t = await parseMarkdown('| :badge[x] | b |\n| - | - |\n| 1 | 2 |')
    expect(await renderMarkdown(t, { format: 'markdown/html' })).toBe(
      '| <badge>x</badge> | b   |\n| ---------------- | --- |\n| 1                | 2   |'
    )
  })
})

describe('component that opens a tight list item', () => {
  it.each([
    ['the only content of an item', '- :doc[A]{nid="1"}\n- b'],
    ['the only content of a later item', '- a\n- :badge[x]'],
    ['an ordered item', '1. :badge[x]\n2. b'],
    ['a task item', '- [ ] :badge[x]\n- [x] b'],
    ['a component without content', '- :icon{name="a"}\n- b'],
    ['an item with a nested list', '- :badge[x]\n  - sub'],
  ])('keeps %s inline', async (_, md) => {
    const t1 = await parseMarkdown(md)
    const rendered = await renderMarkdown(t1)

    expect(rendered).toBe(md)
    expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
  })

  it('keeps a component with block content in block form', async () => {
    const md = '- ::note\n  One.\n\n  Two.\n  ::'
    const t1 = await parseMarkdown(md)
    const rendered = await renderMarkdown(t1)

    expect(rendered).toContain('::note')
    expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
  })
})

describe('markdown/html output of a component that opens a tight list item', () => {
  it('keeps the component on one line', async () => {
    const t = await parseMarkdown('- :badge[x]\n- b')
    const rendered = await renderMarkdown(t, { format: 'markdown/html' })

    expect(rendered).toBe('- <badge>x</badge>\n- b')
    expect((await parseMarkdown(rendered)).nodes).toEqual([
      ['ul', {}, ['li', {}, ['badge', { $: { html: 1, block: 1 } }, 'x']], ['li', {}, 'b']],
    ])
  })

  it('keeps block content of a nested list item in block form', async () => {
    const t = await parseMarkdown('- :badge[x]\n  - ::note\n    One.\n\n    Two.\n    ::')
    const rendered = await renderMarkdown(t, { format: 'markdown/html' })

    expect(rendered).toBe('- <badge>x</badge>\n  - <note>\n\n    One.\n\n    Two.\n\n    </note>')
  })
})

describe('list item content that is not an inline component', () => {
  it('keeps a raw HTML block indented under the marker', async () => {
    const md = '- <div>\n  Hello\n  </div>\n- next'
    const t1 = await parseMarkdown(md)

    for (const format of ['markdown/comark', 'markdown/html'] as const) {
      const rendered = await renderMarkdown(t1, { format })
      expect(rendered).toBe(md)
      expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
    }
  })

  it('keeps comments in the item', async () => {
    const md = '- <!-- a -->\n\n  <!-- b -->'
    const t1 = await parseMarkdown(md)

    for (const format of ['markdown/comark', 'markdown/html'] as const) {
      const rendered = await renderMarkdown(t1, { format })
      expect(rendered).toBe(md)
      expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
    }
  })

  it('treats a tag named like an Object.prototype key as a component', async () => {
    const md = '- :constructor[x]\n- b'
    const t1 = await parseMarkdown(md)
    const rendered = await renderMarkdown(t1)

    expect(rendered).toBe(md)
    expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
  })

  it('follows a node edited in place between renders', async () => {
    const t = await parseMarkdown('- :badge[x]\n- b')
    expect(await renderMarkdown(t)).toBe('- :badge[x]\n- b')

    // The badge now holds block content, so the item is no longer inline.
    const badge = ((t.nodes[0] as unknown[])[2] as unknown[])[2] as unknown[]
    badge.splice(2, 1, ['p', {}, 'One.'], ['p', {}, 'Two.'])
    const rendered = await renderMarkdown(t)

    expect(rendered).toContain('::badge')
    expect((await parseMarkdown(rendered)).nodes).toEqual(t.nodes)
  })
})

describe('component in a tight list item that cannot be written inline', () => {
  const list = (...items: unknown[]): MarkdownDocument =>
    ({ frontmatter: {}, meta: {}, nodes: [['ul', {}, ...items.map((item) => ['li', {}, item])]] }) as MarkdownDocument

  it('keeps a component holding a raw HTML block span in block form', async () => {
    const t = list(['badge', {}, ['span', { $: { html: 1, block: 1 } }, 'x']], 'b')
    const rendered = await renderMarkdown(t)

    expect(rendered).toBe('- ::badge\n  <span>x</span>\n  ::\n- b')
    const [ul] = (await parseMarkdown(rendered)).nodes as unknown[][]
    expect(ul.length).toBe(4)
  })

  it('keeps a component holding an inline span inline', async () => {
    const md = '- :badge[<span>x</span>]\n- b'
    const t1 = await parseMarkdown(md)
    const rendered = await renderMarkdown(t1)

    expect(rendered).toBe(md)
    expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
  })

  it.each([
    ['a `:template` component', '- :template[x]\n- b'],
    ['a component with content before a bare one', '- :foo[a]:bar\n- b'],
    ['a component with attributes before a bare one', '- :foo{x="1"}:bar\n- b'],
    ['a bare component followed by a nested list', '- :icon\n  - sub'],
  ])('keeps %s inline', async (_, md) => {
    const t1 = await parseMarkdown(md)
    const rendered = await renderMarkdown(t1)

    expect(rendered).toBe(md)
    expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
  })

  it.each([
    ['a component with a named slot', '- ::card\n  #title\n  Hi\n  ::\n- b'],
    ['a bare component followed by another component', '- ::foo\n  ::\n  ::bar\n  ::'],
  ])('keeps %s in block form', async (_, md) => {
    const t1 = await parseMarkdown(md)
    const rendered = await renderMarkdown(t1)

    expect(rendered).toBe(md)
    expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
  })
})

describe('tight list item content that inline form would merge', () => {
  const item = (...children: unknown[]): MarkdownDocument =>
    ({ frontmatter: {}, meta: {}, nodes: [['ul', {}, ['li', {}, ...children], ['li', {}, 'b']]] }) as MarkdownDocument

  it('keeps content after a nested list out of its last item', async () => {
    const t = item(['badge', {}, 'before'], ['ul', {}, ['li', {}, 'sub']], ['badge', {}, 'after'])
    const rendered = await renderMarkdown(t)

    expect(rendered).not.toContain('sub:badge')
    expect((await parseMarkdown(rendered)).nodes).toEqual(t.nodes)
  })

  it.each([
    ['an empty class', ['foo', { class: '' }]],
    ['an empty text child', ['foo', {}, '']],
  ])('keeps a component with %s apart from the next component', async (_, foo) => {
    const rendered = await renderMarkdown(item(foo, ['bar', {}]))

    expect(rendered).toBe('- ::foo\n  ::\n  ::bar\n  ::\n- b')
    expect((await parseMarkdown(rendered)).nodes).toEqual(item(['foo', {}], ['bar', {}]).nodes)
  })

  it.each([
    ['a link', ['a', { href: '/guide' }, 'guide'], '- :foo{}[guide](/guide)\n- b'],
    ['a span', ['span', { class: 'x' }, 'a'], '- :foo{}[a]{.x}\n- b'],
  ])('ends a bare component before %s', async (_, next, md) => {
    const t = item(['foo', {}], next)
    const rendered = await renderMarkdown(t)

    expect(rendered).toBe(md)
    expect((await parseMarkdown(rendered)).nodes).toEqual(t.nodes)
  })

  it('keeps a component holding a no-break space inline', async () => {
    const md = '- :foo[&nbsp;]:bar[x]\n- b'
    const t1 = await parseMarkdown(md)
    const rendered = await renderMarkdown(t1)

    expect(rendered).toBe(md)
    expect((await parseMarkdown(rendered)).nodes).toEqual(t1.nodes)
  })

  it('ends a bare component before a link when a transformNode hook copies it', async () => {
    const t = item(['foo', {}], ['a', { href: '/guide' }, 'guide'])
    const rendered = await renderMarkdown(t, { transformNode: ({ props }) => ({ props: { ...props } }) })

    expect(rendered).toBe('- :foo{}[guide](/guide)\n- b')
    expect((await parseMarkdown(rendered)).nodes).toEqual(t.nodes)
  })
})
