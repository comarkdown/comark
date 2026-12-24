import { describe, expect, it } from 'vitest'
import type { Node } from 'comark'
import type { NodeRenderData } from '../src/types.ts'
import { resolveAttribute, resolveAttributes } from '../src/internal/stringify/attributes.ts'
import { parseMarkdown } from '../src/index'

const makeRenderData = (overrides: Partial<NodeRenderData> = {}): NodeRenderData => ({
  frontmatter: {},
  meta: {},
  data: {},
  props: {},
  ...overrides,
})

describe('resolveAttributes (default / preserve mode)', () => {
  it('resolves a :prefix binding from frontmatter and strips the colon', () => {
    const result = resolveAttributes(
      { ':title': 'frontmatter.site.name', type: 'info' },
      makeRenderData({ frontmatter: { site: { name: 'My Blog' } } })
    )
    expect(result).toEqual({ title: 'My Blog', type: 'info' })
  })

  it('resolves across all namespaces', () => {
    const result = resolveAttributes(
      {
        ':fromFm': 'frontmatter.a',
        ':fromMeta': 'meta.b',
        ':fromData': 'data.c',
        ':fromProps': 'props.d',
      },
      makeRenderData({
        frontmatter: { a: 'A' },
        meta: { b: 'B' },
        data: { c: 'C' },
        props: { d: 'D' },
      })
    )
    expect(result).toEqual({ fromFm: 'A', fromMeta: 'B', fromData: 'C', fromProps: 'D' })
  })

  it('preserves unresolved paths verbatim (with the :prefix intact)', () => {
    const result = resolveAttributes({ ':to': '$doc.snippet.link' }, makeRenderData())
    expect(result).toEqual({ ':to': '$doc.snippet.link' })
  })

  it('preserves string literals verbatim (does not JSON-parse)', () => {
    const result = resolveAttributes({ ':count': '5', ':active': 'true' }, makeRenderData())
    expect(result).toEqual({ ':count': '5', ':active': 'true' })
  })

  it('passes non-string :prefix values through with the prefix preserved', () => {
    const result = resolveAttributes({ ':config': { k: 'v' } }, makeRenderData())
    expect(result).toEqual({ ':config': { k: 'v' } })
  })

  it('passes non-:prefix attributes through unchanged', () => {
    const result = resolveAttributes({ id: 'main', 'data-x': '1' }, makeRenderData({ frontmatter: { main: 'nope' } }))
    expect(result).toEqual({ id: 'main', 'data-x': '1' })
  })

  it('drops the internal $ metadata key', () => {
    const result = resolveAttributes({ $: { line: 3 }, type: 'info' }, makeRenderData())
    expect(result).toEqual({ type: 'info' })
  })
})

describe('resolveAttributes (parseJson mode)', () => {
  const renderData = makeRenderData({ frontmatter: { title: 'Hello' } })

  it('JSON-parses numeric, boolean, and null literals', () => {
    const result = resolveAttributes({ ':count': '5', ':active': 'true', ':missing': 'null' }, renderData, {
      parseJson: true,
    })
    expect(result).toEqual({ count: 5, active: true, missing: null })
  })

  it('JSON-parses object values and strips the :prefix', () => {
    const result = resolveAttributes({ ':config': '{"k":"v"}' }, renderData, { parseJson: true })
    expect(result).toEqual({ config: { k: 'v' } })
  })

  it('resolves dot-paths as a fallback when JSON.parse fails', () => {
    const result = resolveAttributes({ ':title': 'frontmatter.title' }, renderData, { parseJson: true })
    expect(result).toEqual({ title: 'Hello' })
  })

  it('yields undefined for unresolved dot-paths (prop is present, value undefined)', () => {
    const result = resolveAttributes({ ':title': 'frontmatter.missing' }, renderData, { parseJson: true })
    expect(result).toHaveProperty('title', undefined)
  })

  it('still drops $ and passes non-:prefix attributes through', () => {
    const result = resolveAttributes({ $: { line: 1 }, id: 'main', ':count': '5' }, renderData, { parseJson: true })
    expect(result).toEqual({ id: 'main', count: 5 })
  })

  it('strips :prefix for non-string values already decoded by the parser', () => {
    const result = resolveAttributes({ ':config': { k: 'v' } }, renderData, { parseJson: true })
    expect(result).toEqual({ config: { k: 'v' } })
  })
})

