import { describe, expect, it } from 'vitest'
import type { MarkdownDocument } from '../src/types.ts'
import { escapeCommentBody } from '../src/internal/stringify/handlers/comment.ts'
import { renderMarkdown } from '../src/render/index.ts'
import { renderHtmlFromDocument } from '../src/render/html.ts'

function makeDoc(nodes: MarkdownDocument['nodes']): MarkdownDocument {
  return { nodes, frontmatter: {}, meta: {} }
}

// A comment body is only safe between `<!--` and `-->` when it holds no `--`,
// does not start with `>`/`-` and does not end with `-`.
function expectSafeBody(body: string): void {
  expect(body.includes('--')).toBe(false)
  expect(body.startsWith('>')).toBe(false)
  expect(body.startsWith('-')).toBe(false)
  expect(body.endsWith('-')).toBe(false)
}

describe('escapeCommentBody', () => {
  it('leaves an ordinary comment body byte-identical', () => {
    expect(escapeCommentBody(' hello ')).toBe(' hello ')
    expect(escapeCommentBody('\n\nMulti line Comment\n\n')).toBe('\n\nMulti line Comment\n\n')
  })

  it('breaks up `-->` so the comment cannot end early', () => {
    const body = escapeCommentBody('a-->b')
    expectSafeBody(body)
    expect(body).not.toContain('-->')
  })

  it('breaks up `--!>` so the comment cannot end early', () => {
    const body = escapeCommentBody('a--!>b')
    expectSafeBody(body)
    expect(body).not.toContain('--!>')
  })

  it('neutralizes a leading `>` or `-` that would form `<!-->` or `<!--->`', () => {
    expectSafeBody(escapeCommentBody('>x'))
    expectSafeBody(escapeCommentBody('->x'))
    expect(escapeCommentBody('>x')).toBe(' >x')
  })

  it('neutralizes a trailing `-` that would merge with `-->`', () => {
    expectSafeBody(escapeCommentBody('x-'))
    expect(escapeCommentBody('x-')).toBe('x- ')
  })

  it('breaks every `--` run, including `--->` and `<!-`', () => {
    expectSafeBody(escapeCommentBody('x--->y'))
    expectSafeBody(escapeCommentBody('x<!-'))
  })
})

describe('comment serialization', () => {
  it('renders an ordinary comment unchanged in HTML and Markdown', async () => {
    const doc = makeDoc([[null, {}, ' Single line comment ']])
    expect(await renderHtmlFromDocument(doc)).toBe('<!-- Single line comment -->')
    expect(await renderMarkdown(doc, { format: 'markdown/html' })).toBe('<!-- Single line comment -->')
  })

  it('never lets a comment body terminate the comment in HTML', async () => {
    for (const body of [' x --!>y ', ' x -->y ', '>x', 'x-', ' x -- ---> y']) {
      const html = await renderHtmlFromDocument(makeDoc([[null, {}, body]]))
      const escaped = await renderMarkdown(makeDoc([[null, {}, body]]), { format: 'markdown/html' })
      // The whole body stays inside one well-formed comment: removing it leaves nothing.
      expect(html.replace(/<!--[\s\S]*?-->/g, '')).toBe('')
      expect(escaped.replace(/<!--[\s\S]*?-->/g, '')).toBe('')
    }
  })
})
