import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index'
import { renderMarkdown } from '../src/render'
import type { MarkdownDocument } from '../src/types'

async function roundTrip(md: string, options?: Parameters<typeof parseMarkdown>[1]) {
  const t1 = await parseMarkdown(md, options)
  const rendered = await renderMarkdown(t1)
  const t2 = await parseMarkdown(rendered, options)
  return { t1, t2, rendered }
}

describe('code fence selection', () => {
  it('picks a fence that content with both ``` and ~~~ cannot close', async () => {
    const code = 'let a = 1\n```\n~~~\n::alert\nowned\n::'
    const doc = {
      frontmatter: {},
      meta: {},
      nodes: [['pre', { language: 'js' }, ['code', { class: 'language-js' }, code]]],
    } as unknown as MarkdownDocument
    const rendered = await renderMarkdown(doc)
    const t2 = await parseMarkdown(rendered)
    expect(t2.nodes).toEqual(doc.nodes)
  })

  it('widens the fence past the longest backtick run in the content', async () => {
    const code = 'const s = ""\n````\nend'
    const doc = {
      frontmatter: {},
      meta: {},
      nodes: [['pre', { language: 'js' }, ['code', { class: 'language-js' }, code]]],
    } as unknown as MarkdownDocument
    const rendered = await renderMarkdown(doc)
    const t2 = await parseMarkdown(rendered)
    expect(t2.nodes).toEqual(doc.nodes)
  })
})

describe('inline code fence selection', () => {
  const cases: Record<string, string> = {
    'a lone backtick': 'Type `` ` `` to start code.',
    'a leading and trailing backtick': '`` `a` ``',
    'a double backtick run': '`a``b`',
    'a leading and trailing space': '`  a  `',
  }

  for (const [name, md] of Object.entries(cases)) {
    it(`keeps code with ${name}`, async () => {
      const { t1, t2 } = await roundTrip(md)
      expect(t2.nodes).toEqual(t1.nodes)
    })
  }

  it('keeps the attributes of code that starts with a backtick', async () => {
    const { t1, t2, rendered } = await roundTrip('`` `foo` ``{lang="md"}')
    expect(rendered).toBe('`` `foo` ``{lang="md"}')
    expect(t2.nodes).toEqual(t1.nodes)
  })

  it('keeps the output of code that already round-tripped', async () => {
    const { rendered } = await roundTrip('`a` ``b`c`` ` d`')
    expect(rendered).toBe('`a` ``b`c`` ` d`')
  })
})

describe('component marker escaping', () => {
  it('keeps escaped :: markers as literal text through a round trip', async () => {
    const { t2 } = await roundTrip('\\:\\:alert')
    expect(t2.nodes).toEqual([['p', {}, '::alert']])
  })

  it('keeps entity-encoded :: markers as literal text through a round trip', async () => {
    const { t2 } = await roundTrip('&#58;&#58;alert')
    expect(t2.nodes).toEqual([['p', {}, '::alert']])
  })

  it('escapes a bare :: line inside block component content', async () => {
    // The middle paragraph is the literal text `::` (escaped in the source),
    // which must not become a fence close after serialization.
    const md = '::card\nfirst\n\n\\::\n\nsecond\n::'
    const { t1, t2 } = await roundTrip(md)
    expect(t2.nodes).toEqual(t1.nodes)
  })

  it('escapes inline component markers in text', async () => {
    const { t2 } = await roundTrip('type \\:alert to continue')
    expect(t2.nodes).toEqual([['p', {}, 'type :alert to continue']])
  })

  it('escapes attribute block openers after inline elements', async () => {
    const { t2 } = await roundTrip('**bold** \\{.red}')
    expect(t2.nodes).toEqual([['p', {}, ['strong', {}, 'bold'], ' {.red}']])
  })
})

