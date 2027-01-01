import { describe, expect, it } from 'vitest'
import { autoCloseMarkdown } from '../src/auto-close'
import { parseMarkdown } from '../src/index'
import type { MarkdownDocument } from '../src/types'
import { textContent } from '../src/utils'

const inlines = `
_test → _test_
__text → __text__
__text_ → __text__
*text → *text*
*italic text → *italic text*
**text → **text**
**text* → **text**
***text → ***text***
**bold text → **bold text**
**djddsds** *dsd → **djddsds** *dsd*
**djddsds** *dsd* → **djddsds** *dsd*
Some text with **bold → Some text with **bold**
~~text → ~~text~~
~~text~ → ~~text~~
\`code → \`code\`
\`code text → \`code text\`
~~strikethrough text → ~~strikethrough text~~
**bold** and *italic* and \`code\` → **bold** and *italic* and \`code\`
[text](url → [text](comark:incomplete-link)
$$formula → $$formula
~Hello → ~Hello
~~Hello → ~~Hello~~
~Hello~ → ~Hello~
~~Hello~~ → ~~Hello~~
* not valid → * not valid
** not valid → ** not valid
*** not valid → *** not valid
_ not valid → _ not valid
__ not valid → __ not valid
~ not valid → ~ not valid
~~ not valid → ~~ not valid
The cost is $ → The cost is $
~Hello → ~Hello
~~Hello~~ → ~~Hello~~
~~ Hello → ~~ Hello`

const multilines = `
| Month    | Savings
→
| Month    | Savings |
| --- | --- |
###
| Month    | Savings |
| :
→
| Month    | Savings |
| :- | --- |
###
| Month    | Savings |
| -: |
→
| Month    | Savings |
| -: | --- |
###
| Month    | Savings |
| :-
→
| Month    | Savings |
| :- | --- |
###
| Month    | Savings |
| :-:
→
| Month    | Savings |
| :-: | --- |
###
| Month    | Savings |
| --- | --- |
→
| Month    | Savings |
| --- | --- |
###
| Month    | Savings \\| Money
→
| Month    | Savings \\| Money |
| --- | --- |
###
| Month    | Savings |
| ------
→
| Month    | Savings |
| ------ | --- |
###
| Month    | Savings |
| --- | ----- |
| January  | 250    |
| February | 80
→
| Month    | Savings |
| --- | ----- |
| January  | 250    |
| February | 80     |
###
| Prop       | Default       |
| -: | --- |
| Table's | are most important |
→
| Prop       | Default       |
| -: | --- |
| Table's | are most important |
`

describe('auto close inlines', () => {
  inlines
    .trim()
    .split('\n')
    .forEach((inline) => {
      it(`should auto-close ${inline}`, () => {
        const [input, expected] = inline.split(' → ')
        expect(autoCloseMarkdown(input)).toBe(expected)
      })
    })
})

describe('auto close multilines', () => {
  multilines
    .trim()
    .split('###')
    .forEach((multiline) => {
      it(`should auto-close ${multiline}`, () => {
        const [input, expected] = multiline.trim().split('\n→\n')
        expect(autoCloseMarkdown(input)).toBe(expected)
      })
    })
})

