import { describe, expect, it } from 'vitest'
import { parseMarkdown } from 'comark'
import { renderMarkdown } from 'comark/render'
import mermaid from '../src/index.ts'

describe('mermaid markdown rendering', () => {
  it('round-trips a mermaid fence with its props', async () => {
    const source = '```mermaid {.custom theme="dark"}\ngraph TD\nA --> B\n```'
    const document = await parseMarkdown(source, { plugins: [mermaid()] })

    expect(await renderMarkdown(document)).toBe(source)
  })

  it('picks a fence that mermaid content cannot close', async () => {
    // A mermaid body containing ``` must not terminate the serialized fence
    const source = '````mermaid\ngraph TD\n```\nA --> B\n````'
    const first = await parseMarkdown(source, { plugins: [mermaid()] })
    const rendered = await renderMarkdown(first)

    expect(rendered.startsWith('~~~mermaid')).toBe(true)
    expect((await parseMarkdown(rendered, { plugins: [mermaid()] })).nodes).toEqual(first.nodes)
  })
})
