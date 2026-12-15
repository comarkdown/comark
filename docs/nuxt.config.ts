import { fileURLToPath } from 'node:url'

export default defineNuxtConfig({
  compatibilityDate: '2026-08-10',

  // Develop against a local checkout of the layer:
  // COMARK_DOCS_LAYER=../../comark-docs pnpm dev
  extends: [process.env.COMARK_DOCS_LAYER || 'comark-docs'],

  // The pinned comark-docs layer still imports the Mermaid and Rangi plugins from
  // the removed `comark/plugins/*` and `@comark/vue/plugins/mermaid` entries.
  // Point them at the plugin packages until the layer imports them directly.
  alias: {
    'comark/plugins/mermaid': fileURLToPath(
      new URL('../packages/comark-plugin-beautiful-mermaid/src/index.ts', import.meta.url)
    ),
    'comark/plugins/rangi': fileURLToPath(new URL('../packages/comark-plugin-rangi/src/index.ts', import.meta.url)),
    '@comark/vue/plugins/mermaid': fileURLToPath(
      new URL('../packages/comark-plugin-beautiful-mermaid/src/vue.ts', import.meta.url)
    ),
  },

  modules: ['@vercel/analytics', '@vercel/speed-insights'],

  // The Markdown content renders app/components/prose/ by name, for example `::ecosystem-cta`.
  components: [{ path: '~/components/prose', global: true, pathPrefix: false }, '~/components'],

  site: {
    url: 'https://comark.dev',
    name: 'Comark',
  },

  llms: {
    domain: 'https://comark.dev',
    title: 'Comark',
    description:
      'Comark is an open-source Markdown parser and renderer with components, attributes and plugins. It streams AI output to React, Vue, Svelte, Angular, HTML and the terminal.',
    full: {
      title: 'Comark Documentation',
      description:
        'Complete Comark documentation as plain markdown: getting started, syntax, rendering, plugins, API reference, comparisons, and examples.',
    },
  },

  sitemap: {
    // The layer's sitemap source lists the navigation pages only: add the Vue pages of this app and
    // the section indexes whose `index.md` has `navigation: false`.
    urls: ['/plugins', '/use-cases', '/compare', '/play', '/stream'],
  },

  app: {
    head: {
      link: [
        { rel: 'icon', href: '/favicon.ico', type: 'image/x-icon' },
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
    },
  },

  colorMode: {
    preference: 'dark',
  },

  nitro: {
    externals: {
      inline: ['comark'],
    },
  },

  routeRules: {
    '/play/booking': { redirect: '/play?example=booking' },
    '/play/recipe': { redirect: '/play?example=recipe' },
    '/play/nuxt-ui': { redirect: '/play?example=nuxt-ui' },
    '/play/all-features': { redirect: '/play?example=basic' },
    '/plugins/built-in/highlight': { redirect: '/plugins/official/shiki' },
    '/plugins/built-in/syntax-highlight': { redirect: '/plugins/official/shiki' },
    // Syntax highlighters are official plugins in their own packages
    '/plugins/built-in/shiki': { redirect: '/plugins/official/shiki' },
    '/plugins/built-in/rangi': { redirect: '/plugins/official/rangi' },
    '/plugins/built-in/pierre-highlights': { redirect: '/plugins/official/pierre-highlights' },
    '/plugins/built-in/headings': { redirect: '/plugins/built-in/title-description' },
    // The math plugin is an official plugin in its own package
    '/plugins/built-in/math': { redirect: '/plugins/official/katex' },
    '/plugins/built-in/mermaid': { redirect: '/plugins/official/beautiful-mermaid' },
    '/plugins/built-in/json-render': { redirect: '/plugins/official/json-render' },
    // The official plugin pages are named after their packages
    '/plugins/official/math': { redirect: '/plugins/official/katex' },
    '/plugins/official/mermaid': { redirect: '/plugins/official/beautiful-mermaid' },
    '/syntax/comark-ast': { redirect: '/getting-started/document-model' },
    // @comark/nuxt is deprecated: the Nuxt module ships in @comark/vue
    '/rendering/nuxt': { redirect: '/rendering/vue#nuxt' },
    // The API Reference section moved from /api (which collided with the server endpoints) to /reference
    '/api/render': { redirect: '/reference/render' },
    '/api/parse': { redirect: '/reference/parse' },
    '/api/auto-close': { redirect: '/reference/auto-close' },
    '/api/reference': { redirect: '/reference/reference' },
  },

  $production: {
    routeRules: {
      /*
       * ISR for this site's content URLs (top-level dirs of `content/`),
       * revalidated on-demand by the push webhook with a 300s safety-net TTL.
       * Both the bare section index and everything under it, per section.
       * The layer declares rules for its own routes (/, /tree/**, /blob/**,
       * /raw/**, /llms*.txt, /rss.xml, search-sections, /api/code-explorer/**).
       */
      '/getting-started': { isr: 300 },
      '/getting-started/**': { isr: 300 },
      '/syntax': { isr: 300 },
      '/syntax/**': { isr: 300 },
      '/rendering': { isr: 300 },
      '/rendering/**': { isr: 300 },
      '/reference': { isr: 300 },
      '/reference/**': { isr: 300 },
      '/plugins': { isr: 300 },
      '/plugins/**': { isr: 300 },
      '/compare': { isr: 300 },
      '/compare/**': { isr: 300 },
      '/examples': { isr: 300 },
      '/examples/**': { isr: 300 },
      '/kb': { isr: 300 },
      '/kb/**': { isr: 300 },
      '/ecosystem': { isr: 300 },
      '/use-cases': { isr: 300 },
      '/use-cases/**': { isr: 300 },
      // Topic files next to llms-full.txt (server/routes/llms-*.txt.get.ts).
      '/llms-core.txt': { isr: 300 },
      '/llms-streaming.txt': { isr: 300 },
      '/llms-vue.txt': { isr: 300 },
      '/llms-react.txt': { isr: 300 },
      '/llms-svelte.txt': { isr: 300 },
      '/llms-angular.txt': { isr: 300 },
      '/llms-plugins.txt': { isr: 300 },
    },
  },
})
