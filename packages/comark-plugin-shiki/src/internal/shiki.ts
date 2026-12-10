import type { LanguageRegistration, ShikiTransformer, ShikiPrimitive, ThemeRegistration, ThemedToken } from 'shiki'
import type { ElementNode, Node, MarkdownDocument, ElementNodeAttributes } from 'comark'
import { defineComarkPlugin } from 'comark'
import { createShikiPrimitive } from 'shiki'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { codeToHast, codeToTokens, getTokenStyleObject, stringifyTokenStyle } from 'shiki/core'
import comarkLanguages from '../language-comark.ts'

// Only highlighters detect inline-code languages, so this lives here instead of
// in `comark`. `@comark/plugin-rangi` and `@comark/plugin-pierre-highlights`
// carry equivalent copies that must stay in sync with this one.

/**
 * Fragment languages: a name authors write in `{lang="..."}` mapped onto a real
 * grammar plus source that seeds the grammar state and is then discarded.
 * Named after the `@nuxtjs/mdc` conventions so `ts-type` and `vue-html` keep
 * working for sites migrating off it.
 */
const GRAMMAR_CONTEXTS = new Map<string, { lang: string; grammarContextCode: string }>([
  ['ts-type', { lang: 'typescript', grammarContextCode: 'let a:' }],
  ['vue-html', { lang: 'vue', grammarContextCode: '<template>' }],
])

/**
 * Read the language an inline `<code>` declares. `lang` wins over `language`:
 * `lang` is what authors type, `language` is what the fence path already uses.
 */
function inlineCodeLanguage(attrs: ElementNodeAttributes): string | undefined {
  const raw = attrs?.lang ?? attrs?.language
  if (typeof raw !== 'string') return undefined
  return raw.trim() || undefined
}

/**
 * A theme the plugin can highlight with: a registration object, or the name of
 * a theme already loaded in the highlighter.
 */
export type ShikiThemeInput = ThemeRegistration | string

/** Options shared by both plugin entries. */
export interface ShikiOptionsBase {
  /**
   * An existing Shiki highlighter to reuse instead of the shared instance. The
   * plugin loads no default themes or languages into it; only `themes` passed
   * as registrations and `languages` it does not have yet are loaded.
   */
  highlighter?: ShikiPrimitive | Promise<ShikiPrimitive>

  /**
   * Transformers to apply to the code blocks
   * @default undefined
   */
  transformers?: ShikiTransformer[]

  /**
   * Whether to add pre styles to the code blocks
   * @default false
   */
  preStyles?: boolean

  /**
   * Whether to highlight inline code that declares a language, e.g.
   * `` `Ref<T>`{lang="ts-type"} ``. `lang` wins over `language`. Inline code
   * uses the fast token path, so `transformers` and `preStyles` do not apply.
   *
   * @default true
   */
  inlineCode?: boolean
}

/** Core options when the plugin creates its own highlighter. */
export interface ShikiCoreOptionsWithRegistrations extends ShikiOptionsBase {
  highlighter?: undefined

  /**
   * Languages to register. Required; core has no default language set.
   */
  languages: Array<LanguageRegistration | LanguageRegistration[]>

  /**
   * Themes to register. Required; core has no default themes.
   * Provide at least one of `light` or `dark`.
   */
  themes: {
    light?: ThemeRegistration
    dark?: ThemeRegistration
  }
}

/** Core options when an existing highlighter is reused. */
export interface ShikiCoreOptionsWithHighlighter extends ShikiOptionsBase {
  highlighter: ShikiPrimitive | Promise<ShikiPrimitive>

  /**
   * Extra languages to load into `highlighter` when it does not have them yet.
   */
  languages?: Array<LanguageRegistration | LanguageRegistration[]>

  /**
   * Themes to use. Accepts registrations or the names of themes already
   * loaded in `highlighter`; defaults to the themes `highlighter` has loaded.
   */
  themes?: {
    light?: ShikiThemeInput
    dark?: ShikiThemeInput
  }
}

export type ShikiCoreOptions = ShikiCoreOptionsWithRegistrations | ShikiCoreOptionsWithHighlighter

/**
 * Options for the standard `@comark/plugin-shiki` entry.
 * Themes and languages are optional; defaults ship with that entry.
 */
export interface ShikiOptions extends ShikiOptionsBase {
  /**
   * Whether to register the built-in default language set.
   * @default true
   */
  registerDefaultLanguages?: boolean