describe('comarkAttributes quoting', () => {
  it('round-trips attribute values containing double quotes', async () => {
    // The text sibling keeps the span inline in both parses (a lone
    // `:span[...]` line is a leaf block component).
    const md = `say :span[hi]{title='a"b'} now`
    const { t1, t2 } = await roundTrip(md)
    expect(t2.nodes).toEqual(t1.nodes)
  })

  it('does not let a quoted value inject a new attribute on re-parse', async () => {
    const md = `:span[hi]{title='x" bad="1'}`
    const { t2 } = await roundTrip(md)
    const span = (t2.nodes[0] as any[])[2] // p > span
    expect(span[1].title).toBe('x" bad="1')
    expect(span[1].bad).toBeUndefined()
  })
})

describe('line breaks', () => {
  it.each([
    ['before a word', ['p', {}, 'a ', ['br', {}], ' b']],
    ['after a component', ['p', {}, 'A ', ['badge', {}, 'x'], ' ', ['br', {}], ' word']],
    ['after inline code', ['p', {}, ['code', {}, 'x'], ' ', ['br', {}], '\ny']],
    ['between breaks', ['p', {}, 'a ', ['br', {}], ' ', ['br', {}], ' b']],
  ])('round-trips a break %s', async (_, node) => {
    const doc = { frontmatter: {}, meta: {}, nodes: [node] } as unknown as MarkdownDocument
    const t2 = await parseMarkdown(await renderMarkdown(doc))
    expect(t2.nodes).toEqual(doc.nodes)
  })
})

describe('component after a list', () => {
  it.each([
    ['in the default slot', '::card\n- one\n- two\n\n:::note\nhi\n:::\n::'],
    ['in a named slot', '::card\n#content\n- one\n- two\n\n:::note\nhi\n:::\n::'],
    [
      'in one of several named slots, after an ordered list',
      '::card\n#title\nTitle\n\n#content\n1. one\n2. two\n\n:::note\nhi\n:::\n\nafter\n\n#footer\nFooter\n::',
    ],
    ['two components deep', '::outer\n:::mid\n- one\n- two\n\n::::inner\nhi\n::::\n:::\n::'],
    ['two components deep in a named slot', '::outer\n:::mid\n#content\n- one\n\n::::inner\nhi\n::::\n:::\n::'],
    ['whose last item has nested content', '::card\n- one\n- two\n  - nested\n\n  more\n\n:::note\nhi\n:::\n::'],
    [
      'whose last item has nested content, in a named slot',
      '::card\n#content\n- one\n- two\n  - nested\n\n:::note\nhi\n:::\n::',
    ],
    [
      'when the component has its own named slots',
      '::card\n#content\n- one\n\n:::note\n#title\nT\n\n#body\nB\n:::\n\n#footer\nF\n::',
    ],
  ])('keeps a component %s out of the last list item', async (_, md) => {
    const { t1, t2 } = await roundTrip(md)
    expect(t2.nodes).toEqual(t1.nodes)
  })
})

describe('component in a blockquote', () => {
  it.each([
    ['nested', '> ::card\n>   :::note\n>   hi\n>   :::\n> ::'],
    ['nested after a paragraph', '> text\n>\n> ::card\n>   :::note\n>   hi\n>   :::\n> ::'],
    ['nested in a slot', '> ::card\n> #title\n>   :::note\n>   hi\n>   :::\n> ::'],
    ['three deep', '> ::card\n>   :::note\n>     ::::tip\n>     hi\n>     ::::\n>   :::\n> ::'],
    ['in a nested blockquote', '> > ::card\n> >   :::note\n> >   hi\n> >   :::\n> > ::'],
    ['in a list item', '- > ::card\n  >   :::note\n  >   hi\n  >   :::\n  > ::'],
    ['in a component', '::box\n> :::card\n>   ::::note\n>   hi\n>   ::::\n> :::\n::'],
    ['with attributes on the blockquote', '::blockquote{.q}\n> ::card\n>   :::note\n>   hi\n>   :::\n> ::\n::'],
    ['in an alert', '> [!NOTE]\n> ::card\n>   :::note\n>   hi\n>   :::\n> ::'],
  ])('keeps a component %s', async (_, md) => {
    const { t1, t2, rendered } = await roundTrip(md)
    expect(t2.nodes).toEqual(t1.nodes)
    expect(rendered.trim()).toBe(md)
  })
})

