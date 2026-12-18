import { describe, expect, it, vi } from 'vitest'
import { createMarkdownParser, defineComarkPlugin, parseMarkdown } from '../../src/index'
import security from '../../src/plugins/security'
import { textContent } from '../../src/utils/index.ts'
import { render, renderMarkdown } from 'comark/render'
import type { ElementNode, Node, MarkdownDocument } from '../../src/types'

const parseWithSecurity = (md: string, options: Parameters<typeof security>[0] = {}) =>
  parseMarkdown(md, { plugins: [security(options)] })

function makeTree(nodes: MarkdownDocument['nodes']): MarkdownDocument {
  return { nodes, frontmatter: {}, meta: {} }
}

async function runPlugin(tree: MarkdownDocument, options: Parameters<typeof security>[0] = {}) {
  const plugin = security(options)
  await plugin.post!({ tree, markdown: '', tokens: [], options: {} })
  return tree
}

function isElement(node: Node): node is ElementNode {
  return typeof node !== 'string' && node[0] !== null
}

function collectElements(nodes: Node[]): ElementNode[] {
  const elements: ElementNode[] = []

  for (const node of nodes) {
    if (!isElement(node)) continue
    elements.push(node)
    elements.push(...collectElements(node.slice(2) as Node[]))
  }

  return elements
}

function normalizeAttributeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^(:|v-bind:)/, '')
    .replace(/^(@|v-on:)/, 'on')
    .replace(/:/g, '')
}

function expectNoUnsafeStringProps(props: Record<string, unknown>) {
  for (const [key, value] of Object.entries(props)) {
    if (key === '$' || typeof value !== 'string') continue

    const normalized = normalizeAttributeName(key)
    expect(normalized.startsWith('on'), `${key} should be stripped`).toBe(false)

    if (normalized === 'href' || normalized === 'src' || normalized === 'xlinkhref') {
      const decoded = decodeURIComponent(value).toLowerCase()
      expect(decoded.includes('javascript:')).toBe(false)
      expect(decoded.startsWith('data:text')).toBe(false)
    }
  }
}

const xssMarkdown = `\
<!-- anchol link -->
[a](javascript://www.google.com%0Aprompt(1))
[a](JaVaScRiPt:alert(1))
[XSS](vbscript:alert(document.domain))
<javascript:prompt(document.cookie)>
[x](y '<style>')
<a href="jav&#x09;ascript:alert('XSS');">Click Me</a>

<!-- image -->

![](x){onerror=alert(1) onload="alert('XSS')" }
![a]("onerror="alert(1))
![](contenteditable/autofocus/onfocus=confirm('qwq')//)">
![XSS](data:text/html;base64,PHNjcmlwdD5hbGVydCgnWFNTJyk8L3NjcmlwdD4K)
<img src=x onerror=alert(1) onload="alert('XSS')" />
<img src=x onerror=alert(1)>">yep</a>
![XSS]("onerror="alert('XSS'))
![XSS](https://www.example.com/image.png"onload="alert('XSS'))
![onload](https://www.example.com/image.png"onload="alert('ImageOnLoad'))
![onerror]("onerror="alert('ImageOnError'))

<!-- iframe -->

:iframe{src=x onerror=alert(1) onload="alert('XSS')" }
<iframe src=x onerror=alert(1) onload="alert('XSS')" />
`.trim()

describe('security plugin — XSS payloads', () => {
  it('sanitizes generic XSS payloads', async () => {
    const tree = await parseWithSecurity(xssMarkdown)

    for (const element of collectElements(tree.nodes)) {
      expectNoUnsafeStringProps(element[1] as Record<string, unknown>)
    }
  })

  it('strips plain javascript: href from anchor elements', async () => {
    const tree = await parseWithSecurity(
      `\
<a href="javascript:alert(1)">this gets sanitized, yay!</a>
`.trim()
    )

    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    expect(anchor).toBeDefined()
    expect(anchor![1].href).toBeUndefined()
  })

  it('strips a javascript: href delivered as an array via YAML block-props (#367)', async () => {
    // Non-string YAML block-prop values round-trip through a `:`-prefixed
    // JSON-string attr that gets JSON.parsed back into a real array before
    // this plugin runs; validateProp must not skip URL validation just
    // because the value is no longer a plain string.
    const tree = await parseWithSecurity(`\
::a
---
href:
  - javascript:alert(1)
---
click
::`)

    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    expect(anchor).toBeDefined()
    expect(anchor![1].href).toBeUndefined()
    expect(anchor![1][':href']).toBeUndefined()
  })

  it('catches XSS payloads with HTML entities', async () => {
    const md = `\
## XSS payloads with HTML entities
<a href="jav&#x09;ascript:alert('XSS');">Click Me 1</a>
<a href="jav&#x0A;ascript:alert('XSS');">Click Me 2</a>
<a href="jav&#10;ascript:alert('XSS');">Click Me 3</a>
<a href="&#x09;javascript:alert('XSS');">Click Me 4</a>
`.trim()

    const tree = await parseWithSecurity(md)
    const anchors = collectElements(tree.nodes).filter((element) => element[0] === 'a')

    expect(anchors).toHaveLength(4)
    for (const anchor of anchors) {
      expect(anchor[1].href).toBeUndefined()
    }
  })

  it('blocks xlink:href on SVG anchor elements', async () => {
    const tree = await parseWithSecurity(
      `\
<svg viewBox="0 0 10 10">
  <a xlink:href="javascript:alert(1)">click</a>
</svg>
`.trim()
    )

    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    expect(anchor).toBeDefined()
    expect(anchor![1]['xlink:href']).toBeUndefined()
    expect(anchor![1].xlinkhref).toBeUndefined()
  })

  it('allows safe xlink:href values', async () => {
    const tree = await parseWithSecurity(
      `\
<svg viewBox="0 0 10 10">
  <a xlink:href="https://example.com">external</a>
  <a xlink:href="/relative/path">relative</a>
</svg>
`.trim()
    )

    const anchors = collectElements(tree.nodes).filter((element) => element[0] === 'a')
    expect(anchors).toHaveLength(2)
    expect(anchors[0]![1]['xlink:href']).toBe('https://example.com')
    expect(anchors[1]![1]['xlink:href']).toBe('/relative/path')
  })

  it('blocks data:text/html on iframe src', async () => {
    const tree = await parseWithSecurity(
      `\
<iframe src="data:text/html,<script>alert(1)</script>"></iframe>
`.trim()
    )

    const iframe = collectElements(tree.nodes).find((element) => element[0] === 'iframe')
    expect(iframe).toBeDefined()
    expect(iframe![1].src).toBeUndefined()
  })

  it('blocks data:text/html on anchor href', async () => {
    const tree = await parseWithSecurity(
      `\
<a href="data:text/html,<script>alert(1)</script>">click</a>
`.trim()
    )

    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    expect(anchor).toBeDefined()
    expect(anchor![1].href).toBeUndefined()
  })

  it('blocks a data:text/html URL with a space before its MIME type', async () => {
    const tree = await parseWithSecurity(
      `\
<a href="data: text/html,<script>alert(1)</script>">click</a>
<iframe src="data: text/html,<script>alert(1)</script>"></iframe>
`.trim()
    )

    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    const iframe = collectElements(tree.nodes).find((element) => element[0] === 'iframe')
    expect(anchor).toBeDefined()
    expect(anchor![1].href).toBeUndefined()
    expect(iframe).toBeDefined()
    expect(iframe![1].src).toBeUndefined()
  })

  it('blocks Vue directive-form event handlers and unsafe URLs', async () => {
    const tree = await parseWithSecurity(
      `\
<p>
  <img :onerror="alert(1)" :onload="alert(1)" v-bind:onerror="alert(1)">
  <button @click="alert(1)" v-on:click="alert(1)">click</button>
  <a :href="javascript:alert(1)" v-bind:href="javascript:alert(1)">link</a>
  <img :src="javascript:alert(1)" v-bind:src="data:text/html,<script>alert(1)</script>">
</p>
`.trim()
    )

    const imgElements = collectElements(tree.nodes).filter((element) => element[0] === 'img')
    const button = collectElements(tree.nodes).find((element) => element[0] === 'button')
    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')

    for (const img of imgElements) {
      expect(img[1].onerror ?? img[1][':onerror'] ?? img[1]['v-bind:onerror']).toBeUndefined()
      expect(img[1].onload ?? img[1][':onload']).toBeUndefined()
      expect(img[1].src ?? img[1][':src'] ?? img[1]['v-bind:src']).toBeUndefined()
    }

    expect(button?.[1].onclick ?? button?.[1]['@click'] ?? button?.[1]['v-on:click']).toBeUndefined()
    expect(anchor?.[1].href ?? anchor?.[1][':href'] ?? anchor?.[1]['v-bind:href']).toBeUndefined()
  })

  it('allows safe Vue directive-form href and src values', async () => {
    const tree = await parseWithSecurity(
      `\
<a :href="https://example.com">external</a>
<a v-bind:href="/relative/path">relative</a>
<img :src="https://example.com/image.png">
`.trim()
    )

    const anchors = collectElements(tree.nodes).filter((element) => element[0] === 'a')
    const img = collectElements(tree.nodes).find((element) => element[0] === 'img')

    expect(anchors[0]![1][':href']).toBe('https://example.com')
    expect(anchors[1]![1]['v-bind:href']).toBe('/relative/path')
    expect(img?.[1][':src']).toBe('https://example.com/image.png')
  })

  it('strips Vue directive-form unsafe attributes from parsed HTML', async () => {
    const tree = await parseWithSecurity(
      `\
<p>
  <img :src="x" :onerror="alert(1)">
  <a :href="javascript:alert(1)">click</a>
  <svg :onload="alert(1)"></svg>
</p>
`.trim()
    )

    const img = collectElements(tree.nodes).find((element) => element[0] === 'img')
    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    const svg = collectElements(tree.nodes).find((element) => element[0] === 'svg')

    expect(img?.[1].onerror ?? img?.[1][':onerror']).toBeUndefined()
    expect(anchor?.[1].href ?? anchor?.[1][':href']).toBeUndefined()
    expect(svg?.[1].onload ?? svg?.[1][':onload']).toBeUndefined()
  })

  it('strips v-bind directive-form unsafe attributes from parsed HTML', async () => {
    const tree = await parseWithSecurity(
      `\
<a v-bind:href="javascript:alert(1)">click</a>
`.trim()
    )

    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    expect(anchor).toBeDefined()
    expect(anchor![1].href ?? anchor![1]['v-bind:href']).toBeUndefined()
  })

  it('rejects JSON-quoted javascript: URLs in :href bindings', async () => {
    const tree = await parseWithSecurity(
      `\
::a{:href='"javascript:alert(1)"'}
click
::
`.trim()
    )

    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    expect(anchor).toBeDefined()
    expect(anchor![1].href).toBeUndefined()
    expect(anchor![1][':href']).toBeUndefined()
  })

  it('keeps JSON-quoted safe URLs in :href bindings', async () => {
    const tree = await parseWithSecurity(
      `\
::a{:href='"https://example.com"'}
click
::
`.trim()
    )

    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    expect(anchor).toBeDefined()
    expect(anchor![1][':href']).toBe('"https://example.com"')
  })

  it('blocks javascript: URLs smuggled through frontmatter bindings at render time', async () => {
    const md = `---
home: javascript:alert(1)
---

[Home](placeholder){:href="frontmatter.home"}`

    const tree = await parseWithSecurity(md)
    // Parse-time validation only sees the literal dot-path...
    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    expect(anchor).toBeDefined()
    // ...but the render-time hard floor drops the resolved unsafe URL.
    const html = await render(tree, { format: 'text/html', blockSeparator: '\n' })
    expect(html).not.toContain('javascript:')
  })

  it('blocks javascript: URLs bound from a non-URL frontmatter key to any URL prop', async () => {
    const md = `---
home: javascript:alert(1)
---

::my-card{:link="frontmatter.home" :image-url="frontmatter.home"}
::`

    const tree = await parseWithSecurity(md)
    // `home` is not a URL key, so frontmatter sanitizing keeps it...
    expect(tree.frontmatter.home).toBe('javascript:alert(1)')
    // ...and the render-time floor checks the same URL props as parse time.
    const html = await render(tree, { format: 'text/html', blockSeparator: '\n' })
    expect(html).not.toContain('javascript:')
  })

  it('strips framework HTML sink props from components', async () => {
    const tree = await parseWithSecurity(
      `\
::div{innerHTML="<img src=x onerror=alert(1)>"}
::

:span{:dangerouslySetInnerHTML='{"__html":"<img src=x onerror=alert(1)>"}'}
`.trim()
    )

    const div = collectElements(tree.nodes).find((element) => element[0] === 'div')
    const span = collectElements(tree.nodes).find((element) => element[0] === 'span')
    expect(div).toBeDefined()
    expect(div![1].innerHTML).toBeUndefined()
    expect(span).toBeDefined()
    expect(span![1][':dangerouslySetInnerHTML']).toBeUndefined()
  })
})

