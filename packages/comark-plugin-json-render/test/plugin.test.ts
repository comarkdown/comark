import { describe, expect, it } from 'vitest'
import { parseMarkdown } from 'comark'
import { renderMarkdown } from 'comark/render'
import jsonRender from '../src/index.ts'

const fence = (spec: unknown, language = 'json-render') =>
  `\`\`\`${language}\n${typeof spec === 'string' ? spec : JSON.stringify(spec)}\n\`\`\``

const parse = (markdown: string) => parseMarkdown(markdown, { plugins: [jsonRender()] })

const card = {
  root: 'card',
  elements: {
    card: { type: 'Card', props: { title: 'Hello' }, children: ['text'] },
    text: { type: 'Text', props: { text: 'World' } },
  },
}

/** A spec whose elements each list the next one `width` times: `width^depth` components once expanded. */
function fanOut(depth: number, width: number) {
  const elements: Record<string, unknown> = {}
  for (let i = 0; i < depth; i++) {
    elements[`e${i}`] = { type: 'Stack', props: {}, children: Array.from({ length: width }, () => `e${i + 1}`) }
  }
  elements[`e${depth}`] = { type: 'Text', props: { text: 'leaf' } }
  return { root: 'e0', elements }
}

/** The parsed `:spec` prop of a `json-render` node. */
const specOf = (node: unknown) => JSON.parse((node as any)[1][':spec'])

function expectInert(node: unknown, language = 'json-render') {
  expect((node as any)[0]).toBe('pre')
  expect((node as any)[1].language).toBe(language)
}

