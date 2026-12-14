# JSON Render in Vue and Vite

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

## Run locally

From the monorepo root:

```bash
pnpm dev:json-render
```

## Learn more

- [JSON Render plugin documentation](https://comark.dev/plugins/built-in/json-render)
- [JSON Render specification](https://json-render.dev/)
- [Comark documentation](https://comark.dev)