describe('security plugin — tag names', () => {
  it('drops an element whose tag is not a valid element name', async () => {
    const tree = makeTree([['img src=x onerror=alert(1)', { src: 'x' }, 'child'] as any])
    await runPlugin(tree, { blockedTags: ['script'] })
    expect(tree.nodes).toEqual([])
  })

  it('drops an element with a non-string tag', async () => {
    const tree = makeTree([[42, {}, 'child'] as any])
    await runPlugin(tree)
    expect(tree.nodes).toEqual([])
  })

  it('keeps a valid component tag', async () => {
    const tree = makeTree([['MyCard', { title: 'Hi' }, 'child']])
    await runPlugin(tree)
    expect(tree.nodes).toEqual([['MyCard', { title: 'Hi' }, 'child']])
  })
})

describe('security plugin — frontmatter', () => {
  const md = `---
title: Page
onclick: alert(1)
hero:
  ^onmouseover: alert(1)
  as: script
  is: script
links:
  - label: Docs
    to: /docs
  - label: Evil
    url: "javascript:alert(1)"
image:
  src: "data: text/html,<script>alert(1)</script>"
description: "javascript: tips and tricks"
---

# Page`

  it('strips unsafe keys, URLs and `as` or `is` values at any depth', async () => {
    const tree = await parseWithSecurity(md, { blockedTags: ['script'] })

    expect(tree.frontmatter).toEqual({
      title: 'Page',
      hero: {},
      links: [{ label: 'Docs', to: '/docs' }, { label: 'Evil' }],
      image: {},
      // Not a URL key: prose stays, as for props.
      description: 'javascript: tips and tricks',
    })
  })

  it('keeps non-string `tag` data but strips component options', async () => {
    const tree = await parseWithSecurity(
      '---\ntitle: Page\ntag: [vue, nuxt]\nicon:\n  extends:\n    template: "<b>x</b>"\n---\n'
    )

    expect(tree.frontmatter).toEqual({ title: 'Page', tag: ['vue', 'nuxt'] })
  })

  it('leaves frontmatter alone with `frontmatter: false`', async () => {
    const tree = await parseWithSecurity(md, { blockedTags: ['script'], frontmatter: false })

    expect(tree.frontmatter).toMatchObject({ onclick: 'alert(1)', hero: { as: 'script' } })
  })

  it('keeps data keys that only look like handlers or markup sinks', async () => {
    const tree = await parseWithSecurity(
      '---\nonline: true\none: 1\nonboarding: guide\nhtml: "<b>x</b>"\nbodyHtml: x\nsale:\n  onSale: true\n  onLoad: x\n  innerHTML: x\n---\n'
    )

    expect(tree.frontmatter).toEqual({
      online: true,
      one: 1,
      onboarding: 'guide',
      html: '<b>x</b>',
      bodyHtml: 'x',
      sale: { onSale: true },
    })
  })

  it('checks a shared array under its URL key too', async () => {
    const shared = ['javascript:alert(1)']
    const setFrontmatter = defineComarkPlugin(() => ({
      name: 'set-frontmatter',
      pre(state) {
        state.frontmatter = { tags: shared, links: shared }
      },
    }))
    const tree = await parseMarkdown('hi', { plugins: [setFrontmatter(), security()] })

    expect(tree.frontmatter).toEqual({ tags: [], links: [] })
  })

  it('rejects aliased YAML frontmatter instead of sharing arrays', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tree = await parseWithSecurity(`---\ntags: &x\n  - "javascript:alert(1)"\nlinks: *x\n---\n`)
    warn.mockRestore()

    expect(tree.frontmatter).toEqual({})
  })
})

