// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, Suspense } from 'vue'
import { parseMarkdown } from 'comark'
import { MarkdownDocument } from '../src/components/MarkdownDocument'

afterEach(() => {
  document.body.innerHTML = ''
})

// `$` is not a valid character in a DOM tag name, so markdown such as
// `**Total**:$100` must stay text instead of reaching `createElement`.
describe('component names with `$`', () => {
  it.each([
    ['see :$foo here', ':$foo'],
    ['**Total**:$100', ':$100'],
    ['::$foo\nHello', '::$foo'],
    ['::foo$bar\nHello', '::foo$bar'],
  ])('renders %j as text without error', async (markdown, text) => {
    const tree = await parseMarkdown(markdown)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const errors: unknown[] = []
    const app = createApp({
      render: () => h(Suspense, null, { default: () => h(MarkdownDocument, { value: tree }) }),
    })
    app.config.errorHandler = (error) => {
      errors.push(error)
    }
    app.mount(container)
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(errors).toEqual([])
    expect(container.textContent).toContain(text)
    app.unmount()
  })
})
