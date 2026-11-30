import { afterEach, describe, expect, it } from 'vitest'
import { parseMarkdown } from '../../src/index'
import type { ElementNode, MarkdownDocument } from '../../src/types'
import { renderMarkdown } from '../../src/render'
import shiki, { resetHighlighter } from '../../src/plugins/shiki'
import { textContent } from '../../src/utils'

afterEach(resetHighlighter)

describe('shiki code block round-trip', () => {
  // The highlight plugin's injected attrs have no markdown form, so a
  // highlighted block must serialize to a plain fence, never a `::pre{...}`.
  function preTree(preClass: string): MarkdownDocument {
    return {
      frontmatter: {},
      meta: {},
      nodes: [['pre', { language: 'bash', class: preClass }, ['code', { class: 'language-bash' }, 'npx install']]],
    }
  }

  it('serializes a bare `shiki` class back to a plain fence', async () => {
    // Single-theme shiki emits a bare `class="shiki"`.
    const md = await renderMarkdown(preTree('shiki'))
    expect(md.trim()).toBe('```bash\nnpx install\n```')
    expect(md).not.toContain('::pre')
  })

  it('serializes a multi-token shiki class back to a plain fence', async () => {
    // Dual-theme shiki emits `shiki shiki-themes <theme> dark:<theme>`.
    const md = await renderMarkdown(preTree('shiki shiki-themes github-dark dark:github-dark'))
    expect(md.trim()).toBe('```bash\nnpx install\n```')
    expect(md).not.toContain('::pre')
  })

  it('keeps a plain fence for a highlighted code block inside a component slot', async () => {
    const document: MarkdownDocument = {
      frontmatter: {},
      meta: {},
      nodes: [
        [
          'code-preview',
          {},
          [
            'template',
            { name: 'code' },
            ['pre', { language: 'bash', class: 'shiki' }, ['code', { class: 'language-bash' }, 'npx install']],
          ],
        ],
      ],
    }
    const md = await renderMarkdown(document)
    expect(md).not.toContain('::pre')
    expect(md).toContain('```bash\nnpx install\n```')
  })
})

describe('shiki line layout', () => {
  // Each line carries its own newline and no inline `display`, so site CSS such as `.line { display: block }` can
  // stretch a highlighted line across the row without doubling line breaks.
  for (const [name, transformers] of [
    ['token fast path', undefined],
    ['transformer path', [{ name: 'noop' }]],
  ] as const) {
    it(`keeps newlines inside lines and leaves display to CSS (${name})`, async () => {
      const document = await parseMarkdown('```js {2-3}\nconst a = 1\nconst b = 2\n\nconst d = 4\n```', {
        plugins: [shiki({ transformers: transformers as any })],
      })
      const code = (document.nodes[0] as ElementNode)[2] as ElementNode
      const lines = code.slice(2) as ElementNode[]

      expect(lines.every((line) => Array.isArray(line))).toBe(true)
      expect(lines.map((line) => line[1])).toEqual([
        { class: 'line' },
        { class: 'line highlight' },
        { class: 'line highlight' },
        { class: 'line' },
      ])
      expect(lines.map((line) => line.at(-1) === '\n')).toEqual([true, true, true, false])
      expect(lines[2].slice(2)).toEqual(['\n'])
      expect(textContent(code)).toBe('const a = 1\nconst b = 2\n\nconst d = 4')
    })
  }

  it('keeps line newlines across nodes a transformer inserts between lines', async () => {
    const document = await parseMarkdown('```js {3}\na\nb\nc\n```', {
      plugins: [
        shiki({
          transformers: [
            {
              code(node) {
                node.children.splice(3, 0, { type: 'element', tagName: 'wbr', properties: {}, children: [] })
                node.children.splice(1, 0, { type: 'comment', value: 'note' })
              },
            },
          ],
        }),
      ],
    })
    const code = (document.nodes[0] as ElementNode)[2] as ElementNode
    const children = code.slice(2) as ElementNode[]

    // A comment renders nothing, so line 1 still owns its newline; a `<wbr>` is void and must not take one.
    expect(children.map((child) => child[0])).toEqual(['span', null, 'span', 'wbr', '\n', 'span'])
    expect(children[0].at(-1)).toBe('\n')
    expect(children[1]).toEqual([null, {}, 'note'])
    expect(children[3]).toEqual(['wbr', {}])
    expect(children.filter((child) => child[0] === 'span').map((line) => line[1].class)).toEqual([
      'line',
      'line',
      'line highlight',
    ])
    expect(textContent(code)).toBe('a\nb\nc')
  })
})