describe('autoCloseMarkdown - Inline Syntax', () => {
  it('closes incomplete emphasis across soft-wrapped paragraph lines', () => {
    // Soft wrap continues the same paragraph (SPEC: `**bold\r\nwith CRLF`).
    const input = 'First line **bold\nSecond line'
    expect(autoCloseMarkdown(input)).toBe('First line **bold\nSecond line**')
  })

  it('does not close incomplete emphasis across a blank line', () => {
    const input = 'First line **bold\n\nSecond line'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('closes incomplete emphasis across a list item soft-wrap', () => {
    // SPEC Leave list markers alone: `- **text\nmore text` -> close bold on the item.
    const input = '- **text\nmore text'
    expect(autoCloseMarkdown(input)).toBe('- **text\nmore text**')
  })

  it('should handle bold at the end of last line', () => {
    const input = 'First line\nSecond line **bold'
    const expected = 'First line\nSecond line **bold**'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
})

describe('autoCloseMarkdown - Comark Components', () => {
  it('should auto-close unclosed simple component', () => {
    const input = '::component\ncontent'
    const expected = '::component\ncontent\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should auto-close component with attributes', () => {
    const input = '::alert{type="info"}\nAlert content'
    const expected = '::alert{type="info"}\nAlert content\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not modify properly closed component', () => {
    const input = '::component\ncontent\n::'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should handle nested components', () => {
    const input = ':::parent\n::child\ncontent'
    const expected = ':::parent\n::child\ncontent\n::\n:::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle nested components with partial closing', () => {
    const input = ':::parent\n::child\ncontent\n::'
    const expected = ':::parent\n::child\ncontent\n::\n:::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle deeply nested components', () => {
    const input = '::::level4\n:::level3\n::level2\ncontent'
    const expected = '::::level4\n:::level3\n::level2\ncontent\n::\n:::\n::::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle component with proper nesting', () => {
    const input = ':::parent\n::child1\n::\n::child2\ncontent'
    const expected = ':::parent\n::child1\n::\n::child2\ncontent\n::\n:::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should preserve indentation when closing components', () => {
    const input = '  ::alert\n  content'
    const expected = '  ::alert\n  content\n  ::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should preserve tab indentation when closing components', () => {
    const input = '\t::alert\n\tcontent'
    const expected = '\t::alert\n\tcontent\n\t::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should preserve mixed indentation for nested components', () => {
    const input = '  :::parent\n    ::child\n    content'
    const expected = '  :::parent\n    ::child\n    content\n    ::\n  :::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle deeply indented components', () => {
    const input = '      ::deeply-indented\n      content here'
    const expected = '      ::deeply-indented\n      content here\n      ::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('measures a closing code fence against its innermost component', () => {
    // 4+ spaces past the component is code content: `**bold` stays code, and so would a `::` closer.
    expect(autoCloseMarkdown('::box\n```\n::a\n    ```\n::\n**bold')).toBe('::box\n```\n::a\n    ```\n::\n**bold')
    // The children of `::box` sit at column 0, even when the fence itself is indented.
    const indentedFence = '::box\n  ```md\n    ```js\n    ```\n  ```\n::'
    expect(autoCloseMarkdown(indentedFence)).toBe(indentedFence)
    // `    :::inner` is indented code, so it opens no component.
    expect(autoCloseMarkdown('::box\n    :::inner\n      ~~~\n          ~~~\n::\n\n**bold')).toBe(
      '::box\n    :::inner\n      ~~~\n          ~~~\n::\n\n**bold**'
    )
    // Within 3 spaces of `:::inner` still closes.
    expect(autoCloseMarkdown('::box\n  :::inner\n  ```\n  x\n     ```\n  :::\n::\n**bold')).toBe(
      '::box\n  :::inner\n  ```\n  x\n     ```\n  :::\n::\n**bold**'
    )
  })

  it('adds no props brace or component closer inside a fence open at the end', () => {
    // The fence runs to the end of the component either way, so both would only show up as code.
    expect(autoCloseMarkdown('::card\n```json\n{"a": 1')).toBe('::card\n```json\n{"a": 1')
    expect(autoCloseMarkdown('::card\n:::inner\n```js\nconst a = {b', { dropTrailingOpeners: true })).toBe(
      '::card\n:::inner\n```js\nconst a = {b'
    )
    expect(autoCloseMarkdown('::card\n<pre>\n{a')).toBe('::card\n<pre>\n{a')
  })

  it('reads backticks and tags in component YAML props as scalar content', async () => {
    expect(autoCloseMarkdown('::card\n---\ntext: |\n  ```spec')).toBe('::card\n---\ntext: |\n  ```spec\n---\n::')
    expect(autoCloseMarkdown('::card\n---\ntext: |\n  <pre>')).toBe('::card\n---\ntext: |\n  <pre>\n---\n::')
    expect(((await parseMarkdown('::card\n---\ntext: |\n  ```spec')).nodes[0] as any)[1].text).toBe('```spec\n')
    // After the props, a fence in the component content is still code.
    expect(autoCloseMarkdown('::card\n---\ntext: a\n---\n```json\n{"a": 1')).toBe(
      '::card\n---\ntext: a\n---\n```json\n{"a": 1'
    )
  })

  it('reads a <script> line inside a code fence as code', () => {
    const closed = '::note\n```diff\n <script setup>\n```\n::\n'
    expect(autoCloseMarkdown(closed)).toBe(closed)
    expect(autoCloseMarkdown('::note\n```html\n<style>\n```\n**bold')).toBe(
      '::note\n```html\n<style>\n```\n**bold**\n::'
    )
    expect(autoCloseMarkdown('::note\n- item\n  ```js\n<script>\n::a\n</script>\n**bold')).toBe(
      '::note\n- item\n  ```js\n<script>\n::a\n</script>\n**bold**\n::'
    )
  })

  it('should not add closing markers to empty content', () => {
    const input = ''
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should handle single colon (not a component)', () => {
    const input = ':not-a-component'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should ignore space', () => {
    const input = '* not an italic'
    const expected = '* not an italic'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not close a bullet-list asterisk with nested bold', () => {
    const input = '*   **Preheat:** Set  '
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('valid italic syntax', () => {
    const input = '*italic'
    const expected = '*italic*'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle strong in italic', () => {
    const input = '***strong italic'
    const expected = '***strong italic***'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should ignore trailing space in italic', () => {
    const input = '*italic '
    const expected = '*italic*'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should ignore trailing space in bold', () => {
    const input = '**bold '
    const expected = '**bold**'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should ignore trailing space in strikethrough', () => {
    const input = '~~strikethrough '
    const expected = '~~strikethrough~~'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should ignore trailing space in code', () => {
    // single trailing space is dropped before closing
    const input = '`code '
    const expected = '`code`'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('***italic and bold', () => {
    const input = '***italic and bold'
    const expected = '***italic and bold***'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('***italic and bold partial', () => {
    const input = '***italic and bold*'
    const expected = '***italic and bold***'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('***italic and bold partial 2', () => {
    const input = '***italic and bold**'
    const expected = '***italic and bold***'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('**bold partial', () => {
    const input = '**bold*'
    const expected = '**bold**'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
})

describe('autoCloseMarkdown - Combined Scenarios', () => {
  it('should auto-close both inline and component syntax', () => {
    const input = '::component\nThis is **bold text'
    const expected = '::component\nThis is **bold text**\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle real-world streaming scenario', () => {
    const input = '# Title\n\n::alert{type="info"}\nThis is **important'
    const expected = '# Title\n\n::alert{type="info"}\nThis is **important**\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle component with code block and unclosed inline', () => {
    const input = '::card\n```js\nconst x = 1\n```\nText with `code'
    const expected = '::card\n```js\nconst x = 1\n```\nText with `code`\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
})

describe('edge Cases', () => {
  it('should handle empty string', () => {
    expect(autoCloseMarkdown('')).toBe('')
  })

  it('should handle whitespace-only string', () => {
    const input = '   \n  \n'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should handle content without markdown', () => {
    const input = 'Plain text content'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should handle component names with special characters', () => {
    const input = '::my-component\ncontent'
    const expected = '::my-component\ncontent\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle component names with dots', () => {
    const input = '::ui.card\ncontent'
    const expected = '::ui.card\ncontent\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not treat names starting with $ as components', () => {
    const input = '::$special\ncontent'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should not treat names containing $ as components', () => {
    const input = '::foo$bar\ncontent'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should not close inline syntax that appears closed in same line', () => {
    const input = 'This is **bold** text'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should handle multiple paragraphs with unclosed component', () => {
    const input = '::card\n\nParagraph 1\n\nParagraph 2'
    const expected = '::card\n\nParagraph 1\n\nParagraph 2\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  const cases = [
    {
      input: `::u-page-section`,
      expected: `::u-page-section\n::`,
    },
    {
      input: `::u-page-section
  :::u-page-feature`,
      expected: `::u-page-section
  :::u-page-feature
  :::
::`,
    },
  ]

  cases.forEach(({ input, expected }) => {
    it(`should handle ${input}`, () => {
      expect(autoCloseMarkdown(input)).toBe(expected)
    })
  })
})

describe('component Yaml props', () => {
  it('should handle component yaml props', () => {
    const input = '::alert\n---\ntype:'
    const expected = '::alert\n---\ntype:\n---\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
  it('should handle component yaml props', () => {
    const input = '::alert\n---\ntype: x\n-'
    const expected = '::alert\n---\ntype: x\n---\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
  it('should handle component yaml props', () => {
    const input = '::alert\n---\ntype: x\n--'
    const expected = '::alert\n---\ntype: x\n---\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
  it('should handle component yaml props', () => {
    const input = '::alert\n---\ntype: x\n---'
    const expected = '::alert\n---\ntype: x\n---\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
  it('should handle component yaml props with content', () => {
    const input = '::alert\n---\ntype:\ncontent'
    const expected = '::alert\n---\ntype:\ncontent\n---\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
  it('should handle component yaml props in nested component', () => {
    const input = `::u-page-section
#title
Everything you need for modern content parsing

#features
  :::u-page-feature
  ---
  icon: i-lucide-zap
  to: /api/parse`
    const expected = `::u-page-section
#title
Everything you need for modern content parsing

#features
  :::u-page-feature
  ---
  icon: i-lucide-zap
  to: /api/parse
  ---
  :::
::`
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
})

describe('math syntax', () => {
  const withMath = { math: true as const }

  it('should leave unclosed inline math alone by default', () => {
    const input = 'The formula is $x = 5'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should auto-close unclosed inline math with math: true', () => {
    const input = 'The formula is $x = 5'
    const expected = 'The formula is $x = 5$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should not modify properly closed inline math', () => {
    const input = 'The formula is $x = 5$ and done'
    expect(autoCloseMarkdown(input, withMath)).toBe(input)
  })

  it('should leave unclosed block math alone by default', () => {
    const input = '$$\nx = 5'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should auto-close block math with math: true', () => {
    const input = '$$\nx = 5'
    const expected = '$$\nx = 5\n$$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should not modify properly closed block math', () => {
    const input = '$$\nx = 5\n$$'
    expect(autoCloseMarkdown(input, withMath)).toBe(input)
  })

  it('should handle multiple inline math expressions with math: true', () => {
    const input = 'First $a = 1$ and second $b = 2'
    const expected = 'First $a = 1$ and second $b = 2$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should handle inline math at start of line with math: true', () => {
    const input = '$E = mc^2'
    const expected = '$E = mc^2$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should handle block math with multiple lines with math: true', () => {
    const input = '$$\nf(x) = x^2\n+ 2x + 1'
    const expected = '$$\nf(x) = x^2\n+ 2x + 1\n$$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should handle block math in middle of content', () => {
    const input = 'Some text\n$$\nx = 5\n$$\nMore text'
    expect(autoCloseMarkdown(input, withMath)).toBe(input)
  })

  it('should handle unclosed block math with text before with math: true', () => {
    const input = 'Introduction\n$$\nx = 5'
    const expected = 'Introduction\n$$\nx = 5\n$$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should handle inline math with complex expressions with math: true', () => {
    const input = 'The quadratic formula is $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'
    const expected = 'The quadratic formula is $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should handle block math with LaTeX with math: true', () => {
    const input = '$$\n\\int_{0}^{\\infty} e^{-x} dx'
    const expected = '$$\n\\int_{0}^{\\infty} e^{-x} dx\n$$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should handle inline math with Comark components with math: true', () => {
    const input = '::alert\nThe formula is $x = 5'
    const expected = '::alert\nThe formula is $x = 5$\n::'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should handle block math with Comark components with math: true', () => {
    const input = '::card\n$$\nx = 5'
    const expected = '::card\n$$\nx = 5\n$$\n::'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })
})

describe('bracket math', () => {
  it('heals inside \\(…\\) unless bracketMath is set', () => {
    expect(autoCloseMarkdown('Area \\(the *word\\)', { math: true })).toBe('Area \\(the *word\\)*')
    expect(autoCloseMarkdown('Area \\(a^*\\)', { math: true, bracketMath: true })).toBe('Area \\(a^*\\)')
  })

  it('heals citations and \\[text\\](url) with bracketMath', () => {
    expect(autoCloseMarkdown('See \\[1\\] *a', { bracketMath: true })).toBe('See \\[1\\] *a*')
    expect(autoCloseMarkdown('\\[a *b\\](url)', { bracketMath: true })).toBe('\\[a *b\\](url)*')
  })

  it('only lets \\[ at line start span lines', () => {
    expect(autoCloseMarkdown('Text \\(x *y\nmore\\)', { bracketMath: true })).toBe('Text \\(x *y\nmore\\)*')
    expect(autoCloseMarkdown('Text \\[x *y\nmore\\]', { bracketMath: true })).toBe('Text \\[x *y\nmore\\]*')
    expect(autoCloseMarkdown('\\[\nx `y\n\\]', { bracketMath: true })).toBe('\\[\nx `y\n\\]')
  })

  it('lets an indented \\[ span lines', () => {
    expect(autoCloseMarkdown('  \\[\n  x *y\n  \\]', { bracketMath: true })).toBe('  \\[\n  x *y\n  \\]')
    expect(autoCloseMarkdown('- step\n  \\[\n  x *y\n  \\]', { bracketMath: true })).toBe(
      '- step\n  \\[\n  x *y\n  \\]'
    )
  })

  it('heals a multi-line \\[ span the parser rejects', () => {
    expect(autoCloseMarkdown('\\[\nx *y\n\\] tail', { bracketMath: true })).toBe('\\[\nx *y\n\\] tail*')
    expect(autoCloseMarkdown('\\[\nx\n  \ny *z\n\\]', { bracketMath: true })).toBe('\\[\nx\n  \ny *z\n\\]*')
  })

  it('handles many unclosed openers', () => {
    const input = '\\( '.repeat(20000) + '*a'
    expect(autoCloseMarkdown(input, { bracketMath: true })).toBe(input + '*')
  })

  it('skips escaped pairs when finding the closer', () => {
    expect(autoCloseMarkdown('\\(a\\\\)b *c\\)', { bracketMath: true })).toBe('\\(a\\\\)b *c\\)')
  })
})

describe('frontmatter', () => {
  it('should handle frontmatter', () => {
    const input = '---\ntitle: Test\n---'
    const expected = '---\ntitle: Test\n---'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
  // Partial frontmatter is only completed when `frontmatter: true`: for a
  // complete document a leading `---` with no closing delimiter is a thematic
  // break, so completing it would swallow the body (see the default cases below).
  it('should complete partial frontmatter when frontmatter option is enabled', () => {
    const input = '---\ntitle: Test'
    const expected = '---\ntitle: Test\n---'
    expect(autoCloseMarkdown(input, { frontmatter: true })).toBe(expected)
  })
  it('should complete partial frontmatter after a byte order mark', () => {
    const input = '\uFEFF---\ntitle: Test'
    const expected = '\uFEFF---\ntitle: Test\n---'
    expect(autoCloseMarkdown(input, { frontmatter: true })).toBe(expected)
  })
  it('should complete a partial closing delimiter (-) when frontmatter option is enabled', () => {
    const input = '---\ntitle: Test\n-'
    const expected = '---\ntitle: Test\n---'
    expect(autoCloseMarkdown(input, { frontmatter: true })).toBe(expected)
  })
  it('should complete a partial closing delimiter (--) when frontmatter option is enabled', () => {
    const input = '---\ntitle: Test\n--'
    const expected = '---\ntitle: Test\n---'
    expect(autoCloseMarkdown(input, { frontmatter: true })).toBe(expected)
  })
  it('should complete partial frontmatter with an empty value when frontmatter option is enabled', () => {
    const input = '---\ntitle: '
    const expected = '---\ntitle: \n---'
    expect(autoCloseMarkdown(input, { frontmatter: true })).toBe(expected)
  })
  it('should complete partial frontmatter with a trailing newline when frontmatter option is enabled', () => {
    const input = '---\ntitle: Test\n'
    const expected = '---\ntitle: Test\n---'
    expect(autoCloseMarkdown(input, { frontmatter: true })).toBe(expected)
  })

  it('should not complete unclosed frontmatter by default', () => {
    // Default (`frontmatter: false`): a leading `---` with content but no close
    // is a thematic break followed by body; completing it would swallow the body.
    const input = '---\ntitle: Test'
    expect(autoCloseMarkdown(input)).toBe(input)
    expect(autoCloseMarkdown('---\n# Heading')).toBe('---\n# Heading')
  })

  it('should handle frontmatter with content after', () => {
    const input = '---\ntitle: Test\n---\n\n# Hello'
    const expected = '---\ntitle: Test\n---\n\n# Hello'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle closed frontmatter with unclosed component', () => {
    const input = '---\ntitle: Test\n---\n\n::alert\nContent'
    const expected = '---\ntitle: Test\n---\n\n::alert\nContent\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should handle closed frontmatter with unclosed inline', () => {
    const input = '---\ntitle: Test\n---\n\n**bold text'
    const expected = '---\ntitle: Test\n---\n\n**bold text**'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not complete a lone --- (thematic break, not frontmatter)', () => {
    // A lone `---` has no frontmatter content; completing it to `---\n---`
    // would parse as two thematic breaks (#268).
    const input = '---'
    const expected = '---'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not complete an empty --- opener', () => {
    const input = '---\n'
    const expected = '---\n'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not treat --- in middle of content as frontmatter', () => {
    const input = 'Some content\n---\nMore content'
    const expected = 'Some content\n---\nMore content'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
})

describe('link', () => {
  it('should not add underscore when doc ends with link', () => {
    const input = 'https://errors.pydantic.dev/2.13/v/value_error'
    const expected = 'https://errors.pydantic.dev/2.13/v/value_error'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should heal incomplete links with a placeholder URL', () => {
    const input = '[`foo'
    const expected = '[`foo](comark:incomplete-link)'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
})

describe('link destination', () => {
  const WIKI = 'https://en.wikipedia.org/wiki/Pi_(constant)'

  /** Text the reader sees, so raw link syntax shows up as text. */
  const visibleText = (nodes: MarkdownDocument['nodes']): string => textContent(['comark-test', {}, ...nodes])

  /** Visible text of the auto-closed output, to tell a healed link from prose. */
  const closedText = async (markdown: string): Promise<string> =>
    visibleText((await parseMarkdown(autoCloseMarkdown(markdown), { autoClose: false })).nodes)

  it('heals an angle destination until something after `>` makes it prose', () => {
    expect(autoCloseMarkdown('[a](<http://x')).toBe('[a](comark:incomplete-link)')
    expect(autoCloseMarkdown('[a](<http://x>')).toBe('[a](comark:incomplete-link)')
    expect(autoCloseMarkdown('[a](<http://x> not-a-title) keep this')).toBe('[a](<http://x> not-a-title) keep this')
  })

  it('agrees with the parser on titles that are not titles', async () => {
    const unspaced = '[a](<http://x>"title") keep'
    expect(autoCloseMarkdown(unspaced)).toBe(unspaced)
    expect(await closedText(unspaced)).toContain('[a](')
    // CommonMark §6.3: a `(...)` title cannot hold an unescaped `(`.
    const nested = '[a](http://x.com (foo (bar)))'
    expect(autoCloseMarkdown(nested)).toBe(nested)
    expect(await closedText(nested)).toBe(nested)
  })

  it('waits for the closing parenthesis after a quoted title', () => {
    expect(autoCloseMarkdown('[a](http://x.com "the (old) one"')).toBe('[a](comark:incomplete-link)')
    expect(autoCloseMarkdown('[a](http://x.com "the (old) one")')).toBe('[a](http://x.com "the (old) one")')
    expect(autoCloseMarkdown("[a](http://x.com 'the old one'")).toBe('[a](comark:incomplete-link)')
    expect(autoCloseMarkdown("[a](http://x.com 'the old one')")).toBe("[a](http://x.com 'the old one')")
  })

  it('still heals and skips links after prose `](` constructs', () => {
    const prose = '[see](also this) '.repeat(5) + 'x'.repeat(1000)
    expect(autoCloseMarkdown(`${prose} [a](http://x`)).toBe(`${prose} [a](comark:incomplete-link)`)
    expect(autoCloseMarkdown(`${prose} [Pi](https://en.wikipedia.org/wiki/Pi_day)`)).toBe(
      `${prose} [Pi](https://en.wikipedia.org/wiki/Pi_day)`
    )
    // Skipped as one unit, so the `*` in the URL is not read as emphasis.
    expect(autoCloseMarkdown(`${prose} [a](http://x.com/*)`)).toBe(`${prose} [a](http://x.com/*)`)
  })

  it('scans a destination of any length, like a data URI', () => {
    const uri = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUg'.repeat(200)
    const complete = `Text ![img](${uri}) after.`
    expect(autoCloseMarkdown(complete)).toBe(complete)
    expect(autoCloseMarkdown(`Text ![img](${uri}`, { dropTrailingOpeners: true })).toBe(
      'Text ![img](comark:incomplete-image)'
    )
    expect(autoCloseMarkdown(`Text [a](${uri}`)).toBe('Text [a](comark:incomplete-link)')
  })

  it('never lets a backslash escape a space out of a destination', async () => {
    // CommonMark §2.4: a backslash escapes ASCII punctuation only, so the space
    // after `\` ends the destination and the rest cannot be a title.
    const unfinished = '[a](foo\\ bar "unfinished'
    expect(autoCloseMarkdown(unfinished)).toBe(unfinished)
    expect(await closedText(unfinished)).toBe(unfinished)
    const closed = '[a](foo\\ bar) ok'
    expect(autoCloseMarkdown(closed)).toBe(closed)
    // Escaped parentheses stay inside the destination.
    expect(autoCloseMarkdown('[a](http://x.com/a\\)')).toBe('[a](comark:incomplete-link)')
    expect(autoCloseMarkdown('[a](http://x.com/a\\))')).toBe('[a](http://x.com/a\\))')
  })

  it('heals only the last of a flood of unclosed destinations', () => {
    // Each later `](` adds parentheses, so a scan stops at `MAX_PAREN_DEPTH` and
    // the flood stays linear; only a destination near the end is still open.
    const flood = '[a](b_('.repeat(2000)
    const healed = autoCloseMarkdown(flood)
    expect(healed.endsWith('[a](comark:incomplete-link)')).toBe(true)
    expect(flood.startsWith(healed.slice(0, -'comark:incomplete-link)'.length))).toBe(true)
    expect(flood.length - healed.length).toBeLessThan(200)
  })

  it('is idempotent and drops just the label in text-only mode', () => {
    const healed = autoCloseMarkdown(`See [Pi](${WIKI}`)
    expect(autoCloseMarkdown(healed)).toBe(healed)
    expect(autoCloseMarkdown(`See [Pi](${WIKI}`, { linkMode: 'text-only' })).toBe('See Pi')
    expect(autoCloseMarkdown('[a](http://x.com "the old one"', { linkMode: 'text-only' })).toBe('a')
  })

  it('never shows raw link syntax while a link streams in', async () => {
    const documents = [
      `Pi is about 3.14 ([source](${WIKI})).`,
      'Read [the guide](https://example.com/docs_(v2)/intro) first.',
      '[a](http://x.com/a_(b_(c))) and [b](<http://y.com/x)y>) done',
      '[a](http://x.com (the old one)) and [c](http://x.com/t "the (old) one") ok',
    ]
    for (const doc of documents) {
      for (let end = 1; end <= doc.length; end++) {
        const prefix = doc.slice(0, end)
        const closed = autoCloseMarkdown(prefix, { dropTrailingOpeners: true })
        const text = visibleText((await parseMarkdown(closed, { autoClose: false })).nodes)
        expect(text, prefix).not.toContain('](')
      }
    }
  })
})
describe('attributes scope', () => {
  it('should ignore $ in inline attributes', () => {
    const input = ':component[content]{$client}'
    const expected = ':component[content]{$client}'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should ignore $ in block component attributes', () => {
    const input = '::component{$client}\nContent\n::'
    const expected = '::component{$client}\nContent\n::'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should ignore * in attributes', () => {
    const input = ':component{*bold}'
    const expected = ':component{*bold}'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should ignore _ in attributes', () => {
    const input = ':component{_italic}'
    const expected = ':component{_italic}'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should ignore backtick in attributes', () => {
    const input = ':component{`code}'
    const expected = ':component{`code}'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not treat multi-line braces as attributes', () => {
    const input = '{\n$client'
    // bare autoClose leaves `$` alone (math default false)
    expect(autoCloseMarkdown(input)).toBe(input)
    expect(autoCloseMarkdown(input, { math: true })).toBe('{\n$client$')
  })
  it('should work fine in link', () => {
    const input = '[$link](https://example.com)'
    const expected = '[$link](https://example.com)'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
  it('should work fine in image', () => {
    const input = '![$link](https://example.com/icons.png)'
    const expected = '![$link](https://example.com/icons.png)'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
})

describe('dollar-prefixed tokens without math (#136)', () => {
  it.each([
    '$skill-name',
    '[$imagegen](/Users/user01/.codex/skills/.system/imagegen/SKILL.md)',
    'Codex uses [$imagegen](/Users/user01/.codex/skills/.system/imagegen/SKILL.md) and $skill-name.',
  ])('should leave %s unchanged', (input) => {
    expect(autoCloseMarkdown(input)).toBe(input)
  })
})

describe('inline code spans as literal regions', () => {
  it('should not count asterisks inside a closed code span', () => {
    const input = 'text `a*b` and **bold'
    const expected = 'text `a*b` and **bold**'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not count underscores inside a closed code span', () => {
    const input = 'see `a_b_c` then __bold'
    const expected = 'see `a_b_c` then __bold__'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should close an open code span without leaking an asterisk', () => {
    const input = '`x * y'
    const expected = '`x * y`'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should close code first when bold wraps an open code span', () => {
    // SPEC: outer emphasis closers go after the code span (`Text **bold `code` -> ...`code`**).
    const input = '**bold `code'
    const expected = '**bold `code`**'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should treat an underscore inside an open code span as literal', () => {
    const input = '`snake_case'
    const expected = '`snake_case`'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })
})

describe('inline math as literal regions', () => {
  const withMath = { math: true as const }

  it('should not count asterisks inside closed inline math', () => {
    const input = '$a * b$ and *italic'
    const expected = '$a * b$ and *italic*'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should not count an underscore inside an open math region', () => {
    const input = 'value $x_0'
    const expected = 'value $x_0$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })

  it('should close inline math without leaking an asterisk', () => {
    const input = '$a * b'
    const expected = '$a * b$'
    expect(autoCloseMarkdown(input, withMath)).toBe(expected)
  })
})

describe('escaped markers', () => {
  it('should not count an escaped asterisk as a delimiter', () => {
    const input = 'a \\* b *it'
    const expected = 'a \\* b *it*'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not count an escaped underscore as a delimiter', () => {
    const input = 'a \\_ b _it'
    const expected = 'a \\_ b _it_'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should not count an escaped backtick as a code span', () => {
    const input = 'literal \\` then `code'
    const expected = 'literal \\` then `code`'
    expect(autoCloseMarkdown(input)).toBe(expected)
  })

  it('should leave a fully escaped marker untouched', () => {
    const input = 'just a \\* star'
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('should close emphasis right after an escaped marker', () => {
    for (const input of ['*\\**', '_\\__', '**\\***', '*a\\**', 'x *\\** y', 'x _\\__ y']) {
      expect(autoCloseMarkdown(input)).toBe(input)
    }
  })

  it('should parse emphasis that ends with an escaped marker without a stray marker', async () => {
    const em = await parseMarkdown('x *\\** y')
    expect(em.nodes).toEqual([['p', {}, 'x ', ['em', {}, '*'], ' y']])
    const strong = await parseMarkdown('**\\***')
    expect(strong.nodes).toEqual([['p', {}, ['strong', {}, '*']]])
  })

  it('should not close emphasis with a run after an escape that opens a word', async () => {
    expect(autoCloseMarkdown('*\\**word')).toBe('*\\**word**')
    const tree = await parseMarkdown('*\\**word')
    expect(tree.nodes).toEqual([['p', {}, ['em', {}, '*', ['em', {}, 'word']]]])
  })

  it('should still open emphasis right after an escaped marker', () => {
    expect(autoCloseMarkdown('\\**bold')).toBe('\\**bold*')
    expect(autoCloseMarkdown('\\___bold')).toBe('\\___bold__')
  })
})

describe('nested emphasis', () => {
  it('should close nested bold + underscore-italic', () => {
    expect(autoCloseMarkdown('**_text')).toBe('**_text_**')
  })

  it('should close nested italic + bold', () => {
    expect(autoCloseMarkdown('*a **b')).toBe('*a **b***')
  })
})

describe('word-internal emphasis ending in punctuation', () => {
  it('does not close CJK bold that ends in punctuation', () => {
    const input = '这是**中文。**后续文字'
    expect(autoCloseMarkdown(input, { syntax: false })).toBe(input)
    expect(autoCloseMarkdown(input)).toBe(input)
  })

  it('leaves the healed text parsing the same as the input', async () => {
    const input = '这是**中文。**后续文字'
    const healed = autoCloseMarkdown(input)
    expect((await parseMarkdown(healed)).nodes).toEqual((await parseMarkdown(input)).nodes)
  })

  it('does not close underscore emphasis when a later run follows punctuation (#566)', async () => {
    for (const input of ['__下線、__次', '__a.__b', '_a(__b', '__a(__b', '__a、_b', '_a、__b', '__a __b.__c']) {
      const healed = autoCloseMarkdown(input)
      expect(healed).toBe(input)
      expect((await parseMarkdown(healed)).nodes).toEqual((await parseMarkdown(input, { autoClose: false })).nodes)
    }
  })

  it('still closes underscore emphasis when a later run follows a combining mark', () => {
    expect(autoCloseMarkdown('__cafe\u0301__ine')).toBe('__cafe\u0301__ine__')
  })

  it('forgets a skipped star run once the underscore frame around it is discarded', () => {
    expect(autoCloseMarkdown('__a**b.__c~~d.**e')).toBe('__a**b.__c~~d.**e**~~')
  })
})

describe('emphasis containing whitespace (#644)', () => {
  it('does not append a stray closer when a word char follows the closer', async () => {
    const cases = ['**a b**c', 'x **a b**c', '**a b**c **d e**f', '*a b*c', '这是**中 文。**后续文字']
    for (const input of cases) {
      const healed = autoCloseMarkdown(input)
      expect(healed).toBe(input)
      expect((await parseMarkdown(healed)).nodes).toEqual((await parseMarkdown(input, { autoClose: false })).nodes)
    }
  })

  it('still closes incomplete emphasis that spans a space', () => {
    expect(autoCloseMarkdown('**a b')).toBe('**a b**')
    expect(autoCloseMarkdown('x **a b c')).toBe('x **a b c**')
    expect(autoCloseMarkdown('**a b**c **d e')).toBe('**a b**c **d e**')
  })
})

describe('autoCloseMarkdown - syntax option', () => {
  it('appends component closers by default', () => {
    expect(autoCloseMarkdown('::alert\nContent')).toBe('::alert\nContent\n::')
  })

  it('does not append component closers with syntax: false', () => {
    expect(autoCloseMarkdown('::alert\nContent', { syntax: false })).toBe('::alert\nContent')
  })

  it('clears a trailing bare fence line by default', () => {
    expect(autoCloseMarkdown('para\n\n::')).toBe('para\n\n')
  })

  it('keeps a trailing bare fence line with syntax: false', () => {
    expect(autoCloseMarkdown('para\n\n::', { syntax: false })).toBe('para\n\n::')
  })

  it('closes an open props brace by default', () => {
    expect(autoCloseMarkdown('::alert{type="info')).toBe('::alert{type="info"}\n::')
  })

  it('does not close an open props brace with syntax: false', () => {
    expect(autoCloseMarkdown('::alert{type="info', { syntax: false })).toBe('::alert{type="info')
  })

  it('still closes inline markers with syntax: false', () => {
    expect(autoCloseMarkdown('**bold', { syntax: false })).toBe('**bold**')
  })

  it('skips markers inside an attached attribute brace by default', () => {
    expect(autoCloseMarkdown('text{.cls **bold')).toBe('text{.cls **bold')
  })

  it('treats an attached brace as literal text with syntax: false', () => {
    expect(autoCloseMarkdown('text{.cls **bold', { syntax: false })).toBe('text{.cls **bold**')
  })

  it('skips _ inside attribute values when attributes are enabled without component syntax', () => {
    expect(
      autoCloseMarkdown('this is a [link with an attribute](https://example.com){target="_blank"}', {
        syntax: false,
        attributes: true,
      })
    ).toBe('this is a [link with an attribute](https://example.com){target="_blank"}')
  })

  it('does not treat unclosed :: as a component when only attributes are enabled', () => {
    expect(autoCloseMarkdown('::alert\nContent', { syntax: false, attributes: true })).toBe('::alert\nContent')
  })

  it('still completes frontmatter with syntax: false', () => {
    expect(autoCloseMarkdown('---\ntitle: Hello', { frontmatter: true, syntax: false })).toBe('---\ntitle: Hello\n---')
  })
})

describe('autoCloseMarkdown - dropTrailingOpeners', () => {
  it('heading', () => {
    expect(autoCloseMarkdown('some paragraph\n\n#', { dropTrailingOpeners: true })).toBe('some paragraph\n')
    expect(autoCloseMarkdown('#', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('##', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('###', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('####', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('#####', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('######', { dropTrailingOpeners: true })).toBe('')

    expect(autoCloseMarkdown('# ', { dropTrailingOpeners: true })).toBe('# ')
    expect(autoCloseMarkdown('## ', { dropTrailingOpeners: true })).toBe('## ')
    expect(autoCloseMarkdown('### ', { dropTrailingOpeners: true })).toBe('### ')
    expect(autoCloseMarkdown('#### ', { dropTrailingOpeners: true })).toBe('#### ')
    expect(autoCloseMarkdown('##### ', { dropTrailingOpeners: true })).toBe('##### ')
    expect(autoCloseMarkdown('###### ', { dropTrailingOpeners: true })).toBe('###### ')
  })
  it('blockquote', () => {
    expect(autoCloseMarkdown('>', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('>>', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('>>>', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('>>>>', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('>>>>>', { dropTrailingOpeners: true })).toBe('')
    expect(autoCloseMarkdown('>>>>>>', { dropTrailingOpeners: true })).toBe('')

    expect(autoCloseMarkdown('> ', { dropTrailingOpeners: true })).toBe('> ')
    expect(autoCloseMarkdown('>> ', { dropTrailingOpeners: true })).toBe('>> ')
    expect(autoCloseMarkdown('>>> ', { dropTrailingOpeners: true })).toBe('>>> ')
    expect(autoCloseMarkdown('>>>> ', { dropTrailingOpeners: true })).toBe('>>>> ')
    expect(autoCloseMarkdown('>>>>> ', { dropTrailingOpeners: true })).toBe('>>>>> ')
    expect(autoCloseMarkdown('>>>>>> ', { dropTrailingOpeners: true })).toBe('>>>>>> ')
  })

  it('drops a trailing space-flanked opener', () => {
    expect(autoCloseMarkdown('hello *', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello **', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello _', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello __', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello $', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello $$', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello :', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello [', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello [[', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello {', { dropTrailingOpeners: true })).toBe('hello')
    expect(autoCloseMarkdown('hello !', { dropTrailingOpeners: true })).toBe('hello')
  })

  it('drops indented bare markers (up to three spaces) but keeps four-space indented code', () => {
    expect(autoCloseMarkdown('text\n\n  #', { dropTrailingOpeners: true })).toBe('text\n')
    expect(autoCloseMarkdown('text\n\n   >', { dropTrailingOpeners: true })).toBe('text\n')
    expect(autoCloseMarkdown('  # ', { dropTrailingOpeners: true })).toBe('  # ')
    expect(autoCloseMarkdown('text\n\n    #', { dropTrailingOpeners: true })).toBe('text\n\n    #')
  })

  it('removes a CRLF separator before a trailing opener', () => {
    expect(autoCloseMarkdown('**bold\r\n#', { dropTrailingOpeners: true })).toBe('**bold**')
  })

  it('drops only the last space-flanked opener (earlier * is already followed by space)', () => {
    expect(autoCloseMarkdown('hello * *', { dropTrailingOpeners: true })).toBe('hello *')
  })

  it('still auto-closes attached incomplete markers', () => {
    expect(autoCloseMarkdown('hello **bold', { dropTrailingOpeners: true })).toBe('hello **bold**')
    expect(autoCloseMarkdown('hello *italic', { dropTrailingOpeners: true })).toBe('hello *italic*')
  })

  it('does not drop escaped trailing openers', () => {
    expect(autoCloseMarkdown('hello \\*', { dropTrailingOpeners: true })).toBe('hello \\*')
  })

  it('is off by default', () => {
    expect(autoCloseMarkdown('hello *')).toBe('hello *')
  })
})

describe('autoCloseMarkdown - dashes in table rows', () => {
  const table = '| Item | Price |\n| --- | --- |\n| Tea | 2 |\n'

  it.each(['| - | - |', '| -- | : |', '| - |  |'])('leaves the complete row %s alone', (row) => {
    expect(autoCloseMarkdown(table + row)).toBe(table + row)
    expect(autoCloseMarkdown('| a | b |\n| - | - |\n' + row)).toBe('| a | b |\n| - | - |\n' + row)
  })

  it('leaves a header row of dashes alone', () => {
    expect(autoCloseMarkdown('| - | - |')).toBe('| - | - |\n| --- | --- |')
  })

  it('closes a row that starts with a dash as content', () => {
    expect(autoCloseMarkdown(table + '| -')).toMatch(/\n\| - +\|$/)
  })

  it.each(['    | code | code |\n', '\t| code |\n\t| code |\n', '- item\n\n  - nested\n\n    | c |\n'])(
    'closes the separator of a table after %j',
    (before) => {
      expect(autoCloseMarkdown(before + '| a | b |')).toBe(before + '| a | b |\n| --- | --- |')
      expect(autoCloseMarkdown(before + '| a | b |\n| -')).toBe(before + '| a | b |\n| --- | --- |')
      expect(autoCloseMarkdown(before + '| a | b |\n| - | -')).toBe(before + '| a | b |\n| --- | --- |')
      expect(autoCloseMarkdown(before + table + '| - | - |')).toBe(before + table + '| - | - |')
    }
  )

  it('keeps the dashes when parsed', async () => {
    const doc = await parseMarkdown(table + '| - | - |')
    expect(JSON.stringify(doc.nodes)).toContain('["td",{},"-"],["td",{},"-"]')
  })
})

describe('autoCloseMarkdown - tables inside list items', () => {
  it('keeps the list item indentation on the inserted separator row', () => {
    expect(autoCloseMarkdown('- item\n\n  | A | B |')).toBe('- item\n\n  | A | B |\n  | --- | --- |')
  })

  it('keeps the indentation when completing a trailing row', () => {
    expect(autoCloseMarkdown('- item\n\n  | A | B |\n  |---|---|\n  | 1 | 2')).toBe(
      '- item\n\n  | A | B |\n  |---|---|\n  | 1 | 2 |'
    )
  })

  it('keeps the table inside the list item when parsed', async () => {
    const doc = await parseMarkdown(autoCloseMarkdown('- item\n\n  | A | B |\n  |---|---|\n  | 1 | 2'))
    expect(doc.nodes).toHaveLength(1)
    expect(doc.nodes[0][0]).toBe('ul')
    expect(JSON.stringify(doc.nodes)).toContain('"table"')
  })
})
