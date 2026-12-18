import { describe, expect, it } from 'vitest'
import { render } from 'svelte/server'
import { createMarkdownParser, parseMarkdown } from 'comark'
import jsonRender from '@comark/plugin-json-render'
import MarkdownDocument from '../src/components/MarkdownDocument.svelte'
import JsonRender from './test-components/JsonRender.svelte'

describe('@comark/svelte plugin-json-render', () => {
  it('passes the spec to the JsonRender component as an object', async () => {
    const spec = { root: 'card', elements: { card: { type: 'Card', props: { title: 'Hi' }, children: [] } } }
    const tree = await parseMarkdown('```spec\n' + JSON.stringify(spec) + '\n```', { plugins: [jsonRender()] })

    const { body } = render(MarkdownDocument, { props: { value: tree, components: { JsonRender } } })

    const text = body.replace(/<!--[^>]*-->/g, '').replaceAll('&quot;', '"')
    expect(text).toContain(`<div class="json-render" data-loading="false">object:${JSON.stringify(spec)}</div>`)
  })

  it('passes loading as true while a streaming parse ends inside the fence', async () => {
    const spec = { root: 'card', elements: { card: { type: 'Card', props: { title: 'Hi' }, children: [] } } }
    const markdown = '```spec\n' + JSON.stringify(spec)
    const html = (tree: unknown) =>
      render(MarkdownDocument, { props: { value: tree as any, components: { JsonRender } } }).body

    expect(html(await createMarkdownParser({ plugins: [jsonRender()] })(markdown, { streaming: true }))).toContain(
      'data-loading="true"'
    )
    expect(html(await parseMarkdown(markdown, { plugins: [jsonRender()] }))).toContain('data-loading="false"')
  })

  it('passes loading without a spec before the first spec arrives', async () => {
    const tree = await createMarkdownParser({ plugins: [jsonRender()] })('```spec\n{"ro', { streaming: true })

    const { body } = render(MarkdownDocument, { props: { value: tree, components: { JsonRender } } })

    const text = body.replace(/<!--[^>]*-->/g, '')
    expect(text).toContain('<div class="json-render" data-loading="true">undefined:</div>')
    expect(text).not.toContain('<pre')
  })
})
