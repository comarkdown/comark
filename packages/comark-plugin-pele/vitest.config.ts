import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte()],
  // The Angular component uses legacy decorators, like `@comark/angular`.
  oxc: { decorator: { legacy: true } },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          include: ['test/**/*.test.{ts,tsx}'],
          exclude: ['test/**/*.svelte.test.ts'],
        },
      },
      {
        // Svelte client tests need Svelte's browser build.
        extends: true,
        resolve: { conditions: ['browser'] },
        test: {
          name: 'svelte-browser',
          include: ['test/**/*.svelte.test.ts'],
          environment: 'happy-dom',
        },
      },
    ],
  },
})