describe('json-render plugin', () => {
  it('replaces a fence with one json-render node carrying the spec as JSON', async () => {
    const doc = await parse(fence(card))
    expect(doc.nodes).toEqual([['json-render', { ':spec': JSON.stringify(card) }]])
  })

  it('leaves yaml-render fences as code blocks', async () => {
    expectInert((await parse(fence('type: Text\nprops:\n  text: Hi', 'yaml-render'))).nodes[0], 'yaml-render')
  })

  it('wraps the single-element shorthand in a full spec', async () => {
    const element = { type: 'Text', props: { text: 'Hi' } }
    const doc = await parse(fence(element))
    expect(specOf(doc.nodes[0])).toEqual({ root: 'root', elements: { root: element } })
  })

  it('gives elements without props an empty props object', async () => {
    // json-render reads `Object.entries(element.props)` and throws without it.
    const doc = await parse(fence({ type: 'Divider' }))
    expect(specOf(doc.nodes[0]).elements.root.props).toEqual({})
  })

  it('keeps json-render features through security() and strips unsafe props', async () => {
    const item = {
      type: 'Checkbox',
      props: { label: { $item: 'title' }, checked: { $bindItem: 'done' } },
      visible: { $state: '/show', eq: true },
      on: { press: { action: 'setState', params: { statePath: '/show', value: false } } },
      children: [],
    }
    const spec = {
      root: 'list',
      state: { todos: [{ title: 'a', done: false }] },
      elements: {
        list: { type: 'Stack', props: {}, repeat: { statePath: '/todos', key: 'title' }, children: ['item', 'link'] },
        item,
        link: {
          type: 'Link',
          props: { href: 'javascript:alert(1)', onClick: 'alert(1)', innerHTML: '<img>', label: 'x' },
        },
      },
    }
    const out = specOf((await parse(fence(spec))).nodes[0])
    expect(out.state).toEqual(spec.state)
    expect(out.elements.list).toEqual(spec.elements.list)
    expect(out.elements.item).toEqual(item)
    expect(out.elements.link).toEqual({ type: 'Link', props: { label: 'x' } })
  })

  it('leaves specs that security() would break as code blocks', async () => {
    // security() drops objects with Vue component-option keys, which would remove `elements` or `props`.
    expectInert((await parse(fence({ root: 'setup', elements: { setup: { type: 'A', props: {} } } }))).nodes[0])
    expectInert((await parse(fence({ type: 'A', props: { template: 'x' } }))).nodes[0])
    expectInert((await parse(fence({ type: 'A', props: { item: { nested: { setup: 'x' } } } }))).nodes[0])
    expectInert((await parse(fence({ root: 'a', elements: { a: { type: 'A' } }, state: { render: 1 } }))).nodes[0])
  })

  it('leaves element keys and slot names that security() strips as code blocks', async () => {
    // security() checks keys inside `:spec` like prop names and drops `href`, `onClick`, `as`, ...
    for (const key of ['href', 'src', 'onClick', 'innerHTML', 'as', 'tag', 'v-bind:href']) {
      expectInert((await parse(fence({ root: key, elements: { [key]: { type: 'Card', props: {} } } }))).nodes[0])
    }
    const slotted = {
      root: 'a',
      elements: { a: { type: 'Layout', props: {}, slots: { href: ['b'] } }, b: { type: 'T' } },
    }
    expectInert((await parse(fence(slotted))).nodes[0])
    // Names security() keeps for object values still work, such as `link`, `to`, or `onboarding`-like words.
    const ok = {
      root: 'link-list',
      elements: {
        'link-list': { type: 'Stack', props: {}, slots: { header: ['onboarding'] } },
        onboarding: { type: 'T' },
      },
    }
    expect((await parse(fence(ok))).nodes[0][0]).toBe('json-render')
  })

  it('accepts an element key only when security() keeps that element', async () => {
    // The plugin mirrors security()'s name rules; the default parser runs security() last, so an
    // accepted spec that lost an element would show up here as an `elements` map missing its key.
    const names = ['click', 'onclick', 'onboarding', 'onwebkitx', 'mouseover', 'labelHtml', 'xlink:href', 'v-on:click']
    for (const key of [...names, 'srcset', 'is', 'textContent', 'link', 'to', 'style', 'header']) {
      const node = (await parse(fence({ root: key, elements: { [key]: { type: 'Card', props: {} } } }))).nodes[0]
      if (node[0] === 'json-render') expect(Object.keys(specOf(node).elements)).toEqual([key])
    }
    for (const key of [
      'onclick',
      'onwebkitx',
      'labelHtml',
      'xlink:href',
      'v-on:click',
      'srcset',
      'is',
      'textContent',
    ]) {
      expectInert((await parse(fence({ root: key, elements: { [key]: { type: 'Card', props: {} } } }))).nodes[0])
    }
  })

  it('leaves specs with malformed child or slot lists as code blocks', async () => {
    // A number resolves to element "0" in json-render's lookup, which would bypass the cycle check.
    const numeric = {
      root: 'a',
      elements: { a: { type: 'S', props: {}, children: [0] }, 0: { type: 'S', props: {}, children: [0] } },
    }
    expectInert((await parse(fence(numeric))).nodes[0])
    // json-render calls `.map` on `children` and slot lists.
    expectInert((await parse(fence({ type: 'S', props: {}, children: 'a' }))).nodes[0])
    expectInert((await parse(fence({ type: 'S', props: {}, slots: { header: 'a' } }))).nodes[0])
    expectInert((await parse(fence({ type: 'S', props: {}, slots: ['a'] }))).nodes[0])
  })

  it('validates a spec with a huge slots map without throwing', async () => {
    const slots = Object.fromEntries(Array.from({ length: 200_000 }, (_, i) => [`s${i}`, []]))
    // 200,000 slot visits stay within the budget only because each slot list is empty.
    expect((await parse(fence({ type: 'S', props: {}, slots }))).nodes[0][0]).toBe('json-render')
  })

  it('leaves specs with a malformed repeat as code blocks', async () => {
    // json-render passes `$item` to `joinStatePath`, which calls `startsWith` on it.
    const spec = (statePath: unknown) => ({
      root: 'list',
      state: { items: [{}] },
      elements: {
        list: { type: 'S', props: {}, repeat: { statePath: '/items' }, children: ['inner'] },
        inner: { type: 'S', props: {}, repeat: { statePath }, children: [] },
      },
    })
    expectInert((await parse(fence(spec({ $item: 1 })))).nodes[0])
    expectInert((await parse(fence(spec(null)))).nodes[0])
    expect((await parse(fence(spec({ $item: 'tags' })))).nodes[0][0]).toBe('json-render')
  })

  it('validates a heavily referenced element with a huge slots map quickly', async () => {
    // 5,000 references to one element with 200,000 empty slots would scan a billion slots per parse.
    const slots = Object.fromEntries(Array.from({ length: 200_000 }, (_, i) => [`s${i}`, []]))
    const spec = {
      root: 'r',
      elements: { r: { type: 'S', props: {}, children: Array(5000).fill('a') }, a: { type: 'S', props: {}, slots } },
    }
    const start = performance.now()
    expect((await parse(fence(spec))).nodes[0][0]).toBe('json-render')
    expect(performance.now() - start).toBeLessThan(5000)
  })

  it('counts repeated children once per item of the spec state', async () => {
    const repeat = (items: number) => ({
      root: 'outer',
      state: { items: Array.from({ length: items }, (_, i) => i) },
      elements: {
        outer: { type: 'S', props: {}, repeat: { statePath: '/items' }, children: ['inner'] },
        inner: { type: 'S', props: {}, repeat: { statePath: '/items' }, children: ['leaf'] },
        leaf: { type: 'T', props: {} },
      },
    })
    // Two nested repeats over 100 items render 1 + 100 + 10,000 elements.
    expectInert((await parse(fence(repeat(100)))).nodes[0])
    // Over 90 items they render 1 + 90 + 8,100.
    expect((await parse(fence(repeat(90)))).nodes[0][0]).toBe('json-render')
  })

  it('leaves specs with non-object elements as code blocks', async () => {
    // json-render reads `element.props` on each element it renders and throws on a string.
    expectInert((await parse(fence({ root: 'a', elements: { a: { type: 'A', children: ['b'] }, b: 'x' } }))).nodes[0])
    expectInert((await parse(fence({ root: 'a', elements: { a: { type: 'A' }, b: null } }))).nodes[0])
  })

  it('leaves malformed and non-spec fences as code blocks', async () => {
    for (const body of ['{"root": "card", "elements": {', '[1, 2]', '{"root": "missing", "elements": {}}', '"x"']) {
      expectInert((await parse(fence(body))).nodes[0])
    }
  })

  it('leaves a cyclic spec as a code block', async () => {
    const spec = {
      root: 'a',
      elements: {
        a: { type: 'Box', props: {}, children: ['b'] },
        b: { type: 'Box', props: {}, slots: { header: ['a'] } },
      },
    }
    expectInert((await parse(fence(spec))).nodes[0])
  })

  it('bounds the expanded size of specs that reuse elements', async () => {
    // 4^7 = 16384 components: over budget although the spec is under 1KB.
    expectInert((await parse(fence(fanOut(7, 4)))).nodes[0])
    // 2^12 = 4096 components and shared children without a cycle are fine.
    expect((await parse(fence(fanOut(12, 2)))).nodes[0][0]).toBe('json-render')
  })

  it('bounds the depth of the element tree', async () => {
    expectInert((await parse(fence(fanOut(101, 1)))).nodes[0])
    expect((await parse(fence(fanOut(100, 1)))).nodes[0][0]).toBe('json-render')
  })

  it('ignores missing and inherited element keys', async () => {
    const spec = {
      root: 'a',
      elements: { a: { type: 'Box', props: {}, children: ['missing', '__proto__', 'constructor'] } },
    }
    expect((await parse(fence(spec))).nodes[0][0]).toBe('json-render')
  })

  it('writes the node back as a json-render fence that parses to the same node', async () => {
    const doc = await parse(`Intro\n\n${fence({ type: 'Text', props: { text: 'a\n```\nb' } }, 'json-render')}`)
    const markdown = await renderMarkdown(doc)
    expect(markdown).toContain('```json-render\n{\n  "root": "root",')
    expect((await parse(markdown)).nodes).toEqual(doc.nodes)
  })
})
