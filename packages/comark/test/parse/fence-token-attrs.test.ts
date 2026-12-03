import { describe, expect, it } from 'vitest'
import type { MarkdownItPlugin } from '../../src/types'
import { defineComarkPlugin, parseMarkdown } from '../../src/index'
import { renderMarkdown } from '../../src/render'

/**
 * Push attributes onto every code block token, the way `markdown-it-attrs` and
 * other block plugins do, without pulling the upstream package into the tests.
 */
function codeBlockAttrsPlugin(apply: (token: any) => void): MarkdownItPlugin {
  return (md) => {
    md.core.ruler.push('test_code_block_attrs', (state: any) => {
      for (const token of state.tokens) {
        if (token.type === 'fence' || token.type === 'fenced_code_block' || token.type === 'code_block') apply(token)
      }
    })
  }
}

const withFenceAttrs = defineComarkPlugin(() => ({
  name: 'test-fence-attrs',
  markdownItPlugins: [
    codeBlockAttrsPlugin((token) => {
      // Two `class` pushes must join, like `attrJoin` in the markdown-it adapter.
      token.attrPush(['class', 'highlight'])
      token.attrPush(['class', 'line-numbers'])
      token.attrSet('data-line', '3')
    }),
  ],
}))

describe('code block token attributes (regression for #525 case 35)', () => {
  it('preserves plugin attributes set on a fence token', async () => {
    const { nodes } = await parseMarkdown('```js\nconst a = 1\n```', { plugins: [withFenceAttrs()] })

    expect(nodes).toEqual([
      [
        'pre',
        { class: 'highlight line-numbers', 'data-line': '3', language: 'js' },
        ['code', { class: 'language-js' }, 'const a = 1'],
      ],
    ])
  })

  it('preserves plugin attributes set on a code_block token', async () => {
    const { nodes } = await parseMarkdown('    const a = 1', { plugins: [withFenceAttrs()] })

    expect(nodes).toEqual([['pre', { class: 'highlight line-numbers', 'data-line': '3' }, ['code', {}, 'const a = 1']]])
  })

  it('keeps parsed fence info ahead of colliding token attributes', async () => {
    const collidingAttrs = defineComarkPlugin(() => ({
      name: 'test-fence-attr-collisions',
      markdownItPlugins: [
        codeBlockAttrsPlugin((token) => {
          token.attrSet('language', 'python')
          token.attrSet('filename', 'other.py')
          token.attrSet('highlights', '[9]')
          token.attrSet('meta', 'other')
        }),
      ],
    }))

    const { nodes } = await parseMarkdown('```js {1-2} [file.ts] trailing\nconst a = 1\n```', {
      plugins: [collidingAttrs()],
    })

    expect(nodes).toEqual([
      [
        'pre',
        { language: 'js', highlights: [1, 2], filename: 'file.ts', meta: 'trailing' },
        ['code', { class: 'language-js' }, 'const a = 1'],
      ],
    ])
  })

  it('round-trips preserved pre attributes through renderMarkdown', async () => {
    const parsed = await parseMarkdown('```js {1-2} [file.ts] trailing\nconst a = 1\n```', {
      plugins: [withFenceAttrs()],
    })

    const markdown = await renderMarkdown(parsed)
    // Attributes that can't ride on the fence info string use the `::pre{...}` wrapper.
    expect(markdown).toContain('::pre{')
    expect(markdown).toContain('.highlight.line-numbers')
    expect(markdown).toContain('data-line="3"')

    const reparsed = await parseMarkdown(markdown)
    expect(reparsed.nodes).toEqual(parsed.nodes)
  })
})
