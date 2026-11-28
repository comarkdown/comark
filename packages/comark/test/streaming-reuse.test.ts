import { describe, expect, it } from 'vitest'
import { createMarkdownParser } from '../src/index'
import security from '../src/plugins/security'
import { extractReusableNodes } from '../src/internal/parse/utils'
import type { ElementNode, MarkdownDocument, Node } from '../src/types'

/** Two completed blocks followed by the block that is still streaming. */
function outputWithLine(line: number): MarkdownDocument {
  return {
    frontmatter: {},
    meta: {},
    nodes: [
      ['h1', { $: { line: 1 } }, 'Title'],
      ['p', { $: { line } }, 'keep'],
      ['p', { $: { line: line + 2 } }, 'tail'],
    ],
  }
}

describe('extractReusableNodes', () => {
  const markdowns = ['', 'one', 'one\ntwo\nthree', 'one\n', 'a\r\nb\r\nc\n\nd', '\n\nx']
  const cases: Array<[string, number]> = []
  for (const markdown of markdowns) {
    for (const line of [1, 2, 3, 5, 9]) {
      cases.push([markdown, line])
    }
  }

  it.each(cases)('slices the tail of %j from line %i', (markdown, line) => {
    const lastOutput = outputWithLine(line)
    const result = extractReusableNodes(markdown, lastOutput)

    expect(result.reusedNodes).toEqual(lastOutput.nodes.slice(0, 2))
    // Equivalent to `markdown.split('\n').slice(startLine).join('\n') || ''`.
    expect(result.remainingMarkdown).toBe(
      markdown.split('\n').slice(result.remainingMarkdownStartLine).join('\n') || ''
    )
  })

  it('returns the whole markdown when no node carries a line', () => {
    const result = extractReusableNodes('one\ntwo', { nodes: [['p', {}, 'one']], frontmatter: {}, meta: {} })

    expect(result.remainingMarkdownStartLine).toBe(0)
    expect(result.remainingMarkdown).toBe('one\ntwo')
    expect(result.reusedNodes).toEqual([])
  })

  it('returns an empty tail past the last line and keeps the preceding line', () => {
    expect(extractReusableNodes('one\ntwo\nthree\n', outputWithLine(4)).remainingMarkdown).toBe('')
    expect(extractReusableNodes('one\ntwo\nthree\n', outputWithLine(2)).remainingMarkdown).toBe('three\n')
  })
})

function findAnchors(nodes: Node[]): ElementNode[] {
  const anchors: ElementNode[] = []
  const walk = (list: Node[]) => {
    for (const node of list) {
      if (typeof node === 'string' || node[0] === null) continue
      if (node[0] === 'a') anchors.push(node)
      walk(node.slice(2) as Node[])
    }
  }
  walk(nodes)
  return anchors
}

describe('security plugin with reused streaming nodes', () => {
  it('sanitizes only the newly parsed tail and keeps reused node references', async () => {
    const reused: ElementNode = ['a', { ':href': 'javascript:alert(1)' }, 'reused']
    const fresh: ElementNode = ['a', { ':href': 'javascript:alert(1)' }, 'fresh']
    const tree: MarkdownDocument = { nodes: [reused, fresh], frontmatter: {}, meta: {} }
    const reusableNodes = [reused]

    await security().post!({ tree, markdown: '', tokens: [], options: {}, reusableNodes })

    // The prefix was sanitized on the earlier parse: the plugin leaves it untouched.
    expect(tree.nodes[0]).toBe(reused)
    expect(reusableNodes[0]).toBe(reused)
    expect(reused[1][':href']).toBe('javascript:alert(1)')
    // The tail is new, so it still gets sanitized.
    expect(fresh[1][':href']).toBeUndefined()
  })

  it('removes blocked tail nodes without shortening the reused prefix', async () => {
    const reused: ElementNode = ['a', { href: 'https://example.com' }, 'reused']
    const tree: MarkdownDocument = {
      nodes: [reused, ['script', {}, 'alert(1)'], ['p', {}, 'tail']],
      frontmatter: {},
      meta: {},
    }

    await security({ blockedTags: ['script'] }).post!({
      tree,
      markdown: '',
      tokens: [],
      options: {},
      reusableNodes: [reused],
    })

    expect(tree.nodes[0]).toBe(reused)
    expect(tree.nodes.map((node) => (typeof node === 'string' ? node : node[0]))).toEqual(['a', 'p'])
  })

  it('sanitizes the newly streamed tail while reusing the sanitized prefix', async () => {
    const parse = createMarkdownParser({ plugins: [security()] })
    const first = '# Title\n\nText <a href="javascript:alert(1)">bad</a>\n\nTail'
    const one = await parse(first, { streaming: true })
    const two = await parse(`${first}\n\nMore <a href="javascript:alert(1)">bad2</a>`, { streaming: true })

    // The heading and the first paragraph were reused by reference.
    expect(two.nodes[0]).toBe(one.nodes[0])
    expect(two.nodes[1]).toBe(one.nodes[1])

    const anchors = findAnchors(two.nodes)
    expect(anchors.map((anchor) => anchor[2])).toEqual(['bad', 'bad2'])
    for (const anchor of anchors) {
      expect(anchor[1].href).toBeUndefined()
    }
  })
})