describe('HTML sink props', () => {
  it('drops innerHTML / dangerouslySetInnerHTML / textContent from resolved attributes', () => {
    const result = resolveAttributes(
      {
        innerHTML: '<img src=x onerror=alert(1)>',
        textContent: 'overlay',
        dangerouslySetInnerHTML: { __html: '<img src=x onerror=alert(1)>' },
        title: 'safe',
      },
      makeRenderData()
    )
    expect(result).toEqual({ title: 'safe' })
  })

  it('drops sink props with any casing and with the :binding prefix', () => {
    const result = resolveAttributes(
      {
        InnerHtml: '<img src=x>',
        ':dangerouslySetInnerHTML': '{"__html":"<img src=x>"}',
        TEXTCONTENT: 'overlay',
        id: 'keep',
      },
      makeRenderData(),
      { parseJson: true }
    )
    expect(result).toEqual({ id: 'keep' })
  })

  it('drops sink props behind Vue `.prop` / `^attr` prefixes', () => {
    const result = resolveAttributes(
      { '.innerHTML': '<img src=x>', '^textContent': 'overlay', ':.innerHTML': '"<img src=x>"', '.title': 'keep' },
      makeRenderData(),
      { parseJson: true }
    )
    expect(result).toEqual({ '.title': 'keep' })
  })
})

