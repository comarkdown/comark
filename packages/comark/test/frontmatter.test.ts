import { describe, expect, it, vi } from 'vitest'
import frontmatter, { parseFrontmatter } from '../src/plugins/frontmatter'
import { renderFrontmatter } from '../src/render/index'
import { createMarkdownParser, parseMarkdown } from '../src/index'

describe('parseFrontmatter', () => {
  it('should parse simple frontmatter', () => {
    const input = `---
title: Hello World
---

Content here`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({ title: 'Hello World' })
    expect(result.content.trim()).toBe('Content here')
  })

  it('should parse frontmatter with multiple fields', () => {
    const input = `---
title: My Post
author: John Doe
date: 2024-01-15
draft: false
---

# Heading`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({
      title: 'My Post',
      author: 'John Doe',
      date: '2024-01-15',
      draft: false,
    })
    expect(result.content.trim()).toBe('# Heading')
  })

  it('should parse frontmatter with nested objects', () => {
    const input = `---
title: Nested
meta:
  description: A description
  keywords:
    - one
    - two
---

Content`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({
      title: 'Nested',
      meta: {
        description: 'A description',
        keywords: ['one', 'two'],
      },
    })
  })

  it('should parse frontmatter with arrays', () => {
    const input = `---
tags:
  - javascript
  - typescript
  - vue
---

Content`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({
      tags: ['javascript', 'typescript', 'vue'],
    })
  })

  it('should return empty data when no frontmatter', () => {
    const input = `# Just Markdown

No frontmatter here.`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({})
    expect(result.content).toBe(input)
  })

  it('should return empty data when --- is not at start', () => {
    const input = `Some text
---
title: Not Frontmatter
---`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({})
    expect(result.content).toBe(input)
  })

  it('should handle frontmatter without closing delimiter', () => {
    const input = `---
title: Unclosed`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({})
    expect(result.content).toBe(input)
  })

  it('should handle empty frontmatter', () => {
    const input = `---
---

Content`
    const result = parseFrontmatter(input)
    // Empty frontmatter string is falsy, so the block is not processed
    // and the entire input is returned as content
    expect(result.data).toEqual({})
    expect(result.content).toBe(input)
  })

  it('should handle comment-only frontmatter without throwing', () => {
    const input = `---
# no metadata yet
---

Content`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({})
    expect(result.content.trim()).toBe('Content')
  })

  it('should handle whitespace-only frontmatter without throwing', () => {
    const input = '---\n   \n---\n\nContent'
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({})
    expect(result.content.trim()).toBe('Content')
  })

  it('should throw for malformed YAML in frontmatter', () => {
    const input = `---
foo: [1,2
---

Content`
    expect(() => parseFrontmatter(input)).toThrow()
  })

  it('should warn and strip malformed YAML frontmatter in the frontmatter plugin', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const input = `---
foo: [1,2
---

Content`
    const result = await parseMarkdown(input)
    expect(result.frontmatter).toEqual({})
    expect(result.nodes).toEqual([['p', {}, 'Content']])
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0][0]).toContain('invalid YAML frontmatter')
    warn.mockRestore()
  })

  it('should close frontmatter at a delimiter with trailing spaces', () => {
    const result = parseFrontmatter('---\ntitle: Hello\n--- \t\n\nContent')
    expect(result.data).toEqual({ title: 'Hello' })
    expect(result.content.trim()).toBe('Content')
  })

  it('should find frontmatter after a byte order mark', () => {
    const result = parseFrontmatter('\uFEFF---\ntitle: Hello\n---\n\nContent')
    expect(result.data).toEqual({ title: 'Hello' })
    expect(result.content.trim()).toBe('Content')
  })

  it('should handle frontmatter with special characters', () => {
    const input = `---
title: "Hello: World"
description: "It's a test"
---

Content`
    const result = parseFrontmatter(input)
    expect(result.data.title).toBe('Hello: World')
    expect(result.data.description).toBe("It's a test")
  })

  it('should handle CRLF line endings', () => {
    const input = '---\r\ntitle: Windows\r\n---\r\n\r\nContent'
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({ title: 'Windows' })
    expect(result.content.trim()).toBe('Content')
  })

  it.each(['----', '-----', '---x', '--- x', '---\\'])('does not open frontmatter on a %j line', (opener) => {
    const input = `${opener}\ntitle: a\n---\n\nBody`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({})
    expect(result.frontmatterText).toBe('')
    expect(result.content).toBe(input)
  })

  it('opens frontmatter on `---` followed by trailing spaces, tabs or CRLF', () => {
    for (const opener of ['--- ', '---\t', '---  \t ', '---\r']) {
      const result = parseFrontmatter(`${opener}\ntitle: a\n---\n\nBody`)
      expect(result.data).toEqual({ title: 'a' })
      expect(result.content.trim()).toBe('Body')
    }
    const crlf = parseFrontmatter('--- \r\ntitle: a\r\n---\r\n\r\nBody')
    expect(crlf.data).toEqual({ title: 'a' })
    expect(crlf.content.trim()).toBe('Body')
  })

  it('keeps the BOM-prefixed opener rule exact', () => {
    expect(parseFrontmatter('\uFEFF---\ntitle: a\n---\nBody').data).toEqual({ title: 'a' })
    expect(parseFrontmatter('\uFEFF----\ntitle: a\n---\nBody').data).toEqual({})
  })

  it('should handle frontmatter with numbers', () => {
    const input = `---
count: 42
price: 19.99
negative: -5
---

Content`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({
      count: 42,
      price: 19.99,
      negative: -5,
    })
  })

  it('should handle frontmatter with boolean values', () => {
    const input = `---
published: true
draft: false
---

Content`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({
      published: true,
      draft: false,
    })
  })

  it('should handle frontmatter with null values', () => {
    const input = `---
title: Test
description: null
---

Content`
    const result = parseFrontmatter(input)
    expect(result.data).toEqual({
      title: 'Test',
      description: null,
    })
  })

  it('should preserve content after frontmatter exactly', () => {
    const input = `---
title: Test
---

# Heading

Paragraph with **bold** and *italic*.

- List item 1
- List item 2`
    const result = parseFrontmatter(input)
    expect(result.content).toContain('# Heading')
    expect(result.content).toContain('**bold**')
    expect(result.content).toContain('- List item 1')
  })
})

