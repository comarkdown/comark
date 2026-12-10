import { describe, expect, it } from 'vitest'
import { createMarkdownParser } from '../src/index'
import shiki from '../../comark-plugin-shiki/src/index.ts'
import breaks from '../src/plugins/breaks'
import externalLinks from '../src/plugins/external-links'
import headingLinks from '../src/plugins/heading-links'
import jsonRender from '../src/plugins/json-render'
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
  // The candidate boundary is the last positioned node before the one still
  // streaming. It is reused only when it sits on a blank line (so no following
  // block can merge into it, a row under a paragraph being the documented defect)
  // and its line strictly exceeds the previous node's (so a wrong or shared
  // `$.line` cannot reorder the prefix). Lists, quotes and code blocks absorb a
  // following block across a blank line and are never a boundary.

  it('reuses the prefix up to a boundary that sits on a blank line', () => {
    const lastOutput = outputWithLine(3)
    // line 3 is the blank line between `y` and `z`.
    const result = extractReusableNodes('x\n\ny\n\nz', lastOutput)

    expect(result.remainingMarkdownStartLine).toBe(3)
    expect(result.reusedNodes).toEqual(lastOutput.nodes.slice(0, 2))
    expect(result.remainingMarkdown).toBe('\nz')
  })

  it('reuses nothing when the residual can still merge into the boundary', () => {
    // `z` follows `y` with no blank line, so the paragraph at line 2 is unfinished.
    const lastOutput = outputWithLine(2)
    const markdown = 'x\ny\nz\n\nw'
    const result = extractReusableNodes(markdown, lastOutput)

    expect(result.remainingMarkdownStartLine).toBe(0)
    expect(result.reusedNodes).toEqual([])
    expect(result.remainingMarkdown).toBe(markdown)
  })

  it('never stops on a list, quote, or code block boundary', () => {
    // A blank line does not end these blocks: a following item, paragraph, or
    // indented line still joins them, so reuse would split one block in two.
    for (const tag of ['ul', 'ol', 'blockquote', 'pre']) {
      const lastOutput: MarkdownDocument = {
        frontmatter: {},
        meta: {},
        nodes: [
          ['p', { $: { line: 1 } }, 'keep'],
          [tag, { $: { line: 3 } }, 'block'],
          ['p', { $: { line: 5 } }, 'tail'],
        ],
      }
      const result = extractReusableNodes('x\n\ny\n\nz', lastOutput)

      expect(result.remainingMarkdownStartLine).toBe(1)
      expect(result.reusedNodes).toEqual([lastOutput.nodes[0]])
    }
  })

  it('returns the whole markdown when no node carries a line', () => {
    const result = extractReusableNodes('one\ntwo', { nodes: [['p', {}, 'one']], frontmatter: {}, meta: {} })

    expect(result.remainingMarkdownStartLine).toBe(0)
    expect(result.remainingMarkdown).toBe('one\ntwo')
    expect(result.reusedNodes).toEqual([])
  })

  it('returns an empty tail past the last line', () => {
    expect(extractReusableNodes('one\ntwo\nthree\n', outputWithLine(4)).remainingMarkdown).toBe('')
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
  it('only skips prefix nodes that were previously sanitized by this security instance', async () => {
    const plugin = security()
    const prefix: ElementNode = ['p', {}, 'already sanitized']
    await plugin.post!({ tree: { nodes: [prefix], frontmatter: {}, meta: {} }, markdown: '', tokens: [], options: {} })

    const unsanitized: ElementNode = ['a', { ':href': 'javascript:alert(1)' }, 'unsanitized']
    const fresh: ElementNode = ['a', { ':href': 'javascript:alert(1)' }, 'fresh']
    const tree: MarkdownDocument = { nodes: [prefix, unsanitized, fresh], frontmatter: {}, meta: {} }
    const reusableNodes = [prefix, unsanitized]

    await plugin.post!({ tree, markdown: '', tokens: [], options: {}, reusableNodes })

    expect(tree.nodes[0]).toBe(prefix)
    // `unsanitized` was never seen by `security`, so it must not be skipped.
    expect(unsanitized[1][':href']).toBeUndefined()
    // The tail is new, so it still gets sanitized.
    expect(fresh[1][':href']).toBeUndefined()
  })

  it('does not cache unsanitized nodes when a post hook throws during streaming', async () => {
    let shouldFail = true
    const failOnce = {
      name: 'fail-once',
      post() {
        if (shouldFail) {
          shouldFail = false
          throw new Error('post hook failure')
        }
      },
    }

    const parse = createMarkdownParser({ plugins: [failOnce, security()] })
    const first = 'First <a href="javascript:alert(1)">bad</a>\n\nSecond\n\nThird'
    await expect(parse(first, { streaming: true })).rejects.toThrow('post hook failure')

    const next = await parse(`${first}\n\nFourth`, { streaming: true })
    const anchors = findAnchors(next.nodes)
    expect(anchors.length).toBe(1)
    expect(anchors[0][1].href).toBeUndefined()
  })

  it('still sanitizes nested frontmatter mutations across streaming chunks', async () => {
    let mutate = false
    const mutator = {
      name: 'mutate-frontmatter',
      post(state: { tree: MarkdownDocument }) {
        if (mutate) {
          state.tree.frontmatter.link = { href: 'javascript:alert(1)' }
        }
      },
    }

    const parse = createMarkdownParser({ plugins: [mutator, security()] })
    const first = '---\ntitle: Hello\n---\n\nFirst\n\nSecond'
    await parse(first, { streaming: true })

    mutate = true
    const two = await parse(`${first}\n\nThird`, { streaming: true })
    expect((two.frontmatter.link as Record<string, unknown> | undefined)?.href).toBeUndefined()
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

  it('does not let headingLinks re-add a blocked anchor inside a reused component', async () => {
    const parse = createMarkdownParser({
      plugins: [headingLinks({ behavior: 'append' }), security({ blockedTags: ['a'] })],
    })
    const first = '::card\n## Section\n::\n\nFirst\n\nTail'
    const one = await parse(first, { streaming: true })
    expect(findAnchors(one.nodes)).toEqual([])

    const two = await parse(`${first}\n\nMore tail`, { streaming: true })
    expect(two.nodes[0]).toBe(one.nodes[0])
    expect(findAnchors(two.nodes)).toEqual([])
  })

  it('preserves headingLinks, externalLinks, breaks, and jsonRender output when shiki runs before them while streaming', async () => {
    const findTag = (nodes: Node[], tag: string): ElementNode[] => {
      const found: ElementNode[] = []
      const walk = (list: Node[]) => {
        for (const node of list) {
          if (!Array.isArray(node)) continue
          if (node[0] === tag) found.push(node as ElementNode)
          walk(node.slice(2) as Node[])
        }
      }
      walk(nodes)
      return found
    }

    const spec = JSON.stringify({
      root: 'box',
      elements: { box: { type: 'Box', props: { title: 'ok' }, children: [] } },
    })

    const parse = createMarkdownParser({
      plugins: [shiki(), headingLinks(), externalLinks({ target: '_blank' }), breaks(), jsonRender()],
    })

    const first = [
      '## Top Heading',
      '',
      '```ts',
      'const x = 1',
      '```',
      '',
      '::card',
      '## Card Heading',
      '',
      'Visit [Comark](https://comark.dev)',
      'second line',
      '',
      '```ts',
      'const y = 2',
      '```',
      '::',
      '',
      '```json-render',
      spec,
      '```',
      '',
      'Middle',
      '',
      'Tail',
    ].join('\n')

    const one = await parse(first, { streaming: true })
    const two = await parse(`${first}\n\nTail two`, { streaming: true })

    // Top-level heading and card heading keep their permalink anchors.
    const headings = findTag(two.nodes, 'h2')
    expect(headings.length).toBe(2)
    expect(findAnchors([headings[0]]).map((a) => a[1].href)).toEqual(['#top-heading'])
    expect(findAnchors([headings[1]]).map((a) => a[1].href)).toEqual(['#card-heading'])

    // External link inside the highlighted card keeps target + rel.
    const extAnchor = findAnchors(two.nodes).find((a) => a[1].href === 'https://comark.dev')
    expect(extAnchor?.[1].target).toBe('_blank')
    expect(extAnchor?.[1].rel).toBe('nofollow noopener noreferrer')

    // Soft break inside the highlighted card keeps its `<br>`.
    expect(findTag(two.nodes, 'br').length).toBeGreaterThanOrEqual(1)

    // `json-render` block stays expanded to the rendered component, not reverted to `<pre>`.
    expect(findTag(two.nodes, 'Box').length).toBe(1)
    expect(one.nodes.length).toBeGreaterThan(0)
  })
})
