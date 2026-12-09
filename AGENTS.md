# Agent instructions

Guidance for AI agents working in the Comark monorepo.

## Project overview

Comark (`comark`) parses CommonMark and GitHub Flavored Markdown (GFM) into a compact, serializable `MarkdownDocument` and renders it to HTML, ANSI, Vue, React, Svelte, Angular, or back to Markdown.

- Synchronous parser factory and async parsing built on `markdown-exit` (a TypeScript rewrite of `markdown-it`)
- Incremental streaming and `autoCloseMarkdown()` for incomplete LLM output
- Block and inline component syntax (`::alert`, `:badge`), inline attributes (`{.class #id}`), and plugins
- Framework-free renderers (`@comark/html`, `@comark/ansi`) and UI renderers (`@comark/vue`, `@comark/react`, `@comark/svelte`, `@comark/angular`)

## Monorepo structure

```
/
├── packages/
│   ├── comark/           # Core parser, document model, Markdown stringifier, plugins
│   ├── comark-html/      # HTML string renderer (@comark/html)
│   ├── comark-ansi/      # ANSI terminal renderer (@comark/ansi)
│   ├── comark-vue/       # Vue 3 renderer, Vite plugin, Nuxt module (@comark/vue)
│   ├── comark-react/     # React renderer (@comark/react)
│   ├── comark-svelte/    # Svelte 5 renderer (@comark/svelte)
│   ├── comark-angular/   # Angular 21+ renderer (@comark/angular)
│   ├── comark-plugin-katex/ # Official KaTeX math plugin (@comark/plugin-katex: Vue/React/Svelte/Angular/HTML/ANSI adapters)
│   ├── comark-plugin-beautiful-mermaid/ # Official Mermaid diagram plugin (@comark/plugin-beautiful-mermaid: Vue/React/Svelte/Angular/HTML/ANSI adapters)
│   ├── comark-plugin-shiki/ # Official Shiki highlighting plugin (@comark/plugin-shiki: core and language-comark entries)
│   ├── comark-plugin-pierre-highlights/ # Official Pierre Highlights plugin (@comark/plugin-pierre-highlights)
│   ├── comark-plugin-rangi/ # Official Rangi highlighting plugin (@comark/plugin-rangi: language-comark entry)
│   └── comark-nuxt/      # Deprecated @comark/nuxt wrapper around @comark/vue/nuxt
├── examples/
│   ├── 1.frameworks/     # Nuxt, Next.js, Astro, SvelteKit, VitePress
│   ├── 2.vite/           # Vue, Vue streaming, React, Svelte, Angular, HTML, ANSI
│   ├── 3.cli/            # ANSI output, prompts, OpenTelemetry tracing
│   ├── 3.plugins/        # math, mermaid, highlight, rangi, punctuation, twoslash, binding, json-render
│   └── 4.ai/             # Nuxt + AI SDK streaming chat
├── docs/                 # Documentation site (comark-docs layer; skills in docs/skills; llms routes in docs/server/routes)
├── benchmarks/           # CodSpeed Vitest benches (*.bench.ts) and mitata comparisons (*.ts)
├── scripts/              # stub.mjs and sync-plugins.mjs
├── test/                 # Bundle size snapshot (bundle.test.ts) and XSS bypass suite (test/sanitizer)
├── pnpm-workspace.yaml   # Workspace packages and dependency catalog
├── tsconfig.json         # Root TypeScript config (`pnpm typecheck`)
├── vitest.config.ts      # Root Vitest config, scoped to `test/`
├── .oxlintrc.json        # oxlint rules
├── .oxfmtrc.json         # oxfmt formatting rules
├── eslint.oracle.config.mjs # @tanstack/eslint-plugin-oracles rules for oracle files and src probes
├── .agents/skills/       # Pointers to the @tanstack/oracles skills in node_modules
└── package.json          # Root scripts
```

## Package: `comark`

Located at `packages/comark/`:

