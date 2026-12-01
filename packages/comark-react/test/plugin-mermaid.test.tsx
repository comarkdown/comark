import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { parseMarkdown } from 'comark'
import { MarkdownDocument } from '../src/components/MarkdownDocument'
import mermaid from '@comark/plugin-beautiful-mermaid'
import { Mermaid } from '@comark/plugin-beautiful-mermaid/react'

// `Mermaid` derives its wrapper class from the incoming class string, so the
// `class` -> `className` renderer remap is observable under SSR alone;
// `useEffect` (beautiful-mermaid / `document`) never runs here.

describe('@comark/react plugin-mermaid — Mermaid component', () => {
  it('applies custom fence classes to the wrapper', async () => {
    const tree = await parseMarkdown('```mermaid {.custom}\ngraph TD; A-->B;\n```', { plugins: [mermaid()] })
    const html = renderToString(
      <MarkdownDocument
        value={tree}
        components={{ mermaid: Mermaid }}
      />
    )
    expect(html).toContain('mermaid')
    expect(html).toContain('custom')
  })
})
