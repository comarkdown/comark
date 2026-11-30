<img src="https://github.com/comarkdown/comark/blob/main/assets/banner.jpg" width="100%" alt="Comark banner" />

# @comark/plugin-pierre-highlights

[![npm version](https://img.shields.io/npm/v/@comark/plugin-pierre-highlights?color=black)](https://npmx.dev/@comark/plugin-pierre-highlights)
[![npm downloads](https://img.shields.io/npm/dm/@comark/plugin-pierre-highlights?color=black)](https://npm.chart.dev/@comark/plugin-pierre-highlights)
[![CI](https://img.shields.io/github/actions/workflow/status/comarkdown/comark/ci.yml?branch=main&color=black)](https://github.com/comarkdown/comark/actions/workflows/ci.yml)
[![Documentation](https://img.shields.io/badge/Documentation-black?logo=readme&logoColor=white)](https://comark.dev/plugins/official/pierre-highlights)
[![license](https://img.shields.io/github/license/comarkdown/comark?color=black)](https://github.com/comarkdown/comark/blob/main/LICENSE)

Fast syntax highlighting for [Comark](https://comark.dev) with [`@pierre/highlights`](https://diffs.com/highlights). One WebAssembly lexer covers every bundled language, and the output matches the Shiki plugin: `<span class="line">` lines, inline colors and `--shiki-dark*` variables.

## Features

- `@pierre/highlights` ships as a dependency, so there is nothing else to install
- Synchronous tokenizing with near-zero startup cost, well suited to server rendering and streaming
- Shiki-compatible output, so existing Shiki stylesheets keep working
- Language-tagged inline code: `` `Ref<T>`{lang="ts-type"} ``
- Line highlighting from fence metadata: ```` ```ts {2-3,5} ````

> **Note:** `@pierre/highlights` is in beta. Its lexers are coarser than TextMate grammars, so some tokens get a different color than with Shiki.

## Installation

```bash
npm install @comark/plugin-pierre-highlights
# or
pnpm add @comark/plugin-pierre-highlights
```

## Usage

```ts
import { parseMarkdown } from 'comark'
import pierreHighlights from '@comark/plugin-pierre-highlights'

const result = await parseMarkdown(content, {
  plugins: [pierreHighlights()],
})
```

The plugin is renderer agnostic, so the same import works with every framework renderer:

```vue
<script setup lang="ts">
import { Markdown } from '@comark/vue'
import pierreHighlights from '@comark/plugin-pierre-highlights'
</script>

<template>
  <Suspense>
    <Markdown :plugins="[pierreHighlights()]">{{ content }}</Markdown>
  </Suspense>
</template>
```

### Themes

```ts
import githubLight from '@pierre/highlights/themes/github-light'
import githubDark from '@pierre/highlights/themes/github-dark'

pierreHighlights({ themes: { light: githubLight, dark: githubDark } })
```

`@pierre/highlights` is a dependency of the plugin, so install it directly when you import themes from `@pierre/highlights/themes`.

## API

- `pierreHighlights(options?)` returns the plugin. Options: `themes`, `preStyles`, `inlineCode`.
- `pierreHighlightsCodeBlocks(document, options?)` highlights an existing document.
- `resolvePierreHighlightsLanguage(language)` maps a fence language to a Highlights language.

## Documentation

Full guide and API reference at [comark.dev/plugins/official/pierre-highlights](https://comark.dev/plugins/official/pierre-highlights).

## License

Made with ❤️

Published under [MIT License](https://github.com/comarkdown/comark/blob/main/LICENSE).