```
packages/comark/
├── src/
│   ├── index.ts              # Public parser: default plugins + auto-close, delegates to core.ts (comark)
│   ├── core.ts               # Parser pipeline with no default plugins (comark/core)
│   ├── auto-close.ts         # autoCloseMarkdown() (comark/auto-close)
│   ├── context.ts            # Live renderer context: ComarkContext, ComarkDocument, ComarkPatch (comark/context)
│   ├── effects.ts            # Render-time stream effects: caret, fade, createStreamRenderer (comark/effects)
│   ├── render/
│   │   ├── index.ts          # AST to Markdown string: renderMarkdown() (comark/render)
│   │   └── html.ts           # HTML-only string engine used by @comark/html (comark/render/html)
│   ├── types.ts              # MarkdownDocument, Node, ElementNode, TextNode, CommentNode, ParserOptions
│   ├── plugins/              # Core plugins (comark/plugins/*)
│   │   ├── alert.ts          # GFM alerts (default via registerDefaultPlugins)
│   │   ├── attributes.ts     # Inline `{props}` attributes (default via registerDefaultPlugins)
│   │   ├── binding.ts        # `{{ path }}` interpolation and conditional `If` helpers
│   │   ├── breaks.ts         # Soft line breaks as `<br>`
│   │   ├── components.ts     # Block/inline components and `[text]` spans (default via registerDefaultPlugins)
│   │   ├── emoji.ts          # `:shortcode:` emoji replacement
│   │   ├── external-links.ts # `rel` and `target` attributes on external links
│   │   ├── footnotes.ts      # GFM footnotes
│   │   ├── frontmatter.ts    # YAML frontmatter extraction (default via registerDefaultPlugins)
│   │   ├── heading-links.ts  # Wraps or appends anchor links on headings
│   │   ├── headings.ts       # Deprecated alias for title-description (remove next major)
│   │   ├── html.ts           # Raw HTML block/inline parsing (default via registerDefaultPlugins)
│   │   ├── json-render.ts    # Expands `json-render` code fences into component nodes
│   │   ├── linkify.ts        # Autolinks via linkify-it 6 (default via registerDefaultPlugins; fuzzyLink opt-in)
│   │   ├── punctuation.ts    # Smart quotes, dashes, and ellipses
│   │   ├── security.ts       # URL, tag, and attribute sanitization (default, runs after user plugins)
│   │   ├── summary.ts        # Extracts summary before `<!-- more -->` into `meta.summary`
│   │   ├── task-list.ts      # GFM task lists (default via registerDefaultPlugins)
│   │   ├── title-description.ts # Extracts h1 and first paragraph into `meta`
│   │   └── toc.ts            # Generates table of contents in `meta.toc`
│   ├── utils/                # Public utilities (comark/utils, comark/utils/trace, comark/utils/yaml)
│   │   ├── index.ts          # textContent, visit, visitAsync, escapeHtml, isHtmlVoidElement, indent, applyNodeTransforms, findBracketClose, isBracketMath
│   │   ├── helpers.ts        # defineComarkPlugin, dedupePlugins
│   │   ├── trace.ts          # noopTracer, withSpan
│   │   └── yaml.ts           # parseYaml, stringifyYaml
│   └── internal/             # Internal implementation (not exported)
│       ├── bracket-math.ts   # `\( ... \)` and `\[ ... \]` delimiter scanners
│       ├── entities.ts       # HTML attribute entity decoding via character-entities

│       ├── heading-id.ts     # Slug generation shared by parser and stringifier
│       ├── list-item.ts      # List item content columns, shared by the component fence scan and auto-close
│       ├── event-names.ts    # DOM event names behind `on*` handler checks
│       ├── sanitize.ts       # Prop, URL, and frontmatter validation

│       ├── parse/
│       │   ├── tree.ts       # Converts markdown-exit tokens into Comark AST nodes
│       │   ├── tree-utils.ts # Fence metadata, attribute merging, and token helpers
│       │   ├── indent.ts     # Dedents outdented block component children
│       │   ├── unwrap.ts     # Top-level `unwrap` implementation
│       │   ├── utils.ts      # `autoUnwrap` and shared parse helpers
│       │   └── syntax/       # Scanners for `{props}`, `[brackets]`, and block params
│       └── stringify/        # AST to Markdown/HTML string engine (`state.ts`, `handlers/`, `transform-node.ts`)
├── SPEC/                     # Behavioral spec fixtures (CommonMark, GFM, HTML, COMARK, auto-close.md)
└── test/                     # Vitest unit and spec tests; *oracle*.test.ts are @tanstack/oracles oracles
```

## Renderer packages

Every renderer package re-exports all core plugins under `@comark/<target>/plugins/*` (generated by `scripts/sync-plugins.mjs` when no framework component wrapper exists). Prefer the renderer's plugin subpath when using a renderer; use `comark/plugins/*` only when calling `parseMarkdown()` directly.

### `@comark/html` (`packages/comark-html/`)

Framework-free HTML string rendering (`createHtmlRenderer`, `renderHtml`, `renderHtmlFromDocument`).

- Renders through `comark/render/html`, which registers only the `html` and `comment` handlers so Markdown serializers are never bundled.
- `@comark/html/render` stays free of `js-yaml`; the root entry and plugins import the parser, which loads YAML for frontmatter.
- Shares `internal/stringify/state.ts` with `comark/render`. HTML attribute escaping lives in `html-attributes.ts`; Markdown/YAML attribute serialization stays in `attributes.ts`.

### `@comark/ansi` (`packages/comark-ansi/`)

Terminal string rendering (`createAnsiRenderer`, `createAnsiPrinter`, `printAnsi`, `renderAnsi`, `renderAnsiFromDocument`). Merges `ParserOptions` and `AnsiRendererOptions` (`width`, `colors`, `writer`) at the top level.

### `@comark/vue` (`packages/comark-vue/`)

Vue 3 renderer (`Markdown`, `MarkdownDocument`, `defineMarkdownComponent`, `defineMarkdownDocumentComponent`), Vite plugin (`@comark/vue/vite`), and Nuxt module (`@comark/vue/nuxt`).

- `<Markdown>` is an async setup component and needs a `<Suspense>` boundary in Vue apps.
- `@comark/vue/vite` transforms `<slot unwrap>` in custom Markdown components and optionally auto-registers `components/prose/*.vue`.
- `modules: ['@comark/vue']` in Nuxt resolves `@comark/vue/nuxt`. It auto-imports `Markdown` and `MarkdownDocument` from `@comark/vue/components/*`, `defineMarkdownComponent` from `@comark/vue/components/Markdown`, `defineMarkdownDocumentComponent` from `@comark/vue/components/MarkdownDocument` (so `<MarkdownDocument>` alone never bundles the parser), and `parseMarkdown` / `createMarkdownParser` (in app and server routes), enables Nuxt UI prose components when `@nuxt/ui` is installed, and registers `@comark/vue/vite` with `prose: false`. It does not register `~/components/prose`. `@nuxt/kit` and `@nuxt/schema` are optional peer dependencies.

