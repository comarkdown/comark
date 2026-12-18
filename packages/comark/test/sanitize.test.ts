import { describe, expect, it, vi } from 'vitest'
import { REJECTED_PROP, isUnsafeUrlValue, validateProp, validateProps } from '../src/internal/sanitize'
import { sanitizeData } from '../src/utils/index.ts'

describe('validateProp', () => {
  describe('event handlers', () => {
    it('blocks onclick', () => {
      expect(validateProp('onclick', 'alert(1)')).toBe(REJECTED_PROP)
    })

    it('blocks onmouseover', () => {
      expect(validateProp('onmouseover', 'evil()')).toBe(REJECTED_PROP)
    })

    it('blocks uppercase ON* attributes', () => {
      expect(validateProp('ONCLICK', 'alert(1)')).toBe(REJECTED_PROP)
    })

    it('blocks mixed-case On* attributes', () => {
      expect(validateProp('OnLoad', 'evil()')).toBe(REJECTED_PROP)
    })
  })

  describe('unsafe attributes', () => {
    it('blocks srcdoc', () => {
      expect(validateProp('srcdoc', '<script>evil()</script>')).toBe(REJECTED_PROP)
    })

    it('blocks formaction', () => {
      expect(validateProp('formaction', 'https://evil.com')).toBe(REJECTED_PROP)
    })

    it('blocks innerHTML (any case)', () => {
      expect(validateProp('innerHTML', '<img src=x onerror=alert(1)>')).toBe(REJECTED_PROP)
      expect(validateProp('innerHtml', '<img src=x onerror=alert(1)>')).toBe(REJECTED_PROP)
      expect(validateProp('INNERHTML', '<img src=x onerror=alert(1)>')).toBe(REJECTED_PROP)
    })

    it('blocks dangerouslySetInnerHTML', () => {
      expect(validateProp('dangerouslySetInnerHTML', { __html: '<img src=x onerror=alert(1)>' })).toBe(REJECTED_PROP)
    })

    it('blocks textContent', () => {
      expect(validateProp('textContent', 'overlay')).toBe(REJECTED_PROP)
    })
  })

  describe('href safety', () => {
    it('allows relative hrefs', () => {
      expect(validateProp('href', '/about')).toBe('/about')
    })

    it('allows https hrefs', () => {
      expect(validateProp('href', 'https://example.com')).toBe('https://example.com')
    })

    it('allows http hrefs', () => {
      expect(validateProp('href', 'http://example.com')).toBe('http://example.com')
    })

    it('allows mailto hrefs', () => {
      expect(validateProp('href', 'mailto:user@example.com')).toBe('mailto:user@example.com')
    })

    it('blocks javascript: hrefs', () => {
      expect(validateProp('href', 'javascript:alert(1)')).toBe(REJECTED_PROP)
    })

    it('blocks javascript: hrefs with uppercase', () => {
      expect(validateProp('href', 'JAVASCRIPT:alert(1)')).toBe(REJECTED_PROP)
    })

    it('blocks data:text/html hrefs', () => {
      expect(validateProp('href', 'data:text/html,<script>evil()</script>')).toBe(REJECTED_PROP)
    })

    it('blocks data:text/javascript hrefs', () => {
      expect(validateProp('href', 'data:text/javascript,evil()')).toBe(REJECTED_PROP)
    })

    it('blocks data:text/css hrefs', () => {
      expect(validateProp('href', 'data:text/css,body{}')).toBe(REJECTED_PROP)
    })

    it('blocks data:text/xml hrefs', () => {
      expect(validateProp('href', 'data:text/xml,<x/>')).toBe(REJECTED_PROP)
    })

    it('blocks data:text/plain hrefs', () => {
      expect(validateProp('href', 'data:text/plain,hello')).toBe(REJECTED_PROP)
    })

    it('blocks data:text/vbscript hrefs', () => {
      expect(validateProp('href', 'data:text/vbscript,evil')).toBe(REJECTED_PROP)
    })

    it('blocks data:text/html with spaces before the MIME type', () => {
      // Browsers trim them and render HTML; `new URL()` keeps them in `href`.
      expect(validateProp('href', 'data: text/html,<script>evil()</script>')).toBe(REJECTED_PROP)
      expect(validateProp('href', 'data:   text/html,<script>evil()</script>')).toBe(REJECTED_PROP)
      expect(validateProp('src', 'data: text/html,<script>evil()</script>')).toBe(REJECTED_PROP)
      expect(validateProp('to', 'data: text/html,<script>evil()</script>')).toBe(REJECTED_PROP)
    })

    it('keeps data:image URLs with spaces before the MIME type when data images are allowed', () => {
      expect(validateProp('src', 'data: image/png;base64,abc')).toBe('data: image/png;base64,abc')
    })

    it('blocks entity-encoded javascript: hrefs', () => {
      expect(validateProp('href', 'javascript&#58;alert(1)')).toBe(REJECTED_PROP)
      expect(validateProp('href', 'javascript&#x3A;alert(1)')).toBe(REJECTED_PROP)
      expect(validateProp('href', 'javascript&colon;alert(1)')).toBe(REJECTED_PROP)
    })

    it('blocks entity-encoded whitespace inside the scheme', () => {
      expect(validateProp('href', 'jav&#x09;ascript:alert(1)')).toBe(REJECTED_PROP)
      expect(validateProp('href', 'java&Tab;script:alert(1)')).toBe(REJECTED_PROP)
      expect(validateProp('href', '&NewLine;javascript:alert(1)')).toBe(REJECTED_PROP)
    })

    it('blocks nested-encoded javascript: hrefs', () => {
      expect(validateProp('href', 'javascript&amp;#58;alert(1)')).toBe(REJECTED_PROP)
    })

    it('allows safe URLs containing entities', () => {
      expect(validateProp('href', '/search?q=a&amp;b=2')).toBe('/search?q=a&amp;b=2')
      expect(validateProp('href', 'https://example.com/?a=1&amp;b=2')).toBe('https://example.com/?a=1&amp;b=2')
    })

    it('blocks vbscript: hrefs', () => {
      expect(validateProp('href', 'vbscript:MsgBox(1)')).toBe(REJECTED_PROP)
    })

    it('blocks URL-encoded javascript: hrefs', () => {
      expect(validateProp('href', 'javascript%3Aalert(1)')).toBe(REJECTED_PROP)
    })

    it('rejects a non-string href instead of passing it through unvalidated', () => {
      // A non-string href can reach here via the YAML block-props JSON round-trip
      // (e.g. `href:\n  - javascript:alert(1)` parses to a real array). It must
      // not bypass validateUrl just because typeof value !== 'string'.
      expect(validateProp('href', ['javascript:alert(1)'])).toBe(REJECTED_PROP)
      expect(validateProp('href', { toString: () => 'javascript:alert(1)' })).toBe(REJECTED_PROP)
    })
  })

  describe('src safety', () => {
    it('allows https src', () => {
      expect(validateProp('src', 'https://example.com/img.png')).toBe('https://example.com/img.png')
    })

    it('allows relative src', () => {
      expect(validateProp('src', '/images/photo.jpg')).toBe('/images/photo.jpg')
    })

    it('blocks javascript: src', () => {
      expect(validateProp('src', 'javascript:evil()')).toBe(REJECTED_PROP)
    })

    it('rejects a non-string src instead of passing it through unvalidated', () => {
      expect(validateProp('src', ['javascript:evil()'])).toBe(REJECTED_PROP)
    })
  })

  describe('safe attributes', () => {
    it('allows class', () => {
      expect(validateProp('class', 'foo bar')).toBe('foo bar')
    })

    it('allows id', () => {
      expect(validateProp('id', 'main')).toBe('main')
    })

    it('allows style', () => {
      expect(validateProp('style', 'color:red')).toBe('color:red')
    })

    it('allows data-* attributes', () => {
      expect(validateProp('data-value', '42')).toBe('42')
    })
  })

  describe('boolean false values (#367)', () => {
    it('keeps a real boolean `false` value, not the rejection sentinel', () => {
      expect(validateProp('enabled', false)).toBe(false)
      expect(validateProp('pagination', false)).toBe(false)
    })

    it('does not confuse a boolean `false` value with a rejected attribute', () => {
      expect(validateProp('enabled', false)).not.toBe(REJECTED_PROP)
    })

    it('still rejects genuinely unsafe attributes when the value happens to be a string', () => {
      expect(validateProp('onclick', 'alert(1)')).toBe(REJECTED_PROP)
    })
  })

  describe('allowedProtocols', () => {
    it('allows href whose protocol is in the list', () => {
      expect(validateProp('href', 'https://example.com', { allowedProtocols: ['https'] })).toBe('https://example.com')
    })

    it('blocks href whose protocol is not in the list', () => {
      expect(validateProp('href', 'http://example.com', { allowedProtocols: ['https'] })).toBe(REJECTED_PROP)
    })

    it('blocks ftp when only https and mailto are allowed', () => {
      expect(validateProp('href', 'ftp://files.example.com', { allowedProtocols: ['https', 'mailto'] })).toBe(
        REJECTED_PROP
      )
    })

    it('allows mailto when included in the list', () => {
      expect(validateProp('href', 'mailto:hi@example.com', { allowedProtocols: ['https', 'mailto'] })).toBe(
        'mailto:hi@example.com'
      )
    })

    it('always blocks javascript: even if listed in allowedProtocols', () => {
      expect(validateProp('href', 'javascript:alert(1)', { allowedProtocols: ['javascript'] })).toBe(REJECTED_PROP)
    })

    it('wildcard ["*"] allows all safe protocols', () => {
      expect(validateProp('href', 'ftp://files.example.com', { allowedProtocols: ['*'] })).toBe(
        'ftp://files.example.com'
      )
    })
  })

  describe('allowedLinkPrefixes', () => {
    it('allows href that matches an allowed prefix', () => {
      expect(validateProp('href', 'https://myapp.com/page', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe(
        'https://myapp.com/page'
      )
    })

    it('blocks href that does not match any allowed prefix', () => {
      expect(validateProp('href', 'https://evil.com/page', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe(
        REJECTED_PROP
      )
    })

    it('relative hrefs are always allowed regardless of prefix list', () => {
      expect(validateProp('href', '/about', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe('/about')
    })

    it('rewrites disallowed href to defaultOrigin when provided', () => {
      const result = validateProp('href', 'https://evil.com/page', {
        allowedLinkPrefixes: ['https://myapp.com'],
        defaultOrigin: 'https://myapp.com',
      })
      expect(result).toMatch(/^https:\/\/myapp\.com/)
    })

    it('allowedLinkPrefixes does not restrict src attributes', () => {
      expect(validateProp('src', 'https://any.com/img.png', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe(
        'https://any.com/img.png'
      )
    })

    it('blocks scheme-relative URLs pointing at other hosts', () => {
      expect(validateProp('href', '//evil.com/p', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe(REJECTED_PROP)
    })

    it('blocks backslash-relative URLs pointing at other hosts', () => {
      expect(validateProp('href', '\\\\evil.com/p', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe(REJECTED_PROP)
    })

    it('blocks lookalike hosts that share a string prefix', () => {
      expect(validateProp('href', 'https://myapp.com.evil.com/p', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe(
        REJECTED_PROP
      )
    })

    it('allows subpaths of an allowed origin', () => {
      expect(validateProp('href', 'https://myapp.com/docs/page', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe(
        'https://myapp.com/docs/page'
      )
    })

    it('allows lookalike-host URLs with the default policy', () => {
      expect(validateProp('href', 'https://myapp.com.evil.com/p')).toBe('https://myapp.com.evil.com/p')
      expect(validateProp('href', '//evil.com/p')).toBe('//evil.com/p')
    })
  })

  describe('binding values', () => {
    it('validates the JSON-decoded form of :href bindings', () => {
      expect(validateProp(':href', '"javascript:alert(1)"')).toBe(REJECTED_PROP)
      expect(validateProp('v-bind:href', '"javascript:alert(1)"')).toBe(REJECTED_PROP)
      expect(validateProp(':src', '"data:text/html,<script>alert(1)</script>"')).toBe(REJECTED_PROP)
    })

    it('keeps the original binding string when the decoded URL is safe', () => {
      expect(validateProp(':href', '"https://example.com"')).toBe('"https://example.com"')
    })

    it('passes dot-path bindings through unchanged', () => {
      expect(validateProp(':href', 'frontmatter.home')).toBe('frontmatter.home')
    })

    it('does not JSON-decode plain (non-binding) hrefs', () => {
      expect(validateProp('href', '"https://example.com"')).toBe('"https://example.com"')
    })
  })

  describe('allowedImagePrefixes', () => {
    it('allows src that matches an allowed prefix', () => {
      expect(
        validateProp('src', 'https://cdn.myapp.com/img.png', { allowedImagePrefixes: ['https://cdn.myapp.com'] })
      ).toBe('https://cdn.myapp.com/img.png')
    })

    it('blocks src that does not match any allowed prefix', () => {
      expect(
        validateProp('src', 'https://tracker.evil.com/px.gif', { allowedImagePrefixes: ['https://cdn.myapp.com'] })
      ).toBe(REJECTED_PROP)
    })

    it('relative src is always allowed regardless of prefix list', () => {
      expect(validateProp('src', '/img/logo.png', { allowedImagePrefixes: ['https://cdn.myapp.com'] })).toBe(
        '/img/logo.png'
      )
    })

    it('blocks scheme-relative src pointing at other hosts', () => {
      expect(
        validateProp('src', '//tracker.evil.com/px.gif', { allowedImagePrefixes: ['https://cdn.myapp.com'] })
      ).toBe(REJECTED_PROP)
    })

    it('rewrites disallowed src to defaultOrigin when provided', () => {
      const result = validateProp('src', 'https://evil.com/tracker.gif', {
        allowedImagePrefixes: ['https://cdn.myapp.com'],
        defaultOrigin: 'https://cdn.myapp.com',
      })
      expect(result).toMatch(/^https:\/\/cdn\.myapp\.com/)
    })

    it('allowedImagePrefixes does not restrict href attributes', () => {
      expect(validateProp('href', 'https://any.com/page', { allowedImagePrefixes: ['https://cdn.myapp.com'] })).toBe(
        'https://any.com/page'
      )
    })
  })

  describe('media and document src', () => {
    const options = { allowedImagePrefixes: ['https://cdn.example'] }

    it.each(['video', 'iframe', 'audio', 'embed'])('rejects %s src off the image prefix list', (tag) => {
      expect(validateProp('src', 'https://tracker.example/x.mp4', options, tag)).toBe(REJECTED_PROP)
    })

    it.each(['video', 'iframe'])('keeps %s src on the image prefix list', (tag) => {
      expect(validateProp('src', 'https://cdn.example/x.mp4', options, tag)).toBe('https://cdn.example/x.mp4')
    })

    it.each(['video', 'iframe'])('rejects a data: %s src even when data images are allowed', (tag) => {
      expect(validateProp('src', 'data:image/png;base64,iVBORw0KGgo=', { allowDataImages: true }, tag)).toBe(
        REJECTED_PROP
      )
    })

    it('keeps a raster data image on an img src', () => {
      const data = 'data:image/png;base64,iVBORw0KGgo='
      expect(validateProp('src', data, { allowDataImages: true }, 'img')).toBe(data)
    })
  })

  describe('unparseable URLs', () => {
    // The browser cannot load them, but a markdown renderer may normalize them into a URL that loads
    const urls = ['https://myapp.com:::/img/../../evil.com/x.png', 'https://myapp.com:99999/x', 'http://[::1/x']

    it.each(urls)('rejects %s when prefixes are set', (url) => {
      expect(validateProp('src', url, { allowedImagePrefixes: ['https://myapp.com/img/'] })).toBe(REJECTED_PROP)
      expect(validateProp('href', url, { allowedLinkPrefixes: ['https://myapp.com'] })).toBe(REJECTED_PROP)
    })

    it.each(urls)('rejects %s when protocols are restricted', (url) => {
      expect(validateProp('href', url, { allowedProtocols: ['https'] })).toBe(REJECTED_PROP)
    })

    it.each(urls)('keeps %s without restrictions', (url) => {
      expect(validateProp('href', url)).toBe(url)
    })

    it('keeps relative URLs with prefixes set', () => {
      expect(validateProp('href', '/a:b::c', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe('/a:b::c')
    })
  })

  describe('percent-encoded URLs', () => {
    const options = { allowedLinkPrefixes: ['https://myapp.com'], allowedImagePrefixes: ['https://myapp.com/img/'] }

    // The browser keeps %2F / %5C in the authority: everything before "@" is userinfo.
    it.each([
      'https://myapp.com%2F@evil.com/x',
      'https://myapp.com%2f@evil.com/x',
      'https://myapp.com%5C@evil.com/x',
      'https://myapp.com&#37;2F@evil.com/x',
    ])('blocks %s, which the browser loads from another host', (url) => {
      expect(validateProp('href', url, options)).toBe(REJECTED_PROP)
      expect(validateProp('src', url, options)).toBe(REJECTED_PROP)
    })

    it('blocks a src that leaves the allowed path once percent-decoded', () => {
      expect(validateProp('src', 'https://myapp.com/img/..%2F..%2Fprivate/x.png', options)).toBe(REJECTED_PROP)
    })

    it('keeps percent-encoded characters inside an allowed URL', () => {
      expect(validateProp('href', 'https://myapp.com/a%20b?q=%2F', options)).toBe('https://myapp.com/a%20b?q=%2F')
      expect(validateProp('src', 'https://myapp.com/img/%E2%9C%93.png', options)).toBe(
        'https://myapp.com/img/%E2%9C%93.png'
      )
    })

    it('rewrites the browser reading to defaultOrigin', () => {
      const result = validateProp('href', 'https://myapp.com%2F@evil.com/x', {
        ...options,
        defaultOrigin: 'https://myapp.com',
      })
      expect(typeof result).toBe('string')
      expect(new URL(result as string).origin).toBe('https://myapp.com')
    })
  })

  describe('style', () => {
    const options = { allowedImagePrefixes: ['https://cdn.myapp.com'] }

    it.each([
      'color:red; width:calc(100% - 2px)',
      'background:url(https://cdn.myapp.com/a.png)',
      "background:url('/a.png') no-repeat",
      'mask:url(#m)',
      'background:url()',
      // Strings outside url() are never fetched
      "content:'url(https://evil.com/x)'",
      // No comments inside an unquoted url(): a same-origin path
      'background:url(/*x*/https://evil.com/x)',
    ])('keeps %j', (style) => {
      expect(validateProp('style', style, options)).toBe(style)
    })

    it.each([
      'background:url(https://evil.com/?secret)',
      "background:url('https://evil.com/?secret')",
      'background:url(  "https://evil.com/?secret"  )',
      'background:URL(https://evil.com/?secret)',
      'background:url(//evil.com/?secret)',
      'background:url(https://evil.com/?secret',
      'background:/**/url(https://evil.com/?secret)',
      'cursor:url(https://cdn.myapp.com/c.cur), url(https://evil.com/c.cur), auto',
      "font-family:'a(b'; background:url(https://evil.com/?secret)",
      '--bg:url(https://evil.com/?secret)',
      "background-image:image-set('https://evil.com/a.png' 1x)",
      'background-image:-webkit-image-set(url(https://evil.com/a.png) 1x)',
      'background:url(javascript:alert(1))',
      'background:url(https://cdn.myapp.com%2F@evil.com/x)',
    ])('rejects %j', (style) => {
      expect(validateProp('style', style, options)).toBe(REJECTED_PROP)
    })

    it.each([
      ['an escaped function name', 'background:u\\72l(https://evil.com/?secret)'],
      ['a long escape with its whitespace', 'background:u\\000072 l(https://evil.com/?secret)'],
      ['an escape in the URL', 'background:url(\\68ttps://evil.com/?secret)'],
      ['an escaped colon', 'background:url(https\\3a //evil.com/?secret)'],
      ['a line continuation in a string', 'background:url("https://evil.com/\\\n?secret")'],
      ['entity-encoded quotes', 'background:url(&quot;https://evil.com/?secret&quot;)'],
      ['a quote inside a comment', "/* ' */ background:url('https://evil.com/?secret')"],
      ['an escaped quote outside a string', "a:x\\27 ; background:url(https://evil.com/?secret); b:'"],
      ['a CRLF after an escape', 'background:u\\72\r\nl(https://evil.com/?secret)'],
      ['an escaped paren in the URL', 'background:url(https://evil.com/\\)?secret)'],
    ])('rejects %s', (_, style) => {
      expect(validateProp('style', style, options)).toBe(REJECTED_PROP)
    })

    it('checks style objects from bindings', () => {
      expect(validateProp(':style', '{"backgroundImage":"url(https://evil.com/?secret)"}', options)).toBe(REJECTED_PROP)
      expect(validateProp(':style', '{"color":"red"}', options)).toBe('{"color":"red"}')
    })

    it('does not rewrite to defaultOrigin', () => {
      expect(
        validateProp('style', 'background:url(https://evil.com/x.png)', {
          ...options,
          defaultOrigin: 'https://cdn.myapp.com',
        })
      ).toBe(REJECTED_PROP)
    })

    it('leaves style alone without prefix options, except unsafe protocols', () => {
      expect(validateProp('style', 'background:url(https://any.com/a.png)')).toBe(
        'background:url(https://any.com/a.png)'
      )
      expect(validateProp('style', 'background:url(javascript:alert(1))')).toBe(REJECTED_PROP)
    })

    it('scans long styles in linear time', () => {
      const run = (n: number) => {
        const style = 'url('.repeat(n) + '\\'.repeat(n) + "'".repeat(n) + '/*'.repeat(n)
        const start = performance.now()
        validateProp('style', style, options)
        return performance.now() - start
      }
      run(1000)
      expect(run(100_000)).toBeLessThan(500)
    })
  })

  describe('longdesc', () => {
    it('is checked as a link URL', () => {
      expect(validateProp('longdesc', 'javascript:alert(1)')).toBe(REJECTED_PROP)
      expect(validateProp('longdesc', 'https://evil.com/x', { allowedLinkPrefixes: ['https://myapp.com'] })).toBe(
        REJECTED_PROP
      )
      expect(validateProp('longdesc', '/about')).toBe('/about')
    })
  })

  describe('srcset', () => {
    const options = { allowedImagePrefixes: ['https://cdn.myapp.com'] }

    it('keeps a srcset whose candidates all match', () => {
      const srcset = 'https://cdn.myapp.com/a.png 1x, https://cdn.myapp.com/b.png 2x, /c.png 480w'
      expect(validateProp('srcset', srcset, options)).toBe(srcset)
    })

    it.each([
      'https://evil.com/x.png',
      'https://evil.com/x.png 1x',
      'https://cdn.myapp.com/a.png 1x, https://evil.com/x.png 2x',
      'https://cdn.myapp.com/a.png 1x,https://evil.com/x.png',
      'https://cdn.myapp.com/a.png, https://evil.com/x.png',
      '  ,https://evil.com/x.png  ',
      '//evil.com/x.png 2x',
      'javascript:alert(1)',
      'https://myapp.com%2F@evil.com/x.png 1x',
    ])('rejects %j', (srcset) => {
      expect(validateProp('srcset', srcset, options)).toBe(REJECTED_PROP)
    })

    it('reads a comma inside a URL as part of the URL, like the browser', () => {
      // No whitespace before the comma: one candidate, a path on cdn.myapp.com
      const srcset = 'https://cdn.myapp.com/a.png,https://evil.com/x.png'
      expect(validateProp('srcset', srcset, options)).toBe(srcset)
    })

    it('rejects a disallowed candidate hidden after a parenthesized descriptor', () => {
      expect(validateProp('srcset', '/a.png 1x (foo, https://evil.com/x.png), https://evil.com/y.png', options)).toBe(
        REJECTED_PROP
      )
    })

    it('checks the prefixes for imagesrcset and bound srcset too', () => {
      expect(validateProp('imagesrcset', 'https://evil.com/x.png 1x', options)).toBe(REJECTED_PROP)
      expect(validateProp(':srcset', '"https://evil.com/x.png 1x"', options)).toBe(REJECTED_PROP)
    })

    it('blocks data: candidates when allowDataImages is false', () => {
      expect(validateProp('srcset', 'data:image/png;base64,abc 1x', { allowDataImages: false })).toBe(REJECTED_PROP)
    })

    it('rewrites disallowed candidates to defaultOrigin in place', () => {
      expect(
        validateProp('srcset', '/a.png 1x, https://evil.com/b.png 2x', {
          ...options,
          defaultOrigin: 'https://cdn.myapp.com',
        })
      ).toBe('/a.png 1x, https://cdn.myapp.com/b.png 2x')
    })

    it('rejects a non-string srcset', () => {
      expect(validateProp(':srcset', '["https://evil.com/x.png"]', options)).toBe(REJECTED_PROP)
    })

    it('leaves srcset alone without prefix options', () => {
      expect(validateProp('srcset', 'https://any.com/a.png 1x')).toBe('https://any.com/a.png 1x')
    })
  })

  describe('allowDataImages', () => {
    it('allows data: src by default', () => {
      expect(validateProp('src', 'data:image/png;base64,abc')).not.toBe(REJECTED_PROP)
    })

    it('blocks data: src when allowDataImages is false', () => {
      expect(validateProp('src', 'data:image/png;base64,abc', { allowDataImages: false })).toBe(REJECTED_PROP)
    })

    it('blocks data:image/svg+xml src when allowDataImages is false', () => {
      expect(validateProp('src', 'data:image/svg+xml,<svg/>', { allowDataImages: false })).toBe(REJECTED_PROP)
    })

    it('does not affect href when allowDataImages is false', () => {
      // allowDataImages only controls src; data:text/* is still blocked by the unsafe prefix list
      expect(validateProp('href', 'https://example.com', { allowDataImages: false })).toBe('https://example.com')
    })

    it('data:text/html in href is always blocked regardless of allowDataImages', () => {
      expect(validateProp('href', 'data:text/html,<script>evil()</script>', { allowDataImages: true })).toBe(
        REJECTED_PROP
      )
    })
  })

  describe('xlink:href', () => {
    it('allows safe xlink:href values', () => {
      expect(validateProp('xlinkhref', 'https://example.com')).toBe('https://example.com')
      expect(validateProp('xLinkHref', 'https://example.com')).toBe('https://example.com')
      expect(validateProp('xlink:href', 'https://example.com')).toBe('https://example.com')
      expect(validateProp('xlinkhref', '/relative/path')).toBe('/relative/path')
    })

    it('blocks javascript: xlink:href', () => {
      expect(validateProp('xlink:href', 'javascript:alert(1)')).toBe(REJECTED_PROP)
    })
  })

  describe('URL props beyond href/src', () => {
    it('blocks script URLs in `to`, `*Url`, `*Link`, `*Src` and other URL attributes', () => {
      const payloads: Array<[string, string]> = [
        ['to', 'javascript:alert(1)'],
        ['To', 'JaVaScRiPt:alert(1)'],
        ['to', 'javascript&#58;alert(1)'],
        ['to', 'javascript%3Aalert(1)'],
        [':to', '"javascript:alert(1)"'],
        ['imageUrl', 'javascript:alert(1)'],
        ['cta-link', 'vbscript:msgbox(1)'],
        ['avatar_src', 'data:text/html,<script>alert(1)</script>'],
        ['action', 'javascript:alert(1)'],
        ['poster', 'javascript:alert(1)'],
      ]
      for (const [attribute, value] of payloads) {
        expect(validateProp(attribute, value), `${attribute}="${value}"`).toBe(REJECTED_PROP)
      }
    })

    it('keeps safe URLs in URL props', () => {
      for (const value of ['https://nuxt.com', 'mailto:hi@nuxt.com', '/docs', '#anchor', 'docs/page']) {
        expect(validateProp('to', value)).toBe(value)
      }
    })

    it('applies the image policy to *src props and the link policy to `to`', () => {
      expect(validateProp('avatarSrc', 'data:image/png;base64,abc', { allowDataImages: false })).toBe(REJECTED_PROP)
      expect(validateProp('avatarSrc', 'data:image/png;base64,abc')).toBe('data:image/png;base64,abc')
      expect(validateProp('to', 'http://example.com', { allowedProtocols: ['https'] })).toBe(REJECTED_PROP)
    })

    it('does not treat prose in non-URL props as a URL', () => {
      expect(validateProp('title', 'JavaScript: the good parts')).toBe('JavaScript: the good parts')
      expect(validateProp('label', 'javascript:alert(1)')).toBe('javascript:alert(1)')
      expect(validateProp('tooltip', 'data:text/html is blocked')).toBe('data:text/html is blocked')
    })

    it('keeps route objects in `to`', () => {
      expect(validateProp(':to', { path: '/docs', query: { q: 'x' } })).toEqual({ path: '/docs', query: { q: 'x' } })
    })

    it('applies allowedLinkPrefixes to nested route paths', () => {
      const options = { allowedLinkPrefixes: ['https://good.example'] }
      expect(validateProp(':to', { path: 'https://evil.example' }, options)).toEqual({})
      expect(validateProp(':to', '{"path":"https://evil.example"}', options)).toBe('{}')
      expect(validateProp(':to', { href: 'https://evil.example' }, options)).toEqual({})
      expect(validateProp(':to', { path: '/docs', query: { q: 'x' } }, options)).toEqual({
        path: '/docs',
        query: { q: 'x' },
      })
    })
  })

  describe('SVG animation', () => {
    it('blocks attributeName targeting href in any form', () => {
      expect(validateProp('attributeName', 'href')).toBe(REJECTED_PROP)
      expect(validateProp('attributename', 'xlink:href')).toBe(REJECTED_PROP)
      expect(validateProp('attributeName', 'HREF')).toBe(REJECTED_PROP)
      expect(validateProp('attributeName', 'hr&#101;f')).toBe(REJECTED_PROP)
      expect(validateProp(':attributeName', '"href"')).toBe(REJECTED_PROP)
    })

    it('keeps animations of other attributes', () => {
      expect(validateProp('attributeName', 'opacity')).toBe('opacity')
      expect(validateProp('values', '0;1')).toBe('0;1')
    })
  })

  describe('markup props', () => {
    it('blocks *Html / *-html props', () => {
      for (const attribute of ['labelHtml', 'label-html', 'descriptionHtml', 'suffix_html', ':labelHtml', 'v-html']) {
        expect(validateProp(attribute, '<img src=x onerror=alert(1)>'), attribute).toBe(REJECTED_PROP)
      }
    })

    it('keeps props that only contain "html" mid-name', () => {
      expect(validateProp('htmlFor', 'email')).toBe('email')
    })
  })

  describe('Vue `.prop` and `^attr` prefixes', () => {
    it('validates the prop name behind the prefix', () => {
      const payloads: Array<[string, string]> = [
        ['.innerHTML', '<img src=x onerror=alert(1)>'],
        ['^innerHTML', '<img src=x onerror=alert(1)>'],
        ['.textContent', 'overlay'],
        ['^onclick', 'alert(1)'],
        ['.onclick', 'alert(1)'],
        [':.innerHTML', '"<img src=x onerror=alert(1)>"'],
        ['^href', 'javascript:alert(1)'],
        ['.srcdoc', '<script>alert(1)</script>'],
      ]
      for (const [attribute, value] of payloads) {
        expect(validateProp(attribute, value), attribute).toBe(REJECTED_PROP)
      }
    })

    it('keeps safe prefixed props', () => {
      expect(validateProp('.title', 'hello')).toBe('hello')
      expect(validateProp('^href', 'https://example.com')).toBe('https://example.com')
    })
  })

  describe('nested values', () => {
    it('removes unsafe keys and URLs at any depth', () => {
      const value = [
        {
          label: 'Docs',
          to: 'javascript:alert(1)',
          onClick: 'alert(2)',
          labelHtml: '<img src=x onerror=alert(3)>',
          '.innerHTML': '<b>x</b>',
          children: [{ label: 'Deep', href: 'javascript:alert(4)', avatar: { src: 'javascript:alert(5)', alt: 'a' } }],
        },
        { label: 'Safe', to: '/docs' },
      ]
      expect(validateProp(':links', value)).toEqual([
        { label: 'Docs', children: [{ label: 'Deep', avatar: { alt: 'a' } }] },
        { label: 'Safe', to: '/docs' },
      ])
    })

    it('validates array items against the prop name', () => {
      expect(validateProp(':hrefs', ['javascript:alert(1)', '/ok', ['javascript:alert(2)']])).toEqual(['/ok', []])
      expect(validateProp(':items', ['JavaScript: the good parts'])).toEqual(['JavaScript: the good parts'])
    })

    it('sanitizes JSON-encoded binding strings and re-encodes them', () => {
      const result = validateProp(':links', '[{"to":"javascript:alert(1)","label":"x"},{"to":"/ok"}]')
      expect(JSON.parse(result as string)).toEqual([{ label: 'x' }, { to: '/ok' }])
    })

    it('passes nested options through', () => {
      expect(validateProp(':item', { to: 'http://example.com', label: 'x' }, { allowedProtocols: ['https'] })).toEqual({
        label: 'x',
      })
    })

    it('keeps a JSON `__proto__` key as data instead of a prototype', () => {
      const result = validateProp(':item', JSON.parse('{"__proto__":{"polluted":true},"label":"x"}')) as object
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
      expect((result as Record<string, unknown>).polluted).toBeUndefined()
    })
  })

  describe('Vue directive form', () => {
    it('blocks Vue directive-form event handlers and unsafe URLs', () => {
      const payloads: Array<[string, string]> = [
        [':onerror', 'alert(1)'],
        [':onload', 'alert(1)'],
        ['v-bind:onerror', 'alert(1)'],
        ['@click', 'alert(1)'],
        ['v-on:click', 'alert(1)'],
        [':href', 'javascript:alert(1)'],
        ['v-bind:href', 'javascript:alert(1)'],
        [':src', 'javascript:alert(1)'],
        ['v-bind:src', 'data:text/html,<script>alert(1)</script>'],
      ]

      for (const [attribute, value] of payloads) {
        expect(validateProp(attribute, value), `${attribute}="${value}"`).toBe(REJECTED_PROP)
      }
    })

    it('allows safe Vue directive-form href and src values', () => {
      expect(validateProp(':href', 'https://example.com')).toBe('https://example.com')
      expect(validateProp('v-bind:href', '/relative/path')).toBe('/relative/path')
      expect(validateProp(':src', 'https://example.com/image.png')).toBe('https://example.com/image.png')
    })
  })
})

describe('validateProps', () => {
  it('returns empty object for undefined props', () => {
    expect(validateProps('div', undefined)).toEqual({})
  })

  it('returns empty object for empty props', () => {
    expect(validateProps('div', {})).toEqual({})
  })

  it('strips all props from unsafe tags', () => {
    expect(validateProps('object', { data: '/foo', type: 'text/html' })).toEqual({})
  })

  it('removes unsafe event handler props', () => {
    const result = validateProps('div', { onclick: 'evil()', class: 'safe' })
    expect(result).not.toHaveProperty('onclick')
    expect(result).toHaveProperty('class', 'safe')
  })

  it('removes empty id attribute', () => {
    const result = validateProps('div', { id: '', class: 'foo' })
    expect(result).not.toHaveProperty('id')
    expect(result).toHaveProperty('class', 'foo')
  })

  it('keeps non-empty id attribute', () => {
    const result = validateProps('div', { id: 'main' })
    expect(result).toHaveProperty('id', 'main')
  })

  it('warns when removing an unsafe attribute', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    validateProps('a', { href: 'javascript:evil()' })
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('removing unsafe attribute'))
    spy.mockRestore()
  })

  it('keeps a prop whose value is the boolean `false` (#367)', () => {
    const result = validateProps('div', { pagination: false, count: 3 })
    expect(result).toEqual({ pagination: false, count: 3 })
  })

  it('keeps multiple boolean props alongside other types (#367)', () => {
    const result = validateProps('comp', { enabled: false, active: true, label: 'hi' })
    expect(result).toEqual({ enabled: false, active: true, label: 'hi' })
  })

  it('does not warn when keeping a boolean `false` prop', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    validateProps('div', { pagination: false })
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('keeps parser metadata under `$` untouched', () => {
    const result = validateProps('svg', { $: { html: 1, block: 0 }, onclick: 'x' })
    expect(result).toEqual({ $: { html: 1, block: 0 } })
  })

  it('passes options through to prop validation', () => {
    const result = validateProps('a', { href: 'http://example.com' }, { allowedProtocols: ['https'] })
    expect(result).not.toHaveProperty('href')
  })
})

describe('validateProps – unsafe tag case bypass', () => {
  it('strips all props from OBJECT (uppercase)', () => {
    expect(validateProps('OBJECT', { data: '/foo', type: 'text/html' })).toEqual({})
  })

  it('strips all props from Object (mixed case)', () => {
    expect(validateProps('Object', { data: '/foo' })).toEqual({})
  })
})

describe('data: URLs', () => {
  it('blocks every non-image MIME type, not only `text/*`', () => {
    expect(validateProp('src', 'data:application/xhtml+xml,<x/>')).toBe(REJECTED_PROP)
    expect(isUnsafeUrlValue('data:application/xhtml+xml,<x/>')).toBe(true)
  })

  it('only allows a data image on a `src`-like key', () => {
    expect(validateProp('src', 'data: image/png;base64,abc')).not.toBe(REJECTED_PROP)
    expect(validateProp('href', 'data:image/png;base64,abc')).toBe(REJECTED_PROP)
    expect(isUnsafeUrlValue('data:image/png;base64,abc', 'src')).toBe(false)
    expect(isUnsafeUrlValue('data:image/png;base64,abc', 'poster')).toBe(false)
    // Without a key the floor is strict, and `href`/`to` never load an image.
    expect(isUnsafeUrlValue('data:image/png;base64,abc')).toBe(true)
    expect(isUnsafeUrlValue('data:image/png;base64,abc', 'href')).toBe(true)
  })

  it('allows only raster data images, never SVG or other MIME types', () => {
    for (const mime of ['png', 'jpeg', 'jpg', 'gif', 'webp', 'avif', 'bmp', 'x-icon', 'vnd.microsoft.icon']) {
      expect(validateProp('src', `data:image/${mime};base64,abc`), mime).not.toBe(REJECTED_PROP)
    }
    for (const mime of ['svg+xml', 'svg', 'xhtml+xml', 'tiff', 'heic']) {
      expect(validateProp('src', `data:image/${mime};base64,abc`), mime).toBe(REJECTED_PROP)
    }
  })

  it('rejects any data: URL on an element that loads a document or media', () => {
    for (const tag of ['iframe', 'embed', 'frame', 'script', 'audio', 'video', 'track']) {
      expect(validateProps(tag, { src: 'data:image/svg+xml,<svg/>' }), tag).not.toHaveProperty('src')
      expect(validateProps(tag, { src: 'data:image/png;base64,abc' }), tag).not.toHaveProperty('src')
    }
  })

  it('keeps raster data images on image elements', () => {
    expect(validateProps('img', { src: 'data:image/png;base64,abc' })).toHaveProperty('src')
    expect(validateProps('source', { src: 'data:image/png;base64,abc' })).toHaveProperty('src')
    expect(validateProps('video', { poster: 'data:image/png;base64,abc' })).toHaveProperty('poster')
    expect(validateProps('img', { src: 'data:image/svg+xml,<svg/>' })).not.toHaveProperty('src')
  })
})

describe('dataImageTypes', () => {
  const svg = 'data:image/svg+xml;base64,PHN2Zy8+'
  const withSvg = { dataImageTypes: ['image/png', 'image/svg+xml'] }

  it('allows a listed MIME type where the element loads an image', () => {
    expect(validateProps('img', { src: svg }, withSvg)).toHaveProperty('src', svg)
    expect(validateProps('source', { srcset: `${svg} 1x, /a.png 2x` }, withSvg)).toHaveProperty('srcset')
    expect(validateProp('style', `background-image: url(${svg})`, withSvg)).not.toBe(REJECTED_PROP)
  })

  it('rejects SVG without the option', () => {
    expect(validateProps('img', { src: svg })).not.toHaveProperty('src')
    expect(validateProps('source', { srcset: `${svg} 1x` })).not.toHaveProperty('srcset')
  })

  it('keeps rejecting data: URLs in links and on document or media elements', () => {
    expect(validateProps('a', { href: svg }, withSvg)).not.toHaveProperty('href')
    for (const tag of ['iframe', 'embed', 'frame', 'script', 'video']) {
      expect(validateProps(tag, { src: svg }, withSvg), tag).not.toHaveProperty('src')
    }
  })

  it('replaces the default list', () => {
    expect(validateProp('src', 'data:image/jpeg;base64,abc', withSvg)).toBe(REJECTED_PROP)
    expect(validateProp('src', 'data:image/png;base64,abc', { dataImageTypes: ['image/png'] })).not.toBe(REJECTED_PROP)
    expect(validateProp('src', svg, { dataImageTypes: ['image/png'] })).toBe(REJECTED_PROP)
  })

  it('rejects every data: image with an empty list', () => {
    expect(validateProp('src', 'data:image/png;base64,abc', { dataImageTypes: [] })).toBe(REJECTED_PROP)
  })

  it('matches MIME types case-insensitively on both sides and ignores surrounding spaces', () => {
    expect(validateProp('src', 'data:IMAGE/SVG+XML,<svg/>', withSvg)).not.toBe(REJECTED_PROP)
    expect(validateProp('src', 'data: image/svg+xml ;base64,abc', withSvg)).not.toBe(REJECTED_PROP)
    expect(validateProp('src', 'data:image/svg+xml,<svg/>', { dataImageTypes: ['Image/SVG+XML'] })).not.toBe(
      REJECTED_PROP
    )
  })

  it('is ignored when allowDataImages is false', () => {
    expect(validateProp('src', svg, { ...withSvg, allowDataImages: false })).toBe(REJECTED_PROP)
  })
})

describe('sanitizeData', () => {
  it('drops event handler and markup keys at any depth, whatever their case or prefix', () => {
    const data = {
      title: 'Page',
      onclick: 'x()',
      '^onMouseOver': 'x()',
      links: [{ label: 'Docs', '.innerHTML': '<b>x</b>', TextContent: 'x' }],
      hero: { card: { srcdoc: '<b>x</b>', '@click': 'x()' } },
    }

    expect(sanitizeData(data)).toEqual([
      'onclick',
      '^onMouseOver',
      'links.0..innerHTML',
      'links.0.TextContent',
      'hero.card.srcdoc',
      'hero.card.@click',
    ])
    expect(data).toEqual({ title: 'Page', links: [{ label: 'Docs' }], hero: { card: {} } })
  })

  it('drops unsafe URLs in URL keys, at any depth', () => {
    const data = {
      home: { to: 'javascript:alert(1)' },
      course: { url: ' JavaScript:alert(1)' },
      agency: { link: 'java\tscript:x', website: 'https://comark.dev' },
      coverSrc: 'data: text/html,x',
    }

    expect(sanitizeData(data)).toEqual(['home.to', 'course.url', 'agency.link', 'coverSrc'])
    expect(data).toEqual({ home: {}, course: {}, agency: { website: 'https://comark.dev' } })
  })

  it('keeps safe URLs, and prose under other keys, like `validateProp()`', () => {
    const data = {
      title: 'JavaScript: the good parts',
      note: 'Note: none',
      price: '100%',
      to: '/docs',
      href: 'mailto:hello@comark.dev',
      imageSrc: 'data:image/png;base64,abc',
    }
    const copy = structuredClone(data)

    expect(sanitizeData(data)).toEqual([])
    expect(data).toEqual(copy)
  })

  it('passes the URL options through', () => {
    expect(sanitizeData({ imageSrc: 'data:image/png;base64,abc' }, { allowDataImages: false })).toEqual(['imageSrc'])

    const data = { link: 'https://evil.com/path' }
    expect(
      sanitizeData(data, { allowedLinkPrefixes: ['https://comark.dev'], defaultOrigin: 'https://comark.dev' })
    ).toEqual([])
    expect(data.link).toBe('https://comark.dev/path')
  })

  it('drops an `as` or `is` naming a blocked or unsafe tag, or one outside `allowedTags`', () => {
    const data = { hero: { as: 'SCRIPT' }, card: { is: 'object' }, section: { as: 'section', is: 'section' } }

    expect(sanitizeData(data, { blockedTags: ['script'] })).toEqual(['hero.as', 'card.is'])
    expect(data.section).toEqual({ as: 'section', is: 'section' })
    expect(sanitizeData({ hero: { is: 'aside' } }, { allowedTags: ['section'] })).toEqual(['hero.is'])
  })

  it('drops an `as` or `is` binding no check can follow', () => {
    const data = { hero: { ':as': 'frontmatter.tag', ':is': '"script"' }, card: { ':as': '"section"' } }

    expect(sanitizeData(data, { blockedTags: ['script'] })).toEqual(['hero.:as', 'hero.:is'])
    expect(data.card).toEqual({ ':as': '"section"' })
  })

  it('checks array items against their array name, closing the hole a dropped one leaves', () => {
    const data = { links: ['/docs', 'javascript:alert(1)', '/blog'], tags: ['javascript: tips'] }

    expect(sanitizeData(data)).toEqual(['links.1'])
    expect(data).toEqual({ links: ['/docs', '/blog'], tags: ['javascript: tips'] })
  })

  it('walks a shared or cyclic object once', () => {
    const link: Record<string, unknown> = { label: 'Docs', onclick: 'x()' }
    link.self = link

    expect(sanitizeData({ links: [link, link] })).toEqual(['links.0.onclick'])
  })

  it('checks a shared array under each name, as a YAML alias can reuse it', () => {
    const shared = ['/docs', 'javascript:alert(1)']
    const data = { tags: shared, links: shared }

    expect(sanitizeData(data)).toEqual(['links.1'])
    expect(data).toEqual({ tags: ['/docs'], links: ['/docs'] })
  })

  it('compacts a large array without overflowing the stack', () => {
    const data = { links: [...Array.from({ length: 300_000 }, () => 0), 'javascript:alert(1)'] }

    expect(sanitizeData(data)).toEqual(['links.300000'])
    expect(data.links).toHaveLength(300_000)
  })

  it('leaves scalars and safe data untouched', () => {
    const data = {
      title: 'Installation',
      navigation: { icon: 'i-lucide-play' },
      enabled: false,
      count: 3,
      date: '2026-10-13',
    }
    const copy = structuredClone(data)

    expect(sanitizeData(data)).toEqual([])
    expect(data).toEqual(copy)
    expect(sanitizeData('hello')).toEqual([])
    expect(sanitizeData(null)).toEqual([])
  })
})
