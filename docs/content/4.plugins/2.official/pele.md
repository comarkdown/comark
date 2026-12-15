---
title: Pele (Diagrams)
description: Render Mermaid diagrams from fenced code blocks in Comark with Pele.
seo:
  title: Pele Diagram Plugin
navigation:
  icon: i-lucide-workflow
links:
  - label: Parse API
    icon: i-lucide-file-code
    to: /reference/parse
    color: neutral
    variant: soft
  - label: Plugins
    icon: i-lucide-plug
    to: /plugins
    color: neutral
    variant: soft
---

The `@comark/plugin-pele` package renders [Mermaid](https://mermaid.js.org/) diagrams from ` ```mermaid ` code blocks with [Pele](https://pele.run), a small, fast renderer that outputs themeable SVG. Diagrams render through the `<Pele>` component exported alongside the plugin, and `pele` ships as a dependency, so there is nothing else to install.

```bash [terminal]
npm install @comark/plugin-pele
```

## Usage

```typescript
import { parseMarkdown } from 'comark'
import pele from '@comark/plugin-pele'

const result = await parseMarkdown(content, {
  plugins: [pele()]
})
```

With framework components, pass both the plugin and the `Pele` renderer component:

::code-group

```vue [Vue]
<script setup lang="ts">
import { Markdown } from '@comark/vue'
import pele from '@comark/plugin-pele'
import { Pele } from '@comark/plugin-pele/vue'
</script>

<template>
  <Suspense>
    <Markdown
      :components="{ Pele }"
      :plugins="[pele()]"
    >{{ content }}</Markdown>
  </Suspense>
</template>
```

```tsx [React]
import { Markdown } from '@comark/react'
import pele from '@comark/plugin-pele'
import { Pele } from '@comark/plugin-pele/react'

<Markdown
  components={{ Pele }}
  plugins={[pele()]}
>
  {content}
</Markdown>
```

```svelte [Svelte]
<script lang="ts">
  import { Markdown } from '@comark/svelte'
  import pele from '@comark/plugin-pele'
  import { Pele } from '@comark/plugin-pele/svelte'
</script>

<Markdown value={content} components={{ Pele }} plugins={[pele()]} />
```

```ts [HTML]
import { createHtmlRenderer } from '@comark/html'
import pele from '@comark/plugin-pele'
import { Pele } from '@comark/plugin-pele/html'

const renderHtml = createHtmlRenderer({
  plugins: [pele()],
  components: { Pele },
})
```

::

::note
Every adapter ships in `@comark/plugin-pele`: `./vue`, `./react`, `./svelte`, `./angular`, `./html` and `./ansi`. The Angular component is built with ng-packagr, so `@comark/plugin-pele/angular` exports it as a named export. The ANSI component prints the diagram source, since terminals can't show SVG.
::

---

## Features

### Server and browser rendering

On the server and on the first render, the components output the SVG from Pele's `render()`, so diagrams show up without JavaScript. In the browser they switch to Pele's `mount()`, which fits the layout to the container width, redraws on resize, enables zoom when a diagram has to shrink, and shows errors in place.

The wrapper is `div.pele-diagram`, with `data-diagram` set to the diagram type and `data-error` set to the message when the source can't be drawn. Before the browser takes over, an invalid diagram shows its source in `pre.pele-source`.

### Code block attributes

Props on the opening fence are passed to the component:

````markdown
```mermaid {.wide #flow}
flowchart LR
  A --> B
```
````

parses to:

```ts
['pele', { class: 'wide', id: 'flow', language: 'mermaid', content: 'flowchart LR\n  A --> B\n' }]
```

### Theming

Pele styles diagrams with CSS variables, so switching to dark mode needs no re-render:

```css
.pele {
  --pele-bg: #fffcf0;
  --pele-fg: #100f0f;
  --pele-accent: #205ea6;
}

.dark .pele {
  --pele-bg: #100f0f;
  --pele-fg: #cecdc3;
}
```

See [Pele theming](https://pele.run/theming) for all variables.

---

## API

### `pele(options?)`

Returns a `ComarkPlugin` that turns diagram code blocks into `pele` nodes.

**Parameters:**

- `options?`: Optional `PeleConfig`:
  - `languages?: string[]`: Code block languages turned into `pele` nodes. Defaults to `['mermaid', 'pele']`. To use it next to `@comark/plugin-beautiful-mermaid`, give Pele its own language: `pele({ languages: ['pele'] })`

**Returns:** `ComarkPlugin`

### `createPeleComponent(options?)`

Exported from `./vue`, `./react`, `./svelte`, `./angular` and `./html`. Returns a `Pele` component with default [Pele options](https://pele.run/api#mount), such as `zoom`, `fontSize`, `icons` or `onRender`. `Pele` itself is `createPeleComponent()`. Call it once, outside templates and render functions, so the component type stays the same between renders.

```ts
import { createPeleComponent } from '@comark/plugin-pele/vue'

const Pele = createPeleComponent({ zoom: false, fontSize: 14 })
```

The HTML component only uses render options. `zoom`, `onRender` and `onError` apply in the browser.

### Markdown output

`Pele` from the package root writes `pele` nodes back as fenced code blocks:

```ts
import { renderMarkdown } from 'comark/render'
import { Pele } from '@comark/plugin-pele'

const markdown = await renderMarkdown(tree, { components: { Pele } })
```

---

## Component props

Props accepted by the `<Pele>` component:

| Prop | Type | Default | Description |
|---|---|---|---|
| `content` | `string` | required | The Mermaid diagram source |
| `class` | `string` | `''` | CSS classes for the wrapper, set from fence props |
| `options` | `MountOptions` | `undefined` | [Pele mount options](https://pele.run/api#mount), merged on top of `createPeleComponent()` defaults |
