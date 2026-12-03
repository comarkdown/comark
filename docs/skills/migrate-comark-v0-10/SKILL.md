---
name: migrate-comark-v0-10
description: >-
  Upgrade a project from Comark v0.9 to v0.10. Covers default security() sanitization, the move of math, mermaid, shiki, rangi and pierre-highlights to @comark/plugin-* packages, the caret prop replaced by effects, Angular 21 with named plugin exports, and parseFrontmatter moving to comark/plugins/frontmatter.
---

# Upgrade Comark v0.9 to v0.10

v0.10 sanitizes by default, moves optional runtimes into their own packages, and replaces the `caret` prop with `effects`. Markdown syntax does not change, so `.md` files need no edits.

Full guide: https://comark.dev/kb/migration-to-v0-10. Release notes: https://github.com/comarkdown/comark/releases/tag/v0.10.0

## Workflow

1. Bump every `comark` and `@comark/*` dependency to `^0.10.0`. The packages release in lockstep, so keep them on the same version.
2. Search the project for each pattern in [Find affected code](#find-affected-code) and apply the matching section below.
3. Install the new `@comark/plugin-*` packages you need, then remove `katex`, `beautiful-mermaid`, `shiki`, `rangi` and `@pierre/highlights` if they were only installed as Comark peers. Keep `@shikijs/themes` and `@shikijs/langs` if the app imports themes or languages from them.
4. Run the project's typecheck, tests and build. Update AST or HTML snapshots only after confirming the diff matches [Behavior changes](#behavior-changes).

## Find affected code

| Search for | Section |
|---|---|
| `plugins/math`, `plugins/mermaid`, `plugins/shiki`, `plugins/rangi`, `plugins/pierre-highlights`, `plugins/highlight` | [Official plugin packages](#official-plugin-packages) |
| `caret` on `<Markdown>`, `<MarkdownDocument>`, `<comark-markdown>` or `defineMarkdownComponent` | [Effects](#effects) |
| `@comark/angular/plugins/`, `@angular/core` version | [Angular](#angular) |
| `parseFrontmatter` imported from `comark` | [Frontmatter helpers](#frontmatter-helpers) |
| `security(`, `onclick`, `on*` attributes, `javascript:`, `innerHTML`, `as=`, `is=` in content | [Default security](#default-security) |

## Official plugin packages

| Before | After |
|---|---|
| `comark/plugins/math`, `@comark/{vue,react,svelte,angular,html,ansi}/plugins/math` | `@comark/plugin-katex` |
| `comark/plugins/mermaid`, `@comark/*/plugins/mermaid` | `@comark/plugin-beautiful-mermaid` |
| `comark/plugins/shiki` | `@comark/plugin-shiki` (`.`, `/core`, `/language-comark`) |
| `comark/plugins/rangi` | `@comark/plugin-rangi` (`.`, `/language-comark`) |
| `comark/plugins/pierre-highlights` | `@comark/plugin-pierre-highlights` |
| `comark/plugins/highlight` | Removed: use `@comark/plugin-shiki` |

The parser plugin is the package's default export. Components come from a framework entry (`/vue`, `/react`, `/svelte`, `/angular`, `/html`, `/ansi`) that exports only the component:

```diff
- import math, { Math } from '@comark/vue/plugins/math'
+ import math from '@comark/plugin-katex'
+ import { Math } from '@comark/plugin-katex/vue'

- import mermaid, { Mermaid } from '@comark/react/plugins/mermaid'
+ import mermaid from '@comark/plugin-beautiful-mermaid'
+ import { Mermaid } from '@comark/plugin-beautiful-mermaid/react'

- import shiki from 'comark/plugins/shiki'
+ import shiki from '@comark/plugin-shiki'
```

- Replace KaTeX CSS imports such as `katex/dist/katex.min.css` with `@comark/plugin-katex/katex.css`.
- `renderMarkdown()` still writes `mermaid` nodes back as fences without the Mermaid package.

## Effects

The `caret` prop is removed from every renderer, with no deprecated alias. Pass an `effects` array from `comark/effects` instead. Define it once, outside the render function or as a class field, so effects keep their state.

```diff
+ import { caret } from 'comark/effects'
+ const effects = [caret()]

- <Markdown :value="text" streaming caret />
+ <Markdown :value="text" streaming :effects="effects" />
```

- React and Svelte: `effects={effects}`. Angular: `[effects]="effects"` with `effects = [caret()]` on the class.
- A `caret` object such as `caret={{ class: 'x' }}` becomes `caret({ class: 'x' })`.
- Order matters: `pace()` first, `fade()` or `typewriter()` next, `caret()` last.

## Angular

- Require Angular 21+ (peer range `>=21 <23`). Upgrade the app with `ng update` before bumping Comark.
- Plugin entries use named exports, named after the camelCased plugin file:

```diff
- import binding, { Binding, If } from '@comark/angular/plugins/binding'
+ import { binding, Binding, If } from '@comark/angular/plugins/binding'
- import taskList from '@comark/angular/plugins/task-list'
+ import { taskList } from '@comark/angular/plugins/task-list'
```

- Math and Mermaid come from `@comark/plugin-katex/angular` and `@comark/plugin-beautiful-mermaid/angular`.
- Templates do not change. Custom components with `@Input()` or `input()` both keep working.
- For AOT builds, replace component classes returned by `defineMarkdownComponent()` or `defineMarkdownDocumentComponent()` in `imports` with the static `Markdown` / `MarkdownDocument` plus `provideMarkdown({ plugins, components })` / `provideMarkdownDocument({ components })` in providers (bootstrap, route, or ancestor component).

## Frontmatter helpers

```diff
- import { parseFrontmatter } from 'comark'
+ import { parseFrontmatter } from 'comark/plugins/frontmatter'
```

For plain YAML, use `parseYaml` and `stringifyYaml` from `comark/utils/yaml`. `renderFrontmatter` stays in `comark/render`.

## Default security

`parseMarkdown()`, `createMarkdownParser()` and every framework `<Markdown>` now run `security()` after user plugins. It removes `on<event>` handler attributes, `javascript:` and other unsafe URLs, markup props (`innerHTML`, `*-html` bindings), and bound `as` / `is` selectors. Attributes such as `online` or `one`, and frontmatter keys ending in `Html`, are kept.

- An existing `security({ ... })` in the plugin list keeps working and replaces the default. Move it to the end of the list so it also sanitizes nodes other plugins add.
- A bare `security()` with no options is now redundant. Removing it is optional.
- `blockedTags` still defaults to `[]`: keep or add `blockedTags: ['script', 'iframe', ...]` if the app relied on blocking them.
- If trusted content needs handlers or `javascript:` URLs, opt out with `registerDefaultPlugins: false` and list the needed plugins, or parse with `comark/core`. Ask the user before disabling sanitization.
- `<MarkdownDocument>` renders a pre-parsed document, so sanitization depends on how that document was parsed.

## Behavior changes

These change output without an API change. Review snapshot diffs against this list:

- Tight list items no longer wrap content in a paragraph: `- item` parses to `['li', {}, 'item']`, not `['li', {}, ['p', {}, 'item']]`. Update code that reads `li > p`.
- `as` and `is` accept only plain tag names (`[\w-]+`), and `security()` treats them as the element's tag.
- Empty ATX headings and empty image `alt` attributes are kept.
- Code block `<pre>` nodes keep token attributes set by markdown-it plugins.