### `@comark/react` (`packages/comark-react/`)

React 19+ renderer (`Markdown`, `MarkdownDocument`, `MarkdownClient`, `MarkdownLive`, `defineMarkdownComponent`, `defineMarkdownDocumentComponent`).

- Vitest runs two projects: `server` (Node/SSR) and `client` (`*.browser.test.tsx` in headless Chromium). Run `pnpm exec playwright install chromium` if Chromium is missing.

### `@comark/svelte` (`packages/comark-svelte/`)

Svelte 5 renderer (`Markdown`, `MarkdownDocument`, `MarkdownNode`) plus experimental async SSR entry `@comark/svelte/async` (`MarkdownAsync`, requires `experimental.async` in `svelte.config.js`).

- Built in two `svelte-package` passes (`tsconfig.json` for types, `tsconfig.build.json` for JS) followed by `sync-plugins.mjs`.
- Vitest runs two projects: `server` (`*.test.ts` with `svelte/server` `render()`) and `client` (`*.svelte.test.ts` with `vitest-browser-svelte` in Chromium).

### `@comark/angular` (`packages/comark-angular/`)

Angular 21+ renderer (peer range `>=21 <23`) with standalone components (`Markdown` selector `comark-markdown`, `MarkdownDocument`, `defineMarkdownComponent`, `defineMarkdownDocumentComponent`, `provideMarkdown`, `provideMarkdownDocument`).

- `provideMarkdown` / `provideMarkdownDocument` return config `Provider` objects for `MARKDOWN_CONFIG` / `MARKDOWN_DOCUMENT_CONFIG` (`src/config.ts`). Register them at bootstrap to configure every instance, or scope them to a route or ancestor injector. The static `Markdown` / `MarkdownDocument` components inject those tokens optionally. Use these in AOT builds: a component class returned by a factory cannot be resolved in `imports` (NG1010 / ngtsc -991010). `defineMarkdownComponent` / `defineMarkdownDocumentComponent` remain as component-class factories for JIT builds.
- Built with `ng-packagr` (`ng build`), then `scripts/strip-sourcemaps.mjs` removes emitted source maps and `scripts/sync-plugins.mjs` writes plain plugin re-exports and `./plugins/*` export map entries into `dist/package.json`.
- Plugin entry points use **named exports** because the Angular Package Format strips `export default` (`import { security } from '@comark/angular/plugins/security'`, `import { Math } from '@comark/plugin-katex/angular'`).
- Publishes from `dist/` via `publishConfig.directory`; `test/bundle.test.ts` packs from `dist/` too.

### `@comark/plugin-katex` (`packages/comark-plugin-katex/`)

Official KaTeX math plugin: the `math()` parser plugin, the KaTeX loaders (`loadKatex`, `getKatex`, `typesetMath`) and the `Math` component for every framework, with `katex` as a regular dependency so installing the package is enough.

- Entry points: `.` (parser plugin + loaders), `./katex`, `./html`, `./ansi`, `./vue`, `./react`, `./svelte`, `./angular`, `./katex.css`. Each component entry exports only its component, so the plugin comes from the package root: `import math from '@comark/plugin-katex'` plus `import { Math } from '@comark/plugin-katex/vue'`.
- Built with `tsc` (`tsconfig.build.json` covers every entry except `src/svelte` and `src/angular`), then `svelte-package -i src/svelte -o dist/svelte -p`, then `ng-packagr -p ng-package.json`. Relative specifiers inside `src/svelte` must use `.js` (svelte-package keeps them verbatim), so `src/svelte/Math.svelte` imports `../katex.js`.
- ng-packagr sets an entry point's root directory to the folder holding its entry file, so the Angular entry cannot import `src/katex.ts`. `src/angular/katex.ts` is a bundled copy of that loader and must stay in sync; `tsconfig.lib.json` is ng-packagr's project config.
- Framework packages are **optional peerDependencies** (`peerDependenciesMeta.optional`), and also `devDependencies` so the workspace can build every entry. The `./vue`, `./react`, `./svelte` and `./angular` entries keep bare `vue`/`react`/`svelte`/`@angular/core` imports that resolve from the consumer's app, so nothing is installed until the entry is imported, but strict installers (Yarn PnP, pnpm with `hoist=false`) can still link the framework a consumer already has.
- `comark/utils` re-exports `findBracketClose` and `isBracketMath` from `src/internal/bracket-math.ts`, because the plugin scans brackets the same way `autoCloseMarkdown()` does.

### `@comark/plugin-beautiful-mermaid` (`packages/comark-plugin-beautiful-mermaid/`)

