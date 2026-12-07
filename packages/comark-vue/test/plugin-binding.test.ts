import { describe, expect, it } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { parseMarkdown } from 'comark'
import { Binding } from '../src/components/Binding'
import { MarkdownDocument } from '../src/components/MarkdownDocument'
import binding, { If } from '../src/plugins/binding'
import { nestedIfCases, nestedIfMarkdown } from '../../../test/fixtures/if'

async function renderMarkdown(markdown: string, data: Record<string, unknown>): Promise<string> {
  const document = await parseMarkdown(markdown)
  const app = createSSRApp({
    render: () => h(MarkdownDocument, { value: document, components: { If }, data }),
  })
  return renderToString(app)
}

async function renderBindingMarkdown(markdown: string, data: Record<string, unknown> = {}): Promise<string> {
  const document = await parseMarkdown(markdown, { plugins: [binding()] })
  const app = createSSRApp({
    render: () => h(MarkdownDocument, { value: document, components: { Binding, If }, data }),
  })
  return renderToString(app)
}

/** Rendered markup minus tags and the fragment anchors Vue writes around a binding. */
function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, '')
}

describe('@comark/vue plugins/binding — If component', () => {
  it.each(nestedIfCases)('selects nested branches for $data', async ({ data, expected }) => {
    const html = await renderMarkdown(nestedIfMarkdown, data)
    expect(html.replace(/<[^>]*>/g, '')).toBe(expected)
    expect(html).not.toContain('<template')
  })

  it('wraps the else slot when a comparison fails', async () => {
    const html = await renderMarkdown('::if{:value="data.age" :gte="18" as="section"}\nAdult\n#else\nMinor\n::', {
      age: 17,
    })
    expect(html).toContain('<section>Minor</section>')
    expect(html).not.toContain('Adult')
  })

  it('renders matching branches with an optional wrapper', async () => {
    const markdown = '::if{:value="data.age" :gte="18" as="section"}\nAdult\n::'

    expect(await renderMarkdown(markdown, { age: 21 })).toContain('<section>Adult</section>')
    expect(await renderMarkdown(markdown, { age: 17 })).not.toContain('Adult')
  })
})

describe('@comark/vue plugins/binding — Binding component', () => {
  it('renders an inline binding between the text around it', async () => {
    const html = await renderBindingMarkdown('---\nname: Ada\n---\n\nWelcome, {{ frontmatter.name || guest }}.')

    expect(textOf(html)).toBe('Welcome, Ada.')
    expect(html).not.toContain('<binding')
  })

  it('wraps the binding in fragment anchors so the text around it stays a separate node', async () => {
    const html = await renderBindingMarkdown('Welcome, {{ frontmatter.name || guest }}.')

    expect(html).toContain('<p>Welcome, <!--[-->guest<!--]-->.</p>')
  })

  it('renders the defaultValue when the bound path resolves to nothing', async () => {
    const html = await renderBindingMarkdown('Welcome, {{ frontmatter.name || guest }}.')

    expect(textOf(html)).toBe('Welcome, guest.')
  })

  it('renders nothing when the bound path resolves to nothing and has no defaultValue', async () => {
    expect(textOf(await renderBindingMarkdown('Hello {{ frontmatter.missing }}!'))).toBe('Hello !')
  })

  it('stringifies numbers and objects resolved from render data', async () => {
    expect(textOf(await renderBindingMarkdown('Count: {{ data.count }}', { count: 42 }))).toBe('Count: 42')
    expect(textOf(await renderBindingMarkdown('Items: {{ data.items }}', { items: [1, 2] }))).toBe('Items: [1,2]')
    expect(textOf(await renderBindingMarkdown('Config: {{ data.config }}', { config: { retries: 3 } }))).toBe(
      'Config: {&quot;retries&quot;:3}'
    )
  })

  it('keeps a binding inside a component label separate from the label text', async () => {
    const html = await renderBindingMarkdown(':u-button[Order, {{ data.price }} €]', { price: '12,00' })

    expect(html).toContain('<u-button>Order, <!--[-->12,00<!--]--> €</u-button>')
  })
})
