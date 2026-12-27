import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index'
import { render } from '../src/render'
import footnotes from '../src/plugins/footnotes'
import html from '../src/plugins/html'
import type { Node } from '../src/types'
import { escapeHtml } from '../src/utils'

const renderHtml = async (md: string, options?: Parameters<typeof parseMarkdown>[1]) =>
  render(await parseMarkdown(md, options), { format: 'text/html', blockSeparator: '\n' })

const renderNodes = async (nodes: Node[]) =>
  render({ nodes, frontmatter: {}, meta: {} }, { format: 'text/html', blockSeparator: '\n' })

describe('HTML attribute escaping', () => {
  it('keeps authored language on a raw pre and remaps fence language', async () => {
    const raw = await renderHtml('<pre language="ruby">\nputs 1\n</pre>')
    expect(raw).toContain('<pre language="ruby">')
    expect(raw).not.toContain('data-language')

    const fence = await renderHtml('```ruby\nputs 1\n```')
    expect(fence).toContain('<pre data-language="ruby">')
    expect(fence).not.toContain(' language="ruby"')
  })

  it('escapes double quotes in raw-HTML attribute values', async () => {
    const html = await renderHtml(`<span title='a" onmouseover=alert(1)'>hi</span>`)
    expect(html).toContain('title="a&quot; onmouseover=alert(1)"')
    expect(html).not.toContain('title="a" onmouseover=alert(1)"')
  })

  it('decodes &quot; inside quoted HTML attribute values', async () => {
    const tree = await parseMarkdown('<span title="A &quot;quote&quot;">hi</span>')
    const p = tree.nodes[0] as [string, Record<string, unknown>, ...Node[]]
    const span = (Array.isArray(p[2]) ? p[2] : p) as [string, Record<string, unknown>, ...Node[]]
    expect(span[0]).toBe('span')
    expect(span[1].title).toBe('A "quote"')

    const html = await renderHtml('<span title="A &quot;quote&quot;">hi</span>')
    expect(html).toContain('title="A &quot;quote&quot;"')
    expect(html).not.toContain('title="A "quote""')
  })

  it('keeps backslashes literal while decoding HTML attribute entities', async () => {
    const tree = await parseMarkdown('<span title="C:\\*dir\\ &amp; &copy;">hi</span>')
    const p = tree.nodes[0] as [string, Record<string, unknown>, ...Node[]]
    const span = (Array.isArray(p[2]) ? p[2] : p) as [string, Record<string, unknown>, ...Node[]]
    expect(span[1].title).toBe('C:\\*dir\\ & ©')
  })

  it('decodes HTML attribute entities with browser attribute semantics', async () => {
    const attrsOf = async (markdown: string) => {
      const tree = await parseMarkdown(markdown)
      const p = tree.nodes[0] as [string, Record<string, unknown>, ...Node[]]
      return ((Array.isArray(p[2]) ? p[2] : p) as [string, Record<string, unknown>, ...Node[]])[1]
    }

    // Legacy semicolon-less reference is decoded...
    expect((await attrsOf('<span title="A &amp B">hi</span>')).title).toBe('A & B')
    // ...but not when followed by `=` or an alphanumeric, so query strings survive.
    expect((await attrsOf('<a href="?a=1&copy=2">hi</a>')).href).toBe('?a=1&copy=2')
    expect((await attrsOf('<span title="&notit;">hi</span>')).title).toBe('&notit;')
    // Invalid code points become U+FFFD; references are decoded once.
    expect((await attrsOf('<span title="&#0;|&amp;lt;">hi</span>')).title).toBe('\uFFFD|&lt;')
  })

  it('escapes quotes in component attribute props', async () => {
    const html = await renderHtml(`:span[hi]{title='a" onmouseover=alert(1) x="b'}`)
    expect(html).toContain('title="a&quot; onmouseover=alert(1) x=&quot;b"')
    expect(html).not.toContain('onmouseover=alert(1) x="b">')
  })

  it('escapes quotes in unquoted attribute values', async () => {
    const html = await renderHtml(`:span[hi]{id=x"onmouseover="alert(1)}`)
    expect(html).toContain('id="x&quot;onmouseover=&quot;alert(1)"')
  })

  it('escapes quotes in code fence info string meta', async () => {
    const html = await renderHtml('```js " onmouseover="alert(1)\ncode\n```')
    expect(html).not.toContain('" onmouseover="alert(1)">')
    expect(html).toContain('&quot;')
  })

  it('escapes quotes in code fence filename', async () => {
    const html = await renderHtml('```js [a" onmouseover="alert(1)]\ncode\n```')
    expect(html).toContain('filename="a&quot; onmouseover=&quot;alert(1)"')
  })

  it('escapes quotes in image alt text', async () => {
    const html = await renderHtml('![a" onerror="alert(1)](x.png)')
    expect(html).not.toContain('alt="a" onerror="alert(1)"')
  })

  it('escapes ampersands and angle brackets in attribute values', async () => {
    const html = await renderHtml(`<span title="a&b<c>d">hi</span>`)
    expect(html).toContain('title="a&amp;b&lt;c&gt;d"')
  })

  it('escapes bare ampersands in URL attribute values', async () => {
    // Query-string `&` must become `&amp;` in HTML attrs (HTML5).
    // Re-parse still yields bare `&` because attribute entities are decoded on parse.
    const html = await renderHtml(`<img src="https://x.com/?a=1&b=2" alt="x">`)
    expect(html).toContain('src="https://x.com/?a=1&amp;b=2"')
    const tree = await parseMarkdown(html)
    const img = tree.nodes[0] as [string, Record<string, unknown>]
    expect(img[1].src).toBe('https://x.com/?a=1&b=2')
  })

  it('escapes object attribute values as JSON with entities', async () => {
    const html = await renderNodes([['div', { ':data': { x: '"><img src=x onerror=alert(1)>' } }, 'hi']])
    expect(html).not.toContain('<img src=x onerror=alert(1)>')
    expect(html).toContain('&quot;')
  })

  it('drops attribute names with unsafe characters', async () => {
    const html = await renderNodes([['span', { '"onmouseover': 'alert(1)' }, 'hi']])
    expect(html).not.toContain('onmouseover')
  })
})

