import type { ComarkParsePostState, ElementNode, Node } from '../types.ts'
import { defineComarkPlugin } from '../utils/helpers.ts'
import { TREE_WALK_MAX_DEPTH, get } from '../utils/index.ts'
import { countProcessedPrefix, markProcessedTail } from '../internal/parse/utils.ts'
import {
  REJECTED_PROP,
  exceedsBoundWalk,
  isBoundResultEqual,
  isTagSelector,
  isValidTagName,
  sanitizeData,
  unsafeTags,
  urlBindingPropName,
  validateProp,
  validateProps,
} from '../internal/sanitize.ts'
import type { PropsValidationOptions, SanitizeDataOptions } from '../internal/sanitize.ts'

interface SecurityOptions extends PropsValidationOptions {
  /**
   * Tags to remove entirely from the output tree.
   * @default []
   */
  blockedTags?: string[]

  /**
   * Tags to allow only in the output tree.
   * @default []
   */
  allowedTags?: string[]

  /**
   * Behavior when encountering an unallowed or blocked tag.
   * @default undefined
   */
  tagFallback?: (element: ElementNode) => false | Node | Promise<false | Node>

  /**
   * Sanitize frontmatter too: renderers spread it into components, so it gets the prop rules at any depth.
   * @default true
   */
  frontmatter?: boolean
}

/** A tag name an `as` or `is` value may name: letters, digits, `_` and `-` only. */
const RE_TAG_NAME = /^[\w-]+$/

/** Whether `key` binds an object of props at once: `v-bind`, `v-bind:` or `:`. */
function isObjectBinding(key: string): boolean {
  return key === ':' || key === 'v-bind' || key === 'v-bind:'
}

/** Whether an object binding can set `as` or `is`: it holds one, or only render-time data decides. */
function bindsTagSelector(value: unknown): boolean {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return true
    }
  }
  if (typeof value !== 'object' || value === null) return false
  return Object.keys(value).some(isTagSelector)
}

/** The parse-time data a `:binding` dot-path resolves against: frontmatter and meta. */
interface BoundRenderData {
  frontmatter: Record<string, unknown>
  meta: Record<string, unknown>
  /** Whether either source holds a key a binding could resolve against; empty means no binding can. */
  hasData: boolean
}

/** A bound key and the dot-path it resolves through, captured before any binding is dropped. */
type BoundBinding = [key: string, path: string]

/** The bound elements of one top-level node: index paths plus their source bindings. */
interface BoundRecord {
  /** Indices from the top-level node down to the element; empty means the top-level node itself. */
  path: number[]
  bindings: BoundBinding[]
}

