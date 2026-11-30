# Syntax highlighting with Shiki in Vue and Vite

This example highlights fenced code blocks in Vue and Vite using `@comark/plugin-shiki`, direct theme and grammar imports, and a light/dark theme toggle.

## Features

- **Dual themes**: emits light and dark token colors via `--shiki-dark` CSS variables and toggles between them on `document.body`.
- **Direct theme and language imports**: loads individual modules from `@shikijs/themes` and `@shikijs/langs` so bundlers tree-shake unused grammars.
- **Line highlighting**: marks lines specified in fence attributes (such as `{2-3}`) with a `.highlight` class.
- **Optional `<pre>` styles**: sets inline background and foreground styles when `preStyles` is enabled.

## Usage

### 1. Install dependencies

```bash
npm install @comark/plugin-shiki @shikijs/themes @shikijs/langs
```

### 2. Import themes and languages

Import themes and languages directly from `@shikijs/themes` and `@shikijs/langs`:

```ts
import shiki from '@comark/plugin-shiki'
import githubLight from '@shikijs/themes/github-light'
import githubDark from '@shikijs/themes/github-dark'
import javascript from '@shikijs/langs/javascript'
import typescript from '@shikijs/langs/typescript'
import python from '@shikijs/langs/python'
```

### 3. Configure the plugin

Pass the imported themes and languages to `shiki()`:

```vue
<template>
  <Suspense>
    <Markdown
      :plugins="[
        shiki({
          themes: {
            light: githubLight,
            dark: githubDark,
          },
          languages: [javascript, typescript, python],
        }),
      ]"
    >
      {{ content }}
    </Markdown>
  </Suspense>
</template>
```

### 4. Add fenced code blocks in Markdown

````markdown
```javascript
console.log('Hello, World!')
```

```typescript
const greeting: string = 'Hello, TypeScript!'
```

```python
print('Hello, Python!')
```
````

## Why import themes and languages directly

- **Smaller client bundle**: Vite bundles only the grammars and themes your app imports.
- **Build-time validation**: missing theme or language module names fail during compilation instead of at runtime.
- **TypeScript autocomplete**: imported modules carry Shiki's `ThemeRegistration` and `LanguageRegistration` types.

## Configuration options

```ts
import type { ShikiOptions } from '@comark/plugin-shiki'
import githubLight from '@shikijs/themes/github-light'
import githubDark from '@shikijs/themes/github-dark'
import python from '@shikijs/langs/python'
import rust from '@shikijs/langs/rust'

const options: ShikiOptions = {
  themes: { light: githubLight, dark: githubDark },
  languages: [python, rust],
  // Add inline background and foreground styles to <pre> elements
  preStyles: false,
}
```

## Run locally

From the monorepo root:

```bash
pnpm dev:highlight
```

## Learn more

- [Shiki plugin documentation](https://comark.dev/plugins/official/shiki)
- [Shiki themes](https://shiki.style/themes)
- [Shiki languages](https://shiki.style/languages)
- [Comark documentation](https://comark.dev)