describe('security plugin — component props beyond href/src', () => {
  const untrusted = {
    blockedTags: ['script', 'iframe', 'embed', 'form', 'base', 'meta', 'link', 'style'],
    allowDataImages: false,
  }

  it('strips a javascript: URL from a `to` prop', async () => {
    const tree = await parseWithSecurity('::callout{to="javascript:alert(1)"}\nclick\n::', untrusted)
    expect(tree.nodes).toEqual([['callout', {}, 'click']])
  })

  it('sanitizes bound arrays recursively and drops *-html props', async () => {
    const tree = await parseWithSecurity(
      `::u-button{:links='[{"to":"javascript:alert(3)","label":"Docs","onClick":"alert(5)","descriptionHtml":"<img src=x onerror=alert(6)>"},{"to":"/docs","label":"Safe"}]' label-html="<img src=x onerror=alert(4)>" label="Go"}\n::`,
      untrusted
    )
    expect(tree.nodes).toEqual([
      [
        'u-button',
        {
          ':links': [{ label: 'Docs' }, { to: '/docs', label: 'Safe' }],
          label: 'Go',
        },
      ],
    ])
  })

  it('sanitizes JSON bindings that reach the tree as strings (raw HTML)', async () => {
    const tree = await parseWithSecurity(
      `<u-page-links :links='[{"to":"javascript:alert(1)","label":"x"}]'></u-page-links>`,
      untrusted
    )
    const [element] = collectElements(tree.nodes).filter((node) => node[0] === 'u-page-links')
    expect(JSON.parse(element![1][':links'] as string)).toEqual([{ label: 'x' }])
  })

  it('removes SVG animation targeting href', async () => {
    const tree = await parseWithSecurity(
      `<svg><a><animate attributeName="href" values="javascript:alert(7)"/><set attributeName="xlink:href" to="javascript:alert(8)"/><text x="0" y="20">click</text></a></svg>`,
      untrusted
    )
    const animations = collectElements(tree.nodes).filter((node) => node[0] === 'animate' || node[0] === 'set')
    expect(animations).toHaveLength(2)
    for (const [, props] of animations) {
      expect(props).not.toHaveProperty('attributename')
      expect(props).not.toHaveProperty('to')
    }
  })

  it('strips Vue `.prop` / `^attr` prefixed props from YAML props', async () => {
    const tree = await parseWithSecurity(
      `::comp
---
.innerHTML: <img src=x onerror=alert(1)>
^onclick: alert(1)
^href: javascript:alert(2)
.title: kept
---
::`,
      untrusted
    )
    expect(tree.nodes).toEqual([['comp', { '.title': 'kept' }]])
  })

  it('keeps ordinary content and safe URLs', async () => {
    const tree = await parseWithSecurity(
      `::card{title="JavaScript: the good parts" description="vbscript: a history" to="https://nuxt.com/docs" :links='[{"label":"JavaScript: intro","to":"/docs#intro"},{"to":"mailto:hi@nuxt.com"}]'}
![logo](data:image/png;base64,abc)
::

<svg><animate attributeName="opacity" values="0;1" dur="1s"/></svg>`,
      { allowDataImages: true }
    )
    const [card] = collectElements(tree.nodes).filter((node) => node[0] === 'card')
    expect(card![1]).toEqual({
      title: 'JavaScript: the good parts',
      description: 'vbscript: a history',
      to: 'https://nuxt.com/docs',
      ':links': [{ label: 'JavaScript: intro', to: '/docs#intro' }, { to: 'mailto:hi@nuxt.com' }],
    })
    const [img] = collectElements(tree.nodes).filter((node) => node[0] === 'img')
    expect(img![1].src).toBe('data:image/png;base64,abc')
    const [animate] = collectElements(tree.nodes).filter((node) => node[0] === 'animate')
    expect(animate![1]).toMatchObject({ attributename: 'opacity', values: '0;1' })
  })
})

describe('security plugin — event handler names', () => {
  it('strips DOM event handlers in every form and keeps other on* props', async () => {
    const tree = await parseWithSecurity(
      '<span onclick="x" ontouchstart="x" onfinish="x" onwebkitanimationend="x" online="y" onfoo="y" onMsgId="y">t</span>\n\n' +
        ':span[x]{@click.once="x" v-on:mouseover="x" ^onclick="x" on-select="x" onMozFullscreenChange="x" onBoarding="y"}'
    )

    expect(tree.nodes).toEqual([
      ['span', { $: { html: 1, block: 0 }, online: 'y', onfoo: 'y', onmsgid: 'y' }, 't'],
      ['span', { onBoarding: 'y' }, 'x'],
    ])
  })

  it('still drops *-html component props', async () => {
    const tree = await parseWithSecurity('::card{label-html="<b>x</b>" description-html="y" title="z"}\n::')

    expect(tree.nodes).toEqual([['card', { title: 'z' }]])
  })
})

