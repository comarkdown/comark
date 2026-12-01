type Katex = typeof import('katex').default

let katex: Katex | undefined
let loading: Promise<Katex> | undefined

/** KaTeX once it has loaded, `undefined` before the first successful {@link loadKatex}. */
export function getKatex(): Katex | undefined {
  return katex
}

/**
 * Load KaTeX on first use. A failed load clears the cached promise, so the next
 * caller retries instead of replaying the rejection.
 */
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

/**
 * Typeset a formula to HTML: `undefined` before KaTeX loads, `''` when KaTeX
 * rejects the input. Callers fall back to the TeX source for both, which keeps
 * a formula that is still streaming readable.
 */
export function typesetMath(tex: string, displayMode: boolean): string | undefined {
  if (!katex) return undefined
  try {
    return katex.renderToString(tex, { throwOnError: true, displayMode })
  } catch {
    return ''
  }
}