  /**
   * Whether to register the built-in default theme definitions.
   * @default true
   */
  registerDefaultThemes?: boolean

  /**
   * Additional languages to register (merged on top of the default set when
   * `registerDefaultLanguages` is true).
   */
  languages?: Array<LanguageRegistration | LanguageRegistration[]>

  /**
   * Themes to use. Defaults to Material light/dark when `registerDefaultThemes` is true.
   */
  themes?: {
    light?: ShikiThemeInput
    dark?: ShikiThemeInput
  }
}

export interface CodeBlockAttributes {
  language?: string
  class?: string
  highlights?: number[]
  meta?: string
}

export type ShikiThemeLoader = () => Promise<ThemeRegistration>
export type ShikiLanguageLoader = () => Promise<LanguageRegistration | LanguageRegistration[]>

const DEFAULT_LIGHT_THEME = 'material-theme-lighter'
const DEFAULT_DARK_THEME = 'material-theme-palenight'

let highlighter: ShikiPrimitive | null = null
let highlighterPromise: Promise<ShikiPrimitive> | null = null
let defaultThemesLoaded = false
let defaultLanguagesLoaded = false
const loadedThemes: Set<string> = new Set()
const loadedLanguages: Set<string> = new Set()

/**
 * Get or create the Shiki highlighter instance
 * Uses a singleton pattern to avoid creating multiple highlighters
 */
export async function getHighlighter(
  options: ShikiOptions = {},
  defaultThemeLoaders: ShikiThemeLoader[] = [],
  defaultLanguageLoaders: ShikiLanguageLoader[] = []
): Promise<ShikiPrimitive> {
  // A user-provided highlighter is never mixed with the shared instance. Only
  // the registrations passed alongside it are loaded, and only when missing.
  if (options.highlighter) {
    const hl = await options.highlighter
    await loadExplicitRegistrations(hl, options)
    return hl
  }

  if (highlighter) {
    // Fast path: skip resolveRegistrations() when no custom themes/languages are requested
    if (!needsLoad(options, defaultThemeLoaders, defaultLanguageLoaders)) {
      return highlighter
    }
    await loadOptions(highlighter, options, defaultThemeLoaders, defaultLanguageLoaders)

    return highlighter
  }

  if (highlighterPromise) {
    // The in-flight highlighter may not be loading this caller's themes or
    // languages, so load the extras once it resolves instead of returning early.
    const pending = await highlighterPromise
    if (needsLoad(options, defaultThemeLoaders, defaultLanguageLoaders)) {
      await loadOptions(pending, options, defaultThemeLoaders, defaultLanguageLoaders)
    }
    return pending
  }

  try {
    highlighterPromise = (async () => {
      const { themes, languages } = await resolveRegistrations(options, defaultThemeLoaders, defaultLanguageLoaders)
      const hl = createShikiPrimitive({
        themes: themes,
        langs: languages,
        langAlias: {
          md: 'mdc',
          markdown: 'mdc',
          comark: 'mdc',
          'json-render': 'json',
          'yaml-render': 'yaml',
        },
        engine: createJavaScriptRegexEngine({ forgiving: true }),
      })

      await Promise.all(themes.map((theme) => loadTheme(hl, theme)))
      await Promise.all(languages.map((language) => loadLanguage(hl, language)))
      if (defaultThemeLoaders.length > 0 && options.registerDefaultThemes !== false) defaultThemesLoaded = true
      if (defaultLanguageLoaders.length > 0 && options.registerDefaultLanguages !== false) defaultLanguagesLoaded = true

      return hl
    })() as Promise<ShikiPrimitive>

    highlighter = await highlighterPromise
    highlighterPromise = null

    return highlighter
  } catch (error) {
    console.error('Failed to create highlighter: make sure `shiki` is installed', error)
    throw error
  }
}

function needsLoad(
  options: ShikiOptions,
  defaultThemeLoaders: ShikiThemeLoader[],
  defaultLanguageLoaders: ShikiLanguageLoader[]
): boolean {
  return (
    Boolean(options.themes || options.languages) ||
    (defaultThemeLoaders.length > 0 && !defaultThemesLoaded) ||
    (defaultLanguageLoaders.length > 0 && !defaultLanguagesLoaded)
  )
}

