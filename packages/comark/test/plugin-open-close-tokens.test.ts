import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index.ts'

/** Minimal `==mark==` inline plugin: pushes a `mark_open`/`mark_close` pair with tag `mark`. */
const markPlugin = (md: any) => {
  md.inline.ruler.before('emphasis', 'mark', (state: any, silent: boolean) => {
    const start = state.pos
    if (state.src.slice(start, start + 2) !== '==') return false
    const end = state.src.indexOf('==', start + 2)
    if (end === -1) return false
    if (!silent) {
      const open = state.push('mark_open', 'mark', 1)
      open.markup = '=='
      const text = state.push('text', '', 0)
      text.content = state.src.slice(start + 2, end)
      const close = state.push('mark_close', 'mark', -1)
      close.markup = '=='
    }
    state.pos = end + 2
    return true
  })
}

/** Minimal markdown-it-container stand-in: `::::` fences become a `div` block token pair. */
const containerPlugin = (md: any) => {
  md.block.ruler.before(
    'fence',
    'test_container',
    (state: any, startLine: number, endLine: number, silent: boolean) => {
      const pos = state.bMarks[startLine] + state.tShift[startLine]
      if (state.src.slice(pos, state.eMarks[startLine]) !== '::::') return false
      if (silent) return true

      let nextLine = startLine + 1
      for (; nextLine < endLine; nextLine++) {
        const s = state.bMarks[nextLine] + state.tShift[nextLine]
        const e = state.eMarks[nextLine]
        if (state.src.slice(s, e) === '::::') break
      }

      const open = state.push('container_open', 'div', 1)
      open.block = true
      open.map = [startLine, nextLine + 1]

      const parentType = state.parentType
      state.parentType = 'container'
      state.md.block.tokenize(state, startLine + 1, nextLine)
      state.parentType = parentType

      const close = state.push('container_close', 'div', -1)
      close.block = true
      state.line = Math.min(nextLine + 1, endLine)
      return true
    }
  )
}

/** Block rule where `<<<` pushes `count` `foo_open` tokens that nothing ever closes. */
const manyUnmatchedOpenersPlugin = (count: number) => (md: any) => {
  md.block.ruler.before(
    'paragraph',
    'test_many_openers',
    (state: any, startLine: number, endLine: number, silent: boolean) => {
      const pos = state.bMarks[startLine] + state.tShift[startLine]
      if (state.src.slice(pos, state.eMarks[startLine]) !== '<<<') return false
      if (silent) return true

      const level = state.level
      for (let i = 0; i < count; i++) state.push('foo_open', 'span', 1)
      // Nothing closes these openers, so restore the nesting counter for the
      // blocks that follow: markdown-exit stops tokenizing past its max depth.
      state.level = level
      state.line = startLine + 1
      return true
    }
  )
}

/** Block rule where `<<<` opens `foo_open` and closes it with an unrelated token type. */
const unbalancedBlockPlugin = (md: any) => {
  md.block.ruler.before(
    'paragraph',
    'test_unbalanced',
    (state: any, startLine: number, endLine: number, silent: boolean) => {
      const pos = state.bMarks[startLine] + state.tShift[startLine]
      if (state.src.slice(pos, state.eMarks[startLine]) !== '<<<') return false
      if (silent) return true

      state.push('foo_open', 'span', 1)
      state.push('bar_close', 'span', -1)
      state.line = startLine + 1
      return true
    }
  )
}

