<img src="https://github.com/comarkdown/comark/blob/main/assets/banner.jpg" width="100%" alt="Comark banner" />

# @comark/nuxt

[![npm version](https://img.shields.io/npm/v/@comark/nuxt?color=black)](https://npmx.dev/@comark/nuxt)
[![Documentation](https://img.shields.io/badge/Documentation-black?logo=readme&logoColor=white)](https://comark.dev/rendering/vue#nuxt)
[![license](https://img.shields.io/github/license/comarkdown/comark?color=black)](https://github.com/comarkdown/comark/blob/main/LICENSE)

> [!WARNING]
> `@comark/nuxt` is deprecated. The Nuxt module now ships in [`@comark/vue`](https://comark.dev/rendering/vue#nuxt).

This package only installs the `@comark/vue` Nuxt module and logs a deprecation warning.

## Migrate to `@comark/vue`

1. Replace the dependency:

   ```bash
   npm uninstall @comark/nuxt
   npm install @comark/vue
   ```

2. Replace the module in `nuxt.config.ts`. Nuxt loads `@comark/vue/nuxt` automatically:

   ```ts
   export default defineNuxtConfig({
     modules: ['@comark/vue'],
   })
   ```

3. Replace `@comark/nuxt/*` imports with `@comark/vue/*`, for example `@comark/nuxt/plugins/binding` with `@comark/vue/plugins/binding`. The math and Mermaid plugins moved to their own packages: `@comark/nuxt/plugins/math` is now `@comark/plugin-katex` and `@comark/nuxt/plugins/mermaid` is now `@comark/plugin-beautiful-mermaid`, with the components at `@comark/plugin-katex/vue` and `@comark/plugin-beautiful-mermaid/vue`.

4. The module no longer registers `~/components/prose` as a global components directory. Pass the components to `<Markdown>` with the `components` prop, or register the directory yourself:

   ```ts
   export default defineNuxtConfig({
     modules: ['@comark/vue'],
     components: [{ path: '~/components/prose', global: true, pathPrefix: false }, '~/components'],
   })
   ```

`<Markdown>`, `<MarkdownDocument>`, `defineMarkdownComponent()`, and `defineMarkdownDocumentComponent()` are still auto-imported, and Nuxt UI prose components are still turned on when `@nuxt/ui` is installed.

## License

Made with ❤️

Published under [MIT License](https://github.com/comarkdown/comark/blob/main/LICENSE).
