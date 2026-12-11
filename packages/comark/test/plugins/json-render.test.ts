import { describe, expect, it } from 'vitest'
import { defineComarkPlugin, parseMarkdown } from '../../src/index'
import { renderHtmlFromDocument } from '../../src/render/html.ts'
import jsonRender from '../../src/plugins/json-render'
import security from '../../src/plugins/security'

describe('json-render plugin', () => {
  it('expands a small spec into AST nodes', async () => {
    const spec = JSON.stringify({
      root: 'card',
      elements: {
        card: { type: 'Card', props: { title: 'Hello' }, children: ['text'] },
        text: { type: 'Text', props: { content: 'World' } },
      },
    })
    const doc = await parseMarkdown(`\`\`\`json-render\n${spec}\n\`\`\``, { plugins: [jsonRender()] })
    const first = doc.nodes[0] as any
    expect(first[0]).toBe('Card')
    expect(first[2]).toBe('World')
  })

  it('gives elements without props an empty attributes object', async () => {
    const spec = JSON.stringify({ type: 'div', children: [] })
    const doc = await parseMarkdown(`\`\`\`json-render\n${spec}\n\`\`\``, { plugins: [jsonRender()] })
    expect(doc.nodes).toEqual([['div', {}]])
  })

  it('bounds exponential expansion of DAG-shaped specs', async () => {
    // Each element references the next one twice: a ~1KB spec would
    // materialize 2^depth AST nodes without a budget (heap exhaustion).
    const levels = 14
    const elements: Record<string, unknown> = {}
    for (let i = 0; i < levels; i++) {
      elements[`e${i}`] =
        i === levels - 1
          ? { type: 'Text', props: { content: 'leaf' } }
          : { type: 'Stack', props: {}, children: [`e${i + 1}`, `e${i + 1}`] }
    }
    const spec = JSON.stringify({ root: 'e0', elements })
    const doc = await parseMarkdown(`\`\`\`json-render\n${spec}\n\`\`\``, { plugins: [jsonRender()] })
    const first = doc.nodes[0] as any
    // The expansion budget tripped, the throw was caught, and the fence stays inert
    expect(first[0]).toBe('pre')
    expect(first[1].language).toBe('json-render')
  })
})

describe('json-render plugin — tag injection', () => {
  const fence = (spec: unknown) => '```json-render\n' + JSON.stringify(spec) + '\n```'

  it('drops an element whose type injects markup', async () => {
    const doc = await parseMarkdown(fence({ type: 'img src=x onerror=alert(1)', props: {} }), {
      plugins: [jsonRender()],
    })
    // The invalid root leaves the fence inert instead of expanding it.
    expect((doc.nodes[0] as any)[0]).toBe('pre')
    const html = await renderHtmlFromDocument(doc)
    expect(html).not.toMatch(/<img\b/i)
  })

  it('drops an element whose type smuggles a tag past blockedTags', async () => {
    const doc = await parseMarkdown(fence({ type: 'script>alert(1)</script', props: {} }), {
      plugins: [jsonRender(), security({ blockedTags: ['script'] })],
    })
    expect((doc.nodes[0] as any)[0]).toBe('pre')
    const html = await renderHtmlFromDocument(doc)
    expect(html).not.toMatch(/<script\b/i)
  })

  it('never turns a null type into a comment node', async () => {
    const doc = await parseMarkdown(fence({ type: null }), { plugins: [jsonRender()] })
    expect((doc.nodes[0] as any)[0]).toBe('pre')
    const html = await renderHtmlFromDocument(doc)
    expect(html).not.toContain('<!--')
  })

  it('drops an invalid child while keeping valid siblings', async () => {
    const doc = await parseMarkdown(
      fence({
        root: 'card',
        elements: {
          card: { type: 'Card', props: { title: 'Hi' }, children: ['text', 'bad'] },
          text: { type: 'Text', props: { content: 'ok' } },
          bad: { type: 'img src=x onerror=alert(1)', props: {} },
        },
      }),
      { plugins: [jsonRender()] }
    )
    const card = doc.nodes[0] as any
    expect(card[0]).toBe('Card')
    expect(card.slice(2)).toEqual(['ok'])
    const html = await renderHtmlFromDocument(doc)
    expect(html).not.toMatch(/<img\b/i)
  })

  it('does not resolve __proto__ or constructor as an element key', async () => {
    const doc = await parseMarkdown(fence({ type: 'Card', props: {}, children: ['__proto__', 'constructor'] }), {
      plugins: [jsonRender()],
    })
    expect(doc.nodes[0]).toEqual(['Card', {}])
  })

  it('keeps component names such as my-button', async () => {
    const doc = await parseMarkdown(fence({ type: 'my-button', props: { label: 'Go' } }), {
      plugins: [jsonRender()],
    })
    expect((doc.nodes[0] as any)[0]).toBe('my-button')
  })
})

describe('security runs last in the post pipeline', () => {
  const fence = (spec: unknown) => '```json-render\n' + JSON.stringify(spec) + '\n```'

  it('sanitizes a script a user plugin adds in its own post hook', async () => {
    const addScript = defineComarkPlugin(() => ({
      name: 'add-script',
      post: (state) => {
        state.tree.nodes.push(['script', {}, 'alert(1)'])
      },
    }))
    const doc = await parseMarkdown('hello', {
      plugins: [security({ blockedTags: ['script'] }), addScript()],
    })
    const html = await renderHtmlFromDocument(doc)
    expect(html).not.toMatch(/<script\b/i)
  })

  it('drops a script element json-render expands even when security is listed first', async () => {
    const doc = await parseMarkdown(fence({ type: 'script', props: {}, children: [] }), {
      plugins: [security({ blockedTags: ['script'] }), jsonRender()],
    })
    const html = await renderHtmlFromDocument(doc)
    expect(html).not.toMatch(/<script\b/i)
  })
})
