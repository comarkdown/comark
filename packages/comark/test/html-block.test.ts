import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index'
import html from '../src/plugins/html'
import { renderMarkdown } from '../src/render'

const sponsorsUrl = 'https://cdn.jsdelivr.net/gh/antfu/static/sponsors.svg'

describe('html({ markdown })', () => {
  it('parses markdown inside incomplete HTML by default', async () => {
    const result = await parseMarkdown('<ai-thinking>\n**bold**')

    expect(result.nodes).toEqual([['ai-thinking', { $: { html: 1, block: 1 } }, ['strong', {}, 'bold']]])
  })

  it('parses markdown inside closed HTML without a blank line by default', async () => {
    const result = await parseMarkdown('<div>\nHello **World**\n</div>')

    expect(result.nodes).toEqual([['div', { $: { html: 1, block: 1 } }, 'Hello ', ['strong', {}, 'World']]])
  })

  it('keeps markdown literal inside incomplete HTML when markdown: false', async () => {
    const result = await parseMarkdown('<ai-thinking>\n**bold**', {
      // Replace the default html plugin so only this config is active.
      plugins: [html({ markdown: false })],
    })

    expect(result.nodes).toEqual([['ai-thinking', { $: { html: 1, block: 1 } }, '**bold**']])
  })

  it('still parses markdown after a blank line when markdown: false', async () => {
    const result = await parseMarkdown('<ai-thinking>\n\n**bold**\n\n', {
      plugins: [html({ markdown: false })],
    })

    expect(result.nodes).toEqual([['ai-thinking', { $: { html: 1, block: 1 } }, ['strong', {}, 'bold']]])
  })

  it('still keeps closed HTML body literal without a blank line when markdown: false', async () => {
    const result = await parseMarkdown('<div>\nHello **World**\n</div>', {
      plugins: [html({ markdown: false })],
    })

    expect(result.nodes).toEqual([['div', { $: { html: 1, block: 1 } }, 'Hello **World**']])
  })

  it('keeps a multi-paragraph comment body verbatim', async () => {
    const source = '<!--\n\n**bold** text\n\n-->\n\nafter'
    const result = await parseMarkdown(source)

    expect(result.nodes).toEqual([
      [null, {}, '\n\n**bold** text\n\n'],
      ['p', {}, 'after'],
    ])
    expect(await renderMarkdown(result)).toBe(source)
  })

  it('lowercases all-uppercase tag names but keeps authored case otherwise', async () => {
    const result = await parseMarkdown('<DIV CLASS="x">\n\nhi <SPAN>a</SPAN>\n\n</DIV>\n\n<Hello>x</Hello>')

    expect(result.nodes).toEqual([
      ['div', { $: { html: 1, block: 1 }, class: 'x' }, 'hi ', ['span', { $: { html: 1, block: 0 } }, 'a']],
      ['Hello', { $: { html: 1, block: 1 } }, 'x'],
    ])
  })

  it('keeps spaces beside and between inline tags when markdown: false', async () => {
    const result = await parseMarkdown('<p>Hello <em>x</em> <a>two</a></p>', {
      plugins: [html({ markdown: false })],
    })

    expect(result.nodes).toEqual([
      [
        'p',
        { $: { html: 1, block: 1 } },
        'Hello ',
        ['em', { $: { html: 1, block: 0 } }, 'x'],
        ' ',
        ['a', { $: { html: 1, block: 0 } }, 'two'],
      ],
    ])
  })

  it('keeps a space before an inline tag inside a multiline HTML block when markdown: false', async () => {
    const result = await parseMarkdown('<div>\nHello <em>x</em>\n</div>', {
      plugins: [html({ markdown: false })],
    })

    expect(result.nodes).toEqual([
      ['div', { $: { html: 1, block: 1 } }, 'Hello ', ['em', { $: { html: 1, block: 0 } }, 'x']],
    ])
  })

  it('parses markdown inside closed HTML after a blank line when markdown: false', async () => {
    const result = await parseMarkdown('<div>\n\nHello **World**\n\n</div>', {
      plugins: [html({ markdown: false })],
    })

    expect(result.nodes).toEqual([['div', { $: { html: 1, block: 1 } }, 'Hello ', ['strong', {}, 'World']]])
  })

  it('nests following markdown under an incomplete bare HTML opener (EOF)', async () => {
    const result = await parseMarkdown('<ai-thinking>\n\n**bold** and more\n\n- list\n- **item**')

    expect(result.nodes).toEqual([
      [
        'ai-thinking',
        { $: { html: 1, block: 1 } },
        ['p', {}, ['strong', {}, 'bold'], ' and more'],
        ['ul', {}, ['li', {}, 'list'], ['li', {}, ['strong', {}, 'item']]],
      ],
    ])
  })
})