describe('prototype-safe handler lookup', () => {
  it('does not invoke Object.prototype.constructor as a node handler', async () => {
    const html = await renderNodes([
      ['p', {}, 'before'],
      ['constructor', {}, '<img src=x onerror=alert(1)>'],
    ])
    // The unknown element falls through to the generic html handler, which
    // escapes text children; no raw markup may reach the output.
    expect(html).not.toContain('<img src=x onerror=alert(1)>')
    expect(html).toContain('<p>before</p>')
  })

  it('does not throw on __proto__ node names', async () => {
    const html = await renderNodes([['__proto__', {}, 'x']])
    expect(html).toContain('x')
  })

  it('does not throw on other Object.prototype member names', async () => {
    for (const name of ['valueOf', 'hasOwnProperty', 'toString', 'isPrototypeOf']) {
      const html = await renderNodes([[name, {}, 'x']])
      expect(html).toContain('x')
    }
  })
})

describe('footnote label sanitization', () => {
  it('strips unsafe characters from footnote href/id values', async () => {
    const md = `Hi[^a"onmouseover=alert(1)]\n\n[^a"onmouseover=alert(1)]: note`
    const html = await renderHtml(md, { plugins: [footnotes()] })
    // `"` -> -22-, `=` -> -3d-, `(` -> -28-, `)` -> -29-
    expect(html).toContain('href="#fn-a-22-onmouseover-3d-alert-28-1-29-"')
    expect(html).not.toContain('#fn-a"onmouseover')
  })
})

describe('code fence language', () => {
  it('stops the language at quotes and angle brackets', async () => {
    const doc = await parseMarkdown('```js"><script>\ncode\n```')
    const pre = doc.nodes[0] as [string, Record<string, unknown>, ...Node[]]
    expect(pre[1].language).toBe('js')
  })
})

describe('escapeHtml entity detection', () => {
  it('escapes a bare & even when a later #N; or #xN; follows', () => {
    expect(escapeHtml('Q&A #1;')).toBe('Q&amp;A #1;')
    expect(escapeHtml('A &copy B #x1F;')).toBe('A &amp;copy B #x1F;')
  })

  it('keeps complete named and numeric character references', () => {
    expect(escapeHtml('&amp; &#169; &#x1F;')).toBe('&amp; &#169; &#x1F;')
  })

  it('escapes & in a raw-HTML attribute value that ends with #N;', async () => {
    const html = await renderHtml('<span title="A &amp;copy B #1;">hi</span>')
    expect(html).toContain('title="A &amp;copy B #1;"')
  })
})

