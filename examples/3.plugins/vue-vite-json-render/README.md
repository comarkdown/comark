# JSON Render in Vue and Vite

This example renders `spec` fenced code blocks with json-render's own Vue renderer (`@json-render/vue`), using `@comark/plugin-json-render` and Nuxt UI components.

## Features

- **json-render runtime**: state, `$bindState` two-way binding, `$template` strings, and `on` actions work inside Markdown.
- **App-owned renderer**: `src/JsonRender.vue` maps the catalog in `src/catalog.ts` to Nuxt UI components and renders each spec with `JSONUIProvider` and `Renderer`.
- **Single-element shorthand**: accepts a single `{ type, props }` object when a full tree map is unnecessary.
- **Streaming**: a `spec` block renders while it streams, and `loading` is forwarded to `<Renderer>` until the block closes.

## Usage

1. Install the plugin and json-render for Vue:
   ```bash
   pnpm add @comark/plugin-json-render @json-render/core @json-render/vue zod
   ```

2. Write a `JsonRender.vue` that renders the `spec` prop with json-render's `JSONUIProvider` and `Renderer`, passing its `loading` prop on to `Renderer` (see `src/JsonRender.vue`).

3. Pass the plugin and the component to `<Markdown>`:
   ```vue
   <Markdown
     :plugins="[jsonRender()]"
     :components="{ JsonRender }"
   >
     {{ content }}
   </Markdown>
   ```

4. Write `spec` code blocks in Markdown:
   ````markdown
   ```spec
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
