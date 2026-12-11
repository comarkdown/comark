/**
 * Serializer hard floor (#2).
 *
 * A node whose tag is not a valid element name must never be emitted as markup.
 * The security plugin and json-render drop such nodes before rendering, but the
 * serializer is the last line of defense against any other source of an invalid
 * tag string.
 */
import { describe, expect, it } from 'vitest'
import type { MarkdownDocument } from '../src/types.ts'
import { render, renderMarkdown } from 'comark/render'
import { renderHtmlFromDocument } from '../src/render/html.ts'

function makeDoc(nodes: MarkdownDocument['nodes']): MarkdownDocument {
  return { nodes, frontmatter: {}, meta: {} }
}

describe('serializer tag-name hard floor', () => {
  it('never emits an invalid tag name as HTML markup', async () => {
    const doc = makeDoc([['img src=x onerror=alert(1)', {}] as any, 'x'])
    const html = await renderHtmlFromDocument(doc)
    expect(html).not.toMatch(/<img\b/i)
    expect(html).not.toMatch(/onerror=alert/)
  })

  it('renders only the children of an invalid tag', async () => {
    const doc = makeDoc([['script>alert(1)</script', {}, 'safe text'] as any])
    const html = await renderHtmlFromDocument(doc)
    expect(html).not.toContain('<script')
    expect(html).toContain('safe text')
  })

  it('still renders a valid custom-element tag name', async () => {
    const doc = makeDoc([['my-button', {}, 'go']])
    const html = await renderHtmlFromDocument(doc)
    expect(html).toContain('<my-button>')
    expect(html).toContain('</my-button>')
    expect(html).toContain('go')
  })

  it('escapes a block marker in the children of an invalid tag (markdown/comark)', async () => {
    const doc = makeDoc([['bad tag', {}, '# title'] as any])
    const markdown = await renderMarkdown(doc)
    expect(markdown).not.toMatch(/^# /m)
    expect(markdown).toContain('\\# title')
  })

  it('escapes a block marker in the children of an invalid tag (markdown)', async () => {
    const doc = makeDoc([['bad tag', {}, '# title'] as any])
    const markdown = await render(doc, { format: 'markdown' })
    expect(markdown).not.toMatch(/^# /m)
    expect(markdown).toContain('\\# title')
  })

  it('escapes a block marker after whitespace-only children (markdown/comark)', async () => {
    const doc = makeDoc([['bad tag', {}, '  ', '# title'] as any])
    const markdown = await renderMarkdown(doc)
    expect(markdown).not.toMatch(/^# /m)
    expect(markdown).toContain('\\# title')
  })

  it('escapes a block marker after whitespace-only children (markdown)', async () => {
    const doc = makeDoc([['bad tag', {}, '  ', '# title'] as any])
    const markdown = await render(doc, { format: 'markdown' })
    expect(markdown).not.toMatch(/^# /m)
    expect(markdown).toContain('\\# title')
  })

  it('escapes a list marker split across adjacent children (markdown/comark)', async () => {
    const doc = makeDoc([['bad tag', {}, '1', '. title'] as any])
    const markdown = await renderMarkdown(doc)
    expect(markdown).not.toMatch(/^\d+\. /m)
    expect(markdown).toContain('1\\. title')
  })

  it('escapes a list marker split across adjacent children (markdown)', async () => {
    const doc = makeDoc([['bad tag', {}, '1', '. title'] as any])
    const markdown = await render(doc, { format: 'markdown' })
    expect(markdown).not.toMatch(/^\d+\. /m)
    expect(markdown).toContain('1\\. title')
  })

  it('escapes markup split across a nested invalid wrapper (markdown/comark)', async () => {
    const doc = makeDoc([['bad tag', {}, '<', ['bad tag', {}, 'img src=x onerror=alert(1)>']] as any])
    const markdown = await renderMarkdown(doc)
    expect(markdown).not.toMatch(/(^|[^\\])<img\b/i)
    expect(markdown).toContain('\\<img src=x onerror=alert(1)>')
  })

  it('escapes markup split across a nested invalid wrapper (markdown)', async () => {
    const doc = makeDoc([['bad tag', {}, '<', ['bad tag', {}, 'img src=x onerror=alert(1)>']] as any])
    const markdown = await render(doc, { format: 'markdown' })
    expect(markdown).not.toMatch(/(^|[^\\])<img\b/i)
    expect(markdown).toContain('\\<img src=x onerror=alert(1)>')
  })

  it('escapes markup split across deeply nested invalid wrappers (markdown/comark)', async () => {
    const doc = makeDoc([['bad tag', {}, '<', ['bad tag', {}, ['bad tag', {}, 'img src=x onerror=alert(1)>']]] as any])
    const markdown = await renderMarkdown(doc)
    expect(markdown).not.toMatch(/(^|[^\\])<img\b/i)
    expect(markdown).toContain('\\<img src=x onerror=alert(1)>')
  })

  it.each(['markdown/comark', 'markdown'] as const)(
    'escapes markup split past any wrapper depth (%s)',
    async (format) => {
      let inner: any = 'g src=x onerror=alert(1)>'
      for (let i = 0; i < 60; i++) inner = ['bad tag', {}, inner]
      const markdown = await render(makeDoc([['bad tag', {}, '<im', inner] as any]), { format })
      expect(markdown).not.toMatch(/(^|[^\\])<img\b/i)
      expect(markdown).toContain('\\<img src=x onerror=alert(1)>')
    }
  )

  it.each([
    ['a wrapper ending in a tag opener', ['bad tag', {}, ['bad tag', {}, '<im'], 'g src=x onerror=alert(1)>']],
    ['an invalid child of a paragraph', ['p', {}, ['bad tag', {}, '<im'], 'g src=x onerror=alert(1)>']],
    ['a hard break between fragments', ['bad tag', {}, '<img', ['br', {}], 'src=x onerror=alert(1)>']],
  ])('escapes a tag opener before %s', async (_, node) => {
    for (const format of ['markdown/comark', 'markdown'] as const) {
      const markdown = await render(makeDoc([node as any]), { format })
      expect(markdown).not.toMatch(/(^|[^\\])<img\b/i)
    }
  })

  it('applies transforms to a nested invalid wrapper', async () => {
    const doc = makeDoc([['bad tag', {}, 'a ', ['bad inner', {}, 'b']] as any])
    const transformNode = ({ tag }: { tag: string }) => (tag === 'bad inner' ? { tag: 'strong' } : undefined)
    expect(await renderMarkdown(doc, { transformNode })).toBe('a **b**')
  })

  it('keeps the props scope of a nested invalid wrapper', async () => {
    const doc = makeDoc([
      ['bad tag', { x: 'outer' }, ['bad inner', { x: 'inner' }, ['span', { ':title': 'props.x' }, 't']]] as any,
    ])
    expect(await renderHtmlFromDocument(doc)).toBe('<span title="inner">t</span>')
  })

  it('escaping survives renderHtml for a nested invalid wrapper', async () => {
    const doc = makeDoc([['bad tag', {}, '<', ['bad tag', {}, 'img src=x onerror=alert(1)>']] as any])
    const html = await renderHtmlFromDocument(doc)
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
  })

  it('escapes a heading marker behind leading indentation (markdown/comark)', async () => {
    const doc = makeDoc([['bad tag', {}, '  # title'] as any])
    const markdown = await renderMarkdown(doc)
    expect(markdown).not.toMatch(/^# /m)
    expect(markdown).toContain('\\# title')
  })

  it('escapes a heading marker behind leading indentation (markdown)', async () => {
    const doc = makeDoc([['bad tag', {}, '  # title'] as any])
    const markdown = await render(doc, { format: 'markdown' })
    expect(markdown).not.toMatch(/^# /m)
    expect(markdown).toContain('\\# title')
  })
})
