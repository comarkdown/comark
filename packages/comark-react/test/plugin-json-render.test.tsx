import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { createMarkdownParser, parseMarkdown } from 'comark'
import jsonRender from '@comark/plugin-json-render'
import { MarkdownDocument } from '../src/components/MarkdownDocument'

describe('@comark/react plugin-json-render', () => {
  it('passes the spec to the JsonRender component as an object', async () => {
    const spec = { root: 'card', elements: { card: { type: 'Card', props: { title: 'Hi' }, children: [] } } }
    const tree = await parseMarkdown('```spec\n' + JSON.stringify(spec) + '\n```', { plugins: [jsonRender()] })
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

  it('passes loading as true while a streaming parse ends inside the fence', async () => {
    const spec = { root: 'card', elements: { card: { type: 'Card', props: { title: 'Hi' }, children: [] } } }
    const markdown = '```spec\n' + JSON.stringify(spec)
    const received: unknown[] = []
    const JsonRender = (props: { spec: unknown; loading?: boolean }) => {
      received.push(props.loading)
      return <div className="json-render" />
    }

    for (const tree of [
      await createMarkdownParser({ plugins: [jsonRender()] })(markdown, { streaming: true }),
      await parseMarkdown(markdown, { plugins: [jsonRender()] }),
    ]) {
      renderToString(
        <MarkdownDocument
          value={tree}
          components={{ JsonRender }}
        />
      )
    }

    expect(received).toEqual([true, undefined])
  })

  it('passes loading without a spec before the first spec arrives', async () => {
    let received: unknown[] = []
    const JsonRender = (props: { spec?: unknown; loading?: boolean }) => {
      received = [props.spec, props.loading]
      return <div className="json-render" />
    }
    const tree = await createMarkdownParser({ plugins: [jsonRender()] })('```spec\n{"ro', { streaming: true })

    const html = renderToString(
      <MarkdownDocument
        value={tree}
        components={{ JsonRender }}
      />
    )

    expect(html).toContain('<div class="json-render"></div>')
    expect(html).not.toContain('<pre')
    expect(received).toEqual([undefined, true])
  })
})
