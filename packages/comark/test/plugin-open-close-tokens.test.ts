import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index.ts'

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

describe('markdown-it plugin open/close tokens', () => {
  it('preserves unknown *_open/*_close plugin token pairs such as mark and ins (#525 case 34)', async () => {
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
})