describe('security plugin — blockedTags', () => {
  it('removes a blocked tag', async () => {
    const tree = makeTree([
      ['script', {}, 'evil()'],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { blockedTags: ['script'] })
    expect(tree.nodes).toHaveLength(1)
    expect((tree.nodes[0] as [string, any])[0]).toBe('p')
  })

  it('removes nested blocked tags', async () => {
    const tree = makeTree([['div', {}, ['script', {}, 'evil()'], ['p', {}, 'safe']]])
    await runPlugin(tree, { blockedTags: ['script'] })
    const div = tree.nodes[0] as [string, any, ...any[]]
    expect(div).toHaveLength(3) // tag, attrs, p
    expect((div[2] as [string, any])[0]).toBe('p')
  })

  it('removes multiple different blocked tags', async () => {
    const tree = makeTree([
      ['script', {}, 'evil()'],
      ['iframe', {}, ''],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { blockedTags: ['script', 'iframe'] })
    expect(tree.nodes).toHaveLength(1)
  })

  it('keeps all tags when blockedTags is empty', async () => {
    const tree = makeTree([
      ['script', {}, 'evil()'],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { blockedTags: [] })
    expect(tree.nodes).toHaveLength(2)
  })

  it('uses empty blockedTags by default', async () => {
    const tree = makeTree([['p', {}, 'hello']])
    await runPlugin(tree)
    expect(tree.nodes).toHaveLength(1)
  })

  it('drops uppercase variant of a tag in blockedTags', async () => {
    const tree = makeTree([
      ['SCRIPT', {}, 'evil()'],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { blockedTags: ['script'] })
    expect(tree.nodes).toHaveLength(1)
    expect((tree.nodes[0] as [string, any])[0]).toBe('p')
  })

  it('drops mixed-case ScRipt when script is blocked', async () => {
    const tree = makeTree([
      ['ScRipt', {}, 'evil()'],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { blockedTags: ['script'] })
    expect(tree.nodes).toHaveLength(1)
  })

  it('drops uppercase IFRAME when iframe is blocked', async () => {
    const tree = makeTree([
      ['IFRAME', { src: 'https://evil.com' }],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { blockedTags: ['iframe'] })
    expect(tree.nodes).toHaveLength(1)
  })

  it('drops nested mixed-case tag', async () => {
    const tree = makeTree([['div', {}, ['SCRIPT', {}, 'evil()'], ['p', {}, 'safe']]])
    await runPlugin(tree, { blockedTags: ['script'] })
    const div = tree.nodes[0] as [string, any, ...any[]]
    expect(div).toHaveLength(3) // tag, attrs, p
    expect((div[2] as [string, any])[0]).toBe('p')
  })
})

describe('security plugin — allowedTags', () => {
  it('removes all other tags', async () => {
    const tree = makeTree([
      ['script', {}, 'evil()'],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { allowedTags: ['p'] })
    expect(tree.nodes).toHaveLength(1)
    expect((tree.nodes[0] as [string, any])[0]).toBe('p')
  })

  it('text content for all other tags', async () => {
    const tree = makeTree([
      ['code', {}, 'evil()'],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { allowedTags: ['p'], tagFallback: (e) => textContent(e) })
    expect(tree.nodes).toHaveLength(2)
    expect(tree.nodes[0] as [string, any]).toBe('evil()')
    expect((tree.nodes[1] as [string, any])[0]).toBe('p')
  })

  it('raw content all other tags', async () => {
    const tree = makeTree([
      ['code', {}, 'evil()'],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { allowedTags: ['p'], tagFallback: async (e) => await renderMarkdown({ nodes: [e] }) })
    expect(tree.nodes).toHaveLength(2)
    expect(tree.nodes[0] as [string, any]).toBe('`evil()`')
    expect((tree.nodes[1] as [string, any])[0]).toBe('p')
  })
})

describe('security plugin — as prop', () => {
  it('removes an element whose as names a blocked tag', async () => {
    const tree = makeTree([
      ['span', { as: 'Script' }, 'x'],
      ['p', {}, 'safe'],
    ])
    await runPlugin(tree, { blockedTags: ['script'] })
    expect(tree.nodes).toEqual([['p', {}, 'safe']])
  })

  it('removes an element whose as names a tag outside allowedTags', async () => {
    const tree = makeTree([['span', { as: 'AdminPanel' }, 'x']])
    await runPlugin(tree, { allowedTags: ['span'] })
    expect(tree.nodes).toEqual([])
  })

  it('passes the element to tagFallback when as names a blocked tag', async () => {
    const tree = makeTree([['span', { as: 'AdminPanel' }, 'x']])
    await runPlugin(tree, { blockedTags: ['adminpanel'], tagFallback: (e) => textContent(e) })
    expect(tree.nodes).toEqual(['x'])
  })

  it('still checks the element tag, which renderers fall back to', async () => {
    const tree = makeTree([['iframe', { as: 'Badge' }]])
    await runPlugin(tree, { blockedTags: ['iframe'] })
    expect(tree.nodes).toEqual([])
  })

  it('keeps as when the element and the named tag are allowed', async () => {
    const tree = makeTree([['span', { as: 'Badge' }, 'x']])
    await runPlugin(tree, { allowedTags: ['span', 'badge'] })
    const el = tree.nodes[0] as [string, any]
    expect(el[1].as).toBe('Badge')
  })

  it('keeps as when no tag filters are configured', async () => {
    const tree = makeTree([['span', { as: 'Badge' }, 'x']])
    await runPlugin(tree)
    const el = tree.nodes[0] as [string, any]
    expect(el[1].as).toBe('Badge')
  })

  it('checks is like as', async () => {
    const tree = makeTree([['span', { is: 'script' }, 'x']])
    await runPlugin(tree, { blockedTags: ['script'] })
    expect(tree.nodes).toEqual([])
  })

  it('strips every bound as or is, even one naming an allowed tag', async () => {
    const tree = makeTree([
      ['span', { ':as': '"section"', 'v-bind:is': '"section"' }, 'x'],
      ['span', { ':as': 'frontmatter.tag', 'v-bind:as': 'props.tag' }, 'x'],
    ])
    await runPlugin(tree)
    expect((tree.nodes[0] as [string, any])[1]).toEqual({})
    expect((tree.nodes[1] as [string, any])[1]).toEqual({})
  })

  it('strips an object binding that can set as or is, and keeps one that cannot', async () => {
    const tree = makeTree([
      ['span', { 'v-bind': '{"as":"AdminPanel"}' }, 'x'],
      ['span', { ':': { is: 'AdminPanel' } }, 'x'],
      ['span', { 'v-bind': 'frontmatter.props' }, 'x'],
      ['span', { 'v-bind': '{"title":"ok"}' }, 'x'],
    ])
    await runPlugin(tree)
    expect(tree.nodes.map((node) => (node as [string, any])[1])).toEqual([{}, {}, {}, { 'v-bind': '{"title":"ok"}' }])
  })

  it('strips an as or is that is not a plain tag name', async () => {
    const tree = makeTree([
      ['span', { as: 'my component' }, 'x'],
      ['span', { as: '<script>' }, 'x'],
      ['span', { is: 'a.b' }, 'x'],
      ['span', { as: '' }, 'x'],
      ['span', { as: 'My_Card-2' }, 'x'],
    ])
    await runPlugin(tree)
    expect(tree.nodes.map((node) => (node as [string, any])[1])).toEqual([{}, {}, {}, {}, { as: 'My_Card-2' }])
  })

  it('strips case and prefix variants that renderers would not read as as', async () => {
    const tree = makeTree([['span', { AS: 'section', '.is': 'section', '^as': 'section' }, 'x']])
    await runPlugin(tree)
    expect((tree.nodes[0] as [string, any])[1]).toEqual({})
  })

  it('validates props against the named tag: as="object" drops them all', async () => {
    const tree = makeTree([['span', { as: 'object', data: '/x' }, 'x']])
    await runPlugin(tree)
    const el = tree.nodes[0] as [string, any]
    expect(el[1]).toEqual({})
  })
})

describe('security plugin — component-like values', () => {
  it('strips an object as or is or tag', async () => {
    const tree = makeTree([
      ['span', { ':as': '{"template":"<b>x</b>"}' }, 'x'],
      ['span', { ':is': '{"label":"a"}' }, 'x'],
      ['span', { tag: { name: 'a' } }, 'x'],
    ])
    await runPlugin(tree)
    for (const node of tree.nodes) {
      const el = node as [string, any]
      expect(el[1]).toEqual({})
    }
  })

  it('strips an array, number or boolean as or is', async () => {
    const tree = makeTree([
      ['span', { ':as': '["section"]', ':is': '5' }, 'x'],
      ['span', { ':as': 'true', is: ['section'] }, 'x'],
    ])
    await runPlugin(tree)
    expect((tree.nodes[0] as [string, any])[1]).toEqual({})
    expect((tree.nodes[1] as [string, any])[1]).toEqual({})
  })

  it('keeps a string as, and an array, number or boolean tag', async () => {
    const tree = makeTree([
      ['span', { ':tag': '["hello","world"]' }, 'x'],
      ['span', { as: 'section', ':tag': '5' }, 'x'],
    ])
    await runPlugin(tree)
    expect((tree.nodes[0] as [string, any])[1]).toEqual({ ':tag': '["hello","world"]' })
    expect((tree.nodes[1] as [string, any])[1]).toEqual({ as: 'section', ':tag': '5' })
  })

  it('strips an as or is that is not a plain tag name or names a tag that runs code', async () => {
    const tree = makeTree([
      ['span', { as: 'img src=x onerror=alert(1)' }, 'x'],
      ['span', { as: 'iframe', is: 'SCRIPT' }, 'x'],
      ['span', { as: 'section', is: 'prose-field' }, 'x'],
    ])
    await runPlugin(tree)
    expect((tree.nodes[0] as [string, any])[1]).toEqual({})
    expect((tree.nodes[1] as [string, any])[1]).toEqual({})
    expect((tree.nodes[2] as [string, any])[1]).toEqual({ as: 'section', is: 'prose-field' })
  })

  it('strips a forged VNode at any depth', async () => {
    const tree = makeTree([
      ['span', { ':icon': '{"__v_isVNode":true,"type":"script","shapeFlag":1}' }, 'x'],
      ['span', { ':config': '{"label":"a","icon":{"__v_isVNode":true,"type":"script"}}' }, 'x'],
    ])
    await runPlugin(tree, { blockedTags: ['script'] })
    expect((tree.nodes[0] as [string, any])[1]).toEqual({})
    expect((tree.nodes[1] as [string, any])[1]).toEqual({ ':config': '{"label":"a"}' })
  })

  it("strips the VNode marker from an element's own attributes", async () => {
    const tree = makeTree([
      ['wrapper', { ':__v_isVNode': 'true', type: 'script', ':shapeFlag': '9' }],
      ['wrapper', { __v_isVNode: true, 'v-bind:__v_isVNode': 'true', title: 'a' }],
    ])
    await runPlugin(tree)
    expect((tree.nodes[0] as [string, any])[1]).toEqual({ type: 'script', ':shapeFlag': '9' })
    expect((tree.nodes[1] as [string, any])[1]).toEqual({ title: 'a' })
  })

  it('strips a bound object carrying component options', async () => {
    const tree = makeTree([
      ['span', { ':icon': '{"extends":{"template":"<b>x</b>"}}' }, 'x'],
      ['span', { ':config': '{"setup":1}' }, 'x'],
      ['span', { ':config': '{"mixins":[]}' }, 'x'],
    ])
    await runPlugin(tree)
    for (const node of tree.nodes) {
      const el = node as [string, any]
      expect(el[1]).toEqual({})
    }
  })

  it('strips only the nested object carrying component options, like other nested checks', async () => {
    const tree = makeTree([
      ['span', { ':items': '[{"label":"a"},{"render":"x"}]' }, 'x'],
      ['span', { ':config': '{"label":"a","icon":{"template":"x"}}' }, 'x'],
    ])
    await runPlugin(tree)
    expect((tree.nodes[0] as [string, any])[1]).toEqual({ ':items': '[{"label":"a"}]' })
    expect((tree.nodes[1] as [string, any])[1]).toEqual({ ':config': '{"label":"a"}' })
  })

  it('strips component options from frontmatter, in arrays too', async () => {
    const tree: MarkdownDocument = {
      nodes: [],
      frontmatter: { icon: { extends: { template: 'x' } }, items: [{ label: 'a' }, { render: 'x' }], name: 'ok' },
      meta: {},
    }
    await runPlugin(tree)
    expect(tree.frontmatter).toEqual({ items: [{ label: 'a' }], name: 'ok' })
  })

  it('keeps data-valued bound props', async () => {
    const tree = makeTree([['span', { ':items': '[{"label":"a"}]', ':options': '{"k":"v"}' }, 'x']])
    await runPlugin(tree)
    const el = tree.nodes[0] as [string, any]
    expect(el[1]).toEqual({ ':items': '[{"label":"a"}]', ':options': '{"k":"v"}' })
  })
})

describe('security plugin — prop sanitization', () => {
  it('strips event handler props', async () => {
    const tree = makeTree([['div', { onclick: 'evil()', class: 'safe' }]])
    await runPlugin(tree)
    const el = tree.nodes[0] as [string, any]
    expect(el[1]).not.toHaveProperty('onclick')
    expect(el[1]).toHaveProperty('class', 'safe')
  })

  it('strips unsafe href', async () => {
    const tree = makeTree([['a', { href: 'javascript:alert(1)', class: 'link' }]])
    await runPlugin(tree)
    const el = tree.nodes[0] as [string, any]
    expect(el[1]).not.toHaveProperty('href')
    expect(el[1]).toHaveProperty('class', 'link')
  })

  it('keeps safe href', async () => {
    const tree = makeTree([['a', { href: 'https://example.com' }]])
    await runPlugin(tree)
    const el = tree.nodes[0] as [string, any]
    expect(el[1]).toHaveProperty('href', 'https://example.com')
  })

  it('keeps a prop whose value is the boolean `false` (#367)', async () => {
    const tree = makeTree([['comp', { enabled: false, count: 3 }]])
    await runPlugin(tree)
    const el = tree.nodes[0] as [string, any]
    expect(el[1]).toEqual({ enabled: false, count: 3 })
  })

  it('keeps a `false` prop alongside a genuinely unsafe attribute, stripping only the unsafe one', async () => {
    const tree = makeTree([['comp', { enabled: false, onclick: 'evil()' }]])
    await runPlugin(tree)
    const el = tree.nodes[0] as [string, any]
    expect(el[1]).toEqual({ enabled: false })
  })

  it('leaves string nodes untouched', async () => {
    const tree = makeTree([['p', {}, 'hello']])
    await runPlugin(tree)
    const el = tree.nodes[0] as [string, any, ...any[]]
    expect(el[2]).toBe('hello')
  })

  it('leaves comment nodes untouched', async () => {
    const commentNode: [null, {}, string] = [null, {}, 'comment text']
    const tree = makeTree([commentNode])
    await runPlugin(tree)
    expect(tree.nodes[0]).toEqual([null, {}, 'comment text'])
  })

  it('drops a comment node whose body is not a string', async () => {
    // A plugin can produce `[null, {}, ...children]`; the serializer must find a string.
    const commentNode = [null, {}, ['img', { src: 'x', onerror: 'alert(1)' }]] as unknown as Node
    const tree = makeTree([commentNode])
    await runPlugin(tree)
    expect(tree.nodes[0]).toEqual([null, {}, ''])
  })

  it('drops extra children of a comment node', async () => {
    const commentNode = [null, {}, 'body', 'extra'] as unknown as Node
    const tree = makeTree([commentNode])
    await runPlugin(tree)
    expect(tree.nodes[0]).toEqual([null, {}, 'body'])
  })

  it('does not modify elements with no props', async () => {
    const tree = makeTree([['p', {}]])
    await runPlugin(tree)
    expect(tree.nodes).toHaveLength(1)
    expect((tree.nodes[0] as [string, any])[1]).toEqual({})
  })

  it('sanitizes props on nested elements', async () => {
    const tree = makeTree([['div', {}, ['a', { href: 'javascript:evil()' }, 'click']]])
    await runPlugin(tree)
    const div = tree.nodes[0] as [string, any, ...any[]]
    const a = div[2] as [string, any]
    expect(a[1]).not.toHaveProperty('href')
  })
})

describe('security plugin — allowedLinkPrefixes', () => {
  it('strips href that does not match allowed prefix', async () => {
    const tree = makeTree([['a', { href: 'https://evil.com/page' }]])
    await runPlugin(tree, { allowedLinkPrefixes: ['https://myapp.com'] })
    expect((tree.nodes[0] as [string, any])[1]).not.toHaveProperty('href')
  })

  it('keeps href that matches allowed prefix', async () => {
    const tree = makeTree([['a', { href: 'https://myapp.com/page' }]])
    await runPlugin(tree, { allowedLinkPrefixes: ['https://myapp.com'] })
    expect((tree.nodes[0] as [string, any])[1]).toHaveProperty('href', 'https://myapp.com/page')
  })

  it('rewrites disallowed href to defaultOrigin', async () => {
    const tree = makeTree([['a', { href: 'https://evil.com/page' }]])
    await runPlugin(tree, {
      allowedLinkPrefixes: ['https://myapp.com'],
      defaultOrigin: 'https://myapp.com',
    })
    const href = (tree.nodes[0] as [string, any])[1].href as string
    expect(href).toMatch(/^https:\/\/myapp\.com/)
  })

  it('always keeps relative hrefs', async () => {
    const tree = makeTree([['a', { href: '/about' }]])
    await runPlugin(tree, { allowedLinkPrefixes: ['https://myapp.com'] })
    expect((tree.nodes[0] as [string, any])[1]).toHaveProperty('href', '/about')
  })
})

describe('security plugin — allowedImagePrefixes', () => {
  it('strips src that does not match allowed prefix', async () => {
    const tree = makeTree([['img', { src: 'https://tracker.evil.com/px.gif', alt: 'x' }]])
    await runPlugin(tree, { allowedImagePrefixes: ['https://cdn.myapp.com'] })
    expect((tree.nodes[0] as [string, any])[1]).not.toHaveProperty('src')
    expect((tree.nodes[0] as [string, any])[1]).toHaveProperty('alt', 'x')
  })

  it('keeps src that matches allowed prefix', async () => {
    const tree = makeTree([['img', { src: 'https://cdn.myapp.com/logo.png' }]])
    await runPlugin(tree, { allowedImagePrefixes: ['https://cdn.myapp.com'] })
    expect((tree.nodes[0] as [string, any])[1]).toHaveProperty('src', 'https://cdn.myapp.com/logo.png')
  })

  it('rewrites disallowed src to defaultOrigin', async () => {
    const tree = makeTree([['img', { src: 'https://evil.com/tracker.gif' }]])
    await runPlugin(tree, {
      allowedImagePrefixes: ['https://cdn.myapp.com'],
      defaultOrigin: 'https://cdn.myapp.com',
    })
    const src = (tree.nodes[0] as [string, any])[1].src as string
    expect(src).toMatch(/^https:\/\/cdn\.myapp\.com/)
  })
})

describe('security plugin — allowedProtocols', () => {
  it('strips href with disallowed protocol', async () => {
    const tree = makeTree([['a', { href: 'http://example.com' }]])
    await runPlugin(tree, { allowedProtocols: ['https'] })
    expect((tree.nodes[0] as [string, any])[1]).not.toHaveProperty('href')
  })

  it('keeps href with allowed protocol', async () => {
    const tree = makeTree([['a', { href: 'https://example.com' }]])
    await runPlugin(tree, { allowedProtocols: ['https'] })
    expect((tree.nodes[0] as [string, any])[1]).toHaveProperty('href', 'https://example.com')
  })

  it('always blocks javascript: regardless of allowedProtocols', async () => {
    const tree = makeTree([['a', { href: 'javascript:alert(1)' }]])
    await runPlugin(tree, { allowedProtocols: ['*'] })
    expect((tree.nodes[0] as [string, any])[1]).not.toHaveProperty('href')
  })
})

describe('security plugin — allowDataImages', () => {
  it('allows data: src by default', async () => {
    const tree = makeTree([['img', { src: 'data:image/png;base64,abc' }]])
    await runPlugin(tree)
    expect((tree.nodes[0] as [string, any])[1]).toHaveProperty('src')
  })

  it('strips data: src when allowDataImages is false', async () => {
    const tree = makeTree([['img', { src: 'data:image/png;base64,abc' }]])
    await runPlugin(tree, { allowDataImages: false })
    expect((tree.nodes[0] as [string, any])[1]).not.toHaveProperty('src')
  })

  it('data:text/* hrefs are always stripped regardless of allowDataImages', async () => {
    const tree = makeTree([['a', { href: 'data:text/html,<script>evil()</script>' }]])
    await runPlugin(tree, { allowDataImages: true })
    expect((tree.nodes[0] as [string, any])[1]).not.toHaveProperty('href')
  })

  it('keeps a raster data image on img but strips SVG and non-image types', async () => {
    const tree = await parseWithSecurity(
      '<img src="data:image/png;base64,abc">\n\n<img src="data:image/svg+xml,<svg/>">\n\n<img src="data:text/html,<script>evil()</script>">'
    )
    const imgs = collectElements(tree.nodes).filter((node) => node[0] === 'img')
    expect(imgs[0][1]).toHaveProperty('src', 'data:image/png;base64,abc')
    expect(imgs[1][1]).not.toHaveProperty('src')
    expect(imgs[2][1]).not.toHaveProperty('src')
  })

  it('strips any data: URL from iframe and embed src, raster included', async () => {
    const tree = await parseWithSecurity(
      '<iframe src="data:image/svg+xml;base64,PHN2Zy8+"></iframe>\n\n<embed src="data:image/png;base64,abc">'
    )
    for (const [tag, props] of collectElements(tree.nodes).filter(
      (node) => node[0] === 'iframe' || node[0] === 'embed'
    )) {
      expect(props, tag).not.toHaveProperty('src')
    }
  })

  it('keeps a :src binding to a raster data image on img, strips it on a frame', async () => {
    const markdown =
      '---\ncover: "data:image/png;base64,abc"\n---\n\n<img :src="frontmatter.cover">\n\n<iframe :src="frontmatter.cover"></iframe>'
    const tree = await parseWithSecurity(markdown)
    const img = collectElements(tree.nodes).find((node) => node[0] === 'img')!
    const iframe = collectElements(tree.nodes).find((node) => node[0] === 'iframe')!
    expect(img[1]).toHaveProperty(':src', 'frontmatter.cover')
    expect(iframe[1]).not.toHaveProperty(':src')
  })

  it('strips a :href binding to a data image', async () => {
    const tree = await parseWithSecurity(
      '---\nlogo: "data:image/png;base64,abc"\n---\n\n<a :href="frontmatter.logo">x</a>'
    )
    const anchor = collectElements(tree.nodes).find((node) => node[0] === 'a')!
    expect(anchor[1]).not.toHaveProperty(':href')
  })

  it('keeps an SVG data image with dataImageTypes, still strips it from a link', async () => {
    const svg = 'data:image/svg+xml;base64,PHN2Zy8+'
    const markdown = `<img src="${svg}">\n\n<img srcset="${svg} 1x">\n\n<a href="${svg}">chart</a>`
    const dataImageTypes = ['image/png', 'image/svg+xml']

    const tree = await parseWithSecurity(markdown, { dataImageTypes })
    const elements = collectElements(tree.nodes)
    expect(elements.filter((node) => node[0] === 'img').map((node) => node[1])).toEqual([
      expect.objectContaining({ src: svg }),
      expect.objectContaining({ srcset: `${svg} 1x` }),
    ])
    expect(elements.find((node) => node[0] === 'a')![1]).not.toHaveProperty('href')

    const strict = collectElements((await parseWithSecurity(markdown)).nodes).filter((node) => node[0] === 'img')
    expect(strict[0][1]).not.toHaveProperty('src')
    expect(strict[1][1]).not.toHaveProperty('srcset')
  })
})

describe('security plugin — bound prop values', () => {
  const props = (tree: MarkdownDocument, index = 0) => (tree.nodes[index] as [string, any])[1]

  it('removes a :href binding to frontmatter outside allowedLinkPrefixes', async () => {
    const tree = makeTree([['a', { ':href': 'frontmatter.y' }, 'x']])
    tree.frontmatter = { y: 'https://evil.example' }
    await runPlugin(tree, { allowedLinkPrefixes: ['https://good.example'] })
    expect(props(tree)).not.toHaveProperty(':href')
  })

  it('keeps a :href binding to frontmatter inside allowedLinkPrefixes', async () => {
    const tree = makeTree([['a', { ':href': 'frontmatter.y' }, 'x']])
    tree.frontmatter = { y: 'https://good.example/page' }
    await runPlugin(tree, { allowedLinkPrefixes: ['https://good.example'] })
    expect(props(tree)).toHaveProperty(':href', 'frontmatter.y')
  })

  it('removes a :href binding whose frontmatter value is an unsafe array (#367)', async () => {
    const tree = makeTree([['a', { ':href': 'frontmatter.x' }, 'x']])
    tree.frontmatter = { x: ['javascript:alert(1)'] }
    await runPlugin(tree)
    expect(props(tree)).not.toHaveProperty(':href')
  })

  it('drops a binding that would only be safe after a defaultOrigin rewrite', async () => {
    const tree = makeTree([['a', { ':href': 'frontmatter.y' }, 'x']])
    tree.frontmatter = { y: 'https://evil.example' }
    await runPlugin(tree, { allowedLinkPrefixes: ['https://good.example'], defaultOrigin: 'https://good.example' })
    expect(props(tree)).not.toHaveProperty(':href')
  })

  it('removes a v-bind:href binding to a disallowed value', async () => {
    const tree = makeTree([['a', { 'v-bind:href': 'frontmatter.y' }, 'x']])
    tree.frontmatter = { y: 'https://evil.example' }
    await runPlugin(tree, { allowedLinkPrefixes: ['https://good.example'] })
    expect(props(tree)).not.toHaveProperty('v-bind:href')
  })

  it('removes a :srcset binding with a disallowed candidate', async () => {
    const tree = makeTree([['img', { ':srcset': 'frontmatter.s' }]])
    tree.frontmatter = { s: 'https://evil.example/a.png 1x' }
    await runPlugin(tree, { allowedImagePrefixes: ['https://cdn.good.example'] })
    expect(props(tree)).not.toHaveProperty(':srcset')
  })

  it('removes a :style binding that loads a disallowed URL', async () => {
    const tree = makeTree([['div', { ':style': 'frontmatter.s' }, 'x']])
    tree.frontmatter = { s: 'background:url(https://evil.example/x.png)' }
    await runPlugin(tree, { allowedImagePrefixes: ['https://cdn.good.example'] })
    expect(props(tree)).not.toHaveProperty(':style')
  })

  it('removes a :style binding to an array whose nested URL is disallowed', async () => {
    const tree = makeTree([['div', { ':style': 'frontmatter.s' }, 'x']])
    tree.frontmatter = { s: [{ backgroundImage: 'url(https://evil.example/x.png)' }] }
    await runPlugin(tree, { allowedImagePrefixes: ['https://cdn.good.example'] })
    expect(props(tree)).not.toHaveProperty(':style')
  })

  it('keeps a :style binding to an array whose nested URL is allowed', async () => {
    const tree = makeTree([['div', { ':style': 'frontmatter.s' }, 'x']])
    tree.frontmatter = { s: [{ backgroundImage: 'url(https://cdn.good.example/x.png)' }] }
    await runPlugin(tree, { allowedImagePrefixes: ['https://cdn.good.example'] })
    expect(props(tree)).toHaveProperty(':style', 'frontmatter.s')
  })

  it('leaves a binding to renderer-only data to the render-time floor', async () => {
    const tree = makeTree([['a', { ':href': 'data.x' }, 'x']])
    await runPlugin(tree, { allowedLinkPrefixes: ['https://good.example'] })
    expect(props(tree)).toHaveProperty(':href', 'data.x')
  })

  it('removes a raw-HTML :href binding to an unsafe frontmatter array end-to-end', async () => {
    const tree = await parseWithSecurity(`---\nx: ['javascript:alert(1)']\n---\n\n<a :href="frontmatter.x">raw</a>`)
    const anchor = collectElements(tree.nodes).find((element) => element[0] === 'a')
    expect(anchor).toBeDefined()
    expect(anchor![1][':href']).toBeUndefined()
  })

  it('removes a :to binding to a route object outside allowedLinkPrefixes', async () => {
    const tree = makeTree([['a', { ':to': 'frontmatter.route' }, 'x']])
    tree.frontmatter = { route: { path: 'https://evil.example' } }
    await runPlugin(tree, { allowedLinkPrefixes: ['https://good.example'] })
    expect(props(tree)).not.toHaveProperty(':to')
  })

  it('keeps a :to binding to a relative route object', async () => {
    const tree = makeTree([['a', { ':to': 'frontmatter.route' }, 'x']])
    tree.frontmatter = { route: { path: '/docs' } }
    await runPlugin(tree, { allowedLinkPrefixes: ['https://good.example'] })
    expect(props(tree)).toHaveProperty(':to', 'frontmatter.route')
  })

  it('does not mutate an earlier document when the parser is reused', async () => {
    const parse = createMarkdownParser({
      plugins: [security({ allowedLinkPrefixes: ['https://good.example'] })],
    })
    const first = await parse(
      '---\nlink: https://good.example/page\n---\n\n::callout{:href="frontmatter.link"}\nhi\n::'
    )
    const firstCallout = collectElements(first.nodes).find((element) => element[0] === 'callout')!
    expect(firstCallout[1][':href']).toBe('frontmatter.link')

    const second = await parse(
      '---\nlink: https://evil.example/page\n---\n\n::callout{:href="frontmatter.link"}\nhi\n::'
    )
    const secondCallout = collectElements(second.nodes).find((element) => element[0] === 'callout')!
    // The frontmatter sanitizer removes the unsafe value first, so the binding no
    // longer resolves at render time. It stays on the node (a later stream may bring
    // the key back), while the earlier document must keep its own binding.
    expect(second.frontmatter.link).toBeUndefined()
    expect(secondCallout[1][':href']).toBe('frontmatter.link')
    expect(firstCallout[1][':href']).toBe('frontmatter.link')
  })

  it('re-checks a binding when meta appears only on a later streaming parse', async () => {
    let target: string | undefined
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = target === undefined ? {} : { target }
      },
    }))
    const parse = createMarkdownParser({
      plugins: [metaSource(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })

    const first = await parse('::callout{:href="meta.target"}\nhello\n::\n\none', { streaming: true })
    const firstCallout = collectElements(first.nodes).find((element) => element[0] === 'callout')
    expect(firstCallout![1][':href']).toBe('meta.target')

    target = 'https://evil.example/page'
    const second = await parse('::callout{:href="meta.target"}\nhello\n::\n\none two', { streaming: true })
    // The re-check replaces the reused top-level node instead of mutating the shared one.
    expect(second.nodes[0]).not.toBe(first.nodes[0])
    expect(firstCallout![1][':href']).toBe('meta.target')
    const secondCallout = collectElements(second.nodes).find((element) => element[0] === 'callout')
    expect(secondCallout![1][':href']).toBeUndefined()
  })

  it('re-checks a reused binding when meta changes between streaming parses', async () => {
    let target = 'https://good.example/page'
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = { target }
      },
    }))
    const parse = createMarkdownParser({
      plugins: [metaSource(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })

    const first = await parse('::callout{:href="meta.target"}\nhello\n::\n\none', { streaming: true })
    const firstCallout = collectElements(first.nodes).find((element) => element[0] === 'callout')
    expect(firstCallout![1][':href']).toBe('meta.target')

    target = 'https://evil.example/page'
    const second = await parse('::callout{:href="meta.target"}\nhello\n::\n\none two', { streaming: true })
    // The callout node is reused (skipped by the walk), so only the re-check can enforce the new value.
    expect(second.nodes[0]).not.toBe(first.nodes[0])
    expect(firstCallout![1][':href']).toBe('meta.target')
    const secondCallout = collectElements(second.nodes).find((element) => element[0] === 'callout')
    expect(secondCallout![1][':href']).toBeUndefined()
  })

  it('restores a re-checked binding when the data allows it again', async () => {
    let target = 'https://good.example/page'
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = { target }
      },
    }))
    const parse = createMarkdownParser({
      plugins: [metaSource(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })
    const md = (tail: string) => `::callout{:href="meta.target"}\nhello\n::\n\n${tail}`
    const calloutHref = (doc: MarkdownDocument) =>
      collectElements(doc.nodes).find((element) => element[0] === 'callout')![1][':href']

    const first = await parse(md('one'), { streaming: true })
    expect(calloutHref(first)).toBe('meta.target')

    target = 'https://evil.example/page'
    const second = await parse(md('one two'), { streaming: true })
    expect(calloutHref(second)).toBeUndefined()

    target = 'https://good.example/page'
    const third = await parse(md('one two three'), { streaming: true })
    expect(calloutHref(third)).toBe('meta.target')
  })

  it('restores a binding when an earlier plugin replaces the top-level node every parse', async () => {
    let target = 'https://good.example/page'
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = { target }
        // A fresh top-level node on every parse forces a full walk of reused children.
        state.tree.nodes = state.tree.nodes.map((node) =>
          Array.isArray(node) && node[0] !== null ? ([node[0], { ...node[1] }, ...node.slice(2)] as typeof node) : node
        )
      },
    }))
    const parse = createMarkdownParser({
      plugins: [metaSource(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })
    const md = (tail: string) => `::box\n[ok]{:href="meta.target"}\n::\n\n${tail}`
    const spanHref = (doc: MarkdownDocument) =>
      collectElements(doc.nodes).find((element) => element[0] === 'span')![1][':href']

    const first = await parse(md('one'), { streaming: true })
    expect(spanHref(first)).toBe('meta.target')

    target = 'https://evil.example/page'
    const second = await parse(md('one two'), { streaming: true })
    expect(spanHref(second)).toBeUndefined()
    expect(spanHref(first)).toBe('meta.target')

    target = 'https://good.example/page'
    const third = await parse(md('one two three'), { streaming: true })
    expect(spanHref(third)).toBe('meta.target')
    expect(spanHref(second)).toBeUndefined()

    target = 'https://evil.example/page'
    const fourth = await parse(md('one two three four'), { streaming: true })
    expect(spanHref(fourth)).toBeUndefined()
    expect(spanHref(third)).toBe('meta.target')
  })

  it('records only the bindings the prop policy keeps, not every structural drop', async () => {
    let target = 'https://evil.example/page'
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = { target }
      },
    }))
    const parse = createMarkdownParser({
      plugins: [metaSource(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })
    // Both spans sit under the reused `box`, so only the re-check can restore `ok`'s binding.
    const md = (tail: string) =>
      `::box\n[bad]{as="object" :href="meta.target"}\n\n[ok]{:href="meta.target"}\n::\n\n${tail}`
    const hrefs = (doc: MarkdownDocument) =>
      collectElements(doc.nodes)
        .filter((element) => element[0] === 'span')
        .map((element) => element[1][':href'])

    const first = await parse(md('one'), { streaming: true })
    expect(hrefs(first)).toEqual([undefined, undefined])

    target = 'https://good.example/page'
    const second = await parse(md('one two'), { streaming: true })
    // The `as="object"` span lost every prop, so it records no binding to restore;
    // the ordinary link was rejected only by its value, so the re-check restores it.
    expect(hrefs(second)).toEqual([undefined, 'meta.target'])
  })

  it('checks bound props against sanitized frontmatter, not the raw array', async () => {
    // Each value passes only one policy: the link prefix or the image prefix.
    const linkOk = 'https://good.example/link'
    const imageOk = 'https://img.example/pic.png'
    const parse = createMarkdownParser({
      plugins: [
        security({ allowedLinkPrefixes: ['https://good.example'], allowedImagePrefixes: ['https://img.example'] }),
      ],
    })
    const doc = await parse(`---\nsrc:\n  - ${linkOk}\n  - ${imageOk}\n---\n\n[x]{:href="frontmatter.src.0"}\n`)
    // `sanitizeData` drops `linkOk` from `src`, so `src.0` now reads `imageOk`, which the
    // link policy rejects; a check against the raw array would keep the binding.
    const span = collectElements(doc.nodes).find((element) => element[0] === 'span')!
    expect(span[1][':href']).toBeUndefined()
  })

  it('never mutates the previous streaming document when a binding is dropped', async () => {
    let target = 'https://good.example/page'
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = { target }
      },
    }))
    const parse = createMarkdownParser({
      plugins: [metaSource(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })

    const first = await parse('::callout{:href="meta.target"}\nhello\n::\n\none', { streaming: true })
    const firstTop = first.nodes[0] as [string, Record<string, unknown>]
    const firstCallout = collectElements(first.nodes).find((element) => element[0] === 'callout')!
    expect(firstCallout[1][':href']).toBe('meta.target')

    target = 'https://evil.example/page'
    const second = await parse('::callout{:href="meta.target"}\nhello\n::\n\none two', { streaming: true })
    // The re-check replaces the top-level node instead of mutating the shared one.
    expect(second.nodes[0]).not.toBe(firstTop)
    expect(firstTop[1][':href']).toBe('meta.target')
    expect(firstCallout[1][':href']).toBe('meta.target')
    const secondCallout = collectElements(second.nodes).find((element) => element[0] === 'callout')!
    expect(secondCallout[1][':href']).toBeUndefined()
  })

  it('keeps the top-level node identity when the data does not change', async () => {
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = { target: 'https://good.example/page' }
      },
    }))
    const parse = createMarkdownParser({
      plugins: [metaSource(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })

    const first = await parse('::callout{:href="meta.target"}\nhello\n::\n\none', { streaming: true })
    const second = await parse('::callout{:href="meta.target"}\nhello\n::\n\none two', { streaming: true })
    expect(second.nodes[0]).toBe(first.nodes[0])
    const secondCallout = collectElements(second.nodes).find((element) => element[0] === 'callout')!
    expect(secondCallout[1][':href']).toBe('meta.target')
  })

  it('re-checks a binding after a plugin replaces the top-level wrapper', async () => {
    let target = 'https://good.example/page'
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = { target }
      },
    }))
    // Ordered before security, this replaces the wrapper on the second parse only, so
    // the record must follow the replacement owner for the third parse's re-check.
    let calls = 0
    const replacer = defineComarkPlugin(() => ({
      name: 'test-wrapper-replacer',
      post(state) {
        calls += 1
        if (calls !== 2) return
        const top = state.tree.nodes[0]
        if (Array.isArray(top) && top[0] === 'div') state.tree.nodes[0] = top.slice() as unknown as Node
      },
    }))
    const parse = createMarkdownParser({
      plugins: [metaSource(), replacer(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })
    const md = (tail: string) => `<div><a :href="meta.target">x</a></div>\n\n${tail}`
    const href = (doc: MarkdownDocument) =>
      collectElements(doc.nodes).find((element) => element[0] === 'a')![1][':href']

    const first = await parse(md('one'), { streaming: true })
    expect(href(first)).toBe('meta.target')

    const second = await parse(md('one two'), { streaming: true })
    expect(href(second)).toBe('meta.target')

    target = 'https://evil.example/page'
    const third = await parse(md('one two three'), { streaming: true })
    expect(href(third)).toBeUndefined()
  })

  it('copies a shared element before dropping its binding on a full walk', async () => {
    let target = 'https://good.example/page'
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = { target }
      },
    }))
    // Copying the wrapper every parse keeps the walk full (the copy is never the reused
    // node) while the anchor inside stays shared with the previous document.
    const replacer = defineComarkPlugin(() => ({
      name: 'test-wrapper-replacer',
      post(state) {
        const top = state.tree.nodes[0]
        if (Array.isArray(top) && top[0] === 'div') state.tree.nodes[0] = top.slice() as unknown as Node
      },
    }))
    const parse = createMarkdownParser({
      plugins: [metaSource(), replacer(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })
    const md = (tail: string) => `<div><a :href="meta.target">x</a></div>\n\n${tail}`
    const anchor = (doc: MarkdownDocument) => collectElements(doc.nodes).find((element) => element[0] === 'a')!

    const first = await parse(md('one'), { streaming: true })
    const firstAnchor = anchor(first)
    expect(firstAnchor[1][':href']).toBe('meta.target')

    target = 'https://evil.example/page'
    const second = await parse(md('one two'), { streaming: true })
    // Dropping the binding must copy the shared anchor, not write through to the
    // first document, which still renders its own binding.
    expect(anchor(second)[1][':href']).toBeUndefined()
    expect(firstAnchor[1][':href']).toBe('meta.target')

    // Nested case: the wrapper copy is fresh but `section` and the anchor stay shared
    // with the first document, so the drop must copy every shared ancestor on the path.
    let nestedTarget = 'https://good.example/page'
    const nestedMetaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source-nested',
      post(state) {
        state.tree.meta = { target: nestedTarget }
      },
    }))
    const nestedReplacer = defineComarkPlugin(() => ({
      name: 'test-wrapper-replacer-nested',
      post(state) {
        const top = state.tree.nodes[0]
        if (Array.isArray(top) && top[0] === 'div') state.tree.nodes[0] = top.slice() as unknown as Node
      },
    }))
    const nestedParse = createMarkdownParser({
      plugins: [nestedMetaSource(), nestedReplacer(), security({ allowedLinkPrefixes: ['https://good.example'] })],
    })
    const nestedMd = (tail: string) => `<div><section><a :href="meta.target">x</a></section></div>\n\n${tail}`

    const nestedFirst = await nestedParse(nestedMd('one'), { streaming: true })
    expect(anchor(nestedFirst)[1][':href']).toBe('meta.target')

    nestedTarget = 'https://evil.example/page'
    const nestedSecond = await nestedParse(nestedMd('one two'), { streaming: true })
    expect(anchor(nestedSecond)[1][':href']).toBeUndefined()
    // Reached through the first document's own tree, not a saved reference.
    expect(anchor(nestedFirst)[1][':href']).toBe('meta.target')
  })

  it('re-checks a binding under a tagFallback replacement node', async () => {
    let target = 'https://good.example/page'
    const metaSource = defineComarkPlugin(() => ({
      name: 'test-meta-source',
      post(state) {
        state.tree.meta = { target }
      },
    }))
    const parse = createMarkdownParser({
      plugins: [
        metaSource(),
        security({
          blockedTags: ['div'],
          allowedLinkPrefixes: ['https://good.example'],
          // Carry the source `$` line metadata: `extractReusableNodes` reuses the
          // replacement only then, so the re-check, not a full reparse, enforces the value.
          tagFallback: (element) => ['section', { $: element[1].$ }, ...element.slice(2)] as unknown as ElementNode,
        }),
      ],
    })
    const md = (tail: string) => `<div><a :href="meta.target">x</a></div>\n\n${tail}`
    const href = (doc: MarkdownDocument) =>
      collectElements(doc.nodes).find((element) => element[0] === 'a')![1][':href']

    const first = await parse(md('one'), { streaming: true })
    expect((first.nodes[0] as ElementNode)[0]).toBe('section')
    expect(href(first)).toBe('meta.target')

    // With the data unchanged the replacement is reused, so its identity is stable.
    const second = await parse(md('one two'), { streaming: true })
    expect(second.nodes[0]).toBe(first.nodes[0])
    expect(href(second)).toBe('meta.target')

    // The reused replacement is skipped by the walk, so only the re-check can drop the binding.
    target = 'https://evil.example/page'
    const third = await parse(md('one two three'), { streaming: true })
    expect(third.nodes[0]).not.toBe(second.nodes[0])
    expect(href(third)).toBeUndefined()
  })
})