describe('unsafe URL bindings (render-time hard floor)', () => {
  it('drops :href bindings resolving to javascript: via dot-path', () => {
    const result = resolveAttributes(
      { ':href': 'frontmatter.home' },
      makeRenderData({ frontmatter: { home: 'javascript:alert(1)' } })
    )
    expect(result).toEqual({})
  })

  it('drops :href bindings resolving to javascript: via JSON (parseJson mode)', () => {
    const result = resolveAttributes({ ':href': '"javascript:alert(1)"' }, makeRenderData(), { parseJson: true })
    expect(result).toEqual({})
  })

  it('drops :src bindings resolving to data:text/html', () => {
    const result = resolveAttributes({ ':src': '"data:text/html,<script>alert(1)</script>"' }, makeRenderData(), {
      parseJson: true,
    })
    expect(result).toEqual({})
  })

  it('drops :src bindings resolving to `data: text/html` — browsers trim the space', () => {
    const result = resolveAttributes(
      { ':src': 'frontmatter.cover' },
      makeRenderData({ frontmatter: { cover: 'data: text/html,<script>alert(1)</script>' } })
    )
    expect(result).toEqual({})
  })

  it('keeps :src bindings resolving to a raster data image, drops SVG and href', () => {
    expect(
      resolveAttributes(
        { ':src': 'frontmatter.cover' },
        makeRenderData({ frontmatter: { cover: 'data:image/png;base64,abc' } })
      )
    ).toEqual({ src: 'data:image/png;base64,abc' })

    expect(
      resolveAttributes(
        { ':src': 'frontmatter.cover' },
        makeRenderData({ frontmatter: { cover: 'data:image/svg+xml,<svg/>' } })
      )
    ).toEqual({})

    // `href` is not an image key, so even a raster data image is dropped.
    expect(
      resolveAttributes(
        { ':href': 'frontmatter.cover' },
        makeRenderData({ frontmatter: { cover: 'data:image/png;base64,abc' } })
      )
    ).toEqual({})
  })

  it('uses the element context for bound data images', () => {
    const renderData = makeRenderData({ frontmatter: { cover: 'data:image/png;base64,abc' } })
    // `<img>` loads an image, so the raster data URL is kept.
    expect(resolveAttributes({ ':src': 'frontmatter.cover' }, renderData, { tag: 'img' })).toEqual({
      src: 'data:image/png;base64,abc',
    })
    // `<iframe>` loads a document, so any data URL is dropped.
    expect(resolveAttributes({ ':src': 'frontmatter.cover' }, renderData, { tag: 'iframe' })).toEqual({})
    // The parser preserves the authored case, so a mixed-case tag must be classified too.
    expect(resolveAttributes({ ':src': 'frontmatter.cover' }, renderData, { tag: 'iFrame' })).toEqual({})
  })

  it('drops `:^href` / `:.href` bindings resolving to javascript: — Vue still writes `href`', () => {
    const result = resolveAttributes(
      { ':^href': 'frontmatter.home', ':.href': 'frontmatter.home' },
      makeRenderData({ frontmatter: { home: 'javascript:alert(1)' } })
    )
    expect(result).toEqual({})
  })

  it('drops any URL prop binding resolving to javascript:, by the same names as validateProp()', () => {
    const result = resolveAttributes(
      {
        ':link': 'frontmatter.home',
        ':image-url': 'frontmatter.home',
        ':avatarSrc': 'frontmatter.home',
        ':xlink:href': 'frontmatter.home',
        ':title': 'frontmatter.home',
      },
      makeRenderData({ frontmatter: { home: 'javascript:alert(1)' } })
    )
    // `title` is not a URL prop: prose stays, as for props.
    expect(result).toEqual({ title: 'javascript:alert(1)' })
  })

  it('drops bindings whose resolved value is entity-encoded javascript:', () => {
    const result = resolveAttributes(
      { ':href': 'frontmatter.home' },
      makeRenderData({ frontmatter: { home: 'javascript&#58;alert(1)' } })
    )
    expect(result).toEqual({})
  })

  it('keeps safe URL bindings', () => {
    const result = resolveAttributes(
      { ':href': 'frontmatter.home' },
      makeRenderData({ frontmatter: { home: 'https://example.com' } })
    )
    expect(result).toEqual({ href: 'https://example.com' })
  })

  it('keeps relative URL bindings', () => {
    const result = resolveAttributes(
      { ':href': 'frontmatter.home' },
      makeRenderData({ frontmatter: { home: '/about' } })
    )
    expect(result).toEqual({ href: '/about' })
  })

  it('drops :href bindings resolving to an array (`setAttribute` would coerce it)', () => {
    const result = resolveAttributes(
      { ':href': 'frontmatter.home' },
      makeRenderData({ frontmatter: { home: ['javascript:alert(1)'] } })
    )
    expect(result).toEqual({})
  })

  it('drops :href bindings resolving to an object', () => {
    const result = resolveAttributes(
      { ':href': 'frontmatter.home' },
      makeRenderData({ frontmatter: { home: { href: 'javascript:alert(1)' } } })
    )
    expect(result).toEqual({})
  })

  it('drops :href bindings resolving to a nested array', () => {
    const result = resolveAttributes(
      { ':href': 'frontmatter.home' },
      makeRenderData({ frontmatter: { home: [['javascript:alert(1)']] } })
    )
    expect(result).toEqual({})
  })

  it('keeps links from JSON and renderer data on a lowercase component', () => {
    const links = [{ label: 'JavaScript: intro', to: { path: '/guide' } }, { href: 'https://example.org' }, '/docs']
    const data = makeRenderData({ data: { links } })
    for (const value of [JSON.stringify(links), 'data.links']) {
      expect(resolveAttributes({ ':links': value }, data, { parseJson: true, tag: 'card' })).toEqual({ links })
    }
  })

  it.each([
    { online: true, onboarding: '/start' },
    { as: 'a', is: 'NuxtLink' },
    { title: 'JavaScript: tips' },
    { description: 'JavaScript: a guide' },
    { 'aria-label': 'Data: export as CSV' },
    { avatar: { alt: 'JavaScript: logo' } },
    { to: { name: 'docs', params: { path: ['a', 'b'] } } },
    { to: { path: '/guide', query: { only: 'all', url: ['a', 'b'] } } },
    { avatar: { src: 'data:image/png;base64,AA==' } },
  ])('keeps safe link data: %j', (props) => {
    const links = [{ to: '/guide', ...props }]
    const data = makeRenderData({ data: { links } })
    expect(resolveAttributes({ ':links': 'data.links' }, data, { parseJson: true, tag: 'card' })).toEqual({ links })
  })

  it('checks shared data again when used as a route query', () => {
    const shared = { title: 'javascript:alert(1)' }
    const links = [shared, { to: { path: '/guide', query: shared } }]
    expect(resolveAttributes({ ':links': links }, makeRenderData())).toEqual({})
  })

  it('keeps image restrictions on document-loading tags', () => {
    const links = [{ src: 'data:image/png;base64,AA==' }]
    expect(resolveAttributes({ ':links': links }, makeRenderData(), { tag: 'iframe' })).toEqual({})
  })

  it('bounds link collections including primitive entries', () => {
    const links = Array(1024).fill('/guide')
    expect(resolveAttributes({ ':links': links }, makeRenderData(), { parseJson: true })).toEqual({ links })
    links.push('/next')
    expect(resolveAttributes({ ':links': links }, makeRenderData())).toEqual({})
    const shared = { tags: Array(32).fill('guide') }
    expect(resolveAttributes({ ':links': Array(32).fill(shared) }, makeRenderData())).toEqual({})
  })

  it.each([
    { to: 'javascript%3Aalert(1)' },
    { as: 'script' },
    { children: [{ is: 'iframe' }] },
    { as: {} },
    { to: { path: ['/guide'] } },
    { style: { color: () => 'red' } },
    { to: { path: '/guide', query: { url: ['a', 'javascript:alert(1)'] } } },
    { to: { name: 'docs', params: { path: ['a', 'javascript:alert(1)'] } } },
    { avatar: { src: 'data:image/svg+xml,unsafe' } },
    { to: 'data:image/png;base64,AA==' },
    { destination: 'javascript:alert(1)' },
    { href: 'data:text/html,unsafe' },
    { to: { path: 'javascript&#58;alert(1)' } },
    { url: 'vbscript:unsafe' },
    { to: () => '/guide' },
    { to: '/guide', onClick: 'alert(1)' },
    { style: 'background: url(javascript:alert(1))' },
    { srcset: '/ok 1x, javascript:alert(1) 2x' },
    { href: ['/guide'] },
    { children: [{ to: 'javascript:alert(1)' }] },
    null,
    'javascript:alert(1)',
  ])('rejects the whole links binding when a later link is unsafe: %j', (item) => {
    const data = makeRenderData({ data: { links: [{ to: '/guide' }, item] } })
    expect(resolveAttributes({ ':links': 'data.links' }, data, { parseJson: true, tag: 'u-page-c-t-a' })).toEqual({})
  })

  it('rejects sparse link collections', () => {
    const links = ['/guide']
    links.length = 2
    expect(resolveAttributes({ ':links': links }, makeRenderData())).toEqual({})
  })

  it('rejects cyclic link collections before HTML serialization', () => {
    const links: unknown[] = []
    links.push({ children: links })
    expect(resolveAttributes({ ':links': links }, makeRenderData(), { tag: 'u-page-c-t-a' })).toEqual({})
  })

  it('rejects unsafe scalar links', () => {
    expect(resolveAttributes({ ':links': 'javascript:alert(1)' }, makeRenderData())).toEqual({})
  })

  it.each([
    ['a', 'href'],
    ['img', 'src'],
    ['img', 'srcset'],
    ['form', 'action'],
    ['u-button', 'to'],
    ['card', 'link'],
    ['card', 'url'],
  ])('rejects arrays on %s :%s', (tag, key) => {
    const attrs = { [`:${key}`]: [{ to: '/guide' }] }
    expect(resolveAttributes(attrs, makeRenderData(), { parseJson: true, tag })).toEqual({})
  })

  it('keeps a bound route object with safe string values', () => {
    const result = resolveAttributes(
      { ':to': 'frontmatter.route' },
      makeRenderData({ frontmatter: { route: { path: '/docs', query: { q: 'a' } } } })
    )
    expect(result).toEqual({ to: { path: '/docs', query: { q: 'a' } } })
  })

  it('drops a bound route object whose nested path is a javascript: URL', () => {
    const result = resolveAttributes(
      { ':to': 'frontmatter.route' },
      makeRenderData({ frontmatter: { route: { path: 'javascript:alert(1)' } } })
    )
    expect(result).toEqual({})
  })

  it('drops a :to binding resolving to an array', () => {
    const result = resolveAttributes(
      { ':to': 'frontmatter.route' },
      makeRenderData({ frontmatter: { route: ['/a', '/b'] } })
    )
    expect(result).toEqual({})
  })

  it('keeps a route object with a nested array (a query list)', () => {
    const result = resolveAttributes(
      { ':to': 'frontmatter.route' },
      makeRenderData({ frontmatter: { route: { path: '/x', query: { tags: ['a', 'b'] } } } })
    )
    expect(result).toEqual({ to: { path: '/x', query: { tags: ['a', 'b'] } } })
  })

  it('drops a route object with a javascript: string nested in an array', () => {
    const result = resolveAttributes(
      { ':to': 'frontmatter.route' },
      makeRenderData({ frontmatter: { route: { path: '/x', query: { tags: ['javascript:alert(1)'] } } } })
    )
    expect(result).toEqual({})
  })

  it('checks a cyclic route object once without throwing', () => {
    const cyclic: Record<string, unknown> = { path: '/x' }
    cyclic.self = cyclic
    const result = resolveAttributes({ ':to': 'frontmatter.route' }, makeRenderData({ frontmatter: { route: cyclic } }))
    expect(result.to).toBe(cyclic)
  })

  it('drops an over-deep route object', () => {
    let deep: Record<string, unknown> = { path: '/x' }
    for (let i = 0; i < 20; i++) deep = { child: deep }
    const result = resolveAttributes({ ':to': 'frontmatter.route' }, makeRenderData({ frontmatter: { route: deep } }))
    expect(result).toEqual({})
  })

  it('drops :href bindings resolving to an array in parseJson mode', () => {
    const result = resolveAttributes(
      { ':href': 'frontmatter.home' },
      makeRenderData({ frontmatter: { home: ['javascript:alert(1)'] } }),
      { parseJson: true }
    )
    expect(result).toEqual({})
  })

  it('drops :srcset bindings with an unsafe candidate URL', () => {
    const result = resolveAttributes(
      { ':srcset': 'frontmatter.set' },
      makeRenderData({ frontmatter: { set: 'https://ok.example/a.png 1x, javascript:alert(1) 2x' } })
    )
    expect(result).toEqual({})
  })

  it('drops :srcset bindings resolving to an array', () => {
    const result = resolveAttributes(
      { ':srcset': 'frontmatter.set' },
      makeRenderData({ frontmatter: { set: ['javascript:alert(1)'] } })
    )
    expect(result).toEqual({})
  })

  it('keeps :srcset bindings whose candidates are safe', () => {
    const result = resolveAttributes(
      { ':srcset': 'frontmatter.set' },
      makeRenderData({ frontmatter: { set: '/a.png 1x, /b.png 2x' } })
    )
    expect(result).toEqual({ srcset: '/a.png 1x, /b.png 2x' })
  })

  it('drops :style bindings that load a javascript: URL', () => {
    const result = resolveAttributes(
      { ':style': 'frontmatter.s' },
      makeRenderData({ frontmatter: { s: 'background:url(javascript:alert(1))' } })
    )
    expect(result).toEqual({})
  })

  it('keeps safe :style bindings and style objects', () => {
    expect(
      resolveAttributes({ ':style': 'frontmatter.s' }, makeRenderData({ frontmatter: { s: 'color: red' } }))
    ).toEqual({ style: 'color: red' })
    expect(
      resolveAttributes({ ':style': 'frontmatter.s' }, makeRenderData({ frontmatter: { s: { color: 'red' } } }))
    ).toEqual({ style: { color: 'red' } })
  })

  it('drops :style bindings whose URL is nested in an array item', () => {
    const result = resolveAttributes(
      { ':style': 'frontmatter.s' },
      makeRenderData({ frontmatter: { s: [{ background: 'url(javascript:alert(1))' }] } })
    )
    expect(result).toEqual({})
  })

  it('keeps :style bindings whose nested style values are safe', () => {
    const result = resolveAttributes(
      { ':style': 'frontmatter.s' },
      makeRenderData({ frontmatter: { s: [{ background: 'url(/a.png)' }] } })
    )
    expect(result).toEqual({ style: [{ background: 'url(/a.png)' }] })
  })

  it('keeps non-URL bindings resolving to arrays and objects', () => {
    const result = resolveAttributes(
      { ':items': 'frontmatter.list', ':config': 'frontmatter.cfg' },
      makeRenderData({ frontmatter: { list: [1, 2], cfg: { a: 1 } } })
    )
    expect(result).toEqual({ items: [1, 2], config: { a: 1 } })
  })

  it('does not drop literal javascript: hrefs — parse-time validation is the plugin\u2019s job', () => {
    const result = resolveAttributes({ href: 'javascript:alert(1)' }, makeRenderData())
    expect(result).toEqual({ href: 'javascript:alert(1)' })
  })

  it('does not drop non-URL bindings with unsafe-looking strings', () => {
    const result = resolveAttributes(
      { ':title': 'frontmatter.t' },
      makeRenderData({ frontmatter: { t: 'javascript: is a scheme' } })
    )
    expect(result).toEqual({ title: 'javascript: is a scheme' })
  })
})

