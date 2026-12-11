import { escapeHtml, get } from '../../utils/index.ts'
import { isHtmlSinkKey, isUnsafeBoundValue, isUnsafeRendererProp, isVNodeMarkerKey } from '../sanitize.ts'
import type { NodeRenderData } from '../../types.ts'

export interface ResolveAttributesOptions {
  /**
   * When true, every `:prefixed` string value is JSON-parsed first and the
   * `:` prefix is always stripped. Non-JSON strings fall back to a dot-path
   * lookup in `renderData`; unresolved paths yield `undefined`.
   *
   * This matches the Vue/React/Svelte/Angular renderer semantics, which always
   * normalize bindings into real JS values suitable for typed component props.
   *
   * When false (default) only dot-path lookups are applied: literals and
   * unresolved paths are preserved verbatim so string-based serializers
   * (like HTML attribute emitters) can apply their own `:prefix` handling.
   */
  parseJson?: boolean

  /**
   * Element tag the attributes belong to, when known. Used by the render-time URL
   * floor: a `data:` image binding is only allowed on an element that loads an
   * image (`<img>`), not on one that loads a document or media (`<iframe>`).
   */
  tag?: string
}

/**
 * Resolve `:prefixed` attributes against the render context.
 *
 * Default behavior: a `:prefixed` string value that matches a dot-path in
 * `{ frontmatter, meta, data, props }` is replaced with the resolved value
 * (and the `:` prefix is stripped). Anything that doesn't resolve (literals
 * like `"5"` / `"true"`, unknown paths, or already-parsed object values) is
 * left untouched and keeps its `:` prefix.
 *
 * With `parseJson: true`, every `:prefixed` string is JSON-parsed first and
 * the `:` prefix is always stripped, falling back to the dot-path lookup.
 * The `$` metadata key is never forwarded.
 */
export function resolveAttributes(
  attrs: Record<string, unknown>,
  renderData: NodeRenderData,
  options: ResolveAttributesOptions = {}
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const key in attrs) {
    if (key === '$') continue

    const value = attrs[key]
    const isBinding = key.charCodeAt(0) === 58 /* ':' */
    const outKey = isBinding ? key.slice(1) : key
    // HTML sinks and the VNode marker are never forwarded from document attributes
    if (isHtmlSinkKey(outKey) || isVNodeMarkerKey(outKey)) continue

    let outValue: unknown
    let resultKey = key

    if (options.parseJson && isBinding) {
      // Framework mode: always strip `:` and hand components real JS values.
      if (typeof value === 'string') {
        try {
          outValue = JSON.parse(value)
        } catch {
          // not JSON: fall through to dot-path lookup
          outValue = get(renderData, value)
        }
      } else {
        // Non-string binding value (e.g. an object literal the parser already
        // decoded): pass through with the prefix stripped.
        outValue = value
      }
      resultKey = outKey
    } else if (isBinding && typeof value === 'string') {
      const resolved = get(renderData, value)
      if (resolved !== undefined) {
        outValue = resolved
        resultKey = outKey
      } else {
        outValue = value
      }
    } else {
      outValue = value
    }

    // Hard floor: a prop must never hand a renderer a value it could treat as a
    // component (`as` / `is` / `tag` never objects, no component options or VNode markers at any depth),
    // or an HTML sink nested in an object prop. Unbound props count too: the parser decodes `as='{...}'`
    // into an object.
    if (options.parseJson && isUnsafeRendererProp(outKey, outValue)) continue

    // Hard floor: a binding must never resolve a URL, `srcset`, or style prop to
    // a value a renderer could turn into script. Parse-time validation only sees
    // the literal path and no allowlists are visible here, so a non-string
    // (an array or object `setAttribute` coerces) is dropped and a string must
    // clear the protocol floor. The URL props are the ones `validateProp()`
    // checks: `:link="frontmatter.x"` counts too.
    if (isBinding && isUnsafeBoundValue(outKey, outValue, options.tag)) continue

    result[resultKey] = outValue
  }
  return result
}

/**
 * Read a named attribute, preferring its `:prefixed` binding (resolved against
 * `renderData`) over the literal `key`. Falls back to the raw value when the
 * binding doesn't resolve.
 */
export function resolveAttribute(attrs: Record<string, unknown>, renderData: NodeRenderData, key: string): unknown {
  const bindKey = `:${key}`
  if (bindKey in attrs) {
    const value = attrs[bindKey]
    if (typeof value === 'string') {
      const resolved = get(renderData, value)
      if (resolved !== undefined) return resolved
    }
    return value
  }
  return attrs[key]
}

// HTML attribute names must start with a letter/underscore/colon and may only
// contain alphanumerics plus `_ : . -`. Anything else (quotes, spaces, ...)
// could break out of the attribute list, so such keys are dropped entirely.
const SAFE_ATTR_NAME = /^[a-zA-Z_:][a-zA-Z0-9_:.-]*$/

interface HtmlAttributesOptions {
  /** Keep `:` prefixes and string `"true"` values as written */
  verbatim?: boolean
  /** Write line breaks as `&#10;` / `&#13;`, since a CommonMark HTML block needs its open tag on one line */
  encodeNewlines?: boolean
  /** Keep the `:` prefix of unresolved bindings, so Markdown output reparses them as bindings */
  keepBindings?: boolean
}

const NEWLINE_RE = /[\n\r]/g

/** Serialize an attribute bag into an HTML attribute string. */
export function htmlAttributes(
  attributes: Record<string, unknown>,
  { verbatim = false, encodeNewlines = false, keepBindings = false }: HtmlAttributesOptions = {}
) {
  const escapeValue = (value: string) => {
    const escaped = escapeHtml(value)
    return encodeNewlines ? escaped.replace(NEWLINE_RE, (char) => (char === '\n' ? '&#10;' : '&#13;')) : escaped
  }
  const parts: string[] = []
  for (const [rawKey, value] of Object.entries(attributes)) {
    const isBinding = rawKey.startsWith(':')
    const key = isBinding && !verbatim ? rawKey.slice(1) : rawKey
    if (!SAFE_ATTR_NAME.test(key)) continue

    if (isBinding) {
      // A bare attribute reads back as `true`, the same value as `:key="true"`.
      if (verbatim ? value === true : value === 'true') {
        parts.push(key)
        continue
      }
      const name = keepBindings ? rawKey : key
      if (typeof value === 'object' && value !== null) {
        parts.push(`${name}="${escapeValue(JSON.stringify(value))}"`)
        continue
      }
      parts.push(`${name}="${escapeValue(String(value))}"`)
      continue
    }

    if (value === true || (!verbatim && value === 'true')) {
      parts.push(key)
      continue
    }
    if (value === false || value === null || value === undefined) continue

    if (typeof value === 'object') {
      parts.push(`${key}="${escapeValue(JSON.stringify(value))}"`)
      continue
    }

    parts.push(`${key}="${escapeValue(String(value))}"`)
  }
  return parts.join(' ')
}