describe('lists, emphasis and headings', () => {
  it.each([
    ['an ordered list that starts at 0', '0. zero\n1. one\n'],
    ['adjacent bullet lists', '- a\n- b\n\n+ c\n\n* d\n'],
    ['adjacent ordered lists', '1. a\n\n1) b\n'],
    ['adjacent nested lists', '- a\n  - b\n\n  * c\n'],
    ['text after a code block in a tight list item', '- before\n  ~~~\n  code\n  ~~~\n  after\n'],
    [
      'a component after a code block in a tight list item',
      '- intro\n  ~~~\n  code\n  ~~~\n  ::box\n  # Title\n  ::\n',
    ],
    [
      'a tight list next to an item that keeps its paragraphs',
      '- before\n  ~~~\n  code\n  ~~~\n  after\n- sibling\n  - child\n',
    ],
    ['a comment between formatted text in a list item', '- **a**<!--x-->**b**\n  - nested\n'],
    ['a comment between formatted text in a single-paragraph list item', '- **a**<!--x-->**b**\n'],
    ['a list nested under item 10', '10. ten\n    - nested\n'],
    [
      'a list nested under the tenth item',
      '1. a\n2. b\n3. c\n4. d\n5. e\n6. f\n7. g\n8. h\n9. i\n10. j\n    - nested\n',
    ],
    ['a nested list that starts at 0 after text', '- parent\n\n  0. child\n'],
    ['emphasis inside emphasis', '*_foo_*\n'],
    ['emphasis that ends inside a word within emphasis', '_foo *bar*baz_\n'],
    ['emphasis inside a link inside emphasis', '_x [a*b*](/u) y_\n'],
    ['a multi-line heading', 'Foo\nbar\n===\n'],
    ['a multi-line level 2 heading with attributes', 'Foo\nbar {.c}\n---\n'],
    ['a multi-line heading that starts with an escaped marker', '\\# Foo\nbar\n===\n'],
  ])('keeps %s', async (_, md) => {
    const { t1, t2 } = await roundTrip(md)
    expect(t2.nodes).toEqual(t1.nodes)
  })

  it.each([
    ['a code block', '1. ```bash\n   npm install\n   npm test\n   ```\n2. next\n'],
    ['a code block with a blank line', '- ```js\n  a\n\n  b\n  ```\n'],
    ['a code block followed by text', '- ~~~\n  code\n  ~~~\n  after\n'],
    ['a multi-line blockquote', '- > a\n  > b\n'],
    ['a table', '- | a | b |\n  | - | - |\n  | 1 | 2 |\n- next\n'],
  ])('keeps a list item that starts with %s', async (_, md) => {
    const { t1, t2 } = await roundTrip(md)
    expect(t2.nodes).toEqual(t1.nodes)
  })

  it('indents a code block that opens a list item', async () => {
    const { rendered } = await roundTrip('1. ```bash\n   npm install\n   ```\n')
    expect(rendered).toBe('1. ```bash\n   npm install\n   ```')
  })

  it.each([
    ['- a\n\n  - b\n', '- a\n\n  - b'],
    ['- a\n\n  3. b\n', '- a\n\n  3. b'],
  ])('keeps one blank line before the nested list in %j', async (md, expected) => {
    const { rendered } = await roundTrip(md)
    expect(rendered).toBe(expected)
  })

  it.each([
    ['- Step\n  ## Title\n- Next', '- Step\n\n  ## Title\n- Next'],
    ['1. Step\n   ### Title\n   text', '1. Step\n\n   ### Title\n\n   text'],
    ['- [ ] Task\n  # Title', '- [ ] Task\n\n  # Title'],
    ['- # One\n  ## Two', '- # One\n  ## Two'],
    ['- a\n  - b\n  # Title', '- a\n\n  - b\n  # Title'],
    ['- a\n\n  Two\n  lines\n  ===', '- a\n\n  Two\n  lines\n  ==='],
    ['- a\n  ***\n  b', '- a\n\n  ***\n\n  b'],
    ['1. a\n\n   ---', '1. a\n\n   ---'],
    ['- a\n  - b\n\n  Two\n  lines\n  ===', '- a\n\n  - b\n\n  Two\n  lines\n  ==='],
    ['- > a\n\n  Two\n  lines\n  ---', '- > a\n\n  Two\n  lines\n  ---'],
    ['- a <hr> b', '- a <hr> b'],
    ['- <hr>\n  - n', '- <hr>\n  - n'],
    ['- [ ] a <h2>T</h2> b', '- [ ] a <h2>T</h2> b'],
  ])('keeps a heading or thematic break inside a list item: %j', async (md, expected) => {
    const { t1, t2, rendered } = await roundTrip(md)
    expect(t2.nodes).toEqual(t1.nodes)
    expect(rendered.trim()).toBe(expected)
  })

  it('does not turn list item text into a heading when a thematic break follows it', async () => {
    const nodes = [['ol', {}, ['li', {}, 'text', ['hr', {}]]]]
    const rendered = await renderMarkdown({ frontmatter: {}, meta: {}, nodes } as unknown as MarkdownDocument)
    const { nodes: parsed } = await parseMarkdown(rendered)
    expect(parsed).toEqual([['ol', {}, ['li', {}, ['p', {}, 'text'], ['hr', {}]]]])
  })

  it('keeps adjacent lists apart when a transformNode hook copies them', async () => {
    const t1 = await parseMarkdown('- a\n\n* b\n')
    const rendered = await renderMarkdown(t1, { transformNode: ({ props }) => ({ props: { ...props } }) })
    const t2 = await parseMarkdown(rendered)
    expect(t2.nodes).toEqual(t1.nodes)
  })
})

