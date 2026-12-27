import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const packagesDir = fileURLToPath(new URL('../packages', import.meta.url))

interface Package {
  name: string
  dir: string
  main: string
  /** Directory `npm pack` runs in: `publishConfig.directory` when set, else the package root. */
  packDir: string
}

// Discover every publishable workspace package (has a name, not private).
const packages: Package[] = readdirSync(packagesDir)
  .map((name) => join(packagesDir, name))
  .filter((dir) => existsSync(join(dir, 'package.json')))
  .map((dir) => {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8'))
    return {
      name: pkg.name,
      dir,
      main: pkg.main ?? 'dist/index.js',
      packDir: pkg.publishConfig?.directory ? join(dir, pkg.publishConfig.directory) : dir,
      private: !!pkg.private,
    }
  })
  .filter((pkg): pkg is Package & { private: boolean } => Boolean(pkg.name) && !pkg.private)
  .sort((a, b) => a.name.localeCompare(b.name))

// `postinstall` runs `pnpm stub`, which fills `dist/` with files that just
// re-export from `src/`. Bundle sizes are only meaningful after a real build
// (`pnpm prepack`).

// `npm pack --dry-run --json` reports exactly what would be published (honouring
// the `files` field and `.npmignore`), so we measure the real shipped size.
// Packages that publish a generated manifest (`publishConfig.directory`, e.g.
// ng-packagr's `dist/`) are packed from that directory, as `pnpm publish` does.
// Memoised because spawning `npm pack` is slow (~3s) and both tests reuse it.
const packCache = new Map<string, { size: number; unpackedSize: number; entryCount: number }>()
function pack(pkg: Package) {
  let report = packCache.get(pkg.name)
  if (!report) {
    ;[report] = JSON.parse(
      execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
        cwd: pkg.packDir,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    )
    packCache.set(pkg.name, report!)
  }
  return report!
}

function roundToKilobytes(bytes: number): string {
  return (bytes / 1024).toFixed(bytes > 100 * 1024 ? 0 : 1) + 'k'
}

describe('package bundle size', { timeout: 60_000 }, () => {
  it('published size of each package', () => {
    const report: Record<string, string> = {}
    for (const pkg of packages) {
      const { unpackedSize, entryCount } = pack(pkg)
      report[pkg.name] = `${roundToKilobytes(unpackedSize)} (${entryCount} files)`
    }

    expect(report).toMatchInlineSnapshot(`
      {
        "@comark/angular": "71.7k (43 files)",
        "@comark/ansi": "38.6k (89 files)",
        "@comark/html": "13.3k (49 files)",
        "@comark/nuxt": "9.4k (49 files)",
        "@comark/plugin-beautiful-mermaid": "41.4k (20 files)",
        "@comark/plugin-json-render": "31.7k (4 files)",
        "@comark/plugin-katex": "41.9k (23 files)",
        "@comark/plugin-pierre-highlights": "15.9k (4 files)",
        "@comark/plugin-rangi": "30.2k (6 files)",
        "@comark/plugin-shiki": "67.4k (10 files)",
        "@comark/react": "40.9k (63 files)",
        "@comark/svelte": "43.7k (71 files)",
        "@comark/vue": "53.5k (67 files)",
        "comark": "464k (159 files)",
      }
    `)
  })

  // Guards against a broken `prepack` shipping an empty or stub-only package.
  it('every package ships a built dist', () => {
    for (const pkg of packages) {
      const { entryCount } = pack(pkg)
      expect(entryCount, `${pkg.name} has no published files`).toBeGreaterThan(0)
    }
  })

  it('security plugin imports shared utils through the public package subpath', () => {
    const security = readFileSync(join(packagesDir, 'comark', 'dist', 'plugins', 'security.js'), 'utf-8')
    expect(security).toMatch(/from ['"]comark\/utils['"]/)
    expect(security).not.toMatch(/from ['"]\.\.\/utils\/index\.js['"]/)
  })
})
