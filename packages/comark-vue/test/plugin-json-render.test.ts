import { describe, expect, it } from 'vitest'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { createMarkdownParser, parseMarkdown } from 'comark'
import jsonRender from '@comark/plugin-json-render'
import { MarkdownDocument } from '../src/components/MarkdownDocument'

describe('@comark/vue plugin-json-render', () => {
  it('passes the spec to the JsonRender component as an object', async () => {
    const spec = { root: 'card', elements: { card: { type: 'Card', props: { title: 'Hi' }, children: [] } } }
    const tree = await parseMarkdown('```spec\n' + JSON.stringify(spec) + '\n```', { plugins: [jsonRender()] })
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

  it('passes loading as true while a streaming parse ends inside the fence', async () => {
    const spec = { root: 'card', elements: { card: { type: 'Card', props: { title: 'Hi' }, children: [] } } }
    const markdown = '```spec\n' + JSON.stringify(spec)
    const received: unknown[] = []
    const JsonRender = defineComponent({
      props: { spec: Object, loading: Boolean },
      setup(props) {
        received.push(props.loading)
        return () => h('div', { class: 'json-render' })
      },
    })
    const render = (tree: unknown) =>
      renderToString(
        createSSRApp({ render: () => h(MarkdownDocument, { value: tree as any, components: { JsonRender } }) })
      )

    await render(await createMarkdownParser({ plugins: [jsonRender()] })(markdown, { streaming: true }))
    await render(await parseMarkdown(markdown, { plugins: [jsonRender()] }))

    expect(received).toEqual([true, false])
  })

  it('passes loading without a spec before the first spec arrives', async () => {
    let received: unknown[] = []
    const JsonRender = defineComponent({
      props: { spec: Object, loading: Boolean },
      setup(props) {
        received = [props.spec, props.loading]
        return () => h('div', { class: 'json-render' })
      },
    })
    const tree = await createMarkdownParser({ plugins: [jsonRender()] })('```spec\n{"ro', { streaming: true })

    const html = await renderToString(
      createSSRApp({ render: () => h(MarkdownDocument, { value: tree, components: { JsonRender } }) })
    )

    expect(html).toContain('<div class="json-render"></div>')
    expect(html).not.toContain('<pre')
    expect(received).toEqual([undefined, true])
  })
})
