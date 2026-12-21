import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index'
import { renderMarkdown } from '../src/render'
import type { MarkdownDocument } from '../src'

const paragraph = (...children: unknown[]): MarkdownDocument =>
  ({ frontmatter: {}, meta: {}, nodes: [['p', {}, ...children]] }) as MarkdownDocument

// A text node round-trips when re-parsing the rendered markdown yields the same
// literal text, instead of reinterpreting a character as markdown syntax.
async function roundTrip(text: string) {
  const md = await renderMarkdown(paragraph(text))
  const node = ((await parseMarkdown(md)) as any).nodes[0]
  return { md, node }
}

describe('text node escaping', () => {
  describe('escapes syntax that would otherwise be reparsed', () => {
    const cases: Record<string, string> = {
      'code span': 'use `ls` here',
      emphasis: 'a *b* and _c_ d',
      strikethrough: 'a ~~b~~ c',
      'raw html': 'render a <div> tag',
      entity: 'the &amp; entity',
      backslash: 'two \\\\ backslashes',
      'link brackets': '[foo](bar)',
      'leading heading': '# not a heading',
      'leading blockquote': '> not a quote',
      'leading bullet': '- not a list',
      'leading ordered list': '1. not a list',
      'leading thematic break': '--- not a rule',
    }

    for (const [name, text] of Object.entries(cases)) {
      it(name, async () => {
        const { node } = await roundTrip(text)
        expect(node).toEqual(['p', {}, text])
      })
    }
  })

  describe('leaves prose untouched when a character is not significant', () => {
    // Emphasis `_`, raw html `<` and entity `&` only start a construct in
    // certain positions, and block markers only at the start of a line.
    const clean = [
      'snake_case stays',
      'a_b_c',
      'a < b compare',
      'x < y > z',
      'AT&T rocks',
      'r&d team',
      '#hashtag not a heading',
      '-dash not a bullet',
      '1.2 version',
      'C# and F#',
      'a heading # mid line',
      'v-bind:prop, foo/:bar, foo=:bar, foo::bar',
      '例:bar, ٤:bar, 😀:bar',
      'See (:8100).',
      'x）:bar, x\u0085:bar',
    ]

    for (const text of clean) {
      it(text, async () => {
        const { md, node } = await roundTrip(text)
        expect(md).toBe(text)
        expect(node).toEqual(['p', {}, text])
      })
    }
  })

  it('escapes leading block markers only after a real line break', async () => {
    // `# heading` sits mid-line, so it stays literal; `- bullet` starts a line.
    const text = 'inline # heading\n- bullet'
    const { node } = await roundTrip(text)
    expect(node).toEqual(['p', {}, text])
  })

  it('escapes colons only when they can start inline components', async () => {
    const text = 'See :badge and :$icon. Port :8100. Label : value :'
    const { md, node } = await roundTrip(text)
    expect(md).toBe('See \\:badge and \\:$icon. Port :8100. Label : value :')
    expect(node).toEqual(['p', {}, text])
  })

  it('does not escape markdown inside a raw HTML block', async () => {
    // Raw HTML block content is copied verbatim on parse, so `**World**` must
    // not gain backslashes.
    const document = await parseMarkdown('<Hello>\nHello **World**\n</Hello>')
    const md = await renderMarkdown(document)
    expect(md).toContain('Hello **World**')
    expect(md).not.toContain('\\*')
  })

  it.each(['word]:name', 'See (:hover).', 'See “:badge[New]{color="blue"}”.', 'See\u00A0:badge.'])(
    'escapes a literal component-like colon in %j',
    async (text) => {
      const { md, node } = await roundTrip(text)
      expect(md).toContain('\\:')
      expect(node).toEqual(['p', {}, text])
    }
  )

  it.each(['\\:', '&#58;'])('preserves a literal colon written as %s right after an element', async (colon) => {
    const document = await parseMarkdown(`See **bold**${colon}hover.`)
    expect(document.nodes).toEqual([['p', {}, 'See ', ['strong', {}, 'bold'], ':hover.']])
    const md = await renderMarkdown(document)
    expect(md).toBe('See **bold**\\:hover.')
    expect((await parseMarkdown(md)).nodes).toEqual(document.nodes)
  })
})

describe('tag openers split across nodes', () => {
  // The `>` of `<img ...>` can sit in a later sibling, past an element node.
  // Written back unescaped, a CommonMark reader would join them into one tag.
  it.each([
    ['p', {}, 'x <img src="data:image/svg+xml,', ['svg', { $: { html: 1, block: 0 } }], '"> y'],
    ['p', {}, 'a <img src=x onerror=alert(1) ', ['em', {}, 'z'], ' >'],
    ['p', {}, 'a </div ', ['em', {}, 'z'], '>'],
  ])('escapes the opener in %j', async (...node) => {
    const md = await renderMarkdown({ frontmatter: {}, meta: {}, nodes: [node] } as unknown as MarkdownDocument)
    expect(md).toMatch(/\\<\/?[a-z]/)
    expect((await parseMarkdown(md)).nodes[0]).toEqual(node)
  })

  it.each(['vector<T', 'if a < b', 'x <3', '<a'.repeat(3)])('leaves prose %j alone', async (text) => {
    expect((await renderMarkdown(paragraph(text))).trim()).toBe(text)
  })

  it('keeps a tag-like opener in prose as text through a round-trip', async () => {
    // `<b and c` could open `<b and c>`, so it is escaped, but reads back the same
    const { md, node } = await roundTrip('a <b and c')
    expect(md.trim()).toBe('a \\<b and c')
    expect(node).toEqual(['p', {}, 'a <b and c'])
  })
})

