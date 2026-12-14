import { describe, expect, it } from 'vitest'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { parseMarkdown } from 'comark'
import jsonRender from 'comark/plugins/json-render'
import { MarkdownDocument } from '../src/components/MarkdownDocument'

describe('@comark/vue plugin-json-render', () => {
  it('passes the spec to the JsonRender component as an object', async () => {
    const spec = { root: 'card', elements: { card: { type: 'Card', props: { title: 'Hi' }, children: [] } } }
    const tree = await parseMarkdown('```json-render\n' + JSON.stringify(spec) + '\n```', { plugins: [jsonRender()] })
    let received: unknown
    const JsonRender = defineComponent({
      props: { spec: Object },
      setup(props) {
        received = props.spec
        return () => h('div', { class: 'json-render' })
      },
    })

    const html = await renderToString(
      createSSRApp({ render: () => h(MarkdownDocument, { value: tree, components: { JsonRender } }) })
    )

    expect(html).toContain('<div class="json-render"></div>')
    expect(received).toEqual(spec)
  })
})
