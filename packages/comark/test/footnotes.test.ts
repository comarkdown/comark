import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index'
import footnotes, { Footnote } from '../src/plugins/footnotes'
import security from '../src/plugins/security'
import { renderMarkdown } from '../src/render'

describe('footnotes plugin', () => {
  it('should parse a simple footnote reference and definition', async () => {
    const md = `Hello world[^1]

[^1]: This is a footnote`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })

    expect(tree.nodes.length).toBeGreaterThanOrEqual(2)

    const firstNode = tree.nodes[0]
    expect(Array.isArray(firstNode)).toBe(true)

    const section = tree.nodes.find(
      (n) => Array.isArray(n) && n[0] === 'section' && (n[1] as any)?.class === 'footnotes'
    )
    expect(section).toBeTruthy()
  })

  it('should create sup > a elements for references', async () => {
    const md = `Text[^note]

[^note]: A note`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })

    function findNode(nodes: any[], tag: string): any {
      for (const node of nodes) {
        if (Array.isArray(node) && node[0] === tag) return node
        if (Array.isArray(node)) {
          const found = findNode(node.slice(2), tag)
          if (found) return found
        }
      }
      return null
    }

    const sup = findNode(tree.nodes, 'sup')
    expect(sup).toBeTruthy()
    expect((sup[1] as any).class).toBe('footnote-ref')

    const a = sup[2]
    expect(Array.isArray(a)).toBe(true)
    expect(a[0]).toBe('a')
    expect((a[1] as any).href).toBe('#fn-note')
    expect((a[1] as any).id).toBe('fnref-note')
    expect(a[2]).toBe('[1]')
  })

  it('should handle multiple footnotes', async () => {
    const md = `First[^1] and second[^2]

[^1]: First note
[^2]: Second note`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section') as any[]
    expect(section).toBeTruthy()

    const ol = section.find((n: any, i: number) => i >= 2 && Array.isArray(n) && n[0] === 'ol')
    expect(ol).toBeTruthy()

    const lis = ol.slice(2).filter((n: any) => Array.isArray(n) && n[0] === 'li')
    expect(lis.length).toBe(2)

    expect((lis[0][1] as any).id).toBe('fn-1')
    expect((lis[1][1] as any).id).toBe('fn-2')
  })

  it('should create back-reference links', async () => {
    const md = `Text[^1]

[^1]: Note content`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section') as any[]

    const ol = section.find((n: any, i: number) => i >= 2 && Array.isArray(n) && n[0] === 'ol')
    const li = ol[2]

    const backref = li
      .slice(2)
      .find((n: any) => Array.isArray(n) && n[0] === 'a' && (n[1] as any)?.class === 'footnote-backref')
    expect(backref).toBeTruthy()
    expect((backref[1] as any).href).toBe('#fnref-1')
    expect(backref[2]).toBe('↩')
  })

  it('should use custom backRef symbol', async () => {
    const md = `Text[^1]

[^1]: Note`

    const tree = await parseMarkdown(md, { plugins: [footnotes({ backRef: '⬆' })] })

    function findNode(nodes: any[], predicate: (n: any) => boolean): any {
      for (const node of nodes) {
        if (predicate(node)) return node
        if (Array.isArray(node)) {
          const found = findNode(node.slice(2), predicate)
          if (found) return found
        }
      }
      return null
    }

    const backref = findNode(
      tree.nodes,
      (n: any) => Array.isArray(n) && n[0] === 'a' && (n[1] as any)?.class === 'footnote-backref'
    )
    expect(backref[2]).toBe('⬆')
  })

  it('should add hr before footnotes by default', async () => {
    const md = `Text[^1]

[^1]: Note`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section') as any[]

    const hrNode = section.find((n: any, i: number) => i >= 2 && Array.isArray(n) && n[0] === 'hr')
    expect(hrNode).toBeTruthy()
  })

  it('should skip hr when hr: false', async () => {
    const md = `Text[^1]

[^1]: Note`

    const tree = await parseMarkdown(md, { plugins: [footnotes({ hr: false })] })

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section') as any[]

    const hrNode = section.find((n: any, i: number) => i >= 2 && Array.isArray(n) && n[0] === 'hr')
    expect(hrNode).toBeFalsy()
  })

  it('should not create footnotes section when no references exist', async () => {
    const md = `Hello world with no footnotes`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section')
    expect(section).toBeFalsy()
  })

  it('should handle footnotes inside inline elements', async () => {
    const md = `**Bold text[^1]** and more

[^1]: Note`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section')
    expect(section).toBeTruthy()
  })

  it('should ignore references with no matching definition', async () => {
    const md = `Text[^undefined]`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section')
    expect(section).toBeFalsy()
  })

  it('should use custom label for footnotes section', async () => {
    const md = `Text[^1]

[^1]: Note`

    const tree = await parseMarkdown(md, { plugins: [footnotes({ label: 'References' })] })

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section') as any[]

    const h2 = section.find((n: any, i: number) => i >= 2 && Array.isArray(n) && n[0] === 'h2')
    expect(h2).toBeTruthy()
    expect(h2[2]).toBe('References')
  })

  it('should number footnotes in order of first reference', async () => {
    const md = `Second ref[^b], first ref[^a]

[^a]: Alpha note
[^b]: Beta note`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })

    function findNode(nodes: any[], predicate: (n: any) => boolean): any {
      for (const node of nodes) {
        if (predicate(node)) return node
        if (Array.isArray(node)) {
          const found = findNode(node.slice(2), predicate)
          if (found) return found
        }
      }
      return null
    }

    // First reference encountered is [^b] -> [1]
    const firstRef = findNode(
      tree.nodes,
      (n: any) => Array.isArray(n) && n[0] === 'a' && (n[1] as any)?.id === 'fnref-b'
    )
    expect(firstRef).toBeTruthy()
    expect(firstRef[2]).toBe('[1]')

    // Second reference encountered is [^a] -> [2]
    const secondRef = findNode(
      tree.nodes,
      (n: any) => Array.isArray(n) && n[0] === 'a' && (n[1] as any)?.id === 'fnref-a'
    )
    expect(secondRef).toBeTruthy()
    expect(secondRef[2]).toBe('[2]')
  })

  it('should keep definition-like lines inside fenced code', async () => {
    const md = `Text[^1]

\`\`\`\`md
[^1]: Backtick example
\`\`\`
[^1]: After a shorter fence
\`\`\`\`

~~~
[^2]: Tilde example
~~~

[^1]: Real note`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })
    const codes = tree.nodes.filter((n) => Array.isArray(n) && n[0] === 'pre').map((n: any) => n[2][2])
    expect(codes).toEqual(['[^1]: Backtick example\n```\n[^1]: After a shorter fence', '[^2]: Tilde example'])

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section') as any[]
    const ol = section.find((n: any, i: number) => i >= 2 && Array.isArray(n) && n[0] === 'ol')
    expect(ol.slice(2)).toEqual([
      ['li', { id: 'fn-1' }, 'Real note', ' ', ['a', { href: '#fnref-1', class: 'footnote-backref' }, '↩']],
    ])
  })

  it.each([
    ['CRLF line endings', 'Text[^1]\r\n\r\n[^1]: Real note\r\n'],
    ['a closer followed by NBSP', 'Text[^1]\n\n~~~\n~~~\u00a0\n[^1]: Example\n~~~\n\n[^1]: Real note'],
    ['backticks in a fence info string', 'Text[^1]\n\n```inline```\n\n[^1]: Real note'],
    ['lone CR line endings', 'Text[^1]\r\r[^1]: Real note\r'],
    ['a fence closed inside a list item', 'Text[^1]\n- ~~~\n  code\n  ~~~\n[^1]: Real note'],
    ['a fence marker inside raw HTML', 'Text[^1]\n\n<pre>\n~~~\n</pre>\n\n[^1]: Real note'],
    ['a blockquote right before it', 'Text[^1]\n> quote\n[^1]: Real note'],
  ])('should find the definition with %s', async (_name, md) => {
    const tree = await parseMarkdown(md, { plugins: [footnotes()] })
    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section') as any[]
    expect(section?.at(-1)?.[2]?.[2]).toBe('Real note')
  })

  it('should find a definition followed by a table delimiter row', async () => {
    const tree = await parseMarkdown('Text[^1]\n\n[^1]: Left | right\n--- | ---', { plugins: [footnotes()] })
    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section') as any[]
    expect(section?.at(-1)?.[2]?.[2]).toBe('Left | right')
  })

  it('should parse inline Markdown in a definition', async () => {
    const md = 'Text[^1]\n\n[^1]: See **the** [docs](https://example.com)[^2]\n[^2]: Other'

    const tree = await parseMarkdown(md, { plugins: [footnotes({ hr: false, label: '' })] })

    expect(tree.nodes.at(-1)).toEqual([
      'section',
      { class: 'footnotes' },
      [
        'ol',
        { class: 'footnotes-list' },
        [
          'li',
          { id: 'fn-1' },
          'See ',
          ['strong', {}, 'the'],
          ' ',
          ['a', { href: 'https://example.com' }, 'docs'],
          ['sup', { class: 'footnote-ref' }, ['a', { href: '#fn-2', id: 'fnref-2' }, '[2]']],
          ' ',
          ['a', { href: '#fnref-1', class: 'footnote-backref' }, '↩'],
        ],
        ['li', { id: 'fn-2' }, 'Other', ' ', ['a', { href: '#fnref-2', class: 'footnote-backref' }, '↩']],
      ],
    ])
  })

  it('should apply trailing attributes to the footnote', async () => {
    const tree = await parseMarkdown('Text[^1]\n\n[^1]: Note {.wide #own}', {
      plugins: [footnotes({ hr: false, label: '' })],
    })

    const list = tree.nodes.at(-1)?.[2] as unknown[]
    expect(list[2]).toEqual([
      'li',
      { class: 'wide', id: 'fn-1' },
      'Note',
      ' ',
      ['a', { href: '#fnref-1', class: 'footnote-backref' }, '↩'],
    ])
  })

  it.each([
    ['indented', 'Text[^1]\n\n  [^1]: Not a note'],
    ['in a blockquote', 'Text[^1]\n\n> [^1]: Not a note'],
    ['in a list item', 'Text[^1]\n\n- [^1]: Not a note'],
  ])('should keep a definition %s as text', async (_name, md) => {
    const tree = await parseMarkdown(md, { plugins: [footnotes()] })
    expect(tree.nodes.some((n) => Array.isArray(n) && n[0] === 'section')).toBe(false)
    expect(JSON.stringify(tree.nodes)).toContain(': Not a note')
  })
})