describe('text inside a raw HTML block', () => {
  const block = (tag: string, text: string): MarkdownDocument =>
    ({ frontmatter: {}, meta: {}, nodes: [[tag, { $: { html: 1, block: 1 } }, text]] }) as MarkdownDocument

  // CommonMark renderers parse tags inside an HTML block. The parser keeps
  // some markup as text (an unclosed `<svg>` in `<blockquote>`, the body of
  // `<pre>`), so writing it back verbatim turned text into live markup.
  it.each([
    ['blockquote', "<svg onload=alert('xss')>"],
    ['div', '<img src=x onerror=alert(1)>'],
    ['div', '</div><script>alert(1)</script>'],
    ['div', '<!-- x --><iframe src=x>'],
    ['div', '<?php echo 1 ?>'],
    ['pre', '<img src=x onerror=alert(1)>'],
  ])('<%s> does not write %j back as markup', async (tag, text) => {
    const md = await renderMarkdown(block(tag, text))
    expect(md.slice(`<${tag}>`.length, md.lastIndexOf(`</${tag}>`))).not.toMatch(/<[a-z!/?]/i)
  })

  it.each([
    ['blockquote', "<svg onload=alert('xss')>"],
    ['pre', '<b>bold</b> & a < b'],
    ['div', 'a <b> c'],
  ])('<%s> keeps %j as the same text through a round-trip', async (tag, text) => {
    const document = block(tag, text)
    const md = await renderMarkdown(document)
    const again = await parseMarkdown(md)
    expect(await renderMarkdown(again)).toBe(md)
  })

  it('escapes only the own end tag inside script, style and textarea', async () => {
    expect(await renderMarkdown(block('script', 'if (a < b) x = "</script><img onerror=1>"'))).toBe(
      '<script>\nif (a < b) x = "<\\/script><img onerror=1>"\n</script>'
    )
    expect(await renderMarkdown(block('style', 'a > b {} </STYLE><b>'))).toBe(
      '<style>\na > b {} <\\/STYLE><b>\n</style>'
    )
    expect(await renderMarkdown(block('textarea', '<b></textarea><img onerror=1>'))).toBe(
      '<textarea>\n<b>&lt;/textarea><img onerror=1>\n</textarea>'
    )
  })

  it('keeps markdown syntax, entities and comparisons as written', async () => {
    expect(await renderMarkdown(block('div', 'Hello **World** &amp; a < b, 1<2'))).toBe(
      '<div>\nHello **World** &amp; a < b, 1<2\n</div>'
    )
  })

  it('writes the text verbatim with rawHtmlText: verbatim', async () => {
    expect(await renderMarkdown(block('div', '<b>x</b>'), { rawHtmlText: 'verbatim' })).toBe('<div>\n<b>x</b>\n</div>')
  })
})

describe('tag openers that end a text node before a sibling', () => {
  const PAYLOAD = 'src=x onerror=alert(1)>'
  const hasImg = (nodes: unknown[]): boolean =>
    nodes.some((node) => Array.isArray(node) && (node[0] === 'img' || hasImg(node.slice(2))))
  const reparsesClean = async (document: MarkdownDocument) => {
    for (const format of ['markdown/comark', 'markdown'] as const) {
      const md = await renderMarkdown(document, { format })
      expect(hasImg((await parseMarkdown(md)).nodes), md).toBe(false)
    }
  }
  const doc = (nodes: unknown[]) => ({ frontmatter: {}, meta: {}, nodes }) as MarkdownDocument

  it.each([
    ['adjacent strings', ['p', {}, '<im', `g ${PAYLOAD}`]],
    ['a hard break', ['p', {}, '<img', ['br', {}], PAYLOAD]],
    ['a hard break in strong', ['p', {}, ['strong', {}, 'x <img', ['br', {}], PAYLOAD]]],
    ['a hard break in emphasis', ['p', {}, ['em', {}, 'x <img', ['br', {}], PAYLOAD]]],
    ['a hard break in strikethrough', ['p', {}, ['del', {}, 'x <img', ['br', {}], PAYLOAD]]],
    ['a hard break in a list item', ['ul', {}, ['li', {}, 'x <img', ['br', {}], PAYLOAD]]],
    ['a hard break in a component', ['p', {}, ['badge', {}, 'x <img', ['br', {}], PAYLOAD]]],
    ['a heading permalink wrap', ['h2', {}, ['a', { $: { permalink: 'wrap' } }, 'x <im'], `g ${PAYLOAD}`]],
  ])('escapes the opener before %s', async (_, node) => {
    await reparsesClean(doc([node]))
  })

  it('escapes the opener split by the breaks plugin', async () => {
    const { default: breaks } = await import('../src/plugins/breaks')
    for (const md of [`x \\<img\n${PAYLOAD}`, `**x \\<img\n${PAYLOAD}**`, `- x \\<img\n  ${PAYLOAD}`]) {
      await reparsesClean(await parseMarkdown(md, { plugins: [breaks()] }))
    }
  })

  it('leaves an opener that ends the last text node alone', async () => {
    expect((await renderMarkdown(paragraph('a ', ['strong', {}, 'b'], ' vector<T'))).trim()).toBe('a **b** vector<T')
  })
})