describe('renderFrontmatter', () => {
  it('should render simple frontmatter with content', () => {
    const data = { title: 'Hello World' }
    const content = 'Content here'
    const result = renderFrontmatter(data, content)
    expect(result).toContain('---')
    expect(result).toContain('title: Hello World')
    expect(result).toContain('Content here')
  })

  it('should render frontmatter without content', () => {
    const data = { title: 'Hello', author: 'John' }
    const result = renderFrontmatter(data)
    expect(result).toContain('title: Hello')
    expect(result).toContain('author: John')
    expect(result).not.toContain('---')
  })

  it('should return just content when data is empty', () => {
    const result = renderFrontmatter({}, 'Just content')
    expect(result.trim()).toBe('Just content')
    expect(result).not.toContain('---')
  })

  it('should return just content when data is null', () => {
    const result = renderFrontmatter(null, 'Just content')
    expect(result.trim()).toBe('Just content')
  })

  it('should return just content when data is undefined', () => {
    const result = renderFrontmatter(undefined, 'Just content')
    expect(result.trim()).toBe('Just content')
  })

  it('should render nested objects', () => {
    const data = {
      title: 'Test',
      meta: {
        description: 'A description',
      },
    }
    const result = renderFrontmatter(data, 'Content')
    expect(result).toContain('title: Test')
    expect(result).toContain('meta:')
    expect(result).toContain('description: A description')
  })

  it('should render arrays', () => {
    const data = {
      tags: ['one', 'two', 'three'],
    }
    const result = renderFrontmatter(data, 'Content')
    expect(result).toContain('tags:')
    expect(result).toContain('- one')
    expect(result).toContain('- two')
    expect(result).toContain('- three')
  })

  it('should handle empty content string', () => {
    const data = { title: 'Test' }
    const result = renderFrontmatter(data, '')
    // Empty content string is falsy, so returns just YAML without delimiters
    expect(result).toContain('title: Test')
    expect(result).not.toContain('---')
  })

  it('should trim content whitespace', () => {
    const data = { title: 'Test' }
    const content = '  \n  Content with spaces  \n  '
    const result = renderFrontmatter(data, content)
    expect(result).toContain('Content with spaces')
  })

  it('should return newline for empty data and no content', () => {
    const result = renderFrontmatter({})
    expect(result).toBe('')
  })

  it('should render boolean values correctly', () => {
    const data = { published: true, draft: false }
    const result = renderFrontmatter(data, 'Content')
    expect(result).toContain('published: true')
    expect(result).toContain('draft: false')
  })

  it('should render number values correctly', () => {
    const data = { count: 42, price: 19.99 }
    const result = renderFrontmatter(data, 'Content')
    expect(result).toContain('count: 42')
    expect(result).toContain('price: 19.99')
  })
})

