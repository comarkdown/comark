import type { ComarkParsePostState, ElementNode, Node } from '../types.ts'
import { defineComarkPlugin } from '../utils/helpers.ts'
import { get, visit, visitAsync } from '../utils/index.ts'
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

  // Elements seen with a URL/srcset/style binding. Streaming re-parses reuse the
  // processed prefix and skip its walk, so these are re-checked each parse and a
  // binding to frontmatter or meta is enforced again when that data changes.
  const boundNodes: ElementNode[] = []
  const boundNodeSet = new WeakSet<ElementNode>()

  /**
   * Drop `:href` / `:src` / `:srcset` / `:style` bindings whose dot-path resolves
   * to a value the plugin's options reject against parse-time data (frontmatter,
   * meta). The security options are not visible at render time, so allowlists are
   * enforced here; a binding to renderer-only data (`data.x`) resolves to nothing
   * and is left to the render-time protocol floor in `resolveAttributes()`.
   */
  const checkBoundProps = (element: ElementNode, renderData: BoundRenderData, tag: string): boolean => {
    const props = element[1]
    let removed = false
    for (const key of Object.keys(props)) {
      // Only `:href`-style (`:`) and `v-bind:` (`v`) keys carry a binding, so every
      // other key of every element skips the regex and normalize below.
      const first = key.charCodeAt(0)
      if (first !== 58 /* : */ && first !== 118 /* v */) continue
      const name = urlBindingPropName(key)
      if (name === undefined) continue
      if (!boundNodeSet.has(element)) {
        boundNodeSet.add(element)
        boundNodes.push(element)
      }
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
        delete props[key]
        removed = true
      }
    }
    return removed
  }

  // Re-run the binding checks for the reused prefix, which the walk below skips.
  const recheckBoundNodes = (renderData: BoundRenderData): void => {
    if (!renderData.hasData || boundNodes.length === 0) return
    for (const element of boundNodes) {
      checkBoundProps(element, renderData, element[0].toLowerCase())
    }
  }

  // Sanitizes an element in place, or returns true when its tag is filtered out.
  // Defined once per plugin; `renderData` holds the per-parse frontmatter and meta.
  const sanitizeElement = (element: ElementNode, renderData: BoundRenderData): boolean => {
    // `as` and `is` change the tag renderers create, so the element is checked as each tag it names:
    // otherwise `[x]{as="AdminPanel"}` bypasses the tag filters. Its own tag is checked too, as
    // renderers fall back to it when no component matches the `as` value.
    const rawTag = element[0] as unknown
    // A tag that is not a string or not a valid element name would let a plugin
    // (e.g. json-render) inject arbitrary markup: drop it whatever the filters.
    if (typeof rawTag !== 'string' || !isValidTagName(rawTag)) return true
    const props = element[1]
    const keys = Object.keys(props)
    const keyCount = keys.length
    // An element with no props names no tag selector, so nothing to validate or filter.
    if (keyCount === 0 && !hasTagFilters) return false

    let tagNames: string[] | undefined
    let removed = false
    for (let i = 0; i < keyCount; i++) {
      const key = keys[i]
      const value = props[key]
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
      removed = true
    }

    if (hasTagFilters) {
      const names = tagNames ?? [element[0].toLowerCase()]
      const isBlocked = names.some((tag) => dropSet.has(tag))
      const isNotAllowed = allowSet.size > 0 && names.some((tag) => !allowSet.has(tag))
      if (isNotAllowed || isBlocked) return true
    }

    // Resolve `:href`-style bindings against parse-time data so the plugin's
    // allowlists apply; renderer-only bindings are left to the render-time floor.
    // With no frontmatter or meta there is nothing a dot-path can resolve against,
    // so the whole per-element scan is skipped.
    if (renderData.hasData && checkBoundProps(element, renderData, element[0].toLowerCase())) {
      removed = true
    }

    // A bag emptied by removed selectors stays as is; re-read the keys only after a removal.
    if (removed ? Object.keys(props).length : keyCount) {
      // `validateProps` lowercases the type itself, so only an `as`/`is` list needs
      // the element's own tag lowercased here.
      const type = tagNames ? (tagNames.find((tag) => unsafeTags.includes(tag)) ?? tagNames[0]) : element[0]
      element[1] = validateProps(type, props, propsOptions)
    }
    return false
  }

  // Match every non-text node: element props and comment bodies both need sanitizing.
  const isStructuredNode = (node: Node): boolean => typeof node !== 'string'

  // A comment is `[null, {}, body]`. json-render can push element children after the
  // body; drop anything but a string so the serializer renders no child as comment text.
  const sanitizeComment = (node: Exclude<Node, string>): void => {
    if (typeof node[2] !== 'string') node[2] = ''
    if (node.length > 3) node.length = 3
  }

  const visitNode = (node: Node, renderData: BoundRenderData): false | undefined => {
    if (node[0] === null) {
      sanitizeComment(node as Exclude<Node, string>)
      return undefined
    }
    return sanitizeElement(node as ElementNode, renderData) ? false : undefined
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

  const finish = (state: ComarkParsePostState, skip: number): void => {
    markProcessedTail(state.tree.nodes, skip, sanitizedNodes)

    const frontmatterData = state.tree.frontmatter
    if (frontmatter && frontmatterData && Object.keys(frontmatterData).length > 0) {
      const removed = sanitizeData(frontmatterData, dataOptions)
      for (const path of removed) {
        console.warn(`[comark/plugins/security] removing unsafe frontmatter: ${path}`)
      }
    }
  }

  if (typeof tagFallback === 'function') {
    return {
      name: 'security',
      async post(state) {
        const skip = countProcessedPrefix(state, sanitizedNodes)
        const renderData = boundRenderData(state)
        recheckBoundNodes(renderData)
        const asyncVisitor = async (node: Node) => {
          if (node[0] === null) {
            sanitizeComment(node as Exclude<Node, string>)
            return undefined
          }
          return sanitizeElement(node as ElementNode, renderData) ? await tagFallback(node as ElementNode) : undefined
        }
        await visitAsync(state.tree, isStructuredNode, asyncVisitor, { skip })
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
      const renderData = boundRenderData(state)
      recheckBoundNodes(renderData)
      visit(state.tree, isStructuredNode, (node) => visitNode(node, renderData), { skip })
      finish(state, skip)
    },
  }
})