describe('HTML text escaping', () => {
  it('escapes an ampersand that starts a character reference', async () => {
    expect(await renderHtml('&amp;amp;')).toContain('<p>&amp;amp;</p>')
    expect(await renderHtml('&amp;lt;script&amp;gt;')).toContain('<p>&amp;lt;script&amp;gt;</p>')
    expect(await renderHtml('&amp;copy; 2026')).toContain('<p>&amp;copy; 2026</p>')
    expect(await renderHtml('`&#60;`')).toContain('<code>&amp;#60;</code>')
  })

  it('escapes a bare ampersand', async () => {
    expect(await renderHtml('AT&T')).toContain('<p>AT&amp;T</p>')
    expect(await renderHtml('a & b')).toContain('<p>a &amp; b</p>')
  })

  it('decodes a character reference of the source once', async () => {
    expect(await renderHtml('&copy; &#169;')).toContain('<p>\u00a9 \u00a9</p>')
  })

  it('keeps the markup of a raw HTML block as it is', async () => {
    const options = { plugins: [html({ markdown: false })] }
    expect(await renderHtml('<div>\n&copy; <b>AT&T</b>\n</div>', options)).toContain('&copy; <b>AT&T</b>')
    expect(await renderHtml('<pre>&lt;a&gt; &amp;amp;</pre>')).toContain('<pre>&lt;a&gt; &amp;amp;</pre>')
  })

  it('decodes a character reference next to a closed HTML element', async () => {
    const options = { plugins: [html({ markdown: false })] }
    expect(await renderHtml('<div>x</div>&copy; &amp;amp;', options)).toContain('</div>\u00a9 &amp;amp;')
    expect(await renderHtml('<!-- a -->\n<div>x<br></div>&copy;', options)).toContain('</div>\u00a9')
  })

  it('keeps a line break that is written as a character reference', async () => {
    const options = { plugins: [html({ markdown: false })] }
    expect(await renderHtml('<div>x</div>A&#10;<span>B</span>', options)).toContain('</div>A\n  <span>B</span>')
  })

  it('decodes only complete character references next to a closed HTML element', async () => {
    const options = { plugins: [html({ markdown: false })] }
    const out = await renderHtml('<div>x</div>&copy 1 &#65 2 &nope; &#x41;', options)
    expect(out).toContain('</div>&amp;copy 1 &amp;#65 2 &amp;nope; A')
  })

  it('does not read decoded text next to a closed HTML element as a comment', async () => {
    const options = { plugins: [html({ markdown: false })] }
    for (const text of ['&lt;!--hello--&gt;visible', '&#60;!--hello']) {
      const out = await renderHtml(`<div>x</div>${text}`, options)
      expect(out).toContain(text.includes('visible') ? '</div>&lt;!--hello--&gt;visible' : '</div>&lt;!--hello')
    }
    expect(await renderHtml('<div>x</div>\n\n<!-- a &amp;\n\nb -->\n\nc', options)).not.toContain('&lt;!--')
  })

  it('does not read a comment delimiter written with character references', async () => {
    const options = { plugins: [html({ markdown: false })] }
    const nodesOf = async (md: string) => (await parseMarkdown(md, options)).nodes
    const visible = async (md: string) => JSON.stringify(await nodesOf(md)).includes('"span"')
    // The comment has no end in the source, so it hides the rest.
    expect(await visible('<!-- &#45;&#45;&gt;<span>z</span>')).toBe(false)
    expect(await visible('<!-- x <div>y</div> &#45;&#45;&gt;<span>z</span>')).toBe(false)
    expect(await visible('<!-- x <div>y</div> --&gt; &copy; --><span>z</span>')).toBe(true)
    expect(await visible('<!-- &copy;<div>y</div> &copy; --><span>z</span>')).toBe(true)
    // The body of a comment stays source.
    expect(await renderHtml('<!-- x <div>y</div> &lt;b&gt;', options)).toContain('&lt;b&gt;')
    // No comment starts in the source.
    expect(await renderHtml('<div>x</div><!-&#45;hello--&gt;visible', options)).toContain('&lt;!--hello--&gt;visible')
    const nested = '<div>\n\n<section>x</section>&lt;!--hello\n\n</div>\n\n<span>z</span>'
    expect(await visible(nested)).toBe(true)
    expect(JSON.stringify(await nodesOf(nested))).toContain('"<!--hello"')
  })

  it('matches closing tags by name when it looks for text outside of an element', async () => {
    const options = { plugins: [html({ markdown: false })] }
    expect(await renderHtml('<div></span>&amp;amp;</div>', options)).toMatch(/<div>\s*&amp;amp;\s*<\/div>/)
    expect(await renderHtml('<div><span>x</div>&copy;', options)).toContain('</div>\u00a9')
  })
})