describe('renderFrontmatter with frontmatterOptions', () => {
  it('should pass lineWidth to js-yaml', () => {
    const data = {
      description: 'This is a very long description that should be wrapped when lineWidth is set to a small value',
    }
    const result = renderFrontmatter(data, 'Content', { lineWidth: 40 })
    expect(result).toContain('---')
    // With lineWidth: 40, js-yaml should wrap the long string
    const lines = result.split('\n')
    const descLines = lines.filter((l) => l.includes('description') || (l.startsWith('  ') && !l.startsWith('  -')))
    expect(descLines.length).toBeGreaterThan(1)

    expect(result).toEqual(`---\ndescription: >-
  This is a very long description that
  should be wrapped when lineWidth is set
  to a small value
---

Content`)
  })

  it('should sort keys when sortKeys is true', () => {
    const data = { zebra: 'last', alpha: 'first', middle: 'mid' }
    const result = renderFrontmatter(data, 'Content', { sortKeys: true })
    const alphaIdx = result.indexOf('alpha')
    const middleIdx = result.indexOf('middle')
    const zebraIdx = result.indexOf('zebra')
    expect(alphaIdx).toBeLessThan(middleIdx)
    expect(middleIdx).toBeLessThan(zebraIdx)
  })

  it('should use custom indent', () => {
    const data = {
      meta: { title: 'Test', nested: { deep: true } },
    }
    const result = renderFrontmatter(data, 'Content', { indent: 4 })
    expect(result).toContain('    title: Test')
  })

  it('should default to lineWidth -1 (no wrapping)', () => {
    const longValue = 'x'.repeat(200)
    const data = { description: longValue }
    const result = renderFrontmatter(data, 'Content')
    // Default: no line wrapping, value stays on one line
    const descLine = result.split('\n').find((l) => l.startsWith('description:'))
    expect(descLine).toContain(longValue)
  })

  it('should override defaults when options provided', () => {
    const data = { title: 'Hello' }
    const result = renderFrontmatter(data, 'Content', { indent: 4 })
    expect(result).toContain('---')
    expect(result).toContain('title: Hello')
    expect(result).toContain('Content')
  })
})

describe('parseFrontmatter and renderFrontmatter roundtrip', () => {
  it('should roundtrip simple frontmatter', () => {
    const original = { title: 'Test', author: 'John' }
    const content = 'Hello World'
    const rendered = renderFrontmatter(original, content)
    const parsed = parseFrontmatter(rendered)
    expect(parsed.data).toEqual(original)
    expect(parsed.content.trim()).toBe(content)
  })

  it('should roundtrip complex frontmatter', () => {
    const original = {
      title: 'Complex',
      tags: ['a', 'b', 'c'],
      meta: {
        views: 100,
        published: true,
      },
    }
    const content = '# Heading\n\nParagraph'
    const rendered = renderFrontmatter(original, content)
    const parsed = parseFrontmatter(rendered)
    expect(parsed.data).toEqual(original)
  })
})

