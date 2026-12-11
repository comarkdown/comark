import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { parseMarkdown } from 'comark'
import { MarkdownDocument } from '../src/components/MarkdownDocument'

async function render(markdown: string): Promise<string> {
  const tree = await parseMarkdown(markdown)
  return renderToString(<MarkdownDocument value={tree} />)
}

describe('@comark/react — bound URL sanitization', () => {
  it('does not render a javascript: href from a bound frontmatter array', async () => {
    const html = await render(`---
x: ['javascript:alert(1)']
---
:a[click]{:href="frontmatter.x"}

<a :href="frontmatter.x">raw</a>
`)

    expect(html).toContain('click')
    expect(html).toContain('raw')
    expect(html).not.toContain('javascript:')
  })
})
