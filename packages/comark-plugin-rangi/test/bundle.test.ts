import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { build, type Rolldown } from 'vite'
import { describe, expect, it } from 'vitest'

const packageDir = fileURLToPath(new URL('..', import.meta.url))

async function bundledModules(entry: string, filter: (id: string) => boolean): Promise<string[]> {
  const entryId = join(packageDir, '.rangi-bundle-test.ts')
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    root: packageDir,
    plugins: [
      {
        name: 'test-entry',
        resolveId(id) {
          if (id === 'virtual:test-entry') return entryId
        },
        load(id) {
          if (id !== entryId) return
          return entry
        },
      },
    ],
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input: 'virtual:test-entry',
      },
    },
  })

  const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[]
  return outputs
    .flatMap((output) => output.output)
    .flatMap((chunk) => (chunk.type === 'chunk' ? Object.keys(chunk.modules) : []))
    .filter(filter)
    .map((id) => id.slice(id.lastIndexOf('/') + 1))
    .sort()
}

function isShikiModule(id: string): boolean {
  return (
    id.includes('/node_modules/shiki/') ||
    id.includes('/node_modules/@shikijs/') ||
    id.includes('/node_modules/.pnpm/shiki@') ||
    id.includes('/node_modules/.pnpm/@shikijs+')
  )
}

describe('rangi consumer bundle', { timeout: 30_000 }, () => {
  it('keeps the Comark grammar entry free of the shiki highlighter', async () => {
    const shikiModules = await bundledModules(
      `
        import comarkLanguage from './src/language-comark.ts'
        console.log(comarkLanguage)
      `,
      isShikiModule
    )

    expect(shikiModules).toEqual([])
  })
})
