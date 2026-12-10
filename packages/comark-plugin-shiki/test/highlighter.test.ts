import { afterEach, describe, expect, it } from 'vitest'
import { createHighlighter, createHighlighterCore, createShikiPrimitive } from 'shiki'
import type { LanguageRegistration, ThemeRegistration } from 'shiki'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { codeToHtml, codeToTokens } from 'shiki/core'
import javascript from 'shiki/dist/langs/javascript.mjs'
import rust from 'shiki/dist/langs/rust.mjs'
import typescript from 'shiki/dist/langs/typescript.mjs'
import githubDark from 'shiki/dist/themes/github-dark.mjs'
import githubLight from 'shiki/dist/themes/github-light.mjs'
import { createMarkdownParser, parseMarkdown } from 'comark'
import type { ComarkPlugin, ElementNode } from 'comark'
import shiki, { getHighlighter, resetHighlighter } from '../src/index.ts'
import shikiCore, { getHighlighter as getCoreHighlighter } from '../src/core.ts'

afterEach(resetHighlighter)

const fence = '```javascript\nconst answer = 42\n```'

function engine() {
  return createJavaScriptRegexEngine({ forgiving: true })
}

function primitive(
  themes: Array<ThemeRegistration | ThemeRegistration[]> = [githubLight, githubDark],
  langs: Array<LanguageRegistration | LanguageRegistration[]> = [javascript]
) {
  return createShikiPrimitive({ themes, langs, engine: engine() })
}

async function highlight(source: string, plugin: ComarkPlugin): Promise<ElementNode> {
  const document = await parseMarkdown(source, { plugins: [plugin] })
  return document.nodes[0] as ElementNode
}

describe('getHighlighter()', () => {
  it('returns the shared highlighter with the standard entry themes and languages loaded', async () => {
    const hl = await getHighlighter({ themes: { light: githubLight }, languages: [rust] })

    expect(hl).toBe(await getHighlighter())
    expect(hl.getLoadedThemes()).toEqual(expect.arrayContaining(['github-light', 'material-theme-lighter']))
    expect(hl.getLoadedLanguages()).toEqual(expect.arrayContaining(['rust', 'typescript']))

    // `shiki/core` functions accept the returned primitive as is.
    expect(codeToHtml(hl, 'const a = 1', { lang: 'javascript', theme: 'github-light' })).toContain('const')
    expect(codeToTokens(hl, 'const a = 1', { lang: 'javascript', theme: 'github-light' }).tokens).toHaveLength(1)
  })

  it('returns the shared highlighter on the core entry', async () => {
    const plugin = shikiCore({ languages: [javascript], themes: { light: githubLight, dark: githubDark } })
    await highlight(fence, plugin)

    const hl = await getCoreHighlighter()
    expect(hl).toBe(await getCoreHighlighter())
    expect(hl.getLoadedThemes()).toEqual(expect.arrayContaining(['github-light', 'github-dark']))
    expect(hl.getLoadedLanguages()).toContain('javascript')
    expect(codeToHtml(hl, 'const a = 1', { lang: 'javascript', theme: 'github-light' })).toContain('const')
  })

  it('loads the themes and languages a caller asked for while the highlighter is being created', async () => {
    const [first, second] = await Promise.all([
      getHighlighter(),
      getHighlighter({ themes: { light: githubLight }, languages: [rust] }),
    ])

    expect(second).toBe(first)
    expect(first.getLoadedThemes()).toEqual(expect.arrayContaining(['github-light', 'material-theme-lighter']))
    expect(first.getLoadedLanguages()).toEqual(expect.arrayContaining(['rust', 'typescript']))
  })
})

describe('theme registrations', () => {
  it('tokenizes with an unnamed theme registration on the core entry', async () => {
    const unnamedLight = { ...githubLight, name: undefined } as ThemeRegistration
    const pre = await highlight(fence, shikiCore({ languages: [javascript], themes: { light: unnamedLight } }))

    // The Material defaults are not loaded on the core entry, so falling back
    // to their names would leave the code untokenized.
    expect(pre[1].class).not.toContain('material-theme')
    expect(Array.isArray((pre[2] as ElementNode)[2])).toBe(true)
  })
})

