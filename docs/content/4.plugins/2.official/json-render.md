---
title: JSON Render
description: Render JSON Render specs from spec code blocks with json-render's own renderer.
seo:
  title: JSON Render Plugin
navigation:
  icon: i-lucide-braces
links:
  - label: Parse API
    icon: i-lucide-file-code
    to: /reference/parse
    color: neutral
    variant: soft
  - label: Plugin example
    icon: i-lucide-code
    to: /examples/plugins/vue-vite-json-render
    color: neutral
    variant: soft
  - label: json-render
    icon: i-lucide-external-link
    to: https://json-render.dev
    color: neutral
    variant: soft
---

The `@comark/plugin-json-render` plugin turns each `spec` code block into one `json-render` node that holds a [JSON Render](https://json-render.dev/) spec. You render that node with a `JsonRender` component you own, which hands the spec to json-render's `<Renderer>`, so specs keep json-render's state, bindings, actions, visibility, and validation.

The plugin has no dependency on json-render, so install json-render for your framework next to it:

```bash [terminal]
npm install @comark/plugin-json-render @json-render/core @json-render/vue zod
```

Use `@json-render/react` or `@json-render/svelte` for those frameworks. Then define a [catalog](https://json-render.dev/docs/catalog) and a registry, and register `JsonRender` in the `components` prop.

## Usage

`JsonRender` receives the spec as its `spec` prop, already parsed into an object, and a `loading` prop that is `true` while a [streamed](#streaming) block is still open. It renders json-render's provider and `<Renderer>` with your registry, passing `loading` on. The examples assume a `catalog` that declares `Card` and `Button` components and a `submit` action.

::code-group

```vue [JsonRender.vue]
<script setup lang="ts">
import { h } from 'vue'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer, defineRegistry } from '@json-render/vue'
import { catalog } from './catalog'

defineProps<{ spec?: Spec & { state?: Record<string, unknown> }; loading?: boolean }>()

const submit = async (params: Record<string, unknown>) => console.log('submit', params)

const { registry } = defineRegistry(catalog, {
  components: {
    Card: ({ props, children }) => h('section', { class: 'card' }, [h('h3', props.title), children]),
    Button: ({ props, emit }) => h('button', { onClick: () => emit('press') }, props.label),
  },
  actions: { submit },
})

const handlers = { submit }
</script>

<template>
  <JSONUIProvider :registry="registry" :handlers="handlers" :initial-state="spec?.state">
    <Renderer :spec="spec ?? null" :registry="registry" :loading="loading" />
  </JSONUIProvider>
</template>
```

```tsx [JsonRender.tsx]
'use client'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer, defineRegistry } from '@json-render/react'
import { catalog } from './catalog'

const submit = async (params: Record<string, unknown>) => console.log('submit', params)

const { registry } = defineRegistry(catalog, {
  components: {
    Card: ({ props, children }) => (
      <section className="card">
        <h3>{props.title}</h3>
        {children}
      </section>
    ),
    Button: ({ props, emit }) => <button onClick={() => emit('press')}>{props.label}</button>,
  },
  actions: { submit },
})

const handlers = { submit }

export function JsonRender({ spec, loading }: { spec?: Spec & { state?: Record<string, unknown> }; loading?: boolean }) {
  return (
    <JSONUIProvider registry={registry} handlers={handlers} initialState={spec?.state}>
      <Renderer spec={spec ?? null} registry={registry} loading={loading} />
    </JSONUIProvider>
  )
}
```

```svelte [JsonRender.svelte]
<script lang="ts">
  import type { Spec } from '@json-render/core'
  import { JsonUIProvider, Renderer, defineRegistry } from '@json-render/svelte'
  import { catalog } from './catalog'
  import Card from './Card.svelte'
  import Button from './Button.svelte'

  let { spec, loading = false }: { spec?: Spec & { state?: Record<string, unknown> }; loading?: boolean } = $props()

  const submit = async (params: Record<string, unknown>) => console.log('submit', params)

  const { registry } = defineRegistry(catalog, { components: { Card, Button }, actions: { submit } })

  // JsonUIProvider takes a handler map; `defineRegistry`'s `handlers` is a factory in @json-render/svelte.
  const handlers = { submit }
</script>

<JsonUIProvider {handlers} initialState={spec?.state}>
  <Renderer spec={spec ?? null} {registry} {loading} />
</JsonUIProvider>
```

::

Then register the plugin and the component:

::code-group

```vue [Vue]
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

```tsx [React]
import { Markdown } from '@comark/react'
import jsonRender from '@comark/plugin-json-render'
import { JsonRender } from './JsonRender'

<Markdown plugins={[jsonRender()]} components={{ JsonRender }}>{content}</Markdown>
```

```svelte [Svelte]
<script lang="ts">
  import { Markdown } from '@comark/svelte'
  import jsonRender from '@comark/plugin-json-render'
  import JsonRender from './JsonRender.svelte'
</script>

<Markdown {content} plugins={[jsonRender()]} components={{ JsonRender }} />
```

::

In React, `<Markdown>` is an async server component and `<Renderer>` uses hooks, so `JsonRender.tsx` is a `'use client'` island. Svelte registry components such as `Card` are their own `.svelte` files that receive json-render's `BaseComponentProps`.

### HTML, ANSI, and Angular

json-render has no renderer for `@comark/html`, `@comark/ansi`, or `@comark/angular`. If you only render to those, omit `jsonRender()` from `plugins` and `spec` blocks stay plain code blocks.

When one parsed `MarkdownDocument` feeds both a web renderer and `@comark/html` or `@comark/ansi`, register a `JsonRender` handler in `components` (the `json-render` key works too). The handler receives the raw node, so it reads the spec from `attrs[':spec']`:

::code-group

```ts [HTML]
import type { NodeHandler } from 'comark/render'
import { escapeHtml } from 'comark/utils'
import { renderHtmlFromDocument } from '@comark/html'

const JsonRender: NodeHandler = ([, attrs]) => {
  const source = String(attrs[':spec'] ?? '')
  let body = source
  try {
    body = JSON.stringify(JSON.parse(source), null, 2)
  } catch {}
  return `<pre><code class="language-json-render">${escapeHtml(body)}</code></pre>`
}

const html = await renderHtmlFromDocument(doc, { components: { JsonRender } })
```

```ts [ANSI]
import type { NodeHandler } from 'comark/render'
import { renderAnsiFromDocument } from '@comark/ansi'

const JsonRender: NodeHandler = ([, attrs], state) => {
  const source = String(attrs[':spec'] ?? '')
  let body = source
  try {
    body = JSON.stringify(JSON.parse(source), null, 2)
  } catch {}
  // Render through the ANSI `pre` handler to print a styled code block.
  return state.render(['pre', { language: 'json-render' }, ['code', {}, body]])
}

const output = await renderAnsiFromDocument(doc, { components: { JsonRender } })
```

::

Without a handler, `@comark/html` writes the node as a raw `<json-render>` element and `@comark/ansi` prints it as a `::json-render{:spec='...'}` component. To render the spec to HTML instead of a code block, call your framework's server renderer from the handler, for example `renderSpec()` from `@json-render/vue/server` with Vue's `renderToString`.

For `@comark/angular`, omit `jsonRender()` to keep code blocks, or register your own Angular component as `JsonRender` in `components`. It receives `spec` as an object input, like the components in [Usage](#usage).

---

## Features

### Full spec

A full spec names its elements in a flat `elements` map and starts at `root`:

```spec
{
  "root": "card",
  "elements": {
    "card": {
      "type": "Card",
      "props": { "title": "Welcome" },
      "children": ["button"]
    },
    "button": {
      "type": "Button",
      "props": { "label": "Submit" },
      "on": { "press": { "action": "submit" } },
      "children": []
    }
  }
}
```

### Single element

When one element is enough, omit `root` and `elements`. The plugin wraps the element in a full spec whose root key is `root`:

```spec
{ "type": "Button", "props": { "label": "Submit" } }
```

### SpecStream

A block can also hold a SpecStream, the format json-render streams specs in: one [JSON Patch](https://datatracker.ietf.org/doc/html/rfc6902) operation per line, applied in order to `{ "root": "", "elements": {} }`. All six operations (`add`, `remove`, `replace`, `move`, `copy`, `test`) are supported, and blank lines and `//` comments are skipped:

```spec
{"op":"add","path":"/root","value":"card"}
{"op":"add","path":"/elements/card","value":{"type":"Card","props":{"title":"Welcome"},"children":["button"]}}
{"op":"add","path":"/elements/button","value":{"type":"Button","props":{"label":"Submit"},"children":[]}}
```

A path that reaches `__proto__`, `constructor`, or `prototype` is skipped, and so is an operation whose path cannot hold the value, such as a `move` to an index past the end of an array. A failed `test`, or `copy` operations that create more than 50,000 values in one block, leave the block as a code block.

### State

Where you put json-render's provider decides how far state reaches:

- **Per block**: with the provider inside `JsonRender`, as in the examples above, each block keeps its own state, starting from the spec's [`state`](https://json-render.dev/docs/data-binding) field through `initialState`.
- **Shared**: render only `<Renderer>` in `JsonRender` and wrap `<Markdown>` in the provider instead. Every block in the document then reads and writes the same state, so a form in one block can drive a summary in another.

### Streaming

When you parse with `{ streaming: true }`, as `<Markdown streaming>` does, a block renders while the model is still writing it:

- A **SpecStream** applies every complete line. The spec appears once a line sets `root`, and each element shows up as its line arrives; until then `<Renderer>` renders nothing for the missing element.
- A **JSON spec** is closed where it stops: an open string is ended, a key without a value and a cut-off literal such as `tru` are dropped, and open arrays and objects are closed. Elements that have no `type` yet are left out, and every element gets `props`.

Until the closing fence arrives, the node carries `loading`, so `JsonRender` receives `loading: true` and can pass it to `<Renderer>`. The block never shows as a code block while it streams: from the opening fence until the first spec arrives, `JsonRender` receives `loading: true` and no `spec`, so `<Renderer :spec="spec ?? null">` renders nothing, or you can show a placeholder. A half-typed closing fence does not interrupt the spec either. Once the fence closes, or in a parse without `streaming`, a body that is not a valid spec or SpecStream stays a code block.

---

## API

### `jsonRender(options?)`

Returns a `ComarkPlugin` that replaces `spec` code blocks with `json-render` nodes.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `languages` | `string[]` | `['spec']` | Fence languages to render. `spec` is the fence json-render's `catalog.prompt({ mode: 'inline' })` asks models for. |

```ts
// Read both `spec` and `json-render` blocks
jsonRender({ languages: ['spec', 'json-render'] })
```

**Returns:** `ComarkPlugin`

Each node looks like this, with `:loading` only while a streaming parse ends inside the block. A streaming block that has no spec yet has only `:loading`:

```ts
['json-render', { ':spec': '{"root":"card","elements":{...}}', ':loading': 'true' }]
```

The `:` prefix makes renderers parse the JSON strings, so the component registered as `JsonRender` receives `spec` as an object and `loading` as a boolean.

### `stringifyJsonRender`

A `renderMarkdown()` handler that writes a `json-render` node back as a `spec` fence with formatted JSON. Register it under the `json-render` key of `components`:

```ts
import { renderMarkdown } from 'comark/render'
import { stringifyJsonRender } from '@comark/plugin-json-render'

const markdown = await renderMarkdown(doc, { components: { 'json-render': stringifyJsonRender } })
```

Without it, `renderMarkdown()` writes the node as a `::json-render{:spec='...'}` component, which the plugin does not read back. A SpecStream is written back as the JSON spec it compiles to.

To write another fence language, create the handler with `createJsonRenderStringifier()`:

```ts
import { createJsonRenderStringifier } from '@comark/plugin-json-render'

const markdown = await renderMarkdown(doc, {
  components: { 'json-render': createJsonRenderStringifier('json-render') },
})
```

A block keeps its code block when its body is neither a spec with a `root`, a single element with a `type`, nor a SpecStream that sets `root`. The plugin does not validate the spec further: json-render owns its structure, and only types in your json-render registry mount, while unknown types go to `<Renderer>`'s `fallback`.

### Validation and safety

As of json-render 0.24, its client `<Renderer>` follows `children` and `slots` without a cycle check or a size limit, and `validateSpec()` from `@json-render/core` does not report either. A cyclic spec never finishes rendering, and a small spec that reuses elements can mount a very large tree. When specs come from users or a model, check them in `JsonRender` before rendering and render a fallback for one you reject.

The default `security()` plugin still checks the `:spec` value like any other prop. It removes `javascript:` and other unsafe URLs from keys such as `href` and `src`, event handler keys such as `onClick`, and HTML sink keys such as `innerHTML`, at any depth. It also drops any object with a Vue component option key (`template`, `render`, `setup`, `extends`, `mixins`), so avoid those names as element keys or prop names. Registry components still own what they do with a prop, so validate values your component trusts, such as a `Link` destination.