describe('block-level raw HTML', () => {
  it('preserves inline children inside a self-contained block-level <p>', async () => {
    const result = await parseMarkdown('<p><img src="/foo.png" alt="x"></p>')

    expect(result.nodes).toEqual([
      ['p', { $: { html: 1, block: 1 } }, ['img', { $: { html: 1, block: 0 }, src: '/foo.png', alt: 'x' }]],
    ])
  })

  it('preserves mixed text and inline children inside a single-line block-level <p>', async () => {
    const result = await parseMarkdown('<p>hello <img src="/foo.png" alt="x"> world</p>')

    expect(result.nodes).toEqual([
      [
        'p',
        { $: { html: 1, block: 1 } },
        'hello ',
        ['img', { $: { html: 1, block: 0 }, src: '/foo.png', alt: 'x' }],
        ' world',
      ],
    ])
  })

  it('does not merge the following markdown paragraph into the preceding block-level <p>', async () => {
    const md = `# Hello

<p><img src="/foo.png" alt="x"></p>

That is some text here.`

    const result = await parseMarkdown(md)

    expect(result.nodes).toEqual([
      ['h1', { id: 'hello' }, 'Hello'],
      ['p', { $: { html: 1, block: 1 } }, ['img', { $: { html: 1, block: 0 }, src: '/foo.png', alt: 'x' }]],
      ['p', {}, 'That is some text here.'],
    ])
  })

  it('preserves text inside a single-line block-level <div>', async () => {
    const result = await parseMarkdown('<div>foo</div>')

    expect(result.nodes).toEqual([['div', { $: { html: 1, block: 1 } }, 'foo']])
  })

  it('parses markdown inside a tight multiline HTML <p> by default', async () => {
    const result = await parseMarkdown(`<p>
  this is **markdown**
</p>`)

    expect(result.nodes).toEqual([['p', { $: { html: 1, block: 1 } }, 'this is ', ['strong', {}, 'markdown']]])
  })

  it('nests blank-line markdown body under a matching HTML open/close pair', async () => {
    const result = await parseMarkdown(`<main>

this is **markdown**

</main>`)

    expect(result.nodes).toEqual([['main', { $: { html: 1, block: 1 } }, 'this is ', ['strong', {}, 'markdown']]])
  })

  it.skip('pairs HTML open/close split across paragraphs (inline opener + blank line)', async () => {
    // CommonMark leaves `<p>` / `</p>` in different paragraphs when a blank line
    // sits between them. html_balance lifts both to html_block so the body nests.
    const result = await parseMarkdown('dsd <p>Real paragraph\n\nwith `code <b>x</b>` inside.</p>')

    expect(result.nodes).toEqual([
      ['p', {}, 'dsd '],
      [
        'p',
        { $: { html: 1, block: 1 } },
        ['p', {}, 'Real paragraph'],
        ['p', {}, 'with ', ['code', {}, 'code <b>x</b>'], ' inside.'],
      ],
    ])
  })

  it.skip('keeps trailing text after a cross-boundary HTML closer outside the element', async () => {
    const result = await parseMarkdown('before <div>\n\n**bold**\n\n</div> after')

    expect(result.nodes).toEqual([
      ['p', {}, 'before '],
      ['div', { $: { html: 1, block: 1 } }, ['strong', {}, 'bold']],
      ['p', {}, 'after'],
    ])
  })

  it('parses markdown among mixed HTML children inside a closed multiline HTML block', async () => {
    const result = await parseMarkdown(`<div>
  before **strong**
  <img src="/x.png" alt="x"/>
  after \`code\`
</div>`)

    // Closed tight body stays one html_block; text leaves expand as inline markdown.
    expect(result.nodes).toEqual([
      [
        'div',
        { $: { html: 1, block: 1 } },
        'before ',
        ['strong', {}, 'strong'],
        ['img', { $: { html: 1, block: 0 }, src: '/x.png', alt: 'x' }],
        'after ',
        ['code', {}, 'code'],
      ],
    ])
  })

  it('nests blank-line markdown and HTML under a matching open/close pair', async () => {
    const result = await parseMarkdown(`<div>

before **strong**

<img src="/x.png" alt="x"/>

after \`code\`

</div>`)

    expect(result.nodes).toEqual([
      [
        'div',
        { $: { html: 1, block: 1 } },
        ['p', {}, 'before ', ['strong', {}, 'strong']],
        ['img', { $: { html: 1, block: 0 }, src: '/x.png', alt: 'x' }],
        ['p', {}, 'after ', ['code', {}, 'code']],
      ],
    ])
  })

  it('keeps indented non-HTML content inside a closed multiline HTML block as raw text', async () => {
    // No blank line before closer -> CommonMark span; text leaves stay literal
    // (no block-level code fence from 4-space indent).
    const result = await parseMarkdown(`<div>
    const value = 1
</div>`)

    expect(result.nodes).toEqual([['div', { $: { html: 1, block: 1 } }, 'const value = 1']])
  })

  it('preserves HTML comments inside a multiline raw HTML block', async () => {
    const result = await parseMarkdown(`<div>
  <!-- note -->
  <img src="/x.png"/>
</div>`)

    expect(result.nodes).toEqual([
      ['div', { $: { html: 1, block: 1 } }, [null, {}, ' note '], ['img', { $: { html: 1, block: 0 }, src: '/x.png' }]],
    ])
  })

  it('multi <p>', async () => {
    const result = await parseMarkdown(`<p class="warning">This is a warning message.</p>
  <p class="success">Your changes have been saved.</p>
  <p class="info">More information is available here.</p>`)

    expect(result.nodes).toEqual([
      ['p', { $: { html: 1, block: 0 }, class: 'warning' }, 'This is a warning message.'],
      ['p', { $: { html: 1, block: 0 }, class: 'success' }, 'Your changes have been saved.'],
      ['p', { $: { html: 1, block: 0 }, class: 'info' }, 'More information is available here.'],
    ])
  })

  it.skip('preserves nested indented raw HTML children inside a multiline <a>', async () => {
    const result = await parseMarkdown(`<a href="${sponsorsUrl}">
  <img src="${sponsorsUrl}" alt="Sponsors"/>
</a>`)

    expect(result.nodes).toEqual([
      [
        'a',
        { $: { html: 1, block: 1 }, href: sponsorsUrl },
        ['img', { $: { html: 1, block: 0 }, src: sponsorsUrl, alt: 'Sponsors' }],
      ],
    ])
  })

  it.skip('preserves nested indented raw HTML children inside a wrapped multiline <p>', async () => {
    const result = await parseMarkdown(`<p align="center">
  <a href="${sponsorsUrl}">
    <img src="${sponsorsUrl}" alt="Sponsors"/>
  </a>
</p>`)

    // Nested <a> spans multiple lines -> block: 1; void <img> is single-line -> block: 0
    expect(result.nodes).toEqual([
      [
        'p',
        { $: { html: 1, block: 1 }, align: 'center' },
        [
          'a',
          { $: { html: 1, block: 1 }, href: sponsorsUrl },
          ['img', { $: { html: 1, block: 0 }, src: sponsorsUrl, alt: 'Sponsors' }],
        ],
      ],
    ])
  })

  it('does not emit a stray empty component for multiline raw HTML closes', async () => {
    const result = await parseMarkdown(`<p align="center">
  <a href="${sponsorsUrl}">
    <img src="${sponsorsUrl}" alt="Sponsors"/>
  </a>
</p>`)

    expect(result.nodes).not.toContainEqual(['component', {}])
  })

  it('keeps real indented markdown code blocks outside raw HTML blocks', async () => {
    const result = await parseMarkdown('    <img src="/foo.png" alt="x"/>')

    expect(result.nodes).toEqual([['pre', {}, ['code', {}, '<img src="/foo.png" alt="x"/>']]])
  })

  it('keeps indented HTML comments outside raw HTML blocks as markdown code', async () => {
    const result = await parseMarkdown('    <!-- note -->')

    expect(result.nodes).toEqual([['pre', {}, ['code', {}, '<!-- note -->']]])
  })

  it('keeps a <pre> body literal, including markdown markers', async () => {
    const result = await parseMarkdown(`<pre>
  const x = 1
  **not**
</pre>`)

    expect(result.nodes).toEqual([['pre', { $: { html: 1, block: 1 } }, '\n  const x = 1\n  **not**\n']])
  })

  it('keeps <script> and <textarea> bodies verbatim, including inner tags', async () => {
    const script = await parseMarkdown(`<script type="module">
  if (a < b) return
  const el = '<div>**no**</div>'
</script>`)
    const area = await parseMarkdown(`<textarea>
  <b>**no**</b>
</textarea>`)

    expect(script.nodes).toEqual([
      [
        'script',
        { $: { html: 1, block: 1 }, type: 'module' },
        "\n  if (a < b) return\n  const el = '<div>**no**</div>'\n",
      ],
    ])
    expect(area.nodes).toEqual([['textarea', { $: { html: 1, block: 1 } }, '\n  <b>**no**</b>\n']])
  })

  it('keeps attributed <pre> and <style> bodies literal', async () => {
    const pre = await parseMarkdown(`<pre class="x">
  const x = 1
</pre>`)
    const style = await parseMarkdown(`<style class="x">
  .a { color: red; }
</style>`)

    expect(pre.nodes).toEqual([['pre', { $: { html: 1, block: 1 }, class: 'x' }, '\n  const x = 1\n']])
    expect(style.nodes).toEqual([['style', { $: { html: 1, block: 1 }, class: 'x' }, '\n  .a { color: red; }\n']])
  })

  it('styles', async () => {
    const result = await parseMarkdown(`<style>
  .warning {
    color: red;
  }
  .success {
    color: green;
  }

  .info {
    color: blue;
  }
  </style>

  <p class="warning">This is a warning message.</p>
  <p class="success">Your changes have been saved.</p>
  <p class="info">More information is available here.</p>`)

    expect(result.nodes).toEqual([
      [
        'style',
        {
          $: {
            block: 1,
            html: 1,
          },
        },
        `\n  .warning {
    color: red;
  }
  .success {
    color: green;
  }

  .info {
    color: blue;
  }
  `,
      ],
      ['p', { $: { html: 1, block: 0 }, class: 'warning' }, 'This is a warning message.'],
      ['p', { $: { html: 1, block: 0 }, class: 'success' }, 'Your changes have been saved.'],
      ['p', { $: { html: 1, block: 0 }, class: 'info' }, 'More information is available here.'],
    ])
  })

  it('two consecutive tags without a blank line between close and open', async () => {
    const result = await parseMarkdown(`
<div>
This is a warning message.
</div><div>

Your changes have been saved.

</div>
  `)

    // First div closes inside its opening paragraph -> block: 0 (text-only body).
    // Second spans a free markdown paragraph -> block: 1.
    expect(result.nodes).toEqual([
      ['div', { $: { html: 1, block: 0 } }, 'This is a warning message.'],
      ['div', { $: { html: 1, block: 1 } }, 'Your changes have been saved.'],
    ])
  })
})