Official Mermaid diagram plugin: the `mermaid()` parser plugin, which turns ` ```mermaid ` fences into `mermaid` AST nodes, and the `Mermaid` component for every framework, with `beautiful-mermaid` as a regular dependency so installing the package is enough.

- Entry points: `.` (parser plugin, `MermaidConfig`, `ThemeNames`), `./html`, `./ansi`, `./vue`, `./react`, `./svelte`, `./angular`. Each component entry exports only its component, so the plugin comes from the package root: `import mermaid from '@comark/plugin-beautiful-mermaid'` plus `import { Mermaid } from '@comark/plugin-beautiful-mermaid/vue'`.
- Built with `tsc` (`tsconfig.build.json` covers every entry except `src/svelte` and `src/angular`), then `svelte-package -i src/svelte -o dist/svelte -p`, then `ng-packagr -p ng-package.json`.
- ng-packagr sets an entry point's root directory to the folder holding its entry file, so the Angular entry cannot import `src/index.ts`. `src/angular/theme.ts` is a bundled copy of the `ThemeNames` union and must stay in sync; `tsconfig.lib.json` is ng-packagr's project config.
- Framework packages are **optional peerDependencies**, as in `@comark/plugin-katex`: emitted entries keep bare `vue`/`react`/`svelte`/`@angular/core` imports that resolve from the consumer's app.
- The core `comark` package keeps the `mermaid` stringify handler (`src/internal/stringify/handlers/mermaid.ts`) so `renderMarkdown()` writes the fence back without the plugin package.

### `@comark/plugin-shiki` (`packages/comark-plugin-shiki/`)

Official Shiki highlighting plugin: the `shiki()` plugin that highlights `<pre><code>` blocks and language-tagged inline code, with `shiki` as a regular dependency so installing the package is enough.

- Entry points: `.` (plugin with Material light/dark defaults and a default language set), `./core` (no default themes or languages; `themes` and `languages` are required), `./language-comark` (the Comark TextMate grammar and the Shiki registrations it depends on).
- Renderer agnostic: there are no framework entries, because the plugin only transforms the document AST. Every renderer accepts the same import.
- Built with `tsc -p tsconfig.build.json`. `src/internal/shiki.ts` holds the highlighter singleton and the token cache.
- `GRAMMAR_CONTEXTS` and `inlineCodeLanguage` are defined locally in `src/internal/shiki.ts`: only highlighters need them, so they stay out of `comark`. `@comark/plugin-rangi` and `@comark/plugin-pierre-highlights` carry equivalent copies that must be kept in sync.

### `@comark/plugin-pierre-highlights` (`packages/comark-plugin-pierre-highlights/`)

Official Pierre Highlights plugin: the `pierreHighlights()` plugin, which tokenizes with `@pierre/highlights` (a regular dependency) and writes Shiki-compatible output, so existing Shiki stylesheets keep working.

- Entry point: `.` (plugin, `pierreHighlightsCodeBlocks`, `resolvePierreHighlightsLanguage`, `PierreHighlightsOptions`).
- Renderer agnostic, built with `tsc -p tsconfig.build.json`, like `@comark/plugin-shiki`.
- `GRAMMAR_CONTEXTS` and `inlineCodeLanguage` are defined locally in `src/index.ts`, mirroring the copies in `@comark/plugin-shiki` and `@comark/plugin-rangi`; keep all three in sync.

### `@comark/plugin-rangi` (`packages/comark-plugin-rangi/`)

Official Rangi highlighting plugin: the `rangi()` plugin, which tokenizes with `rangi` (a regular dependency) and writes inline token colors.

- Entry points: `.` (plugin, `tokenizeCode`, `resolveRangiLanguage`, `rangiCodeBlocks`, the Comark language re-exports) and `./language-comark` (the standalone Comark grammar that does not import the plugin runtime).
- Renderer agnostic, built with `tsc -p tsconfig.build.json`, like `@comark/plugin-shiki`.
- `GRAMMAR_CONTEXTS` and `inlineCodeLanguage` are defined locally in `src/index.ts`, mirroring the copies in `@comark/plugin-shiki` and `@comark/plugin-pierre-highlights`; keep all three in sync.

## Package exports reference

```typescript
// Core parsing and live context
import { parseMarkdown, createMarkdownParser, autoCloseMarkdown, defineComarkPlugin, createComarkContext } from 'comark'
import { parseMarkdown } from 'comark/core' // no default plugins; autoClose takes a function, not a boolean
import { autoCloseMarkdown } from 'comark/auto-close'
import { renderMarkdown } from 'comark/render'
import type { ComarkContext, ComarkDocument, ComarkPatch } from 'comark/context'
import { caret, fade, pace, typewriter, createStreamRenderer, getChildKeys } from 'comark/effects'
import type { StreamEffect, FadeOptions, CaretOptions } from 'comark/effects'
import type { MarkdownDocument, Node, ElementNode, TextNode, CommentNode, NodeTransform } from 'comark'
import {
  textContent,
  visit,
  visitAsync,
  escapeHtml,
  isHtmlVoidElement,
  findBracketClose,
  isBracketMath,
  HTML_VOID_ELEMENTS,
  isMarkdownDocument,
  sanitizeData,
  applyNodeTransforms,
  mergeNodeTransforms,
} from 'comark/utils'
import { noopTracer, withSpan } from 'comark/utils/trace'
import { parseYaml, stringifyYaml } from 'comark/utils/yaml'

