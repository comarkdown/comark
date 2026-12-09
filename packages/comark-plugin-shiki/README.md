<img src="https://github.com/comarkdown/comark/blob/main/assets/banner.jpg" width="100%" alt="Comark banner" />

# @comark/plugin-shiki

[![npm version](https://img.shields.io/npm/v/@comark/plugin-shiki?color=black)](https://npmx.dev/@comark/plugin-shiki)
[![npm downloads](https://img.shields.io/npm/dm/@comark/plugin-shiki?color=black)](https://npm.chart.dev/@comark/plugin-shiki)
[![CI](https://img.shields.io/github/actions/workflow/status/comarkdown/comark/ci.yml?branch=main&color=black)](https://github.com/comarkdown/comark/actions/workflows/ci.yml)
[![Documentation](https://img.shields.io/badge/Documentation-black?logo=readme&logoColor=white)](https://comark.dev/plugins/official/shiki)
[![license](https://img.shields.io/github/license/comarkdown/comark?color=black)](https://github.com/comarkdown/comark/blob/main/LICENSE)

Shiki syntax highlighting for [Comark](https://comark.dev). Highlights code blocks and language-tagged inline code in HTML, terminal, Vue, React, Svelte and Angular.

## Features

- `shiki` ships as a dependency, so there is nothing else to install
- Dual light/dark themes through `--shiki-dark*` CSS variables
- Language-tagged inline code: `` `Ref<T>`{lang="ts-type"} ``
- Line highlighting from fence metadata: ```` ```ts {2-3,5} ````
- Shiki transformers, including Twoslash
- Reuse an existing Shiki highlighter, or reach the shared one with `getHighlighter()`
- A `@comark/plugin-shiki/core` entry with no default themes or languages
- A `@comark/plugin-shiki/language-comark` grammar for Comark documents

## Installation

```bash
npm install @comark/plugin-shiki
# or
pnpm add @comark/plugin-shiki
```

Importing themes or languages directly (`@shikijs/themes`, `@shikijs/langs`) needs those packages installed too.

## Usage

```ts
import { parseMarkdown } from 'comark'
import shiki from '@comark/plugin-shiki'

const result = await parseMarkdown(content, {
  plugins: [shiki()],
})
```

The plugin is renderer agnostic, so the same import works with every framework renderer:

```vue
<script setup lang="ts">
import { Markdown } from '@comark/vue'
import shiki from '@comark/plugin-shiki'
</script>

<template>
  <Suspense>
    <Markdown :plugins="[shiki()]">{{ content }}</Markdown>
  </Suspense>
</template>
```

### Core entry

`@comark/plugin-shiki/core` ships no default themes or languages, so a bundle only includes what it imports:

```ts
import shiki from '@comark/plugin-shiki/core'
import javascript from '@shikijs/langs/javascript'
import githubLight from '@shikijs/themes/github-light'
import githubDark from '@shikijs/themes/github-dark'

const plugin = shiki({
  languages: [javascript],
  themes: { light: githubLight, dark: githubDark },
})
```

### Existing highlighter

Pass a Shiki highlighter as `options.highlighter` to reuse it, and with `themes: { light, dark }` you can name themes it already loaded:

```ts
import shiki from '@comark/plugin-shiki'
import { createHighlighter } from 'shiki'

const highlighter = await createHighlighter({
  themes: ['github-light', 'github-dark'],
  langs: ['typescript', 'javascript'],
})

const plugin = shiki({
  highlighter,
  themes: { light: 'github-light', dark: 'github-dark' },
})
```

`highlighter` accepts a `ShikiPrimitive` or a promise of one. The plugin never loads its default themes, default languages or the Comark grammar into it.

### Comark grammar

`@comark/plugin-shiki/language-comark` exports the TextMate grammar and the Shiki registrations it depends on:

```ts
import { comarkLanguages } from '@comark/plugin-shiki/language-comark'
```

## API

- `shiki(options?)` returns the plugin. Options: `highlighter`, `themes`, `languages`, `transformers`, `preStyles`, `inlineCode`, `registerDefaultThemes`, `registerDefaultLanguages`.
- `getHighlighter(options?)` returns the shared `ShikiPrimitive`, with the entry's themes and languages loaded. It is a plain Shiki highlighter, so `shiki/core` helpers such as `codeToHtml(hl, ...)` and `codeToTokens(hl, ...)` work with it directly. `highlightCodeBlocks(document, options?)` highlights an existing document.
- `resetHighlighter()` drops the cached highlighter, for tests.

## Documentation

Full guide and API reference at [comark.dev/plugins/official/shiki](https://comark.dev/plugins/official/shiki).

## License

Made with ❤️

Published under [MIT License](https://github.com/comarkdown/comark/blob/main/LICENSE).