// HTML opened inside a markdown container must stay inside (and close with) that container.
describe('HTML inside markdown containers', () => {
  it('keeps inline HTML content inside a table cell', async () => {
    const result = await parseMarkdown('| a |\n|---|\n| <b>x</b> |')

    expect(result.nodes).toEqual([
      [
        'table',
        {},
        ['thead', {}, ['tr', {}, ['th', {}, 'a']]],
        ['tbody', {}, ['tr', {}, ['td', {}, ['b', { $: { html: 1, block: 0 } }, 'x']]]],
      ],
    ])
  })

  it('keeps block HTML content inside a blockquote', async () => {
    const result = await parseMarkdown('> <div>\n> hi\n> </div>')

    expect(result.nodes).toEqual([['blockquote', {}, ['div', { $: { html: 1, block: 1 } }, 'hi']]])
  })

  it('closes an unclosed inline tag at the end of its list item', async () => {
    const result = await parseMarkdown('- <span>a\n- b')

    expect(result.nodes).toEqual([['ul', {}, ['li', {}, ['span', { $: { html: 1, block: 1 } }, 'a']], ['li', {}, 'b']]])
  })

  it('keeps inline HTML content inside a component', async () => {
    const result = await parseMarkdown('::warning\nPress <kbd>Ctrl</kbd>+<kbd>S</kbd> to save.\n::')

    expect(result.nodes).toEqual([
      [
        'warning',
        {},
        'Press ',
        ['kbd', { $: { html: 1, block: 0 } }, 'Ctrl'],
        '+',
        ['kbd', { $: { html: 1, block: 0 } }, 'S'],
        ' to save.',
      ],
    ])
  })

  it('keeps inline HTML content inside emphasis', async () => {
    const result = await parseMarkdown('Press **<kbd>Ctrl</kbd>** to copy.')

    expect(result.nodes).toEqual([
      ['p', {}, 'Press ', ['strong', {}, ['kbd', { $: { html: 1, block: 0 } }, 'Ctrl']], ' to copy.'],
    ])
  })

  it('keeps inline HTML content inside a heading', async () => {
    const result = await parseMarkdown('# Press <kbd>Ctrl</kbd> now')

    expect(result.nodes).toEqual([
      ['h1', { id: 'press-ctrl-now' }, 'Press ', ['kbd', { $: { html: 1, block: 0 } }, 'Ctrl'], ' now'],
    ])
  })

  it('closes an unclosed inline tag at the end of its component', async () => {
    const result = await parseMarkdown('::warning\nPress <kbd>Ctrl to save.\n::\n\nafter')

    expect(result.nodes).toEqual([
      ['warning', {}, 'Press ', ['kbd', { $: { html: 1, block: 1 } }, 'Ctrl to save.']],
      ['p', {}, 'after'],
    ])
  })

  it('closes an unclosed inline tag at the end of its slot', async () => {
    const result = await parseMarkdown('::card\n#title\nPress <kbd>Ctrl\n#default\nbody\n::')

    expect(result.nodes).toEqual([
      [
        'card',
        {},
        ['template', { name: 'title' }, 'Press ', ['kbd', { $: { html: 1, block: 1 } }, 'Ctrl']],
        ['template', { name: 'default' }, 'body'],
      ],
    ])
  })

  it('closes an unclosed inline tag at the end of its emphasis', async () => {
    const result = await parseMarkdown('**a <kbd>b** c\n\nnext')

    expect(result.nodes).toEqual([
      ['p', {}, ['strong', {}, 'a ', ['kbd', { $: { html: 1, block: 0 } }, 'b']], ' c'],
      ['p', {}, 'next'],
    ])
  })
})

