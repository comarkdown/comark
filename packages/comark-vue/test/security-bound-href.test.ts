// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { type Component, createApp, h, nextTick, Suspense } from 'vue'
import { Markdown } from '../src/components/Markdown.ts'

async function mountMarkdown(markdown: string, components?: Record<string, Component>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  createApp({
    render: () => h(Suspense, null, { default: () => h(Markdown, { value: markdown, components }) }),
  }).mount(container)
  // The async `Markdown` setup resolves through its Suspense boundary.
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
  return container
}

describe('@comark/vue — bound URL sanitization', () => {
  it('renders links from YAML block props on a page CTA', async () => {
    const container = await mountMarkdown(
      `::u-page-c-t-a
---
links:
  - label: Guide
    to: /guide
---
::`,
      {
        UPageCTA: ({ links }: { links?: { to: string; label: string }[] }) =>
          links?.map(({ to, label }) => h('a', { href: to }, label)),
      }
    )

    expect(container.querySelector('a')?.outerHTML).toBe('<a href="/guide">Guide</a>')
  })

  it('does not render a javascript: href from a bound frontmatter array', async () => {
    const container = await mountMarkdown(`---
x: ['javascript:alert(1)']
y: 'https://evil.example'
---
:a[click]{:href="frontmatter.x"}

<a :href="frontmatter.x">raw</a>
`)

    // Both anchors render; only their unsafe `href` is dropped.
    expect(container.textContent).toContain('click')
    expect(container.textContent).toContain('raw')
    expect(container.querySelectorAll('a')).toHaveLength(2)
    expect(container.innerHTML).not.toContain('javascript:')
    for (const anchor of container.querySelectorAll('a')) {
      expect(anchor.getAttribute('href') ?? '').not.toMatch(/^javascript:/i)
    }
  })

  it('resolves safe bound hrefs', async () => {
    const container = await mountMarkdown(`---
home: 'https://example.com/page'
---
:a[click]{:href="frontmatter.home"}
`)

    const anchor = container.querySelector('a')
    expect(anchor?.getAttribute('href')).toBe('https://example.com/page')
  })
})