describe('custom highlighter', () => {
  it('reuses a ShikiPrimitive and infers its light and dark themes', async () => {
    const hl = primitive()
    const plugin = shiki({ highlighter: hl })
    const pre = await highlight(fence, plugin)

    expect(pre[1].class).toContain('shiki')
    expect(pre[1].class).toContain('github-light')
    expect(pre[1].class).toContain('github-dark')
    expect(pre[1].style).toBeUndefined()
    expect((pre[2] as ElementNode)[2]).not.toBe('const answer = 42')
  })

  it('highlights inline code with a custom highlighter', async () => {
    const hl = primitive([githubLight, githubDark], [javascript, typescript])
    const document = await parseMarkdown('Use `Ref<T>`{lang="ts-type"} here.', {
      plugins: [shiki({ highlighter: hl })],
    })

    const paragraph = document.nodes[0] as ElementNode
    const code = paragraph[3] as ElementNode
    expect(code[0]).toBe('code')
    expect(code[1].class).toContain('shiki')
    expect(Array.isArray(code[2])).toBe(true)
  })

  it('accepts a HighlighterCore from createHighlighterCore', async () => {
    const hl = await createHighlighterCore({
      themes: [githubLight, githubDark],
      langs: [javascript],
      engine: engine(),
    })
    const pre = await highlight(fence, shiki({ highlighter: hl }))

    expect(pre[1].class).toContain('github-light')
    expect((pre[2] as ElementNode)[2]).not.toBe('const answer = 42')
  })

  it('accepts a Highlighter from createHighlighter', async () => {
    const hl = await createHighlighter({
      themes: [githubLight, githubDark],
      langs: [javascript],
      engine: engine(),
    })
    const plugin = shiki({ highlighter: hl })

    expect((await highlight(fence, plugin))[1].class).toContain('github-light')
  })

  it('accepts a promise of a highlighter', async () => {
    const hl = primitive()
    const plugin = shiki({ highlighter: Promise.resolve(hl) })

    expect((await highlight(fence, plugin))[1].class).toContain('github-light')
  })

  it('accepts a highlighter on the core entry without themes or languages', async () => {
    const hl = primitive([githubLight, githubDark], [javascript])
    const plugin = shikiCore({ highlighter: hl })
    const pre = await highlight(fence, plugin)

    expect(pre[1].class).toContain('github-light')
  })

  it('uses theme names with a dark class suffix and pre styles', async () => {
    const pre = await highlight(
      fence,
      shiki({
        highlighter: primitive(),
        themes: { light: 'github-light', dark: 'github-dark' },
        preStyles: true,
      })
    )

    expect(pre[1].class).toContain('shiki-themes github-light github-dark')
    expect(pre[1].class).toContain('dark:github-dark')
    expect(pre[1].style).toBe('background-color:#fff;color:#24292e;--shiki-dark-bg:#24292e;--shiki-dark:#e1e4e8')
  })

  it('does not add a dark class suffix when only a light theme is configured', async () => {
    const pre = await highlight(fence, shiki({ highlighter: primitive(), themes: { light: 'github-light' } }))

    expect(pre[1].class).toContain('github-light')
    expect(pre[1].class).not.toContain('dark:')
  })

  it('uses a single loaded theme when the highlighter has no dark theme', async () => {
    const pre = await highlight(fence, shiki({ highlighter: primitive([githubLight]) }))

    expect(pre[1].class).toContain('github-light')
    expect(pre[1].class).not.toContain('github-dark')
  })

  it('uses the inferred highlighter themes for pre styles when no themes are configured', async () => {
    const pre = await highlight(fence, shiki({ highlighter: primitive(), themes: {}, preStyles: true }))

    expect(pre[1].style).toBe('background-color:#fff;color:#24292e;--shiki-dark-bg:#24292e;--shiki-dark:#e1e4e8')
  })

  it('retokenizes when the custom highlighter loads a second theme while streaming', async () => {
    const hl = primitive([githubDark], [javascript])
    const parse = createMarkdownParser({ plugins: [shiki({ highlighter: hl })] })
    const source = (tail: string) => `${fence}\n\n${tail}`

    const darkOnly = await parse(source('a'), { streaming: true })
    expect((darkOnly.nodes[0] as ElementNode)[1].class).toContain('github-dark')
    expect((darkOnly.nodes[0] as ElementNode)[1].class).not.toContain('github-light')

    await hl.loadTheme(githubLight)

    // The same raw fence comes back, so the cached single-theme tokens must not be reused.
    const bothThemes = await parse(source('ab'), { streaming: true })
    expect((bothThemes.nodes[0] as ElementNode)[1].class).toContain('github-light')
    expect((bothThemes.nodes[0] as ElementNode)[1].class).toContain('github-dark')
  })

  it('loads explicit theme registrations and languages into the custom highlighter', async () => {
    const hl = primitive([], [])
    const pre = await highlight(
      '```typescript\nconst answer: number = 42\n```',
      shiki({
        highlighter: hl,
        themes: { light: githubLight, dark: githubDark },
        languages: [typescript],
      })
    )

    expect(pre[1].class).toContain('shiki-themes github-light github-dark')
    expect(hl.getLoadedThemes()).toEqual(['github-light', 'github-dark'])
    expect(hl.getLoadedLanguages()).toContain('typescript')
  })

  it('does not initialize or pollute the shared highlighter', async () => {
    const hl = primitive([githubLight, githubDark], [javascript])
    await highlight(fence, shiki({ highlighter: hl }))

    // No default themes, default languages, or Comark grammar are loaded into it.
    expect(hl.getLoadedThemes()).toEqual(['github-light', 'github-dark'])
    expect(hl.getLoadedLanguages()).toEqual(expect.arrayContaining(['javascript']))
    expect(hl.getLoadedLanguages()).not.toContain('typescript')
    expect(hl.getLoadedLanguages()).not.toContain('vue')

    const shared = await getHighlighter()
    expect(shared).not.toBe(hl)
    expect(shared.getLoadedThemes()).toEqual(
      expect.arrayContaining(['material-theme-lighter', 'material-theme-palenight'])
    )
    expect(shared.getLoadedThemes()).not.toContain('github-light')
  })
})