describe('parseMarkdown + resolveAttributes end-to-end (#364)', () => {
  const renderData = makeRenderData()

  it('restores native number/boolean/null/object types from a YAML block-props component', async () => {
    const doc = await parseMarkdown(`::comp
---
label: "hello"
count: 3
a-negative-number: -1.5
enabled: false
active: true
nested:
  x: 1
  y: true
nothing: null
---
::`)
    const comp = doc.nodes[0] as Node
    const attrs = (comp as unknown as [string, Record<string, unknown>])[1]

    const resolved = resolveAttributes(attrs, renderData, { parseJson: true })

    expect(resolved).toEqual({
      label: 'hello',
      count: 3,
      'a-negative-number': -1.5,
      enabled: false,
      active: true,
      nested: { x: 1, y: true },
      nothing: null,
    })
  })

  it('keeps an explicitly-quoted YAML string a string end-to-end, not a coerced number/boolean', async () => {
    const doc = await parseMarkdown('::comp\n---\ncount: "3"\nenabled: "false"\n---\n::')
    const comp = doc.nodes[0] as Node
    const attrs = (comp as unknown as [string, Record<string, unknown>])[1]

    const resolved = resolveAttributes(attrs, renderData, { parseJson: true })

    expect(resolved).toEqual({ count: '3', enabled: 'false' })
  })
})

describe('resolveAttribute (single-attr lookup)', () => {
  const renderData = makeRenderData({ frontmatter: { home: 'https://example.com' } })

  it('prefers the :prefix binding when a dot-path resolves', () => {
    const value = resolveAttribute({ href: 'fallback', ':href': 'frontmatter.home' }, renderData, 'href')
    expect(value).toBe('https://example.com')
  })

  it('falls back to the raw :prefix value when the path is unresolved', () => {
    const value = resolveAttribute({ ':href': 'unknown.path' }, renderData, 'href')
    expect(value).toBe('unknown.path')
  })

  it('returns the non-:prefix value when no binding is present', () => {
    const value = resolveAttribute({ href: '/about' }, renderData, 'href')
    expect(value).toBe('/about')
  })

  it('returns undefined when the attribute is missing entirely', () => {
    const value = resolveAttribute({}, renderData, 'href')
    expect(value).toBeUndefined()
  })

  it('passes non-string :prefix values through untouched', () => {
    const config = { k: 'v' }
    const value = resolveAttribute({ ':config': config }, renderData, 'config')
    expect(value).toBe(config)
  })
})
