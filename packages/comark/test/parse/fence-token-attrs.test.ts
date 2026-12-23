import { describe, expect, it } from 'vitest'
import type { MarkdownItPlugin } from '../../src/types'
import { defineComarkPlugin, parseMarkdown } from '../../src/index'
import { render, renderMarkdown } from '../../src/render'

describe('code fence filenames', () => {
  it('decodes the Nuxt UI route filename before adjacent highlights', async () => {
    const doc = await parseMarkdown('```vue [pages/\\[...slug\\\\].vue]{29-31}\n<template />\n```')
    expect(doc.nodes[0][1]).toEqual({ language: 'vue', filename: 'pages/[...slug].vue', highlights: [29, 30, 31] })
    expect(await render(doc, { format: 'text/html' })).toContain('data-filename="pages/[...slug].vue"')
  })

  it.each([
    ['C:\\pages\\', 'title=demo'],
    ['C:\\pages\\', 'title=]'],
    ['C:\\pages\\\\', ' title=]'],
    ['C:\\pages\\\\', ' title="[x]"'],
    ['C:\\pages\\\\', ' title="foo]"'],
    ['C:\\pages\\\\', " title='foo]'"],
  ])('keeps metadata after %s without highlights (%s)', async (filename, meta) => {
    const doc = await parseMarkdown('```vue [' + filename + ']' + meta + '\ncode\n```')
    expect(doc.nodes[0][1]).toEqual({ language: 'vue', filename, meta: meta.trim() })
    expect((await parseMarkdown(await renderMarkdown(doc))).nodes).toEqual(doc.nodes)
  })

  it.each(['C:\\pages\\', 'a\\\\'])('keeps highlights and metadata after %s', async (filename) => {
    const doc = await parseMarkdown('```vue [first\\][' + filename + '] {1-2} title=]\ncode\n```')
    expect(doc.nodes[0][1]).toEqual({ language: 'vue', filename, highlights: [1, 2], meta: 'title=]' })
    expect((await parseMarkdown(await renderMarkdown(doc))).nodes).toEqual(doc.nodes)
  })

  it.each([
    [String.raw`pages/\[...slug\].vue`, 'pages/[...slug].vue'],
    [String.raw`pages/\\[slug\\].vue`, 'pages/[slug].vue'],
    [String.raw`\[id].vue`, String.raw`\[id].vue`],
    [String.raw`\[id]\index.vue`, String.raw`\[id]\index.vue`],
    [String.raw`pages/\[id].vue`, String.raw`pages/\[id].vue`],
    [String.raw`pages/\[a\b].vue`, String.raw`pages/\[a\b].vue`],
    [String.raw`a\[b\[c\]d\]`, String.raw`a\[b\[c\]d\]`],
    [String.raw`app/\[\[slug\]\].vue`, String.raw`app/\[\[slug\]\].vue`],
    [String.raw`a\]b`, 'a]b'],
    [String.raw`a\\] b`, 'a] b'],
    [String.raw`a\\] title=demo`, 'a] title=demo'],
    [String.raw`a\\][b\\]`, 'a][b]'],
    [String.raw`pages/[id\].vue`, String.raw`pages/[id\].vue`],
    ['C:\\pages\\', 'C:\\pages\\'],
    [String.raw`C:\pages\[id\]\index.vue`, String.raw`C:\pages\[id]\index.vue`],
    [String.raw`C:\pages\[id].vue`, String.raw`C:\pages\[id].vue`],
    [String.raw`C:\pages\[id\\\].vue`, String.raw`C:\pages\[id\].vue`],
    [String.raw`\\server\pages\index.vue`, String.raw`\\server\pages\index.vue`],
    ['index.vue', 'index.vue'],
  ])('preserves the filename and fence metadata for %s', async (input, filename) => {
    const doc = await parseMarkdown('```vue [' + input + '] {1-2} title=demo\none\ntwo\n```')
    expect(doc.nodes[0][1]).toEqual({ language: 'vue', filename, highlights: [1, 2], meta: 'title=demo' })
    expect(await render(doc, { format: 'text/html' })).toContain(`data-filename="${filename}"`)
    expect((await parseMarkdown(await renderMarkdown(doc))).nodes).toEqual(doc.nodes)
  })
})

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
