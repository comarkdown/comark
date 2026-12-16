---
title: JSON Render
description: Render JSON Render specs from json-render code blocks with json-render's own renderer.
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

The `@comark/plugin-json-render` plugin turns each `json-render` code block into one `json-render` node that holds a [JSON Render](https://json-render.dev/) spec. You render that node with a `JsonRender` component you own, which hands the spec to json-render's `<Renderer>`, so specs keep json-render's state, bindings, actions, visibility, and validation.

The plugin has no dependency on json-render, so install json-render for your framework next to it:

```bash [terminal]
npm install @comark/plugin-json-render @json-render/core @json-render/vue zod
```

Use `@json-render/react` or `@json-render/svelte` for those frameworks. Then define a [catalog](https://json-render.dev/docs/catalog) and a registry, and register `JsonRender` in the `components` prop.

## Usage

`JsonRender` receives the spec as its `spec` prop, already parsed into an object. It renders json-render's provider and `<Renderer>` with your registry. The examples assume a `catalog` that declares `Card` and `Button` components and a `submit` action.

::code-group

```vue [JsonRender.vue]
<script setup lang="ts">
import { h } from 'vue'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer, defineRegistry } from '@json-render/vue'
import { catalog } from './catalog'

defineProps<{ spec?: Spec & { state?: Record<string, unknown> } }>()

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
    <Renderer :spec="spec ?? null" :registry="registry" />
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

export function JsonRender({ spec }: { spec?: Spec & { state?: Record<string, unknown> } }) {
  return (
    <JSONUIProvider registry={registry} handlers={handlers} initialState={spec?.state}>
      <Renderer spec={spec ?? null} registry={registry} />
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

  let { spec }: { spec?: Spec & { state?: Record<string, unknown> } } = $props()

  const submit = async (params: Record<string, unknown>) => console.log('submit', params)

  const { registry } = defineRegistry(catalog, { components: { Card, Button }, actions: { submit } })

  // JsonUIProvider takes a handler map; `defineRegistry`'s `handlers` is a factory in @json-render/svelte.
  const handlers = { submit }
</script>

<JsonUIProvider {handlers} initialState={spec?.state}>
  <Renderer spec={spec ?? null} {registry} />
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

json-render has no renderer for `@comark/html`, `@comark/ansi`, or `@comark/angular`. If you only render to those, omit `jsonRender()` from `plugins` and `json-render` blocks stay plain code blocks.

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

```json-render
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

```json-render
{ "type": "Button", "props": { "label": "Submit" } }
```

### State

Where you put json-render's provider decides how far state reaches:

- **Per block**: with the provider inside `JsonRender`, as in the examples above, each block keeps its own state, starting from the spec's [`state`](https://json-render.dev/docs/data-binding) field through `initialState`.
- **Shared**: render only `<Renderer>` in `JsonRender` and wrap `<Markdown>` in the provider instead. Every block in the document then reads and writes the same state, so a form in one block can drive a summary in another.

### Streaming

While a block is still streaming, it renders as a code block until its body is valid JSON. A body usually becomes valid with its last `}`, so most blocks switch when they finish.

---

## API

### `jsonRender()`

Returns a `ComarkPlugin` that replaces `json-render` code blocks with `json-render` nodes. Takes no options.

**Returns:** `ComarkPlugin`

Each node looks like this:

```ts
['json-render', { ':spec': '{"root":"card","elements":{...}}' }]
```

The `:` prefix makes renderers parse the JSON string, so the component registered as `JsonRender` receives `spec` as an object.

### `stringifyJsonRender`

A `renderMarkdown()` handler that writes a `json-render` node back as a `json-render` fence with formatted JSON. Register it under the `json-render` key of `components`:

```ts
import { renderMarkdown } from 'comark/render'
import { stringifyJsonRender } from '@comark/plugin-json-render'

const markdown = await renderMarkdown(doc, { components: { 'json-render': stringifyJsonRender } })
```

Without it, `renderMarkdown()` writes the node as a `::json-render{:spec='...'}` component, which the plugin does not read back.

A block keeps its code block when its body is not valid JSON, or is neither a spec with a `root` nor a single element with a `type`. The plugin does not validate the spec further: json-render owns its structure, and only types in your json-render registry mount, while unknown types go to `<Renderer>`'s `fallback`.

### Validation and safety

As of json-render 0.24, its client `<Renderer>` follows `children` and `slots` without a cycle check or a size limit, and `validateSpec()` from `@json-render/core` does not report either. A cyclic spec never finishes rendering, and a small spec that reuses elements can mount a very large tree. When specs come from users or a model, check them in `JsonRender` before rendering and render a fallback for one you reject.

The default `security()` plugin still checks the `:spec` value like any other prop. It removes `javascript:` and other unsafe URLs from keys such as `href` and `src`, event handler keys such as `onClick`, and HTML sink keys such as `innerHTML`, at any depth. It also drops any object with a Vue component option key (`template`, `render`, `setup`, `extends`, `mixins`), so avoid those names as element keys or prop names. Registry components still own what they do with a prop, so validate values your component trusts, such as a `Link` destination.
