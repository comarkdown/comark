// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, h, nextTick, ref, Suspense, type Ref } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { parseMarkdown, type MarkdownDocument as MarkdownDocumentType } from 'comark'
import { Binding } from '../src/components/Binding'
import { MarkdownDocument } from '../src/components/MarkdownDocument'
import binding from '../src/plugins/binding'

let logged: string[] = []

beforeEach(() => {
  logged = []
  for (const method of ['warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '))
    })
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

/** Vue reports every hydration mismatch (text, children, node) as a warning or an error. */
function hydrationWarnings(): string[] {
  return logged.filter((message) => /hydrat/i.test(message))
}

function createApp(tree: MarkdownDocumentType, data: Ref<Record<string, unknown>>) {
  return createSSRApp({
    render: () =>
      h(Suspense, null, {
        default: () => h(MarkdownDocument, { value: tree, components: { Binding }, data: data.value }),
      }),
  })
}

interface Hydrated {
  container: HTMLElement
  data: Ref<Record<string, unknown>>
}

/** Server-render the markdown, then hydrate the same tree into a DOM container. */
async function hydrate(markdown: string, initialData: Record<string, unknown>): Promise<Hydrated> {
  const tree = await parseMarkdown(markdown, { plugins: [binding()] })
  const data = ref(initialData)
  const html = await renderToString(createApp(tree, data))

  const container = document.createElement('div')
  container.innerHTML = html
  document.body.appendChild(container)

  createApp(tree, data).mount(container)
  await nextTick()

  return { container, data }
}

describe('@comark/vue plugins/binding — Binding hydration', () => {
  it('hydrates an inline binding surrounded by text', async () => {
    const { container } = await hydrate('---\nname: Ada\n---\n\nWelcome, {{ frontmatter.name || guest }}.', {})

    expect(container.textContent).toContain('Welcome, Ada.')
    expect(hydrationWarnings()).toEqual([])
  })

  it('hydrates an empty binding inside text', async () => {
    const { container } = await hydrate('Hello {{ frontmatter.missing }}!', {})

    expect(container.textContent).toContain('Hello !')
    expect(hydrationWarnings()).toEqual([])
  })

  it('hydrates adjacent bindings', async () => {
    const { container } = await hydrate('{{ data.first }}{{ data.second }}', { first: 'Ada', second: 'Lovelace' })

    expect(container.textContent).toContain('AdaLovelace')
    expect(hydrationWarnings()).toEqual([])
  })

  it('updates the rendered text when data changes after hydration', async () => {
    const { container, data } = await hydrate('Welcome, {{ data.who || guest }}.', { who: 'Ada' })
    expect(container.textContent).toContain('Welcome, Ada.')

    data.value = { who: 'Grace' }
    await nextTick()

    expect(container.textContent).toContain('Welcome, Grace.')
    expect(hydrationWarnings()).toEqual([])
  })
})