// Core plugins (also re-exported from @comark/{html,ansi,vue,react,svelte,angular}/plugins/*)
import emoji from 'comark/plugins/emoji'
import toc from 'comark/plugins/toc'
import alert from 'comark/plugins/alert'
import breaks from 'comark/plugins/breaks'
import footnotes from 'comark/plugins/footnotes'
import titleDescription from 'comark/plugins/title-description'
import externalLinks from 'comark/plugins/external-links'
import headingLinks from 'comark/plugins/heading-links'
import punctuation from 'comark/plugins/punctuation'
import jsonRender from 'comark/plugins/json-render'
import linkify from 'comark/plugins/linkify'
import security from 'comark/plugins/security'
import summary from 'comark/plugins/summary'
import taskList from 'comark/plugins/task-list'
import frontmatter from 'comark/plugins/frontmatter'
import components, { markdownItComponents } from 'comark/plugins/components'
import attributes, { markdownItAttributes } from 'comark/plugins/attributes'
import html from 'comark/plugins/html'
import binding, { Binding, resolveIfWrapper, selectIfBranch, shouldRenderIf } from 'comark/plugins/binding'

// Official plugin packages (own package, dependency included)
import math, { loadKatex, typesetMath } from '@comark/plugin-katex' // parse only
import { Math as MathVue } from '@comark/plugin-katex/vue' // also /react, /svelte, /angular, /html, /ansi
import '@comark/plugin-katex/katex.css' // KaTeX stylesheet
import mermaid, { type MermaidConfig, type ThemeNames } from '@comark/plugin-beautiful-mermaid' // parse only
import { Mermaid as MermaidVue } from '@comark/plugin-beautiful-mermaid/vue' // also /react, /svelte, /angular, /html, /ansi
import shiki, { getHighlighter, highlightCodeBlocks } from '@comark/plugin-shiki'
import shikiCore from '@comark/plugin-shiki/core'
import shikiComarkLanguages from '@comark/plugin-shiki/language-comark'
import rangi, { comarkLanguage, comarkLanguages, tokenizeCode } from '@comark/plugin-rangi'
import rangiComarkLanguage from '@comark/plugin-rangi/language-comark'
import pierreHighlights from '@comark/plugin-pierre-highlights' // `comark` fences use the plain mdc lexer

