---
title: Frontmatter
description: Built-in plugin that parses a leading YAML frontmatter block into tree.frontmatter.
seo:
  title: Frontmatter Plugin
navigation:
  icon: i-lucide-file-spreadsheet
links:
  - label: Frontmatter syntax
    icon: i-lucide-file-text
    to: /syntax/frontmatter
    color: neutral
    variant: soft
  - label: Plugins
    icon: i-lucide-plug
    to: /plugins
    color: neutral
    variant: soft
---

The `comark/plugins/frontmatter` plugin extracts a leading YAML frontmatter block (`---`) into `tree.frontmatter` and removes it from the Markdown body before tokenization.

This plugin is **enabled by default** via `registerDefaultPlugins`, so you don't need to install or register it.

## Usage

```mdc
---
title: Hello World
description: A sample document
---

# Hello World
```

```typescript
import { parseMarkdown } from 'comark'

const result = await parseMarkdown(`---
title: Hello World
---

# Hello World
`)

console.log(result.frontmatter)
// → { title: 'Hello World' }

console.log(result.nodes)
// → [ ['h1', { id: 'hello-world' }, 'Hello World'] ]
```

### Explicit registration

When you disable default plugins, pass `frontmatter()` explicitly:

```typescript
import { parseMarkdown } from 'comark'
import frontmatter from 'comark/plugins/frontmatter'

const result = await parseMarkdown(content, {
  registerDefaultPlugins: false,
  plugins: [frontmatter()],
})
```

### Handle invalid frontmatter

By default, invalid YAML frontmatter (syntax errors, circular aliases, or YAML aliases that expand to more than 10,000 values) is ignored: the plugin logs a warning with `console.warn` and leaves `frontmatter` empty. Use the `onError` option to change that:

```typescript
import { parseMarkdown } from 'comark'
import frontmatter from 'comark/plugins/frontmatter'

// Reject `parseMarkdown()` instead of dropping the frontmatter
await parseMarkdown(content, { plugins: [frontmatter({ onError: 'throw' })] })

// Or handle the error yourself; frontmatter falls back to {} and no warning is logged
await parseMarkdown(content, {
  plugins: [
    frontmatter({
      onError(error, { frontmatterText }) {
        reportError(error, frontmatterText)
      },
    }),
  ],
})
```

| Option    | Type                                                                              | Default  | Description                                                                                                    |
| --------- | --------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| `onError` | `'warn' \| 'throw' \| ((error: Error, context: { frontmatterText: string }) => void)` | `'warn'` | `'warn'` logs and falls back to `{}`, `'throw'` rethrows, a function is called and then falls back to `{}`. |

Passing `frontmatter()` in `plugins` replaces the default frontmatter plugin, so the options apply even when default plugins are enabled.

### Disable frontmatter parsing

Turn off all defaults (including frontmatter) so the `---` block is treated as regular Markdown:

```typescript
const result = await parseMarkdown(content, { registerDefaultPlugins: false })
// result.frontmatter → {}
```

### Parse frontmatter directly

`parseFrontmatter()` is a named export of the plugin module. Use it to read frontmatter from a string without running the full parser:

```typescript
import { parseFrontmatter } from 'comark/plugins/frontmatter'

const { data, content, frontmatterText } = parseFrontmatter('---\ntitle: Hi\n---\n\n# Hello')
// data → { title: 'Hi' }
// content → '\n# Hello'
```

`parseFrontmatter()` throws when the YAML is invalid. The plugin catches the error, logs a warning, and strips the block without populating `frontmatter`.

::note
`parseFrontmatter` is no longer exported from `comark`. Import it from `comark/plugins/frontmatter` instead.
::

## How it works

In the `pre` hook (before markdown-exit tokenization), the plugin:

1. Detects a leading `---` ... `---` block via `parseFrontmatter`.
2. Parses the YAML body into `state.frontmatter`.
3. Strips the frontmatter from `state.markdown`.
4. Adjusts `state.parsedLines` so later nodes get accurate line numbers.

The core parser then copies `state.frontmatter` onto `tree.frontmatter`.