describe('Unicode spaces at text edges', () => {
  // `trim()` strips U+00A0 and the other Unicode spaces, so they are written as
  // character references where a handler would otherwise drop them.
  const cases: Record<string, string> = {
    'leading nbsp': '&nbsp;x',
    'trailing nbsp': 'x&nbsp;',
    'nbsp spacer paragraph': '&nbsp;',
    'spacer between paragraphs': 'p1\n\n&nbsp;\n\np2',
    'list item': '- &nbsp;item',
    heading: '# &nbsp;H',
    strong: '**&nbsp;b**',
    'em space': '&emsp;indent',
    'zero-width no-break space': '**&#xFEFF;x**',
    'line separator': '**&#x2028;x**',
  }

  for (const [name, input] of Object.entries(cases)) {
    it(name, async () => {
      const tree = await parseMarkdown(input)
      const md = await renderMarkdown(tree)
      expect((await parseMarkdown(md)).nodes).toEqual(tree.nodes)
    })
  }

  it('keeps a Unicode space behind an ASCII space at the edge', async () => {
    const md = await renderMarkdown(paragraph(['strong', {}, ' \u00a0b\u00a0 ']))
    expect(md.trim()).toBe('**&nbsp;b&nbsp;**')
  })

  it('uses references only at the edges', async () => {
    expect((await renderMarkdown(paragraph('\u00a0a\u00a0b\u2003'))).trim()).toBe('&nbsp;a\u00a0b&#x2003;')
  })

  it('leaves spaces next to an inline sibling raw', async () => {
    const tree = paragraph('«\u00a0', ['strong', {}, 'bonjour'], '\u00a0»')
    const md = await renderMarkdown(tree)
    expect(md.trim()).toBe('«\u00a0**bonjour**\u00a0»')
    expect((await parseMarkdown(md)).nodes).toEqual(tree.nodes)
  })

  it('encodes a space-only first child before an inline element', async () => {
    const tree = paragraph('\u00a0', ['strong', {}, 'b'])
    const md = await renderMarkdown(tree)
    expect(md.trim()).toBe('&nbsp;**b**')
    expect((await parseMarkdown(md)).nodes).toEqual(tree.nodes)
  })

  for (const space of ['\u00a0', '\ufeff']) {
    it(`keeps an inline component after ${JSON.stringify(space)}`, async () => {
      const tree = paragraph(`See${space}`, ['badge', {}], ' here.')
      const md = await renderMarkdown(tree)
      expect(md.trim()).toBe(`See${space}:badge here.`)
      expect((await parseMarkdown(md)).nodes).toEqual(tree.nodes)
    })
  }

  for (const space of ['\u00a0', '\u00a0\u00a0']) {
    it(`keeps an inline component after a leading ${JSON.stringify(space)}`, async () => {
      const tree = await parseMarkdown(`${space}:badge`)
      expect(tree.nodes).toEqual([['p', {}, space, ['badge', {}]]])
      const md = await renderMarkdown(tree)
      expect((await parseMarkdown(md)).nodes).toEqual(tree.nodes)
    })
  }

  it('keeps an interior space raw before an inline component', async () => {
    const tree = paragraph('\u00a0', ['strong', {}, 'b'], '\u00a0', ['badge', {}])
    const md = await renderMarkdown(tree)
    expect(md.trim()).toBe('&nbsp;**b**\u00a0:badge')
    expect((await parseMarkdown(md)).nodes).toEqual(tree.nodes)
  })

  for (const input of ['- \u00a0:badge', '> \u00a0:badge']) {
    it(`keeps the raw space before an inline component in ${JSON.stringify(input)}`, async () => {
      const tree = await parseMarkdown(input)
      const md = await renderMarkdown(tree)
      expect(md.trim()).toBe(input)
      expect((await parseMarkdown(md)).nodes).toEqual(tree.nodes)
    })
  }

  it('drops a raw space before an inline component inside strong', async () => {
    // `**\u00a0:badge**` is not strong: the opening `**` is followed by whitespace,
    // so it is not left-flanking. Keeping the strong and the component wins.
    expect((await parseMarkdown('**\u00a0:badge**')).nodes).toEqual([['p', {}, '**\u00a0', ['badge', {}], '**']])
    const md = await renderMarkdown(paragraph(['strong', {}, '\u00a0', ['badge', {}]]))
    expect(md.trim()).toBe('**:badge**')
    expect((await parseMarkdown(md)).nodes).toEqual([['p', {}, ['strong', {}, ['badge', {}]]]])
  })
})