async function loadOptions(
  hl: ShikiPrimitive,
  options: ShikiOptions,
  defaultThemeLoaders: ShikiThemeLoader[],
  defaultLanguageLoaders: ShikiLanguageLoader[]
): Promise<void> {
  const { themes, languages } = await resolveRegistrations(options, defaultThemeLoaders, defaultLanguageLoaders)
  await Promise.all(themes.map((theme) => loadTheme(hl, theme)))
  await Promise.all(languages.map((language) => loadLanguage(hl, language)))
  if (defaultThemeLoaders.length > 0 && options.registerDefaultThemes !== false) defaultThemesLoaded = true
  if (defaultLanguageLoaders.length > 0 && options.registerDefaultLanguages !== false) defaultLanguagesLoaded = true
}

/**
 * Load only the registrations a caller passed next to `highlighter`, checking
 * that highlighter's own registries instead of the shared ones.
 */
async function loadExplicitRegistrations(hl: ShikiPrimitive, options: ShikiOptions): Promise<void> {
  const themes = Object.values(options.themes || {}).filter(
    (theme): theme is ThemeRegistration => typeof theme === 'object' && theme !== null
  )
  if (themes.length > 0) {
    const loaded = new Set(hl.getLoadedThemes())
    await Promise.all(themes.filter((theme) => !loaded.has(theme.name || '')).map((theme) => hl.loadTheme(theme)))
  }

  const languages = (options.languages || []) as Array<LanguageRegistration | LanguageRegistration[]>
  if (languages.length > 0) {
    const loaded = new Set(hl.getLoadedLanguages())
    await Promise.all(
      languages
        .filter((language) => {
          const entries = Array.isArray(language) ? language : [language]
          return entries.some((entry) => !loaded.has(entry.name || ''))
        })
        .map((language) => hl.loadLanguage(language))
    )
  }
}

async function resolveRegistrations(
  options: ShikiOptions,
  defaultThemeLoaders: ShikiThemeLoader[],
  defaultLanguageLoaders: ShikiLanguageLoader[]
) {
  // Theme names are resolved by the highlighter that loaded them, so only
  // registration objects can be loaded here.
  const themes = Object.values(options.themes || {}).filter(
    (theme): theme is ThemeRegistration => typeof theme === 'object' && theme !== null
  )
  const languages = [...(options.languages || [])] as Array<LanguageRegistration | LanguageRegistration[]>
  const promises: Array<Promise<{ type: 'theme' | 'lang'; value: any }>> = []

  // Default loaders are only provided by the standard entry; core passes empty arrays.
  if (options.registerDefaultThemes !== false) {
    for (const loadTheme of defaultThemeLoaders) {
      promises.push(loadTheme().then((value) => ({ type: 'theme' as const, value })))
    }
  }
  if (options.registerDefaultLanguages !== false) {
    for (const loadLanguage of defaultLanguageLoaders) {
      promises.push(loadLanguage().then((value) => ({ type: 'lang' as const, value })))
    }
  }

  const results = await Promise.all(promises)
  for (const result of results) {
    if (result.type === 'theme') themes.push(result.value)
    else languages.push(result.value)
  }
  // Built-in Comark grammar (mdc); always registered
  languages.push(comarkLanguages)

  return { themes, languages }
}

async function loadTheme(hl: ShikiPrimitive, theme: ThemeRegistration) {
  if (loadedThemes.has(theme.name || '')) {
    return
  }
  await hl.loadTheme(theme)
  loadedThemes.add(theme.name || '')
}

async function loadLanguage(hl: ShikiPrimitive, language: LanguageRegistration | LanguageRegistration[]) {
  if (
    loadedLanguages.has(Array.isArray(language) ? language.map((l) => l.name || '').join(',') : language.name || '')
  ) {
    return
  }
  await hl.loadLanguage(language)
  loadedLanguages.add(Array.isArray(language) ? language.map((l) => l.name || '').join(',') : language.name || '')
}

function themeName(theme: ShikiThemeInput | undefined): string | undefined {
  if (!theme) return undefined
  return typeof theme === 'string' ? theme : theme.name
}

function themeType(hl: ShikiPrimitive, name: string): 'light' | 'dark' | undefined {
  try {
    return hl.getTheme(name).type
  } catch {
    return undefined
  }
}

/**
 * Pick the themes to tokenize with. Configured themes win and are passed
 * through as given, so a registration without a `name` still tokenizes;
 * otherwise a user-provided highlighter reports its own themes, since the
 * Material defaults are not loaded in it.
 */
