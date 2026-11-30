import { describe, expect, it } from 'vitest'
import { parseMarkdown } from 'comark'
import mermaid, { searchProps } from '../src/index.ts'

describe('mermaid plugin', () => {
  it('turns a mermaid fence into a mermaid node', async () => {
    const { nodes } = await parseMarkdown('```mermaid\ngraph TD; A-->B;\n```', { plugins: [mermaid()] })

    expect(nodes).toEqual([['mermaid', { content: 'graph TD; A-->B;\n' }]])
  })

  it('reads fence props and config themes', async () => {
    const { nodes } = await parseMarkdown('```mermaid {.custom #chart}\ngraph TD\n```', {
      plugins: [mermaid({ theme: 'github-dark', themeDark: 'github-light' })],
    })

    expect(nodes).toEqual([
      [
        'mermaid',
        { class: 'custom', id: 'chart', theme: 'github-dark', 'theme-dark': 'github-light', content: 'graph TD\n' },
      ],
    ])
  })

  it('lets the config theme override a fence prop of the same name', async () => {
    const { nodes } = await parseMarkdown('```mermaid {theme="nord"}\ngraph TD\n```', {
      plugins: [mermaid({ theme: 'dracula' })],
    })

    expect(nodes[0]).toEqual(['mermaid', { theme: 'dracula', content: 'graph TD\n' }])
  })

  it('leaves other fences alone', async () => {
    const { nodes } = await parseMarkdown('```js\nconst a = 1\n```', { plugins: [mermaid()] })

    expect(nodes).toEqual([['pre', { language: 'js' }, ['code', { class: 'language-js' }, 'const a = 1']]])
  })

  it('does not read Vue mustaches as fence props', () => {
    expect(searchProps('{{ value }}')).toBeUndefined()
  })
})
