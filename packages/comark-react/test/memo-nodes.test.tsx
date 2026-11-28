// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MarkdownDocument, Node } from 'comark'
import { MarkdownDocument as MarkdownDocumentRenderer } from '../src/components/MarkdownDocument'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let container: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

let firstRenders = 0
let secondRenders = 0

function First() {
  firstRenders++
  return <p>first</p>
}

function Second({ children }: { children?: React.ReactNode }) {
  secondRenders++
  return <p>second {children}</p>
}

const components = { first: First, second: Second }

function doc(...nodes: Node[]): MarkdownDocument {
  return { nodes, frontmatter: {}, meta: {} }
}

async function render(value: MarkdownDocument): Promise<void> {
  await act(async () => {
    root.render(
      <MarkdownDocumentRenderer
        value={value}
        components={components}
      />
    )
  })
}

describe('MarkdownDocument top-level node memoization', () => {
  it('does not re-render unchanged nodes when a streamed tail grows', async () => {
    firstRenders = 0
    secondRenders = 0
    const first: Node = ['first', {}]

    await render(doc(first, ['second', {}, 'a']))
    expect(firstRenders).toBe(1)
    expect(secondRenders).toBe(1)
    const firstParagraph = container.querySelector('p')

    await render(doc(first, ['second', {}, 'a b']))
    expect(firstRenders).toBe(1)
    expect(secondRenders).toBe(2)
    expect(container.querySelector('p')).toBe(firstParagraph)
    expect(container.textContent).toBe('firstsecond a b')
  })

  it('re-renders earlier nodes when their component mapping changes', async () => {
    firstRenders = 0
    const first: Node = ['first', {}]
    const value = doc(first, ['p', {}, 'tail'])

    await act(async () => {
      root.render(
        <MarkdownDocumentRenderer
          value={value}
          components={components}
        />
      )
    })
    await act(async () => {
      root.render(
        <MarkdownDocumentRenderer
          value={value}
          components={{ ...components }}
        />
      )
    })
    expect(firstRenders).toBe(2)
  })

  it('skips comment nodes and renders top-level strings', async () => {
    const comment: Node = [null, {}, 'hidden']
    await render(doc(['p', {}, 'before'], comment, 'plain'))
    expect(container.textContent).toBe('beforeplain')
  })
})