describe('markdown-it plugin open/close tokens', () => {
  it('preserves unknown *_open/*_close plugin token pairs such as mark and ins (#525 case 34)', async () => {
    const { nodes } = await parseMarkdown('Hello ==world==!', {
      plugins: [{ name: 'test-mark', markdownItPlugins: [markPlugin] }],
    })

    expect(nodes).toEqual([['p', {}, 'Hello ', ['mark', {}, 'world'], '!']])
  })

  it('gives unknown block *_open/*_close containers their own HTML scope', async () => {
    // Without a scope the container's paragraph is captured by the still-open
    // `<div>` frame and the container itself comes out empty.
    const { nodes } = await parseMarkdown('<div>\n\n::::\n\ninside\n\n::::\n\n</div>\n', {
      plugins: [{ name: 'test-container', markdownItPlugins: [containerPlugin] }],
    })

    expect(nodes).toEqual([['div', { $: { html: 1, block: 1 } }, ['div', {}, 'inside']]])
  })

  it('keeps unknown inline plugin elements in the paragraph of a block HTML frame', async () => {
    // `mark` is not in `inlineTags`, so an unmarked node flushes the text around
    // it into its own `<p>`: `['p', {}, 'Hello '], ['mark', {}, 'world'], ['p', {}, '!']`.
    const { nodes } = await parseMarkdown('<div>\n\nHello ==world==!\n\n</div>', {
      plugins: [{ name: 'test-mark', markdownItPlugins: [markPlugin] }],
    })

    expect(nodes).toEqual([['div', { $: { html: 1, block: 1 } }, 'Hello ', ['mark', {}, 'world'], '!']])

    // Same with an HTML comment between the text: comments stay inline content.
    const { nodes: withComment } = await parseMarkdown('<div>\n\nHello <!--c--> ==world==!\n\n</div>', {
      plugins: [{ name: 'test-mark', markdownItPlugins: [markPlugin] }],
    })

    expect(withComment).toEqual([
      ['div', { $: { html: 1, block: 1 } }, 'Hello ', [null, {}, 'c'], ' ', ['mark', {}, 'world'], '!'],
    ])
  })

  it('does not swallow later blocks when an *_open token has no matching *_close', async () => {
    // `foo_open` is paired with `bar_close`, so there is no `foo_close` to walk
    // to: both tokens keep the plain `[tag, attrs]` node and stay siblings.
    const { nodes } = await parseMarkdown('<<<\n\nOne\n\nTwo\n', {
      plugins: [{ name: 'test-unbalanced', markdownItPlugins: [unbalancedBlockPlugin] }],
    })

    expect(nodes).toEqual([
      ['span', {}],
      ['span', {}],
      ['p', {}, 'One'],
      ['p', {}, 'Two'],
    ])
  })

  it('pairs thousands of unmatched *_open tokens without rescanning the token list', async () => {
    // Each unmatched opener looks for a close that never exists. Scanning the
    // remaining tokens per opener is quadratic; the close positions are indexed
    // once per token array instead.
    const count = 50_000
    const start = performance.now()
    const { nodes } = await parseMarkdown('<<<\n\nAfter\n', {
      plugins: [{ name: 'test-many-openers', markdownItPlugins: [manyUnmatchedOpenersPlugin(count)] }],
    })

    expect(performance.now() - start).toBeLessThan(1_000)
    expect(nodes).toHaveLength(count + 1)
    expect(nodes.at(-1)).toEqual(['p', {}, 'After'])
  })

  it('keeps a self-closing plugin block token inside containers', async () => {
    // Turns a `widget` fence into one `widget` token, the way the json-render plugin does.
    const widgetPlugin = (md: any) => {
      md.core.ruler.after('block', 'widget', (state: any) => {
        for (const token of state.tokens) {
          if (token.type !== 'fence' || token.info !== 'widget') continue
          token.type = 'widget'
          token.tag = 'widget'
          token.attrs = [[':data', token.content.trim()]]
        }
      })
    }
    const plugins = [{ name: 'test-widget', markdownItPlugins: [widgetPlugin] }]
    const widget = ['widget', { ':data': '{"a":1}' }]

    expect((await parseMarkdown('> ```widget\n> {"a":1}\n> ```', { plugins })).nodes).toEqual([
      ['blockquote', {}, widget],
    ])
    expect((await parseMarkdown('- item\n\n  ```widget\n  {"a":1}\n  ```', { plugins })).nodes).toEqual([
      ['ul', {}, ['li', {}, ['p', {}, 'item'], widget]],
    ])
    expect((await parseMarkdown('::card\n```widget\n{"a":1}\n```\n::', { plugins })).nodes).toEqual([
      ['card', {}, widget],
    ])
  })
})