describe('soft line breaks after inline HTML', () => {
  it('keeps a softbreak after an inline HTML element', async () => {
    expect((await parseMarkdown('press <kbd>Ctrl</kbd>\nthen')).nodes).toEqual([
      ['p', {}, 'press ', ['kbd', { $: { html: 1, block: 0 } }, 'Ctrl'], '\nthen'],
    ])
    expect((await parseMarkdown('x <u>y</u>\nz')).nodes).toEqual([
      ['p', {}, 'x ', ['u', { $: { html: 1, block: 0 } }, 'y'], '\nz'],
    ])
  })

  it('keeps a softbreak after a processing instruction', async () => {
    expect((await parseMarkdown('<?php echo 1; ?>\nafter')).nodes).toEqual([['p', {}, '<?php echo 1; ?>\nafter']])
  })

  it('drops a softbreak after block HTML close or void tags in any case', async () => {
    expect((await parseMarkdown('before <div>x</Div>\nafter')).nodes).toEqual([
      ['p', {}, 'before ', ['div', { $: { html: 1, block: 0 } }, 'x'], 'after'],
    ])
    expect((await parseMarkdown('before <Br>\nafter')).nodes).toEqual([
      ['p', {}, 'before ', ['Br', { $: { html: 1, block: 0 } }], 'after'],
    ])
  })
})

