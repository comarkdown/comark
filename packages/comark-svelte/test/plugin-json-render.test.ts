import { describe, expect, it } from 'vitest'
import { render } from 'svelte/server'
import { parseMarkdown } from 'comark'
import jsonRender from '@comark/plugin-json-render'
import MarkdownDocument from '../src/components/MarkdownDocument.svelte'
import JsonRender from './test-components/JsonRender.svelte'

describe('@comark/svelte plugin-json-render', () => {
  it('passes the spec to the JsonRender component as an object', async () => {
    const spec = { root: 'card', elements: { card: { type: 'Card', props: { title: 'Hi' }, children: [] } } }
    const tree = await parseMarkdown('```json-render\n' + JSON.stringify(spec) + '\n```', { plugins: [jsonRender()] })

    const { body } = render(MarkdownDocument, { props: { value: tree, components: { JsonRender } } })

    const text = body.replace(/<!--[^>]*-->/g, '').replaceAll('&quot;', '"')
    expect(text).toContain(`<div class="json-render">object:${JSON.stringify(spec)}</div>`)
  })
})
