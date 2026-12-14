---
title: 'JSON Render: UI Components from JSON Specs in Vue Markdown'
description: Render UI component trees from json-render and yaml-render fenced code blocks in Vue and Vite.
navigation:
  title: 'JSON Render'
  icon: i-lucide-braces
---

::code-explorer
---
org: comarkdown
repo: comark@c78885ca7504b38afc7ced59aac1a3c6b3cc5425
path: examples/3.plugins/vue-vite-json-render
defaultValue: src/App.vue
---
::

::browser{src="https://comark-json-render.vercel.app"}
::

This example renders `json-render` and `yaml-render` fenced code blocks with json-render's own Vue renderer (`@json-render/vue`), using `@comark/vue/plugins/json-render` and Nuxt UI components.

## Features

- **json-render runtime**: state, `$bindState` two-way binding, `$template` strings, and `on` actions work inside Markdown.
- **App-owned renderer**: `src/JsonRender.vue` maps the catalog in `src/catalog.ts` to Nuxt UI components and renders each spec with `JSONUIProvider` and `Renderer`.
- **Single-element shorthand**: accepts a single `{ type, props }` object when a full tree map is unnecessary.
- **YAML syntax**: accepts the same specs written in YAML inside `yaml-render` fences.

## Usage

1. Install json-render for Vue:
   ```bash
   pnpm add @json-render/core @json-render/vue zod
   ```

2. Write a `JsonRender.vue` that renders the `spec` prop with json-render's `JSONUIProvider` and `Renderer` (see `src/JsonRender.vue`).

3. Pass the plugin and the component to `<Markdown>`:
   ```vue
   <Markdown
     :plugins="[jsonRender()]"
     :components="{ JsonRender }"
   >
     {{ content }}
   </Markdown>
   ```

4. Write `json-render` or `yaml-render` code blocks in Markdown:
   ````markdown
   ```json-render
   {
     "type": "Badge",
     "props": { "label": "Hello" }
   }
   ```
   ````

## Learn more

- [JSON Render plugin documentation](/plugins/built-in/json-render)
- [JSON Render specification](https://json-render.dev/)