describe('soft line breaks inside open HTML', () => {
  it('keeps the break between words, Markdown and inline tags', async () => {
    const cases: [string, unknown[]][] = [
      ['<div>\nfoo\nbar\n</div>', ['foo\nbar']],
      ['<div>\n\nfoo\nbar\n\n</div>', ['foo\nbar']],
      ['<div>\n**a\nb**\nc\n</div>', [['strong', {}, 'a\nb'], '\nc']],
      [
        '<div>\n<kbd>Ctrl</kbd>\n<kbd>C</kbd>\n</div>',
        [['kbd', { $: { html: 1, block: 0 } }, 'Ctrl'], '\n', ['kbd', { $: { html: 1, block: 0 } }, 'C']],
      ],
    ]
    for (const [markdown, children] of cases) {
      const { nodes } = await parseMarkdown(markdown)
      expect(nodes, markdown).toEqual([['div', { $: { html: 1, block: 1 } }, ...children]])
      expect((await parseMarkdown(await renderMarkdown({ nodes }))).nodes, markdown).toEqual(nodes)
    }
  })

  it.each(['div', 'p', 'summary'])(
    'round-trips a wrapped line that starts with a block marker in <%s>',
    async (tag) => {
      const lines = [
        '# b',
        '- b',
        '+ b',
        '* b',
        '> b',
        '1. b',
        '1) b',
        '---',
        '===',
        '~~~',
        '| b |',
        '| b |\n|--|',
        '::b',
      ]
      for (const line of lines) {
        const escaped = line.replace(/[-#+*>=~|:]|[.)](?= )/g, '\\$&')
        const { nodes } = await parseMarkdown(`<${tag}>\na\n${escaped}\n</${tag}>`)
        const text = `a ${line.replace('\n', ' ')}`
        expect(nodes, line).toEqual([[tag, { $: { html: 1, block: 1 } }, text]])
        expect((await parseMarkdown(await renderMarkdown({ nodes }))).nodes, line).toEqual(nodes)
      }
    }
  )

  it('drops the break beside a block-level tag', async () => {
    expect((await parseMarkdown('<div>\nfoo\n<div>x</div>\nbar\n</div>')).nodes).toEqual([
      ['div', { $: { html: 1, block: 1 } }, 'foo', ['div', { $: { html: 1, block: 0 } }, 'x'], 'bar'],
    ])
  })

  it('writes no break at the edge of a paragraph split by an inline tag', async () => {
    expect((await parseMarkdown('<main>\n\nfoo\n<u>a</u>\n<u>b</u>\nbar\n\n</main>')).nodes).toEqual([
      [
        'main',
        { $: { html: 1, block: 1 } },
        ['p', {}, 'foo'],
        ['u', { $: { html: 1, block: 0 } }, 'a'],
        ['u', { $: { html: 1, block: 0 } }, 'b'],
        ['p', {}, 'bar'],
      ],
    ])
  })
})

describe('stray HTML close tags', () => {
  it('keeps the surrounding paragraph when a close tag has no opener', async () => {
    const result = await parseMarkdown('</div> orphan')

    expect(result.nodes).toEqual([['p', {}, ' orphan']])
  })

  it('reads a stray `</br>` as a line break', async () => {
    const result = await parseMarkdown('**Experimental feature**</br>\nEnable View Transitions.')

    expect(result.nodes).toEqual([
      [
        'p',
        {},
        ['strong', {}, 'Experimental feature'],
        ['br', { $: { html: 1, block: 0 } }],
        'Enable View Transitions.',
      ],
    ])
  })

  it('reads a lone `</br>` as a block `<br>`', async () => {
    const result = await parseMarkdown('</br>')

    expect(result.nodes).toEqual([['br', { $: { html: 1, block: 1 } }]])
    expect(result.nodes).toEqual((await parseMarkdown('<br>')).nodes)
  })

  it('reads a `</br>` line between paragraphs as a block `<br>`', async () => {
    const result = await parseMarkdown('before\n\n</br>\n\nafter')

    expect(result.nodes).toEqual([
      ['p', {}, 'before'],
      ['br', { $: { html: 1, block: 1 } }],
      ['p', {}, 'after'],
    ])
  })

  it('reads a lone `</br>` as a block `<br>` when markdown: false', async () => {
    const result = await parseMarkdown('</br>', {
      plugins: [html({ markdown: false })],
    })

    expect(result.nodes).toEqual([['br', { $: { html: 1, block: 1 } }]])
  })

  it('keeps a stray `</br>` inside the open inline element', async () => {
    const result = await parseMarkdown('<span>a</br>b</span>')

    expect(result.nodes).toEqual([
      ['span', { $: { html: 1, block: 0 } }, 'a', ['br', { $: { html: 1, block: 0 } }], 'b'],
    ])
  })
})
