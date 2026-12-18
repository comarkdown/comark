<img src="https://github.com/comarkdown/comark/blob/main/assets/banner.jpg" width="100%" alt="Comark banner" />

# @comark/plugin-json-render

[![npm version](https://img.shields.io/npm/v/@comark/plugin-json-render?color=black)](https://npmx.dev/@comark/plugin-json-render)
[![npm downloads](https://img.shields.io/npm/dm/@comark/plugin-json-render?color=black)](https://npm.chart.dev/@comark/plugin-json-render)
[![CI](https://img.shields.io/github/actions/workflow/status/comarkdown/comark/ci.yml?branch=main&color=black)](https://github.com/comarkdown/comark/actions/workflows/ci.yml)
[![Documentation](https://img.shields.io/badge/Documentation-black?logo=readme&logoColor=white)](https://comark.dev/plugins/official/json-render)
[![license](https://img.shields.io/github/license/comarkdown/comark?color=black)](https://github.com/comarkdown/comark/blob/main/LICENSE)

[JSON Render](https://json-render.dev) for [Comark](https://comark.dev). Each `spec` code block becomes one node that your `JsonRender` component renders with json-render's own `<Renderer>`, so specs keep json-render's state, bindings, actions, and visibility.

## Features

- No dependency on json-render: bring `@json-render/vue`, `@json-render/react`, or `@json-render/svelte`
- One `json-render` node per block, with the spec as a parsed `spec` prop
- Reads JSON specs, the single-element shorthand, and json-render's SpecStream (one JSON Patch per line)
- Renders while a block streams, with a `loading` prop until the fence closes
- Reads `spec` fences, the fence json-render's inline prompt asks for; set `languages` to read others
- Leaves validation to json-render: the plugin only parses the JSON

## Installation

```bash
npm install @comark/plugin-json-render @json-render/core @json-render/vue zod
```

## Usage

```vue
<script setup lang="ts">
import { Markdown } from '@comark/vue'
import jsonRender from '@comark/plugin-json-render'
import JsonRender from './JsonRender.vue'
</script>

<template>
  <Suspense>
    <Markdown :plugins="[jsonRender()]" :components="{ JsonRender }">{{ content }}</Markdown>
  </Suspense>
</template>
```

`JsonRender.vue` receives the spec as its `spec` prop and renders it with json-render's `JSONUIProvider` and `Renderer`. While a streamed block is still open it also receives `loading: true`; pass it on to `<Renderer :loading="loading">`.

Read `json-render` fences too with `jsonRender({ languages: ['spec', 'json-render'] })`. See the [documentation](https://comark.dev/plugins/official/json-render) for React and Svelte.

## License

[MIT](https://github.com/comarkdown/comark/blob/main/LICENSE)