describe('link and image serialization', () => {
  const doc = (node: unknown) =>
    ({ frontmatter: {}, meta: {}, nodes: [['p', {}, node]] }) as unknown as MarkdownDocument

  // The URL the security plugin validated must be the URL a CommonMark reader sees.
  it.each([
    ['an unbalanced ")"', 'https://safe.com)javascript:alert(1)'],
    ['an unbalanced "("', 'https://a.com/(x'],
    ['balanced parentheses', 'https://en.wikipedia.org/wiki/Foo_(bar)'],
    ['an entity-like "&"', 'https://a.com/?a=1&amp;b=2'],
    ['a plain "&"', 'https://a.com/?a=1&b=2'],
    ['percent escapes', 'https://a.com/a%20b'],
  ])('keeps an href with %s', async (_, href) => {
    const rendered = await renderMarkdown(doc(['a', { href }, 'x']))
    const t2 = await parseMarkdown(rendered)
    expect((t2.nodes[0] as any)[2][1].href).toBe(href)
  })

  it('keeps an image src with an unbalanced ")"', async () => {
    const src = 'https://safe.com)javascript:alert(1)'
    const t2 = await parseMarkdown(await renderMarkdown(doc(['img', { src, alt: 'x' }])))
    expect((t2.nodes[0] as any)[2][1].src).toBe(src)
  })

  // `\` is `/` to the browser in an http URL, but a markdown reader encodes it as
  // `%5C`, which would turn `example.com\` into userinfo and evil.com into the host.
  it.each(['https://example.com\\@evil.com/x', 'https:\\\\example.com\\@evil.com/x'])(
    'keeps the host of %s',
    async (href) => {
      const t2 = await parseMarkdown(await renderMarkdown(doc(['a', { href }, 'x'])))
      const out = (t2.nodes[0] as any)[2][1].href
      expect(new URL(out).origin).toBe(new URL(href).origin)
    }
  )

  it('keeps a relative URL with a backslash on the same origin', async () => {
    const t2 = await parseMarkdown(await renderMarkdown(doc(['a', { href: '\\\\evil.com/x' }, 'x'])))
    const out = (t2.nodes[0] as any)[2][1].href
    expect(new URL(out, 'https://app.example/').origin).toBe('https://app.example')
  })

  it('keeps alt text from the parser as written', async () => {
    for (const md of ['![a\\](b) \\[c](/a.png)', '![[a]](/a.png)', '![a &lt; b](/a.png)']) {
      const { t1, t2 } = await roundTrip(md)
      expect(t2.nodes).toEqual(t1.nodes)
    }
  })

  it('reads back the alt text it writes', async () => {
    for (const alt of ['a]b', 'x\\', 'a\\]b', 'a[b]', 'plain alt', '\\[', 'a\\\\b', 'a\\*b', 'my_file']) {
      const tree = doc(['img', { src: 'i.png', alt }])
      expect((await parseMarkdown(await renderMarkdown(tree))).nodes).toEqual(tree.nodes)
    }
  })

  it.each([
    ['![a\\]b](i.png)', 'a]b'],
    ['![x\\\\](i.png)', 'x\\'],
    ['![\\[a\\]](i.png)', '[a]'],
    ['![my\\_file \\*c\\*](i.png)', 'my_file *c*'],
    ['![a\\b](i.png)', 'a\\b'],
  ])('drops the backslash escapes in the alt of %s', async (md, alt) => {
    expect(((await parseMarkdown(md)).nodes[0] as any)[2][1].alt).toBe(alt)
  })

  it('does not let alt text or a title break out of the image', async () => {
    const rendered = await renderMarkdown(
      doc(['img', { src: '/a.png', alt: 'a](https://evil.com/x) [', title: 'say "hi" \\ <iframe>' }])
    )
    const img = ((await parseMarkdown(rendered)).nodes[0] as any)[2]
    expect(img[1].src).toBe('/a.png')
    expect(img[1].title).toBe('say "hi" \\ <iframe>')
    expect((await parseMarkdown(rendered)).nodes[0]).toHaveLength(3)
  })

  it('keeps a link title with both quote kinds exactly as it was', async () => {
    const title = `it's "quoted" \\ <b>`
    const rendered = await renderMarkdown(doc(['a', { href: '/a', title }, 'link']))
    const link = ((await parseMarkdown(rendered)).nodes[0] as any)[2]
    expect(link).toEqual(['a', { href: '/a', title }, 'link'])
    for (const md of [
      `[link](/a "it's \\"q\\"")`,
      `[link](/a 'say "hi"')`,
      '<https://a.com>',
      '[link](/a){title=""}',
      '[link](/a "[1,2]")',
      '[link](/a "42")',
    ]) {
      const { t1, t2 } = await roundTrip(md)
      expect(t2.nodes).toEqual(t1.nodes)
    }
  })

  it('writes a missing or empty destination as <>, so a title is not read as the URL', async () => {
    for (const attrs of [{ title: '<iframe src=javascript:alert(1)>' }, { src: '', title: 'javascript:alert(1)' }]) {
      const rendered = await renderMarkdown(doc(['img', { alt: 'x', ...attrs }]))
      expect(rendered).toMatch(/\]\(<> "/)
      const img = ((await parseMarkdown(rendered)).nodes[0] as any)[2]
      expect(img[0]).toBe('img')
      expect(img[1].src).toBeUndefined()
      expect(img[1].title).toBe(attrs.title)
    }
    expect(await renderMarkdown(doc(['a', {}, 'x']))).toBe('[x](<>)')
  })

  it('only writes an autolink when the URL can be one', async () => {
    expect(await renderMarkdown(doc(['a', { href: 'https://a.com/x' }, 'https://a.com/x']))).toBe('<https://a.com/x>')
    const href = 'https://a.com/>x'
    const rendered = await renderMarkdown(doc(['a', { href }, href]))
    expect(rendered).not.toMatch(/^</)
    // `>` is percent-encoded by the parser, as for any link destination
    expect(decodeURI(((await parseMarkdown(rendered)).nodes[0] as any)[2][1].href)).toBe(href)
  })
})

describe('table cell text escaping', () => {
  const hasImg = (nodes: unknown[]): boolean =>
    nodes.some((node) => Array.isArray(node) && (node[0] === 'img' || hasImg(node.slice(2))))

  it.each([
    ['escaped raw html', '| h |\n| - |\n| \\<img src=x onerror=alert(1)> |\n'],
    ['escaped html after an element', '| h |\n| - |\n| a **b** \\<img src=x onerror=alert(1)> |\n'],
    ['escaped html in a header', '| \\<img src=x onerror=alert(1)> |\n| - |\n'],
  ])('keeps %s as text', async (_, md) => {
    for (const format of ['markdown/comark', 'markdown'] as const) {
      const t1 = await parseMarkdown(md)
      const rendered = await renderMarkdown(t1, { format })
      const t2 = await parseMarkdown(rendered)
      expect(hasImg(t2.nodes), rendered).toBe(false)
      expect(t2.nodes).toEqual(t1.nodes)
    }
  })

  it('keeps escaped inline syntax and pipes as text', async () => {
    const { t1, t2, rendered } = await roundTrip('| h |\n| - |\n| \\*a\\* \\| \\`b\\` a\\\\\\|b |\n')
    expect(rendered).toContain('\\*a\\*')
    expect(t2.nodes).toEqual(t1.nodes)
  })
})

describe('thematic break', () => {
  it('keeps the content of a document that starts with a thematic break', async () => {
    const { t1, t2, rendered } = await roundTrip('***\n\n## Intro\n\nSome text.\n\n***\n\nMore.\n')
    expect(rendered.startsWith('***\n')).toBe(true)
    expect(t2.frontmatter).toEqual({})
    expect(t2.nodes).toEqual(t1.nodes)
  })

  it('keeps writing `---` for a thematic break that is not first', async () => {
    const rendered = await renderMarkdown((await parseMarkdown('a\n\n***\n\nb\n')) as MarkdownDocument)
    expect(rendered).toBe('a\n\n---\n\nb')
  })

  it('keeps writing `---` first when the document has frontmatter', async () => {
    const { t1, t2, rendered } = await roundTrip('---\ntitle: x\n---\n\n***\n\nb\n')
    expect(rendered).toBe('---\ntitle: x\n---\n\n---\n\nb')
    expect(t2.frontmatter).toEqual({ title: 'x' })
    expect(t2.nodes).toEqual(t1.nodes)
  })

  it('keeps `---` in a list item that takes the `*` bullet next to another list', async () => {
    const { t1, t2, rendered } = await roundTrip('- a\n\n* - - -\n')
    expect(rendered).toBe('- a\n\n* ---')
    expect(t2.nodes).toEqual(t1.nodes)
  })

  it.each([
    ['bullet', '- Foo\n- * * *\n'],
    ['bullet written as `-` from a `*` source', '* Foo\n* - - -\n'],
    ['only item', '- ***\n- b\n'],
    ['nested in a blockquote', '> - ***\n'],
    ['ordered item', '1. Foo\n2. ***\n'],
  ])('keeps a thematic break in a list item (%s)', async (_, md) => {
    const { t1, t2, rendered } = await roundTrip(md)
    expect(t2.nodes, rendered).toEqual(t1.nodes)
  })
})