export default defineComarkPlugin((options: SecurityOptions = {}) => {
  const {
    blockedTags = [],
    allowedTags = [],
    tagFallback = undefined,
    frontmatter = true,
    allowedLinkPrefixes,
    allowedImagePrefixes,
    allowedProtocols,
    defaultOrigin,
    allowDataImages,
  } = options

  const dropSet = new Set(blockedTags.map((t) => t.toLowerCase()))
  const allowSet = new Set(allowedTags.map((t) => t.toLowerCase()))

  const propsOptions: PropsValidationOptions = {
    allowedLinkPrefixes,
    allowedImagePrefixes,
    allowedProtocols,
    defaultOrigin,
    allowDataImages,
  }

  // Built once: frontmatter sanitization used to allocate this per parse.
  const dataOptions: SanitizeDataOptions = { ...propsOptions, blockedTags, allowedTags }

  const sanitizedNodes = new WeakSet<Exclude<Node, string>>()
  const hasTagFilters = dropSet.size > 0 || allowSet.size > 0

  // Bound elements of each top-level node, keyed by that node: index paths from the
  // node plus the original bindings. Streaming re-parses reuse the processed prefix
  // and skip its walk, so the prefix's records are re-checked each parse and a
  // binding to frontmatter or meta is enforced again when that data changes. The map
  // is weak, so entries live with the tree and nothing outside the current tree is touched.
  const boundByTopNode = new WeakMap<Exclude<Node, string>, BoundRecord[]>()

  // Source bindings of each sanitized element, keyed by its output props object (path
  // copies share it). A walk that meets an element again, because an earlier plugin
  // replaced its top-level node, restores a binding dropped by value once data allows it.
  const sourceBindings = new WeakMap<Record<string, unknown>, BoundBinding[]>()

  const recordBoundElement = (records: BoundRecord[], path: number[], bindings: BoundBinding[]): void => {
    // The walk visits each (top, path) once, so a record is appended without a scan.
    records.push({ path: path.slice(), bindings })
  }

  /**
   * The `:href` / `:src` / `:srcset` / `:style` bindings whose dot-path resolves
   * to a value the plugin's options reject against parse-time data (frontmatter,
   * meta). The security options are not visible at render time, so allowlists are
   * enforced here; a binding to renderer-only data (`data.x`) resolves to nothing
   * and is left to the render-time protocol floor in `resolveAttributes()`.
   * Returns the rejected keys so the caller can drop them, never mutating in place.
   */
  const checkBoundProps = (element: ElementNode, renderData: BoundRenderData, tag: string): Set<string> | undefined => {
    const props = element[1]
    let dropped: Set<string> | undefined
    for (const key of Object.keys(props)) {
      // Only `:href`-style (`:`) and `v-bind:` (`v`) keys carry a binding, so every
      // other key of every element skips the regex and normalize below.
      const first = key.charCodeAt(0)
      if (first !== 58 /* : */ && first !== 118 /* v */) continue
      const name = urlBindingPropName(key)
      if (name === undefined) continue
      const path = props[key]
      if (typeof path !== 'string') continue
      const resolved = get(renderData, path)
      if (resolved === undefined) continue
      // Bound `validateProp()`'s recursive walk: a YAML-alias DAG expands to many
      // paths from few objects, which validateProp would otherwise visit in full.
      const verdict =
        resolved !== null && typeof resolved === 'object' && exceedsBoundWalk(resolved)
          ? REJECTED_PROP
          : validateProp(name, resolved, propsOptions, tag)
      // A `defaultOrigin` rewrite replaces a string with a safe URL, which a live
      // binding cannot carry, so the binding is dropped as well. A sanitizer that
      // dropped or changed a nested value (a style array, a route object) would
      // otherwise be bypassed too, since the live binding resolves the original.
      const unsafe =
        verdict === REJECTED_PROP
          ? true
          : typeof resolved === 'string'
            ? verdict !== resolved
            : !isBoundResultEqual(verdict, resolved)
      if (unsafe) {
        console.warn(`[comark/plugins/security] removing unsafe bound attribute: ${key}="${path}"`)
        ;(dropped ??= new Set()).add(key)
      }
    }
    return dropped
  }

  // Whether an element in a reused prefix has to change: its source bindings re-checked
  // against the current data. Returns the props to write, or `undefined` when nothing differs.
  const recheckBoundProps = (
    element: ElementNode,
    bindings: BoundBinding[],
    renderData: BoundRenderData
  ): Record<string, unknown> | undefined => {
    const props = element[1]
    const tag = (element[0] as string).toLowerCase()
    let next: Record<string, unknown> | undefined
    for (let i = 0; i < bindings.length; i++) {
      const key = bindings[i][0]
      const path = bindings[i][1]
      const resolved = get(renderData, path)
      const present = key in props
      // A path that no longer resolves leaves the binding as it is, like `checkBoundProps()`.
      let desired = present
      if (resolved !== undefined) {
        const name = urlBindingPropName(key)
        if (name !== undefined) {
          const verdict =
            resolved !== null && typeof resolved === 'object' && exceedsBoundWalk(resolved)
              ? REJECTED_PROP
              : validateProp(name, resolved, propsOptions, tag)
          const unsafe =
            verdict === REJECTED_PROP
              ? true
              : typeof resolved === 'string'
                ? verdict !== resolved
                : !isBoundResultEqual(verdict, resolved)
          desired = !unsafe
        }
      }
      if (desired !== present || (desired && props[key] !== path)) {
        next ??= { ...props }
        if (desired) next[key] = path
        else delete next[key]
      }
    }
    return next
  }

  // The element at an index path from a top-level node, or `undefined` when it moved away.
  const elementAt = (top: ElementNode, path: number[]): ElementNode | undefined => {
    let node: Node = top
    for (let i = 0; i < path.length; i++) {
      if (!Array.isArray(node) || node[0] === null) return undefined
      node = node[path[i]] as Node
    }
    return Array.isArray(node) && node[0] !== null ? (node as ElementNode) : undefined
  }

  // Copy the top-level node down `path`, cloning only the arrays on the path and the
  // target's props object, so the shared original reused from the prefix stays untouched.
  const copyPathToElement = (node: ElementNode, path: number[], props: Record<string, unknown>): ElementNode => {
    const copy = node.slice() as unknown as ElementNode
    if (path.length === 0) {
      copy[1] = props
    } else {
      copy[path[0]] = copyPathToElement(node[path[0]] as unknown as ElementNode, path.slice(1), props)
    }
    return copy
  }

  // Re-check the reused prefix's bindings against the current parse-time data. A node
  // whose bindings all still match keeps its identity; otherwise it is replaced by a
  // path copy and the records follow it, so the earlier document is never mutated.
  const recheckBoundPrefix = (state: ComarkParsePostState, skip: number, renderData: BoundRenderData): void => {
    if (!renderData.hasData || skip === 0) return
    const nodes = state.tree.nodes
    for (let i = 0; i < skip; i++) {
      const top = nodes[i]
      if (typeof top === 'string') continue
      const records = boundByTopNode.get(top)
      if (records === undefined) continue
      let copy: ElementNode | undefined
      for (const record of records) {
        const element = elementAt(top as ElementNode, record.path)
        if (element === undefined) continue
        const next = recheckBoundProps(element, record.bindings, renderData)
        if (next === undefined) continue
        sourceBindings.set(next, record.bindings)
        copy = copyPathToElement(copy ?? (top as ElementNode), record.path, next)
      }
      if (copy !== undefined) {
        nodes[i] = copy
        boundByTopNode.set(copy, records)
        sanitizedNodes.add(copy)
      }
    }
  }

  // Sanitize an element, collecting bound records. Returns `null` when its tag is
  // filtered out, otherwise the element (a copy when a data-dependent binding drop
  // must not mutate an element shared with a previous streaming document).
  const sanitizeElement = (
    element: ElementNode,
    renderData: BoundRenderData,
    records: BoundRecord[],
    path: number[]
  ): ElementNode | null => {
    // `as` and `is` change the tag renderers create, so the element is checked as each tag it names:
    // otherwise `[x]{as="AdminPanel"}` bypasses the tag filters. Its own tag is checked too, as
    // renderers fall back to it when no component matches the `as` value.
    const rawTag = element[0] as unknown
    // A tag that is not a string or not a valid element name would let a plugin
    // (e.g. json-render) inject arbitrary markup: drop it whatever the filters.
    if (typeof rawTag !== 'string' || !isValidTagName(rawTag)) return null
    // An element sanitized before may lack a binding its value rejected then: re-check its
    // source bindings first, on a copy, so the walk sees the props a fresh parse would.
    const source = sourceBindings.get(element[1])
    if (source !== undefined && renderData.hasData) {
      const next = recheckBoundProps(element, source, renderData)
      if (next !== undefined) {
        sourceBindings.set(next, source)
        element = [rawTag, next, ...(element.slice(2) as Node[])] as unknown as ElementNode
      }
    }
    const props = element[1]
    const keys = Object.keys(props)
    const keyCount = keys.length
    // An element with no props names no tag selector, so nothing to validate or filter.
    if (keyCount === 0 && !hasTagFilters) {
      if (source !== undefined) recordBoundElement(records, path, source)
      return element
    }

    let tagNames: string[] | undefined
    let bindings: BoundBinding[] | undefined
    for (let i = 0; i < keyCount; i++) {
      const key = keys[i]
      const value = props[key]
      // Only `:href`-style (`:`) and `v-bind:` (`v`) keys carry a binding, so every
      // other key skips the regex below. The dot-path string is captured before any
      // drop, so a later streaming parse can restore or re-check the binding.
      const code = key.charCodeAt(0)
      if (code === 58 /* : */ || code === 118 /* v */) {
        const name = urlBindingPropName(key)
        if (name !== undefined && typeof value === 'string') (bindings ??= []).push([key, value])
      }
      const isLiteral = key === 'as' || key === 'is'
      if (isLiteral && typeof value === 'string' && RE_TAG_NAME.test(value)) {
        ;(tagNames ??= [element[0].toLowerCase()]).push(value.toLowerCase())
        continue
      }
      if (!isLiteral && !isTagSelector(key) && !(isObjectBinding(key) && bindsTagSelector(value))) continue
      // A bound selector (`:as`, `v-bind:is`, `v-bind="{ as }"`) names its tag only at render
      // time, after every check, and a non-string or malformed one names no valid tag.
      console.warn(`[comark/plugins/security] removing unsafe attribute: ${key}="${value}"`)
      delete props[key]
    }

    if (hasTagFilters) {
      const names = tagNames ?? [element[0].toLowerCase()]
      const isBlocked = names.some((tag) => dropSet.has(tag))
      const isNotAllowed = allowSet.size > 0 && names.some((tag) => !allowSet.has(tag))
      if (isNotAllowed || isBlocked) return null
    }

    // Resolve `:href`-style bindings against parse-time data so the plugin's
    // allowlists apply; renderer-only bindings are left to the render-time floor.
    let dropped: Set<string> | undefined
    if (renderData.hasData) {
      dropped = checkBoundProps(element, renderData, element[0].toLowerCase())
    }

    // Validate every prop once. `validateProps` also drops the value-rejected
    // bindings, but those are removed from the output below so the record can
    // still restore them if a later parse allows the value.
    let validated = props
    // `validateProps` lowercases the type itself, so only an `as`/`is` list needs
    // the element's own tag lowercased here.
    const type = tagNames ? (tagNames.find((tag) => unsafeTags.includes(tag)) ?? tagNames[0]) : element[0]
    if (keyCount > 0) validated = validateProps(type, props, propsOptions)
    let result = element
    if (dropped === undefined) {
      element[1] = validated
    } else {
      // Copy-on-write: dropping a binding is data-dependent, so it must not mutate
      // an element shared with a previous streaming document. The parent slot gets
      // a fresh array and props; the record's index path is unchanged.
      const nextProps = { ...validated }
      for (const key of dropped) delete nextProps[key]
      result = [element[0], nextProps, ...(element.slice(2) as Node[])] as unknown as ElementNode
    }

    // A dropped element registers nothing: its subtree is gone. Record only the
    // bindings the structural policy keeps, so a binding the prop rules removed
    // (e.g. every prop of an `as="object"`) is never restored by a later parse.
    // The check reads `validated`, which still holds value-rejected bindings. Source
    // bindings absent from the props were kept by the policy when first recorded.
    if (bindings !== undefined || source !== undefined) {
      const kept: BoundBinding[] = []
      if (bindings !== undefined) {
        for (let i = 0; i < bindings.length; i++) {
          if (bindings[i][0] in validated) kept.push(bindings[i])
        }
      }
      if (source !== undefined && !unsafeTags.includes(type.toLowerCase())) {
        for (let i = 0; i < source.length; i++) {
          if (!(source[i][0] in validated)) kept.push(source[i])
        }
      }
      if (kept.length > 0) {
        recordBoundElement(records, path, kept)
        sourceBindings.set(result[1], kept)
      }
    }
    return result
  }

  // A comment is `[null, {}, body]`. json-render can push element children after the
  // body; drop anything but a string so the serializer renders no child as comment text.
  const sanitizeComment = (node: Exclude<Node, string>): void => {
    if (typeof node[2] !== 'string') node[2] = ''
    if (node.length > 3) node.length = 3
  }

  const boundRenderData = (state: ComarkParsePostState): BoundRenderData => {
    const frontmatter = state.tree.frontmatter ?? {}
    const meta = state.tree.meta ?? {}
    return {
      frontmatter,
      meta,
      hasData: Object.keys(frontmatter).length > 0 || Object.keys(meta).length > 0,
    }
  }

  // Sanitize frontmatter before any binding is checked: `sanitizeData` can reject
  // and compact array entries, so a `frontmatter.x.0` path would otherwise resolve
  // to a different, unchecked value at render time.
  const sanitizeFrontmatter = (state: ComarkParsePostState): void => {
    const frontmatterData = state.tree.frontmatter
    if (frontmatter && frontmatterData && Object.keys(frontmatterData).length > 0) {
      const removed = sanitizeData(frontmatterData, dataOptions)
      for (const path of removed) {
        console.warn(`[comark/plugins/security] removing unsafe frontmatter: ${path}`)
      }
    }
  }

  const finish = (state: ComarkParsePostState, skip: number): void => {
    markProcessedTail(state.tree.nodes, skip, sanitizedNodes)
  }

  // Sanitize a freshly walked top-level node and its subtree in place, collecting
  // bound records. Returns `null` when the node is dropped (a filtered tag or the depth cap).
  const sanitizeSubtree = (
    node: ElementNode,
    renderData: BoundRenderData,
    records: BoundRecord[],
    path: number[],
    depth: number
  ): Node | null => {
    if (depth >= TREE_WALK_MAX_DEPTH) return null
    const original = node
    const sanitized = sanitizeElement(node, renderData, records, path)
    if (sanitized === null) return null
    node = sanitized
    // A `sanitizeElement` copy is fresh, so its child array is safe to edit. Otherwise the
    // node may be shared with a previous streaming document, so copy the array before
    // installing a replaced child and return the copy, letting the caller do the same.
    let copied = sanitized !== original

    let i = 2
    while (i < node.length) {
      const child = node[i] as Node
      if (typeof child === 'string') {
        i += 1
        continue
      }
      if (child[0] === null) {
        sanitizeComment(child)
        i += 1
        continue
      }
      path.push(i)
      const result = sanitizeSubtree(child as ElementNode, renderData, records, path, depth + 1)
      path.pop()
      if (result === null) {
        node.splice(i, 1)
        continue
      }
      if (result !== child) {
        if (!copied) {
          node = node.slice() as unknown as ElementNode
          copied = true
        }
        node[i] = result
      }
      i += 1
    }
    return node
  }

  // The async variant descends into a `tagFallback` replacement with the same records
  // and path base, so bound children register under the replacement top-level node.
  const sanitizeSubtreeAsync = async (
    node: ElementNode,
    renderData: BoundRenderData,
    records: BoundRecord[],
    path: number[],
    depth: number
  ): Promise<Node | null> => {
    if (depth >= TREE_WALK_MAX_DEPTH) return null
    const original = node
    const sanitized = sanitizeElement(node, renderData, records, path)
    let current: ElementNode = node
    if (sanitized === null) {
      const fallback = await tagFallback!(node)
      if (fallback === false) return null
      if (typeof fallback === 'string') return fallback
      if (fallback[0] === null) {
        sanitizeComment(fallback)
        return fallback
      }
      // The replacement's own props are trusted developer output; only its descendants are walked.
      current = fallback as ElementNode
    } else {
      current = sanitized
    }
    // A replacement or `sanitizeElement` copy is fresh, so its child array is safe to edit.
    // Otherwise the node may be shared with a previous streaming document, so copy the
    // array before installing a replaced child, and return the copy so the caller copies too.
    let copied = current !== original

    let i = 2
    while (i < current.length) {
      const child = current[i] as Node
      if (typeof child === 'string') {
        i += 1
        continue
      }
      if (child[0] === null) {
        sanitizeComment(child)
        i += 1
        continue
      }
      path.push(i)
      const result = await sanitizeSubtreeAsync(child as ElementNode, renderData, records, path, depth + 1)
      path.pop()
      if (result === null) {
        current.splice(i, 1)
        continue
      }
      if (result !== child) {
        if (!copied) {
          current = current.slice() as unknown as ElementNode
          copied = true
        }
        current[i] = result
      }
      i += 1
    }
    return current
  }

  if (typeof tagFallback === 'function') {
    return {
      name: 'security',
      async post(state) {
        const skip = countProcessedPrefix(state, sanitizedNodes)
        sanitizeFrontmatter(state)
        const renderData = boundRenderData(state)
        recheckBoundPrefix(state, skip, renderData)
        const nodes = state.tree.nodes
        for (let i = skip; i < nodes.length; i++) {
          const node = nodes[i]
          if (typeof node === 'string') continue
          if (node[0] === null) {
            sanitizeComment(node)
            continue
          }
          const records: BoundRecord[] = []
          const result = await sanitizeSubtreeAsync(node as ElementNode, renderData, records, [], 0)
          if (result === null) {
            nodes.splice(i, 1)
            i -= 1
            continue
          }
          if (result !== node) nodes[i] = result
          if (records.length > 0 && typeof result !== 'string') {
            boundByTopNode.set(result as Exclude<Node, string>, records)
          }
        }
        finish(state, skip)
      },
    }
  }

  // Without an async `tagFallback` the hook stays synchronous, so no promise is allocated
  // per parse and the synchronous walk runs directly.
  return {
    name: 'security',
    post(state) {
      const skip = countProcessedPrefix(state, sanitizedNodes)
      sanitizeFrontmatter(state)
      const renderData = boundRenderData(state)
      recheckBoundPrefix(state, skip, renderData)
      const nodes = state.tree.nodes
      for (let i = skip; i < nodes.length; i++) {
        const node = nodes[i]
        if (typeof node === 'string') continue
        if (node[0] === null) {
          sanitizeComment(node)
          continue
        }
        const records: BoundRecord[] = []
        const result = sanitizeSubtree(node as ElementNode, renderData, records, [], 0)
        if (result === null) {
          nodes.splice(i, 1)
          i -= 1
          continue
        }
        if (result !== node) nodes[i] = result
        if (records.length > 0) boundByTopNode.set(result as Exclude<Node, string>, records)
      }
      finish(state, skip)
    },
  }
})