function resolveThemes(options: ShikiOptions, hl: ShikiPrimitive): { light: ShikiThemeInput; dark?: ShikiThemeInput } {
  const configuredLight = options.themes?.light
  const configuredDark = options.themes?.dark
  if (configuredLight || configuredDark) {
    const light = configuredLight || configuredDark || DEFAULT_LIGHT_THEME
    const dark = configuredDark || configuredLight || DEFAULT_DARK_THEME
    const lightName = themeName(light)
    const darkName = themeName(dark)
    // Themes without a name can only be compared by identity.
    const same = light === dark || (lightName !== undefined && lightName === darkName)
    return { light, dark: same ? undefined : dark }
  }
  if (!options.highlighter) return { light: DEFAULT_LIGHT_THEME, dark: DEFAULT_DARK_THEME }

  const loaded = hl.getLoadedThemes()
  let light: string | undefined
  let dark: string | undefined
  for (const name of loaded) {
    const type = themeType(hl, name)
    if (type === 'light' && !light) light = name
    else if (type === 'dark' && !dark) dark = name
  }
  if (light && dark) return { light, dark }
  if (light) return { light }
  if (dark) return { light: dark }
  // No theme declares a type: take the first as light, the second as its dark pair.
  if (loaded.length > 1) return { light: loaded[0], dark: loaded[1] }
  return { light: loaded[0] ?? DEFAULT_LIGHT_THEME }
}

interface ThemeColors {
  name?: string
  background?: string
  foreground?: string
}

function resolvedThemeColors(hl: ShikiPrimitive, name: string | undefined): ThemeColors | undefined {
  if (!name) return undefined
  try {
    const theme = hl.getTheme(name)
    return { name: theme.name || name, background: theme.bg, foreground: theme.fg }
  } catch {
    return { name }
  }
}

function themeColors(hl: ShikiPrimitive, theme: ShikiThemeInput | undefined): ThemeColors | undefined {
  if (!theme) return undefined
  if (typeof theme === 'string') return resolvedThemeColors(hl, theme)
  const background = theme.colors?.['editor.background']
  const foreground = theme.colors?.['editor.foreground']
  const resolved = background && foreground ? undefined : resolvedThemeColors(hl, theme.name)
  return {
    name: theme.name,
    background: background || resolved?.background,
    foreground: foreground || resolved?.foreground,
  }
}

/**
 * Convert a hast (HTML AST) node into a Node.
 * Uses pre-allocated arrays to avoid spread overhead.
 */
function hastToNode(input: any): Node {
  if (input.type === 'text') return input.value
  if (input.type === 'comment') return [null, {}, input.value]

  const props = input.properties || {}
  // Shiki transformers add classes with `addClassToHast`, which leaves `class` as an array.
  if (Array.isArray(props.class)) props.class = props.class.join(' ')
  if (input.tag === 'code' && props?.className && props.className.length === 0) {
    delete props.className
  }

  const children = input.children
  if (!children || children.length === 0) return [input.tagName, props]
  const len = children.length
  // eslint-disable-next-line unicorn/no-new-array -- pre-allocated for perf
  const result = new Array(len + 2)
  result[0] = input.tagName
  result[1] = props
  for (let i = 0; i < len; i++) {
    result[i + 2] = hastToNode(children[i])
  }
  return result as Node
}

/**
 * Build `<span style=...>` children for one tokenized line.
 * Replicates shiki's `mergeWhitespaceTokens`: a pure-whitespace token merges
 * into the following token unless it is underlined or struck through.
 */
function tokensToSpans(line: ThemedToken[]): Node[] {
  const spanCount = line.length
  let carry = ''
  const spans: Node[] = []
  for (let t = 0; t < spanCount; t++) {
    const tk = line[t]
    const canMerge = !(tk.fontStyle && (tk.fontStyle & 8 /* Strikethrough */ || tk.fontStyle & 4) /* Underline */)
    if (canMerge && /^\s+$/.test(tk.content) && t + 1 < spanCount) {
      carry += tk.content
    } else if (carry) {
      const style = stringifyTokenStyle(tk.htmlStyle || getTokenStyleObject(tk))
      if (canMerge) {
        spans.push(style ? ['span', { style }, carry + tk.content] : ['span', {}, carry + tk.content])
      } else {
        spans.push(['span', {}, carry])
        spans.push(style ? ['span', { style }, tk.content] : ['span', {}, tk.content])
      }
      carry = ''
    } else {
      const style = stringifyTokenStyle(tk.htmlStyle || getTokenStyleObject(tk))
      spans.push(style ? ['span', { style }, tk.content] : ['span', {}, tk.content])
    }
  }
  if (carry) {
    spans.push(['span', {}, carry])
  }
  return spans
}

