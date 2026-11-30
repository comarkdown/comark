import type { ThemeNames } from './index.ts'
import { useState, useEffect } from 'react'
import { renderMermaidSVG, THEMES, type DiagramColors } from 'beautiful-mermaid'

export interface MermaidProps {
  content: string
  className?: string
  height?: string
  width?: string
  theme?: ThemeNames | DiagramColors
  themeDark?: ThemeNames | DiagramColors
}

/**
 * React component for `mermaid` nodes. Renders diagrams to inline SVG and
 * follows the `<html>` element's `dark` class.
 *
 * @example
 * ```tsx
 * import { Markdown } from '@comark/react'
 * import mermaid from '@comark/plugin-beautiful-mermaid'
 * import { Mermaid } from '@comark/plugin-beautiful-mermaid/react'
 *
 * <Markdown plugins={[mermaid()]} components={{ mermaid: Mermaid }}>{content}</Markdown>
 * ```
 */
export function Mermaid({ content, className = '', height = 'auto', width = '100%', theme, themeDark }: MermaidProps) {
  const [svgContent, setSvgContent] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [isDark, setIsDark] = useState(false)

  useEffect(() => {
    const htmlEl = document.querySelector('html')
    if (htmlEl) {
      setIsDark(htmlEl.classList.contains('dark') || false)

      const observer = new MutationObserver(() => {
        const newIsDark = htmlEl.classList.contains('dark')
        setIsDark(newIsDark)
      })

      observer.observe(htmlEl, {
        attributes: true,
        attributeFilter: ['class'],
      })

      return () => observer.disconnect()
    }
  }, [])

  useEffect(() => {
    const renderDiagram = async () => {
      try {
        setError(null)

        const themeProp = isDark ? themeDark : theme

        let resolvedTheme
        if (typeof themeProp === 'string') {
          resolvedTheme = THEMES[themeProp]
        } else if (typeof themeProp === 'object') {
          resolvedTheme = themeProp
        }

        if (!resolvedTheme) {
          resolvedTheme = THEMES[isDark ? 'tokyo-night' : 'tokyo-light']
        }

        const svg = renderMermaidSVG(content, resolvedTheme)
        setSvgContent(svg)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to render diagram')
      }
    }

    renderDiagram()
  }, [content, theme, themeDark, isDark])

  return (
    <div
      className={`mermaid ${className}`}
      style={{
        display: 'flex',
        justifyContent: 'center',
        width,
        height,
      }}
      data-error={error}
      dangerouslySetInnerHTML={{ __html: svgContent }}
    />
  )
}
