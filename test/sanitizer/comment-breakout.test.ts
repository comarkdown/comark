/**
 * Regression tests for HTML comment breakout (#1).
 *
 * A processing instruction, CDATA section or declaration was parsed into a
 * comment node and serialized verbatim, so a `-->` inside it ended the comment
 * and released live markup (`<img onerror>`). A `--!>` inside a comment body
 * did the same in browsers that close comments at `--!>`.
 */
import { describe, expect, it, vi } from 'vitest'
import MarkdownIt from 'markdown-it'
import { createMarkdownParser } from 'comark'
import { renderMarkdown } from 'comark/render'
import security from 'comark/plugins/security'
import { renderHtmlFromDocument } from '@comark/html'
import { ALLOWED_ELEMENTS, SECURITY_OPTIONS, validateHtml } from './validate'

vi.spyOn(console, 'warn').mockImplementation(() => {})

const parse = createMarkdownParser({
  plugins: [security({ ...SECURITY_OPTIONS, allowedTags: ALLOWED_ELEMENTS })],
})

const markdownIt = new MarkdownIt({ html: true, linkify: false, typographer: false })

const cases: Record<string, string> = {
  'processing instruction inline': 'a <?x --><img src=x onerror=alert(1)> ?> b',
  'CDATA inline': 'a <![CDATA[ --><img src=x onerror=alert(1)> ]]> b',
  'processing instruction block': '<?x --><img src=x onerror=alert(1)> ?>',
  'comment closed with --!>': '<!-- x --!><img src=x onerror=alert(1)> -->',
}

/** Everything the browser sees outside a well-formed comment, i.e. live markup. */
function outsideComments(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, '')
}

describe('HTML comment breakout', () => {
  for (const [name, markdown] of Object.entries(cases)) {
    it(`escapes ${name} in the html pipeline`, async () => {
      const html = await renderHtmlFromDocument(await parse(markdown))
      expect(validateHtml(html)).toEqual([])
      expect(outsideComments(html)).not.toMatch(/<img\b/i)
    })

    it(`escapes ${name} in the markdown pipeline`, async () => {
      const html = markdownIt.render(await renderMarkdown(await parse(markdown)))
      expect(validateHtml(html)).toEqual([])
      expect(outsideComments(html)).not.toMatch(/<img\b/i)
    })
  }
})
