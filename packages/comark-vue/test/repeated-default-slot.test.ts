// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import {
  createApp,
  defineAsyncComponent,
  defineComponent,
  h,
  Suspense,
  Teleport,
  type Component,
  type VNode,
} from 'vue'
import { parseMarkdown } from 'comark'
import { MarkdownDocument } from '../src/components/MarkdownDocument'

afterEach(() => {
  document.body.innerHTML = ''
})

/** Mounts the rendered markdown and waits for its async setup. */
async function mount(markdown: string, components: Record<string, Component>) {
  const tree = await parseMarkdown(markdown)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const app = createApp({
    render: () => h(Suspense, null, { default: () => h(MarkdownDocument, { value: tree, components }) }),
  })
  app.mount(container)
  await new Promise((resolve) => setTimeout(resolve, 50))
  return { app, container }
}

/** Renders its default slot `count` times, like a marquee repeating its content. */
const Repeat = defineComponent({
  props: { count: { type: Number, default: 3 } },
  setup(props, { slots }) {
    return () =>
      h(
        'div',
        { class: 'repeat' },
        Array.from({ length: props.count }, (_, i) => h('div', { key: i, class: 'copy' }, slots.default?.()))
      )
  },
})

/** An inline component loaded on demand that teleports an element to the body, like a zoomable image. */
const Zoom = defineAsyncComponent(async () =>
  defineComponent({
    setup() {
      return () => [
        h('span', { class: 'zoom' }, 'image'),
        h(Teleport, { to: 'body' }, [h('div', { class: 'overlay' })]),
      ]
    },
  })
)

describe('MarkdownDocument default slot rendered several times', () => {
  it('returns new vnodes on each call of the default slot', async () => {
    const calls: VNode[][] = []
    const Spy = defineComponent({
      setup(_, { slots }) {
        return () => {
          calls.push(slots.default!() as VNode[], slots.default!() as VNode[])
          return h('div', calls.at(-1))
        }
      },
    })
    await mount('::repeat\nSome **text**\n::', { repeat: Spy })

    const [first, second] = calls
    expect(first!.length).toBeGreaterThan(0)
    expect(first).toHaveLength(second!.length)
    first!.forEach((vnode, i) => expect(vnode).not.toBe(second![i]))
  })

  it('mounts and unmounts each copy of the slot', async () => {
    const { app, container } = await mount('::repeat\nAn :zoom in a slot\n::', { repeat: Repeat, zoom: Zoom })

    expect(container.querySelectorAll('.copy .zoom')).toHaveLength(3)
    expect(document.body.querySelectorAll('.overlay')).toHaveLength(3)

    expect(() => app.unmount()).not.toThrow()
    expect(document.body.querySelectorAll('.overlay')).toHaveLength(0)
  })
})
