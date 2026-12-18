import { dump, JSON_SCHEMA, loadAll, YAMLException, type DumpOptions } from 'js-yaml'

export interface ParseYamlOptions {
  /**
   * Maximum number of values that may be expanded through YAML aliases
   * (including every value nested inside an aliased subtree). Documents
   * without aliases are never counted against this limit.
   * @default 10_000
   */
  maxAliasExpansion?: number
}

const DEFAULT_MAX_ALIAS_EXPANSION = 10_000

type Container = Record<string, unknown> | unknown[]

function isContainer(value: unknown): value is Container {
  return typeof value === 'object' && value !== null
}

function setKey(target: Record<string, unknown>, key: string, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true })
  } else {
    target[key] = value
  }
}

/** Deep-clone a plain object/array tree without recursion, counting every value against the alias budget. */
function cloneExpanded(root: Container, budget: { used: number; max: number }): Container {
  const overflow = () =>
    new YAMLException(`YAML alias expansion exceeds the limit of ${budget.max} values (possible alias bomb)`)
  if (++budget.used > budget.max) throw overflow()

  const rootClone: Container = Array.isArray(root) ? [] : {}
  const stack: [Container, Container][] = [[root, rootClone]]
  while (stack.length) {
    const [src, dst] = stack.pop()!
    const isArray = Array.isArray(src)
    const keys = isArray ? undefined : Object.keys(src)
    const length = isArray ? src.length : keys!.length
    for (let i = 0; i < length; i++) {
      const key = isArray ? i : keys![i]
      const value = (src as any)[key] as unknown
      if (++budget.used > budget.max) throw overflow()
      let out = value
      if (isContainer(value)) {
        out = Array.isArray(value) ? [] : {}
        stack.push([value, out as Container])
      }
      if (Array.isArray(dst)) dst[key as number] = out
      else setKey(dst, key as string, out)
    }
  }
  return rootClone
}

/**
 * Reject circular aliases, clone aliased objects/arrays so every occurrence is independent,
 * and cap the total number of values expanded through aliases. Iterative to survive deep nesting.
 */
function hardenAliases(root: unknown, maxAliasExpansion: number): unknown {
  if (!isContainer(root)) return root

  const budget = { used: 0, max: maxAliasExpansion }
  // `ancestors` is the current DFS stack (cycle detection); `visited` holds every container
  // already walked. Its first occurrence stays in place, every later one is cloned.
  const ancestors = new Set<Container>([root])
  const visited = new Set<Container>([root])
  const stack: { node: Container; keys: string[] | undefined; index: number }[] = [
    { node: root, keys: Array.isArray(root) ? undefined : Object.keys(root), index: 0 },
  ]

  while (stack.length) {
    const frame = stack[stack.length - 1]
    const { node, keys } = frame
    const length = keys ? keys.length : (node as unknown[]).length
    if (frame.index >= length) {
      ancestors.delete(node)
      stack.pop()
      continue
    }
    const key = keys ? keys[frame.index] : frame.index
    frame.index++
    const value = (node as any)[key] as unknown
    if (!isContainer(value)) continue

    if (ancestors.has(value)) {
      throw new YAMLException('circular YAML alias detected')
    }
    if (visited.has(value)) {
      const clone = cloneExpanded(value, budget)
      if (Array.isArray(node)) node[key as number] = clone
      else setKey(node, key as string, clone)
      continue
    }
    visited.add(value)
    ancestors.add(value)
    stack.push({ node: value, keys: Array.isArray(value) ? undefined : Object.keys(value), index: 0 })
  }

  return root
}

/**
 * Parse a single YAML document, or return `undefined` when empty.
 * @throws {YAMLException} On invalid YAML, circular aliases, or alias expansion beyond `maxAliasExpansion`
 */
export function parseYaml(content: string, options: ParseYamlOptions = {}): Record<string, unknown> | undefined {
  const documents = loadAll(content, { schema: JSON_SCHEMA }) as Record<string, unknown>[]
  // Preserve `load()`'s single-document guard rather than silently taking the first.
  if (documents.length > 1) {
    throw new YAMLException('expected a single document in the stream, but found more')
  }
  return hardenAliases(documents[0], options.maxAliasExpansion ?? DEFAULT_MAX_ALIAS_EXPANSION) as
    | Record<string, unknown>
    | undefined
}

/** Stringify data as YAML without quoting colon-prefixed keys. */
export function stringifyYaml(data: Record<string, unknown>, options?: DumpOptions): string {
  const yamlOutput = dump(data, {
    indent: 2,
    lineWidth: -1,
    ...options,
  })

  // js-yaml quotes keys starting with `:` (`':test': true` -> `:test: true`);
  // stripping those quotes is faster than switching YAML libraries.
  const lines = yamlOutput.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trimStart()

    if (trimmed[0] === "'" || trimmed[0] === '"') {
      const quote = trimmed[0]
      if (trimmed[1] === ':') {
        const quoteEnd = trimmed.indexOf(quote, 1)
        if (quoteEnd > 1 && trimmed[quoteEnd + 1] === ':') {
          const indent = line.length - trimmed.length
          lines[i] = ' '.repeat(indent) + trimmed.slice(1, quoteEnd) + trimmed.slice(quoteEnd + 1)
        }
      }
    }
  }
  return lines.join('\n')
}
