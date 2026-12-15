import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { parseMarkdown } from 'comark'
import jsonRender from '@comark/plugin-json-render'
import { MarkdownDocument } from '../src/components/MarkdownDocument'

describe('@comark/react plugin-json-render', () => {
  it('passes the spec to the JsonRender component as an object', async () => {
    const spec = { root: 'card', elements: { card: { type: 'Card', props: { title: 'Hi' }, children: [] } } }
    const tree = await parseMarkdown('```json-render\n' + JSON.stringify(spec) + '\n```', { plugins: [jsonRender()] })
    let received: unknown
    const JsonRender = (props: { spec: unknown }) => {
      received = props.spec
      return <div className="json-render" />
    }

    const html = renderToString(
      <MarkdownDocument
        value={tree}
        components={{ JsonRender }}
      />
    )

    expect(html).toContain('<div class="json-render"></div>')
    expect(received).toEqual(spec)
  })
})
