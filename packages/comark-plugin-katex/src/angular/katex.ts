// Bundled copy of `../katex.ts`. ng-packagr sets the entry point's root directory
// to the folder holding its entry file and rejects sources outside it, so the
// Angular entry cannot import the shared loader module. Keep the two in sync.
type Katex = typeof import('katex').default

let katex: Katex | undefined
let loading: Promise<Katex> | undefined

export function loadKatex(): Promise<Katex> {
  loading ??= import('katex').then(
    (module) => (katex = module.default),
    (error) => {
      loading = undefined
      throw error
    }
  )
  return loading
}

export function typesetMath(tex: string, displayMode: boolean): string | undefined {
  if (!katex) return undefined
  try {
    return katex.renderToString(tex, { throwOnError: true, displayMode })
  } catch {
    return ''
  }
}