describe('frontmatter default plugin', () => {
  it('parses frontmatter into tree.frontmatter by default', async () => {
    const tree = await parseMarkdown('---\ntitle: Hello\n---\n\n# Hi')
    expect(tree.frontmatter).toEqual({ title: 'Hello' })
    expect(tree.nodes).toEqual([['h1', { id: 'hi' }, 'Hi']])
  })

  it('keeps the paragraph after a `----` thematic break instead of reading it as frontmatter', async () => {
    const tree = await parseMarkdown('----\n\nIntro paragraph.\n\n---\n\nBody\n', { autoClose: false })
    expect(tree.frontmatter).toEqual({})
    expect(tree.nodes).toEqual([
      ['hr', {}],
      ['p', {}, 'Intro paragraph.'],
      ['hr', {}],
      ['p', {}, 'Body'],
    ])
  })

  it('treats --- as markdown when registerDefaultPlugins is false', async () => {
    const tree = await parseMarkdown('---\ntitle: Hello\n---\n\n# Hi', { registerDefaultPlugins: false })
    expect(tree.frontmatter).toEqual({})
    expect(tree.nodes).toEqual([
      ['hr', {}],
      ['h2', { id: 'title-hello' }, 'title: Hello'],
      ['h1', { id: 'hi' }, 'Hi'],
    ])
  })

  it('does not complete a partial frontmatter block when streaming without the frontmatter plugin', async () => {
    const parseStream = createMarkdownParser({ registerDefaultPlugins: false })
    const tree = await parseStream('---\ntitle: He', { streaming: true })
    expect(tree.frontmatter).toEqual({})
    expect(JSON.stringify(tree.nodes)).toContain('title: He')
  })
})

describe('frontmatter plugin onError', () => {
  const circular = '---\na: &a\n  self: *a\n---\n\nBody'
  const excessive = `---\nbig: &a\n${Array.from({ length: 200 }, (_, i) => `  k${i}: 1`).join('\n')}\n${Array.from({ length: 100 }, (_, i) => `r${i}: *a`).join('\n')}\n---\n\nBody`

  describe.each([
    ['circular', circular],
    ['excessive', excessive],
  ])('%s aliases', (_name, input) => {
    it('warns and falls back to empty frontmatter by default', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const result = await parseMarkdown(input)
      expect(result.frontmatter).toEqual({})
      expect(result.nodes).toEqual([['p', {}, 'Body']])
      expect(warn).toHaveBeenCalledOnce()
      expect(warn.mock.calls[0][0]).toContain('invalid YAML frontmatter')
      warn.mockRestore()
    })

    it("rejects with onError: 'throw'", async () => {
      await expect(parseMarkdown(input, { plugins: [frontmatter({ onError: 'throw' })] })).rejects.toThrow()
    })

    it('calls an onError callback and falls back to empty frontmatter without warning', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const onError = vi.fn()
      const result = await parseMarkdown(input, { plugins: [frontmatter({ onError })] })
      expect(onError).toHaveBeenCalledOnce()
      const [error, context] = onError.mock.calls[0]
      expect(error).toBeInstanceOf(Error)
      expect(context.frontmatterText).toBe(input.slice('---\n'.length, input.indexOf('\n---\n\nBody')))
      expect(result.frontmatter).toEqual({})
      expect(result.nodes).toEqual([['p', {}, 'Body']])
      expect(warn).not.toHaveBeenCalled()
      warn.mockRestore()
    })
  })

  it("explicit onError: 'warn' behaves like the default", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await parseMarkdown('---\nfoo: [1,2\n---\n\nBody', { plugins: [frontmatter({ onError: 'warn' })] })
    expect(result.frontmatter).toEqual({})
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('propagates an error thrown by the callback', async () => {
    const onError = () => {
      throw new Error('boom')
    }
    await expect(parseMarkdown(circular, { plugins: [frontmatter({ onError })] })).rejects.toThrow('boom')
  })

  it('does not call onError for valid frontmatter', async () => {
    const onError = vi.fn()
    const result = await parseMarkdown('---\ntitle: Hi\n---\n\nBody', { plugins: [frontmatter({ onError })] })
    expect(onError).not.toHaveBeenCalled()
    expect(result.frontmatter).toEqual({ title: 'Hi' })
  })

  it('parses legitimate small aliases into independent frontmatter values', async () => {
    const result = await parseMarkdown('---\na: &a [1, 2]\nb: *a\n---\n\nBody')
    expect(result.frontmatter).toEqual({ a: [1, 2], b: [1, 2] })
    expect(result.frontmatter.a).not.toBe(result.frontmatter.b)
  })
})