describe('footnotes stringify', () => {
  it.each([
    'A <span class="footnote-ref">ordinary text</span> B',
    'A [ordinary text]{.footnote-ref} B',
    '::section{.footnotes}\nhi\n::',
    '::section{.footnotes}\n1. item\n::',
  ])('should leave non-footnote nodes with footnote classes unchanged: %s', async (md) => {
    const doc = await parseMarkdown(md)
    expect(await renderMarkdown(doc, { components: { footnotes: Footnote } })).toBe(await renderMarkdown(doc))
  })

  it('should render footnotes back to markdown syntax', async () => {
    const md = `Hello world[^1]

[^1]: This is a footnote`

    const document = await parseMarkdown(md, { plugins: [footnotes()] })
    const result = await renderMarkdown(document, {
      components: { footnotes: Footnote },
    })

    expect(result).toContain('[^1]')
    expect(result).toContain('[^1]: This is a footnote')
  })

  it('should keep inline Markdown in a definition', async () => {
    const md = 'Text[^1]\n\n[^1]: See **the** [docs](https://example.com)'

    const document = await parseMarkdown(md, { plugins: [footnotes()] })
    const result = await renderMarkdown(document, { components: { footnotes: Footnote } })

    expect(result).toContain('[^1]: See **the** [docs](https://example.com)')
  })

  it('should keep trailing attributes of a definition', async () => {
    const md = 'Text[^1]\n\n[^1]: See **the** docs {.note}'

    const document = await parseMarkdown(md, { plugins: [footnotes()] })
    const result = await renderMarkdown(document, { components: { footnotes: Footnote } })

    expect(result).toContain('[^1]: See **the** docs {.note}')
  })

  it('should keep a line break on the line of its definition', async () => {
    const md = 'Text[^1]\n\n[^1]: **a**:br{}**b**'

    const document = await parseMarkdown(md, { plugins: [footnotes()] })
    const result = await renderMarkdown(document, { components: { footnotes: Footnote } })

    expect(result).toContain('[^1]: **a**<br>**b**')
  })

  it.each([
    ['a decoded line feed', 'a&#10;b'],
    ['a decoded line separator', 'a&#x2028;b'],
    ['a component with an object attribute', `:widget{data='{"x":"it\\u0027s"}'}`],
    ['an object attribute with a line separator', `:widget{data='{"x":"a\\u2028b"}'}`],
  ])('should keep %s on the line of its definition', async (_, content) => {
    const options = { plugins: [footnotes()] }

    const document = await parseMarkdown(`Text[^1]\n\n[^1]: ${content}`, options)
    const result = await renderMarkdown(document, { components: { footnotes: Footnote } })

    expect((await parseMarkdown(result, options)).nodes).toEqual(document.nodes)
  })

  it('should keep a definition whose back-reference was removed', async () => {
    const document = await parseMarkdown('Text[^1]\n\n[^1]: Keep this', {
      plugins: [footnotes(), security({ blockedTags: ['a'] })],
    })
    const result = await renderMarkdown(document, { components: { footnotes: Footnote } })

    expect(result).toContain('[^1]: Keep this')
  })

  it('should render multiple footnotes back to markdown', async () => {
    const md = `First[^1] and second[^2]

[^1]: First note
[^2]: Second note`

    const document = await parseMarkdown(md, { plugins: [footnotes()] })
    const result = await renderMarkdown(document, {
      components: { footnotes: Footnote },
    })

    expect(result).toContain('[^1]')
    expect(result).toContain('[^2]')
    expect(result).toContain('[^1]: First note')
    expect(result).toContain('[^2]: Second note')
  })

  it('should render named footnote keys', async () => {
    const md = `Text[^note]

[^note]: A note`

    const document = await parseMarkdown(md, { plugins: [footnotes()] })
    const result = await renderMarkdown(document, {
      components: { footnotes: Footnote },
    })

    expect(result).toContain('[^note]')
    expect(result).toContain('[^note]: A note')
  })

  it('should parse adjacent footnote references (#567)', async () => {
    const md = `x[^1][^2]

[^1]: First note
[^2]: Second note`

    const tree = await parseMarkdown(md, { plugins: [footnotes()] })
    const paragraph = tree.nodes[0] as any[]
    expect(paragraph[0]).toBe('p')
    expect(paragraph[2]).toBe('x')
    expect(paragraph[3][0]).toBe('sup')
    expect(paragraph[4][0]).toBe('sup')

    const section = tree.nodes.find((n) => Array.isArray(n) && n[0] === 'section') as any[]
    const ol = section.find((n: any, i: number) => i >= 2 && Array.isArray(n) && n[0] === 'ol')
    const lis = ol.slice(2).filter((n: any) => Array.isArray(n) && n[0] === 'li')
    expect(lis.length).toBe(2)
  })
})