// The streaming parser hands the same raw node to every update while its source
// is unchanged, so a plugin keeps its tokens by raw node. Output nodes are still
// rebuilt every time, since callers and later plugins may edit them in place.
type TokensCache = WeakMap<
  ElementNode,
  {
    code: string
    language: string
    light: ShikiThemeInput
    dark: ShikiThemeInput | undefined
    result: ReturnType<typeof codeToTokens>
  }
>

/**
 * Apply syntax highlighting to all code blocks in a Comark tree
 * Uses codeToTokens API with batched async operations
 */
export async function highlightCodeBlocks(
  tree: MarkdownDocument,
  options: ShikiOptions = {},
  defaultThemeLoaders: ShikiThemeLoader[] = [],
  defaultLanguageLoaders: ShikiLanguageLoader[] = [],
  tokensCache?: TokensCache
): Promise<MarkdownDocument> {
  interface CodeBlockRef {
    node: Node
    path: number[]
  }

  const codeBlocks: CodeBlockRef[] = []
  const inlineCodes: CodeBlockRef[] = []
  const pathBuf: number[] = []
  const inlineEnabled = options.inlineCode !== false

  // Recursively find <pre><code> blocks, tracking their path via push/pop on a shared buffer
  const walkChildren = (element: ElementNode): void => {
    for (let i = 2; i < element.length; i++) {
      const child = element[i]
      if (typeof child === 'string') continue
      if (!Array.isArray(child) || child.length < 3) continue
      pathBuf.push(i - 2)
      if (child[0] === 'pre' && Array.isArray(child[2]) && child[2][0] === 'code') {
        const codeContent = child[2][2]
        if (typeof codeContent === 'string') {
          codeBlocks.push({ node: child, path: pathBuf.slice() })
        }
      } else if (inlineEnabled && child[0] === 'code' && child.length === 3 && typeof child[2] === 'string') {
        // A raw-HTML `<code lang="ts">` is authored markup, not Comark inline
        // code, and replacing it with spans would break its round-trip.
        const inlineAttrs = child[1] as ElementNodeAttributes
        if (inlineAttrs?.$?.html !== 1 && inlineCodeLanguage(inlineAttrs)) {
          inlineCodes.push({ node: child, path: pathBuf.slice() })
        }
      }
      walkChildren(child as ElementNode)
      pathBuf.pop()
    }
  }

  for (let i = 0; i < tree.nodes.length; i++) {
    const node = tree.nodes[i]
    if (typeof node === 'string') continue
    if (!Array.isArray(node) || node.length < 3) continue
    if (node[0] === 'pre' && Array.isArray(node[2]) && node[2][0] === 'code') {
      const codeContent = node[2][2]
      if (typeof codeContent === 'string') {
        codeBlocks.push({ node, path: [i] })
      }
    }
    pathBuf.length = 1
    pathBuf[0] = i
    walkChildren(node as ElementNode)
  }

  if (codeBlocks.length === 0 && inlineCodes.length === 0) return tree

  const hl = await getHighlighter(options, defaultThemeLoaders, defaultLanguageLoaders)
  const resolvedThemes = resolveThemes(options, hl)
  const themeOptions = {
    light: resolvedThemes.light,
    dark: resolvedThemes.dark,
  }

  const hasTransformers = options.transformers && options.transformers.length > 0
  // Resolved themes are the fallback for `preStyles`, so an empty `themes: {}`
  // next to a highlighter still describes the themes tokenization used.
  const hasConfiguredThemes = Boolean(options.themes?.light || options.themes?.dark)
  const configuredDarkTheme = themeName(options.themes?.dark)
  const darkClassSuffix = configuredDarkTheme ? ` dark:${configuredDarkTheme}` : ''

  const newNodes = [...tree.nodes] as Node[]

  // Copy only the spine from root to `path` to preserve immutability. Each
  // level reads back from `newNodes`, so several replacements under a shared
  // ancestor compose instead of clobbering each other.
  const replaceAt = (path: number[], replacement: Node): void => {
    if (path.length === 1) {
      newNodes[path[0]] = replacement
      return
    }
    const rootIdx = path[0]
    let current = [...(newNodes[rootIdx] as ElementNode)] as ElementNode
    newNodes[rootIdx] = current
    for (let j = 1; j < path.length - 1; j++) {
      const childSlot = path[j] + 2
      const next = [...(current[childSlot] as ElementNode)] as ElementNode
      current[childSlot] = next
      current = next
    }
    current[path[path.length - 1] + 2] = replacement
  }

  for (let i = 0; i < codeBlocks.length; i++) {
    const { node, path } = codeBlocks[i]
    const code = (node[2] as any)[2] as string
    const attrs = node[1] as CodeBlockAttributes
    const preAttrs = attrs as Record<string, any>
    const language: string = (attrs as any)?.language

    let classStr: string
    let codeChildren: Node[]

    try {
      if (hasTransformers) {
        // Transformers operate on hast, so we must go through codeToHast
        const result = codeToHast(hl, code, {
          lang: language,
          transformers: options.transformers,
          themes: themeOptions,
          meta: { __raw: attrs.meta },
        })
        const preNode = result.children.map(hastToNode)[0] as ElementNode
        classStr = String((preNode[1] as ElementNodeAttributes).class)
        codeChildren = (preNode[2] as ElementNode).slice(2) as Node[]
      } else {
        // Fast path: build Nodes directly from tokens, skipping hast
        const cached = tokensCache?.get(node as ElementNode)
        const result =
          cached?.code === code &&
          cached.language === language &&
          cached.light === resolvedThemes.light &&
          cached.dark === resolvedThemes.dark
            ? cached.result
            : codeToTokens(hl, code, {
                lang: language,
                themes: themeOptions,
              })
        tokensCache?.set(node as ElementNode, {
          code,
          language,
          light: resolvedThemes.light,
          dark: resolvedThemes.dark,
          result,
        })
        classStr = `shiki ${result.themeName || ''}`

        const tokenLines = result.tokens
        codeChildren = []
        for (let li = 0; li < tokenLines.length; li++) {
          const spans = tokensToSpans(tokenLines[li])

          // eslint-disable-next-line unicorn/no-new-array -- pre-allocated for perf
          const lineNode = new Array(spans.length + 2) as ElementNode
          lineNode[0] = 'span'
          lineNode[1] = { class: 'line' }
          for (let s = 0; s < spans.length; s++) lineNode[s + 2] = spans[s]

          codeChildren.push(lineNode as Node)
          if (li < tokenLines.length - 1) codeChildren.push('\n')
        }
      }
    } catch {
      classStr = 'shiki'
      codeChildren = [code]
    }

    if (darkClassSuffix) classStr += darkClassSuffix

    const highlightSet = Array.isArray(preAttrs.highlights) ? new Set<number>(preAttrs.highlights) : null
    let line = 1
    let write = 0
    for (let c = 0; c < codeChildren.length; c++) {
      const child = codeChildren[c]
      codeChildren[write++] = child
      // Only Shiki's `span.line` is a line; comments or elements a transformer inserts must not take the newline.
      if (Array.isArray(child) && child[0] === 'span' && ` ${child[1].class} `.includes(' line ')) {
        if (highlightSet !== null && highlightSet.has(line)) {
          child[1].class = `${child[1].class ?? ''} highlight`.trim()
        }
        // The newline lives inside its line, so `.line { display: block }` neither doubles nor drops line breaks.
        // It may sit after comments a transformer inserted, which render nothing and stay in place.
        let next = c + 1
        while (Array.isArray(codeChildren[next]) && codeChildren[next][0] === null) next++
        if (codeChildren[next] === '\n') {
          child.push('\n')
          for (let k = c + 1; k < next; k++) codeChildren[write++] = codeChildren[k]
          c = next
        }
        line += 1
      }
    }
    codeChildren.length = write

    // Merge highlighter class with any user-supplied class (e.g. from
    // `::pre{.user-class}`) so the wrapper's class isn't lost.
    const userClass = typeof preAttrs.class === 'string' ? preAttrs.class.trim() : ''
    const newPreAttrs: Record<string, any> = {
      ...preAttrs,
      class: userClass ? `${classStr} . ${userClass}` : classStr,
    }

    if (options.preStyles && (hasConfiguredThemes || options.highlighter)) {
      const lightTheme = themeColors(hl, hasConfiguredThemes ? options.themes?.light : resolvedThemes.light)
      const darkTheme = themeColors(hl, hasConfiguredThemes ? options.themes?.dark : resolvedThemes.dark)
      const styles: string[] = []

      if (lightTheme?.background) {
        styles.push(`background-color:${lightTheme.background}`)
      }
      if (lightTheme?.foreground) {
        styles.push(`color:${lightTheme.foreground}`)
      }
      if (lightTheme?.name !== darkTheme?.name) {
        if (darkTheme?.background) {
          styles.push(`--shiki-dark-bg:${darkTheme.background}`)
        }
        if (darkTheme?.foreground) {
          styles.push(`--shiki-dark:${darkTheme.foreground}`)
        }
      }
      if (hasConfiguredThemes || styles.length > 0) newPreAttrs.style = styles.join(';')
    }

    const codeEl = node[2] as ElementNode
    const codeAttrs = (codeEl[1] as Record<string, any>) || {}
    // eslint-disable-next-line unicorn/no-new-array -- pre-allocated for perf
    const codeNode = new Array(codeChildren.length + 2) as ElementNode
    codeNode[0] = 'code'
    codeNode[1] = codeAttrs
    for (let j = 0; j < codeChildren.length; j++) codeNode[j + 2] = codeChildren[j]
    const newPreNode: Node = ['pre', newPreAttrs, codeNode]

    replaceAt(path, newPreNode)
  }

  // `getLoadedLanguages()` includes alias names, so a registered alias resolves.
  const loadedLangs = inlineCodes.length > 0 ? new Set(hl.getLoadedLanguages()) : new Set<string>()

  for (let i = 0; i < inlineCodes.length; i++) {
    const { node, path } = inlineCodes[i]
    const el = node as ElementNode
    const attrs = el[1] as ElementNodeAttributes
    const code = el[2] as string
    const written = inlineCodeLanguage(attrs) as string
    const context = GRAMMAR_CONTEXTS.get(written.toLowerCase())
    const lang = context?.lang ?? written

    // Unlike a `<pre>`, an inline `<code>` is not unambiguously code, since
    // `lang` is a real HTML attribute for natural language. Leave
    // `` `Bonjour`{lang="fr"} `` exactly as it was authored rather than tagging
    // it `.shiki`. Any other shiki failure is a real one and must surface.
    if (!loadedLangs.has(lang)) continue

    const result = codeToTokens(hl, code, {
      lang,
      grammarContextCode: context?.grammarContextCode,
      themes: themeOptions,
    })
    const spans: Node[] = []
    for (let li = 0; li < result.tokens.length; li++) {
      if (li > 0) spans.push('\n')
      for (const span of tokensToSpans(result.tokens[li])) spans.push(span)
    }
    if (spans.length === 0) spans.push(code)
    const classStr = `shiki ${result.themeName || ''}${darkClassSuffix}`

    const userClass = typeof attrs.class === 'string' ? attrs.class.trim() : ''
    // eslint-disable-next-line unicorn/no-new-array -- pre-allocated for perf
    const inlineNode = new Array(spans.length + 2) as ElementNode
    inlineNode[0] = 'code'
    inlineNode[1] = { ...attrs, class: userClass ? `${classStr} . ${userClass}` : classStr }
    for (let s = 0; s < spans.length; s++) inlineNode[s + 2] = spans[s]

    replaceAt(path, inlineNode as Node)
  }

  return { ...tree, nodes: newNodes }
}

/**
 * Reset the highlighter instance
 * Useful for testing or when you want to reconfigure
 */
export function resetHighlighter(): void {
  highlighter = null
  highlighterPromise = null
  defaultThemesLoaded = false
  defaultLanguagesLoaded = false
  loadedThemes.clear()
  loadedLanguages.clear()
}

export function createShikiPlugin<TOptions extends ShikiOptions = ShikiOptions>(
  defaultThemeLoaders: ShikiThemeLoader[] = [],
  defaultLanguageLoaders: ShikiLanguageLoader[] = []
) {
  return defineComarkPlugin<TOptions>((options) => {
    const tokensCache: TokensCache = new WeakMap()
    return {
      name: 'shiki',
      async post(state) {
        state.tree = await highlightCodeBlocks(
          state.tree,
          (options || {}) as ShikiOptions,
          defaultThemeLoaders,
          defaultLanguageLoaders,
          tokensCache
        )
      },
    }
  })
}
