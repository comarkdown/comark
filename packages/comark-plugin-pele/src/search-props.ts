// Copied from `comark/plugins/mermaid` (Comark 0.9.0), which Comark 0.10 removed.

const bracketPairs: Record<string, string> = { '[': ']', '{': '}', '(': ')' }
const quotePairs: Record<string, string> = { "'": "'", '"': '"', '`': '`' }

/**
 * Parse fence props such as `{.wide #flow title="My flow"}` that start at `index`.
 * Returns the `[key, value]` pairs and the index just after the closing `}`,
 * or `undefined` when the content starts with `{{`.
 */
export function searchProps(content: string, index = 0): { props: [string, string][]; index: number } | undefined {
  if (content[index] !== '{') throw new Error(`Invalid props, expected \`{\` but got '${content[index]}'`)
  const props: [string, string][] = []
  if (content[index + 1] === '{') return undefined
  index += 1
  while (index < content.length) {
    if (content[index] === '\\') {
      index += 2
    } else if (content[index] === '}') {
      index += 1
      break
    } else if (content[index] === ' ') {
      index += 1
    } else if (content[index] === '.') {
      index += 1
      props.push(['class', searchUntil(' #.}', true)])
    } else if (content[index] === '#') {
      index += 1
      props.push(['id', searchUntil(' #.}')])
    } else {
      const start = index
      while (index < content.length) {
        index += 1
        if (' }='.includes(content[index]!)) break
      }
      const char = content[index]
      if (start !== index) {
        const key = content.slice(start, index).trim()
        if (char === '=') {
          index += 1
          props.push([key, searchValue()])
        } else {
          props.push([key, 'true'])
        }
      }
    }
  }

  function searchUntil(str: string, bracketAware = false): string {
    const start = index
    while (index < content.length) {
      index += 1
      if (content[index] === '\\') index += 2
      if (bracketAware && content[index]! in bracketPairs) {
        const open = index
        if (searchBracket(bracketPairs[content[index]!]!)) continue
        index = open
      }
      if (str.includes(content[index]!)) break
    }
    return content.slice(start, index)
  }

  function searchValue(): string {
    const start = index
    if (content[index]! in bracketPairs) {
      searchBracket(bracketPairs[content[index]!]!)
      index += 1
      return content.slice(start, index)
    }
    if (content[index]! in quotePairs) {
      searchUntil(quotePairs[content[index]!]!)
      index += 1
      return content.slice(start, index)
    }
    return searchUntil(' }')
  }

  function searchBracket(end: string): boolean {
    while (index < content.length) {
      index++
      if (content[index]! in quotePairs) {
        searchUntil(quotePairs[content[index]!]!)
      } else if (content[index]! in bracketPairs) {
        if (!searchBracket(bracketPairs[content[index]!]!)) return false
      } else if (content[index] === end) {
        return true
      }
    }
    return false
  }

  for (const prop of props) {
    if (/^(['"`]).*\1$/.test(prop[1])) prop[1] = prop[1].slice(1, -1)
  }
  return { props, index }
}
