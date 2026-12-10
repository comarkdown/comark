---
title: Shiki (Highlight)
description: Highlight code blocks and language-tagged inline code with Shiki themes and transformers.
seo:
  title: Syntax Highlighting using Shiki
navigation:
  icon: i-lucide-code
links:
  - label: Parse API
    icon: i-lucide-file-code
    to: /reference/parse
    color: neutral
    variant: soft
  - label: Twoslash
    icon: i-simple-icons-typescript
    to: /kb/twoslash
    color: neutral
    variant: soft
  - label: Custom pre
    icon: i-lucide-clipboard-copy
    to: /kb/custom-code-block
    color: neutral
    variant: soft
---

The `@comark/plugin-shiki` plugin highlights code blocks and language-tagged inline code using [Shiki](https://shiki.style/). It supports custom themes, line highlighting, transformers, and dual light/dark palettes.

For a lighter alternative without TextMate grammars, see [`@comark/plugin-rangi`](/plugins/official/rangi).

## Installation

`shiki` ships as a dependency of `@comark/plugin-shiki`, so there is nothing else to install:

```bash [terminal]
npm install @comark/plugin-shiki
```

For explicit theme and language imports (recommended for tree-shaking and required for the `core` entry), install the standalone packages too:

```bash [terminal]
npm install @shikijs/themes @shikijs/langs
```

| Package | When you need it |
|---|---|
| `@comark/plugin-shiki` | Always |
| [`@shikijs/themes`](https://www.npmjs.com/package/@shikijs/themes) | Importing themes such as `@shikijs/themes/github-dark` |
| [`@shikijs/langs`](https://www.npmjs.com/package/@shikijs/langs) | Importing languages such as `@shikijs/langs/typescript` |
| [`shiki`](https://www.npmjs.com/package/shiki) | Importing the `shiki/core` helpers, such as `codeToHtml`, directly. Under strict package managers like pnpm, a transitive dependency is not importable, so install it explicitly (`npm install shiki` / `pnpm add shiki`) |

::tip
The standard entry ships Material themes and a default language set, so you can call `shiki()` with no options after installing only `@comark/plugin-shiki`. Install `@shikijs/themes` and `@shikijs/langs` when you pass custom `themes` or `languages`, or when you use `@comark/plugin-shiki/core`. The only case that needs one more package is importing helpers from `shiki/core` yourself, which requires `shiki` as a direct dependency.
::

## Usage

### Standard entry

Calling `shiki()` with no options registers Material light and dark themes along with common languages (`vue`, `tsx`, `svelte`, `astro`, `typescript`, `javascript`, `bash`, `json`, `yaml`, and Comark/`mdc`):

```typescript
import { parseMarkdown } from 'comark'
import shiki from '@comark/plugin-shiki'

const result = await parseMarkdown(content, {
  plugins: [shiki()]
})
```

Override themes (import from `@shikijs/themes`):

```typescript
import { parseMarkdown } from 'comark'
import shiki from '@comark/plugin-shiki'
import githubLight from '@shikijs/themes/github-light'
import githubDark from '@shikijs/themes/github-dark'

const result = await parseMarkdown(content, {
  plugins: [
    shiki({
      themes: {
        light: githubLight,
        dark: githubDark
      }
    })
  ]
})
```

### Core entry (minimal bundle)

To exclude the default theme and language chunks from your bundle, import from `@comark/plugin-shiki/core`. Both `themes` and `languages` are **required** (`ShikiCoreOptions`), and there are no `registerDefault*` flags:

```typescript
import shiki from '@comark/plugin-shiki/core'
import javascript from '@shikijs/langs/javascript'
import typescript from '@shikijs/langs/typescript'
import githubLight from '@shikijs/themes/github-light'
import githubDark from '@shikijs/themes/github-dark'

const plugins = [
  shiki({
    languages: [javascript, typescript],
    themes: { light: githubLight, dark: githubDark },
  })
]
```

The Comark TextMate grammar can also be imported independently from the plugin-owned language entry:

```typescript
import comarkLanguages, { comarkLanguage } from '@comark/plugin-shiki/language-comark'
```

The default export includes the Comark grammar and its Markdown, YAML, and HTML dependencies, ready to pass to Shiki. This entry imports only the grammar and those registrations, not the plugin runtime. The grammar supports inline and block component attributes, including braces inside quoted values such as `:badge{title="a}b"}`.

With framework components:

::code-group

```vue [Vue]
<script setup lang="ts">
import { Markdown } from '@comark/vue'
import shiki from '@comark/plugin-shiki'
import githubLight from '@shikijs/themes/github-light'
import githubDark from '@shikijs/themes/github-dark'

const plugins = [
  shiki({
    themes: { light: githubLight, dark: githubDark }
  })
]
</script>

<template>
  <Suspense>
    <Markdown :plugins="plugins">{{ content }}</Markdown>
  </Suspense>
</template>

<style scoped>
html.dark .shiki :deep(span) {
  color: var(--shiki-dark) !important;
  background-color: var(--shiki-dark-bg) !important;
  font-style: var(--shiki-dark-font-style) !important;
  font-weight: var(--shiki-dark-font-weight) !important;
  text-decoration: var(--shiki-dark-text-decoration) !important;
}
</style>
```

```tsx [React]
import { Markdown } from '@comark/react'
import shiki from '@comark/plugin-shiki'
import githubLight from '@shikijs/themes/github-light'
import githubDark from '@shikijs/themes/github-dark'

<Markdown
  plugins={[shiki({ themes: { light: githubLight, dark: githubDark } })]}
>
  {content}
</Markdown>
```

::

---

## Features

### Dual-theme support

Highlight code with different themes for light and dark modes. Both palettes are embedded as CSS custom properties, so there is no flash on theme switch. See all [available Shiki themes](https://shiki.style/themes).

```typescript
shiki({
  themes: {
    light: githubLight,
    dark: githubDark
  }
})
```

### Language detection

Comark reads the language from the code fence info string and highlights accordingly. On the standard entry, the default language set is pre-registered; pass extra grammars via `languages` (from `@shikijs/langs`). On `core`, only the languages you pass are available. See all [supported Shiki languages](https://shiki.style/languages).

````markdown
```typescript
const x: number = 42
```
````

### Inline code

Inline code is highlighted when it declares a language with the attributes syntax. `lang` wins over `language`:

```markdown
The type is `Ref<HTMLInputElement | null>`{lang="ts-type"} and the component is `<UButton />`{lang="vue-html"}.
```

The plugin includes two built-in fragment languages: `ts-type` (TypeScript seeded with `let a:`) and `vue-html` (Vue seeded with `<template>`). Without that seed, a bare type or bare tag falls through to plain text.

The `<code>` element gets the same `shiki` class a `<pre>` gets, so the dual-theme CSS in [Styling](#styling) covers it with no extra rules. Inline code uses the fast token path, so `transformers` and `preStyles` do not apply to it.

Inline code naming a grammar that is not registered is left as written, with no class and no spans. `lang` is a real HTML attribute for natural language, so `` `Bonjour`{lang="fr"} `` must not be treated as code. A fenced block behaves differently and still falls back to an unhighlighted `.shiki` block, because a `<pre>` is unambiguously code.

Set `inlineCode: false` to turn this off.

### Line highlighting

Highlight specific lines using `{line-numbers}` syntax:

````markdown
```javascript {2-3,5}
function example() {
  const a = 1  // highlighted
  const b = 2  // highlighted
  const c = 3
  return a + b + c  // highlighted
}
```
````

Lines receive the `.highlight` class; see [Styling](#styling) for the required CSS.

### Filename metadata

Display a filename label above the code block:

````markdown
```javascript [server.js]
const app = express()
```
````

### Language loading

Install `@shikijs/langs` and import grammars to register extra languages (or all languages on `core`):

```bash [terminal]
npm install @shikijs/langs
```

```typescript
import javascript from '@shikijs/langs/javascript'
import typescript from '@shikijs/langs/typescript'
import python from '@shikijs/langs/python'

shiki({
  languages: [javascript, typescript, python]
})
```

::tip
**Standard entry.** Default languages are pre-registered, and `languages` merges on top. Set `registerDefaultLanguages: false` to replace the set.
**Core entry.** No default languages are bundled. `languages` is required and defines the full set (alongside the built-in Comark/`mdc` grammar).
::

### Transformers

Pass any [Shiki transformer](https://shiki.style/guide/transformers) via `transformers` to add diff annotations, focus lines, or custom classes:

```typescript
import { transformerNotationDiff } from '@shikijs/transformers'

shiki({
  themes: { light: githubLight, dark: githubDark },
  transformers: [transformerNotationDiff()]
})
```

For TypeScript code blocks, [`@shikijs/twoslash`](/kb/twoslash) runs the TypeScript compiler to add inline type tooltips and error annotations.

### Pre styles

Set `preStyles: true` to add inline background and foreground colors to `<pre>` elements based on the active theme.

---

## API

### `shiki(options?)` (standard entry)

```typescript
import shiki from '@comark/plugin-shiki'
// shiki(options?: ShikiOptions): ComarkPlugin
```

Returns a `ComarkPlugin` with bundled Material themes and the default language set. Options are optional.

### `shiki(options)` (core entry)

```typescript
import shiki from '@comark/plugin-shiki/core'
// shiki(options: ShikiCoreOptions): ComarkPlugin
```

Returns a `ComarkPlugin` with **no** bundled themes or languages. `themes` and `languages` are required. Import them from `@shikijs/themes` and `@shikijs/langs`.

### `getHighlighter(options?)`

```typescript
import { getHighlighter } from '@comark/plugin-shiki'
// getHighlighter(options?: ShikiOptions): Promise<ShikiPrimitive>
```

Returns the shared `ShikiPrimitive` highlighter the plugin highlights with. It is created on the first call and reused afterwards; passing `themes` or `languages` registers them on that same instance, so later calls are cheap.

```typescript
import { getHighlighter } from '@comark/plugin-shiki'

const highlighter = await getHighlighter()
```

A `ShikiPrimitive` is the first argument of the `shiki/core` helpers `codeToHtml` and `codeToTokens`, so the shared highlighter also covers strings that are not part of a parsed document:

```typescript
import { getHighlighter } from '@comark/plugin-shiki'
import { codeToHtml, codeToTokens } from 'shiki/core'

const highlighter = await getHighlighter()

const html = codeToHtml(highlighter, 'const answer: number = 42', {
  lang: 'typescript',
  theme: 'material-theme-lighter',
})

const { tokens } = codeToTokens(highlighter, 'const answer: number = 42', {
  lang: 'typescript',
  theme: 'material-theme-lighter',
})
```

::note
Importing from `shiki/core` requires `shiki` as a direct dependency of your project. It ships as a dependency of `@comark/plugin-shiki`, but strict package managers such as pnpm do not expose transitive dependencies, so install it yourself first:

```bash [terminal]
npm install shiki
# or
pnpm add shiki
```
::

On the core entry, `options` is required (`ShikiCoreOptions`), because nothing is bundled there:

```typescript
import { getHighlighter } from '@comark/plugin-shiki/core'
import typescript from '@shikijs/langs/typescript'
import githubLight from '@shikijs/themes/github-light'

const highlighter = await getHighlighter({
  languages: [typescript],
  themes: { light: githubLight },
})
```

### `highlightCodeBlocks(document, options?)`

```typescript
import { highlightCodeBlocks } from '@comark/plugin-shiki'
// highlightCodeBlocks(tree: MarkdownDocument, options?: ShikiOptions): Promise<MarkdownDocument>
```

Highlights every code block, and every inline code span that declares a language, in a document that is already parsed. When there is code to highlight it returns a new document and leaves the input untouched; when the document has no eligible code it returns the input document as-is, so do not rely on a new identity in that case. Use it when highlighting has to happen outside `parseMarkdown()`, for example in a renderer or a separate pipeline stage:

```typescript
import { parseMarkdown } from 'comark'
import { highlightCodeBlocks } from '@comark/plugin-shiki'

const document = await parseMarkdown(content)
const highlighted = await highlightCodeBlocks(document)
```

Options are the same as for `shiki(options)`. On the core entry, `options` is required:

```typescript
import { highlightCodeBlocks } from '@comark/plugin-shiki/core'
import typescript from '@shikijs/langs/typescript'
import githubLight from '@shikijs/themes/github-light'

const highlighted = await highlightCodeBlocks(document, {
  languages: [typescript],
  themes: { light: githubLight },
})
```

### `resetHighlighter()`

```typescript
import { resetHighlighter } from '@comark/plugin-shiki'
// resetHighlighter(): void
```

Drops the cached shared highlighter together with the themes and languages registered on it. The next `getHighlighter()` or `highlightCodeBlocks()` call builds a fresh instance, so a test starts from the default configuration instead of inheriting themes registered by an earlier one:

```typescript
import { afterEach } from 'vitest'
import { resetHighlighter } from '@comark/plugin-shiki'

afterEach(() => {
  resetHighlighter()
})
```

---

## Options

Each entry point has its own options type:

- **`ShikiOptions`** (`@comark/plugin-shiki`): `themes` and `languages` are optional, with `registerDefaultThemes` and `registerDefaultLanguages` flags.
- **`ShikiCoreOptions`** (`@comark/plugin-shiki/core`): `themes` and `languages` are **required**, with nothing bundled by default.

### Standard (`ShikiOptions`)

| Option | Type | Default | Description |
|---|---|---|---|
| [`themes`](#themes) | `object` | Material themes | Light and dark theme registrations |
| [`languages`](#languages) | `Array<LanguageRegistration \| LanguageRegistration[]>` | `undefined` | Extra languages (merged onto the default set) |
| [`transformers`](#transformers-1) | `ShikiTransformer[]` | `undefined` | Shiki transformers applied to every block |
| [`preStyles`](#prestyles) | `boolean` | `false` | Add inline background/foreground styles to `<pre>` |
| [`inlineCode`](#inlinecode) | `boolean` | `true` | Highlight inline code that declares a language |
| [`registerDefaultLanguages`](#registerdefaultlanguages) | `boolean` | `true` | Register the built-in default language set |
| [`registerDefaultThemes`](#registerdefaultthemes) | `boolean` | `true` | Register the built-in Material themes |

### Core (`ShikiCoreOptions`)

| Option | Type | Default | Description |
|---|---|---|---|
| `themes` | `object` | **required** | Light and/or dark theme registrations |
| `languages` | `Array<LanguageRegistration \| LanguageRegistration[]>` | **required** | Languages to register |
| `transformers` | `ShikiTransformer[]` | `undefined` | Shiki transformers applied to every block |
| `preStyles` | `boolean` | `false` | Add inline background/foreground styles to `<pre>` |
| `inlineCode` | `boolean` | `true` | Highlight inline code that declares a language |

### `themes`

Theme configuration for light and dark modes. Install [`@shikijs/themes`](https://www.npmjs.com/package/@shikijs/themes) and import from there:

```bash [terminal]
npm install @shikijs/themes
```

```typescript
import githubLight from '@shikijs/themes/github-light'
import githubDark from '@shikijs/themes/github-dark'

shiki({
  themes: {
    light: githubLight,
    dark: githubDark
  }
})
```

**Standard default:** `{ light: materialThemeLighter, dark: materialThemePalenight }` (when `registerDefaultThemes` is true). **Core:** required (at least one of `light` / `dark`).

### `languages`

Languages to register. Install [`@shikijs/langs`](https://www.npmjs.com/package/@shikijs/langs) and import from there. On the standard entry, values are merged on top of the default set when `registerDefaultLanguages` is true.

```bash [terminal]
npm install @shikijs/langs
```

```typescript
import javascript from '@shikijs/langs/javascript'
import typescript from '@shikijs/langs/typescript'

shiki({
  languages: [javascript, typescript]
})
```

**Standard default:** `undefined` (default set still registered via `registerDefaultLanguages`). **Core:** required.

### `transformers`

An array of [Shiki transformers](https://shiki.style/guide/transformers) applied to every highlighted block.

```typescript
import { transformerNotationDiff, transformerNotationHighlight } from '@shikijs/transformers'

shiki({
  transformers: [
    transformerNotationDiff(),       // [!code ++] / [!code --]
    transformerNotationHighlight(),  // [!code highlight]
  ]
})
```

**Default:** `undefined`

### `preStyles`

Add inline background and foreground color styles to `<pre>` elements based on the active theme.

```typescript
shiki({ preStyles: true })
```

**Default:** `false`

### `inlineCode`

Highlight inline code that declares a language, for example `` `Ref<T>`{lang="ts-type"} ``. See [Inline code](#inline-code).

```typescript
shiki({ inlineCode: false })
```

**Default:** `true`

### `registerDefaultLanguages`

Standard entry only. When `true`, these languages are pre-registered: `vue`, `tsx`, `svelte`, `astro`, `typescript`, `javascript`, `bash`, `json`, `yaml` (plus the built-in Comark/`mdc` grammar). Set to `false` to control the language set entirely via `languages`.

```typescript
shiki({
  registerDefaultLanguages: false,
  languages: [javascript, typescript]
})
```

**Default:** `true`

### `registerDefaultThemes`

Standard entry only. When `true`, registers `material-theme-lighter` (light) and `material-theme-palenight` (dark). Set it to `false` to skip loading those themes at runtime. To keep their import chunks out of a consumer bundle entirely, use `@comark/plugin-shiki/core` instead.

```typescript
shiki({
  registerDefaultThemes: false,
  themes: { light: githubLight, dark: githubDark }
})
```

**Default:** `true`

---

## Examples

### GitHub theme

```typescript
import { parseMarkdown } from 'comark'
import shiki from '@comark/plugin-shiki'
import githubLight from '@shikijs/themes/github-light'
import githubDark from '@shikijs/themes/github-dark'

const result = await parseMarkdown(content, {
  plugins: [shiki({ themes: { light: githubLight, dark: githubDark } })]
})
```

### Minimal bundle

Install the standalone Shiki packages, use `@comark/plugin-shiki/core` (`ShikiCoreOptions`), and import only the grammars and themes you use. Both `languages` and `themes` are required, and no defaults are bundled:

```bash [terminal]
npm install @comark/plugin-shiki @shikijs/langs @shikijs/themes
```

```typescript
import shiki from '@comark/plugin-shiki/core'
import javascript from '@shikijs/langs/javascript'
import typescript from '@shikijs/langs/typescript'
import githubDark from '@shikijs/themes/github-dark'

shiki({
  languages: [javascript, typescript],
  themes: { dark: githubDark }
})
```

### With transformers

```typescript
import {
  transformerNotationDiff,
  transformerNotationHighlight,
  transformerNotationFocus,
} from '@shikijs/transformers'

shiki({
  themes: { light: githubLight, dark: githubDark },
  transformers: [
    transformerNotationDiff(),       // [!code ++] / [!code --]
    transformerNotationHighlight(),  // [!code highlight]
    transformerNotationFocus(),      // [!code focus]
  ]
})
```

See the [Twoslash guide](/kb/twoslash) for TypeScript-powered type tooltips and error annotations in code blocks.

::tip{to="/kb/custom-code-block"}
Need a copy button or collapse threshold on a custom `ProsePre`? Highlighted blocks don't carry a `code` prop. Reconstruct the raw source from `__node` with `textContent()`.
::

### Live examples

::card{icon="i-lucide-code" title="Vue + Vite highlight" to="https://github.com/comarkdown/comark/tree/main/examples/3.plugins/vue-vite-highlight"}
Dual-theme highlighting across 10+ languages (including JavaScript, TypeScript, Python, Rust, Go, and SQL) with a theme toggle.
::

::card{icon="i-simple-icons-typescript" title="Vue + Vite Twoslash" to="https://github.com/comarkdown/comark/tree/main/examples/3.plugins/vue-vite-twoslash"}
Browser-side Twoslash with CDN-fetched TypeScript types and interactive type popovers.
::

---

## Styling

Shiki outputs tokens as `<span class="line">` elements inside a `<pre class="shiki">` block. Highlighted inline code gets the same `shiki` class on the `<code>` element, with the token spans directly inside it and no `.line` wrapper.

### Line highlight

Lines set with `{1,3-5}` syntax receive the `.highlight` class:

```css
.shiki span.line.highlight {
  background-color: rgba(255, 255, 0, 0.1);
  display: block;
  margin: 0 -1rem;
  padding: 0 1rem;
}
```

### Dark mode

When both `light` and `dark` themes are provided, Shiki embeds both palettes as CSS custom properties on every `<span>`. Activate the dark palette based on your project's dark-mode class:

```css
html.dark .shiki span {
  color: var(--shiki-dark) !important;
  background-color: var(--shiki-dark-bg) !important;
  font-style: var(--shiki-dark-font-style) !important;
  font-weight: var(--shiki-dark-font-weight) !important;
  text-decoration: var(--shiki-dark-text-decoration) !important;
}
```

In Vue scoped styles, use `:deep()` to reach Shiki spans:

```vue
<style scoped>
html.dark .shiki :deep(span) {
  color: var(--shiki-dark) !important;
  background-color: var(--shiki-dark-bg) !important;
  font-style: var(--shiki-dark-font-style) !important;
  font-weight: var(--shiki-dark-font-weight) !important;
  text-decoration: var(--shiki-dark-text-decoration) !important;
}
</style>
```