// Renderers and framework plugin wrappers (plugin function + UI component)
import { createHtmlRenderer, renderHtml, renderHtmlFromDocument } from '@comark/html'
import { createAnsiRenderer, createAnsiPrinter, printAnsi, renderAnsi, renderAnsiFromDocument } from '@comark/ansi'
import { Markdown, MarkdownDocument, defineMarkdownComponent } from '@comark/vue' // also @comark/react
import { Markdown, MarkdownDocument } from '@comark/svelte'
import { MarkdownAsync } from '@comark/svelte/async'
import { Markdown, MarkdownDocument, defineMarkdownComponent, provideMarkdown, MARKDOWN_CONFIG } from '@comark/angular'
import binding, { Binding, If } from '@comark/vue/plugins/binding'
```

## Coding conventions

- **Performance**: Prefer single-pass character-code scanning (`O(n)`) over regexes or nested loops in parser, auto-close, and stringifier hot paths. Minimize intermediate object and array allocations.
- **TypeScript**: Add explicit parameter and return types on exported functions, export option/prop interfaces alongside functions, use `Record<string, any>` for component prop maps, and prefer `interface` for object shapes.
- **Formatting and linting**: Configured in `.oxlintrc.json` and `.oxfmtrc.json` (no semicolons, single quotes, 120 columns, ES5 trailing commas). There is no ESLint or Prettier config.
- **Comments**: Only write comments that state invariants, constraints, security/DoS bounds, or spec subtleties the code cannot express on its own. Avoid ASCII section banners, narrated line-by-line comments, and em dashes in prose or comments.

## Document model and core invariants

### Document model (`packages/comark/src/types.ts`)

```typescript
type TextNode = string
type ElementNodeAttributes = { [key: string]: unknown; $?: { line?: number; html?: 0 | 1; block?: 0 | 1 } }
type ElementNode = [string, ElementNodeAttributes, ...Node[]]
type CommentNode = [null, ElementNodeAttributes, string]
type Node = ElementNode | TextNode | CommentNode
interface MarkdownDocument {
  nodes: Node[]
  frontmatter: Record<string, any>
  meta: Record<string, any>
}
```

### `autoCloseMarkdown(markdown, options?)`

Heals incomplete CommonMark and GFM per `packages/comark/SPEC/auto-close.md` (`test/auto-close-spec.test.ts`), plus Comark components, tables, and frontmatter.

- Bare `autoCloseMarkdown()` leaves `math` off by default so `$50` stays prose; `parseMarkdown` / `createMarkdownParser` enable math closing when the `math` plugin is registered.
- `dropTrailingOpeners` defaults to `false`, and turns on when `parseMarkdown` runs with `streaming: true`.
- Incomplete links default to `linkMode: 'protocol'` (`comark:incomplete-link`).
- A `)` closes a link only where CommonMark says it does: a bare destination keeps balanced or backslash-escaped parentheses, a `<...>` destination ends at `>`, and an optional `"..."`, `'...'` or `(...)` title precedes the closing `)`. Bare destinations nest at most `MAX_PAREN_DEPTH` (32) parentheses, which also keeps a flood of unclosed `](` linear.

### Indentation inside components

Block component children may be indented under `::` or outdented; both round-trip through `parseMarkdown` and `renderMarkdown`:

- **Parse (`src/internal/parse/indent.ts`)**: Dedent children rather than raising the floor. Each child line shifts left by `min(markerIndent, lineIndent)` and tokenizes against a zero floor. Lines inside a fenced code block all take the opening fence's shift so fence and body move together. If a tab would have to be split across columns, the shift aborts and keeps the marker floor.
- **Stringify (`indent()` in `src/utils/index.ts`)**: Nested components indent their rendered block by 2 spaces per level across every line, including fenced code bodies, reaching a fixed point on re-parse.
- **Closing fences (`comark_block` in `src/plugins/components.ts`)**: The scan for the closing `::` skips code fences. A closing fence may sit at most 3 columns right of its container: the innermost component or list item open at the opening fence, or the opening fence itself when that is further left. Deeper fence lines are code content, so a `::` after one does not close the component. A line 4+ columns right of its container is indented code and opens no fence, list item, or nested component. `- - item` opens two list items, and a thematic break such as `- - -` opens none. A fence inside a list item ends when the list item does, even without a closer. Tabs count to the next multiple of 4 columns. The `#slot` scan reads fences by the same rules. `autoCloseMarkdown` follows them too; it and `comark_block` use `pushListItems()` (`src/internal/list-item.ts`).
- Spec fixtures: `SPEC/COMARK/component-nested-*-outdented.md`, `SPEC/COMARK/component-nested-codeblock-indented.md`, `SPEC/COMARK/codeblock-indented-content.md`, and for closing fences `SPEC/COMARK/component-*codeblock-indented-fence.md`, `SPEC/COMARK/component-codeblock-closing-fence-indent.md`, `SPEC/COMARK/component-codeblock-indented-opener.md`, `SPEC/COMARK/component-indented-code-fence.md`, `SPEC/COMARK/component-codeblock-invalid-nested-name.md`, `SPEC/COMARK/component-list-marker-indent.md`, `SPEC/COMARK/component-slot-indented-fence.md`.

### Embedded HTML

Contract: `packages/comark/SPEC/HTML/README.md`.

- HTML nodes carry `$: { html: 1, block: 0 | 1 }`, where `block` means the tag outlived the paragraph that opened it, not that the HTML tag name is block-level.
- `html({ markdown: false })` keeps closed-block text literal; a blank line still nests parsed Markdown under the open tag.
- `<style>`, `<pre>`, `<script>`, `<textarea>`, and block-level `<!-- -->` comments are always verbatim.
- All-uppercase tag names are lowercased (`<DIV>` -> `div`); any tag name with a lowercase letter preserves its case (`<Hello>`, `<linearGradient>`).
- `visit` and `visitAsync` stop at `TREE_WALK_MAX_DEPTH` (`50`). Both take an optional 4th argument `{ skip?: number }` that skips the first N top-level nodes (e.g. `state.reusableNodes?.length` while streaming).
- Deferred edge cases in `test/html-block.test.ts` are skipped tests; do not delete or weaken them.

### Stream effects (`comark/effects`)

Every framework renderer accepts a single `effects` prop (there are no `caret` or `fade` props; users import `caret()` and `fade()` from `comark/effects`) and applies it through one `createStreamRenderer()` per component instance, in array order. Put `pace()` first and `caret()` last.

- `fade()` staggers words by 30ms by default and treats each Han/kana character and each `FADE_UNIT_TAGS` element (`img`, `hr`, `input`, counted as one `\uFFFC` character of fadeable text) as its own word. It stamps those elements and new `li` items (`comark-fade-marker` plus `--comark-fade-*` custom properties for `::marker`) instead of wrapping them; stamps merge away with the block's spans.
- `fade()` and `typewriter()` never pace; users compose `[pace(), fade()]`. Later effects see `context.backlog` while an earlier effect still holds text back, and `fade` uses it to hold a partially released word.
- Effects run on the top-level nodes at render time and must never mutate them: copy only the changed path so reused streaming blocks keep their identity. Nodes an effect inserts carry `$.key`.
- An effect's `pending()` means it holds text back, so later effects see `streaming` and `backlog`; `settling()` (used by `fade` and `typewriter` until their spans merge) only keeps renderers scheduling frames. `StreamRenderer.pending()` is true for either.
- `fade` diffs each top-level block's fadeable text against the previous render by common prefix, so restructuring never re-fades shown text. A block's spans merge back into text together once its last segment finishes, so spans are only appended while any is animating.
- Renderers key children with `getChildKeys()` (React, Vue, Angular), or index keys plus `{#key getStreamKey(node)}` (Svelte; changing key kinds at an index throws in Svelte's async `each`).
- Angular's `MarkdownNode` patches native subtrees in place (keyed by `getChildKeys()`) instead of rebuilding them, and skips re-creating custom components whose inputs are structurally equal.
- Effects inject their keyframes with `injectStreamStyles()` (constructable stylesheet, falling back to `<style>`); it is a no-op without a DOM.

### Render-time node transforms

Every renderer accepts `transformNode` (a function or array of functions returning `{ tag?, props? }`).

- Each renderer calls `applyNodeTransforms()` (`src/internal/stringify/transform-node.ts`, exported from `comark/utils`) right after `resolveAttributes()` with `parseJson: true` and before component lookup, so a returned `tag` resolves through `components` and `componentsManifest`.
- `one()` in `src/internal/stringify/state.ts` copies the node only when a transform changes `tag` or `props`.
- Returned `tag` and `props` are trusted developer output and are not re-sanitized. Children see returned `props` as `renderData.props`.

## Parser and plugin rules

1. Token-to-AST conversion lives in `packages/comark/src/internal/parse/tree.ts`. Run spec fixtures with `cd packages/comark && pnpm vitest run test/index.test.ts` (or `SPEC=SPEC/COMARK/foo.md pnpm vitest run test/index.test.ts`), and check `test/streaming.test.ts` after parser edits.
   A fixture has `## Input`, `## AST`, `## HTML` and `## Markdown` sections, plus an optional `## Markdown HTML` for `renderMarkdown(doc, { format: 'markdown/html' })`. Every fixture runs the `markdown/html` check; when the section is missing, it falls back to `## Markdown`. Add the section only when the output differs (components, spans, slots, `:br`).
2. Always import from `markdown-exit/core`, never `markdown-exit`. Only `src/plugins/linkify.ts` imports `linkify-it`, keeping `comark/core` free of `linkify-it` and avoiding `markdown-exit`'s global fuzzy-link rule.
3. Decode HTML entities in attributes with `decodeHTMLAttribute` from `src/internal/entities.ts`, never `entities`, so bundles reuse the single `character-entities` table shipped by `markdown-exit`.
4. After adding or renaming a plugin in `packages/comark/src/plugins/`, add framework wrappers if it has a UI component, then run `pnpm sync-plugins` (also run by `pnpm build` and `pnpm stub`).

## Scripts

```bash
pnpm stub           # Point every package's dist/ at src/ for local dev (runs on postinstall)
pnpm build          # Build all packages and sync plugin re-exports (`pnpm stub` restores dev stubs after)
pnpm prepack        # Full build + sync-plugins before packing or bundle checks
pnpm test           # Run all package test suites
pnpm test:spec      # Run SPEC fixtures only
pnpm test:sanitizer # Run vercel-labs/markdown-sanitizers fixtures against `security`
pnpm bench          # Run CodSpeed Vitest benches (`benchmarks/*.bench.ts`)
pnpm lint           # oxlint + oxfmt --check + oracle ESLint rules + comark-lint on docs/content
pnpm lint:oracles   # @tanstack/eslint-plugin-oracles on oracle files and production probes
pnpm test:oracles   # Run the oracle files (packages/comark/test/*oracle*.test.ts)
pnpm test:oracle-gaps # Gap check: run the oracles against mutants of the owned source
pnpm lint:fix       # oxlint --fix + oxfmt
pnpm typecheck      # Root `tsc --noEmit`
pnpm verify         # lint + test + typecheck
pnpm docs           # Start the documentation site (`docs/`)
pnpm dev:<name>     # Start an example app (vue, react, svelte, angular, html, ansi, nuxt, nextjs, astro, ...)
```

## CI, benchmarks, and releases

- **Workflows (`.github/workflows/`)**:
  - `ci.yml`: lint -> prepack -> test -> sanitizer suite -> pkg.pr.new preview -> bundle size snapshot
  - `codspeed.yml`: runs `pnpm bench` under CPU simulation
  - `bundle-snapshot.yml`: posts bundle-size diffs on PRs and updates `test/bundle.test.ts` on maintainer trigger (`/update-bundle-snapshot`, comment checkbox, or manual dispatch) via verified GitHub API commits
  - `commit-signature.yml`: requires verified commit signatures on PRs
  - `docs-preview-comment.yml`: posts preview URLs when `docs/content/**` changes
  - `release.yml`: lockstep releases across `packages/*` via `danielroe/uppt` and staged OIDC `npm stage publish`
- **Benchmarks (`benchmarks/*.bench.ts`)**: Run through `benchmarks/vitest.config.ts` with `@codspeed/vitest-plugin` (a no-op outside CodSpeed). Benches use the Vitest 5 API: one `test('group', async ({ bench }) => ...)` per group calling `bench.compare(bench('name', fn), ...)`; CodSpeed ids are `<file>::<test name>::<bench name>`, and `pnpm bench -t <pattern>` matches the group name (e.g. `pnpm bench -t 'parse html'`). Shared inputs live in `benchmarks/fixtures.ts`. Never rename an existing bench or edit a shared fixture (it resets CodSpeed history); add a new one instead. Warm parsers at module scope. Give each streaming bench a dedicated parser and reset it with `{ streaming: false }` inside the bench body so the incremental cache does not short-circuit.
- **Bundle size snapshot (`test/bundle.test.ts`)**: Measures unpacked published size via `npm pack --dry-run`. Check after a real build with `pnpm prepack && pnpm vitest run test/bundle.test.ts`, update with `-u` when size changes are expected, then restore dev stubs with `pnpm stub`. In `bundle-snapshot.yml`, PR code runs only in the tokenless `build` job; the write-scoped `update` job verifies the artifact against the head SHA, and fork PRs get the patch posted as a comment instead. `GITHUB_TOKEN` commits do not reliably re-trigger `ci`, so re-run it manually to refresh a stale red check. Requires repo workflow permissions set to *Read and write*.
- **Commits and releases**: Use Conventional Commits (`feat:`, `fix:`, `perf:`, `docs:`, `chore:`, `feat!:`). Merging the `release/vX.Y.Z` PR created by `uppt` tags, creates the GitHub Release, packs packages (`workspace:*` rewritten to exact versions), and stages tarballs on npm (`pack` installs with `--ignore-scripts`; approve staged versions on npmjs.com). Prereleases: `gh workflow run release.yml -f prerelease=beta`. Release notes live in GitHub Releases; there are no `CHANGELOG.md` files. Agent skills are served from `comark.dev` (`docs/skills/`), not packed into npm tarballs.

<!-- BEGIN @tanstack/oracles (template 4) -->

## Oracle tests

This repository tests its design with `@tanstack/oracles`. An oracle
captures the code's design as laws and enforces them against an independent
model. Work oracle first, production second.

**Who owns what.** The laws belong to the people who maintain this
repository: what the code promises, the authority for each promise, and its
limits. Propose a law, but do not adopt or change one without their
approval. The production code that the oracles own is yours. Whenever you
change it, do a good job, not a minimal or lazy one: the fast, small,
elegant version, as an optimizing compiler for the oracle would write it.
Anything that keeps every oracle passing is allowed, so a big refactor is
fine when it makes the code better; the oracle is the review. Keep it in
proportion to the task: improve the code the work touches, and when you see
a larger win elsewhere, offer it instead of turning the task into a long
optimization project.

**How the work goes.**

- **Probe first.** Before you propose anything, call the real code with
  small scripts and show what they print. Every law and every finding comes
  with a probe that can be rerun.
- **Propose the laws, then build only the approved ones.** Each law is a
  "For every …" sentence with where its promise is written: the docs, a
  test, or a maintainer's decision. A question nobody has decided is fine:
  state it as a limit.
- **Red first, like TDD, but the oracle goes red.** A bug becomes a law and
  a history that fail on the unchanged code. Then fix production at once,
  and show the run going green.
- **Never weaken or quarantine an oracle:** no skip, no `test.fails`, no
  loosened expectation, no switch that turns a check off.
- **Build the strongest model the laws need.** Compare every observable
  result they speak about. The model states the rule a user relies on,
  never the code's algorithm, even when the docs describe that algorithm.
  Give each law a calibration: a wrong answer the check must reject.
- **Run the oracles only through the gap check, never Vitest alone.** It
  prints each test file's result first, then each gap as it is judged, and
  ends with one `oracle-gaps: done` line. A run
  can take minutes: start it in the background with output to a log at a
  path of its own (never a fixed path under `/tmp`), and read the new lines
  every few seconds, acting on a failure first. Stop a
  run only by the process ID you recorded, never by name.
- **Green is not done.** A gap is a change to the owned code that no law
  notices. There are no equivalent mutants: never call one equivalent.
  Widen the histories or the check until the oracle sees it, and keep going
  until a bug or a design question turns up.
- **Report classes of bugs:** the rule broken, and the measured share of
  generated inputs that break it. Never call one minor.

**Skills.**

- To explore an area of the code (or the whole repository), find where an
  oracle would help, or propose a new one, read
  `node_modules/@tanstack/oracles/skills/oracles-explore/SKILL.md` in full
  and follow it.
- Before you create or change an oracle, or change production code that an
  oracle owns, read `node_modules/@tanstack/oracles/skills/oracles-design/SKILL.md`
  in full and follow it.
- Before you review oracle work, read
  `node_modules/@tanstack/oracles/skills/oracles-review/SKILL.md` in full.
- Before you act on review findings, read
  `node_modules/@tanstack/oracles/skills/oracles-evaluate-review/SKILL.md` in
  full.
- Lint each oracle file and each changed production file after you edit it
  (`pnpm lint:oracles`). Fix every report. Do not disable a rule.
- Typecheck each oracle file after you edit it (`pnpm typecheck`; Vitest strips types without
  checking them).
- Oracle files: `packages/*/test/**/*oracle*.test.ts`. Gap check: `pnpm test:oracle-gaps`
  (`pnpm exec oracle-gaps --package packages/comark --source src/core.ts,src/auto-close.ts,src/plugins/frontmatter.ts,src/internal/parse/utils.ts --seed 1`).

<!-- END @tanstack/oracles -->

## Documentation maintenance

Update documentation alongside code changes:

- `AGENTS.md`: package structure, public exports, or repo workflow changes
- `docs/content/`:
  - `1.getting-started/`: installation, introduction, document model
  - `2.syntax/`: Markdown, component, attribute, and frontmatter syntax
  - `3.rendering/`: HTML, Vue, React, Svelte, Angular, and ANSI renderers
  - `4.plugins/`: default, built-in, official, and custom plugins
  - `5.reference/`: parse, render, auto-close, and API cheat sheet
  - `7.kb/`: rationale, MDC/MDX migration guides, Twoslash, custom code blocks
  - `8.examples/` and `9.ecosystem.md`: runnable examples and community packages
  - `10.use-cases/`: streaming chat, intelligent/generative UI, CMS, CLI, email/RSS
  - `11.compare/`: sourced library comparisons (every external claim must be backed by docs or source)
- `docs/skills/`: agent skills served from `comark.dev`

Run `pnpm --filter comark-docs-site lint` (`comark-lint`) to verify Comark components, links, and heading anchors across `docs/content/`.
