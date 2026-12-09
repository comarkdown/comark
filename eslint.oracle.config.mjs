// Lints oracle files and production probes with @tanstack/oracles rules.
// The repository's own lint is oxlint; this config only adds the oracle rules.
import oracles from '@tanstack/eslint-plugin-oracles'
import tsParser from '@typescript-eslint/parser'

export default [
  {
    ignores: ['**/node_modules/**', '**/dist/**', 'docs/**', 'examples/**', 'playground/**'],
  },
  {
    files: ['**/*.ts', '**/*.mts', '**/*.tsx'],
    languageOptions: { parser: tsParser },
  },
  oracles.configs.recommended,
  oracles.configs.production,
]
