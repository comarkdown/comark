export const content = `# JSON Render for Comark

[JSON Render](https://json-render.dev/) describes **UI declaratively as JSON**. The Comark plugin turns each \`spec\` code block into one node, and the app's \`JsonRender\` component renders it with json-render's own \`<Renderer>\`, so state, bindings, actions, and visibility all work.

---

## Live Demos

### State and actions

The input writes to \`/name\` with \`$bindState\`, the text reads it with \`$template\`, and the button runs the app's \`greet\` action:

\`\`\`spec
{
  "root": "card",
  "state": { "name": "Ada" },
  "elements": {
    "card": {
      "type": "Card",
      "props": { "title": "Say hello", "description": "Rendered by json-render inside Comark" },
      "children": ["stack"]
    },
    "stack": {
      "type": "Stack",
      "props": { "direction": "column" },
      "children": ["input", "greeting", "button"]
    },
    "input": {
      "type": "Input",
      "props": { "value": { "$bindState": "/name" }, "placeholder": "Your name" },
      "children": []
    },
    "greeting": {
      "type": "Text",
      "props": { "content": { "$template": "Hello, \${/name}!" } },
      "children": []
    },
    "button": {
      "type": "Button",
      "props": { "label": "Greet" },
      "on": { "press": { "action": "greet", "params": { "name": { "$state": "/name" } } } },
      "children": []
    }
  }
}
\`\`\`

### Single element

When you only need one element, skip \`root\` and \`elements\`:

\`\`\`spec
{
  "type": "Badge",
  "props": { "label": "A standalone badge" }
}
\`\`\`

---

## Setup

Install json-render for your framework next to Comark:

\`\`\`bash
pnpm add @comark/vue @comark/plugin-json-render @json-render/core @json-render/vue zod
\`\`\`

Register the plugin and your \`JsonRender\` component:

\`\`\`vue
<script setup>
import { Markdown } from '@comark/vue'
import jsonRender from '@comark/plugin-json-render'
import JsonRender from './JsonRender.vue'
</script>

<template>
  <Suspense>
    <Markdown :plugins="[jsonRender()]" :components="{ JsonRender }">{{ content }}</Markdown>
  </Suspense>
</template>
\`\`\`

\`JsonRender.vue\` receives the parsed spec as its \`spec\` prop and renders it with json-render's \`JSONUIProvider\` and \`Renderer\`, using a registry built from your catalog. While a streamed block is still open, it also receives \`loading\` and passes it on to \`<Renderer>\`.
`
