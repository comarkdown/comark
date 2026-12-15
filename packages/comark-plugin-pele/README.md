<img src="https://github.com/comarkdown/comark/blob/main/assets/banner.jpg" width="100%" alt="Comark banner" />

# @comark/plugin-pele

[![npm version](https://img.shields.io/npm/v/@comark/plugin-pele?color=black)](https://npmx.dev/@comark/plugin-pele)
[![npm downloads](https://img.shields.io/npm/dm/@comark/plugin-pele?color=black)](https://npm.chart.dev/@comark/plugin-pele)
[![CI](https://img.shields.io/github/actions/workflow/status/comarkdown/comark/ci.yml?branch=main&color=black)](https://github.com/comarkdown/comark/actions/workflows/ci.yml)
[![Documentation](https://img.shields.io/badge/Documentation-black?logo=readme&logoColor=white)](https://comark.dev/plugins/official/pele)
[![license](https://img.shields.io/github/license/comarkdown/comark?color=black)](https://github.com/comarkdown/comark/blob/main/LICENSE)

Mermaid plugin for [Comark](https://comark.dev). Renders fenced ` ```mermaid ` blocks as diagrams with [Pele](https://pele.run), a small, fast renderer that outputs themeable SVG, in HTML, terminal, Vue, React, Svelte and Angular.

## Features

- `pele` ships as a dependency, so there is nothing else to install
- SVG on the server and on first render, so diagrams show up without JavaScript
- In the browser, diagrams fit the container width, redraw on resize, and zoom when they have to shrink
- Theming with CSS variables, so dark mode needs no re-render
- Fence props such as `{.wide #flow}`, and diagrams nested in blockquotes, lists and components
- `Pele` components for Vue, React, Svelte, Angular, HTML and ANSI
- Full TypeScript support

## Installation

```bash
npm install @comark/plugin-pele
# or
pnpm add @comark/plugin-pele
```

## Usage

```ts
import { parseMarkdown } from 'comark'
import pele from '@comark/plugin-pele'

const result = await parseMarkdown('```mermaid\ngraph TD; A-->B;\n```', {
  plugins: [pele()],
})
// result.nodes → [['pele', { language: 'mermaid', content: 'graph TD; A-->B;\n' }]]
```

The plugin stores the diagram source in the node. Rendering needs a `Pele` component:

```vue
<script setup lang="ts">
import { Markdown } from '@comark/vue'
import pele from '@comark/plugin-pele'
import { Pele } from '@comark/plugin-pele/vue'
</script>

<template>
  <Suspense>
    <Markdown :plugins="[pele()]" :components="{ Pele }">{{ content }}</Markdown>
  </Suspense>
</template>
```

```tsx
import { Markdown } from '@comark/react'
import pele from '@comark/plugin-pele'
import { Pele } from '@comark/plugin-pele/react'

<Markdown plugins={[pele()]} components={{ Pele }}>{content}</Markdown>
```

```svelte
<script lang="ts">
  import { Markdown } from '@comark/svelte'
  import pele from '@comark/plugin-pele'
  import { Pele } from '@comark/plugin-pele/svelte'
</script>

<Markdown value={content} plugins={[pele()]} components={{ Pele }} />
```

Each component entry exports only its component, so the plugin always comes from the package root. The Angular adapter (`@comark/plugin-pele/angular`) and the HTML and ANSI render functions (`@comark/plugin-pele/html`, `@comark/plugin-pele/ansi`) follow the same rule. The ANSI component prints the diagram source, since terminals can't show SVG.

## API

- `pele(options?)` returns the plugin. Option: `languages` sets the code block languages turned into `pele` nodes (default `['mermaid', 'pele']`).
- `Pele` and `createPeleComponent(options)` are exported from `./vue`, `./react`, `./svelte`, `./angular` and `./html`. `createPeleComponent` sets default [Pele options](https://pele.run/api#mount) such as `zoom`, `fontSize` or `onRender`.
- `Pele` from the package root writes `pele` nodes back as fenced code blocks with `renderMarkdown()`.

## Documentation

Full guide and API reference at [comark.dev/plugins/official/pele](https://comark.dev/plugins/official/pele).

## License

Made with ❤️

Published under [MIT License](https://github.com/comarkdown/comark/blob/main/LICENSE).
