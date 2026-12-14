---
title: JSON Render
description: Render JSON Render specs from json-render and yaml-render code blocks with json-render's own renderer.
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
---

The `comark/plugins/json-render` plugin turns each `json-render` and `yaml-render` code block into one `json-render` node that holds a [JSON Render](https://json-render.dev/) spec. You render that node with a `JsonRender` component you own, which hands the spec to json-render's `<Renderer>`, so specs keep json-render's state, bindings, actions, visibility, and validation.

The plugin has no dependency on json-render. Install json-render for your framework, define a [catalog](https://json-render.dev/docs/catalog) and a registry, and register `JsonRender` in the `components` prop.

## Usage

`JsonRender` receives the spec as its `spec` prop, already parsed into an object. It renders json-render's provider and `<Renderer>` with your registry. The examples assume a `catalog` that declares `Card` and `Button` components.

::code-group

```vue [JsonRender.vue]
<script setup lang="ts">
import { h } from 'vue'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer, defineRegistry } from '@json-render/vue'
import { catalog } from './catalog'

defineProps<{ spec?: Spec }>()

const { registry } = defineRegistry(catalog, {
  components: {
    Card: ({ props, children }) => h('section', { class: 'card' }, [h('h3', props.title), children]),
    Button: ({ props, emit }) => h('button', { onClick: () => emit('press') }, props.label),
  },
})

const handlers = { submit: (params: Record<string, unknown>) => console.log('submit', params) }
</script>

<template>
  <JSONUIProvider :registry="registry" :handlers="handlers">
    <Renderer :spec="spec ?? null" :registry="registry" />
  </JSONUIProvider>
</template>
```

```tsx [JsonRender.tsx]
'use client'
import type { Spec } from '@json-render/core'
import { JSONUIProvider, Renderer, defineRegistry } from '@json-render/react'
import { catalog } from './catalog'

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
})

const handlers = { submit: async (params: Record<string, unknown>) => console.log('submit', params) }

export function JsonRender({ spec }: { spec?: Spec }) {
  return (
    <JSONUIProvider handlers={handlers}>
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

  let { spec }: { spec?: Spec } = $props()

  const { registry, handlers } = defineRegistry(catalog, {
    components: { Card, Button },
    actions: { submit: async (params) => console.log('submit', params) },
  })
</script>

<JsonUIProvider {handlers}>
  <Renderer spec={spec ?? null} {registry} />
</JsonUIProvider>
```

::

Then register the plugin and the component:

::code-group

```vue [Vue]
<script setup lang="ts">
import { Markdown } from '@comark/vue'
import jsonRender from '@comark/vue/plugins/json-render'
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
import jsonRender from '@comark/react/plugins/json-render'
import { JsonRender } from './JsonRender'

<Markdown plugins={[jsonRender()]} components={{ JsonRender }}>{content}</Markdown>
```

```svelte [Svelte]
<script lang="ts">
  import { Markdown } from '@comark/svelte'
  import jsonRender from '@comark/svelte/plugins/json-render'
  import JsonRender from './JsonRender.svelte'
</script>

<Markdown {content} plugins={[jsonRender()]} components={{ JsonRender }} />
```

::

In React, `<Markdown>` is an async server component and `<Renderer>` uses hooks, so `JsonRender.tsx` is a `'use client'` island. Svelte registry components such as `Card` are their own `.svelte` files that receive json-render's `BaseComponentProps`.

::note
`@comark/html` and `@comark/ansi` have no json-render renderer yet.
::

---

## Features

### Full spec

A full spec names its elements in a flat `elements` map and starts at `root`. JSON and YAML produce the same node:

::code-group

~~~json [json-render]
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
~~~

~~~yaml [yaml-render]
```yaml-render
root: card
elements:
  card:
    type: Card
    props:
      title: Welcome
    children: [button]
  button:
    type: Button
    props:
      label: Submit
    on:
      press:
        action: submit
    children: []
```
~~~

::

The plugin converts YAML to JSON at parse time, so `JsonRender` always receives the same object.

### Single element

When one element is enough, omit `root` and `elements`. The plugin wraps the element in a full spec whose root key is `root`:

```json-render
{ "type": "Button", "props": { "label": "Submit" } }
```

### State

Where you put json-render's provider decides how far state reaches:

- **Per block**: with the provider inside `JsonRender`, as in the examples above, each block keeps its own state. Pass `spec.state` as the provider's `initialState` to honor a spec's [`state`](https://json-render.dev/docs/data-binding) field.
- **Shared**: render only `<Renderer>` in `JsonRender` and wrap `<Markdown>` in the provider instead. Every block in the document then reads and writes the same state, so a form in one block can drive a summary in another.

### Streaming

While a block is still streaming, its body is not valid JSON yet, so it renders as a code block until the closing fence arrives.

---

## API

### `jsonRender()`

Returns a `ComarkPlugin` that replaces `json-render` and `yaml-render` code blocks with `json-render` nodes. Takes no options.

**Returns:** `ComarkPlugin`

Each node looks like this:

```ts
['json-render', { ':spec': '{"root":"card","elements":{...}}' }]
```

The `:` prefix makes renderers parse the JSON string, so the component registered as `JsonRender` receives `spec` as an object. `renderMarkdown()` writes the node back as a `json-render` fence with formatted JSON.

Elements without `props` get an empty `props` object, which json-render's renderer requires. A block keeps its code block when its body is not valid JSON or YAML, is not a spec, or fails these limits:

- No element may be its own ancestor through `children` or `slots`.
- The tree may be at most 100 elements deep.
- The expanded tree may hold at most 10,000 elements, counting an element once per place it appears.

json-render's renderer follows `children` and `slots` without these checks, so a cyclic spec would never finish rendering, and a spec under 1KB could mount millions of components.

### Security

Only types in your json-render registry mount, and unknown types go to `<Renderer>`'s `fallback`.

The default `security()` plugin checks every key in the spec like a prop. It removes `javascript:` and other unsafe URLs from keys such as `href` and `src`, event handler keys such as `onClick`, and HTML sink keys such as `innerHTML`. json-render's own fields, such as `on`, `visible`, `repeat`, `state`, and `$state` expressions, pass through. Registry components still own what they do with a prop, so validate values your component trusts, such as a `Link` destination.

`security()` also drops any object that has a Vue component option key (`template`, `render`, `setup`, `extends`, `mixins`). The plugin keeps the code block for a spec that uses one of these names as an element key or a prop name, because removing it would break the spec.
