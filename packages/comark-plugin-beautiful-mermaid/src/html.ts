import type { ElementNode } from 'comark'
import type { ThemeNames } from './index.ts'
import { renderMermaidSVG, THEMES } from 'beautiful-mermaid'
import { escapeHtml } from 'comark/utils'

/**
 * HTML component render function for mermaid nodes.
 * Renders diagrams to inline SVG using `beautiful-mermaid`.
 *
 * @example
 * ```typescript
 * import mermaid from '@comark/plugin-beautiful-mermaid'
 * import { Mermaid } from '@comark/plugin-beautiful-mermaid/html'
 * import { createHtmlRenderer } from '@comark/html'
 *
 * const renderHtml = createHtmlRenderer({
 *   plugins: [mermaid()],
 *   components: { Mermaid },
 * })
 * ```
 */
export const Mermaid = ([, attrs]: ElementNode): string => {
  const content = String(attrs.content ?? '')
  const themeName = attrs.theme as ThemeNames | undefined
  const theme = (themeName && THEMES[themeName]) ?? THEMES['zinc-light']

  try {
    const svg = renderMermaidSVG(content, theme)
    return `<div class="mermaid">${svg}</div>`
  } catch {
    // Invalid diagram source is author-controlled; escape before falling back.
    return `<pre class="mermaid">${escapeHtml(content)}</pre>`
  }
}
